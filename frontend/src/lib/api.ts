import type { PersistentWorld } from "../state/characterStore";
import type { BackendConfig, CharacterState, ExpressionEvent, Turn } from "./types";

// Same-origin when served by the backend or proxied by Vite. In the Tauri shell
// the page is served from tauri://, so we talk to the backend's fixed address.
const BASE =
  typeof window !== "undefined" && /^(tauri:|https?:\/\/tauri\.localhost)/.test(window.location.href)
    ? "http://127.0.0.1:8765"
    : "";

export interface TtsVoice {
  id: string;
  engine: "piper" | "elevenlabs" | "browser";
  name: string;
  description: string;
  license: string;
  installed: boolean;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public retryable = false) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "Can't reach the NAMI backend. Is it running?", true);
  }
  if (!res.ok) {
    let msg = res.statusText;
    let retryable = res.status >= 500;
    try {
      const body = await res.json();
      const d = body.detail;
      msg = typeof d === "string" ? d : d?.message ?? JSON.stringify(d);
      retryable = d?.retryable ?? retryable;
    } catch { /* non-JSON error */ }
    throw new ApiError(res.status, msg, retryable);
  }
  return res.json() as Promise<T>;
}

const post = <T>(path: string, body: unknown) =>
  call<T>(path, { method: "POST", body: JSON.stringify(body) });
const put = <T>(path: string, body: unknown) =>
  call<T>(path, { method: "PUT", body: JSON.stringify(body) });

export interface MemoryRecord {
  id: string; text: string; category: string; kind: "fact" | "inference" | "joke_or_fiction";
  origin: "core" | "import" | "conversation" | "user"; source: string;
  status: "approved" | "pending" | "rejected"; created_at: number; use_count: number;
}

export interface SpendTotals {
  today_usd: number; month_usd: number;
  daily_limit_usd: number | null; monthly_limit_usd: number | null;
  daily_status: string; monthly_status: string;
}

export interface RealtimeSessionInfo {
  session_id: string;
  client_secret: string;
  expires_at: number;
  model: string;
  voice: string;
  calls_url: string;
}

export interface ChatReply {
  reply: string;
  expression: ExpressionEvent;
  state: CharacterState;
  provider: string;
  model: string;
  latency_ms: number;
  usage: { input_tokens: number; output_tokens: number };
  cost_usd: number | null;
  session_cost_usd: number | null;
  memories_used?: { id: string; text: string; kind: string }[];
  /** Validated room/webcam action for the app to perform (null when just talking). */
  action?: SceneAction | null;
}

export interface SceneAction { type: "walk_to" | "camera" | "tour" | "play" | "none"; target: string }
export interface SceneReport {
  location?: string; camera?: string; walking?: boolean; playing?: string;
  event?: { type: SceneAction["type"]; target: string; ok: boolean; detail: string };
}

export const api = {
  config: () => call<BackendConfig>("/api/config"),
  setProvider: (chat_provider: string) => post<BackendConfig>("/api/config", { chat_provider }),
  realtimeSession: (session_id: string) =>
    post<RealtimeSessionInfo>("/api/realtime/session", { session_id }),
  chat: (session_id: string, text: string) => post<ChatReply>("/api/chat", { session_id, text }),
  turn: (session_id: string, role: "user" | "assistant", text: string, channel: "voice" | "text") =>
    post<{ expression: ExpressionEvent; state: CharacterState }>("/api/turns", {
      session_id, role, text, channel,
    }),
  usage: (session_id: string, model: string, usage: unknown) =>
    post<{ cost_usd: number | null; session_cost_usd: number | null }>("/api/usage", {
      session_id, model, usage,
    }),
  expression: (text: string) => post<{ expression: ExpressionEvent }>("/api/expression", { text }),
  scene: (r: SceneReport) => post<unknown>("/api/scene", r),
  validateAction: (a: SceneAction) => post<{ action: SceneAction | null }>("/api/scene/validate", a),
  ttsVoices: () => call<{ voices: TtsVoice[]; default: string; piper_available: boolean }>("/api/tts/voices"),
  downloadVoice: (voice: string) => post<{ voices: TtsVoice[] }>("/api/tts/voices/download", { voice }),
  /** Synthesize speech; returns the encoded audio (wav or mp3). */
  tts: async (text: string, voice: string, session_id?: string): Promise<ArrayBuffer> => {
    let res: Response;
    try {
      res = await fetch(BASE + "/api/tts", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, voice, session_id }),
      });
    } catch {
      throw new ApiError(0, "Can't reach the NAMI backend. Is it running?", true);
    }
    if (!res.ok) {
      let msg = res.statusText;
      try { const d = (await res.json()).detail; msg = typeof d === "string" ? d : d?.message ?? msg; } catch { /* not json */ }
      throw new ApiError(res.status, msg);
    }
    return res.arrayBuffer();
  },
  avatars: () => call<{ avatars: string[]; default: string | null }>("/api/avatars"),
  rooms: () => call<{ rooms: string[] }>("/api/rooms"),
  avatarUrl: (name: string) => BASE + "/avatars/" + encodeURIComponent(name),
  state: () => call<{ state: CharacterState; mood: string }>("/api/state"),
  resetState: () => post<{ state: CharacterState }>("/api/state/reset", {}),
  world: () => call<PersistentWorld>("/api/world"),
  memories: (status?: string) => call<{ memories: MemoryRecord[] }>(`/api/memories${status ? `?status=${status}` : ""}`),
  addMemory: (text: string, category = "general", kind = "fact") =>
    post<{ memory: MemoryRecord; created: boolean }>("/api/memories", { text, category, kind }),
  patchMemory: (id: string, patch: Partial<Pick<MemoryRecord, "text" | "category" | "kind" | "status">>) =>
    call<{ memory: MemoryRecord }>(`/api/memories/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteMemory: (id: string) => call<{ deleted: string }>(`/api/memories/${encodeURIComponent(id)}`, { method: "DELETE" }),
  spend: () => call<SpendTotals>("/api/spend"),
  setLimits: (daily_usd: number | null, monthly_usd: number | null) => post<SpendTotals>("/api/spend/limits", { daily_usd, monthly_usd }),
  saveWorld: (w: PersistentWorld) => put<PersistentWorld>("/api/world", w),
  turns: () => call<{ turns: Turn[] }>("/api/memory/turns"),
  deleteTurn: (id: number) => call<unknown>(`/api/memory/turns/${id}`, { method: "DELETE" }),
  clearTurns: () => call<{ deleted: number }>("/api/memory/turns", { method: "DELETE" }),
  exportUrl: () => BASE + "/api/memory/export",
};
