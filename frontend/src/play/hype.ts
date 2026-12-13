/**
 * Auto-clips (pure, tested): Nami notices funny or hype moments herself and saves them.
 *
 * Everything that happens (game moments, what you both say, her face) adds "hype points" that
 * fade within seconds. When enough pile up close together she waits a few seconds for the
 * reaction to land, then saves the last 30 s from the clip buffer, with a caption ready to post.
 * It only reads what the app already knows: no extra AI calls, nothing leaves the PC.
 */
import type { PlayEvent } from "./bus";

export type Sensitivity = "low" | "normal" | "high";
export type HypeKind = "laugh" | "hype" | "fail" | "win" | "loss" | "loot" | "danger" | "rally" | "shock";

export interface HypeSignal { points: number; kind: HypeKind; game?: string; why: string }

/** What can feed the meter: everything on the play bus (moments, lines, results, her face). */
export type HypeInput = PlayEvent;

interface Tuning { threshold: number; cooldownMs: number }
export const TUNING: Record<Sensitivity, Tuning> = {
  low: { threshold: 8, cooldownMs: 180_000 },
  normal: { threshold: 6, cooldownMs: 90_000 },
  high: { threshold: 4.5, cooldownMs: 60_000 },
};
export const HALF_LIFE_MS = 8_000;      // a point is worth half after 8 s
export const POST_ROLL_MS = 4_000;      // wait for the reaction to land before saving
export const MIN_BUFFERED_S = 12;       // don't save a clip that's mostly empty
export const MAX_PER_HOUR = 8;

