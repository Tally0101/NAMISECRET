// POST /api/ai/v1/realtime/client_secrets { session } → start a plan voice call.
// The provider's client secret stays here; the app gets a call id (vc_...) and sends its WebRTC
// offer to /api/ai/v1/realtime/calls, which this site relays. One open call per licence.
import type { Ctx } from "../../../../_lib/env";
import { charge, gate, voiceMinutesLeft, voiceRate } from "../../../../_lib/allowance";
import { aiError, json, readJson } from "../../../../_lib/http";
import { bill, callsToday, cleanSession, DAILY_CALLS, hangup, MAX_CALL_MIN, newCallId, now, openCalls, sweep } from "../../../../_lib/voice";

const SECRET_TTL_S = 120;

export const onRequestPost = async ({ request, env }: Ctx) => {
  const g = await gate(env, request, "voice");
  if (g instanceof Response) return g;
  await sweep(env, (k) => voiceRate(env, k));
  if ((await callsToday(env, g.lic.key)) >= DAILY_CALLS)
    return aiError(429, "That's a lot of calls today. Voice calls come back tomorrow (UTC).", "allowance_daily");
  const left = await voiceMinutesLeft(env, g);
  if (left < 1) return aiError(429, "This month's live voice time is used up. Text chat still works.", "allowance_voice");

  const body = await readJson<any>(request, 200_000);
  const session = cleanSession(body?.session, g.limits.voice.model);
  if ("error" in session) return aiError(400, String(session.error), "bad_request");

  // A new call ends any older one on this key (one call at a time).
  for (const old of await openCalls(env, g.lic.key)) {
    await hangup(env, old.call_id);
    await bill(env, old, g.limits.voice.usd_per_min, Math.min(now(), old.last_tick + 60), true);
  }

  let res: Response;
  try {
    res = await fetch(`${env.AI_BASE_URL}/realtime/client_secrets`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.AI_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ expires_after: { anchor: "created_at", seconds: SECRET_TTL_S }, session }),
    });
  } catch {
    return aiError(502, "The voice service can't be reached right now.", "upstream_unreachable");
  }
  const data = (await res.json().catch(() => null)) as any;
  if (!res.ok || typeof data?.value !== "string") {
    console.error("voice mint error", res.status, JSON.stringify(data?.error ?? {}).slice(0, 300));
    return aiError(502, "The voice service had a problem. Try again in a moment.", "upstream_error");
  }
  const id = newCallId();
  const t = now();
  await env.DB.prepare(
    "INSERT INTO voice_calls (id, license_key, secret, started_at, last_tick, billed_min) VALUES (?, ?, ?, ?, ?, 1)")
    .bind(id, g.lic.key, data.value, t, t).run();
  await charge(env, g.lic.key, "voice", g.limits.voice.usd_per_min);  // the first minute, up front
  return json({
    nami_call: id,
    expires_at: Number(data.expires_at ?? t + SECRET_TTL_S),
    model: g.limits.voice.model,
    voice: (session as any).audio?.output?.voice ?? null,
    minutes_left: Math.min(MAX_CALL_MIN, Math.max(0, left - 1)),
  });
};
