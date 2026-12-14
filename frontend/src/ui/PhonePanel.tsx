// Phone companion (feature 20), PC side: switch the home-network phone page on, pair phones, remove them.
import { useEffect, useState } from "react";
import { call, post } from "../lib/api";

export interface PhoneView {
  enabled: boolean;
  running: boolean;
  error: string | null;
  port: number;
  urls: string[];
  devices: { id: string; name: string; created_at: number; last_seen: number | null; notifications?: boolean }[];
  pairing: { code: string; expires_in: number } | null;
  https: boolean;
  https_name: string | null;
  notify: NotifyView | null;
}

export type NotifyKind = "reminder" | "reply" | "recap" | "build";
export interface NotifyView {
  channel: "push" | "discord" | "off";
  kinds: Record<NotifyKind, boolean>;
  quiet_start: string;
  quiet_end: string;
  daily_cap: number;
  details: boolean;
  sent_today: number;
  discord_ready: boolean;
}

const KIND_LABEL: Record<NotifyKind, string> = {
  reminder: "Reminders and alarms you set",
  reply: "Her answer, when you closed the phone page before it came",
  recap: "Your weekly recap video is ready",
  build: "She finished a Minecraft build",
};

const phoneApi = {
  get: () => call<PhoneView>("/api/phone"),
  enable: (enabled: boolean) => post<PhoneView>("/api/phone/enable", { enabled }),
  pair: () => post<PhoneView>("/api/phone/pair", {}),
  cancel: () => call<PhoneView>("/api/phone/pair", { method: "DELETE" }),
  remove: (id: string) => call<PhoneView>(`/api/phone/devices/${id}`, { method: "DELETE" }),
  https: (enabled: boolean) => post<PhoneView>("/api/phone/https", { enabled }),
  notify: (patch: Partial<Omit<NotifyView, "kinds">> & { kinds?: Partial<Record<NotifyKind, boolean>> }) =>
    post<PhoneView>("/api/phone/notify", patch),
  test: () => post<PhoneView & { test: { sent: number; skipped: string | null } }>("/api/phone/notify/test", {}),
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
              <span>📱 {d.name} · last seen {ago(d.last_seen)}{d.notifications ? " · 🔔" : ""}</span>
              <button className="pill-btn danger small" onClick={() => void run(() => phoneApi.remove(d.id))}>remove</button>
            </li>
          ))}
        </ul>
      )}
      {v.notify && <NotifySection v={v} busy={busy} run={run} />}
      <p className="hint">Removing a phone signs it out at once. Texts are saved on this PC like your other chats (🧠 memory panel). The phone link is plain HTTP on your Wi-Fi; for encryption or use away from home, see docs/PHONE.md (Tailscale).</p>
      {error && <p className="hint error">{error}</p>}
    </div>
  );
}

/** Phone notifications: HTTPS through Tailscale, what she may send, quiet hours, a test. */
function NotifySection(props: { v: PhoneView; busy: boolean; run: (f: () => Promise<PhoneView>) => Promise<void> }) {
  const { v, busy, run } = props;
  const n = v.notify!;
  const [test, setTest] = useState<string | null>(null);
  const sendTest = async () => {
    setTest(null);
    await run(async () => {
      const r = await phoneApi.test();
      setTest(r.test.sent ? "Sent! Check your phone." : `Not sent: ${r.test.skipped}.`);
      return r;
    });
  };
  return (
    <>
      <h3>Notifications</h3>
      <p className="hint">She can let your phone know about a few things. Never anything like “I miss you”: only what you set or asked for. They only arrive while this PC is on and NAMI is open.</p>
      <select value={n.channel} disabled={busy} onChange={(e) => void run(() => phoneApi.notify({ channel: e.target.value as NotifyView["channel"] }))}>
        <option value="push">Send to my phone (needs HTTPS below)</option>
        <option value="discord">DM me on Discord instead (no setup)</option>
        <option value="off">Off</option>
      </select>
      {n.channel === "push" && (
        <div className="pair-box" style={{ textAlign: "left" }}>
          <b>Step 1: HTTPS with Tailscale</b>
          {v.https ? (
            <p className="hint">On: the phone page is <code>{v.urls[0]}</code>. Open that on the phone, then ⋯ → Turn on notifications. The certificate renews by itself.
              {" "}<button className="pill-btn ghost small" disabled={busy} onClick={() => void run(() => phoneApi.https(false))}>turn off HTTPS</button></p>
          ) : (
            <>
              <p className="hint">Phones only allow notifications from secure (https) pages. Free with Tailscale:</p>
              <ol className="hint">
                <li>Install Tailscale on this PC and your phone, signed in to the same account, and keep it on.</li>
                <li>In the Tailscale admin console open <b>DNS</b>, turn on MagicDNS, then press <b>Enable HTTPS</b>. Heads up: this puts the PC's Tailscale name (like desktop-1.tail1234.ts.net) in a public certificate list, so rename the PC first if its name says something private.</li>
                <li>Press the button. iPhone: also open the page, tap Share → Add to Home Screen, and use that icon.</li>
              </ol>
              <button className="pill-btn" disabled={busy || !v.enabled} onClick={() => void run(() => phoneApi.https(true))}>use HTTPS</button>
              {!v.enabled && <p className="hint">Turn on “Let my phone connect” first.</p>}
            </>
          )}
        </div>
      )}
      {n.channel === "discord" && !n.discord_ready && <p className="hint">Set up her Discord bot first (🎧). She DMs only you, the bot's owner, and only while the bot is online.</p>}
      {n.channel !== "off" && (
        <>
          {(Object.keys(KIND_LABEL) as NotifyKind[]).map((k) => (
            <label className="check" key={k}>
              <input type="checkbox" checked={n.kinds[k]} disabled={busy}
                onChange={(e) => void run(() => phoneApi.notify({ kinds: { [k]: e.target.checked } }))} />
              {KIND_LABEL[k]}
            </label>
          ))}
          <label className="check">
            <input type="checkbox" checked={n.details} disabled={busy} onChange={(e) => void run(() => phoneApi.notify({ details: e.target.checked }))} />
            Show what the reminder says (off: just “Your 6:00 PM reminder” on the lock screen)
          </label>
          <p className="hint">Quiet hours, no notifications except reminders you set:{" "}
            <input type="time" value={n.quiet_start} disabled={busy} onChange={(e) => void run(() => phoneApi.notify({ quiet_start: e.target.value }))} /> to{" "}
            <input type="time" value={n.quiet_end} disabled={busy} onChange={(e) => void run(() => phoneApi.notify({ quiet_end: e.target.value }))} />
          </p>
          <p className="hint">At most{" "}
            <select value={n.daily_cap} disabled={busy} onChange={(e) => void run(() => phoneApi.notify({ daily_cap: Number(e.target.value) }))}>
              {[1, 2, 3, 4, 5, 6].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>{" "}a day ({n.sent_today} sent today).</p>
          <button className="pill-btn ghost" disabled={busy} onClick={() => void sendTest()}>send a test</button>
          {test && <p className="hint">{test}</p>}
        </>
      )}
    </>
  );
}
