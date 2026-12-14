/** Backend calls for the play-together features (backend/nami/play/routes.py). */
import { API_BASE, api, call, post, put } from "../lib/api";
import type { ExpressionEvent } from "../lib/types";
import type { Question } from "./games/quiz";

export interface AchievementView {
  id: string; title: string; description: string; icon: string; reward: string | null;
  unlocked: boolean; unlocked_at: number | null; progress: number;
}
export interface PlayStatsView {
  stats: {
    games_finished: number; wins: number; losses: number; hours_played: number; clips_made: number;
    watch_hours: number; cohost_sessions: number; per_game: Record<string, { played: number; wins: number; losses: number }>;
  };
  achievements: AchievementView[];
}
export type GameName = "rally" | "trivia" | "rhythm" | "cards" | "knowme" | "console" | "garden";
export type Unlocked = { new?: AchievementView[] };

export interface CoHostSettings {
  twitch_channel: string; youtube_video_id: string; reply_every_s: number;
  mods_only: boolean; thank_events: boolean; blocklist: string[];
}
export interface CoHostFeedItem { id: number; kind: "reply" | "thanks" | "vote"; text: string; to: string | null; about: string; expression: ExpressionEvent | null }
export interface CoHostView {
  active: boolean; settings: CoHostSettings; status: string[]; youtube_ready: boolean; dropped: number; queued: number;
  chat: { user: string; text: string; platform: string }[]; feed: CoHostFeedItem[];
}

export interface ChatVoteSettings {
  vote_s: number; auto_every_s: number; options: number; cooldown_s: number; allowed: string[]; free_requests: boolean;
  points_enabled: boolean; points_keys: string[]; points_cost: number; points_ask: boolean; twitch_client_id: string;
  rewards: Record<string, string>;
}
export interface ChatVoteView {
  enabled: boolean; settings: ChatVoteSettings; queued: number;
  catalog: Record<string, { label: string; command: string; mc_only: boolean }>;
  round: { id: number; options: { key: string; label: string }[]; counts: number[]; seconds_left: number } | null;
  last: { round: number; key: string | null; label: string | null; votes: number; counts: number[]; tie?: boolean } | null;
  history: { key: string | null; label: string | null; who: string; via: string; result: string; at: number }[];
  twitch: { connected: boolean; login: string | null; status: string; listening: boolean;
    pending: { user_code: string; verification_uri: string; expires_at: number } | null };
}

export interface ClipInfo { file: string; bytes: number; at: number; auto?: boolean; caption?: string | null }

export const playApi = {
  stats: () => call<PlayStatsView>("/api/play/stats"),
  gameResult: (game: GameName, result: "win" | "loss" | "draw" | "finished", seconds: number) =>
    post<PlayStatsView & Unlocked>("/api/play/stats/game", { game, result, seconds: Math.max(0, Math.min(seconds, 86_400)) }),
  bump: (key: "watch_seconds" | "clips_made" | "cohost_sessions", n = 1) => post<Unlocked>("/api/play/stats/bump", { key, n }),
  clips: () => call<{ folder: string; mp4: boolean; clips: ClipInfo[] }>("/api/clips"),
  clipUrl: (name: string) => `${API_BASE}/api/clips/file/${encodeURIComponent(name)}`,
  deleteClip: (name: string) => call<{ deleted: string[] }>(`/api/clips/file/${encodeURIComponent(name)}`, { method: "DELETE" }),
  openClips: () => post<{ opened: boolean; folder: string }>("/api/clips/open-folder", {}),
  trivia: (topic: string, fresh = false) => post<{ topic: string; source: string; questions: Question[] }>("/api/play/trivia", { topic, fresh }),
  knowme: () => post<{ questions: Question[]; reason?: string }>("/api/play/knowme", {}),
  cohost: (since = 0) => call<CoHostView>(`/api/cohost?since=${since}`),
  cohostSettings: (s: Partial<CoHostSettings>) => put<CoHostView>("/api/cohost/settings", s),
  cohostStart: () => post<CoHostView & Unlocked>("/api/cohost/start", {}),
  cohostStop: () => post<CoHostView>("/api/cohost/stop", {}),
  cohostTest: (text: string, user = "test_viewer", kind = "message") => post<CoHostView & { kept: boolean }>("/api/cohost/test", { text, user, kind }),
  chatVote: () => call<ChatVoteView>("/api/chatvote"),
  chatVoteSettings: (s: Partial<ChatVoteSettings>) => put<ChatVoteView>("/api/chatvote/settings", s),
  chatVoteOn: (on: boolean) => post<ChatVoteView>(on ? "/api/chatvote/start" : "/api/chatvote/stop", {}),
  chatVoteRound: () => post<ChatVoteView>("/api/chatvote/round", {}),
  twitchSignIn: () => post<ChatVoteView>("/api/twitch/signin", {}),
  twitchSignOut: () => post<ChatVoteView>("/api/twitch/signout", {}),
  twitchRewards: () => post<ChatVoteView>("/api/twitch/rewards", {}),
  watchQuiet: (quiet: boolean) => post<{ quiet: boolean }>("/api/play/watch/quiet", { quiet }),
};

/** What the mini-games need from the app controller (useNami). */
export interface PlayNami {
  express: (e: ExpressionEvent) => void;
  sayLine: (line: string) => void;
  inCallNote: (note: string) => boolean;
  sessionId: () => string;
  sendText: (t: string) => Promise<void>;
}

type MomentGame = "trivia" | "rhythm" | "cards" | "knowme" | "watch" | "room" | "garden";

/**
 * Nami reacts to a mini-game moment: her face at once, then her own line (her chat brain, with
 * her personality and game memories) or the canned fallback when offline / too soon.
 */
export async function react(nami: PlayNami, game: MomentGame, kind: string, detail: string,
  fallback: string, face: ExpressionEvent, opts: { important?: boolean; speak?: boolean } = {}): Promise<string> {
  nami.express(face);
  if (nami.inCallNote(`[game moment] ${game} ${kind}: ${detail}. React briefly out loud.`)) return fallback;
  let line = fallback;
  if (opts.important) {
    try {
      const m = await api.gameMoment({ game, kind, detail, important: true, session_id: nami.sessionId() });
      if (m.line) { line = m.line; if (m.expression) nami.express(m.expression as ExpressionEvent); }
    } catch { /* offline: canned line */ }
  }
  if (opts.speak !== false) nami.sayLine(line);
  return line;
}
