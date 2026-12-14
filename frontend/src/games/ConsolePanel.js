import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * "Play a game": Nami plays a console game in an emulator on Tally's PC while Tally watches.
 *
 * One panel for the whole flow: pick the emulator and game (remembered by the backend in
 * data/games.json), tick the game's one-time setup list, check the buttons, then
 * Start / Pause / Stop. While she plays it shows what she sees and her moves; her spoken
 * comments go to chat and voice (useNami polls the backend).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, PS_BUTTONS } from "../lib/api";
const BUTTON_LABELS = {
    up: "↑", down: "↓", left: "←", right: "→", cross: "✕", circle: "○", square: "□", triangle: "△",
    l1: "L1", r1: "R1", l2: "L2", r2: "R2", start: "Start", select: "Select",
};
const STATUS_TEXT = {
    idle: "ready", launching: "starting the game…", running: "playing", paused: "paused", asking: "needs your help",
    stopped: "stopped", error: "stopped (problem)",
};
export function ConsolePanel({ status, onStatus, onClose, onSwitch }) {
    const [view, setView] = useState(null);
    const [gameId, setGameId] = useState("");
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const [adding, setAdding] = useState(false);
    const [newPath, setNewPath] = useState("");
    const [newEmu, setNewEmu] = useState("epsxe");
    const [emuPath, setEmuPath] = useState("");
    const [goal, setGoal] = useState("");
    const [frame, setFrame] = useState("");
    const [showKeys, setShowKeys] = useState(false);
    const [lastPress, setLastPress] = useState("");
    const apply = useCallback((v) => {
        setView(v);
        onStatus(v.agent);
        setGameId((cur) => v.added ?? (cur && v.library.games.some((g) => g.id === cur) ? cur
            : (v.library.last_game ?? v.library.games[0]?.id ?? "")));
    }, [onStatus]);
    const run = useCallback(async (f) => {
        setBusy(true);
        setErr("");
        try {
            const v = await f();
            if (v)
                apply(v);
        }
        catch (e) {
            setErr(e.message);
        }
        finally {
            setBusy(false);
        }
    }, [apply]);
    useEffect(() => { void run(() => api.gamer()); }, [run]);
    const game = view?.library.games.find((g) => g.id === gameId) ?? null;
    const emu = view?.library.emulators.find((e) => e.kind === (game?.emulator ?? newEmu)) ?? null;
    const st = status ?? view?.agent ?? null;
    const live = st && ["launching", "running", "paused", "asking"].includes(st.status);
    useEffect(() => { setEmuPath(emu?.exe ?? view?.detected[emu?.kind ?? ""] ?? ""); }, [emu?.kind, emu?.exe, view]);
    // what she sees, refreshed while she plays
    useEffect(() => {
        if (!live)
            return;
        const id = window.setInterval(() => setFrame(api.gamerFrameUrl()), 2000);
        return () => window.clearInterval(id);
    }, [live]);
    const browse = async (what) => {
        setErr("");
        try {
            const { path } = await api.gamerBrowse(what);
            if (!path)
                return;
            if (what === "emulator") {
                setEmuPath(path);
                return;
            }
            // picking the file is enough: add it and select it straight away
            await run(async () => { const v = await api.gamerAddGame(path, newEmu); setAdding(false); setNewPath(""); return v; });
        }
        catch (e) {
            setErr(e.message);
        }
    };
    const events = useMemo(() => (st?.events ?? []).slice(-6).reverse(), [st?.events]);
    const ready = !!(game && emu?.exe);
    // why "Let Nami play" can't be pressed yet, in the order to fix things
    const blocker = !view ? "" : !view.agent.supported ? "it only works when NAMI runs on your Windows PC"
        : !game ? (newPath ? "press Add game first" : "add a game first: Browse… and pick the game file")
            : !emu?.exe ? `tell NAMI where ${emu?.label.split(" ")[0] ?? "the emulator"} is (Browse… then Save)`
                : !view.vision_ready ? "add NVIDIA_API_KEY (free) to .env and restart NAMI so she can see the game"
                    : busy ? "one moment…" : "";
    return (_jsxs("div", { className: "game-panel console-panel", children: [_jsxs("header", { children: [_jsx("span", { className: "game-title", children: "PLAY A GAME" }), _jsxs("span", { className: "game-score", children: [st ? STATUS_TEXT[st.status] : "…", st?.reason ? ` · ${st.reason}` : ""] }), onSwitch && _jsx("button", { className: "pill-btn small ghost", onClick: onSwitch, title: "Play Minecraft together", children: "\u26CF minecraft" }), _jsx("button", { className: "icon-btn small", title: "Close (she keeps playing)", onClick: onClose, children: "\u2715" })] }), _jsxs("div", { className: "console-body", children: [view && !view.agent.supported && _jsx("p", { className: "hint error", children: "Nami can only play emulator games when NAMI runs on your Windows PC." }), view && !view.vision_ready && _jsx("p", { className: "hint error", children: "Add NVIDIA_API_KEY (free) or OPENAI_API_KEY to .env so Nami can see the game." }), err && _jsx("p", { className: "hint error", children: err }), _jsxs("section", { children: [_jsx("h4", { children: "Game" }), view && view.library.games.length > 0 && !adding ? (_jsxs("div", { className: "row", children: [_jsx("select", { value: gameId, onChange: (e) => setGameId(e.target.value), disabled: !!live, children: view.library.games.map((g) => _jsx("option", { value: g.id, children: g.title }, g.id)) }), _jsx("button", { className: "pill-btn small ghost", onClick: () => setAdding(true), disabled: !!live, children: "+ add" }), game && _jsx("button", { className: "pill-btn small ghost", disabled: !!live, onClick: () => run(() => api.gamerRemoveGame(game.id)), children: "remove" })] })) : (_jsxs("div", { className: "col", children: [_jsx("div", { className: "row", children: _jsx("select", { value: newEmu, onChange: (e) => setNewEmu(e.target.value), children: view?.library.emulators.map((e) => _jsx("option", { value: e.kind, children: e.label }, e.kind)) }) }), _jsxs("div", { className: "row", children: [_jsx("input", { placeholder: "Game file (.bin / .cue / .iso / .chd)", value: newPath, onChange: (e) => setNewPath(e.target.value) }), _jsx("button", { className: "pill-btn small ghost", onClick: () => browse("game"), children: "Browse\u2026" })] }), _jsxs("div", { className: "row", children: [_jsx("button", { className: "pill-btn small", disabled: busy || !newPath, onClick: () => run(async () => { const v = await api.gamerAddGame(newPath, newEmu); setAdding(false); setNewPath(""); return v; }), children: "Add game" }), view && view.library.games.length > 0 && _jsx("button", { className: "pill-btn small ghost", onClick: () => setAdding(false), children: "cancel" })] })] }))] }), emu && (_jsxs("section", { children: [_jsxs("h4", { children: [emu.label, emu.exe ? " ✓" : ""] }), (!emu.exe || emuPath !== emu.exe) && (_jsxs("div", { className: "row", children: [_jsx("input", { placeholder: `Where is ${emu.label.split(" ")[0]}? (the .exe)`, value: emuPath, onChange: (e) => setEmuPath(e.target.value) }), _jsx("button", { className: "pill-btn small ghost", onClick: () => browse("emulator"), children: "Browse\u2026" }), _jsx("button", { className: "pill-btn small", disabled: busy || !emuPath, onClick: () => run(() => api.gamerEmulator(emu.kind, emuPath)), children: "Save" })] })), !emu.exe && view?.detected[emu.kind] && _jsx("p", { className: "hint", children: "Found it on your PC, just press Save." }), _jsxs("button", { className: "link-btn", onClick: () => setShowKeys((s) => !s), children: [showKeys ? "hide" : "check", " buttons"] }), showKeys && game && (_jsxs("div", { className: "keys", children: [_jsx("p", { className: "hint", children: "Open the game, then press a button here: NAMI brings the game forward and presses it, so you can see the emulator react. If one is wrong, change its key to match your emulator's controller settings." }), _jsx("div", { className: "key-grid", children: PS_BUTTONS.map((b) => (_jsxs("label", { children: [_jsx("button", { className: "pill-btn small ghost", disabled: busy || st?.status === "running", onClick: () => run(async () => { const r = await api.gamerPress(game.id, b); setLastPress(`${BUTTON_LABELS[b]} = key ${r.key.toUpperCase()}`); }), children: BUTTON_LABELS[b] }), _jsx("input", { value: emu.keys[b] ?? "", maxLength: 9, onChange: (e) => {
                                                        const keys = { ...emu.keys, [b]: e.target.value.toLowerCase() };
                                                        setView((v) => v && { ...v, library: { ...v.library, emulators: v.library.emulators.map((x) => x.kind === emu.kind ? { ...x, keys } : x) } });
                                                    }, onBlur: () => run(() => api.gamerKeys(emu.kind, emu.keys)) })] }, b))) }), lastPress && _jsxs("p", { className: "hint", children: ["Pressed ", lastPress] })] }))] })), game && game.setup.length > 0 && (_jsxs("section", { children: [_jsxs("h4", { children: ["Before she plays", game.setup_done ? " ✓" : ""] }), !game.setup_done && _jsx("ol", { className: "setup", children: game.setup.map((s) => _jsx("li", { children: s }, s)) }), _jsxs("label", { className: "check", children: [_jsx("input", { type: "checkbox", checked: game.setup_done, onChange: (e) => run(() => api.gamerSetup(game.id, e.target.checked)) }), game.setup_done ? "done (show the list again by unticking)" : "I did these"] })] })), st?.status === "asking" && st.question && (_jsxs("section", { className: "ask", children: [_jsx("h4", { children: "Nami needs your help" }), _jsx("p", { className: "question", children: st.question }), _jsxs("div", { className: "row", children: [_jsx("input", { placeholder: "Your answer (or just type it in chat / say it)", value: goal, maxLength: 200, onChange: (e) => setGoal(e.target.value), onKeyDown: (e) => { if (e.key === "Enter" && goal)
                                            void api.gamerAnswer(goal).then((x) => { onStatus(x); setGoal(""); }); } }), _jsx("button", { className: "pill-btn small", disabled: !goal, onClick: () => api.gamerAnswer(goal).then((x) => { onStatus(x); setGoal(""); }), children: "Send" })] })] })), _jsxs("section", { children: [_jsxs("div", { className: "row", children: [!live && _jsx("button", { className: "pill-btn", disabled: busy || !ready || !view?.vision_ready || !view?.agent.supported, onClick: () => run(() => api.gamerStart({ game_id: game.id, goal: goal || undefined })), children: "\u25B6 Let Nami play" }), st?.status === "running" && _jsx("button", { className: "pill-btn", onClick: () => api.gamerPause().then(onStatus), children: "\u23F8 Pause" }), (st?.status === "paused" || st?.status === "asking") && _jsxs("button", { className: "pill-btn", onClick: () => api.gamerResume().then(onStatus), children: ["\u25B6 ", st.status === "asking" ? "Keep going without help" : "Resume"] }), live && _jsx("button", { className: "pill-btn danger", onClick: () => api.gamerStop().then(onStatus), children: "\u25A0 Stop" })] }), !live && blocker && _jsxs("p", { className: "hint error", children: ["To start: ", blocker, "."] }), _jsxs("div", { className: "row", children: [_jsx("input", { placeholder: "Tell her what to do (optional), e.g. find the item shop", value: goal, maxLength: 200, onChange: (e) => setGoal(e.target.value), onKeyDown: (e) => { if (e.key === "Enter" && live)
                                            void api.gamerGoal(goal).then(onStatus); } }), live && _jsx("button", { className: "pill-btn small ghost", onClick: () => api.gamerGoal(goal).then(onStatus), children: "tell her" })] }), !live && _jsx("p", { className: "hint", children: "She opens the game if it isn't open yet. Each move takes her a few seconds. Click anywhere outside the game (even this window) and she pauses, so she never types into anything else." })] }), st && (live || st.moves > 0) && (_jsxs("section", { className: "live", children: [_jsxs("div", { className: "live-top", children: [frame && _jsx("img", { src: frame, alt: "what Nami sees", onError: () => setFrame("") }), _jsxs("div", { className: "live-stats", children: [_jsxs("div", { children: ["moves ", _jsx("b", { children: st.moves })] }), _jsxs("div", { children: ["scene ", _jsx("b", { children: st.scene ?? "…" })] }), _jsxs("div", { children: ["cost ", _jsxs("b", { children: ["$", st.spent_usd.toFixed(3)] })] })] })] }), _jsx("ul", { className: "feed", children: events.map((e) => (_jsxs("li", { className: e.kind === "ask" ? "say" : e.kind, children: [e.kind === "say" ? "💬 " : e.kind === "ask" ? "❓ " : e.kind === "error" ? "⚠ " : "", e.text, e.buttons && e.buttons.length > 0 && _jsxs("span", { className: "presses", children: [" ", e.buttons.map((b) => BUTTON_LABELS[b] ?? b).join(" ")] })] }, e.id))) })] }))] })] }));
}
