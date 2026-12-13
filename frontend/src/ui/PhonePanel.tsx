// Phone companion (feature 20), PC side: switch the home-network phone page on, pair phones, remove them.
import { useEffect, useState } from "react";
import { call, post } from "../lib/api";

export interface PhoneView {
  enabled: boolean;
  running: boolean;
  error: string | null;
  port: number;
  urls: string[];
  devices: { id: string; name: string; created_at: number; last_seen: number | null }[];
  pairing: { code: string; expires_in: number } | null;
}

const phoneApi = {
  get: () => call<PhoneView>("/api/phone"),
  enable: (enabled: boolean) => post<PhoneView>("/api/phone/enable", { enabled }),
  pair: () => post<PhoneView>("/api/phone/pair", {}),
  cancel: () => call<PhoneView>("/api/phone/pair", { method: "DELETE" }),
  remove: (id: string) => call<PhoneView>(`/api/phone/devices/${id}`, { method: "DELETE" }),
};

/** The address the phone opens; the code rides in the #fragment, which is never sent to a server. */
export function pairLink(url: string, code: string): string {
  return `${url}#pair=${code}`;
}

function ago(t: number | null): string {
  if (!t) return "never";
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t * 1000).toLocaleDateString();
}

export function PhonePanel() {
  const [v, setV] = useState<PhoneView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState<string>("");
  const [qr, setQr] = useState<string | null>(null);

  const run = async (f: () => Promise<PhoneView>) => {
    setBusy(true); setError(null);
    try { setV(await f()); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  useEffect(() => { void run(phoneApi.get); }, []);
  // while a code is showing, refresh so the countdown and "paired!" update
  useEffect(() => {
    if (!v?.pairing) return;
    const id = setInterval(() => { phoneApi.get().then(setV).catch(() => {}); }, 3000);
    return () => clearInterval(id);
  }, [v?.pairing?.code]);
  useEffect(() => { if (v?.urls.length && !v.urls.includes(url)) setUrl(v.urls[0]); }, [v?.urls.join()]);
  useEffect(() => {
    if (!v?.pairing || !url) { setQr(null); return; }
    const link = pairLink(url, v.pairing.code);
    import("qrcode").then((q) => q.default.toDataURL(link, { margin: 1, width: 220 })).then(setQr).catch(() => setQr(null));
  }, [v?.pairing?.code, url]);

  if (!v) return <p className="hint">{error ?? "loading…"}</p>;
  return (
    <div className="phone-panel">
      <p className="hint">Text your companion from your phone when you're away from the PC. Your phone has to be on the same Wi-Fi as this PC, and NAMI has to be open here.</p>
      <label className="check">
        <input type="checkbox" checked={v.enabled} disabled={busy} onChange={(e) => void run(() => phoneApi.enable(e.target.checked))} />
        Let my phone connect (home network only)
      </label>
      {v.error && <p className="hint error">{v.error}</p>}
      {v.enabled && v.running && (
        <>
          <p className="hint">Phone page: {v.urls.length ? <code>{url}</code> : "couldn't find this PC's home-network address"}</p>
          {v.urls.length > 1 && (
            <select value={url} onChange={(e) => setUrl(e.target.value)}>
              {v.urls.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          )}
          {v.pairing ? (
            <div className="pair-box">
              {qr && <img src={qr} alt="QR code to open the phone page and pair" width={220} height={220} />}
              <p>Scan with your phone's camera, or open the address above and type:</p>
              <p className="pair-code">{v.pairing.code}</p>
              <p className="hint">Works once, for {Math.max(0, Math.ceil(v.pairing.expires_in / 60))} more min.</p>
              <button className="pill-btn ghost small" onClick={() => void run(phoneApi.cancel)}>cancel</button>
            </div>
          ) : (
            <button className="pill-btn" disabled={busy} onClick={() => void run(phoneApi.pair)}>pair a phone</button>
          )}
          <p className="hint">The first time, Windows may ask whether Python can use the network: allow <b>Private networks</b> only.</p>
        </>
      )}
      <h3>Paired phones</h3>
      {v.devices.length === 0 ? <p className="hint">None yet.</p> : (
        <ul className="turns">
          {v.devices.map((d) => (
            <li key={d.id}>
              <span>📱 {d.name} · last seen {ago(d.last_seen)}</span>
              <button className="pill-btn danger small" onClick={() => void run(() => phoneApi.remove(d.id))}>remove</button>
            </li>
          ))}
        </ul>
      )}
      <p className="hint">Removing a phone signs it out at once. Texts are saved on this PC like your other chats (🧠 memory panel). The phone link is plain HTTP on your Wi-Fi; for encryption or use away from home, see docs/PHONE.md (Tailscale).</p>
      {error && <p className="hint error">{error}</p>}
    </div>
  );
}
