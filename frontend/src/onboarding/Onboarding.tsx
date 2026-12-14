/**
 * First-launch welcome: Nami says hi, learns the player's name, they pick her voice and her
 * AI brain, then she points at each toolbar button. Skippable at every step; Settings has
 * a button to see it again. Nothing here is required: "later" always works.
 */
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { BackendConfig, ExpressionEvent } from "../lib/types";
import { ReplyVoicePicker } from "../ui/Panels";
import { onboardingApi } from "./api";
import {
  brainSummary, defaultBrainChoice, keyHint, looksLikeLicence, nextStep, planShopUrl, prevStep, STEPS, tourStops,
  type BrainChoice, type OwnProvider, type StepId, type ToolbarButton, type TourStop,
} from "./steps";
import "./onboarding.css";

export interface OnboardingNami {
  config: BackendConfig | null;
  refreshConfig: () => Promise<unknown>;
  voice: string;
  setVoice: (id: string) => void;
  previewVoice: (id: string) => void;
  express: (e: ExpressionEvent) => void;
  sayLine: (line: string) => void;
}

const TOOLBAR = "nav.controls .round-btn";

function readToolbar(): { buttons: ToolbarButton[]; els: HTMLElement[] } {
  const els = Array.from(document.querySelectorAll<HTMLButtonElement>(TOOLBAR));
  return {
    els,
    buttons: els.map((el) => ({ label: (el.textContent ?? "").trim(), title: el.title ?? "", disabled: el.disabled })),
  };
}

/** The ring around the button being explained, kept on it if the window resizes. */
function useSpotlight(el: HTMLElement | null) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (!el) { setRect(null); return; }
    const update = () => setRect(el.getBoundingClientRect());
    update();
    el.scrollIntoView?.({ block: "nearest", inline: "center" });
    window.addEventListener("resize", update);
    const id = setInterval(update, 500);   // the toolbar can reflow (a call starts, a panel opens)
    return () => { window.removeEventListener("resize", update); clearInterval(id); };
  }, [el]);
  return rect;
}

