/**
 * First-launch welcome: Nami says hi, learns the player's name, they pick her voice and her
 * AI brain, then she points at each toolbar button. Skippable at every step; Settings has
 * a button to see it again. Nothing here is required: "later" always works.
 */
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { BackendConfig, ExpressionEvent } from "../lib/types";
import { ReplyVoicePicker } from "../ui/Panels";
import { onboardingApi } from "./api";
import { ConsentChoices } from "../safety/PrivacySettings";
import { track } from "../safety/safetyApi";
import {
  brainSummary, keyHint, looksLikeLicence, nextStep, prevStep, STEPS, tourStops,
  type BrainChoice, type StepId, type ToolbarButton, type TourStop,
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

  const [choice, setChoice] = useState<BrainChoice | null>(null);
  const [ownProvider, setOwnProvider] = useState<"openai" | "anthropic">("openai");
  const [key, setKey] = useState("");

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

  const go = (s: StepId) => { setError(null); setStep(s); track({ name: "onboarding_step", props: { step: s } }); };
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
      if (choice === "free" || choice === "own") {
        await onboardingApi.saveKey(choice === "free" ? "nvidia" : ownProvider, key);
        await nami.refreshConfig();
        nami.express({ emotion: "excited", intensity: 0.6, gesture: "victory" });
        nami.sayLine("Ooh, I can think now. Thank you!");
      } else if (choice === "plan") {
        const r = await onboardingApi.saveLicence(key);
        if (!r.ok) { setError(r.error); setBusy(false); return; }
        await nami.refreshConfig();
        nami.express({ emotion: "excited", intensity: 0.6, gesture: "victory" });
        nami.sayLine("Your plan is on. Let's go!");
      }
      setKey("");
      next();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  const already = brainSummary(nami.config);
  const keyProvider = choice === "free" ? "nvidia" : ownProvider;
  const hint = (choice === "free" || choice === "own") ? keyHint(keyProvider, key) : null;
  const canSave = choice === "later" || (choice === "plan" ? looksLikeLicence(key) : key.trim().length >= 16);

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
          {step !== "done" && <button className="onboard-skip" onClick={() => { track({ name: "onboarding_step", props: { step: "skipped" } }); props.onClose(false); }}>skip</button>}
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
              <Choice id="free" cur={choice} set={setChoice} title="Free" text="NVIDIA's free AI. Make a free account, copy a key, paste it here." />
              <Choice id="own" cur={choice} set={setChoice} title="My own AI key" text="Already pay for Claude (Anthropic) or OpenAI? Use your key. Both can talk on voice calls; OpenAI adds its live voice." />
              <Choice id="plan" cur={choice} set={setChoice} title="NAMI plan" text="Bought Plus or Gamer? Paste the licence key you got after buying. No AI account needed." />
              <Choice id="later" cur={choice} set={setChoice} title={already ? "Keep what I have" : "Later"} text={already ? "Nothing changes." : "I'll give simple offline replies until you add one."} />
            </div>

            {choice === "free" && (
              <div className="onboard-key">
                <ol>
                  <li>Open <a href="https://build.nvidia.com" target="_blank" rel="noreferrer">build.nvidia.com</a> and sign in (free).</li>
                  <li>Press <b>Get API Key</b> and copy it (it starts with <code>nvapi-</code>).</li>
                  <li>Paste it here.</li>
                </ol>
                <KeyInput value={key} onChange={setKey} placeholder="nvapi-…" />
              </div>
            )}
            {choice === "own" && (
              <div className="onboard-key">
                <select value={ownProvider} onChange={(e) => setOwnProvider(e.target.value as "openai" | "anthropic")}>
                  <option value="openai">OpenAI (chat + live voice calls)</option>
                  <option value="anthropic">Claude by Anthropic (chat, games, screen + voice calls)</option>
                </select>
                <KeyInput value={key} onChange={setKey} placeholder={ownProvider === "openai" ? "sk-…" : "sk-ant-…"} />
                <p className="hint">Your AI account bills you for what I use. Set a spending limit in Settings.</p>
              </div>
            )}
            {choice === "plan" && (
              <div className="onboard-key">
                <input type="text" value={key} placeholder="NAMI-XXXX-XXXX-XXXX-XXXX" onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
                <p className="hint">It's on the page you saw after buying, and on your account page on the NAMI website.</p>
              </div>
            )}
            {(choice === "free" || choice === "own") && (
              <p className="hint">{hint ?? "Your key is saved only on this PC (in NAMI's .env file) and sent only to that AI company."}</p>
            )}

            <div className="onboard-actions">
              <button className="pill-btn ghost" onClick={() => go(prevStep(step))}>back</button>
              {choice && choice !== "later"
                ? <button className="pill-btn" disabled={busy || !canSave} onClick={() => void saveBrain()}>{busy ? "checking…" : "use this"}</button>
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
            <ConsentChoices />
            <p className="hint">See this again any time: ⚙ Settings → “welcome tour”.</p>
            <div className="onboard-actions"><button className="pill-btn" autoFocus onClick={() => props.onClose(true)}>start</button></div>
          </>
        )}

        {error && <p className="hint error">{error}</p>}
      </div>
    </div>
  );
}

function Choice(props: { id: BrainChoice; cur: BrainChoice | null; set: (c: BrainChoice) => void; title: string; text: string }) {
  const on = props.cur === props.id;
  return (
    <button type="button" role="radio" aria-checked={on} className={`onboard-choice ${on ? "on" : ""}`} onClick={() => props.set(props.id)}>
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
