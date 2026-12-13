/**
 * Nami's in-game reactions for Neon Rally.
 *
 * Every event gets an instant expression + gesture (local, free). Only big moments
 * (start, streaks, a long rally, a comeback or tie, match point, the end) carry a
 * `moment`: the app asks her real chat brain for a line about it, with her personality
 * and what she remembers about past matches. The canned `line` is only the fallback
 * for when that can't run (offline, spending limit, too soon after the last one).
 */
import type { Emotion, Gesture } from "../lib/types";
import { rng, type RallyEvent, type Side } from "./rally";

export interface Moment { kind: string; detail: string; important: boolean }
export interface Reaction { emotion: Emotion; intensity: number; gesture: Gesture; line?: string; moment?: Moment }

const LINES = {
  start: ["ok ok, paddles up. no crying", "first to 7. I'm warmed up, are you?", "let's gooo, show me what you got"],
  namiStreak: ["hehe, I'm on fire~", "that's three in a row, just saying", "yoink. and yoink. and yoink"],
  tallyStreak: ["ok who taught you that", "three?? I'm locking in now", "rude. you're on a run"],
  longRally: ["this rally is insane", "we could do this all night", "come onnn, miss already!"],
  matchPoint: ["match point… no pressure~", "one more and it's over"],
  close: ["it's tied?? locking in", "ok now it's serious"],
  namiWins: ["GG! I win~ rematch?", "and that's the game ✨ good one though", "winner winner! you were close"],
  tallyWins: ["noooo. GG, you earned that", "ok you're actually good. rematch. now.", "GG… I'll get you next time"],
};

const who = (s: Side) => (s === 1 ? "you (Nami)" : "Tally");

export class Banter {
  private r: () => number;
  private last = new Map<string, number>();
  private streak: { side: Side | null; n: number } = { side: null, n: 0 };
  private saidMatchPoint = false;
  private saidTie = -1;
  constructor(seed = 5, private difficulty = "normal") { this.r = rng(seed); }

  private pick(kind: keyof typeof LINES): string {
    const list = LINES[kind];
    let i = Math.floor(this.r() * list.length);
    if (list.length > 1 && i === this.last.get(kind)) i = (i + 1) % list.length; // no instant repeats
    this.last.set(kind, i);
    return list[i];
  }

  start(): Reaction {
    return { emotion: "excited", intensity: 0.7, gesture: "smirk", line: this.pick("start"),
      moment: { kind: "match_start", detail: `new match, first to 7, you're on ${this.difficulty}`, important: true } };
  }

  react(e: RallyEvent): Reaction | null {
    if (e.type === "hit") {
      if (e.hits === 12) return { emotion: "excited", intensity: 0.6, gesture: "lean_in", line: this.pick("longRally"),
        moment: { kind: "long_rally", detail: "a 12-hit rally and still going", important: false } };
      return null;
    }
    if (e.type === "game_over") {
      const [t, n] = e.score;
      const won = e.winner === 1;
      return won
        ? { emotion: "smug", intensity: 0.8, gesture: "cheer", line: this.pick("namiWins"),
            moment: { kind: "match_end", detail: `you won ${n}-${t} on ${this.difficulty}`, important: true } }
        : { emotion: "laughing", intensity: 0.6, gesture: "sheepish", line: this.pick("tallyWins"),
            moment: { kind: "match_end", detail: `Tally won ${t}-${n} against you on ${this.difficulty}`, important: true } };
    }
    if (e.type !== "point") return null;
    const [t, n] = e.score;
    const nami = e.scorer === (1 as Side);
    this.streak = this.streak.side === e.scorer ? { side: e.scorer, n: this.streak.n + 1 } : { side: e.scorer, n: 1 };
    const score = `Tally ${t}, you ${n}`;
    const base: Reaction = nami
      ? { emotion: "playful", intensity: 0.6, gesture: e.hits > 8 ? "cheer" : "smirk" }
      : { emotion: e.hits > 8 ? "surprised" : "annoyed", intensity: 0.5, gesture: e.hits > 8 ? "recoil" : "facepalm" };
    if (t === n && t >= 4 && this.saidTie !== t) {
      this.saidTie = t;
      return { emotion: "focused", intensity: 0.7, gesture: "lean_in", line: this.pick("close"),
        moment: { kind: "tied_up", detail: `${who(e.scorer)} just tied it, ${score}`, important: false } };
    }
    if (Math.max(t, n) === 6 && t !== n && !this.saidMatchPoint) {
      this.saidMatchPoint = true;
      return { ...base, gesture: "smirk", line: this.pick("matchPoint"),
        moment: { kind: "match_point", detail: `match point for ${n > t ? "you" : "Tally"}, ${score}`, important: false } };
    }
    if (this.streak.n === 3) {
      return { ...base, line: this.pick(nami ? "namiStreak" : "tallyStreak"),
        moment: { kind: "streak", detail: `${who(e.scorer)} scored 3 points in a row, ${score}`, important: false } };
    }
    return base; // ordinary point: just her face, no words
  }
}
