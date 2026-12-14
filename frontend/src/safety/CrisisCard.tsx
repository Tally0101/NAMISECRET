/**
 * Shown when the player says something that sounds like a crisis. The text is fixed (from the
 * backend, never generated). It can't be closed for the first 10 seconds.
 */
import { useEffect, useState } from "react";
import "./safety.css";

export const CRISIS_HOLD_S = 10;

export function CrisisCard(props: { text: string; onClose: () => void }) {
  const [left, setLeft] = useState(CRISIS_HOLD_S);
  useEffect(() => {
    if (left <= 0) return;
    const id = window.setTimeout(() => setLeft((x) => x - 1), 1000);
    return () => window.clearTimeout(id);
  }, [left]);
  const lines = props.text.split("\n");
  return (
    <div className="safety-screen crisis" role="alertdialog" aria-modal="true" aria-labelledby="crisis-title">
      <div className="safety-card">
        <h2 id="crisis-title">You matter. Help is here.</h2>
        {lines.map((l, i) => <p key={i} className={l.startsWith("•") ? "crisis-line" : ""}>{l}</p>)}
        <p className="hint">Nothing you said was saved by this safety check.</p>
        <div className="safety-actions">
          <a className="pill-btn" href="https://findahelpline.com" target="_blank" rel="noreferrer">find a helpline</a>
          <button className="pill-btn ghost" disabled={left > 0} onClick={props.onClose}>
            {left > 0 ? `close (${left})` : "close"}
          </button>
        </div>
      </div>
    </div>
  );
}
