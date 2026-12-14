import type { PersistentWorld } from "../state/characterStore";
import type { DecorItem } from "../avatar/decor";
import type { BackendConfig, CharacterState, ExpressionEvent, Turn } from "./types";

// Same-origin when served by the backend or proxied by Vite. In the Tauri shell
// the page is served from tauri://, so we talk to the backend's fixed address.
export const BASE =
  typeof window !== "undefined" && /^(tauri:|https?:\/\/tauri\.localhost)/.test(window.location.href)
    ? "http://127.0.0.1:8765"
    : "";

/** Which engine is really talking for the picked voice ("nami" resolves to her clone or a free match). */
export interface TtsSpeaking { voice: string; engine: string; label: string; own_voice: boolean; note: string }
export interface OwnVoiceStatus {
  name: string; set_up: boolean; licensed: boolean; live: boolean; replies: boolean; offline_voice: string; problems: string[];
}
export interface TtsVoices {
  voices: TtsVoice[]; default: string; piper_available: boolean; kokoro_available: boolean;
  speaking: TtsSpeaking; own_voice: OwnVoiceStatus; live_voice_custom: boolean;
}

export interface TtsVoice {
  id: string;
  engine: "nami" | "kokoro" | "piper" | "elevenlabs" | "browser";
  name: string;
  description: string;
  license: string;
  installed: boolean;
}

export type BlockGame = "minecraft" | "luanti";
export interface McSettings { host: string; port: number; owner: string; username: string; version: string | null; game: BlockGame }
/** Luanti: where her mod is installed and whether the game is talking to NAMI right now. */
export interface LuantiView { folder: string | null; mod_installed: boolean; linked: boolean }
export interface McEvent { id: number; t: number; kind: "say" | "chat" | "info" | "action" | "error"; text: string; expression: ExpressionEvent | null }
export interface McStatus {
  health?: number; food?: number; pos?: number[]; day?: boolean; gamemode?: string; holding?: string | null;
  inventory?: string[]; players?: { name: string; distance: number | null }[];
  mobs?: { name: string; distance: number; hostile: boolean }[]; task?: string; mode?: string | null; version?: string;
}
export type McChallengeKind = "blueprint" | "hide_seek" | "protect" | "speedrun" | "hardcore";
export interface McChallengeRun {
  kind: McChallengeKind; title: string; phase: "running" | "done"; stage: string; outcome: string; result_text: string;
  elapsed: number; opts: { blueprint?: string; role?: string }; blueprint_text: string;
  splits: { key: string; label: string; t: number }[]; nami_done: boolean; tally_done: boolean;
}
export interface McChallengeView {
  catalog: Record<McChallengeKind, { title: string; icon: string; blurb: string }>;
  blueprints: Record<string, string>;
  run: McChallengeRun | null;
  records: { best: Record<string, number>; played: Record<string, number>; won: Record<string, number> };
}
export interface McRecipe {
  id: string; goal: string; text: string; wins: number; tries: number; rate: number; source: "mine" | "shared";
  learned_at: number; last_used: number;
}
export interface McSkillsView { recipes: McRecipe[]; sharing: boolean; sync_live: boolean; goals_tracked: number }
export interface McView {
  phase: "off" | "starting" | "connecting" | "playing" | "ended" | "error"; reason: string; settings: McSettings;
  status: McStatus; installed: boolean; node: boolean; spent_usd: number; events: McEvent[];
  challenge?: McChallengeView;
  skills?: { count: number; sharing: boolean };
  luanti?: LuantiView;
}

export interface ScreenState {
  active: boolean; seen: string | null; vision_provider: string | null;
  /** game mode: Tally's pick ("auto" = detect), the profile she recognised, and the game's name */
  game?: string; detected?: string | null; game_title?: string | null;
}
export interface ScreenGame { id: string; title: string }

/** A visited room's item this player doesn't have (shown as a "get this look" box). */
export interface MissingItem extends DecorItem { name: string; how: "invite" | "update" }

export interface RecapStatus {
  offer: { week: string; label: string; clips: number } | null;
  this_week: { week: string; label: string; empty: boolean; clips: number };
  mp4: boolean;
}

export interface WakeStatus {
  enabled: boolean; listening: boolean; available: boolean; reason: string | null; error: string | null;
  paused: string[]; sensitivity: number; threshold: number; peak: number; hits: number;
  cpu_ms_per_s: number | null; model: string | null;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public retryable = false, public code?: string) {
    super(message);
  }
}

export const API_BASE = BASE;

