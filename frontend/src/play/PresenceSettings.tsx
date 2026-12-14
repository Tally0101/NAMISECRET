/** Settings → Discord status: the off switch, "show game names", and what Discord shows now. */
import { useEffect, useRef, useState } from "react";
import { photoApi, type PresenceStatus } from "../photo/photoApi";
import { PRESENCE_HEARTBEAT_MS, presenceFor, presenceProblem, sameUpdate, type PresenceInput, type PresenceUpdate } from "./presence";

/** Keep the Discord status in step with what the app is doing. */
export function usePresence(input: PresenceInput) {
  const last = useRef<PresenceUpdate | null>(null);
  const now = presenceFor(input);
  const key = `${now.activity}|${now.title ?? ""}`;
  useEffect(() => {
    const send = () => { last.current = now; photoApi.setPresence(now.activity, now.title).catch(() => {}); };
    if (!sameUpdate(last.current, now)) send();
    const id = window.setInterval(send, PRESENCE_HEARTBEAT_MS);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

export function PresenceSettings() {
  const [s, setS] = useState<PresenceStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => photoApi.presence().then((x) => { if (alive) setS(x); }).catch((e) => alive && setErr((e as Error).message));
    load();
    const id = window.setInterval(load, 5000);
    return () => { alive = false; window.clearInterval(id); };
  }, []);
  const change = (patch: { enabled?: boolean; show_game?: boolean }) =>
    photoApi.presenceSettings(patch).then(setS).catch((e) => setErr((e as Error).message));
  const problem = presenceProblem(s?.problem ?? null);
  return (
    <section className="presence-settings">
      <h3>Discord status</h3>
      <label className="row">
        <input type="checkbox" checked={s?.enabled ?? false} disabled={!s} onChange={(e) => void change({ enabled: e.target.checked })} />
        Show “Playing … with Nami” on my Discord profile
      </label>
      <label className="row">
        <input type="checkbox" checked={s?.show_game ?? true} disabled={!s?.enabled} onChange={(e) => void change({ show_game: e.target.checked })} />
        Include the name of the game I'm playing
      </label>
      <p className="hint">
        {!s ? (err ? `Can't reach NAMI: ${err}` : "checking…")
          : !s.enabled ? "Off. Your friends don't see NAMI on your profile."
          : s.showing ? <>Friends see: <b>Playing {s.showing.details}</b> · {s.showing.state}{s.site_url_set ? " · with a “Get NAMI” button" : ""}</>
          : problem ?? "Waiting for Discord…"}
      </p>
      {s?.enabled && s.showing && problem && <p className="hint">{problem}</p>}
      <p className="hint">It only works with the Discord app open on this PC. NAMI sends Discord nothing else: no chat, no screen, no voice.</p>
    </section>
  );
}
