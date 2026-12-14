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
  brainSummary, defaultBrainChoice, keyHint, looksLikeLicence, planShopUrl, nextStep, prevStep, STEPS, tourStops,
  type BrainChoice, type OwnProvider, type StepId, type ToolbarButton, type TourStop,
} from "./steps";
import "./onboarding.css";
import { t, useLang } from "../i18n";
import { LanguagePicker } from "../ui/LanguagePicker";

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
  useLang();
  const herName = nami.config?.personality?.name || "Nami";
  const [step, setStep] = useState<StepId>("hello");
  const [name, setName] = useState("");
  const [savedName, setSavedName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [choice, setChoice] = useState<BrainChoice | null>(() => defaultBrainChoice(nami.config));
  const [ownProvider, setOwnProvider] = useState<OwnProvider>("nvidia");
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
  const [key, setKey] = useState("");

  const [stopIdx, setStopIdx] = useState(0);
  const [toolbar, setToolbar] = useState<{ stops: TourStop[]; els: HTMLElement[] }>({ stops: [], els: [] });
  const stop = toolbar.stops[stopIdx];
  const rect = useSpotlight(step === "tour" && stop ? toolbar.els[stop.index] ?? null : null);

  // Say each step out loud once, with a face to match
  useEffect(() => {
    const lines: Partial<Record<StepId, [string, ExpressionEvent]>> = {
      hello: [t("ob.sayHello", { name: herName }), { emotion: "excited", intensity: 0.7, gesture: "wave" }],
      voice: [t("ob.sayVoice"), { emotion: "curious", intensity: 0.5, gesture: "head_tilt" }],
      done: [savedName ? t("ob.sayDoneNamed", { name: savedName }) : t("ob.sayDone"), { emotion: "happy", intensity: 0.7, gesture: "cheer" }],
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
      nami.sayLine(t("ob.niceToMeet", { name: n }));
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
        nami.sayLine(t("ob.canThink"));
      } else if (choice === "plan") {
        const r = await onboardingApi.saveLicence(key);
        if (!r.ok) { setError(r.error); setBusy(false); return; }
        await nami.refreshConfig();
        nami.express({ emotion: "excited", intensity: 0.6, gesture: "victory" });
        nami.sayLine(t("ob.planOn"));
      } else if (choice === "offline") {
        const r = await onboardingApi.tryOffline();
        if (!r.ok) { setOfflineMissing(true); setBusy(false); return; }
        await nami.refreshConfig();
        nami.express({ emotion: "happy", intensity: 0.6, gesture: "nod" });
        nami.sayLine(t("ob.offlineOn"));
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
    <div className={`onboard ${step === "tour" ? "touring" : ""}`} role="dialog" aria-modal="true" aria-label={t("ob.welcomeTo", { name: herName })}>
      {step === "tour" && rect && (
        <div className="onboard-ring" style={{ left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 }} />
      )}
      <div className="onboard-card" style={cardStyle}>
        <div className="onboard-top">
          <div className="onboard-dots" aria-hidden>
            {dots.map((s) => <i key={s} className={STEPS.indexOf(s) <= STEPS.indexOf(step) ? "on" : ""} />)}
          </div>
          {step !== "done" && <button className="onboard-skip" onClick={() => { track({ name: "onboarding_step", props: { step: "skipped" } }); props.onClose(false); }}>{t("ob.skip")}</button>}
        </div>

        {step === "hello" && (
          <>
            <h2>{t("ob.helloTitle", { name: herName })}</h2>
            <p>{t("ob.helloText")}</p>
            <div className="onboard-lang"><LanguagePicker compact voice={nami.voice} onVoice={nami.setVoice} /></div>
            <p className="hint">{t("ob.helloHint")}</p>
            <div className="onboard-actions"><button className="pill-btn" onClick={next}>{t("ob.letsGo")}</button></div>
          </>
        )}

        {step === "name" && (
          <form onSubmit={(e) => { e.preventDefault(); void saveName(); }}>
            <h2>{t("ob.nameTitle")}</h2>
            <input type="text" value={name} autoFocus maxLength={40} placeholder={t("ob.namePlaceholder")}
              onChange={(e) => setName(e.target.value)} />
            <p className="hint">{t("ob.nameHint")}</p>
            <div className="onboard-actions">
              <button type="button" className="pill-btn ghost" onClick={() => go(prevStep(step))}>{t("ob.back")}</button>
              <button type="submit" className="pill-btn" disabled={busy}>{name.trim() ? t("ob.thatsMe") : t("ob.skipForNow")}</button>
            </div>
          </form>
        )}

        {step === "voice" && (
          <>
            <h2>{savedName ? t("ob.voiceTitleNamed", { name: savedName }) : t("ob.voiceTitle")}</h2>
            <div className="onboard-voice">
              <ReplyVoicePicker voice={nami.voice} onVoice={nami.setVoice} onPreview={nami.previewVoice} />
            </div>
            <p className="hint">{t("ob.voiceHint")}</p>
            <div className="onboard-actions">
              <button className="pill-btn ghost" onClick={() => go(prevStep(step))}>{t("ob.back")}</button>
              <button className="pill-btn" onClick={next}>{t("ob.soundsGood")}</button>
            </div>
          </>
        )}

        {step === "brain" && (
          <>
            <h2>{t("ob.brainTitle")}</h2>
            {already
              ? <p>{t("ob.brainHave", { brain: already })}</p>
              : <p>{t("ob.brainNeed")}</p>}
            <div className="onboard-choices" role="radiogroup">
              <Choice id="plan" cur={choice} set={setChoice} disabled={!shop}
                title={shop ? t("ob.planNew") : t("ob.planSoon")}
                text={shop ? t("ob.planNewText") : t("ob.planSoonText")} />
              <Choice id="offline" cur={choice} set={setChoice} title={t("ob.offline")} text={t("ob.offlineText")} />
              <Choice id="later" cur={choice} set={setChoice} title={already ? t("ob.keep") : t("ob.later")} text={already ? t("ob.keepText") : t("ob.laterText")} />
            </div>

            {choice === "plan" && (
              <div className="onboard-key">
                <ol>
                  <li>{t("ob.planStep1")}{shop && <> <a href={shop} target="_blank" rel="noreferrer">↗</a></>}</li>
                  <li>{t("ob.planStep2")}</li>
                  <li>{t("ob.nvidia3")}</li>
                </ol>
                <input type="text" value={key} placeholder="NAMI-XXXX-XXXX-XXXX-XXXX" onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
                <p className="hint">{t("ob.planAllowance")}</p>
              </div>
            )}
            {choice === "offline" && (
              <div className="onboard-key">
                {offlineMissing ? (
                  <ol>
                    <li>{t("ob.offline1")} <a href="https://ollama.com/download" target="_blank" rel="noreferrer">↗</a></li>
                    <li>{t("ob.offline2")}</li>
                    <li>{t("ob.offline3")}</li>
                  </ol>
                ) : <p className="hint">{t("ob.offlineCheck")}</p>}
              </div>
            )}

            <details className="onboard-advanced" open={choice === "own"}>
              <summary>{t("ob.advanced")}</summary>
              <Choice id="own" cur={choice} set={setChoice} title={t("ob.own")} text={t("ob.ownAnyText")} />
              {choice === "own" && (
                <div className="onboard-key">
                  <select value={ownProvider} onChange={(e) => setOwnProvider(e.target.value as OwnProvider)}>
                    <option value="nvidia">{t("ob.nvidiaOption")}</option>
                    <option value="openai">{t("ob.openaiOption")}</option>
                    <option value="anthropic">{t("ob.anthropicOption")}</option>
                  </select>
                  <KeyInput value={key} onChange={setKey} placeholder={ownProvider === "nvidia" ? "nvapi-…" : ownProvider === "openai" ? "sk-…" : "sk-ant-…"} />
                  <p className="hint">{hint ?? `${t("ob.keyPrivacy")} ${t("ob.billing")}`}</p>
                </div>
              )}
            </details>

            <div className="onboard-actions">
              <button className="pill-btn ghost" onClick={() => go(prevStep(step))}>{t("ob.back")}</button>
              {choice && choice !== "later"
                ? <button className="pill-btn" disabled={busy || !canSave} onClick={() => void saveBrain()}>{busy ? t("ob.checking") : choice === "offline" && offlineMissing ? t("ob.checkAgain") : t("ob.useThis")}</button>
                : <button className="pill-btn" onClick={next}>{choice === "later" ? t("ob.continue") : t("ob.skip")}</button>}
            </div>
          </>
        )}

        {step === "tour" && (
          stop ? (
            <>
              <h2><span className="onboard-emoji">{stop.label}</span> {stop.heading}</h2>
              <p>{stop.text}</p>
              <p className="hint">{t("ob.stopOf", { n: stopIdx + 1, total: toolbar.stops.length })}</p>
              <div className="onboard-actions">
                <button className="pill-btn ghost" onClick={() => (stopIdx > 0 ? setStopIdx(stopIdx - 1) : go(prevStep(step)))}>{t("ob.back")}</button>
                <button className="pill-btn ghost" onClick={next}>{t("ob.skipTour")}</button>
                <button className="pill-btn" onClick={() => (stopIdx + 1 < toolbar.stops.length ? setStopIdx(stopIdx + 1) : next())}>{t("ob.next")}</button>
              </div>
            </>
          ) : (
            <>
              <h2>{t("ob.buttonsTitle")}</h2>
              <p>{t("ob.buttonsText")}</p>
              <div className="onboard-actions"><button className="pill-btn" onClick={next}>{t("ob.gotIt")}</button></div>
            </>
          )
        )}

        {step === "done" && (
          <>
            <h2>{savedName ? t("ob.doneTitleNamed", { name: savedName }) : t("ob.doneTitle")}</h2>
            <p>{brainSummary(nami.config) ? t("ob.doneBrain") : t("ob.doneNoBrain")}</p>
            <ConsentChoices />
            <p className="hint">{t("ob.doneHint")}</p>
            <div className="onboard-actions"><button className="pill-btn" autoFocus onClick={() => props.onClose(true)}>{t("ob.start")}</button></div>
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
      onChange={(e) => props.onChange(e.target.value)} aria-label={t("ob.apiKey")} />
  );
}

/** Put the tour card just above the highlighted button, kept inside the window. */
function tourCardPosition(r: DOMRect): React.CSSProperties {
  const w = Math.min(340, window.innerWidth - 24);
  const left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 12));
  return { position: "fixed", left, width: w, bottom: Math.max(12, window.innerHeight - r.top + 18), top: "auto", transform: "none" };
}
