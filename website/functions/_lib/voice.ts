// Live voice on a plan. The site mints the provider's client secret (it never leaves the site),
// relays the app's WebRTC call setup (so it learns the call id), bills minutes by its own clock,
// and hangs up calls that run out of allowance or stop checking in.
import type { Env } from "./env";
import { charge } from "./allowance";

export const DAILY_CALLS = 20;           // call starts per key per UTC day
export const TICK_GRACE_S = 150;         // no tick for this long → the site hangs up
export const MAX_CALL_MIN = 60;          // the provider's own session limit
export const WARN_MIN = 1;               // tell the app when this many minutes are left

const VOICE_RE = /^[a-z][a-z0-9_-]{0,39}$/;

/** Keep only the session fields the app needs; the model is always the plan's voice model. */
export function cleanSession(s: any, model: string): Record<string, unknown> | { error: string } {
  if (!s || typeof s !== "object") return { error: "session is required." };
  if (typeof s.instructions !== "string" || s.instructions.length > 60_000) return { error: "instructions too long." };
  const voice = s.audio?.output?.voice;
  if (voice != null && (typeof voice !== "string" || !VOICE_RE.test(voice))) return { error: "Unknown voice." };
  const td = s.audio?.input?.turn_detection;
  const turn = td && ["server_vad", "semantic_vad"].includes(td.type) ? {
    type: td.type,
    ...(td.type === "server_vad" ? { silence_duration_ms: Math.min(Math.max(Number(td.silence_duration_ms) || 450, 200), 2000) }
                                 : { eagerness: ["low", "medium", "high", "auto"].includes(td.eagerness) ? td.eagerness : "auto" }),
    create_response: true, interrupt_response: true,
  } : { type: "semantic_vad", eagerness: "auto", create_response: true, interrupt_response: true };
  const tools = Array.isArray(s.tools) ? s.tools : [];
  if (tools.length > 16 || tools.some((t: any) => t?.type !== "function" || typeof t.name !== "string"))
    return { error: "Only up to 16 function tools." };
  if (JSON.stringify(tools).length > 20_000) return { error: "Tools too big." };
  return {
    type: "realtime",
    model,
    instructions: s.instructions,
    output_modalities: ["audio"],
    max_output_tokens: 1024,
    audio: {
      input: {
        turn_detection: turn,
        transcription: { model: "gpt-transcribe" },
        noise_reduction: { type: "far_field" },
      },
      output: voice ? { voice } : {},
    },
    tools: tools.map((t: any) => ({ type: "function", name: t.name, description: String(t.description ?? "").slice(0, 1000),
                                    parameters: t.parameters ?? { type: "object", properties: {} } })),
    tool_choice: "auto",
  };
}

const now = () => Math.floor(Date.now() / 1000);

/** Whole minutes a call has run by the site's clock, up to `until` (unix seconds). */
export function minutesRun(startedAt: number, until: number): number {
  return Math.min(MAX_CALL_MIN, Math.max(1, Math.ceil((until - startedAt) / 60)));
}

export async function hangup(env: Env, callId: string | null): Promise<void> {
  if (!callId) return;
  try {
    await fetch(`${env.AI_BASE_URL}/realtime/calls/${encodeURIComponent(callId)}/hangup`, {
      method: "POST", headers: { authorization: `Bearer ${env.AI_API_KEY}` },
    });
  } catch { /* the call may already be over */ }
}

interface CallRow { id: string; license_key: string; call_id: string | null; started_at: number; last_tick: number; billed_min: number }

/** Bill a call up to `until` and optionally close it. Returns the minutes added. */
export async function bill(env: Env, c: CallRow, usdPerMin: number, until: number, end: boolean): Promise<number> {
  const target = minutesRun(c.started_at, until);
  const add = Math.max(0, target - c.billed_min);
  await env.DB.prepare("UPDATE voice_calls SET billed_min = ?, ended = ?, secret = CASE WHEN ? THEN NULL ELSE secret END WHERE id = ?")
    .bind(c.billed_min + add, end ? 1 : 0, end ? 1 : 0, c.id).run();
  if (add > 0) await charge(env, c.license_key, "voice", add * usdPerMin, false);
  c.billed_min += add;
  return add;
}

/**
 * Close calls that stopped checking in (a crashed app, or one that skips ticks): hang up and
 * bill up to the last tick plus a minute. Runs on voice traffic, so no scheduler is needed.
 */
export async function sweep(env: Env, usdPerMin: (key: string) => Promise<number>): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT id, license_key, call_id, started_at, last_tick, billed_min FROM voice_calls WHERE ended = 0 AND last_tick < ? LIMIT 20")
    .bind(now() - TICK_GRACE_S).all<CallRow>();
  for (const c of results) {
    await hangup(env, c.call_id);
    await bill(env, c, await usdPerMin(c.license_key), Math.min(now(), c.last_tick + 60), true);
  }
}

export async function openCalls(env: Env, key: string): Promise<CallRow[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, license_key, call_id, started_at, last_tick, billed_min FROM voice_calls WHERE license_key = ? AND ended = 0")
    .bind(key).all<CallRow>();
  return results;
}

export async function getCall(env: Env, key: string, id: unknown): Promise<(CallRow & { secret: string | null; ended: number }) | null> {
  if (typeof id !== "string" || !/^vc_[A-Za-z0-9]{8,40}$/.test(id)) return null;
  return env.DB.prepare(
    "SELECT id, license_key, secret, call_id, started_at, last_tick, billed_min, ended FROM voice_calls WHERE id = ? AND license_key = ?")
    .bind(id, key).first();
}

export async function callsToday(env: Env, key: string): Promise<number> {
  const midnight = Math.floor(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()) / 1000);
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM voice_calls WHERE license_key = ? AND started_at >= ?")
    .bind(key, midnight).first<{ n: number }>();
  return Number(r?.n ?? 0);
}

export function newCallId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return "vc_" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export { now };
