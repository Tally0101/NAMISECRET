import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 🪟 in the bottom bar: put Nami on the game, either see-through right on top of it (the
 * desk-overlay window: just her, no box, clicks go through to the game) or in the small
 * picture-in-picture window. Also runs the mirror that keeps the see-through Nami in step.
 */
import { useEffect, useRef, useState } from "react";
import { DeskMirror, deskStart, deskStatus, deskStop } from "./mirror";
export function DeskButton({ stage, lines, caption, pipOpen, onPip }) {
    const [open, setOpen] = useState(false);
    const [state, setState] = useState("stopped");
    const [note, setNote] = useState("");
    const mirror = useRef(null);
    // the mirror sends nothing until an overlay is listening, so it can always be there
    useEffect(() => {
        let m = null;
        const id = window.setInterval(() => {
            if (!m && stage.current) {
                m = new DeskMirror(stage.current);
                mirror.current = m;
                window.clearInterval(id);
            }
        }, 300);
        return () => { window.clearInterval(id); m?.dispose(); mirror.current = null; };
    }, [stage]);
    const last = [...lines].reverse().find((l) => l.role === "assistant");
    useEffect(() => { if (last)
        mirror.current?.say(last.text.replace(/^(🖥|🎮❓|🎮)\s*/u, "")); }, [last?.id]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!caption)
            return;
        const id = window.setTimeout(() => mirror.current?.say(caption), 350); // live captions grow word by word
        return () => window.clearTimeout(id);
    }, [caption]);
    // while it starts (first time: downloads the window app), show progress
    useEffect(() => {
        if (state !== "installing" && state !== "running")
            return;
        const id = window.setInterval(async () => {
            try {
                const s = await deskStatus();
                setState(s.state);
                if (s.state === "failed")
                    setNote(s.error || "the overlay window didn't start");
                else if (s.state === "running")
                    setNote(s.listeners ? "" : "opening…");
                else if (s.state === "stopped")
                    setNote("");
            }
            catch { /* backend restarting */ }
        }, 1500);
        return () => window.clearInterval(id);
    }, [state]);
    const onGame = async () => {
        setOpen(false);
        if (state === "running") {
            await deskStop();
            setState("stopped");
            setNote("");
            return;
        }
        try {
            const s = await deskStart();
            setState(s.state);
            setNote(s.installed ? "opening…" : "first time: downloading the overlay app (about 100 MB), this takes a minute or two…");
        }
        catch (e) {
            setState("failed");
            setNote(e.message);
        }
    };
    const onTop = state === "running" || state === "installing";
    return (_jsxs("div", { className: "desk-btn", children: [_jsx("button", { className: `round-btn ${pipOpen || onTop ? "active" : ""}`, onClick: () => setOpen((o) => !o), title: "Put Nami on your game", children: "\uD83E\uDE9F" }), open && (_jsxs("div", { className: "desk-menu", role: "menu", children: [_jsx("button", { className: "pill-btn", onClick: () => void onGame(), children: state === "running" ? "Take Nami off the game" : "On the game (see-through)" }), _jsx("div", { className: "hint", children: "Just Nami on top of your game; clicks go through to the game. Ctrl+Alt+N to move her, Ctrl+Alt+H to hide. Corners and sizes: right-click the NAMI tray icon." }), _jsx("button", { className: "pill-btn ghost", onClick: () => { setOpen(false); onPip(); }, children: pipOpen ? "Close the little window" : "Little window (picture-in-picture)" }), _jsx("div", { className: "hint", children: "Games in exclusive fullscreen hide both: use borderless or windowed mode." })] })), note && _jsx("div", { className: "desk-note", children: note })] }));
}
