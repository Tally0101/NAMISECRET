import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Discord voice calls: Nami's own bot joins Tally's voice channel with their friends.
// The bot token lives in .env (DISCORD_BOT_TOKEN); this panel only ever sees "token_set".
import { useCallback, useEffect, useState } from "react";
import { call, post } from "../lib/api";
export const discordApi = {
    get: () => call("/api/discord"),
    install: () => post("/api/discord/install", {}),
    start: () => post("/api/discord/start", {}),
    stop: () => post("/api/discord/stop", {}),
    join: () => post("/api/discord/join", {}),
    leave: () => post("/api/discord/leave", {}),
    mode: (mode) => post("/api/discord/mode", { mode }),
    ignore: (user_id, on) => post("/api/discord/ignore", { user_id, on }),
};
const PHASE = {
    off: "offline", starting: "logging in…", online: "online, not in a call", in_call: "in your call", ended: "stopped",
};
export function DiscordPanel() {
    const [v, setV] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const run = useCallback(async (f) => {
        setBusy(true);
        setError(null);
        try {
            setV(await f());
        }
        catch (e) {
            setError(e.message);
        }
        setBusy(false);
    }, []);
    useEffect(() => { void run(discordApi.get); }, [run]);
    // refresh while she's logging in or in a call, so the feed and members stay current
    useEffect(() => {
        if (!v || !["starting", "online", "in_call"].includes(v.phase))
            return;
        const id = setInterval(() => { discordApi.get().then(setV).catch(() => { }); }, 1500);
        return () => clearInterval(id);
    }, [v?.phase]);
    if (!v)
        return _jsx("p", { className: "hint", children: error ?? "loading…" });
    const live = ["starting", "online", "in_call"].includes(v.phase);
    return (_jsxs("div", { className: "discord-panel", children: [_jsx("p", { className: "hint", children: "Nami joins your Discord voice calls as her own bot and chats with you and your friends. She answers when someone says her name (and right after she's talked to them)." }), _jsxs("p", { children: [_jsx("b", { children: PHASE[v.phase] }), v.bot.tag ? ` · ${v.bot.tag}` : "", v.reason ? ` · ${v.reason}` : ""] }), !v.node && _jsx("p", { className: "hint error", children: "Her Discord bot needs Node.js on this PC." }), !v.token_set && (_jsxs("div", { className: "setup", children: [_jsx("h3", { children: "One-time setup" }), _jsxs("ol", { className: "hint", children: [_jsxs("li", { children: ["Open discord.com/developers/applications, press ", _jsx("b", { children: "New Application" }), ", name it Nami."] }), _jsxs("li", { children: ["In ", _jsx("b", { children: "Bot" }), ", press ", _jsx("b", { children: "Reset Token" }), " and copy it."] }), _jsxs("li", { children: ["Paste it in the ", _jsx("code", { children: ".env" }), " file in the NAMI folder as ", _jsx("code", { children: "DISCORD_BOT_TOKEN=..." }), " and restart NAMI."] })] }), _jsx("p", { className: "hint", children: "Keep the token secret: anyone with it can control her bot. Never paste it in a chat." })] })), v.token_set && v.node && !v.installed && (_jsx("button", { className: "pill-btn", disabled: busy, onClick: () => void run(discordApi.install), children: busy ? "installing…" : "Install Discord parts (about 30 s)" })), v.token_set && v.installed && (_jsxs("div", { className: "row", children: [live ? _jsx("button", { className: "pill-btn ghost small", disabled: busy, onClick: () => void run(discordApi.stop), children: "log her out" })
                        : _jsx("button", { className: "pill-btn", disabled: busy, onClick: () => void run(discordApi.start), children: "bring her online" }), v.phase === "online" && (_jsxs("button", { className: "pill-btn", disabled: busy, onClick: () => void run(discordApi.join), title: "She joins the voice channel you're in right now", children: ["join my call", v.bot.owner_channel ? ` (${v.bot.owner_channel})` : ""] })), v.phase === "in_call" && _jsx("button", { className: "pill-btn danger small", disabled: busy, onClick: () => void run(discordApi.leave), children: "leave the call" })] })), v.phase === "online" && v.bot.invite && (_jsxs("p", { className: "hint", children: [v.bot.guilds?.length ? `In: ${v.bot.guilds.join(", ")}. ` : "She isn't in any server yet. ", _jsx("a", { href: v.bot.invite, target: "_blank", rel: "noreferrer", children: "Add her to a server" }), " (you need Manage Server there). You can also type ", _jsx("code", { children: "/nami join" }), " in Discord."] })), live && (_jsxs("label", { className: "check", children: [_jsx("input", { type: "checkbox", checked: v.mode === "chatty", disabled: busy, onChange: (e) => void run(() => discordApi.mode(e.target.checked ? "chatty" : "name")) }), "Chatty: she sometimes joins in without being called (uses more AI)"] })), v.phase === "in_call" && (_jsxs(_Fragment, { children: [_jsxs("h3", { children: ["In ", v.call.channel, " \u00B7 ", v.call.guild] }), _jsx("ul", { className: "turns", children: (v.call.members ?? []).filter((m) => !m.bot).map((m) => (_jsxs("li", { children: [_jsxs("span", { children: [m.owner ? "⭐ " : "", m.name, m.ignored ? " · not listening" : ""] }), !m.owner && (_jsx("button", { className: "pill-btn ghost small", disabled: busy, onClick: () => void run(() => discordApi.ignore(m.id, !m.ignored)), children: m.ignored ? "listen" : "don't listen" }))] }, m.id))) })] })), v.events.length > 0 && (_jsx("ul", { className: "feed", children: v.events.slice(-14).map((e) => (_jsxs("li", { className: e.kind, children: [e.kind === "say" ? "💬 Nami: " : e.kind === "heard" ? "🎙 " : "", e.text] }, e.id))) })), _jsxs("p", { className: "hint", children: ["When she joins she posts a notice and says she's an AI and listening. Anyone can say \"Nami, leave\", or use ", _jsx("code", { children: "/nami leave" }), " or ", _jsx("code", { children: "/nami ignore-me" }), ". Voices are turned into text on this PC and never recorded; what was said is forgotten when she leaves. Her lines use your Piper voice."] }), error && _jsx("p", { className: "hint error", children: error })] }));
}
