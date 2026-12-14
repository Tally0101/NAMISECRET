import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * First-launch welcome: Nami says hi, learns the player's name, they pick her voice and her
 * AI brain, then she points at each toolbar button. Skippable at every step; Settings has
 * a button to see it again. Nothing here is required: "later" always works.
 */
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { ReplyVoicePicker } from "../ui/Panels";
import { onboardingApi } from "./api";
import { ConsentChoices } from "../safety/PrivacySettings";
import { track } from "../safety/safetyApi";
import { brainSummary, keyHint, looksLikeLicence, nextStep, prevStep, STEPS, tourStops, } from "./steps";
import "./onboarding.css";
const TOOLBAR = "nav.controls .round-btn";
function readToolbar() {
    const els = Array.from(document.querySelectorAll(TOOLBAR));
    return {
        els,
        buttons: els.map((el) => ({ label: (el.textContent ?? "").trim(), title: el.title ?? "", disabled: el.disabled })),
    };
}
/** The ring around the button being explained, kept on it if the window resizes. */
function useSpotlight(el) {
    const [rect, setRect] = useState(null);
    useLayoutEffect(() => {
        if (!el) {
            setRect(null);
            return;
        }
        const update = () => setRect(el.getBoundingClientRect());
        update();
        el.scrollIntoView?.({ block: "nearest", inline: "center" });
        window.addEventListener("resize", update);
        const id = setInterval(update, 500); // the toolbar can reflow (a call starts, a panel opens)
        return () => { window.removeEventListener("resize", update); clearInterval(id); };
    }, [el]);
    return rect;
}
export function Onboarding(props) {
    const { nami } = props;
    const herName = nami.config?.personality?.name || "Nami";
    const [step, setStep] = useState("hello");
    const [name, setName] = useState("");
    const [savedName, setSavedName] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [choice, setChoice] = useState(null);
    const [ownProvider, setOwnProvider] = useState("openai");
    const [key, setKey] = useState("");
    const [stopIdx, setStopIdx] = useState(0);
    const [toolbar, setToolbar] = useState({ stops: [], els: [] });
    const stop = toolbar.stops[stopIdx];
    const rect = useSpotlight(step === "tour" && stop ? toolbar.els[stop.index] ?? null : null);
    // Say each step out loud once, with a face to match
    useEffect(() => {
        const lines = {
            hello: [`Hi! I'm ${herName}. Welcome to my room!`, { emotion: "excited", intensity: 0.7, gesture: "wave" }],
            voice: ["Pick the voice you like best for me.", { emotion: "curious", intensity: 0.5, gesture: "head_tilt" }],
            done: [`That's everything${savedName ? `, ${savedName}` : ""}. I'm really glad you're here!`, { emotion: "happy", intensity: 0.7, gesture: "cheer" }],
        };
        const l = lines[step];
        if (!l)
            return;
        nami.express(l[1]);
        if (step === "hello")
            props.onFace?.();
        nami.sayLine(l[0]);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per step
    }, [step]);
    useEffect(() => {
        if (step !== "tour")
            return;
        const { buttons, els } = readToolbar();
        setToolbar({ stops: tourStops(buttons), els });
        setStopIdx(0);
    }, [step]);
    useEffect(() => {
        const onKey = (e) => { if (e.key === "Escape") {
            e.stopPropagation();
            props.onClose(false);
        } };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [props]);
    const go = (s) => { setError(null); setStep(s); track({ name: "onboarding_step", props: { step: s } }); };
    const next = () => go(nextStep(step));
    const saveName = async () => {
        const n = name.trim();
        if (!n) {
            next();
            return;
        }
        setBusy(true);
        setError(null);
        try {
            await onboardingApi.setName(n);
            setSavedName(n);
            nami.express({ emotion: "happy", intensity: 0.7, gesture: "nod" });
            nami.sayLine(`Nice to meet you, ${n}!`);
            void nami.refreshConfig();
            next();
        }
        catch (e) {
            setError(e.message);
        }
        setBusy(false);
    };
    const saveBrain = async () => {
        setBusy(true);
        setError(null);
        try {
            if (choice === "free" || choice === "own") {
                await onboardingApi.saveKey(choice === "free" ? "nvidia" : ownProvider, key);
                await nami.refreshConfig();
                nami.express({ emotion: "excited", intensity: 0.6, gesture: "victory" });
                nami.sayLine("Ooh, I can think now. Thank you!");
            }
            else if (choice === "plan") {
                const r = await onboardingApi.saveLicence(key);
                if (!r.ok) {
                    setError(r.error);
                    setBusy(false);
                    return;
                }
                await nami.refreshConfig();
                nami.express({ emotion: "excited", intensity: 0.6, gesture: "victory" });
                nami.sayLine("Your plan is on. Let's go!");
            }
            setKey("");
            next();
        }
        catch (e) {
            setError(e.message);
        }
        setBusy(false);
    };
    const already = brainSummary(nami.config);
    const keyProvider = choice === "free" ? "nvidia" : ownProvider;
    const hint = (choice === "free" || choice === "own") ? keyHint(keyProvider, key) : null;
    const canSave = choice === "later" || (choice === "plan" ? looksLikeLicence(key) : key.trim().length >= 16);
    const dots = useMemo(() => STEPS.filter((s) => s !== "done"), []);
    const cardStyle = step === "tour" && rect ? tourCardPosition(rect) : undefined;
    return (_jsxs("div", { className: `onboard ${step === "tour" ? "touring" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": `Welcome to ${herName}`, children: [step === "tour" && rect && (_jsx("div", { className: "onboard-ring", style: { left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 } })), _jsxs("div", { className: "onboard-card", style: cardStyle, children: [_jsxs("div", { className: "onboard-top", children: [_jsx("div", { className: "onboard-dots", "aria-hidden": true, children: dots.map((s) => _jsx("i", { className: STEPS.indexOf(s) <= STEPS.indexOf(step) ? "on" : "" }, s)) }), step !== "done" && _jsx("button", { className: "onboard-skip", onClick: () => { track({ name: "onboarding_step", props: { step: "skipped" } }); props.onClose(false); }, children: "skip" })] }), step === "hello" && (_jsxs(_Fragment, { children: [_jsxs("h2", { children: ["Hi, I'm ", herName, "! \u2726"] }), _jsx("p", { children: "I'm your AI companion. I live in this little room, chat and call with you, watch your games, and play with you." }), _jsx("p", { className: "hint", children: "This takes about a minute. You can skip any part and change everything later in \u2699 Settings." }), _jsx("div", { className: "onboard-actions", children: _jsx("button", { className: "pill-btn", onClick: next, children: "let's go" }) })] })), step === "name" && (_jsxs("form", { onSubmit: (e) => { e.preventDefault(); void saveName(); }, children: [_jsx("h2", { children: "What should I call you?" }), _jsx("input", { type: "text", value: name, autoFocus: true, maxLength: 40, placeholder: "your name or nickname", onChange: (e) => setName(e.target.value) }), _jsx("p", { className: "hint", children: "It stays on this PC. I only use it when I talk to you." }), _jsxs("div", { className: "onboard-actions", children: [_jsx("button", { type: "button", className: "pill-btn ghost", onClick: () => go(prevStep(step)), children: "back" }), _jsx("button", { type: "submit", className: "pill-btn", disabled: busy, children: name.trim() ? "that's me" : "skip for now" })] })] })), step === "voice" && (_jsxs(_Fragment, { children: [_jsxs("h2", { children: [savedName ? `Okay ${savedName}, how` : "How", " should I sound?"] }), _jsx("div", { className: "onboard-voice", children: _jsx(ReplyVoicePicker, { voice: nami.voice, onVoice: nami.setVoice, onPreview: nami.previewVoice }) }), _jsx("p", { className: "hint", children: "Press \u201Ctest voice\u201D to hear me. Free voices run on your PC; some download once (about 60 MB)." }), _jsxs("div", { className: "onboard-actions", children: [_jsx("button", { className: "pill-btn ghost", onClick: () => go(prevStep(step)), children: "back" }), _jsx("button", { className: "pill-btn", onClick: next, children: "sounds good" })] })] })), step === "brain" && (_jsxs(_Fragment, { children: [_jsx("h2", { children: "Give me a brain" }), already
                                ? _jsxs("p", { children: ["I'm already set up with ", _jsx("b", { children: already }), ". You can keep it, or switch below."] })
                                : _jsx("p", { children: "I need an AI to think and talk. Pick one; you can change it any time in Settings." }), _jsxs("div", { className: "onboard-choices", role: "radiogroup", children: [_jsx(Choice, { id: "free", cur: choice, set: setChoice, title: "Free", text: "NVIDIA's free AI. Make a free account, copy a key, paste it here." }), _jsx(Choice, { id: "own", cur: choice, set: setChoice, title: "My own AI key", text: "Already pay for OpenAI or Anthropic? Use your key. OpenAI also unlocks live voice calls." }), _jsx(Choice, { id: "plan", cur: choice, set: setChoice, title: "NAMI plan", text: "Bought Plus or Gamer? Paste the licence key you got after buying. No AI account needed." }), _jsx(Choice, { id: "later", cur: choice, set: setChoice, title: already ? "Keep what I have" : "Later", text: already ? "Nothing changes." : "I'll give simple offline replies until you add one." })] }), choice === "free" && (_jsxs("div", { className: "onboard-key", children: [_jsxs("ol", { children: [_jsxs("li", { children: ["Open ", _jsx("a", { href: "https://build.nvidia.com", target: "_blank", rel: "noreferrer", children: "build.nvidia.com" }), " and sign in (free)."] }), _jsxs("li", { children: ["Press ", _jsx("b", { children: "Get API Key" }), " and copy it (it starts with ", _jsx("code", { children: "nvapi-" }), ")."] }), _jsx("li", { children: "Paste it here." })] }), _jsx(KeyInput, { value: key, onChange: setKey, placeholder: "nvapi-\u2026" })] })), choice === "own" && (_jsxs("div", { className: "onboard-key", children: [_jsxs("select", { value: ownProvider, onChange: (e) => setOwnProvider(e.target.value), children: [_jsx("option", { value: "openai", children: "OpenAI (chat + live voice calls)" }), _jsx("option", { value: "anthropic", children: "Anthropic (chat)" })] }), _jsx(KeyInput, { value: key, onChange: setKey, placeholder: ownProvider === "openai" ? "sk-…" : "sk-ant-…" }), _jsx("p", { className: "hint", children: "Your AI account bills you for what I use. Set a spending limit in Settings." })] })), choice === "plan" && (_jsxs("div", { className: "onboard-key", children: [_jsx("input", { type: "text", value: key, placeholder: "NAMI-XXXX-XXXX-XXXX-XXXX", onChange: (e) => setKey(e.target.value), autoComplete: "off", spellCheck: false }), _jsx("p", { className: "hint", children: "It's on the page you saw after buying, and on your account page on the NAMI website." })] })), (choice === "free" || choice === "own") && (_jsx("p", { className: "hint", children: hint ?? "Your key is saved only on this PC (in NAMI's .env file) and sent only to that AI company." })), _jsxs("div", { className: "onboard-actions", children: [_jsx("button", { className: "pill-btn ghost", onClick: () => go(prevStep(step)), children: "back" }), choice && choice !== "later"
                                        ? _jsx("button", { className: "pill-btn", disabled: busy || !canSave, onClick: () => void saveBrain(), children: busy ? "checking…" : "use this" })
                                        : _jsx("button", { className: "pill-btn", onClick: next, children: choice === "later" ? "continue" : "skip" })] })] })), step === "tour" && (stop ? (_jsxs(_Fragment, { children: [_jsxs("h2", { children: [_jsx("span", { className: "onboard-emoji", children: stop.label }), " ", stop.heading] }), _jsx("p", { children: stop.text }), _jsxs("p", { className: "hint", children: [stopIdx + 1, " of ", toolbar.stops.length] }), _jsxs("div", { className: "onboard-actions", children: [_jsx("button", { className: "pill-btn ghost", onClick: () => (stopIdx > 0 ? setStopIdx(stopIdx - 1) : go(prevStep(step))), children: "back" }), _jsx("button", { className: "pill-btn ghost", onClick: next, children: "skip tour" }), _jsx("button", { className: "pill-btn", onClick: () => (stopIdx + 1 < toolbar.stops.length ? setStopIdx(stopIdx + 1) : next()), children: "next" })] })] })) : (_jsxs(_Fragment, { children: [_jsx("h2", { children: "Your buttons" }), _jsx("p", { children: "Everything you can do with me is in the row of buttons at the bottom. Hover any of them to see what it does." }), _jsx("div", { className: "onboard-actions", children: _jsx("button", { className: "pill-btn", onClick: next, children: "got it" }) })] }))), step === "done" && (_jsxs(_Fragment, { children: [_jsxs("h2", { children: ["All set", savedName ? `, ${savedName}` : "", "! \u2726"] }), _jsx("p", { children: brainSummary(nami.config)
                                    ? _jsx(_Fragment, { children: "Say hi with \uD83D\uDCAC, or press the green \u2706 to call me." })
                                    : _jsx(_Fragment, { children: "Type to me with \uD83D\uDCAC. When you want real conversations, add a brain in \u2699 Settings." }) }), _jsx(ConsentChoices, {}), _jsx("p", { className: "hint", children: "See this again any time: \u2699 Settings \u2192 \u201Cwelcome tour\u201D." }), _jsx("div", { className: "onboard-actions", children: _jsx("button", { className: "pill-btn", autoFocus: true, onClick: () => props.onClose(true), children: "start" }) })] })), error && _jsx("p", { className: "hint error", children: error })] })] }));
}
function Choice(props) {
    const on = props.cur === props.id;
    return (_jsxs("button", { type: "button", role: "radio", "aria-checked": on, className: `onboard-choice ${on ? "on" : ""}`, onClick: () => props.set(props.id), children: [_jsx("b", { children: props.title }), _jsx("span", { children: props.text })] }));
}
function KeyInput(props) {
    return (_jsx("input", { type: "password", value: props.value, placeholder: props.placeholder, autoComplete: "off", spellCheck: false, onChange: (e) => props.onChange(e.target.value), "aria-label": "API key" }));
}
/** Put the tour card just above the highlighted button, kept inside the window. */
function tourCardPosition(r) {
    const w = Math.min(340, window.innerWidth - 24);
    const left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 12));
    return { position: "fixed", left, width: w, bottom: Math.max(12, window.innerHeight - r.top + 18), top: "auto", transform: "none" };
}
