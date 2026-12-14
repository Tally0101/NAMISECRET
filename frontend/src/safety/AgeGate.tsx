/**
 * The 18+ gate, before anything else on first launch (and once for players from before it
 * existed). Under 18: NAMI stops here; only a "refused" flag is stored.
 */
import { useState } from "react";
import { canSubmit, MONTHS, yearOptions } from "./ageRules";
import { safetyApi, type AgeStatus } from "./safetyApi";
import "./safety.css";

export function AgeGate(props: { status: AgeStatus; onStatus: (s: AgeStatus) => void }) {
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try { props.onStatus(await safetyApi.answerAge(Number(year), Number(month))); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  if (props.status.refused) {
    return (
      <div className="safety-screen" role="dialog" aria-modal="true" aria-label="NAMI is for adults">
        <div className="safety-card">
          <h2>Sorry, NAMI is for adults only.</h2>
          <p>Thanks for being honest. You can close this window.</p>
          <p className="hint">If you ever need someone to talk to, in the US you can call or text 988, in the UK
            call Childline on 0800 1111, or find a free line at findahelpline.com.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="safety-screen" role="dialog" aria-modal="true" aria-label="Your date of birth">
      <form className="safety-card" onSubmit={(e) => { e.preventDefault(); if (canSubmit(month, year)) void submit(); }}>
        <h2>Before we start</h2>
        <p>When were you born?</p>
        <div className="age-row">
          <select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">Month</option>
            {MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
          </select>
          <select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">Year</option>
            {yearOptions(new Date()).map((y) => <option key={y} value={String(y)}>{y}</option>)}
          </select>
        </div>
        <p className="hint">We only keep a yes or no, never your birthday.</p>
        {error && <p className="hint error">{error}</p>}
        <div className="safety-actions">
          <button className="pill-btn" type="submit" disabled={!canSubmit(month, year) || busy}>continue</button>
        </div>
      </form>
    </div>
  );
}
