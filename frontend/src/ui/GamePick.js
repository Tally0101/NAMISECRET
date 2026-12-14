import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 🎮 menu next to the "watching" pill: which game Tally is playing, so Nami reacts the way that
 * game deserves (backend/nami/gaming/reactions.py, config/game_reactions.json). "Auto" lets her
 * recognise it from the screen. The pick is remembered for next time.
 */
import { useEffect, useState } from "react";
import { api } from "../lib/api";
const KEY = "nami.screenGame";
export function savedScreenGame() {
    try {
        return localStorage.getItem(KEY) || "auto";
    }
    catch {
        return "auto";
    }
}
export function forgetScreenGame() {
    try {
        localStorage.removeItem(KEY);
    }
    catch { /* private mode */ }
}
export function GamePick(props) {
    const [games, setGames] = useState([]);
    const [pick, setPick] = useState(savedScreenGame);
    useEffect(() => { api.screenGames().then((r) => setGames(r.games)).catch(() => { }); }, []);
    if (!games.length)
        return null;
    const change = async (id) => {
        setPick(id);
        try {
            localStorage.setItem(KEY, id);
        }
        catch { /* private mode */ }
        try {
            props.onTitle((await api.screenGame(id)).game_title ?? null);
        }
        catch { /* sharing stopped */ }
    };
    return (_jsxs("label", { className: "indicator on game-pick", title: "Which game you're playing, so Nami knows what to watch for. Auto = she recognises it.", children: ["\uD83C\uDFAE", _jsxs("select", { value: pick, onChange: (e) => void change(e.target.value), "aria-label": "Game Nami is watching", children: [_jsx("option", { value: "auto", children: pick === "auto" && props.title ? `auto: ${props.title}` : "auto-detect" }), games.map((g) => _jsx("option", { value: g.id, children: g.title }, g.id))] })] }));
}
