/** The post-game recap card: two wins, one tip. Shown after Tally stops sharing a game. */
import type { Recap } from "./coachApi";

export function CoachCard(props: { recap: Recap; onClose: () => void }) {
  const r = props.recap;
  return (
    <div className="coach-card" role="dialog" aria-label="Nami's game recap">
      <div className="coach-head">
        <b>🎓 Nami's recap{r.game ? ` · ${r.game}` : ""}</b>
        <button className="pill-btn small ghost" onClick={props.onClose} aria-label="Close recap">✕</button>
      </div>
      <ul className="coach-wins">
        {r.wins.map((w, i) => <li key={i}>✓ {w}</li>)}
      </ul>
      <p className="coach-tip"><span>Tip</span> {r.tip}</p>
      <p className="hint">{r.source === "template" ? "Short version (no AI was used)." : "Made from what she watched; nothing was kept."} Turn recaps off in ✨ → 🎓 coach.</p>
    </div>
  );
}
