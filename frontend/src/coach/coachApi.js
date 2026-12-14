/**
 * Post-game coach (idea 8): after a game session she gives two wins and one gentle tip; hint-first
 * help and a no-spoilers switch. Backend: backend/nami/coach.py, docs/COACH.md.
 */
import { post, call } from "../lib/api";
export const coachApi = {
    status: () => call("/api/coach"),
    set: (s) => post("/api/coach/settings", s),
    recap: (session_id) => post("/api/coach/recap", { session_id }),
    forget: () => post("/api/coach/forget", {}),
};
/** The recap as one chat line (the card shows it nicer). */
export function recapText(r) {
    const where = r.game ? ` (${r.game})` : "";
    return `🎓 Recap${where}: ✓ ${r.wins[0]} ✓ ${r.wins[1]} → Tip: ${r.tip}`;
}
