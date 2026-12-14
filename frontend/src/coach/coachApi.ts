/**
 * Post-game coach (idea 8): after a game session she gives two wins and one gentle tip; hint-first
 * help and a no-spoilers switch. Backend: backend/nami/coach.py, docs/COACH.md.
 */
import { post, call } from "../lib/api";
import type { ExpressionEvent } from "../lib/types";

export interface CoachStatus { recap_on: boolean; no_spoilers: boolean; collecting: boolean; notes: number }
export interface Recap { wins: string[]; tip: string; line: string; game: string; source: "model" | "template" }
export type RecapReply = CoachStatus & ({ recap: Recap; expression: ExpressionEvent; cost_usd: number | null }
  | { recap: null; reason: "off" | "no session" | "still watching" | "too short" });

export const coachApi = {
  status: () => call<CoachStatus>("/api/coach"),
  set: (s: { recap?: boolean; no_spoilers?: boolean }) => post<CoachStatus>("/api/coach/settings", s),
  recap: (session_id: string) => post<RecapReply>("/api/coach/recap", { session_id }),
  forget: () => post<CoachStatus>("/api/coach/forget", {}),
};

/** The recap as one chat line (the card shows it nicer). */
export function recapText(r: Recap): string {
  const where = r.game ? ` (${r.game})` : "";
  return `🎓 Recap${where}: ✓ ${r.wins[0]} ✓ ${r.wins[1]} → Tip: ${r.tip}`;
}
