import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { CoachCard } from "../coach/CoachCard";
import { useCallback, useEffect, useRef, useState } from "react";
import { savedQuality, savedRoom, Stage } from "../avatar/stage";
import { api } from "../lib/api";
import { ChatPanel, DebugPanel, Drawer, MemoryPanel, SettingsPanel } from "./Panels";
import { StylePanel } from "./StylePanel";
import { BUILTIN_VOICE_KEY, useNami } from "./useNami";
import { PlayLayer } from "../play/PlayLayer";
import { RallyGame } from "../games/RallyGame";
import { ConsolePanel } from "../games/ConsolePanel";
import { useEveryday } from "../everyday/useEveryday";
import { EverydayPanel, FocusPill, LyricLine, RingingCard } from "../everyday/EverydayPanel";
import { useLife } from "../life/useLife";
import { LifePanel } from "../life/LifePanel";
import { CompanionPanel } from "./CompanionPanel";
import { PhonePanel } from "./PhonePanel";
import { DiscordPanel } from "./DiscordPanel";
import { companionAvatarUrl, companionsApi } from "../lib/companions";
import { MinecraftPanel } from "../games/MinecraftPanel";
import { GameOverlay } from "./GameOverlay";
import { GamePick } from "./GamePick";
import { DeskButton } from "../desk/DeskButton";
import { openOverlayWindow, savedOverlaySize } from "./overlay";
import { Onboarding } from "../onboarding/Onboarding";
import { ONBOARDED_KEY, ONBOARDING_VERSION, shouldAutoOpen } from "../onboarding/steps";
import { PhotoMode } from "../photo/PhotoMode";
import { PresenceSettings, usePresence } from "../play/PresenceSettings";
import { AgeGate } from "../safety/AgeGate";
import { CrisisCard } from "../safety/CrisisCard";
import { PrivacySettings } from "../safety/PrivacySettings";
import { AI_BADGE_TITLE, AiReminder } from "../safety/aiReminder";
import { fpsBucket, safetyApi, track } from "../safety/safetyApi";
import "../safety/safety.css";
function useClock(start) {
    const [, tick] = useState(0);
    useEffect(() => {
        if (!start)
            return;
        const id = setInterval(() => tick((x) => x + 1), 1000);
        return () => clearInterval(id);
    }, [start]);
    if (!start)
        return "";
    const s = Math.floor((Date.now() - start) / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
export function App() {
    const host = useRef(null);
    const stage = useRef(null);
    const [panel, setPanel] = useState(null);
    const [showDebug, setShowDebug] = useState(false);
    const [stats, setStats] = useState(null);
    const [avatarStatus, setAvatarStatus] = useState("built-in placeholder");
    const [quality, setQuality] = useState(savedQuality());
    const [room, setRoom] = useState(savedRoom());
    const nami = useNami(stage);
    const [photo, setPhoto] = useState(false); // 📸 photo mode (src/photo)
    // safety (src/safety): 18+ gate first, then an "AI" reminder every 3 hours of use
    const [age, setAge] = useState(null);
    useEffect(() => { safetyApi.age().then(setAge).catch(() => setAge(null)); }, [nami.config]);
    const ageBlocked = !!age && age.required && !age.age_ok;
    const [aiReminder, setAiReminder] = useState(null);
    // first-launch welcome (src/onboarding): opens by itself once for a new player, again from Settings
    const [welcome, setWelcome] = useState(false);
    const welcomeChecked = useRef(false);
    useEffect(() => {
        if (welcomeChecked.current || !nami.config || !age || ageBlocked)
            return;
        welcomeChecked.current = true;
        if (shouldAutoOpen(nami.config, localStorage))
            setWelcome(true);
    }, [nami.config, age, ageBlocked]);
    const closeWelcome = useCallback(() => {
        localStorage.setItem(ONBOARDED_KEY, String(ONBOARDING_VERSION)); // finished or skipped: don't nag
        setWelcome(false);
    }, []);
    // game overlay: Nami in a small always-on-top window while Tally plays
    const [overlay, setOverlay] = useState(null);
    const [overlaySize, setOverlaySize] = useState(savedOverlaySize());
    const closeOverlay = useCallback(() => {
        setOverlay((o) => { try {
            o?.win.close();
        }
        catch { /* already closed */ } return null; });
    }, []);
    const openOverlay = async () => {
        if (overlay) {
            closeOverlay();
            return;
        }
        const o = await openOverlayWindow(overlaySize); // straight from the click: browsers need the gesture
        if (o)
            setOverlay(o);
    };
    useEffect(() => () => { try {
        overlay?.win.close();
    }
    catch { /* gone */ } }, [overlay]);
    const clock = useClock(nami.callStart);
    const everyday = useEveryday({ stage, say: nami.say, runAction: nami.runAction, sessionId: nami.sessionId,
        offline: nami.config?.chat_provider === "mock" });
    const live = nami.status === "live";
    const inCall = live || nami.status === "connecting";
    // her life: mood on her face, holiday decorations, and her daily routine when it's quiet
    const life = useLife(stage, inCall || photo || !!nami.game || nami.phase !== "idle"
        || everyday.focus.phase === "focus" || everyday.focus.phase === "break" || !!everyday.now, // studying or dancing: no wandering off
    nami.lines.length);
    useEffect(() => {
        if (!host.current)
            return;
        let s;
        try {
            s = new Stage(host.current);
        }
        catch (e) {
            setAvatarStatus(`3D unavailable: ${e.message}`);
            return;
        }
        stage.current = s;
        window.namiStage = s; // for e2e screenshots and console debugging
        // a custom companion's own look if one is active, else assets/avatars/nami.vrm (or the first .vrm)
        companionsApi.list().then((l) => l.companions.find((c) => c.id === l.active && c.has_avatar) ?? null)
            .catch(() => null)
            .then(async (c) => {
            if (c) {
                setAvatarStatus(`loading ${c.name}…`);
                try {
                    await s.loadVrm(companionAvatarUrl(c.id, c.updated_at));
                    setAvatarStatus(`${c.name} (custom)`);
                    return;
                }
                catch (e) {
                    setAvatarStatus(`${c.name}'s look failed: ${e.message}`);
                }
            }
            const r = await api.avatars();
            if (!r.default)
                return;
            setAvatarStatus(`loading ${r.default}…`);
            try {
                await s.loadVrm(api.avatarUrl(r.default));
                setAvatarStatus(r.default);
            }
            catch (e) {
                setAvatarStatus(`placeholder (${r.default} failed: ${e.message})`);
            }
        }).catch(() => { });
        const id = setInterval(() => setStats({ ...s.stats }), 1000);
        return () => { clearInterval(id); s.dispose(); stage.current = null; };
    }, []);
    // hotkeys: M mute, Esc interrupt, Ctrl+Shift+D debug
    useEffect(() => {
        const onKey = (e) => {
            const t = e.target; // typing anywhere (chat, companion persona, reminders): no hotkeys
            if (t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable))
                return;
            if (e.key === "Escape")
                nami.interrupt();
            else if (e.key.toLowerCase() === "m" && inCall)
                nami.setMuted(!nami.muted);
            else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "d")
                setShowDebug((v) => !v);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [nami, inCall]);
    const loadVrm = async (url, label) => {
        if (!stage.current)
            return;
        setAvatarStatus(`loading ${label}…`);
        try {
            await stage.current.loadVrm(url, (p) => setAvatarStatus(`loading ${label}… ${Math.round(p * 100)}%`));
            setAvatarStatus(label);
        }
        catch (e) {
            setAvatarStatus(`load failed: ${e.message}`);
        }
    };
    // leaving the 👗 panel ends decorating (and saves the layout)
    useEffect(() => { if (panel !== "style" && stage.current?.decorating)
        stage.current.stopDecorating(); }, [panel]);
    // switching companions: their look, their reply voice, their name everywhere
    const applyCompanion = async (c) => {
        if (c) {
            if (!localStorage.getItem(BUILTIN_VOICE_KEY) && nami.voice)
                localStorage.setItem(BUILTIN_VOICE_KEY, nami.voice);
            nami.setVoice(c.voice);
            if (c.has_avatar)
                await loadVrm(companionAvatarUrl(c.id, c.updated_at), `${c.name} (custom)`);
            else {
                stage.current?.useProcedural();
                setAvatarStatus(`${c.name}: built-in placeholder (add a look in 👤)`);
            }
        }
        else {
            const v = localStorage.getItem(BUILTIN_VOICE_KEY);
            if (v) {
                nami.setVoice(v);
                localStorage.removeItem(BUILTIN_VOICE_KEY);
            }
            const r = await api.avatars().catch(() => ({ default: null }));
            if (r.default)
                await loadVrm(api.avatarUrl(r.default), r.default);
            else {
                stage.current?.useProcedural();
                setAvatarStatus("built-in placeholder");
            }
        }
        await nami.refreshConfig();
        await nami.refreshDuo(); // the partner can't also be the active one
    };
    // duo mode: put the second companion beside her (their own look, Nami's model, or the placeholder)
    const partner = nami.duo?.partner ?? null;
    const partnerKey = partner ? `${partner.id}:${partner.updated_at}:${partner.has_avatar}` : "";
    useEffect(() => {
        const s = stage.current;
        if (!s)
            return;
        if (!partner) {
            void s.setPartner(null);
            return;
        }
        void (async () => {
            let url = "procedural";
            if (partner.builtin) {
                const r = await api.avatars().catch(() => ({ default: null }));
                if (r.default)
                    url = api.avatarUrl(r.default);
            }
            else if (partner.has_avatar)
                url = companionAvatarUrl(partner.id, partner.updated_at);
            try {
                await s.setPartner(url);
            }
            catch {
                await s.setPartner("procedural").catch(() => { });
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [partnerKey]);
    // keep Nami visible to the right of the game panel
    useEffect(() => { stage.current?.setViewShift(nami.game && window.innerWidth > 760 ? 0.3 : 0); }, [nami.game]);
    const mcPlaying = nami.mcView?.phase === "playing";
    const gameView = !!nami.gamer && ["launching", "running", "paused", "asking"].includes(nami.gamer.status);
    // "Playing Minecraft with Nami" on Tally's Discord profile (off switch in Settings)
    usePresence({ photo, game: nami.game, mcPlaying, consoleTitle: gameView ? nami.gamer?.game?.title ?? null : null,
        sharing: nami.sharing, screenGame: nami.screenGame,
        focus: everyday.focus.phase === "focus" || everyday.focus.phase === "break", music: !!everyday.now, inCall });
    const toggle = (p) => setPanel((cur) => {
        if (cur !== p && p)
            track({ name: "feature_opened", props: { panel: p } });
        return cur === p ? null : p;
    });
    // "Nami is an AI" every 3 hours of continuous use (typing, clicking, or a live call counts)
    const reminder = useRef(new AiReminder(Date.now()));
    const inCallRef = useRef(false);
    inCallRef.current = inCall;
    useEffect(() => {
        const mark = () => reminder.current.activity(Date.now());
        window.addEventListener("keydown", mark);
        window.addEventListener("pointerdown", mark);
        const id = window.setInterval(() => {
            const now = Date.now();
            if (inCallRef.current)
                reminder.current.activity(now);
            if (reminder.current.tick(now)) {
                const h = Math.round(reminder.current.minutes(now) / 60);
                setAiReminder(`Quick reminder: Nami is an AI, not a real person. You've been here about ${h} hours, maybe take a short break?`);
                nami.inCallNote("[app] Three hours in. In one short line, remind the user you're an AI and suggest a quick stretch break. Don't make it a big deal.");
            }
        }, 60_000);
        return () => { window.removeEventListener("keydown", mark); window.removeEventListener("pointerdown", mark); window.clearInterval(id); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    // one anonymous "app started" count (only sent if the player opted in), once fps has settled
    const started = useRef(false);
    useEffect(() => {
        if (started.current || !nami.config || !stats || stats.fps <= 0)
            return;
        started.current = true;
        const p = nami.config.chat_provider;
        track({ name: "app_started", props: {
                quality: quality === "low" ? "low" : "high", fps: fpsBucket(stats.fps),
                brain: p === "mock" ? "none" : p === "nvidia" ? "free" : p === "local" ? "offline" : p === "nami-cloud" ? "plan" : "own",
            } });
    }, [nami.config, stats, quality]);
    const statusText = nami.backendError ? "backend offline"
        : nami.status === "connecting" ? "connecting…"
            : live ? `live ${clock}`
                : nami.config?.chat_provider === "mock" && !nami.config.realtime_available ? "no AI connected"
                    : "ready";
    const phaseLabel = {
        listening: "listening", thinking: "thinking…", speaking: "talking", connecting: "", idle: "",
    };
    return (_jsxs("div", { className: `app ${photo ? "photo-on" : ""}`, children: [_jsx("div", { className: "viewport", ref: host }), overlay && (_jsxs(_Fragment, { children: [_jsx(GameOverlay, { win: overlay.win, onTop: overlay.onTop, stage: stage.current, nami: nami, size: overlaySize, onSize: setOverlaySize, onClose: closeOverlay }), _jsxs("div", { className: "overlay-away", children: [_jsxs("p", { children: ["Nami is in the game overlay ", overlay.onTop ? "(always on top)" : "", "."] }), _jsx("p", { className: "hint", children: "Drag it to any corner of your screen; it opens there next time. For games, use borderless or windowed mode: exclusive fullscreen hides every overlay." }), _jsx("button", { className: "pill-btn", onClick: closeOverlay, children: "bring her back" })] })] })), _jsxs("header", { className: "topbar", children: [_jsxs("div", { className: "title", children: [_jsx("span", { className: "logo", children: "NAMI" }), _jsx("span", { className: "sparkle", children: "\u2726" }), _jsx("span", { className: "ai-badge", title: AI_BADGE_TITLE, "aria-label": AI_BADGE_TITLE, children: "AI" })] }), _jsxs("div", { className: `status ${live ? "live" : nami.backendError ? "bad" : ""}`, children: [_jsx("i", { className: "dot" }), statusText] }), _jsxs("div", { className: "privacy", children: [_jsxs("span", { className: `indicator ${live && !nami.muted ? "on" : ""}`, title: "Microphone", children: ["\uD83C\uDF99 ", live ? (nami.muted ? "muted" : "on") : "off"] }), _jsx("span", { className: "indicator", title: "Camera is never used in this build", children: "\uD83D\uDCF7 off" }), nami.sharing ? (_jsx("button", { className: "indicator on watching", onClick: () => nami.stopScreen(), title: "Nami is watching the window or screen you picked. Click to stop right away.", children: "\uD83D\uDDA5 watching \u00B7 stop" })) : (_jsx("span", { className: "indicator", title: "Nami can't see your screen. Press \uD83D\uDDA5 below to share a window or your screen.", children: "\uD83D\uDDA5 off" })), nami.sharing === "game" && _jsx(GamePick, { title: nami.screenGame, onTitle: nami.setScreenGame }), _jsx(FocusPill, { ev: everyday }), everyday.now && _jsxs("span", { className: "indicator on", title: `Playing: ${everyday.now.title}`, children: ["\uD83C\uDFB5 ", everyday.now.title] }), mcPlaying && (_jsx("span", { className: "indicator on", title: "Nami is in your Minecraft world as a player. Leave from the Minecraft panel (\uD83D\uDD79).", children: "\u26CF in Minecraft" })), gameView && (_jsxs("span", { className: "indicator on", title: "Nami is looking at the emulator window only (to play the game). Stop her in the Play panel.", children: ["\uD83D\uDD79 game view ", nami.gamer?.status === "paused" ? "paused" : "on"] }))] })] }), nami.backendError && (_jsxs("div", { className: "banner", children: ["Can\u2019t reach the NAMI backend (", nami.backendError, "). Start it with ", _jsx("code", { children: "scripts\\run.ps1" }), " and", _jsx("button", { className: "pill-btn small", onClick: () => void nami.refreshConfig(), children: "retry" })] })), aiReminder && (_jsxs("div", { className: "ai-reminder", role: "status", children: [_jsx("span", { children: aiReminder }), _jsx("button", { className: "pill-btn small", onClick: () => setAiReminder(null), children: "got it" })] })), phaseLabel[nami.phase] && _jsx("div", { className: `phase phase-${nami.phase}`, children: phaseLabel[nami.phase] }), nami.caption && _jsx("div", { className: "caption", children: nami.caption }), nami.recap && _jsx(CoachCard, { recap: nami.recap, onClose: nami.closeRecap }), _jsx(LyricLine, { ev: everyday }), _jsx(RingingCard, { ev: everyday }), nami.game === "console" && (_jsx(ConsolePanel, { status: nami.gamer, onStatus: nami.setGamer, onClose: nami.closeGame, onSwitch: () => nami.setGame("minecraft") })), nami.game === "minecraft" && (_jsx(MinecraftPanel, { view: nami.mcView, onView: nami.setMcView, onClose: nami.closeGame, onSwitch: () => nami.setGame("console") })), nami.game === "rally" && (_jsx(RallyGame, { onReact: nami.onGameReact, onScore: nami.onGameScore, onEnd: nami.onGameEnd, onClose: nami.closeGame })), _jsxs("nav", { className: "controls", "aria-label": "Call controls", children: [inCall && (_jsx("button", { className: `round-btn ${nami.muted ? "off" : ""}`, onClick: () => nami.setMuted(!nami.muted), title: "Mute (M)", children: nami.muted ? "🔇" : "🎙" })), _jsx("button", { className: "round-btn", disabled: true, title: "Camera: coming in Sprint 5 (opt-in only)", children: "\uD83D\uDCF7" }), _jsx("button", { className: `round-btn ${nami.sharing ? "on" : ""}`, onClick: () => (nami.sharing ? nami.stopScreen() : void nami.startScreen()), title: nami.sharing ? "Stop sharing your screen" : "Share a window or your screen so Nami can watch along", children: "\uD83D\uDDA5" }), inCall ? (_jsx("button", { className: "round-btn end", onClick: nami.endCall, title: "End call", children: "\u2706" })) : (_jsx("button", { className: "round-btn call", onClick: () => void nami.startCall(), disabled: !nami.config?.realtime_available && !nami.config?.free_voice_available, title: nami.config?.realtime_available ? "Start voice call"
                            : nami.config?.free_voice_available ? `Start a free voice call (your speech is turned into text on this PC, ${nami.config.chat_provider} answers, Piper speaks)`
                                : "Voice calls need an AI key in .env (NVIDIA_API_KEY is free)", children: "\u2706" })), _jsx("button", { className: "round-btn", onClick: nami.interrupt, title: "Stop Nami talking (Esc)", children: "\u270B" }), _jsx("button", { className: `round-btn ${nami.game === "rally" ? "active" : ""}`, title: "Play Neon Rally with Nami", onClick: () => (nami.game === "rally" ? nami.closeGame() : (nami.setGame("rally"), stage.current?.setShot("face"))), children: "\uD83C\uDFAE" }), _jsx("button", { className: `round-btn ${nami.game === "console" || nami.game === "minecraft" ? "active" : gameView || mcPlaying ? "playing" : ""}`, title: "Play together: Minecraft with Nami, or let her play a console game while you watch", onClick: () => (nami.game === "console" || nami.game === "minecraft" ? nami.closeGame()
                            : nami.setGame(mcPlaying || !gameView ? "minecraft" : "console")), children: "\uD83D\uDD79" }), _jsx("button", { className: `round-btn ${photo ? "active" : ""}`, disabled: !!overlay, title: overlay ? "Bring Nami back from the game overlay to take photos" : "Photo mode: pose Nami, frame the shot, save a picture or wallpaper", onClick: () => { if (stage.current) {
                            setPanel(null);
                            setPhoto(true);
                        } }, children: "\uD83D\uDCF8" }), _jsx(DeskButton, { stage: stage, lines: nami.lines, caption: nami.caption, pipOpen: !!overlay, onPip: () => void openOverlay() }), _jsx("span", { className: "sep" }), _jsx("button", { className: `round-btn ${panel === "everyday" ? "active" : everyday.ringing.length ? "playing" : ""}`, onClick: () => toggle("everyday"), title: "Reminders and alarms, study buddy, music", children: "\u23F0" }), _jsx("button", { className: `round-btn ${panel === "chat" ? "active" : ""}`, onClick: () => toggle("chat"), title: "Text chat", children: "\uD83D\uDCAC" }), _jsx("button", { className: `round-btn ${panel === "play" ? "active" : ""}`, onClick: () => toggle("play"), title: "Mini-games, clips, watch party, stream co-host and trophies", children: "\u2728" }), _jsxs("button", { className: `round-btn ${panel === "life" ? "active" : ""}`, onClick: () => toggle("life"), title: life.life ? `Nami's life: ${life.life.mood.label}, friendship level ${life.life.bond.level}, diary` : "Nami's life: mood, friendship, diary", children: [life.life?.mood.emoji ?? "📔", life.life?.story?.news.length ? _jsx("i", { className: "news-dot", title: "Nami has news" }) : null] }), _jsx("button", { className: `round-btn ${panel === "memory" ? "active" : ""}`, onClick: () => toggle("memory"), title: "Memory", children: "\uD83E\uDDE0" }), _jsx("button", { className: `round-btn ${panel === "style" ? "active" : ""}`, onClick: () => toggle("style"), title: "Outfits, moves, decorating and her pet", children: "\uD83D\uDC57" }), _jsx("button", { className: `round-btn ${panel === "companions" ? "active" : ""}`, onClick: () => toggle("companions"), title: "Companions: make your own character", children: "\uD83D\uDC64" }), _jsx("button", { className: `round-btn ${panel === "phone" ? "active" : ""}`, onClick: () => toggle("phone"), title: "Phone: text your companion from your phone", children: "\uD83D\uDCF1" }), _jsx("button", { className: `round-btn ${panel === "discord" ? "active" : ""}`, onClick: () => toggle("discord"), title: "Discord: Nami joins your voice calls with friends", children: "\uD83C\uDFA7" }), _jsx("button", { className: `round-btn ${panel === "settings" ? "active" : ""}`, onClick: () => toggle("settings"), title: "Settings", children: "\u2699" })] }), panel === "chat" && _jsx(Drawer, { title: "chat", onClose: () => setPanel(null), children: _jsx(ChatPanel, { lines: nami.lines, onSend: (t) => void nami.sendText(t), live: live }) }), panel === "settings" && (_jsxs(Drawer, { title: "settings", onClose: () => setPanel(null), children: [_jsx(SettingsPanel, { config: nami.config, devices: nami.devices, setDevices: nami.setDevices, inCall: inCall, onProvider: (p) => void nami.switchProvider(p), onRefresh: () => void nami.refreshConfig(), onVrmFile: (f) => void loadVrm(URL.createObjectURL(f), f.name), onVrmName: (n) => void loadVrm(api.avatarUrl(n), n), onProcedural: () => { stage.current?.useProcedural(); setAvatarStatus("built-in placeholder"); }, avatarStatus: avatarStatus, voice: nami.voice, onVoice: nami.setVoice, onPreviewVoice: nami.previewVoice, quality: quality, stats: stats, onQuality: (q) => { stage.current?.setQuality(q); setQuality(q); }, room: room, onRoom: (r) => { setRoom(r); void stage.current?.setRoom(r).then((ok) => { if (!ok)
                            setRoom(stage.current?.currentRoom ?? "neon"); }); } }), _jsx(PresenceSettings, {}), _jsx(PrivacySettings, { quality: quality, fps: stats?.fps ?? null, brain: nami.config?.chat_provider ?? "none" }), _jsx("button", { className: "pill-btn ghost", onClick: () => { setPanel(null); setWelcome(true); }, children: "welcome tour" }), _jsx("button", { className: "pill-btn ghost", onClick: () => setShowDebug((v) => !v), children: "developer panel (Ctrl+Shift+D)" })] })), _jsx(PlayLayer, { nami: nami, stage: stage.current, open: panel === "play", onClose: () => setPanel(null) }), panel === "everyday" && _jsx(Drawer, { title: "nami's helper", onClose: () => setPanel(null), children: _jsx(EverydayPanel, { ev: everyday }) }), panel === "life" && _jsx(Drawer, { title: "life", onClose: () => setPanel(null), children: _jsx(LifePanel, { life: life.life, onLife: life.setLife }) }), panel === "companions" && _jsx(Drawer, { title: "companions", onClose: () => setPanel(null), children: _jsx(CompanionPanel, { onActivated: (c) => void applyCompanion(c), duo: nami.duo, onDuo: (id) => void nami.setDuo(id) }) }), panel === "phone" && _jsx(Drawer, { title: "phone", onClose: () => setPanel(null), children: _jsx(PhonePanel, {}) }), panel === "discord" && _jsx(Drawer, { title: "discord calls", onClose: () => setPanel(null), children: _jsx(DiscordPanel, {}) }), panel === "memory" && _jsx(Drawer, { title: "memory", onClose: () => setPanel(null), children: _jsx(MemoryPanel, {}) }), panel === "style" && (_jsx(Drawer, { title: "style", onClose: () => { if (stage.current?.decorating)
                    stage.current.stopDecorating(); setPanel(null); }, children: _jsx(StylePanel, { stage: stage.current, notice: (k, d, f) => void nami.notice(k, d, f), onDecorating: () => { } }) })), photo && stage.current && (_jsx(PhotoMode, { stage: stage.current, name: nami.config?.personality?.name ?? "Nami", onClose: () => setPhoto(false) })), nami.crisis && _jsx(CrisisCard, { text: nami.crisis, onClose: nami.closeCrisis }), age && ageBlocked && _jsx(AgeGate, { status: age, onStatus: setAge }), welcome && _jsx(Onboarding, { nami: nami, onFace: () => stage.current?.setShot("face"), onClose: closeWelcome }), showDebug && (_jsx(Drawer, { title: "debug", side: "left", onClose: () => setShowDebug(false), children: _jsx(DebugPanel, { debug: nami.debug, phase: nami.phase, state: nami.charState, stats: stats, status: nami.status, stage: stage.current }) }))] }));
}
