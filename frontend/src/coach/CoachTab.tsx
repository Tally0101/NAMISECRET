/** ✨ panel → 🎓 coach: the two switches and what they do. */
import { useEffect, useState } from "react";
import { coachApi, type CoachStatus } from "./coachApi";

export function CoachTab() {
  const [s, setS] = useState<CoachStatus | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { coachApi.status().then(setS).catch((e: Error) => setErr(e.message)); }, []);
  const set = async (v: { recap?: boolean; no_spoilers?: boolean }) => {
    try { setS(await coachApi.set(v)); setErr(""); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="play-list">
      <p className="hint">Share your game with 🖥 and Nami watches along. When you stop, she gives a short, friendly recap: two things you did well and one tip. Ask her “how do I beat this?” and she gives a small hint first, then the full answer if you ask again.</p>
      {s && (
        <>
          <label className="row"><input type="checkbox" checked={s.recap_on} onChange={(e) => void set({ recap: e.target.checked })} />
            Recap after each game session</label>
          <label className="row"><input type="checkbox" checked={s.no_spoilers} onChange={(e) => void set({ no_spoilers: e.target.checked })} />
            No spoilers (story, twists, endings, secret areas stay secret)</label>
          {s.collecting && <p className="hint">Watching now: {s.notes} notes so far (kept in memory only, gone after the recap).</p>}
        </>
      )}
      <p className="hint">Privacy: her notes of what she saw stay in this PC's memory only and are deleted as soon as the recap is made, or after 15 minutes. Nothing goes in her long-term memory.</p>
      {err && <p className="hint warn">{err}</p>}
    </div>
  );
}
