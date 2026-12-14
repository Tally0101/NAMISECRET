/** Settings → "Hey Nami": opt-in switch, sensitivity, and what the listener is doing right now. */
import { useEffect, useState } from "react";
import type { WakeStatus } from "../lib/api";

export function WakeSettings(props: {
  wake: WakeStatus | null;
  setWake: (s: { enabled?: boolean; sensitivity?: number }) => Promise<WakeStatus>;
  refresh: () => void;
}) {
  const w = props.wake;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sens, setSens] = useState(w?.sensitivity ?? 0.5);
  useEffect(() => { if (w) setSens(w.sensitivity); }, [w?.sensitivity]);
  // the score meter and CPU figure change while listening: refresh while this section is open
  useEffect(() => {
    if (!w?.enabled) return;
    const t = window.setInterval(props.refresh, 1500);
    return () => window.clearInterval(t);
  }, [w?.enabled]);   // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (s: { enabled?: boolean; sensitivity?: number }) => {
    setBusy(true); setErr(null);
    try {
      const r = await props.setWake(s);
      if (s.enabled && !r.enabled) setErr(r.error ?? r.reason ?? "couldn't turn it on");
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  if (!w) return <><h3>"Hey Nami"</h3><p className="hint">Needs a newer NAMI background server (restart NAMI).</p></>;
  return (
    <>
      <h3>"Hey Nami"</h3>
      <label className="row">
        <input type="checkbox" checked={w.enabled} disabled={busy || (!w.available && !w.enabled)}
          onChange={(e) => void run({ enabled: e.target.checked })} />
        Start a call when I say "Hey Nami"
      </label>
      <p className="hint">
        Off unless you turn it on. When on, this PC's microphone is checked here on your computer for her name;
        nothing is recorded or sent anywhere until you say it. A 👂 dot in the top bar shows it's listening.
        It pauses while she talks, during calls, and while she's in a Discord call.
      </p>
      {!w.available && <p className="hint warn">Not available yet: {w.reason}</p>}
      {err && <p className="hint warn">{err}</p>}
      {w.enabled && (
        <>
          <label>Sensitivity
            <input type="range" min={0} max={1} step={0.05} value={sens}
              onChange={(e) => setSens(Number(e.target.value))}
              onPointerUp={() => void run({ sensitivity: sens })} onKeyUp={() => void run({ sensitivity: sens })} />
          </label>
          <p className="hint">
            Lower it if game chat wakes her by mistake; raise it if she misses you. {" "}
            {w.listening
              ? <>Listening · last few seconds' best match {Math.round(w.peak * 100)}% (needs {Math.round(w.threshold * 100)}%)</>
              : <>Paused{w.paused.length ? ` (${w.paused.join(", ")})` : w.error ? ` (${w.error})` : ""}</>}
            {w.cpu_ms_per_s != null && <> · uses {w.cpu_ms_per_s.toFixed(1)} ms of CPU per second of audio (measured on this PC)</>}
          </p>
        </>
      )}
    </>
  );
}