const LAUGH = /\b(a?ha(ha)+h?|he(he)+|lol+|lmf?ao+|rofl|i'?m (dying|dead|crying))\b|😂|🤣|💀/i;
const HYPE = /\b(let'?s+ go+|no way|oh my (god|gosh)|omg|holy (cow|crap|moly)|clutch|insane|unbelievable|what was that|did you see( that)?|yes+!|gg|w+o+a+h*|wow+)\b|🔥|🎉/i;
const FAIL = /\b(noo+|nooo|why+ (would|did)|i hate (this|it)|rage|are you (kidding|serious)|you'?ve got to be kidding)\b|😭|😱/i;

/** Game moments worth points (rally kinds from games/banter.ts, Minecraft kinds from minecraft/bot.mjs). */
const MOMENTS: Record<string, [number, HypeKind]> = {
  match_end: [4, "win"], match_point: [2, "hype"], streak: [2, "hype"], tied_up: [1.5, "hype"],
  long_rally: [2.5, "rally"], death: [5, "fail"], found: [4.5, "loot"], danger: [3, "danger"],
  low_health: [2.5, "danger"], respawn: [1, "fail"],
};

/** How many hype points one event is worth (null = nothing to see). */
export function scoreEvent(e: HypeInput): HypeSignal | null {
  if (e.type === "moment") {
    const m = MOMENTS[e.kind];
    if (!m) return null;
    let kind = m[1];
    if (e.kind === "match_end") kind = /tally won/i.test(e.detail) ? "loss" : "win";
    return { points: m[0], kind, game: e.game, why: e.detail };
  }
  if (e.type === "game") {
    if (e.result === "finished" || e.result === "draw") return null;
    return { points: 1.5, kind: e.result === "win" ? "loss" : "win", game: e.game, why: `${e.game} ${e.result}` };  // Tally's win = her loss
  }
  if (e.type === "expression") {
    if (e.emotion === "laughing" && e.intensity >= 0.6) return { points: 2.5, kind: "laugh", why: "she's laughing" };
    if ((e.emotion === "excited" || e.emotion === "surprised") && e.intensity >= 0.75) return { points: 2, kind: e.emotion === "excited" ? "hype" : "shock", why: e.emotion };
    if (e.emotion === "frustrated" && e.intensity >= 0.8) return { points: 1.5, kind: "fail", why: "she's fuming" };
    return null;
  }
  if (e.role === "system") return null;
  return scoreLine(e.text, e.role === "user");
}

/** Points for something one of you said: laughing, hype words, shouting. */
export function scoreLine(text: string, fromTally: boolean): HypeSignal | null {
  const t = text.trim();
  if (!t) return null;
  let points = 0;
  let kind: HypeKind = "hype";
  if (LAUGH.test(t)) { points += 2.5; kind = "laugh"; }
  if (HYPE.test(t)) points += 2;
  if (FAIL.test(t)) { points += 2; if (kind !== "laugh") kind = "fail"; }
  if (/!{2,}|\?!|!\?/.test(t)) points += 1;
  const caps = t.match(/\b[A-Z]{3,}\b/g)?.filter((w) => w !== "NAMI") ?? [];
  if (caps.length >= 2) points += 1.5;
  if (!points) return null;
  if (fromTally) points *= 1.2;            // your reaction counts a bit more than hers
  return { points: Math.min(4.5, points), kind, game: t.startsWith("⛏") ? "minecraft" : undefined, why: t.slice(0, 80) };
}

export interface ClipCall { kind: HypeKind; game?: string; why: string; score: number }

/** Adds up recent hype and says when a moment is worth an automatic clip. */
export class HypeMeter {
  private hits: { at: number; sig: HypeSignal }[] = [];
  private lastClip = -Infinity;
  private clipTimes: number[] = [];
  private lastExpression = -Infinity;
  constructor(public sensitivity: Sensitivity = "normal") {}

  /** Current hype, faded by age. */
  level(now: number): number {
    this.hits = this.hits.filter((h) => now - h.at < HALF_LIFE_MS * 5);
    return this.hits.reduce((s, h) => s + h.sig.points * Math.pow(0.5, (now - h.at) / HALF_LIFE_MS), 0);
  }

  /** Feed one event; returns a clip call when the moment just crossed the line. */
  feed(e: HypeInput, now: number, bufferedSeconds: number): ClipCall | null {
    if (e.type === "expression") {        // game points change her face constantly: count it once per 4 s
      if (now - this.lastExpression < 4000) return null;
    }
    const sig = scoreEvent(e);
    if (!sig) return null;
    if (e.type === "expression") this.lastExpression = now;
    this.hits.push({ at: now, sig });
    const score = this.level(now);
    const tune = TUNING[this.sensitivity];
    if (score < tune.threshold) return null;
    if (now - this.lastClip < tune.cooldownMs) return null;
    if (bufferedSeconds < MIN_BUFFERED_S) return null;
    this.clipTimes = this.clipTimes.filter((t) => now - t < 3_600_000);
    if (this.clipTimes.length >= MAX_PER_HOUR) return null;
    this.lastClip = now;
    this.clipTimes.push(now);
    const best = [...this.hits].sort((a, b) => b.sig.points - a.sig.points)[0].sig;
    const game = this.hits.map((h) => h.sig.game).filter(Boolean).pop();
    this.hits = [];
    return { kind: best.kind, game, why: best.why, score: Math.round(score * 10) / 10 };
  }

  /** A manual clip also counts, so she doesn't save the same moment twice. */
  noteManualClip(now: number) { this.lastClip = now; this.hits = []; }
}

const GAME_NAMES: Record<string, string> = {
  rally: "Neon Rally", minecraft: "Minecraft", trivia: "trivia", rhythm: "a rhythm game", cards: "cards",
  knowme: "Know Me", console: "a game", watch: "watch party",
};
const CAPTIONS: Record<HypeKind, string[]> = {
  laugh: ["Nami could NOT stop laughing 😂", "Nami's laugh is the best part 😂", "she lost it 💀"],
  hype: ["Nami got way too hyped 🔥", "the hype was real 🔥", "LET'S GOOO 🎉"],
  fail: ["this did not go to plan 💀", "Nami vs {game}: {game} wins 💀", "pain. 😭"],
  win: ["Nami will never let me forget this one 😤", "she cooked me in {game} 🔥", "beaten by my own AI 💀"],
  loss: ["I finally beat Nami at {game} 🏆", "Nami did not take that loss well 😂", "gg Nami 😎"],
  loot: ["Nami found diamonds and lost her mind 💎", "she actually found it 💎", "rich girl Nami 💎"],
  danger: ["Nami vs the creeper 😱", "she was NOT ready 😱", "run Nami RUN 😱"],
  rally: ["the longest rally of our lives 🏓", "neither of us would miss 🔥"],
  shock: ["her face 😱", "Nami did not expect that 😳"],
};

/** A post-ready caption with hashtags (picked by `seed` so tests stay stable). */
export function clipCaption(call: Pick<ClipCall, "kind" | "game">, seed = Math.random()): string {
  const list = CAPTIONS[call.kind];
  const game = call.game ? GAME_NAMES[call.game] ?? call.game : "this game";
  const line = list[Math.floor(seed * list.length) % list.length].replaceAll("{game}", game);
  const tags = ["#NAMI", "#AIcompanion", "#vtuber"];
  if (call.game === "minecraft") tags.push("#Minecraft");
  else if (call.game && call.game !== "watch") tags.push("#gaming");
  if (call.kind === "laugh" || call.kind === "fail") tags.push("#funny");
  return `${line}\n\n${tags.join(" ")}`;
}

/** Short words for the toast ("she's laughing", "Minecraft death"). */
export function clipReason(call: ClipCall): string {
  const g = call.game ? `${GAME_NAMES[call.game] ?? call.game} ` : "";
  const words: Record<HypeKind, string> = {
    laugh: "laughing fit", hype: "hype moment", fail: `${g}fail`, win: `${g}win`, loss: `${g}loss`,
    loot: `${g}loot`, danger: `${g}close call`, rally: "huge rally", shock: "shock moment",
  };
  return words[call.kind];
}
