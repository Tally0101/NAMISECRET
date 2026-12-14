// Shared types. Emotion/Gesture mirror backend/nami/expression/events.py.

export const EMOTIONS = [
  "neutral", "happy", "laughing", "excited", "affectionate", "curious",
  "thinking", "confused", "surprised", "embarrassed", "frustrated", "sad",
  "playful", "amused", "sleepy", "focused", "annoyed", "concerned", "smug",
] as const;
export type Emotion = (typeof EMOTIONS)[number];

export const GESTURES = [
  "none", "nod", "head_tilt", "head_shake", "laugh", "lean_in", "shrug", "wave",
  "facepalm", "eye_roll", "smirk", "explain", "sheepish", "think", "cheer", "recoil",
  "dance", "victory", "sulk", "spin", "bow",
] as const;
export type Gesture = (typeof GESTURES)[number];

export interface ExpressionEvent {
  emotion: Emotion;
  intensity: number;
  gesture: Gesture;
  source?: string;
}

/** High-level conversation state that drives body language. */
export type CallPhase = "idle" | "connecting" | "listening" | "thinking" | "speaking";

export type CharacterState = Record<string, number>;

export interface BackendConfig {
  chat_provider: string;
  chat_model: string;
  available_providers: string[];
  realtime_available: boolean;
  free_voice_available?: boolean;
  /** What the call button does now: OpenAI live voice, a call with the picked brain, or nothing. */
  call_via?: "live" | "free" | null;
  call_mode?: "auto" | "live" | "free";
  anthropic_model?: string;
  anthropic_models?: string[];
  keys_set?: { openai: boolean; nvidia: boolean; anthropic: boolean };
  realtime_model: string;
  realtime_voice: string;
  personality: { name: string; version: string; fingerprint: string; user_profile_loaded?: boolean; shared_memories?: number; custom?: boolean };
  routes?: Record<string, { provider: string; model: string }>;
}

export interface Turn {
  id: number;
  session_id: string;
  created_at: number;
  role: "user" | "assistant";
  text: string;
  channel: "voice" | "text";
  provider: string | null;
  model: string | null;
  expression: ExpressionEvent | null;
}

/** Validate an untrusted expression object (defence in depth; backend validates too). */
export function toExpression(raw: unknown): ExpressionEvent {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const emotion = EMOTIONS.includes(r.emotion as Emotion) ? (r.emotion as Emotion) : "neutral";
  const gesture = GESTURES.includes(r.gesture as Gesture) ? (r.gesture as Gesture) : "none";
  const n = typeof r.intensity === "number" && isFinite(r.intensity) ? r.intensity : 0.5;
  return { emotion, gesture, intensity: Math.min(1, Math.max(0, n)), source: String(r.source ?? "") };
}

/** How the call button connects: the backend's answer, or the old rule for an older backend
 * (OpenAI live voice when there's a key, otherwise a call with the chosen brain). */
export function callVia(config: BackendConfig | null | undefined): "live" | "free" | null {
  if (!config) return null;
  if (config.call_via !== undefined) return config.call_via;
  if (config.realtime_available) return "live";
  return config.free_voice_available ? "free" : null;
}

/** Names for the brains in pickers and hints. */
export const BRAIN_LABEL: Record<string, string> = {
  anthropic: "Claude (Anthropic)", openai: "OpenAI", nvidia: "NVIDIA (free key)",
  local: "offline: on this PC (Ollama)", mock: "placeholder (no AI)",
};

/** Claude models offered in Settings, with what they cost per 1M tokens in/out (config/pricing.json). */
export const CLAUDE_MODEL_LABEL: Record<string, string> = {
  "claude-opus-5-5": "Opus 5.5: smartest ($4 / $20 per 1M tokens)",
  "claude-sonnet-5-5": "Sonnet 5.5: balanced ($2 / $10)",
  "claude-haiku-5-5": "Haiku 5.5: cheapest, fastest ($0.10 / $0.50)",
};