export const OUTDATED = "NAMI's background server is older than this screen. Close NAMI completely (the console window too) and open it again.";

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "Can't reach the NAMI backend. Is it running?", true);
  }
  // An old server (started before an update) doesn't know newer endpoints: its page
  // fallback answers with HTML, or 405 for a POST. Say what fixes it.
  const html = (res.headers.get("content-type") ?? "").includes("text/html");
  if (path.startsWith("/api/") && (res.status === 405 || (res.ok && html)))
    throw new ApiError(426, OUTDATED);
  if (!res.ok) {
    let msg = res.statusText;
    let retryable = res.status >= 500;
    let code: string | undefined;
    try {
      const body = await res.json();
      const d = body.detail;
      msg = typeof d === "string" ? d : d?.message ?? JSON.stringify(d);
      retryable = d?.retryable ?? retryable;
      code = typeof d?.code === "string" ? d.code : undefined;
    } catch { /* non-JSON error */ }
    throw new ApiError(res.status, msg, retryable, code);
  }
  return res.json() as Promise<T>;
}

export const post = <T>(path: string, body: unknown) =>
  call<T>(path, { method: "POST", body: JSON.stringify(body) });
export const put = <T>(path: string, body: unknown) =>
  call<T>(path, { method: "PUT", body: JSON.stringify(body) });

export interface MemoryRecord {
  id: string; text: string; category: string; kind: "fact" | "inference" | "joke_or_fiction";
  origin: "core" | "import" | "conversation" | "user" | "game"; source: string;
  status: "approved" | "pending" | "rejected"; created_at: number; use_count: number;
  last_used_at?: number | null; pinned: boolean;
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
  /** Live voice on the NAMI plan: the website bills minutes; the app ticks once a minute. */
  plan?: boolean;
  minutes_left?: number;
}

export interface PlanTick { ended: boolean; minutes_left: number; end_in_seconds: number | null }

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
  /** An action she picked that this room can't do (not performed). */
  refused_action?: SceneAction | null;
  /** Once, when the NAMI plan ran out and a free brain answered instead. */
  plan_notice?: string | null;
  /** Duo mode: both companions' lines, in the order they speak. */
  duo?: { order: DuoRole[]; lead: DuoLine | null; partner: DuoLine | null };
  /** Safety: the player said something that sounded like a crisis; `reply` is the fixed helpline text. */
  crisis?: boolean;
}

// ---- duo mode: two companions in the room, taking turns --------------------------
export type DuoRole = "lead" | "partner";
export interface DuoLine {
  id: string; name: string; reply: string; expression: ExpressionEvent;
  action: SceneAction | null; refused_action: SceneAction | null; provider: string; model: string;
}
export interface DuoSpeaker { id: string; name: string; builtin: boolean; voice: string | null; has_avatar: boolean; updated_at: number }
export interface DuoState { on: boolean; max_on_stage: number; lead: DuoSpeaker; partner: DuoSpeaker | null; partner_id: string | null }

// ---- offline mode: a model running on this PC (Ollama) ---------------------------
export interface LocalStatsView {
  load_ms: number; prompt_tokens: number; prompt_ms: number; output_tokens: number;
  output_ms: number; total_ms: number; tokens_per_s: number;
}
export interface LocalBench {
  model: string; first: LocalStatsView; warm: LocalStatsView;
  advice: { verdict: "good" | "ok" | "slow" | "unknown"; message: string };
}
export interface LocalPull { state: "downloading" | "done" | "failed"; done: number; total: number; status: string; error: string | null }
export interface LocalStatus {
  active: boolean; model: string; url: string; api: string; running: boolean; models: string[]; has_model: boolean;
  suggested: { id: string; label: string }[]; pulls: Record<string, LocalPull>;
  last: LocalStatsView | null; bench: LocalBench | null;
}

export interface SceneAction { type: "walk_to" | "camera" | "tour" | "play" | "sit" | "stand" | "move" | "pet" | "none"; target: string }
export interface SceneReport {
  location?: string; camera?: string; walking?: boolean; playing?: string; room?: string; places?: string[];
  seats?: string[]; sitting?: string; standing?: boolean;
  outfit?: string; pet?: { kind: string; name: string; doing: string } | null; decor?: string[];
  event?: { type: SceneAction["type"]; target: string; ok: boolean; detail: string };
}

// ---- console games Nami plays in an emulator on Tally's PC ---------------------
export const PS_BUTTONS = ["up", "down", "left", "right", "cross", "circle", "square", "triangle",
  "l1", "r1", "l2", "r2", "start", "select"] as const;
