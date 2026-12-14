// The phone page (feature 20): pair once, then text your companion. Served only by the
// home-network phone server; it never sees the PC's main API.
import { useEffect, useRef, useState } from "react";
import {
  currentPushEnv, EMOTION_EMOJI, getToken, guessDeviceName, pairCodeFromHash, phone, PhoneError, pushApi,
  pushSupport, reportPresence, setToken, turnOffNotifications, turnOnNotifications,
  type PhoneMe, type PhoneTurn,
} from "./client";

export function PhoneApp() {
  const [me, setMe] = useState<PhoneMe | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!getToken()) { setChecking(false); return; }
    phone.me().then(setMe).catch((e: PhoneError) => {
      if (e.status === 401) setToken(null);
      else setError(e.message);
    }).finally(() => setChecking(false));
  }, []);

  if (checking) return <div className="ph-center"><div className="ph-spinner" aria-label="loading" /></div>;
  if (!me) return <Pair onPaired={setMe} startError={error} />;
  return <Chat me={me} onSignedOut={() => { setToken(null); setMe(null); }} />;
}

function Pair(props: { onPaired: (m: PhoneMe) => void; startError: string | null }) {
  const fromLink = pairCodeFromHash(window.location.hash);
  const [code, setCode] = useState(fromLink ?? "");
  const [name, setName] = useState(guessDeviceName(navigator.userAgent));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(props.startError);

  const pair = async () => {
    setBusy(true); setError(null);
    try {
      const r = await phone.pair(code, name);
      setToken(r.token);
      history.replaceState(null, "", "/"); // drop the used code from the address bar
      props.onPaired({ device: r.device, companion: r.companion });
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  return (
    <main className="ph-pair">
      <div className="ph-logo">NAMI <span>✦</span></div>
      <h1>Connect this phone</h1>
      <p>On your PC, open NAMI, press <b>📱</b> and then <b>pair a phone</b>. {fromLink ? "The code from the QR code is filled in." : "Type the 6-digit code it shows."}</p>
      <form onSubmit={(e) => { e.preventDefault(); void pair(); }}>
        <label>Code
          <input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="123456" />
        </label>
        <label>This phone's name
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="submit" disabled={busy || code.length !== 6}>{busy ? "connecting…" : "connect"}</button>
      </form>
      {error && <p className="ph-error">{error}</p>}
      <p className="ph-small">Only phones on your home Wi-Fi can open this page. You can remove this phone from the PC at any time.</p>
    </main>
  );
}

function Chat(props: { me: PhoneMe; onSignedOut: () => void }) {
  const { companion } = props.me;
  const [turns, setTurns] = useState<PhoneTurn[]>([]);
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [mood, setMood] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const handle = (e: unknown) => {
    if (e instanceof PhoneError && e.status === 401) { props.onSignedOut(); return; }
    setError((e as Error).message);
  };
  useEffect(() => { phone.history().then((r) => setTurns(r.turns)).catch(handle); }, []);
  // let the PC know when this page is hidden, so a late answer comes as a notification
  useEffect(() => {
    const onVis = () => {
      reportPresence(document.visibilityState === "visible");
      if (document.visibilityState === "visible") phone.history().then((r) => setTurns(r.turns)).catch(() => {});
    };
    reportPresence(true);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", () => reportPresence(false));
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [turns, typing]);

  const send = async (t: string) => {
    const msg = t.trim();
    if (!msg || typing) return;
    setText(""); setError(null);
    const mine: PhoneTurn = { role: "user", text: msg, at: Date.now() / 1000, pending: true };
    setTurns((ts) => [...ts, mine]);
    setTyping(true);
    try {
      const r = await phone.chat(msg);
      setMood(r.emotion);
      setTurns((ts) => [...ts.map((x) => (x === mine ? { ...x, pending: false } : x)),
        { role: "assistant", text: r.reply, at: r.at }]);
    } catch (e) {
      setTurns((ts) => ts.map((x) => (x === mine ? { ...x, pending: false, failed: true } : x)));
      handle(e);
    }
    setTyping(false);
  };

  const signOut = async () => {
    try { await phone.unpair(); } catch { /* removed already */ }
    props.onSignedOut();
  };

  return (
    <div className="ph-chat">
      <header className="ph-top">
        <div className="ph-avatar" aria-hidden>{companion.name.slice(0, 1).toUpperCase()}
          <span className="ph-mood">{mood ? EMOTION_EMOJI[mood] ?? "" : ""}</span></div>
        <div className="ph-who">
          <b>{companion.name}</b>
          <span>{typing ? "typing…" : companion.tagline || "on your PC"}</span>
        </div>
        <button className="ph-menu-btn" aria-label="Menu" onClick={() => setMenu((m) => !m)}>⋯</button>
        {menu && (
          <div className="ph-menu">
            <p>Paired as {props.me.device.name}</p>
            <Notifications />
            <button onClick={() => void signOut()}>Disconnect this phone</button>
          </div>
        )}
      </header>
      <div className="ph-log">
        {turns.length === 0 && <p className="ph-empty">Say hi to {companion.name}! They'll remember this when you're back at the PC.</p>}
        {turns.map((t, i) => (
          <div key={i} className={`ph-bubble ${t.role} ${t.pending ? "pending" : ""} ${t.failed ? "failed" : ""}`}>
            {t.text}
            {t.failed && <button className="ph-retry" onClick={() => void send(t.text)}>not sent · retry</button>}
          </div>
        ))}
        {typing && <div className="ph-bubble assistant ph-dots"><i /><i /><i /></div>}
        <div ref={end} />
      </div>
      {error && <p className="ph-error ph-error-bar" onClick={() => setError(null)}>{error}</p>}
      <form className="ph-input" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`text ${companion.name}…`}
          maxLength={2000} enterKeyHint="send" autoComplete="off" />
        <button type="submit" disabled={!text.trim() || typing} aria-label="Send">➤</button>
      </form>
    </div>
  );
}

/** "Turn on notifications": only shown working on HTTPS; explains the iPhone home-screen step. */
function Notifications() {
  const support = pushSupport(currentPushEnv());
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (support.state !== "ok") return;
    pushApi.key().then((k) => setOn(k.subscribed && Notification.permission === "granted")).catch(() => setOn(false));
  }, [support.state]);
  if (support.state !== "ok") return <p className="ph-small">🔔 {support.message}</p>;
  const toggle = async () => {
    setBusy(true); setMsg(null);
    try {
      if (on) { await turnOffNotifications(); setOn(false); }
      else { await turnOnNotifications(); setOn(true); setMsg("Done. Set which ones you get in 📱 on the PC."); }
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  };
  return (
    <>
      <button disabled={busy || on === null} onClick={() => void toggle()}>
        {busy ? "…" : on ? "🔕 Turn off notifications" : "🔔 Turn on notifications"}
      </button>
      {msg && <p className="ph-small">{msg}</p>}
      <p className="ph-small">Reminders you set, answers that arrive after you close this page, and game news. Only while your PC is on.</p>
    </>
  );
}
