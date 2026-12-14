/** What a plan voice call should do after the website's minute tick (pure, tested). */
import type { PlanTick } from "../lib/api";

export type PlanTickStep = "end" | "goodbye" | null;

export function planTickStep(t: PlanTick, warned: boolean): PlanTickStep {
  if (t.ended) return "end";
  if (t.end_in_seconds != null && !warned) return "goodbye";
  return null;
}

/** She says goodbye in her own words; the app never cuts her off without warning. */
export const GOODBYE_NOTE =
  "[app] The NAMI plan's voice time runs out in about a minute, so this call is ending soon. " +
  "Wrap up warmly and briefly in character, and mention you can keep chatting by text.";

export const ENDED_LINE = "The plan's voice time is used up for now, so the call ended. Text chat still works.";

/** Start errors that mean "plan voice time is used up": the free call can take over. */
export const isAllowanceCode = (code?: string) => !!code && code.startsWith("allowance_");