export type PsButton = (typeof PS_BUTTONS)[number];
export interface GamerEmulator {
  kind: string; label: string; exe: string | null; keys: Record<string, string>;
  default_keys: Record<string, string>; consoles: string[];
}
export interface GamerGame {
  id: string; title: string; path: string; emulator: string; profile: string | null;
  known: boolean; setup: string[]; setup_done: boolean;
}
export interface GamerEvent { id: number; t: number; kind: "say" | "ask" | "thought" | "info" | "error"; text: string; scene: string | null; buttons: string[] | null }
export interface GamerStatus {
  status: "idle" | "launching" | "running" | "paused" | "asking" | "stopped" | "error"; reason: string;
  /** What she asked Tally when she got stuck (status "asking"). */
  question: string | null;
  game: { id: string; title: string; emulator: string } | null; window: boolean; goal: string | null;
  moves: number; spent_usd: number; scene: string | null; supported: boolean; events: GamerEvent[];
}
export interface GamerView {
  library: { emulators: GamerEmulator[]; games: GamerGame[]; last_game: string | null };
  detected: Record<string, string>; agent: GamerStatus; vision_ready: boolean; vision_provider?: string | null; added?: string;
}

export const api = {
  config: () => call<BackendConfig>("/api/config"),
  setProvider: (chat_provider: string) => post<BackendConfig>("/api/config", { chat_provider }),
  /** Settings picks (brain, Claude model, call mode); the backend remembers them in .env. */
  setChoices: (body: { chat_provider?: string; anthropic_model?: string; call_mode?: string }) =>
    post<BackendConfig>("/api/config", body),
  duo: () => call<DuoState>("/api/duo"),
  setDuo: (partner: string | null) => post<DuoState>("/api/duo", { partner }),
  local: () => call<LocalStatus>("/api/local"),
  useLocal: (model: string, use = true) => post<LocalStatus>("/api/local", { model, use }),
  pullLocal: (model: string) => post<LocalPull>("/api/local/pull", { model }),
  benchLocal: () => post<LocalBench>("/api/local/bench", {}),
  realtimeSession: (session_id: string) =>
    post<RealtimeSessionInfo>("/api/realtime/session", { session_id }),
  planTick: (nami_call: string, ended = false) =>
    post<PlanTick>("/api/realtime/plan/minutes", { nami_call, ended }),
  chat: (session_id: string, text: string) => post<ChatReply>("/api/chat", { session_id, text }),
  turn: (session_id: string, role: "user" | "assistant", text: string, channel: "voice" | "text") =>
    post<{ expression: ExpressionEvent; state: CharacterState; reminder?: { text: string; due_local: string; repeat: string } | null;
      crisis?: boolean; reply?: string }>("/api/turns", {
      session_id, role, text, channel,
    }),
  usage: (session_id: string, model: string, usage: unknown) =>
    post<{ cost_usd: number | null; session_cost_usd: number | null }>("/api/usage", {
      session_id, model, usage,
    }),
  expression: (text: string) => post<{ expression: ExpressionEvent }>("/api/expression", { text }),
  scene: (r: SceneReport) => post<unknown>("/api/scene", r),
  validateAction: (a: SceneAction) => post<{ action: SceneAction | null }>("/api/scene/validate", a),
  ttsVoices: (picked?: string) => call<TtsVoices>(`/api/tts/voices${picked ? `?voice=${encodeURIComponent(picked)}` : ""}`),
  downloadVoice: (voice: string) => post<{ voices: TtsVoice[] }>("/api/tts/voices/download", { voice }),
  /** Synthesize speech; returns the encoded audio (wav or mp3). */
  mc: (since = 0) => call<McView>(`/api/minecraft?since=${since}`),
  mcInstall: () => post<McView>("/api/minecraft/install", {}),
  mcConnect: (s: McSettings) => post<McView>("/api/minecraft/connect", s),
  mcDisconnect: () => post<McView>("/api/minecraft/disconnect", {}),
  luantiInstall: (folder: string | null) => post<McView & { install?: { mod_dir: string; conf_changed: boolean } }>(
    "/api/luanti/install", { folder }),
  mcTalk: (text: string) => post<{ line: string | null; action: Record<string, unknown> | null; skipped?: string; crisis?: boolean; reply?: string }>("/api/minecraft/talk", { text }),
  mcSkills: () => call<McSkillsView>("/api/minecraft/skills"),
  mcSkillForget: (id: string) => call<McSkillsView>(`/api/minecraft/skills/${encodeURIComponent(id)}`, { method: "DELETE" }),
  mcSkillsForgetAll: () => call<McSkillsView>("/api/minecraft/skills", { method: "DELETE" }),
  mcSkillsSharing: (on: boolean) => post<McSkillsView>("/api/minecraft/skills/sharing", { on }),
  mcDo: (command: string) => post<{ ok: boolean; detail: string }>("/api/minecraft/do", { command }),
  mcChallenge: (op: "start" | "end" | "tally_done" | "split" | "finished" | "found",
    opts: { kind?: McChallengeKind; blueprint?: string; role?: "nami_hides" | "nami_seeks" } = {}) =>
    post<McView>("/api/minecraft/challenge", { op, ...opts }),
  screen: () => call<ScreenState>("/api/screen"),
  screenStart: (mode: "game" | "watch" = "game", game?: string) => post<ScreenState>("/api/screen/start", game ? { mode, game } : { mode }),
  screenGames: () => call<{ games: ScreenGame[]; game: string }>("/api/screen/games"),
  screenGame: (game: string) => post<ScreenState>("/api/screen/game", { game }),
  screenStop: () => post<ScreenState>("/api/screen/stop", {}),
  screenLook: (image: string, session_id?: string) =>
    post<ScreenState & { skipped: boolean; speak?: boolean; line?: string; expression?: ExpressionEvent | null }>(
      "/api/screen/look", { image, session_id }),
  sttWarmup: () => call<{ state: string; error: string | null }>("/api/stt/warmup", { method: "POST" }),
  stt: (wav: ArrayBuffer) => call<{ text: string }>("/api/stt", { method: "POST", body: wav, headers: { "content-type": "audio/wav" } }),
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
  /** Speech plus mouth shapes timed to it (lip sync that follows the words). 404 = older backend. */
  ttsTimed: async (text: string, voice: string, session_id?: string): Promise<{ audio: ArrayBuffer; visemes: unknown; source: string }> => {
    const r = await post<{ audio: string; mime: string; visemes: unknown; source: string }>("/api/tts/timed", { text, voice, session_id });
    const bin = atob(r.audio);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { audio: bytes.buffer, visemes: r.visemes, source: r.source };
  },
  // "Hey Nami" wake word (opt-in; backend/nami/voice/wake.py)
  wake: () => call<WakeStatus>("/api/wake"),
  setWake: (s: { enabled?: boolean; sensitivity?: number }) => post<WakeStatus>("/api/wake", s),
  wakePause: (reason: "speaking" | "call", on: boolean) => post<WakeStatus>("/api/wake/pause", { reason, on }),
  avatars: () => call<{ avatars: string[]; default: string | null; outfits?: string[] }>("/api/avatars"),
  decor: () => call<{ rooms: Record<string, DecorItem[]> }>("/api/decor"),
  saveDecor: (room: string, items: DecorItem[]) => put<{ room: string; items: DecorItem[] }>(`/api/decor/${encodeURIComponent(room)}`, { items }),
  rooms: () => call<{ rooms: string[] }>("/api/rooms"),
  // room codes + friend invites (idea 6; backend/nami/rooms.py)
  roomCode: (room: string) => call<{ room: string; code: string; items: number }>(`/api/rooms/code/${encodeURIComponent(room)}`),
  roomShort: (room: string) => post<{ room: string; short: string }>("/api/rooms/short", { room }),
  roomVisit: (code: string) => post<{ room: string; items: DecorItem[]; missing: MissingItem[] }>("/api/rooms/visit", { code }),
  invites: () => call<{ earned: string[]; rewards: Record<string, string>; online: boolean; message: string | null }>("/api/invites"),
  inviteCreate: () => post<{ code: string; link: string }>("/api/invites", {}),
  inviteRedeem: (code: string) => post<{ earned: string[]; new: string[] }>("/api/invites/redeem", { code }),
  // weekly "Our week" recap (idea 7; backend/nami/play/recap.py)
  recap: () => call<RecapStatus>("/api/recap"),
  recapMake: (week: "last" | "this") => post<{ file: string; seconds: number; folder: string; label: string }>("/api/recap/make", { week }),
  recapDismiss: (week: string) => post<{ ok: boolean }>("/api/recap/dismiss", { week }),
  /** A big moment in a game (or a failed room action): her own line, or fallback=true. */
  gameMoment: (m: { game: "rally" | "console" | "room" | "notice" | "trivia" | "rhythm" | "cards" | "knowme" | "watch" | "garden"; kind: string; detail: string; important?: boolean; session_id?: string }) =>
    post<{ line: string | null; expression: ExpressionEvent | null; fallback: boolean; reason: string }>("/api/game/moment", m),
  /** Save a finished game's result as one of her memories. */
  gameResult: (game: "rally" | "console", summary: string, outcome?: "nami_won" | "nami_lost" | "together_won" | "together_lost" | "draw") =>
    post<{ state?: CharacterState }>("/api/game/result", { game, summary, outcome }),
  gamer: () => call<GamerView>("/api/gamer"),
  gamerStatus: (since: number) => call<GamerStatus>(`/api/gamer/status?since=${since}`),
  gamerFrameUrl: () => `${BASE}/api/gamer/frame?t=${Date.now()}`,
  gamerEmulator: (kind: string, exe: string) => post<GamerView>("/api/gamer/emulator", { kind, exe }),
  gamerKeys: (kind: string, keys: Record<string, string>) => post<GamerView>("/api/gamer/keys", { kind, keys }),
  gamerBrowse: (what: "emulator" | "game") => post<{ path: string | null }>("/api/gamer/browse", { what }),
  gamerAddGame: (path: string, emulator: string, title?: string) =>
    post<GamerView>("/api/gamer/games", { path, emulator, title: title || null }),
  gamerRemoveGame: (id: string) => call<GamerView>(`/api/gamer/games/${encodeURIComponent(id)}`, { method: "DELETE" }),
  gamerSetup: (id: string, done: boolean) => post<GamerView>(`/api/gamer/games/${encodeURIComponent(id)}/setup`, { done }),
  gamerStart: (o: { game_id?: string; text?: string; launch?: boolean; goal?: string }) => post<GamerView>("/api/gamer/start", o),
  gamerPause: () => post<GamerStatus>("/api/gamer/pause", {}),
  gamerResume: () => post<GamerStatus>("/api/gamer/resume", {}),
  gamerStop: () => post<GamerStatus>("/api/gamer/stop", {}),
  gamerAnswer: (text: string) => post<GamerStatus>("/api/gamer/answer", { goal: text }),
  gamerGoal: (goal: string) => post<GamerStatus>("/api/gamer/goal", { goal }),
  gamerPress: (game_id: string, button: string) => post<{ button: string; key: string }>("/api/gamer/press", { game_id, button }),
  avatarUrl: (name: string) => BASE + "/avatars/" + encodeURIComponent(name),
  state: () => call<{ state: CharacterState; mood: string }>("/api/state"),
  resetState: () => post<{ state: CharacterState }>("/api/state/reset", {}),
  world: () => call<PersistentWorld>("/api/world"),
  memories: (status?: string) => call<{ memories: MemoryRecord[] }>(`/api/memories${status ? `?status=${status}` : ""}`),
  addMemory: (text: string, category = "general", kind = "fact") =>
    post<{ memory: MemoryRecord; created: boolean }>("/api/memories", { text, category, kind }),
  patchMemory: (id: string, patch: Partial<Pick<MemoryRecord, "text" | "category" | "kind" | "status" | "pinned">>) =>
    call<{ memory: MemoryRecord }>(`/api/memories/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteMemory: (id: string) => call<{ deleted: string }>(`/api/memories/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** Wipes every memory except the core file's. The phrase is the server-side guard. */
  forgetAllMemories: (opts: { keep_pinned: boolean; conversation_log: boolean }) =>
    post<{ deleted: number; turns_deleted: number; kept_core: number }>("/api/memories/forget-all",
      { confirm: "forget everything", ...opts }),
  spend: () => call<SpendTotals>("/api/spend"),
  setLimits: (daily_usd: number | null, monthly_usd: number | null) => post<SpendTotals>("/api/spend/limits", { daily_usd, monthly_usd }),
  saveWorld: (w: PersistentWorld) => put<PersistentWorld>("/api/world", w),
  turns: () => call<{ turns: Turn[] }>("/api/memory/turns"),
  deleteTurn: (id: number) => call<unknown>(`/api/memory/turns/${id}`, { method: "DELETE" }),
  clearTurns: () => call<{ deleted: number }>("/api/memory/turns", { method: "DELETE" }),
  exportUrl: () => BASE + "/api/memory/export",
};

/** App updates (backend/nami/app_update.py; the desktop shell downloads, this only shows it). */
export interface AppUpdateView {
  available: { version: string; notes: string } | null;
  dismissed: boolean;
  install: boolean;
  /** What's running that blocks a restart (game session, Minecraft run, Discord call). */
  busy: string[];
}
export const appUpdateApi = {
  get: () => call<AppUpdateView>("/api/app-update"),
  install: () => post<AppUpdateView>("/api/app-update/install", {}),
  later: () => post<AppUpdateView>("/api/app-update/later", {}),
};
