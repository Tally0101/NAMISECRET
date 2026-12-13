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
