/**
 * Minecraft challenge modes (backend/nami/gaming/challenges.py): one click starts a game in
 * Tally's world. The backend drives her body and her reactions; this only shows the timer,
 * the splits and the buttons Tally needs (I'm done, split, end).
 */
import { useEffect, useState } from "react";
import { api, type McChallengeKind, type McView } from "../lib/api";
import { clockText, outcomeText } from "../play/chatVote";

const STAGE: Record<string, string> = {
  building: "building…", hiding: "Nami is hiding: count to 30, then go find her!", counting: "Nami is counting to 30. Hide!",
  seeking: "Nami is looking for you…", waiting_night: "waiting for nightfall", night: "🌙 night: keep her alive!",
  running: "run in progress", alive: "still alive",
};

export function McChallenges({ view, busy, run }: {
  view: McView;
  busy: boolean;
  run: (f: () => Promise<McView>) => void;
}) {
  const ch = view.challenge;
  const [blueprint, setBlueprint] = useState("");
  const [role, setRole] = useState<"nami_hides" | "nami_seeks">("nami_hides");
  const [now, setNow] = useState(() => Date.now());
  const r = ch?.run ?? null;
  const live = r?.phase === "running";
  useEffect(() => {
    if (!live) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [live]);
  // the panel polls every few seconds; tick the clock locally in between
  const [base, setBase] = useState({ elapsed: 0, at: Date.now() });
  useEffect(() => { if (r) setBase({ elapsed: r.elapsed, at: Date.now() }); }, [r?.elapsed]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ch) return null;
  const elapsed = live ? base.elapsed + (now - base.at) / 1000 : r?.elapsed ?? 0;
  const start = (kind: McChallengeKind) => run(() => api.mcChallenge("start", {
    kind, ...(kind === "blueprint" && blueprint ? { blueprint } : {}), ...(kind === "hide_seek" ? { role } : {}),
  }));

  return (
    <section className="mc-challenges">
      <h4>Challenges</h4>
      {r && (
        <div className={`challenge-run ${r.phase}`}>
          <b>{ch.catalog[r.kind].icon} {r.title}</b> · ⏱ {clockText(elapsed)}
          {live ? <span> · {STAGE[r.stage] ?? r.stage}</span> : <span> · {outcomeText(r.outcome)} {r.result_text}</span>}
          {r.kind === "blueprint" && <div className="hint">Blueprint: {r.blueprint_text}</div>}
          {r.kind === "speedrun" && r.splits.length > 0 && (
            <ol className="splits">{r.splits.map((s) => <li key={s.key}>{s.label} <b>{clockText(s.t)}</b></li>)}</ol>
          )}
          {live && (
            <div className="row wrap">
              {r.kind === "blueprint" && <button className="pill-btn small" disabled={busy} onClick={() => run(() => api.mcChallenge("tally_done"))}>✅ I finished mine</button>}
              {r.kind === "speedrun" && <>
                <button className="pill-btn small ghost" disabled={busy} onClick={() => run(() => api.mcChallenge("split"))}>⏱ split</button>
                <button className="pill-btn small" disabled={busy} onClick={() => run(() => api.mcChallenge("finished"))}>🏁 we beat it</button>
              </>}
              {r.kind === "hide_seek" && r.opts.role === "nami_hides" && <button className="pill-btn small ghost" disabled={busy} onClick={() => run(() => api.mcChallenge("found"))}>👀 found her</button>}
              <button className="pill-btn small ghost" disabled={busy} onClick={() => run(() => api.mcChallenge("end"))}>⏹ end</button>
            </div>
          )}
        </div>
      )}
      {!live && (
        <ul className="challenge-list">
          {(Object.keys(ch.catalog) as McChallengeKind[])
            .filter((k) => !(k === "speedrun" && view.settings.game === "luanti"))   // splits are Minecraft items
            .map((k) => (
            <li key={k}>
              <button className="pill-btn small" disabled={busy} onClick={() => start(k)}>{ch.catalog[k].icon} {ch.catalog[k].title}</button>
              <span className="hint"> {ch.catalog[k].blurb}
                {k === "speedrun" && ch.records.best.speedrun ? ` Best: ${clockText(ch.records.best.speedrun)}.` : ""}
                {k === "hardcore" && ch.records.best.hardcore ? ` Longest: ${clockText(ch.records.best.hardcore)}.` : ""}
              </span>
              {k === "blueprint" && (
                <select value={blueprint} onChange={(e) => setBlueprint(e.target.value)} title="Blueprint">
                  <option value="">random blueprint</option>
                  {Object.keys(ch.blueprints).map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              )}
              {k === "hide_seek" && (
                <select value={role} onChange={(e) => setRole(e.target.value as "nami_hides" | "nami_seeks")} title="Who hides">
                  <option value="nami_hides">Nami hides</option>
                  <option value="nami_seeks">Nami seeks</option>
                </select>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
