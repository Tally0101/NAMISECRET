/**
 * "What Nami learned" in Minecraft: recipes she worked out herself (backend gaming/skills.py).
 * Each one is a list of her normal commands that the game confirmed worked. Tally can forget
 * any of them. The sharing switch only records the choice: there's no recipe server yet, so
 * nothing leaves this PC (docs/SKILLS.md).
 */
import { useCallback, useEffect, useState } from "react";
import { api, type McSkillsView } from "../lib/api";

export function McSkills({ count }: { count: number }) {
  const [v, setV] = useState<McSkillsView | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const run = useCallback(async (f: () => Promise<McSkillsView>) => {
    setErr("");
    try { setV(await f()); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { if (open) void run(() => api.mcSkills()); }, [open, count, run]);

  return (
    <section>
      <h4>
        <button className="pill-btn small ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
          📘 What she learned{count ? ` (${count})` : ""} {open ? "▾" : "▸"}</button>
      </h4>
      {open && (
        <>
          {err && <p className="hint error">{err}</p>}
          <p className="hint">When something fails and she then gets it working, she keeps the steps that worked
            and uses them next time. Only her game moves are kept: no chat, names or places.</p>
          {v && v.recipes.length === 0 && <p className="hint">Nothing yet. She learns while you play.</p>}
          {v && v.recipes.length > 0 && (
            <ul className="feed">
              {v.recipes.slice(0, 20).map((r) => (
                <li key={r.id} className="info">
                  <b>{r.goal}</b>: {r.text} <span className="hint">({r.wins}/{r.tries}{r.source === "shared" ? ", shared" : ""})</span>{" "}
                  <button className="icon-btn small" title="Forget this one" onClick={() => run(() => api.mcSkillForget(r.id))}>✕</button>
                </li>
              ))}
            </ul>
          )}
          {v && (
            <div className="row wrap">
              <label className="hint" title="Not live yet: nothing is sent until the shared library launches">
                <input type="checkbox" checked={v.sharing} onChange={(e) => run(() => api.mcSkillsSharing(e.target.checked))} />
                {" "}Share what she learns to help every Nami get better (game moves only){v.sync_live ? "" : " · coming after launch"}
              </label>
              {v.recipes.length > 0 && (
                <button className="pill-btn small ghost" onClick={() => run(() => api.mcSkillsForgetAll())}>Forget all</button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
