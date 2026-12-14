/**
 * Script mods (idea 10, step 2): what a mod may send to NAMI, and what NAMI sends to a mod.
 * Pure (no DOM), so it's tested. Everything a mod sends is checked here like model output:
 * closed enums, length limits, plain text only (no HTML is ever built from it), and only the
 * outputs its manifest listed and the player OKed. Backend twin: backend/nami/mods.py.
 */
import { EMOTIONS, GESTURES, type Emotion, type ExpressionEvent, type Gesture } from "../lib/types";
import type { PlayEvent } from "../play/bus";

export type ModEvent = "chat.said" | "game.event" | "timer" | "ui.click";
export type ModOutput = "panel" | "expression" | "context";
export interface ModPerms { events: ModEvent[]; outputs: ModOutput[]; timer_s: number }

export interface ModPanel { title: string; text: string; buttons: { id: string; label: string }[] }
export type ModAction =
  | { kind: "panel"; panel: ModPanel | null }
  | { kind: "expression"; expression: ExpressionEvent }
  | { kind: "context"; text: string }
  | { kind: "log"; text: string };

const CTRL = /[\u0000-\u001f\u007f\u2028\u2029]/g;

/** Plain, one-line, length-limited text. */
export function clean(v: unknown, max: number): string {
  if (typeof v !== "string" && typeof v !== "number") return "";
  return String(v).replace(CTRL, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** A mod's message -> a safe action, or null (ignored) if it's malformed or not allowed. */
export function checkModMessage(raw: unknown, perms: ModPerms): ModAction | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  switch (m.kind) {
    case "panel": {
      if (!perms.outputs.includes("panel")) return null;
      if (m.panel === null) return { kind: "panel", panel: null };      // hide it
      const p = (m.panel ?? {}) as Record<string, unknown>;
      const buttons = (Array.isArray(p.buttons) ? p.buttons : []).slice(0, 3).flatMap((b) => {
        const bb = (b ?? {}) as Record<string, unknown>;
        const id = clean(bb.id, 20);
        const label = clean(bb.label, 24);
        return /^[a-z0-9_-]{1,20}$/i.test(id) && label ? [{ id, label }] : [];
      });
      const title = clean(p.title, 40);
      const text = clean(p.text, 300);
      if (!title && !text) return null;
      return { kind: "panel", panel: { title, text, buttons } };
    }
    case "expression": {
      if (!perms.outputs.includes("expression")) return null;
      const e = (m.expression ?? {}) as Record<string, unknown>;
      if (!EMOTIONS.includes(e.emotion as Emotion)) return null;
      const gesture = GESTURES.includes(e.gesture as Gesture) ? (e.gesture as Gesture) : "none";
      const n = typeof e.intensity === "number" && Number.isFinite(e.intensity) ? e.intensity : 0.5;
      // a mod can nudge her face, never max it out
      return { kind: "expression", expression: { emotion: e.emotion as Emotion, gesture, intensity: Math.min(0.8, Math.max(0, n)), source: "mod" } };
    }
    case "context": {
      if (!perms.outputs.includes("context")) return null;
      const text = clean(m.text, 160);
      return text ? { kind: "context", text } : null;
    }
    case "log": {
      const text = clean(m.text, 200);
      return text ? { kind: "log", text } : null;
    }
    default:
      return null;
  }
}

/** Sliding-window limits per mod: too many messages = it's stopped. */
export class RateLimit {
  private times: number[] = [];
  constructor(private max: number, private windowMs: number) {}
  /** false = over the limit */
  hit(now = Date.now()): boolean {
    this.times = this.times.filter((t) => now - t < this.windowMs);
    this.times.push(now);
    return this.times.length <= this.max;
  }
}

/** Per-output cooldowns, so a mod can't make her twitch or flood her notes. */
export const COOLDOWN_MS: Record<ModAction["kind"], number> = { panel: 250, expression: 3000, context: 10000, log: 0 };

/** What happened in NAMI -> the event a mod sees (only if it asked for it). */
export function toModEvent(e: PlayEvent): { name: ModEvent; data: Record<string, unknown> } | null {
  if (e.type === "line" && (e.role === "user" || e.role === "assistant")) {
    return { name: "chat.said", data: { who: e.role === "user" ? "user" : "nami", text: clean(e.text, 500) } };
  }
  if (e.type === "moment") return { name: "game.event", data: { game: clean(e.game, 30), kind: clean(e.kind, 30), detail: clean(e.detail, 200) } };
  if (e.type === "game") return { name: "game.event", data: { game: e.game, kind: e.result, seconds: Math.round(e.seconds) } };
  return null;
}

export function permsFrom(raw: unknown): ModPerms {
  const p = (raw ?? {}) as Record<string, unknown>;
  const ev: ModEvent[] = ["chat.said", "game.event", "timer", "ui.click"];
  const out: ModOutput[] = ["panel", "expression", "context"];
  return {
    events: (Array.isArray(p.events) ? p.events : []).filter((x): x is ModEvent => ev.includes(x as ModEvent)),
    outputs: (Array.isArray(p.outputs) ? p.outputs : []).filter((x): x is ModOutput => out.includes(x as ModOutput)),
    timer_s: Math.min(3600, Math.max(10, Number(p.timer_s) || 60)),
  };
}