export function Onboarding(props: { nami: OnboardingNami; onFace?: () => void; onClose: (finished: boolean) => void }) {
  const { nami } = props;
  const herName = nami.config?.personality?.name || "Nami";
  const [step, setStep] = useState<StepId>("hello");
  const [name, setName] = useState("");
  const [savedName, setSavedName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [choice, setChoice] = useState<BrainChoice | null>(() => defaultBrainChoice(nami.config));
  const [ownProvider, setOwnProvider] = useState<OwnProvider>("nvidia");
  const [key, setKey] = useState("");
  const [shop, setShop] = useState<string | null>(null);
  const [offlineMissing, setOfflineMissing] = useState(false);
  useEffect(() => {
    void onboardingApi.shop().then((u) => {
      const url = planShopUrl(u);
      setShop(url);
      if (!url) setChoice((c) => (c === "plan" ? defaultBrainChoice(nami.config, false) : c));   // demo: no website yet
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [stopIdx, setStopIdx] = useState(0);
  const [toolbar, setToolbar] = useState<{ stops: TourStop[]; els: HTMLElement[] }>({ stops: [], els: [] });
  const stop = toolbar.stops[stopIdx];
  const rect = useSpotlight(step === "tour" && stop ? toolbar.els[stop.index] ?? null : null);

  // Say each step out loud once, with a face to match
  useEffect(() => {
    const lines: Partial<Record<StepId, [string, ExpressionEvent]>> = {
      hello: [`Hi! I'm ${herName}. Welcome to my room!`, { emotion: "excited", intensity: 0.7, gesture: "wave" }],
      voice: ["Pick the voice you like best for me.", { emotion: "curious", intensity: 0.5, gesture: "head_tilt" }],
      done: [`That's everything${savedName ? `, ${savedName}` : ""}. I'm really glad you're here!`, { emotion: "happy", intensity: 0.7, gesture: "cheer" }],
    };
    const l = lines[step];
    if (!l) return;
    nami.express(l[1]);
    if (step === "hello") props.onFace?.();
    nami.sayLine(l[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per step
  }, [step]);

  useEffect(() => {
    if (step !== "tour") return;
    const { buttons, els } = readToolbar();
    setToolbar({ stops: tourStops(buttons), els });
    setStopIdx(0);
  }, [step]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); props.onClose(false); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [props]);

  const go = (s: StepId) => { setError(null); setStep(s); };
  const next = () => go(nextStep(step));

  const saveName = async () => {
    const n = name.trim();
    if (!n) { next(); return; }
    setBusy(true); setError(null);
    try {
      await onboardingApi.setName(n);
      setSavedName(n);
      nami.express({ emotion: "happy", intensity: 0.7, gesture: "nod" });
      nami.sayLine(`Nice to meet you, ${n}!`);
      void nami.refreshConfig();
      next();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  const saveBrain = async () => {
    setBusy(true); setError(null);
    try {
      if (choice === "own") {
        await onboardingApi.saveKey(ownProvider, key);
        await nami.refreshConfig();
        nami.express({ emotion: "excited", intensity: 0.6, gesture: "victory" });
        nami.sayLine("Ooh, I can think now. Thank you!");
      } else if (choice === "plan") {
        const r = await onboardingApi.saveLicence(key);
        if (!r.ok) { setError(r.error); setBusy(false); return; }
        await nami.refreshConfig();
        nami.express({ emotion: "excited", intensity: 0.6, gesture: "victory" });
        nami.sayLine("Your plan is on. Let's go!");
      } else if (choice === "offline") {
        const r = await onboardingApi.tryOffline();
        if (!r.ok) { setOfflineMissing(true); setBusy(false); return; }
        await nami.refreshConfig();
        nami.express({ emotion: "happy", intensity: 0.6, gesture: "nod" });
        nami.sayLine("Running on your PC now. Free, and private too!");
      }
      setKey("");
      next();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  const already = brainSummary(nami.config);
  const hint = choice === "own" ? keyHint(ownProvider, key) : null;
  const canSave = choice === "later" || choice === "offline" || (choice === "plan" ? looksLikeLicence(key) : key.trim().length >= 16);

  const dots = useMemo(() => STEPS.filter((s) => s !== "done"), []);
  const cardStyle = step === "tour" && rect ? tourCardPosition(rect) : undefined;

  return (
    <div className={`onboard ${step === "tour" ? "touring" : ""}`} role="dialog" aria-modal="true" aria-label={`Welcome to ${herName}`}>
      {step === "tour" && rect && (
        <div className="onboard-ring" style={{ left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 }} />
      )}
      <div className="onboard-card" style={cardStyle}>
        <div className="onboard-top">
          <div className="onboard-dots" aria-hidden>
            {dots.map((s) => <i key={s} className={STEPS.indexOf(s) <= STEPS.indexOf(step) ? "on" : ""} />)}
          </div>
          {step !== "done" && <button className="onboard-skip" onClick={() => props.onClose(false)}>skip</button>}
        </div>

        {step === "hello" && (
          <>
            <h2>Hi, I'm {herName}! ✦</h2>
            <p>I'm your AI companion. I live in this little room, chat and call with you, watch your games, and play with you.</p>
            <p className="hint">This takes about a minute. You can skip any part and change everything later in ⚙ Settings.</p>
            <div className="onboard-actions"><button className="pill-btn" onClick={next}>let's go</button></div>
          </>
        )}

        {step === "name" && (
          <form onSubmit={(e) => { e.preventDefault(); void saveName(); }}>
            <h2>What should I call you?</h2>
            <input type="text" value={name} autoFocus maxLength={40} placeholder="your name or nickname"
              onChange={(e) => setName(e.target.value)} />
            <p className="hint">It stays on this PC. I only use it when I talk to you.</p>
            <div className="onboard-actions">
              <button type="button" className="pill-btn ghost" onClick={() => go(prevStep(step))}>back</button>
              <button type="submit" className="pill-btn" disabled={busy}>{name.trim() ? "that's me" : "skip for now"}</button>
            </div>
          </form>
        )}

        {step === "voice" && (
          <>
            <h2>{savedName ? `Okay ${savedName}, how` : "How"} should I sound?</h2>
            <div className="onboard-voice">
              <ReplyVoicePicker voice={nami.voice} onVoice={nami.setVoice} onPreview={nami.previewVoice} />
            </div>
            <p className="hint">Press “test voice” to hear me. Free voices run on your PC; some download once (about 60 MB).</p>
            <div className="onboard-actions">
              <button className="pill-btn ghost" onClick={() => go(prevStep(step))}>back</button>
              <button className="pill-btn" onClick={next}>sounds good</button>
            </div>
          </>
        )}

        {step === "brain" && (
          <>
            <h2>Give me a brain</h2>
            {already
              ? <p>I'm already set up with <b>{already}</b>. You can keep it, or switch below.</p>
              : <p>I need an AI to think and talk. Pick one; you can change it any time in Settings.</p>}
            <div className="onboard-choices" role="radiogroup">
              <Choice id="plan" cur={choice} set={setChoice} disabled={!shop}
                title={shop ? "NAMI plan ✦" : "NAMI plan ✦ (coming soon)"}
                text={shop ? "Plus or Gamer. Chat, live voice calls, watching your games and Minecraft. No AI account, no surprise bills."
                           : "Plus and Gamer plans are coming soon. For now pick the free offline brain or your own AI key (Advanced)."} />
              <Choice id="offline" cur={choice} set={setChoice} title="Free (offline)" text="A smaller brain that runs on this PC with the free Ollama app. Private, no account. Slower on modest PCs." />
              <Choice id="later" cur={choice} set={setChoice} title={already ? "Keep what I have" : "Later"} text={already ? "Nothing changes." : "I'll give simple offline replies until you pick one."} />
            </div>

            {choice === "plan" && (
              <div className="onboard-key">
                <ol>
                  <li>{shop
                    ? <><a href={shop} target="_blank" rel="noreferrer">Get a plan on the NAMI website</a> (cancel any time).</>
                    : <>Get a plan on the NAMI website (cancel any time).</>}</li>
                  <li>Copy the licence key from the page you see after paying.</li>
                  <li>Paste it here.</li>
                </ol>
                <input type="text" value={key} placeholder="NAMI-XXXX-XXXX-XXXX-XXXX" onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
                <p className="hint">Each plan has a monthly allowance; Settings shows what's left. If it runs out, I switch to the free brain until it resets. Never an extra charge.</p>
              </div>
            )}
            {choice === "offline" && (
              <div className="onboard-key">
                {offlineMissing ? (
                  <ol>
                    <li>Install the free <a href="https://ollama.com/download" target="_blank" rel="noreferrer">Ollama</a> app and start it.</li>
                    <li>Open ⚙ Settings → <b>Offline brain</b>: I'll download my model (a few GB, once).</li>
                    <li>Come back here, or just pick it in Settings.</li>
                  </ol>
                ) : <p className="hint">I'll check whether the offline brain is ready on this PC.</p>}
              </div>
            )}

            <details className="onboard-advanced" open={choice === "own"}>
              <summary>Advanced: use my own AI key</summary>
              <Choice id="own" cur={choice} set={setChoice} title="My own AI key" text="NVIDIA's free key, or your OpenAI / Anthropic account. That company bills you for what I use." />
              {choice === "own" && (
                <div className="onboard-key">
                  <select value={ownProvider} onChange={(e) => setOwnProvider(e.target.value as OwnProvider)}>
                    <option value="nvidia">NVIDIA (free key from build.nvidia.com)</option>
                    <option value="openai">OpenAI (chat + live voice calls)</option>
                    <option value="anthropic">Anthropic (chat)</option>
                  </select>
                  <KeyInput value={key} onChange={setKey} placeholder={ownProvider === "nvidia" ? "nvapi-…" : ownProvider === "openai" ? "sk-…" : "sk-ant-…"} />
                  <p className="hint">{hint ?? "Your key is saved only on this PC (in NAMI's .env file) and sent only to that AI company. Set a spending limit in Settings."}</p>
                </div>
              )}
            </details>

            <div className="onboard-actions">
              <button className="pill-btn ghost" onClick={() => go(prevStep(step))}>back</button>
              {choice && choice !== "later"
                ? <button className="pill-btn" disabled={busy || !canSave} onClick={() => void saveBrain()}>{busy ? "checking…" : choice === "offline" && offlineMissing ? "check again" : "use this"}</button>
                : <button className="pill-btn" onClick={next}>{choice === "later" ? "continue" : "skip"}</button>}
            </div>
          </>
        )}

        {step === "tour" && (
          stop ? (
            <>
              <h2><span className="onboard-emoji">{stop.label}</span> {stop.heading}</h2>
              <p>{stop.text}</p>
              <p className="hint">{stopIdx + 1} of {toolbar.stops.length}</p>
              <div className="onboard-actions">
                <button className="pill-btn ghost" onClick={() => (stopIdx > 0 ? setStopIdx(stopIdx - 1) : go(prevStep(step)))}>back</button>
                <button className="pill-btn ghost" onClick={next}>skip tour</button>
                <button className="pill-btn" onClick={() => (stopIdx + 1 < toolbar.stops.length ? setStopIdx(stopIdx + 1) : next())}>next</button>
              </div>
            </>
          ) : (
            <>
              <h2>Your buttons</h2>
              <p>Everything you can do with me is in the row of buttons at the bottom. Hover any of them to see what it does.</p>
              <div className="onboard-actions"><button className="pill-btn" onClick={next}>got it</button></div>
            </>
          )
        )}

        {step === "done" && (
          <>
            <h2>All set{savedName ? `, ${savedName}` : ""}! ✦</h2>
            <p>{brainSummary(nami.config)
              ? <>Say hi with 💬, or press the green ✆ to call me.</>
              : <>Type to me with 💬. When you want real conversations, add a brain in ⚙ Settings.</>}</p>
            <p className="hint">See this again any time: ⚙ Settings → “welcome tour”.</p>
            <div className="onboard-actions"><button className="pill-btn" autoFocus onClick={() => props.onClose(true)}>start</button></div>
          </>
        )}

        {error && <p className="hint error">{error}</p>}
      </div>
    </div>
  );
}

function Choice(props: { id: BrainChoice; cur: BrainChoice | null; set: (c: BrainChoice) => void; title: string; text: string; disabled?: boolean }) {
  const on = props.cur === props.id;
  return (
    <button type="button" role="radio" aria-checked={on} aria-disabled={props.disabled} disabled={props.disabled}
      className={`onboard-choice ${on ? "on" : ""} ${props.disabled ? "soon" : ""}`} onClick={() => props.set(props.id)}>
      <b>{props.title}</b><span>{props.text}</span>
    </button>
  );
}

function KeyInput(props: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input type="password" value={props.value} placeholder={props.placeholder} autoComplete="off" spellCheck={false}
      onChange={(e) => props.onChange(e.target.value)} aria-label="API key" />
  );
}

/** Put the tour card just above the highlighted button, kept inside the window. */
function tourCardPosition(r: DOMRect): React.CSSProperties {
  const w = Math.min(340, window.innerWidth - 24);
  const left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 12));
  return { position: "fixed", left, width: w, bottom: Math.max(12, window.innerHeight - r.top + 18), top: "auto", transform: "none" };
}
