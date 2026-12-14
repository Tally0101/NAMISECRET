/**
 * "Update ready: restart now or later". The desktop shell downloads and verifies an update and
 * tells the backend (backend/nami/app_update.py); this banner only shows that and passes on the
 * player's choice. "Restart now" waits while she's in a call, a game session or a Minecraft run.
 */
import { useEffect, useState } from "react";
import { appUpdateApi, type AppUpdateView } from "../lib/api";
import type { CallPhase } from "../lib/types";

/** What's running that an update restart would cut off (pure, tested). */
export function updateBlockers(view: AppUpdateView | null, phase: CallPhase): string[] {
  const busy = [...(view?.busy ?? [])];
  if (phase !== "idle") busy.unshift("the call");
  return busy;
}

export function UpdateBanner({ phase }: { phase: CallPhase }) {
  const [view, setView] = useState<AppUpdateView | null>(null);
  const [error, setError] = useState("");
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => appUpdateApi.get().then((v) => { if (alive) setView(v); }).catch(() => {});
    load();
    const id = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (!view?.available || view.dismissed) return null;
  const busy = updateBlockers(view, phase);
  const restart = async () => {
    setError("");
    try { setView(await appUpdateApi.install()); setRestarting(true); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="update-banner" role="status">
      <strong>Update ready: NAMI {view.available.version}</strong>
      {view.available.notes && <span className="update-notes">{view.available.notes}</span>}
      {restarting ? <span>Restarting… NAMI closes for a few seconds and opens again.</span> : (
        <span className="update-actions">
          <button className="pill-btn small" disabled={busy.length > 0} onClick={() => void restart()}
                  title={busy.length ? `After ${busy.join(", ")}` : "Your memories, licence and avatars stay as they are."}>
            Restart now
          </button>
          <button className="pill-btn small ghost" onClick={() => void appUpdateApi.later().then(setView).catch(() => {})}>Later</button>
          {busy.length > 0 && <span className="hint">Restart after {busy.join(" and ")}.</span>}
        </span>
      )}
      {error && <span className="hint">{error}</span>}
    </div>
  );
}
