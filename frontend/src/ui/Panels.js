import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from "react";
import { BUILTIN_ROOMS } from "../avatar/rooms";
import { roomSpots } from "../avatar/customRoom";
import { placesOf } from "../avatar/locomotion";
import { api } from "../lib/api";
import { BODY_GESTURES, IDLE_CLIPS } from "../avatar/body";
import { OfflinePanel } from "./OfflinePanel";
import { ago, categoryLabel, KIND_LABEL, MEMORY_CATEGORIES, ORIGIN_LABEL, viewMemories } from "./memoryView";
export function Drawer(props) {
    return (_jsxs("aside", { className: `drawer drawer-${props.side ?? "right"}`, "aria-label": props.title, children: [_jsxs("header", { children: [_jsx("h2", { children: props.title }), _jsx("button", { className: "icon-btn small", onClick: props.onClose, "aria-label": "Close", children: "\u2715" })] }), _jsx("div", { className: "drawer-body", children: props.children })] }));
}
export function ChatPanel(props) {
    const [text, setText] = useState("");
    const end = useRef(null);
    useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [props.lines]);
    return (_jsxs("div", { className: "chat", children: [_jsxs("div", { className: "chat-log", children: [props.lines.length === 0 && _jsxs("p", { className: "hint", children: ["Say hi! ", props.live ? "Type here or just talk." : "Type a message, or start a call to talk."] }), props.lines.map((l) => (_jsxs("div", { className: `bubble ${l.role}`, children: [l.who && _jsxs("b", { className: "who", children: [l.who, ": "] }), l.text, l.channel === "voice" && l.role !== "system" && _jsx("span", { className: "tag", children: "\uD83C\uDF99" })] }, l.id))), _jsx("div", { ref: end })] }), _jsxs("form", { className: "chat-input", onSubmit: (e) => { e.preventDefault(); props.onSend(text); setText(""); }, children: [_jsx("input", { value: text, onChange: (e) => setText(e.target.value), placeholder: "message nami\u2026", maxLength: 4000 }), _jsx("button", { type: "submit", className: "pill-btn", disabled: !text.trim(), children: "send" })] })] }));
}
/** Pick the voice Nami reads text-chat replies with; downloads Piper voices on demand. */
export function ReplyVoicePicker(props) {
    const [voices, setVoices] = useState([]);
    const [busy, setBusy] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => { api.ttsVoices().then((r) => setVoices(r.voices)).catch((e) => setError(e.message)); }, []);
    const current = voices.find((v) => v.id === props.voice);
    const download = async (id) => {
        setBusy(id);
        setError(null);
        try {
            const r = await api.downloadVoice(id);
            setVoices(r.voices);
            props.onVoice(id);
        }
        catch (e) {
            setError(e.message);
        }
        setBusy(null);
    };
    const group = (engine, label) => {
        const vs = voices.filter((v) => v.engine === engine);
        return vs.length ? (_jsx("optgroup", { label: label, children: vs.map((v) => _jsxs("option", { value: v.id, children: [v.name, v.installed ? "" : " (download)"] }, v.id)) })) : null;
    };
    return (_jsxs(_Fragment, { children: [_jsx("h3", { children: "Nami's voice (text chat)" }), _jsxs("select", { value: props.voice, onChange: (e) => {
                    const v = voices.find((x) => x.id === e.target.value);
                    if (v && !v.installed)
                        void download(v.id);
                    else
                        props.onVoice(e.target.value);
                }, children: [!current && props.voice && _jsx("option", { value: props.voice, children: props.voice }), group("piper", "Piper (free, runs on this PC)"), group("elevenlabs", "ElevenLabs (paid)"), group("browser", "Built in")] }), _jsx("button", { className: "pill-btn ghost", disabled: !current?.installed || !!busy, onClick: () => props.onPreview(props.voice), children: "test voice" }), busy && _jsxs("p", { className: "hint", children: ["Downloading ", busy.replace("piper:", ""), " (about 60 MB)\u2026"] }), error && _jsx("p", { className: "hint error", children: error }), current && _jsxs("p", { className: "hint", children: [current.description, " ", _jsxs("span", { className: "muted", children: ["Licence: ", current.license, "."] })] }), !voices.some((v) => v.engine === "elevenlabs") && _jsxs("p", { className: "hint", children: ["Add ", _jsx("code", { children: "ELEVENLABS_API_KEY" }), " to ", _jsx("code", { children: ".env" }), " for ElevenLabs voices."] })] }));
}
const PROVIDER_LABEL = {
    mock: "placeholder (no AI)", local: "offline: on this PC (Ollama)", nvidia: "nvidia (free key)",
};
export function SettingsPanel(props) {
    const [inputs, setInputs] = useState([]);
    const [outputs, setOutputs] = useState([]);
    const [avatars, setAvatars] = useState([]);
    const [rooms, setRooms] = useState([]);
    useEffect(() => {
        navigator.mediaDevices?.enumerateDevices().then((ds) => {
            setInputs(ds.filter((d) => d.kind === "audioinput"));
            setOutputs(ds.filter((d) => d.kind === "audiooutput"));
        }).catch(() => { });
        api.avatars().then((r) => setAvatars(r.avatars)).catch(() => { });
        api.rooms().then((r) => setRooms(r.rooms)).catch(() => { });
    }, []);
    const c = props.config;
    return (_jsxs("div", { className: "settings", children: [_jsxs("section", { children: [_jsx("h3", { children: "Text chat brain" }), _jsx("select", { value: c?.chat_provider ?? "", onChange: (e) => props.onProvider(e.target.value), children: (c?.available_providers ?? []).map((p) => _jsx("option", { value: p, children: PROVIDER_LABEL[p] ?? p }, p)) }), _jsxs("p", { className: "hint", children: ["Model: ", c?.chat_model, ". Add keys in ", _jsx("code", { children: ".env" }), " and restart the backend to unlock providers."] }), _jsx("h3", { children: "Offline mode" }), _jsx(OfflinePanel, { onChanged: props.onRefresh }), _jsx(ReplyVoicePicker, { voice: props.voice, onVoice: props.onVoice, onPreview: props.onPreviewVoice }), _jsx("h3", { children: "Voice call" }), _jsx("p", { className: "hint", children: c?.realtime_available
                            ? _jsxs(_Fragment, { children: ["OpenAI Realtime \u00B7 ", _jsx("b", { children: c.realtime_model }), " \u00B7 voice \u201C", c.realtime_voice, "\u201D"] })
                            : c?.free_voice_available
                                ? _jsxs(_Fragment, { children: ["Free call: your speech is turned into text on this PC (the first call downloads a small speech model), ", _jsx("b", { children: c.chat_provider }), " answers and your reply voice above speaks. Talk over her to interrupt."] })
                                : _jsxs(_Fragment, { children: ["Needs an AI key in ", _jsx("code", { children: ".env" }), " (", _jsx("code", { children: "NVIDIA_API_KEY" }), " is free). Text chat still works offline."] }) }), _jsxs("p", { className: "hint", children: ["Keys found in ", _jsx("code", { children: ".env" }), ": ", c?.keys_set
                                ? (Object.entries(c.keys_set).filter(([, v]) => v).map(([k]) => k).join(", ") || "none")
                                : "restart NAMI to check"] })] }), _jsxs("section", { children: [_jsx("h3", { children: "Audio" }), _jsxs("label", { children: ["Microphone", _jsxs("select", { value: props.devices.input ?? "", onChange: (e) => props.setDevices({ ...props.devices, input: e.target.value || undefined }), children: [_jsx("option", { value: "", children: "System default" }), inputs.map((d, i) => _jsx("option", { value: d.deviceId, children: d.label || `Microphone ${i + 1}` }, d.deviceId || i))] })] }), _jsxs("label", { children: ["Speakers", _jsxs("select", { value: props.devices.output ?? "", onChange: (e) => props.setDevices({ ...props.devices, output: e.target.value || undefined }), children: [_jsx("option", { value: "", children: "System default" }), outputs.map((d, i) => _jsx("option", { value: d.deviceId, children: d.label || `Output ${i + 1}` }, d.deviceId || i))] })] }), props.inCall && _jsx("p", { className: "hint", children: "Device changes apply to the next call." }), inputs.length > 0 && !inputs[0].label && _jsx("p", { className: "hint", children: "Device names appear after you allow the microphone once." })] }), _jsxs("section", { children: [_jsx("h3", { children: "Avatar" }), _jsxs("p", { className: "hint", children: ["Current: ", props.avatarStatus] }), avatars.length > 0 && (_jsxs("label", { children: ["From assets/avatars", _jsxs("select", { defaultValue: "", onChange: (e) => e.target.value && props.onVrmName(e.target.value), children: [_jsx("option", { value: "", children: "choose\u2026" }), avatars.map((a) => _jsx("option", { value: a, children: a }, a))] })] })), _jsxs("label", { className: "file-btn pill-btn", children: ["Load .vrm file\u2026", _jsx("input", { type: "file", accept: ".vrm", hidden: true, onChange: (e) => e.target.files?.[0] && props.onVrmFile(e.target.files[0]) })] }), _jsx("button", { className: "pill-btn ghost", onClick: props.onProcedural, children: "Use built-in placeholder" })] }), _jsxs("section", { children: [_jsx("h3", { children: "Room" }), _jsxs("select", { value: props.room, onChange: (e) => props.onRoom(e.target.value), children: [_jsx("option", { value: "neon", children: "Neon bedroom (built in)" }), Object.entries(BUILTIN_ROOMS).map(([id, r]) => _jsxs("option", { value: id, children: [r.label, " (built in)"] }, id)), rooms.map((r) => _jsx("option", { value: r, children: r.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) }, r))] }), placesOf(roomSpots(props.room, "neon")).length < 2 && _jsx("p", { className: "hint", children: "She can't walk around in this room yet; webcam face, full body and room shots work." }), _jsx("h3", { children: "Room graphics" }), _jsxs("select", { value: props.quality, onChange: (e) => props.onQuality(e.target.value), children: [_jsx("option", { value: "high", children: "High: soft shadows + neon glow" }), _jsx("option", { value: "low", children: "Low: fastest, for weak graphics" })] }), _jsxs("p", { className: "hint", children: [props.stats ? `${props.stats.fps} fps right now.` : "", props.stats?.autoLowered ? " Switched to Low automatically because High was too slow." : ""] })] }), _jsxs("section", { children: [_jsx("h3", { children: "Personality" }), _jsxs("p", { className: "hint", children: [c?.personality.name, " v", c?.personality.version, " (", c?.personality.fingerprint, "). Edit the files in ", _jsx("code", { children: "nami_core/" }), "; she\u2019s separate from the AI model.", c?.routes ? ` Models: chat ${c.routes.chat?.model}, voice ${c.routes.voice?.model}.` : ""] })] }), _jsx(SpendPanel, {})] }));
}
export function MemoryPanel(props) {
    const [turns, setTurns] = useState([]);
    const [armed, setArmed] = useState(false);
    const load = () => api.turns().then((r) => setTurns(r.turns)).catch(() => { });
    useEffect(() => { void load(); }, []);
    return (_jsxs("div", { className: "memory", children: [_jsx(LongTermMemories, { onForgot: () => { void load(); props.onChange?.(); } }), _jsx("h3", { children: "conversation log" }), _jsx("p", { className: "hint", children: "Everything said, stored on this computer only (SQLite)." }), _jsxs("div", { className: "row", children: [_jsx("a", { className: "pill-btn", href: api.exportUrl(), download: "nami-memory.json", children: "export" }), _jsx("button", { className: `pill-btn ${armed ? "danger" : "ghost"}`, onClick: async () => {
                            if (!armed) {
                                setArmed(true);
                                setTimeout(() => setArmed(false), 3000);
                                return;
                            }
                            await api.clearTurns();
                            setArmed(false);
                            void load();
                            props.onChange?.();
                        }, children: armed ? "tap again to delete all" : "delete all" }), _jsx("button", { className: "pill-btn ghost", onClick: () => void load(), children: "refresh" })] }), _jsxs("ul", { className: "turns", children: [turns.slice().reverse().map((t) => (_jsxs("li", { children: [_jsx("span", { className: `who ${t.role}`, children: t.role === "user" ? "you" : "nami" }), _jsx("span", { className: "txt", children: t.text }), _jsx("button", { className: "icon-btn small", "aria-label": "Delete", onClick: async () => { await api.deleteTurn(t.id); void load(); }, children: "\uD83D\uDDD1" })] }, t.id))), turns.length === 0 && _jsx("li", { className: "hint", children: "Nothing stored." })] })] }));
}
function Bar({ label, value }) {
    return (_jsxs("div", { className: "bar", children: [_jsx("span", { children: label }), _jsx("div", { children: _jsx("i", { style: { width: `${Math.round(value * 100)}%` } }) }), _jsx("b", { children: value.toFixed(2) })] }));
}
export function DebugPanel(props) {
    const d = props.debug;
    const avg = d.latencies.length ? Math.round(d.latencies.reduce((a, b) => a + b, 0) / d.latencies.length) : null;
    const last = d.latencies.at(-1);
    return (_jsxs("div", { className: "debug", children: [_jsx("table", { children: _jsxs("tbody", { children: [_jsxs("tr", { children: [_jsx("th", { children: "provider" }), _jsxs("td", { children: [d.provider, " \u00B7 ", d.model] })] }), _jsxs("tr", { children: [_jsx("th", { children: "status" }), _jsx("td", { children: props.status })] }), _jsxs("tr", { children: [_jsx("th", { children: "response latency" }), _jsx("td", { children: last != null ? `${last} ms (avg ${avg} ms, n=${d.latencies.length})` : "—" })] }), _jsxs("tr", { children: [_jsx("th", { children: "tokens" }), _jsxs("td", { children: [d.tokensIn, " in \u00B7 ", d.tokensOut, " out"] })] }), _jsxs("tr", { children: [_jsx("th", { children: "est. cost" }), _jsxs("td", { children: ["$", d.sessionCost.toFixed(4), " this session"] })] }), _jsxs("tr", { children: [_jsx("th", { children: "animation" }), _jsxs("td", { children: [props.phase, " \u00B7 ", d.expression ? `${d.expression.emotion} ${d.expression.intensity.toFixed(2)} ${d.expression.gesture} (${d.expression.source})` : "—"] })] }), _jsxs("tr", { children: [_jsx("th", { children: "interruptions" }), _jsx("td", { children: d.interruptions })] }), _jsxs("tr", { children: [_jsx("th", { children: "render" }), _jsx("td", { children: props.stats ? `${props.stats.fps} fps · px ${props.stats.pixelRatio} · ${props.stats.avatar}` : "—" })] }), _jsxs("tr", { children: [_jsx("th", { children: "retrieved memories" }), _jsx("td", { children: d.memoriesUsed.length ? d.memoriesUsed.join(" · ") : "none for the last reply" })] })] }) }), _jsx(WorldDebug, { stage: props.stage }), _jsx("h3", { children: "character state (simulated)" }), Object.entries(props.state).map(([k, v]) => _jsx(Bar, { label: k, value: v }, k)), _jsx("h3", { children: "errors" }), _jsx("ul", { className: "log", children: d.errors.length ? d.errors.slice().reverse().map((e, i) => _jsxs("li", { children: [new Date(e.at).toLocaleTimeString(), " ", e.message] }, i)) : _jsx("li", { children: "none" }) }), _jsx("h3", { children: "log" }), _jsx("ul", { className: "log", children: d.log.slice().reverse().map((l, i) => _jsx("li", { children: l }, i)) })] }));
}
/** Central state manager view + gesture test buttons (refreshes ~4x a second). */
function WorldDebug({ stage }) {
    const [, tick] = useState(0);
    useEffect(() => {
        const id = setInterval(() => tick((n) => n + 1), 250);
        return () => clearInterval(id);
    }, []);
    if (!stage)
        return null;
    const w = stage.world.state;
    const body = stage.director.body;
    const last = stage.world.log.at(-1);
    return (_jsxs(_Fragment, { children: [_jsx("h3", { children: "world state (central manager)" }), _jsx("table", { children: _jsxs("tbody", { children: [_jsxs("tr", { children: [_jsx("th", { children: "doing" }), _jsxs("td", { children: [w.activity, " \u00B7 ", w.location, " \u00B7 ", w.posture, " \u00B7 outfit ", w.outfit] })] }), _jsxs("tr", { children: [_jsx("th", { children: "mood" }), _jsxs("td", { children: [w.mood, " \u00B7 expression ", w.expression, " \u00B7 energy ", w.energy.toFixed(2)] })] }), _jsxs("tr", { children: [_jsx("th", { children: "modes" }), _jsxs("td", { children: [w.conversation_mode, " \u00B7 gaming ", w.gaming_mode ? "on" : "off", " \u00B7 music ", w.music_playing ?? "off", " \u00B7 cat ", w.pet_activity] })] }), _jsxs("tr", { children: [_jsx("th", { children: "layers" }), _jsxs("td", { children: ["phase ", w.phase, " \u00B7 gesture ", body.activeGesture ?? "—", " \u00B7 idle ", body.activeIdle ?? "—", " \u00B7 mouth ", stage.debug.mouth ? "3D" : "built-in"] })] }), _jsxs("tr", { children: [_jsx("th", { children: "last action" }), _jsx("td", { children: last ? `${last.action.type} ${last.ok ? "ok" : `rejected: ${last.error}`}` : "—" })] })] }) }), _jsxs("div", { className: "gesture-buttons", children: [BODY_GESTURES.map((g) => (_jsx("button", { type: "button", onClick: () => stage.world.dispatch({ type: "gesture", gesture: g }), children: g.replace("_", " ") }, g))), ["nod", "head_tilt", "head_shake", "laugh"].map((g) => (_jsx("button", { type: "button", onClick: () => stage.director.playGesture(g), children: g.replace("_", " ") }, g))), IDLE_CLIPS.map((g) => (_jsx("button", { type: "button", className: "idle", onClick: () => stage.director.body.playIdle(g), children: g.replace("_", " ") }, g)))] })] }));
}
/** Long-term memories: see what Nami remembers about you, fix it, pin it, or make her forget. */
function LongTermMemories(props) {
    const [items, setItems] = useState([]);
    const [draft, setDraft] = useState("");
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState("all");
    const [editing, setEditing] = useState(null);
    const [forget, setForget] = useState(null);
    const [err, setErr] = useState(null);
    const [note, setNote] = useState(null);
    const load = () => api.memories().then((r) => setItems(r.memories)).catch(() => { });
    useEffect(() => { void load(); }, []);
    const v = viewMemories(items, query, category);
    const act = async (fn) => {
        setErr(null);
        setNote(null);
        try {
            await fn();
        }
        catch (e) {
            setErr(e.message);
        }
        void load();
    };
    const saveEdit = () => {
        if (!editing || !editing.text.trim())
            return;
        const e = editing;
        void act(async () => { await api.patchMemory(e.id, { text: e.text.trim(), category: e.category, kind: e.kind }); setEditing(null); });
    };
    const forgetAll = () => {
        if (!forget)
            return;
        const f = forget;
        void act(async () => {
            const r = await api.forgetAllMemories({ keep_pinned: f.keepPinned, conversation_log: f.log });
            setForget(null);
            setNote(`She forgot ${r.deleted} ${r.deleted === 1 ? "memory" : "memories"}${f.log ? ` and ${r.turns_deleted} chat lines` : ""}.`);
            props.onForgot?.();
        });
    };
    const row = (m) => {
        const locked = m.origin === "core";
        const where = `${categoryLabel(m.category)} · ${ORIGIN_LABEL[m.origin] ?? m.origin}${m.source && m.origin !== "user" ? ` (${m.source})` : ""} · ${ago(m.created_at)}`
            + (m.use_count ? ` · used ${m.use_count}x` : "");
        if (editing?.id === m.id) {
            return (_jsx("li", { className: "mem editing", children: _jsxs("form", { className: "mem-edit", onSubmit: (e) => { e.preventDefault(); saveEdit(); }, children: [_jsx("textarea", { value: editing.text, maxLength: 1000, rows: 2, autoFocus: true, "aria-label": "Memory text", onChange: (e) => setEditing({ ...editing, text: e.target.value }), onKeyDown: (e) => { if (e.key === "Escape")
                                setEditing(null); if (e.key === "Enter" && !e.shiftKey) {
                                e.preventDefault();
                                saveEdit();
                            } } }), _jsxs("div", { className: "row", children: [_jsx("select", { value: editing.category, "aria-label": "Category", onChange: (e) => setEditing({ ...editing, category: e.target.value }), children: MEMORY_CATEGORIES.map((c) => _jsx("option", { value: c, children: categoryLabel(c) }, c)) }), _jsxs("select", { value: editing.kind, "aria-label": "Kind", onChange: (e) => setEditing({ ...editing, kind: e.target.value }), children: [_jsx("option", { value: "fact", children: "fact" }), _jsx("option", { value: "inference", children: "guess" }), _jsx("option", { value: "joke_or_fiction", children: "joke" })] }), _jsx("button", { className: "pill-btn", type: "submit", children: "save" }), _jsx("button", { className: "pill-btn ghost", type: "button", onClick: () => setEditing(null), children: "cancel" })] })] }) }, m.id));
        }
        return (_jsxs("li", { className: `mem ${m.status}${m.pinned ? " pinned" : ""}`, children: [_jsx("span", { className: `kind ${m.kind}`, children: KIND_LABEL[m.kind] ?? m.kind }), _jsxs("span", { className: "txt", children: [m.text, _jsx("small", { className: "where", children: where })] }), m.status === "pending" && _jsxs(_Fragment, { children: [_jsx("button", { className: "icon-btn small", "aria-label": "Approve", title: "Yes, she can remember this", onClick: () => act(() => api.patchMemory(m.id, { status: "approved" })), children: "\u2713" }), _jsx("button", { className: "icon-btn small", "aria-label": "Reject", title: "No, don't remember this", onClick: () => act(() => api.patchMemory(m.id, { status: "rejected" })), children: "\u2715" })] }), locked ? _jsx("span", { className: "lock", title: "From nami_core/shared_memories.json: edit it there", children: "\uD83D\uDD12" }) : _jsxs(_Fragment, { children: [m.status === "approved" &&
                            _jsx("button", { className: `icon-btn small pin${m.pinned ? " on" : ""}`, "aria-label": m.pinned ? "Unpin" : "Pin", "aria-pressed": m.pinned, title: m.pinned ? "Pinned: she always keeps this in mind. Click to unpin." : "Pin: she always keeps this in mind", onClick: () => act(() => api.patchMemory(m.id, { pinned: !m.pinned })), children: "\uD83D\uDCCC" }), _jsx("button", { className: "icon-btn small", "aria-label": "Edit", title: "Edit", onClick: () => setEditing({ id: m.id, text: m.text, category: m.category, kind: m.kind }), children: "\u270E" }), _jsx("button", { className: "icon-btn small", "aria-label": "Forget", title: "Forget this", onClick: () => act(() => api.deleteMemory(m.id)), children: "\uD83D\uDDD1" })] })] }, m.id));
    };
    const filtering = query.trim() !== "" || category !== "all";
    return (_jsxs("section", { className: "ltm", children: [_jsx("h3", { children: "what nami remembers" }), _jsx("p", { className: "hint", children: "Everything here stays on this computer. Only approved memories reach her, and pinned ones are always on her mind. Fix anything she got wrong with \u270E." }), v.pending.length > 0 && _jsxs(_Fragment, { children: [_jsxs("h4", { children: ["waiting for your ok (", v.pending.length, ")"] }), _jsx("ul", { className: "turns", children: v.pending.map(row) })] }), _jsxs("form", { className: "row", onSubmit: (e) => { e.preventDefault(); if (draft.trim())
                    void act(async () => { await api.addMemory(draft.trim()); setDraft(""); }); }, children: [_jsx("input", { value: draft, onChange: (e) => setDraft(e.target.value), placeholder: "tell her something to remember\u2026", maxLength: 1000 }), _jsx("button", { className: "pill-btn", type: "submit", children: "add" })] }), _jsxs("div", { className: "row mem-filter", children: [_jsx("input", { type: "search", value: query, onChange: (e) => setQuery(e.target.value), placeholder: "search memories\u2026", "aria-label": "Search memories" }), _jsxs("select", { value: category, onChange: (e) => setCategory(e.target.value), "aria-label": "Filter by category", children: [_jsx("option", { value: "all", children: "all kinds" }), MEMORY_CATEGORIES.map((c) => _jsx("option", { value: c, children: categoryLabel(c) }, c))] })] }), filtering && _jsxs("p", { className: "hint", children: [v.shown, " of ", v.total, " shown"] }), err && _jsx("p", { className: "hint error", children: err }), note && _jsx("p", { className: "hint", children: note }), v.pinned.length > 0 && _jsxs(_Fragment, { children: [_jsxs("h4", { children: ["\uD83D\uDCCC pinned (", v.pinned.length, ")"] }), _jsx("ul", { className: "turns", children: v.pinned.map(row) })] }), _jsxs("ul", { className: "turns", children: [v.rest.map(row), v.rest.length === 0 && v.pinned.length === 0 && _jsx("li", { className: "hint", children: filtering ? "Nothing matches." : "She hasn't saved anything about you yet." })] }), v.core.length > 0 && _jsxs("details", { className: "core-mems", children: [_jsxs("summary", { children: ["from your core file (", v.core.length, ")"] }), _jsx("ul", { className: "turns", children: v.core.map(row) })] }), !forget ? (_jsx("button", { className: "pill-btn ghost danger-text", onClick: () => setForget({ keepPinned: false, log: false }), children: "forget everything\u2026" })) : (_jsxs("div", { className: "forget-confirm", role: "alertdialog", "aria-label": "Forget everything", children: [_jsxs("p", { children: [_jsx("b", { children: "Make Nami forget everything she remembers about you?" }), " This can\u2019t be undone. Memories from your core file stay (edit ", _jsx("code", { children: "nami_core/shared_memories.json" }), " for those)."] }), _jsxs("label", { children: [_jsx("input", { type: "checkbox", checked: forget.keepPinned, onChange: (e) => setForget({ ...forget, keepPinned: e.target.checked }) }), " keep pinned memories"] }), _jsxs("label", { children: [_jsx("input", { type: "checkbox", checked: forget.log, onChange: (e) => setForget({ ...forget, log: e.target.checked }) }), " also delete the conversation log"] }), _jsxs("div", { className: "row", children: [_jsx("button", { className: "pill-btn danger", onClick: forgetAll, children: "yes, forget" }), _jsx("button", { className: "pill-btn ghost", onClick: () => setForget(null), autoFocus: true, children: "cancel" })] })] }))] }));
}
/** Estimated spend vs limits; editing a limit saves it on this computer. */
export function SpendPanel() {
    const [t, setT] = useState(null);
    const [daily, setDaily] = useState("");
    const [monthly, setMonthly] = useState("");
    useEffect(() => {
        api.spend().then((r) => { setT(r); setDaily(r.daily_limit_usd?.toString() ?? ""); setMonthly(r.monthly_limit_usd?.toString() ?? ""); }).catch(() => { });
    }, []);
    if (!t)
        return null;
    const num = (v) => (v.trim() === "" ? null : Math.max(0, Number(v)));
    return (_jsxs("section", { className: "spend", children: [_jsx("h3", { children: "spending (estimated)" }), _jsxs("p", { children: ["today ", _jsxs("b", { children: ["$", t.today_usd.toFixed(2)] }), " ", _jsx("span", { className: `st ${t.daily_status}`, children: t.daily_status }), " \u00B7 this month ", _jsxs("b", { children: ["$", t.month_usd.toFixed(2)] }), " ", _jsx("span", { className: `st ${t.monthly_status}`, children: t.monthly_status })] }), _jsxs("form", { className: "row", onSubmit: (e) => { e.preventDefault(); api.setLimits(num(daily), num(monthly)).then(setT).catch(() => { }); }, children: [_jsxs("label", { children: ["daily $", _jsx("input", { value: daily, onChange: (e) => setDaily(e.target.value), inputMode: "decimal", size: 5, placeholder: "none" })] }), _jsxs("label", { children: ["monthly $", _jsx("input", { value: monthly, onChange: (e) => setMonthly(e.target.value), inputMode: "decimal", size: 5, placeholder: "none" })] }), _jsx("button", { className: "pill-btn", type: "submit", children: "save limits" })] }), _jsx("p", { className: "hint", children: "When a limit is reached, new calls and paid chat replies are refused until the next day or month. Check your provider's billing page for exact numbers." })] }));
}
