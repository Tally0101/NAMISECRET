import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Play together (features 1-5 of the plan): the ✨ panel and everything that runs with it.
 *  - 🎬 Clip button: a rolling 9:16 buffer (opt-in), F9 / button / "Nami, clip that!" saves the last 30 s.
 *    Auto-clips: while the buffer is on she saves funny or hype moments herself (play/hype.ts).
 *  - 🎲 Mini-games: Trivia Night, Neon Beat, Neon Eights, "How well do you know me?", Moonpatch Garden.
 *  - 🍿 Watch party: screen watching in watch mode, plus the tab's speech as text.
 *  - 📡 Stream co-host: settings for the OBS overlay page (/overlay) that reads chat.
 *  - 🏆 Trophies: stats and achievements (earned only).
 */
import { CoachTab } from "../coach/CoachTab";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { Drawer } from "../ui/Panels";
import { playBus } from "./bus";
import { isClipCommand } from "./clip";
import { ClipRecorder } from "./clipRecorder";
import { clipCaption, clipReason, HypeMeter, POST_ROLL_MS } from "./hype";
import { CardGame } from "./games/CardGame";
import { GardenGame } from "./games/GardenGame";
import { QuizGame } from "./games/QuizGame";
import { RhythmGame } from "./games/RhythmGame";
import { ChatVotePanel } from "./ChatVotePanel";
import { playApi } from "./playApi";
import { TabListener } from "./watchParty";
import { photoApi } from "../photo/photoApi";
import { shareText } from "../photo/photo";
const BUFFER_KEY = "nami.clipBuffer";
const AUTO_KEY = "nami.autoClips"; // on unless turned off (only works while the buffer is on)
const SENS_KEY = "nami.autoClipSensitivity";
const OVERLAY_URL = "http://127.0.0.1:8765/overlay";
let toastId = 0;
export function PlayLayer(props) {
    const { nami, stage } = props;
    const host = useRef(nami);
    host.current = nami;
    const [tab, setTab] = useState("games");
    const [game, setGame] = useState(null);
    const [toasts, setToasts] = useState([]);
    const toast = useCallback((text, action, ms = 6000) => {
        const id = ++toastId;
        setToasts((t) => [...t.slice(-3), { id, text, action }]);
        window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
    }, []);
    const celebrate = useCallback((list) => {
        for (const a of list ?? [])
            toast(`🏆 Trophy unlocked: ${a.icon} ${a.title}${a.reward ? " (free reward!)" : ""}`, undefined, 8000);
    }, [toast]);
    // ---- 🎬 clips ----------------------------------------------------------------------
    const rec = useRef(null);
    const [bufferOn, setBufferOn] = useState(() => localStorage.getItem(BUFFER_KEY) === "1");
    const [saving, setSaving] = useState(false);
    const [clips, setClips] = useState(null);
    const [buffered, setBuffered] = useState(0);
    const stageRef = useRef(stage);
    stageRef.current = stage;
    useEffect(() => {
        if (!bufferOn) {
            rec.current?.stop();
            rec.current = null;
            return;
        }
        if (!stage)
            return;
        const r = new ClipRecorder({
            nami: () => stageRef.current?.canvas ?? null,
            screen: () => host.current.screenStream(), // only while the "watching" pill is on
            voice: () => host.current.voiceStream(),
        });
        try {
            r.start();
            rec.current = r;
        }
        catch (e) {
            toast(`🎬 ${e.message}`);
            setBufferOn(false);
        }
        const id = window.setInterval(() => setBuffered(r.buffered), 1000);
        return () => { window.clearInterval(id); r.stop(); if (rec.current === r)
            rec.current = null; };
    }, [bufferOn, stage, toast]);
    const toggleBuffer = (on) => {
        localStorage.setItem(BUFFER_KEY, on ? "1" : "0");
        setBufferOn(on);
        if (on)
            toast("🎬 Clip buffer on: the last 30 seconds are always ready. Press F9, 🎬, or say \"Nami, clip that!\"");
    };
    const refreshClips = useCallback(() => { playApi.clips().then(setClips).catch(() => { }); }, []);
    // auto-clips: she watches the hype level and saves the moment herself
    const [autoOn, setAutoOn] = useState(() => localStorage.getItem(AUTO_KEY) !== "0");
    const [sens, setSens] = useState(() => (["low", "normal", "high"].includes(localStorage.getItem(SENS_KEY) ?? "") ? localStorage.getItem(SENS_KEY) : "normal"));
    const meter = useRef(new HypeMeter(sens));
    meter.current.sensitivity = sens;
    const autoRef = useRef(autoOn);
    autoRef.current = autoOn;
    const autoTimer = useRef(0);
    useEffect(() => () => window.clearTimeout(autoTimer.current), []);
    const toggleAuto = (on) => { localStorage.setItem(AUTO_KEY, on ? "1" : "0"); setAutoOn(on); };
    const pickSens = (v) => { localStorage.setItem(SENS_KEY, v); setSens(v); };
    const removeClip = useCallback((file) => {
        playApi.deleteClip(file).then(() => { toast("🗑 Clip deleted"); refreshClips(); }).catch((e) => toast(`Couldn't delete: ${e.message}`));
    }, [toast, refreshClips]);
    const saveClip = useCallback(async (auto) => {
        if (!rec.current) {
            if (auto)
                return;
            toast("🎬 Turn on the clip buffer first (✨ → Clips). It can only save what it recorded.", { label: "turn on", run: () => toggleBuffer(true) });
            return;
        }
        if (saving)
            return;
        setSaving(true);
        if (!auto)
            meter.current.noteManualClip(performance.now());
        if (!auto)
            toast("🎬 Saving the last 30 seconds…", undefined, 2500);
        try {
            const r = await rec.current.save(undefined, auto ? { auto: true, caption: auto.caption } : {});
            if (auto) {
                toast(`🎬 Nami clipped that herself (${auto.reason}). Caption is ready in ✨ → Clips.`, { label: "delete it", run: () => removeClip(r.file) }, 12_000);
                host.current.express({ emotion: "playful", intensity: 0.6, gesture: "smirk" });
            }
            else {
                toast(`🎬 Saved ${r.file}${r.mp4 ? "" : " (WebM: ffmpeg not found, so no MP4)"}`, { label: "open folder", run: () => void playApi.openClips() }, 9000);
                host.current.express({ emotion: "excited", intensity: 0.7, gesture: "cheer" });
            }
            celebrate(r.new);
            refreshClips();
        }
        catch (e) {
            toast(`🎬 Couldn't save: ${e.message}`);
        }
        finally {
            setSaving(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [saving, toast, celebrate, refreshClips, removeClip]);
    const saveRef = useRef(saveClip);
    saveRef.current = saveClip;
    // ---- events from the app: captions, "clip that", clip-worthy moments, game results ----
    const lastWorthy = useRef(0);
    useEffect(() => playBus.on((e) => {
        if (rec.current && autoRef.current) {
            const call = meter.current.feed(e, performance.now(), rec.current.buffered);
            if (call) { // wait a moment so the reaction lands in the clip, then save
                window.clearTimeout(autoTimer.current);
                autoTimer.current = window.setTimeout(() => void saveRef.current({ caption: clipCaption(call), reason: clipReason(call) }), POST_ROLL_MS);
            }
        }
        if (e.type === "line") {
            if (e.role === "system")
                return;
            rec.current?.captions.add(e.role === "user" ? "Tally" : "Nami", e.text, performance.now());
            if (e.role === "user" && isClipCommand(e.text))
                void saveRef.current();
        }
        else if (e.type === "moment") {
            // with auto-clips off, she only suggests a clip on big moments
            if (!e.important || autoRef.current || !rec.current || performance.now() - lastWorthy.current < 60_000)
                return;
            lastWorthy.current = performance.now();
            toast("🎬 Nami: \"that was clip-worthy!\"", { label: "save clip", run: () => void saveRef.current() }, 12_000);
        }
        else if (e.type === "game") {
            playApi.gameResult(e.game, e.result, e.seconds).then((r) => celebrate(r.new)).catch(() => { });
        }
    }), [toast, celebrate]);
    // F9 saves a clip (Ctrl+Shift+C is the browser's inspector)
    useEffect(() => {
        const onKey = (e) => { if (e.key === "F9") {
            e.preventDefault();
            void saveRef.current();
        } };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);
    // console game (Nami plays in the emulator) counts as finished together when it stops
    const gamerWas = useRef({ active: false, since: 0 });
    useEffect(() => {
        const active = !!nami.gamer && ["launching", "running", "paused", "asking"].includes(nami.gamer.status);
        const w = gamerWas.current;
        if (active && !w.active)
            gamerWas.current = { active, since: Date.now() };
        else if (!active && w.active) {
            gamerWas.current = { active, since: 0 };
            const secs = (Date.now() - w.since) / 1000;
            if (secs > 60)
                playBus.emit({ type: "game", game: "console", result: "finished", seconds: secs });
        }
    }, [nami.gamer]);
    // ---- 🍿 watch party ---------------------------------------------------------------
    const tabAudio = useRef(null);
    const [quiet, setQuiet] = useState(false);
    const [heard, setHeard] = useState(null);
    useEffect(() => {
        if (nami.sharing !== "watch") {
            tabAudio.current?.stop();
            tabAudio.current = null;
            setHeard(null);
            return;
        }
        const l = new TabListener((m) => console.warn("watch party speech-to-text:", m));
        const stream = host.current.screenStream();
        setHeard(stream ? l.start(stream) : false);
        tabAudio.current = l;
        const id = window.setInterval(() => { playApi.bump("watch_seconds", 60).then((r) => celebrate(r.new)).catch(() => { }); }, 60_000);
        return () => { window.clearInterval(id); l.stop(); };
    }, [nami.sharing, celebrate]);
    // ---- 📡 co-host --------------------------------------------------------------------
    const [cohost, setCohost] = useState(null);
    const [form, setForm] = useState({ twitch: "", youtube: "", every: 40, mods: false, thanks: true, block: "" });
    const [testText, setTestText] = useState("");
    useEffect(() => {
        if (!props.open || tab !== "cohost")
            return;
        let first = true;
        const tick = () => playApi.cohost().then((v) => {
            setCohost(v);
            if (first) {
                first = false;
                const s = v.settings;
                setForm({ twitch: s.twitch_channel, youtube: s.youtube_video_id, every: s.reply_every_s, mods: s.mods_only, thanks: s.thank_events, block: s.blocklist.join(", ") });
            }
        }).catch(() => { });
        void tick();
        const id = window.setInterval(tick, 3000);
        return () => window.clearInterval(id);
    }, [props.open, tab]);
    const saveCohost = async () => {
        try {
            setCohost(await playApi.cohostSettings({ twitch_channel: form.twitch, youtube_video_id: form.youtube, reply_every_s: form.every,
                mods_only: form.mods, thank_events: form.thanks, blocklist: form.block.split(",").map((x) => x.trim()).filter(Boolean) }));
            toast("📡 Co-host settings saved");
        }
        catch (e) {
            toast(`📡 ${e.message}`);
        }
    };
    // ---- 🎞 "Our week" recap (idea 7): offered once a week, made on this PC, never posted ----
    const [recap, setRecap] = useState(null);
    const [offerShown, setOfferShown] = useState(true);
    const [making, setMaking] = useState("");
    const [made, setMade] = useState(null);
    useEffect(() => { api.recap().then(setRecap).catch(() => { }); }, []);
    const makeRecap = async (week) => {
        if (making)
            return;
        setMaking(week);
        try {
            const r = await api.recapMake(week);
            setMade(r);
            setOfferShown(false);
            toast(`🎞 "Our week" is ready (${Math.round(r.seconds)} s). It's only on your PC until you share it.`, { label: "watch", run: () => window.open(playApi.clipUrl(r.file), "_blank") }, 12_000);
            api.recap().then(setRecap).catch(() => { });
        }
        catch (e) {
            toast(`🎞 Couldn't make the recap: ${e.message}`);
        }
        finally {
            setMaking("");
        }
    };
    const noThanks = () => {
        setOfferShown(false);
        if (recap?.offer)
            api.recapDismiss(recap.offer.week).catch(() => { });
    };
    // ---- 🏆 trophies ------------------------------------------------------------------
    const [stats, setStats] = useState(null);
    useEffect(() => {
        if (props.open && tab === "trophies")
            playApi.stats().then(setStats).catch(() => { });
        if (props.open && tab === "clips")
            refreshClips();
    }, [props.open, tab, refreshClips]);
    const playNami = {
        express: (e) => host.current.express(e), sayLine: (l) => host.current.sayLine(l),
        inCallNote: (n) => host.current.inCallNote(n), sessionId: () => host.current.sessionId,
        sendText: (t) => host.current.sendText(t),
    };
    const openGame = (g) => {
        if (host.current.game) { /* another game panel is open in the app: it stays, ours sits on top */ }
        setGame(g);
        props.onClose();
        stageRef.current?.setShot("face");
    };
    return (_jsxs(_Fragment, { children: [game === "trivia" && _jsx(QuizGame, { nami: playNami, mode: "trivia", onClose: () => setGame(null) }), game === "knowme" && _jsx(QuizGame, { nami: playNami, mode: "knowme", onClose: () => setGame(null) }), game === "rhythm" && _jsx(RhythmGame, { nami: playNami, onClose: () => setGame(null) }), game === "cards" && _jsx(CardGame, { nami: playNami, onClose: () => setGame(null) }), game === "garden" && _jsx(GardenGame, { nami: playNami, onClose: () => setGame(null) }), bufferOn && (_jsxs("button", { className: `clip-fab ${saving ? "saving" : ""}`, onClick: () => void saveClip(), title: "Save the last 30 seconds as a vertical clip (F9, or say \"Nami, clip that!\")", children: ["\uD83C\uDFAC ", _jsx("span", { children: saving ? "saving…" : `clip ${Math.min(30, Math.round(buffered))}s` })] })), recap?.offer && offerShown && !made && (_jsxs("div", { className: "recap-offer", role: "status", children: [_jsxs("span", { children: ["\uD83C\uDF9E Our week (", recap.offer.label, ") is ready to make: a short video of your clips and stats, narrated by Nami."] }), _jsx("button", { className: "pill-btn small", disabled: !!making || !recap.mp4, onClick: () => void makeRecap("last"), children: making === "last" ? "making…" : "make it" }), _jsx("button", { className: "pill-btn ghost small", onClick: noThanks, children: "no thanks" })] })), _jsx("div", { className: "play-toasts", "aria-live": "polite", children: toasts.map((t) => (_jsxs("div", { className: "play-toast", children: [t.text, t.action && _jsx("button", { className: "pill-btn small", onClick: () => { t.action.run(); setToasts((x) => x.filter((y) => y.id !== t.id)); }, children: t.action.label })] }, t.id))) }), props.open && (_jsxs(Drawer, { title: "play together", onClose: props.onClose, children: [_jsx("div", { className: "play-tabs", role: "tablist", children: [["games", "🎲 games"], ["clips", "🎬 clips"], ["watch", "🍿 watch"], ["cohost", "📡 stream"], ["trophies", "🏆 trophies"], ["coach", "🎓 coach"]].map(([k, l]) => (_jsx("button", { role: "tab", "aria-selected": tab === k, className: `play-tab ${tab === k ? "on" : ""}`, onClick: () => setTab(k), children: l }, k))) }), tab === "coach" && _jsx(CoachTab, {}), tab === "games" && (_jsxs("div", { className: "play-list", children: [_jsxs("button", { className: "play-card", onClick: () => openGame("trivia"), children: [_jsx("b", { children: "\uD83E\uDDE0 Trivia Night" }), _jsx("span", { children: "You vs Nami. Pick a topic; her AI writes the questions (saved, so replays are free)." })] }), _jsxs("button", { className: "play-card", onClick: () => openGame("rhythm"), children: [_jsx("b", { children: "\uD83C\uDFB5 Neon Beat" }), _jsx("span", { children: "4-lane rhythm game (D F J K). Beat her score on the same song." })] }), _jsxs("button", { className: "play-card", onClick: () => openGame("cards"), children: [_jsx("b", { children: "\uD83C\uDCCF Neon Eights" }), _jsx("span", { children: "Card game against her. Match colour or number; eights are wild." })] }), _jsxs("button", { className: "play-card", onClick: () => openGame("garden"), children: [_jsx("b", { children: "\uD83C\uDF31 Moonpatch Garden" }), _jsx("span", { children: "Grow a little garden together. Crops grow in real time; she waters when you visit." })] }), _jsxs("button", { className: "play-card", onClick: () => openGame("knowme"), children: [_jsx("b", { children: "\uD83D\uDC9E How well do you know me?" }), _jsx("span", { children: "She quizzes you about what she remembers, then you quiz her back." })] }), _jsx("p", { className: "hint", children: "Neon Rally (\uD83C\uDFAE) and her console games (\uD83D\uDD79) are in the bottom bar. Results go to \uD83C\uDFC6 trophies." })] })), tab === "clips" && (_jsxs("div", { className: "play-list", children: [_jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: bufferOn, onChange: (e) => toggleBuffer(e.target.checked) }), " Keep the last 30 seconds ready (clip buffer)"] }), _jsx("p", { className: "hint", children: "Records Nami's view (and the shared window, only while \uD83D\uDDA5 watching is on) with captions of what you both said and her voice, as a 9:16 video for TikTok/Reels. Your microphone is never recorded. Pieces stay in memory until you save; costs some GPU, so it's off by default." }), _jsx("button", { className: "pill-btn", disabled: !bufferOn || saving, onClick: () => void saveClip(), children: "\uD83C\uDFAC save the last 30 s (F9)" }), _jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: autoOn, onChange: (e) => toggleAuto(e.target.checked) }), " Auto-clips: Nami saves funny or hype moments herself"] }), autoOn && (_jsxs("label", { className: "row", children: ["How often", _jsxs("select", { value: sens, onChange: (e) => pickSens(e.target.value), children: [_jsx("option", { value: "low", children: "only the big ones" }), _jsx("option", { value: "normal", children: "normal" }), _jsx("option", { value: "high", children: "lots" })] })] })), _jsx("p", { className: "hint", children: "She listens for laughing, hype words, big game moments (wins, deaths, diamonds, long rallies) and her own reactions, waits a few seconds for the punchline, then saves the last 30 s with a caption and hashtags ready to post. At most one every 1\u20133 minutes and 8 an hour; only while the clip buffer is on. Nothing is posted for you." }), _jsx("h4", { children: "\uD83C\uDF9E Our week" }), _jsx("p", { className: "hint", children: "A 30\u201360 second video of the week: your best clips, game stats, new trophies and a line from her diary, with Nami narrating (her Piper voice, if it's installed). It's made on this PC and saved with your clips; nothing is posted unless you share it." }), _jsxs("div", { className: "row", children: [_jsx("button", { className: "pill-btn ghost small", disabled: !!making || recap?.mp4 === false, onClick: () => void makeRecap("last"), children: making === "last" ? "making…" : "last week" }), _jsx("button", { className: "pill-btn ghost small", disabled: !!making || recap?.mp4 === false, onClick: () => void makeRecap("this"), children: making === "this" ? "making…" : "this week so far" })] }), recap?.mp4 === false && _jsx("p", { className: "hint", children: "Recaps need ffmpeg (the same one MP4 clips use)." }), made && _jsxs("p", { className: "hint", children: ["Made ", _jsx("a", { href: playApi.clipUrl(made.file), target: "_blank", rel: "noreferrer", children: made.file }), " (", made.label, ", ", Math.round(made.seconds), " s)"] }), clips && _jsxs("p", { className: "hint", children: ["Saved to ", _jsx("code", { children: clips.folder }), clips.mp4 ? "" : " · ffmpeg not found: clips are saved as WebM"] }), _jsx("button", { className: "pill-btn ghost small", onClick: () => void playApi.openClips().then((r) => { if (!r.opened)
                                    toast(`Folder: ${r.folder}`); }), children: "open the clips folder" }), _jsx("ul", { className: "clip-list", children: clips?.clips.map((c) => (_jsxs("li", { children: [_jsxs("a", { href: playApi.clipUrl(c.file), target: "_blank", rel: "noreferrer", children: [c.auto ? "✨ " : "", c.file] }), " ", _jsxs("small", { children: [(c.bytes / 1e6).toFixed(1), " MB"] }), c.caption && _jsx("p", { className: "clip-caption", children: c.caption }), _jsxs("span", { className: "clip-actions", children: [c.caption && _jsx("button", { className: "pill-btn ghost small", onClick: () => void navigator.clipboard?.writeText(c.caption).then(() => toast("📋 Caption copied")), children: "copy caption" }), _jsx("button", { className: "pill-btn ghost small", title: "Copy a line with a link to NAMI, to paste when you post the clip", onClick: () => void photoApi.site().then((site) => navigator.clipboard?.writeText(c.caption ? `${c.caption} · ${shareText("clip", site)}` : shareText("clip", site)))
                                                        .then(() => toast("🔗 Share text copied")), children: "copy share text" }), _jsx("button", { className: "pill-btn ghost small", onClick: () => removeClip(c.file), children: "delete" })] })] }, c.file))) })] })), tab === "watch" && (_jsxs("div", { className: "play-list", children: [_jsx("p", { className: "hint", children: "Share a browser tab or window with YouTube, anime or a stream and Nami watches with you: she reacts to big moments (at most every 20\u201340 s), laughs at jokes and asks what you think. Tick \u201CShare tab audio\u201D in the picker so she also hears what's said (turned into text on this PC). Nothing is recorded or kept." }), nami.sharing === "watch" ? (_jsxs(_Fragment, { children: [_jsx("button", { className: "pill-btn", onClick: () => nami.stopScreen("watch party ended"), children: "\uD83C\uDF7F stop the watch party" }), _jsx("p", { className: "hint", children: heard ? "Listening to the tab's sound ✓" : "No sound shared: she only sees the picture. Share a tab with “Share tab audio” on to fix." })] })) : (_jsx("button", { className: "pill-btn", disabled: !!nami.sharing, onClick: () => void nami.startScreen("watch"), children: "\uD83C\uDF7F start a watch party" })), nami.sharing === "game" && _jsx("p", { className: "hint", children: "Screen watching is on in game mode; stop it (\uD83D\uDDA5) first." }), _jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: quiet, onChange: (e) => { setQuiet(e.target.checked); void playApi.watchQuiet(e.target.checked).catch(() => { }); } }), " Quiet during intense scenes"] }), _jsx("p", { className: "hint", children: "Netflix, Disney+ and other protected services show a black picture to screen capture, so she can't see those. The app tells you if the picture is black." })] })), tab === "cohost" && (_jsxs("div", { className: "play-list", children: [_jsxs("p", { className: "hint", children: ["Add Nami to OBS: Sources \u2192 + \u2192 Browser, URL ", _jsx("code", { children: OVERLAY_URL }), ", 600\u00D7800, tick \u201CControl audio via OBS\u201D. Her background is see-through. She reads chat, answers one message every so often out loud, and thanks subs and raids."] }), _jsx("button", { className: "pill-btn ghost small", onClick: () => void navigator.clipboard?.writeText(OVERLAY_URL).then(() => toast("📋 Overlay URL copied")), children: "copy overlay URL" }), _jsxs("label", { children: ["Twitch channel ", _jsx("input", { value: form.twitch, onChange: (e) => setForm({ ...form, twitch: e.target.value }), placeholder: "yourchannel" })] }), _jsxs("label", { children: ["YouTube live video (link or ID) ", _jsx("input", { value: form.youtube, onChange: (e) => setForm({ ...form, youtube: e.target.value }), placeholder: "https://youtube.com/watch?v=\u2026" })] }), !cohost?.youtube_ready && form.youtube && _jsx("p", { className: "hint error", children: "YouTube chat needs YOUTUBE_API_KEY in .env." }), _jsxs("label", { children: ["Answer at most every ", _jsx("input", { type: "number", min: 10, max: 600, value: form.every, onChange: (e) => setForm({ ...form, every: Number(e.target.value) }) }), " seconds"] }), _jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: form.mods, onChange: (e) => setForm({ ...form, mods: e.target.checked }) }), " Only answer mods"] }), _jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: form.thanks, onChange: (e) => setForm({ ...form, thanks: e.target.checked }) }), " Thank subs, gifts and raids"] }), _jsxs("label", { children: ["Blocked words (comma-separated, on top of the built-in list) ", _jsx("input", { value: form.block, onChange: (e) => setForm({ ...form, block: e.target.value }) })] }), _jsxs("div", { className: "row", children: [_jsx("button", { className: "pill-btn small", onClick: () => void saveCohost(), children: "save" }), cohost?.active
                                        ? _jsx("button", { className: "pill-btn small", onClick: () => void playApi.cohostStop().then(setCohost), children: "\u23F9 stop co-hosting" })
                                        : _jsx("button", { className: "pill-btn small", onClick: () => void saveCohost().then(() => playApi.cohostStart()).then((v) => { setCohost(v); celebrate(v.new); }), children: "\uD83D\uDCE1 start co-hosting" })] }), cohost && (_jsxs(_Fragment, { children: [_jsxs("p", { className: "hint", children: [cohost.active ? "On air" : "Off", " \u00B7 ", cohost.status.slice(-1)[0] ?? "", " \u00B7 filtered out: ", cohost.dropped] }), cohost.active && (_jsxs("form", { className: "chat-input", onSubmit: (e) => { e.preventDefault(); if (!testText.trim())
                                            return; void playApi.cohostTest(testText).then((v) => { setCohost(v); if (!v.kept)
                                            toast("That message was filtered out"); }); setTestText(""); }, children: [_jsx("input", { value: testText, onChange: (e) => setTestText(e.target.value), placeholder: "Try a pretend chat message\u2026", maxLength: 300 }), _jsx("button", { className: "pill-btn small", type: "submit", children: "send" })] })), _jsx("ul", { className: "feed", children: cohost.feed.slice(-6).reverse().map((f) => _jsxs("li", { children: [_jsx("b", { children: f.kind === "thanks" ? "💖" : f.kind === "vote" ? "🗳" : "💬" }), " ", f.about && _jsxs("i", { children: ["\u201C", f.about, "\u201D \u2192 "] }), f.text] }, f.id)) })] })), _jsx(ChatVotePanel, { open: props.open && tab === "cohost", cohostOn: !!cohost?.active, toast: toast }), _jsx("p", { className: "hint", children: "Not built yet: Twitch follower alerts, a co-host plan limit." })] })), tab === "trophies" && stats && (_jsxs("div", { className: "play-list", children: [_jsxs("div", { className: "stat-grid", children: [_jsxs("span", { children: [_jsx("b", { children: stats.stats.games_finished }), " games together"] }), _jsxs("span", { children: [_jsxs("b", { children: [stats.stats.wins, "\u2013", stats.stats.losses] }), " you vs Nami"] }), _jsxs("span", { children: [_jsx("b", { children: stats.stats.hours_played }), " h played"] }), _jsxs("span", { children: [_jsx("b", { children: stats.stats.clips_made }), " clips"] }), _jsxs("span", { children: [_jsx("b", { children: stats.stats.watch_hours }), " h watched"] }), _jsxs("span", { children: [_jsxs("b", { children: [stats.achievements.filter((a) => a.unlocked).length, "/", stats.achievements.length] }), " trophies"] })] }), _jsx("div", { className: "trophy-shelf", children: stats.achievements.map((a) => (_jsxs("div", { className: `trophy ${a.unlocked ? "won" : ""}`, title: `${a.description}${a.reward ? ` · reward: ${a.reward}` : ""}`, children: [_jsx("span", { className: "trophy-icon", children: a.unlocked ? a.icon : "🔒" }), _jsx("b", { children: a.title }), _jsx("small", { children: a.unlocked ? new Date((a.unlocked_at ?? 0) * 1000).toLocaleDateString() : `${Math.round(a.progress * 100)}%` })] }, a.id))) }), _jsx("table", { className: "per-game", children: _jsx("tbody", { children: Object.entries(stats.stats.per_game).filter(([, v]) => v.played).map(([g, v]) => _jsxs("tr", { children: [_jsx("td", { children: g }), _jsxs("td", { children: [v.played, " played"] }), _jsxs("td", { children: [v.wins, "W ", v.losses, "L"] })] }, g)) }) })] }))] }))] }));
}
