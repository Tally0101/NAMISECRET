/**
 * Nami's in-game reactions for Neon Rally: an expression + gesture for every
 * moment, and a short line now and then. Local and instant (no model call, no
 * cost); playful trash talk, never mean, good sport when she loses.
 */
import type { Emotion, Gesture } from "../lib/types";
import { rng, type RallyEvent, type Side } from "./rally";

export interface Reaction { emotion: Emotion; intensity: number; gesture: Gesture; line?: string }

const LINES = {
  start: ["ok ok, paddles up. no crying", "first to 7. I'm warmed up, are you?", "let's gooo, show me what you got"],
  namiScores: ["hehe, too slow~", "that one's mine!", "did you blink?", "point Nami ✨", "yoink"],
  tallyScores: ["hey!! I wasn't ready", "ok that was clean, I'll allow it", "rude. nice shot though", "lucky bounce. probably", "ugh, fine"],
  longRally: ["this rally is insane", "we could do this all night", "come onnn, miss already!"],
  matchPoint: ["match point… no pressure~", "one more and it's over"],
  close: ["it's tied?? locking in", "ok now it's serious"],
  namiWins: ["GG! I win~ rematch?", "and that's the game ✨ good one though", "winner winner! you were close"],
  tallyWins: ["noooo. GG, you earned that", "ok you're actually good. rematch. now.", "GG… I'll get you next time"],
};

export class Banter {
  private r: () => number;
  private last = new Map<string, number>();
  private sinceLine = 0;
  constructor(seed = 5) { this.r = rng(seed); }

  private pick(kind: keyof typeof LINES): string {
    const list = LINES[kind];
    let i = Math.floor(this.r() * list.length);
    if (list.length > 1 && i === this.last.get(kind)) i = (i + 1) % list.length; // no instant repeats
    this.last.set(kind, i);
    this.sinceLine = 0;
    return list[i];
  }

  /** Talk on big moments, otherwise roughly every other point. */
  private chatty(always: boolean) { this.sinceLine++; return always || this.sinceLine >= 2 || this.r() < 0.45; }

  start(): Reaction { return { emotion: "excited", intensity: 0.7, gesture: "smirk", line: this.pick("start") }; }

  react(e: RallyEvent): Reaction | null {
    if (e.type === "hit") {
      if (e.hits === 12) return { emotion: "excited", intensity: 0.6, gesture: "lean_in", line: this.pick("longRally") };
      return null;
    }
    if (e.type === "game_over") {
      return e.winner === 1
        ? { emotion: "smug", intensity: 0.8, gesture: "cheer", line: this.pick("namiWins") }
        : { emotion: "laughing", intensity: 0.6, gesture: "sheepish", line: this.pick("tallyWins") };
    }
    if (e.type !== "point") return null;
    const [t, n] = e.score;
    const nami = e.scorer === (1 as Side);
    if (t === n && t >= 4) return { emotion: "focused", intensity: 0.7, gesture: "lean_in", line: this.pick("close") };
    if (Math.max(t, n) === 6 && t !== n && this.chatty(false))
      return { emotion: nami ? "playful" : "concerned", intensity: 0.6, gesture: "smirk", line: this.pick("matchPoint") };
    return nami
      ? { emotion: "playful", intensity: 0.6, gesture: e.hits > 8 ? "cheer" : "smirk", line: this.chatty(e.hits > 8) ? this.pick("namiScores") : undefined }
      : { emotion: e.hits > 8 ? "surprised" : "annoyed", intensity: 0.5, gesture: e.hits > 8 ? "recoil" : "facepalm", line: this.chatty(false) ? this.pick("tallyScores") : undefined };
  }
}
