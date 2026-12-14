/**
 * Settings → Privacy & help: crash reports and anonymous usage counts (both off by default),
 * "Copy diagnostics" for support, and what NAMI does when someone's in crisis.
 * ConsentChoices is also the last step of the welcome.
 */
import { useEffect, useState } from "react";
import { diagnosticsText, safetyApi, type TelemetryStatus } from "./safetyApi";

export function ConsentChoices(props: { compact?: boolean }) {
  const [s, setS] = useState<TelemetryStatus | null>(null);
  useEffect(() => { safetyApi.telemetry().then(setS).catch(() => {}); }, []);
  const change = (patch: { crash_reports?: boolean; usage_counts?: boolean }) =>
    safetyApi.setTelemetry(patch).then(setS).catch(() => {});
  return (
    <div className="consent">
      {!props.compact && <p className="hint">Help make NAMI better? Both are off unless you tick them, and you can change this in ⚙ Settings.</p>}
      <label className="row">
        <input type="checkbox" checked={s?.crash_reports ?? false} disabled={!s} onChange={(e) => void change({ crash_reports: e.target.checked })} />
        Send crash reports (what broke, never your chats, name or files)
      </label>
      <label className="row">
        <input type="checkbox" checked={s?.usage_counts ?? false} disabled={!s} onChange={(e) => void change({ usage_counts: e.target.checked })} />
        Send anonymous usage counts (which features get opened, no IDs)
      </label>
      {s && !s.crash_available && !s.usage_available && props.compact && (
        <p className="hint">This copy of NAMI has nowhere to send them yet, so nothing leaves your PC either way.</p>
      )}
    </div>
  );
}

export function PrivacySettings(props: { quality: string; fps: number | null; brain: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async () => {
    try {
      const d = await safetyApi.diagnostics();
      const text = diagnosticsText(d, { ...props, gpu: gpuName() });
      await navigator.clipboard.writeText(text);
      setCopied(`Copied ${d.log.length} log lines. Paste them into your message to support.`);
    } catch (e) {
      setCopied(`Couldn't copy: ${(e as Error).message}`);
    }
  };
  return (
    <section className="privacy-settings">
      <h3>Privacy & help</h3>
      <ConsentChoices compact />
      <button className="pill-btn ghost" onClick={() => void copy()}>copy diagnostics</button>
      {copied && <p className="hint">{copied}</p>}
      <p className="hint">Diagnostics are your NAMI version, graphics and the last log lines, with your user
        folder, e-mails and keys removed. Nothing is sent: you paste it where you want.</p>
      <h3>Safety</h3>
      <p className="hint">Nami is an AI, not a person. If you mention suicide or self-harm, NAMI stops the
        conversation and shows free helplines (988 in the US, Samaritans 116 123 in the UK). Only a monthly
        count is kept, never what you said. No detector is perfect: if you're in danger, call your local
        emergency number.</p>
    </section>
  );
}

function gpuName(): string | null {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)).slice(0, 80) : null;
  } catch { return null; }
}
