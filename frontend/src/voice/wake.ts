/**
 * "Hey Nami" in the app: follows the backend's wake-word listener (backend/nami/voice/wake.py)
 * over a small event stream, and tells it when to pause (she is talking, a call is running) so
 * she never wakes herself up. Opt-in: nothing listens until Tally turns it on in Settings.
 */
import { BASE, type WakeStatus } from "../lib/api";

export type WakeEvent =
  | ({ type: "status" } & Partial<WakeStatus>)
  | { type: "wake"; score: number; at: number };

/** Parse one event from the stream; anything unexpected is dropped. */
export function parseWakeEvent(raw: string): WakeEvent | null {
  let e: unknown;
  try { e = JSON.parse(raw); } catch { return null; }
  if (!e || typeof e !== "object") return null;
  const o = e as Record<string, unknown>;
  if (o.type === "wake" && typeof o.score === "number") return { type: "wake", score: o.score, at: Number(o.at) || 0 };
  if (o.type === "status") return o as WakeEvent;
  return null;
}

/** What a "Hey Nami" should do right now: start a call, or nothing if one is already going. */
export function onWakeAction(s: { inCall: boolean; connecting: boolean }): "start_call" | "ignore" {
  return s.inCall || s.connecting ? "ignore" : "start_call";
}

/** Which pauses the app should report for this moment. */
export function wakePauses(phase: string, status: string): { speaking: boolean; call: boolean } {
  return { speaking: phase === "speaking", call: status === "live" || status === "connecting" };
}

/** Header dot text: listening / paused (why) / off. */
export function wakeLabel(w: WakeStatus | null): { text: string; on: boolean; title: string } | null {
  if (!w?.enabled) return null;
  if (w.listening) return { text: "👂 Hey Nami", on: true, title: "Listening for \"Hey Nami\" on this PC (nothing is sent anywhere until you say it). Click to turn it off." };
  const why = w.paused.length
    ? `paused: ${w.paused.map((p) => ({ speaking: "she's talking", call: "in a call", discord: "in Discord" } as Record<string, string>)[p] ?? p).join(", ")}`
    : w.error ?? "starting";
  return { text: "👂 paused", on: false, title: `"Hey Nami" is on but not listening right now (${why}). Click to turn it off.` };
}

export class WakeStream {
  private es: EventSource | null = null;
  constructor(private onEvent: (e: WakeEvent) => void) {}
  open() {
    if (this.es || typeof EventSource === "undefined") return;
    this.es = new EventSource(`${BASE}/api/wake/events`);
    this.es.onmessage = (m) => { const e = parseWakeEvent(m.data); if (e) this.onEvent(e); };
  }
  close() { this.es?.close(); this.es = null; }
}
