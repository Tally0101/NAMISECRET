/**
 * Study / work buddy timer (pomodoro style). Pure state machine: the hook
 * ticks it once a second and reacts to the events it returns (Nami sits at
 * her desk, goes quiet, cheers at the break...). Saved to localStorage so a
 * reload doesn't lose a session.
 */

export interface FocusPlan { work: number; brk: number; longBrk: number; rounds: number }   // minutes
export type FocusPhase = "off" | "focus" | "break" | "done";

export interface FocusState {
  phase: FocusPhase;
  round: number;           // 1-based round in progress (or just finished, during its break)
  endsAt: number;          // ms timestamp when the phase ends
  pausedLeft: number | null; // ms left while paused
  startedAt: number;       // ms when this focus round began
  task: string;
  nudge: boolean;          // Tally asked to be nudged if they drift (needs screen sharing)
  plan: FocusPlan;
}

export type FocusEvent =
  | { type: "focus_start"; round: number }
  | { type: "break_start"; round: number; minutes: number; long: boolean; focusedMin: number }
  | { type: "done"; rounds: number; focusedMin: number };

export const PRESETS: { name: string; plan: FocusPlan }[] = [
  { name: "25 / 5 classic", plan: { work: 25, brk: 5, longBrk: 15, rounds: 4 } },
  { name: "50 / 10 deep work", plan: { work: 50, brk: 10, longBrk: 20, rounds: 3 } },
  { name: "15 / 3 quick", plan: { work: 15, brk: 3, longBrk: 10, rounds: 4 } },
];

export const OFF: FocusState = {
  phase: "off", round: 0, endsAt: 0, pausedLeft: null, startedAt: 0, task: "", nudge: false, plan: PRESETS[0].plan,
};

const MIN = 60_000;

export function clampPlan(p: FocusPlan): FocusPlan {
  const c = (v: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, Number(v) || lo)));
  return { work: c(p.work, 1, 180), brk: c(p.brk, 1, 60), longBrk: c(p.longBrk, 1, 60), rounds: c(p.rounds, 1, 12) };
}

export function startFocus(plan: FocusPlan, now: number, task = "", nudge = false): FocusState {
  const p = clampPlan(plan);
  return { phase: "focus", round: 1, endsAt: now + p.work * MIN, pausedLeft: null, startedAt: now,
           task: task.trim().slice(0, 80), nudge, plan: p };
}

export function pause(s: FocusState, now: number): FocusState {
  if (s.phase === "off" || s.phase === "done" || s.pausedLeft !== null) return s;
  return { ...s, pausedLeft: Math.max(0, s.endsAt - now) };
}

export function resume(s: FocusState, now: number): FocusState {
  if (s.pausedLeft === null) return s;
  return { ...s, endsAt: now + s.pausedLeft, pausedLeft: null };
}

export const msLeft = (s: FocusState, now: number) =>
  s.pausedLeft !== null ? s.pausedLeft : Math.max(0, s.endsAt - now);

/** Advance: returns the new state and what just happened (if anything). Skip = end the phase now. */
export function tick(s: FocusState, now: number, skip = false): { state: FocusState; event: FocusEvent | null } {
  if (s.phase === "off" || s.phase === "done" || (s.pausedLeft !== null && !skip)) return { state: s, event: null };
  if (!skip && now < s.endsAt) return { state: s, event: null };
  const end = skip ? now : s.endsAt;
  if (s.phase === "focus") {
    const focusedMin = Math.round(((end - s.startedAt) / MIN) * 10) / 10;
    if (s.round >= s.plan.rounds) {
      return { state: { ...s, phase: "done", pausedLeft: null, endsAt: end },
               event: { type: "done", rounds: s.round, focusedMin } };
    }
    const long = s.round % 4 === 0;
    const minutes = long ? s.plan.longBrk : s.plan.brk;
    return { state: { ...s, phase: "break", endsAt: end + minutes * MIN, pausedLeft: null },
             event: { type: "break_start", round: s.round, minutes, long, focusedMin } };
  }
  const round = s.round + 1;
  return { state: { ...s, phase: "focus", round, endsAt: end + s.plan.work * MIN, startedAt: end, pausedLeft: null },
           event: { type: "focus_start", round } };
}

export function fmt(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// Things Nami says (free, local; an AI line is tried first when a model is set up)
export const LINES = {
  start: ["okay, focus mode! I'll be at my desk studying too. you got this",
          "timer's on. phones down, let's lock in together",
          "alright, quiet mode. I'm right here if you need me"],
  break: ["break time! stretch, drink some water, look at something far away",
          "nice, round done! get up for a sec, your back will thank you",
          "you did it! five minutes of doing absolutely nothing, go"],
  back: ["okay, break's over. back to it, I believe in you",
         "round {n}, let's go. same energy as last time",
         "and we're back. tiny steps, you've got this"],
  done: ["that's the whole session done! you focused for {m} minutes, I'm actually so proud",
         "finished! {m} minutes of real work. go treat yourself to something"],
} as const;

export const pick = (lines: readonly string[], vars: Record<string, string | number> = {}, r = Math.random()) =>
  lines[Math.floor(r * lines.length) % lines.length].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
