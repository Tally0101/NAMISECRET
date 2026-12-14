import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** ⏰ drawer: reminders and alarms, the study buddy timer, music. Plus the "ringing" card. */
import { useRef, useState } from "react";
import "./everyday.css";
import { fmt, msLeft, PRESETS } from "./focus";
import { STATIONS } from "./stations";
const whenText = (r) => {
    const d = new Date(r.due_at * 1000);
    const today = new Date();
    const tomorrow = new Date();
    tomorrow.setDate(today.getDate() + 1);
    const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const day = d.toDateString() === today.toDateString() ? "today"
        : d.toDateString() === tomorrow.toDateString() ? "tomorrow"
            : d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
    return `${hm} ${day}${r.repeat === "daily" ? " · every day" : ""}`;
};
export function RingingCard({ ev }) {
    if (!ev.ringing.length)
        return null;
    return (_jsx("div", { className: "ringing-stack", role: "alert", children: ev.ringing.map((r) => (_jsxs("div", { className: `ringing ${r.kind}`, children: [_jsxs("div", { className: "ringing-text", children: [_jsx("b", { children: r.kind === "alarm" ? "⏰ Alarm" : "🔔 Reminder" }), " ", r.text] }), _jsxs("div", { className: "ringing-actions", children: [_jsx("button", { className: "pill-btn", onClick: () => void ev.finish(r.id, "done"), children: r.kind === "alarm" ? "I'm up" : "done" }), _jsx("button", { className: "pill-btn ghost", onClick: () => void ev.finish(r.id, "snooze", 5), children: "snooze 5" }), _jsx("button", { className: "pill-btn ghost", onClick: () => void ev.finish(r.id, "snooze", 10), children: "10" })] })] }, r.id))) }));
}
/** Sing mode: the line she's singing, with the current syllable lit (karaoke style). */
export function LyricLine({ ev }) {
    const l = ev.lyric;
    if (!l)
        return null;
    return (_jsxs("div", { className: "lyric-line", "aria-live": "off", "aria-label": "Nami is singing", children: [_jsx("span", { className: "lyric-note", children: "\u266A" }), l.words.map((w, i) => (_jsxs("span", { className: i < l.index ? "sung" : i === l.index ? "now" : "", children: [w.text, w.wordEnd ? " " : ""] }, i)))] }));
}
export function FocusPill({ ev }) {
    const f = ev.focus;
    if (f.phase === "off")
        return null;
    return (_jsxs("span", { className: `indicator on focus-pill ${f.phase}`, title: "Study buddy timer (open \u23F0 to pause or stop)", children: [f.phase === "focus" ? "📚 focus" : f.phase === "break" ? "☕ break" : "✓ done", f.phase !== "done" && ` ${fmt(msLeft(f, Date.now()))}${f.pausedLeft !== null ? " ⏸" : ""}`] }));
}
export function EverydayPanel({ ev }) {
    const [tab, setTab] = useState(ev.focus.phase !== "off" ? "focus" : ev.now ? "music" : "reminders");
    return (_jsxs("div", { className: "everyday", children: [_jsx("div", { className: "tabs", role: "tablist", children: ["reminders", "focus", "music"].map((t) => (_jsx("button", { role: "tab", "aria-selected": tab === t, className: `tab ${tab === t ? "on" : ""}`, onClick: () => setTab(t), children: t === "reminders" ? "⏰ reminders" : t === "focus" ? "📚 study buddy" : "🎵 music" }, t))) }), tab === "reminders" && _jsx(RemindersTab, { ev: ev }), tab === "focus" && _jsx(FocusTab, { ev: ev }), tab === "music" && _jsx(MusicTab, { ev: ev })] }));
}
function RemindersTab({ ev }) {
    const [text, setText] = useState("");
    const [kind, setKind] = useState("reminder");
    const [mode, setMode] = useState("in");
    const [mins, setMins] = useState(20);
    const [at, setAt] = useState(() => {
        const d = new Date(Date.now() + 60 * 60000);
        return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    });
    const [daily, setDaily] = useState(false);
    const add = async () => {
        let due;
        if (mode === "in")
            due = Date.now() / 1000 + mins * 60;
        else {
            const [h, m] = at.split(":").map(Number);
            const d = new Date();
            d.setHours(h, m, 0, 0);
            if (d.getTime() <= Date.now())
                d.setDate(d.getDate() + 1);
            due = d.getTime() / 1000;
        }
        const r = await ev.addReminder({ text: text.trim() || (kind === "alarm" ? "wake up" : "your reminder"), kind, due_at: due,
            repeat: mode === "at" && daily ? "daily" : "none" });
        if (r)
            setText("");
    };
    return (_jsxs(_Fragment, { children: [_jsxs("p", { className: "hint", children: ["Just tell her: ", _jsx("i", { children: "\u201Cremind me at 6 to take the bins out\u201D" }), ", ", _jsx("i", { children: "\u201Cwake me up at 7 every day\u201D" }), ",", _jsx("i", { children: " \u201Cremind me in 20 minutes to stretch\u201D" }), ". Or set one here. She says it in her voice when it's time, with a pop-up, and an alarm keeps chiming until you're up."] }), _jsxs("div", { className: "ev-form", children: [_jsxs("div", { className: "ev-row", children: [_jsxs("select", { value: kind, onChange: (e) => setKind(e.target.value), children: [_jsx("option", { value: "reminder", children: "\uD83D\uDD14 reminder" }), _jsx("option", { value: "alarm", children: "\u23F0 alarm" })] }), _jsx("input", { value: text, onChange: (e) => setText(e.target.value), maxLength: 120, placeholder: kind === "alarm" ? "wake up" : "take the bins out" })] }), _jsxs("div", { className: "ev-row", children: [_jsxs("select", { value: mode, onChange: (e) => setMode(e.target.value), children: [_jsx("option", { value: "in", children: "in" }), _jsx("option", { value: "at", children: "at" })] }), mode === "in" ? (_jsxs(_Fragment, { children: [_jsx("input", { type: "number", min: 1, max: 1440, value: mins, onChange: (e) => setMins(Math.max(1, Number(e.target.value) || 1)) }), " min"] })) : (_jsxs(_Fragment, { children: [_jsx("input", { type: "time", value: at, onChange: (e) => setAt(e.target.value) }), _jsxs("label", { className: "ev-check", children: [_jsx("input", { type: "checkbox", checked: daily, onChange: (e) => setDaily(e.target.checked) }), " every day"] })] })), _jsx("button", { className: "pill-btn", onClick: () => void add(), children: "set" })] })] }), ev.remError && _jsx("p", { className: "hint error", children: ev.remError }), _jsx("h3", { children: "coming up" }), ev.upcoming.length === 0 && _jsx("p", { className: "hint", children: "Nothing set." }), _jsx("ul", { className: "ev-list", children: ev.upcoming.map((r) => (_jsxs("li", { children: [_jsxs("span", { className: "ev-when", children: [r.kind === "alarm" ? "⏰" : "🔔", " ", whenText(r)] }), _jsx("span", { className: "ev-what", children: r.text }), _jsx("button", { className: "icon-btn small", title: "Delete", onClick: () => void ev.finish(r.id, "cancel"), children: "\u2715" })] }, r.id))) }), _jsx("p", { className: "hint", children: "Reminders live on this PC (in NAMI's data folder). Keep NAMI open (minimised is fine) so she can ring; if this window is asleep, Windows shows a notification after a minute." })] }));
}
function FocusTab({ ev }) {
    const f = ev.focus;
    const [plan, setPlan] = useState(f.plan);
    const [task, setTask] = useState(f.task);
    const [nudge, setNudge] = useState(false);
    const running = f.phase === "focus" || f.phase === "break";
    const days = ev.stats?.days ?? [];
    const max = Math.max(30, ...days.map((d) => d.minutes));
    return (_jsxs(_Fragment, { children: [running ? (_jsxs("div", { className: `focus-clock ${f.phase}`, children: [_jsx("div", { className: "focus-phase", children: f.phase === "focus" ? `focus · round ${f.round} of ${f.plan.rounds}` : "break" }), _jsx("div", { className: "focus-time", children: fmt(msLeft(f, Date.now())) }), f.task && _jsx("div", { className: "hint", children: f.task }), _jsxs("div", { className: "ev-row center", children: [f.pausedLeft !== null
                                ? _jsx("button", { className: "pill-btn", onClick: ev.resumeFocus, children: "resume" })
                                : _jsx("button", { className: "pill-btn ghost", onClick: ev.pauseFocus, children: "pause" }), _jsx("button", { className: "pill-btn ghost", onClick: ev.skip, children: f.phase === "focus" ? "skip to break" : "skip break" }), _jsx("button", { className: "pill-btn danger", onClick: ev.stopFocus, children: "stop" })] }), f.nudge && _jsx("p", { className: "hint", children: "She'll nudge you if your shared screen drifts off task (only while \uD83D\uDDA5 sharing is on)." })] })) : (_jsxs(_Fragment, { children: [_jsx("p", { className: "hint", children: "Nami sits at her desk and studies with you, stays quiet while you focus, and cheers you on at breaks." }), _jsx("div", { className: "ev-row wrap", children: PRESETS.map((p) => (_jsx("button", { className: `pill-btn ${JSON.stringify(p.plan) === JSON.stringify(plan) ? "" : "ghost"}`, onClick: () => setPlan(p.plan), children: p.name }, p.name))) }), _jsxs("div", { className: "ev-row", children: [_jsxs("label", { children: ["focus ", _jsx("input", { type: "number", min: 1, max: 180, value: plan.work, onChange: (e) => setPlan({ ...plan, work: Number(e.target.value) }) })] }), _jsxs("label", { children: ["break ", _jsx("input", { type: "number", min: 1, max: 60, value: plan.brk, onChange: (e) => setPlan({ ...plan, brk: Number(e.target.value) }) })] }), _jsxs("label", { children: ["rounds ", _jsx("input", { type: "number", min: 1, max: 12, value: plan.rounds, onChange: (e) => setPlan({ ...plan, rounds: Number(e.target.value) }) })] })] }), _jsx("input", { value: task, onChange: (e) => setTask(e.target.value), maxLength: 80, placeholder: "what are you working on? (optional)" }), _jsx("div", { className: "ev-row", children: _jsxs("label", { children: ["music while focusing", " ", _jsxs("select", { value: ev.focusMusic, onChange: (e) => ev.chooseFocusMusic(e.target.value), children: [_jsx("option", { value: "", children: "none" }), STATIONS.filter((s) => s.focus).map((s) => _jsx("option", { value: s.id, children: s.name }, s.id))] })] }) }), _jsxs("label", { className: "ev-check", children: [_jsx("input", { type: "checkbox", checked: nudge, onChange: (e) => setNudge(e.target.checked) }), "nudge me if I drift to YouTube or games (needs \uD83D\uDDA5 screen sharing on; off by default)"] }), _jsx("button", { className: "pill-btn big", onClick: () => ev.start(plan, task, nudge), children: "start focusing" }), f.phase === "done" && _jsx("p", { className: "hint", children: "Last session finished. Nice work." })] })), _jsx("h3", { children: "focus time" }), _jsxs("p", { className: "hint", children: ["today ", Math.round(ev.stats?.today ?? 0), " min \u00B7 this week ", Math.round(ev.stats?.week ?? 0), " min"] }), _jsx("div", { className: "focus-bars", "aria-label": "Focus minutes per day, last 7 days", children: days.map((d) => (_jsxs("div", { className: "focus-bar", title: `${d.date}: ${Math.round(d.minutes)} min`, children: [_jsx("i", { style: { height: `${Math.round((d.minutes / max) * 100)}%` } }), _jsx("span", { children: new Date(d.date + "T12:00").toLocaleDateString([], { weekday: "narrow" }) })] }, d.date))) })] }));
}
function MusicTab({ ev }) {
    const file = useRef(null);
    return (_jsxs(_Fragment, { children: [ev.now ? (_jsxs("div", { className: "now-playing", children: [_jsx("div", { children: _jsxs("b", { children: [ev.now.source === "station" ? "📻" : "🎵", " ", ev.now.title] }) }), _jsxs("div", { className: "hint", children: [ev.now.bpm ? `${ev.now.bpm} BPM · ` : "finding the beat… · ", "Nami's dancing", ev.now.source === "station" && ev.vocal !== "off" ? (ev.vocal === "sing" ? " and singing along" : " and humming along") : ""] }), _jsx("button", { className: "pill-btn danger", onClick: ev.stopMusic, children: "stop" })] })) : _jsx("p", { className: "hint", children: "Put some music on in her room and she'll dance to the beat." }), _jsx("h3", { children: "Nami's radio" }), _jsx("p", { className: "hint", children: "Original music made live on this PC, so it's free to use anywhere, streams included." }), _jsx("ul", { className: "ev-list stations", children: STATIONS.map((s) => (_jsxs("li", { children: [_jsx("button", { className: `pill-btn ${ev.now?.stationId === s.id ? "" : "ghost"}`, onClick: () => ev.playStation(s), children: "\u25B6" }), _jsxs("span", { className: "ev-what", children: [_jsx("b", { children: s.name }), " ", _jsxs("span", { className: "hint", children: [s.mood, " \u00B7 ", s.bpm, " BPM"] })] })] }, s.id))) }), _jsxs("div", { className: "ev-row vocal-mode", role: "radiogroup", "aria-label": "Nami's voice on the radio", children: [_jsx("span", { children: "on the radio she" }), ["off", "hum", "sing"].map((v) => (_jsx("button", { role: "radio", "aria-checked": ev.vocal === v, className: `pill-btn ${ev.vocal === v ? "" : "ghost"}`, onClick: () => ev.setVocal(v), children: v === "off" ? "just dances" : v === "hum" ? "hums" : "🎤 sings" }, v)))] }), ev.vocal === "sing" && _jsx("p", { className: "hint", children: "She sings her own lyrics in every other part of the song, with a little synth voice. Song files from your PC stay instrumental (no real songs' words)." }), _jsx("h3", { children: "your own music" }), _jsx("p", { className: "hint", children: "Play a song file from your PC. It stays on your PC; only the song's title is mentioned to Nami so she can talk about it." }), _jsx("input", { ref: file, type: "file", accept: "audio/*", hidden: true, onChange: (e) => { const f = e.target.files?.[0]; if (f)
                    void ev.playFile(f); e.target.value = ""; } }), _jsx("button", { className: "pill-btn ghost", onClick: () => file.current?.click(), children: "choose a song\u2026" }), _jsxs("label", { className: "ev-row", children: ["volume ", _jsx("input", { type: "range", min: 0, max: 1, step: 0.05, value: ev.volume, onChange: (e) => ev.setVolume(Number(e.target.value)) })] }), ev.musicError && _jsx("p", { className: "hint error", children: ev.musicError })] }));
}
