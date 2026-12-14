import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** Life panel: her mood and routine, your friendship level, birthdays and holidays, her diary. */
import { useEffect, useState } from "react";
import { lifeApi } from "./lifeApi";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");
const prettyDate = (mmdd) => `${Number(mmdd.slice(3))} ${MONTHS[Number(mmdd.slice(0, 2)) - 1]}`;
const ACTIVITY_ICON = {
    stretching: "🙆", gaming: "🎮", chatting: "💬", reading: "📖", relaxing: "🛋", drawing: "✏️",
    listening_to_music: "🎵", sleeping: "💤",
};
function Birthday(props) {
    const cur = props.life.user_birthday;
    const [m, setM] = useState(cur ? Number(cur.slice(0, 2)) : 1);
    const [d, setD] = useState(cur ? Number(cur.slice(3)) : 1);
    const [err, setErr] = useState(null);
    const save = async (v) => {
        setErr(null);
        try {
            props.onLife(await lifeApi.setBirthday(v));
        }
        catch (e) {
            setErr(e.message);
        }
    };
    return (_jsxs("div", { className: "life-birthday", children: [_jsx("p", { className: "hint", children: "Your birthday (optional). Nami decorates her room and celebrates with you. It stays on this PC." }), cur ? (_jsxs("p", { children: ["\uD83C\uDF82 ", prettyDate(cur), " ", _jsx("button", { className: "pill-btn ghost small", onClick: () => void save(null), children: "forget it" })] })) : (_jsxs("div", { className: "row", children: [_jsx("select", { value: m, onChange: (e) => setM(Number(e.target.value)), "aria-label": "month", children: MONTHS.map((x, i) => _jsx("option", { value: i + 1, children: x }, x)) }), _jsx("select", { value: d, onChange: (e) => setD(Number(e.target.value)), "aria-label": "day", children: Array.from({ length: 31 }, (_, i) => _jsx("option", { value: i + 1, children: i + 1 }, i)) }), _jsx("button", { className: "pill-btn small", onClick: () => void save(`${pad(m)}-${pad(d)}`), children: "save" })] })), err && _jsx("p", { className: "error", children: err })] }));
}
function Diary() {
    const [entries, setEntries] = useState(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState(null);
    const [confirm, setConfirm] = useState(null);
    useEffect(() => {
        lifeApi.journal().then((r) => setEntries(r.entries)).catch((e) => setMsg(e.message));
    }, []);
    const writeToday = async () => {
        setBusy(true);
        setMsg(null);
        try {
            setEntries((await lifeApi.writeToday()).entries);
        }
        catch (e) {
            setMsg(e.message);
        }
        setBusy(false);
    };
    const remove = async (day) => {
        if (confirm !== day) {
            setConfirm(day);
            return;
        }
        setConfirm(null);
        try {
            await lifeApi.deleteEntry(day);
            setEntries((es) => (es ?? []).filter((x) => x.day !== day));
        }
        catch (e) {
            setMsg(e.message);
        }
    };
    return (_jsxs("div", { className: "diary", children: [_jsx("p", { className: "hint", children: "Each day you talk, Nami writes a short entry here (the day after, or now with the button). Only on this PC; delete any you like." }), _jsx("button", { className: "pill-btn small", disabled: busy, onClick: () => void writeToday(), children: busy ? "writing…" : "✏️ write today's entry now" }), msg && _jsx("p", { className: "error", children: msg }), entries?.length === 0 && _jsx("p", { className: "hint", children: "No entries yet." }), entries?.map((e) => (_jsxs("article", { className: "diary-entry", children: [_jsxs("header", { children: [_jsx("b", { children: new Date(e.day + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) }), _jsx("span", { className: "doodles", children: e.doodles.join(" ") }), _jsx("button", { className: "icon-btn small", title: confirm === e.day ? "click again to delete for good" : "delete this entry", onClick: () => void remove(e.day), children: confirm === e.day ? "delete?" : "🗑" })] }), _jsx("p", { children: e.text })] }, e.day)))] }));
}
const PROP_NAMES = {
    guitar: "guitar", easel: "easel", telescope: "telescope", succulents: "succulents", cranes: "paper cranes",
    poster: "retro poster", yarn: "yarn basket", snow_globe: "snow globe", lanterns: "paper lanterns",
};
const KIND_ICON = { hobby: "🎨", redecorate: "🛋", seasonal: "✨" };
/** Nami's news: story events. Nothing here expires or can be missed; it's just her life moving on. */
function News(props) {
    const st = props.story;
    const fresh = new Set(st.news.map((n) => n.id + n.day));
    // opening the panel counts as seeing it (no "unread" pressure beyond the little dot)
    useEffect(() => {
        if (st.news.length)
            lifeApi.storySeen().then(props.onLife).catch(() => { });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const toggle = async (prop, hidden) => {
        try {
            props.onLife(await lifeApi.storyProp(prop, hidden));
        }
        catch { /* older backend */ }
    };
    return (_jsxs("section", { children: [_jsx("h3", { children: "Nami's news" }), st.history.length === 0 && _jsx("p", { className: "hint", children: "Nothing yet. Every few days something small happens in her life." }), st.history.slice(0, 6).map((n) => (_jsxs("p", { className: fresh.has(n.id + n.day) ? "life-news new" : "life-news", children: [KIND_ICON[n.kind] ?? "✨", " ", n.news, " ", _jsx("span", { className: "hint", children: new Date(n.day + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short" }) })] }, n.id + n.day))), st.hobby && _jsxs("p", { className: "hint", children: ["Current hobby: ", st.hobby.name, " (it shows up in her routine)."] }), st.all_props.length > 0 && (_jsxs("p", { className: "hint", children: ["Her things in the room:", " ", st.all_props.map((p) => {
                        const hidden = st.hidden.includes(p);
                        return (_jsxs("button", { className: `pill-btn small ${hidden ? "ghost" : ""}`, title: hidden ? "Put it back in her room" : "Put it away", onClick: () => void toggle(p, !hidden), children: [hidden ? "＋" : "✓", " ", PROP_NAMES[p] ?? p] }, p));
                    })] }))] }));
}
export function LifePanel(props) {
    const l = props.life;
    if (!l)
        return _jsx("p", { className: "hint", children: "Loading\u2026 (if this stays, restart NAMI so the background server is up to date)" });
    const b = l.bond;
    const span = b.next_at ? b.next_at - b.level_at : 1;
    const pct = b.next_at ? Math.round(((b.points - b.level_at) / span) * 100) : 100;
    return (_jsxs("div", { className: "life", children: [_jsxs("section", { children: [_jsx("h3", { children: "Right now" }), _jsxs("p", { className: "life-mood", children: [_jsx("span", { className: "big", children: l.mood.emoji }), " Nami is feeling ", _jsx("b", { children: l.mood.label })] }), _jsxs("p", { children: [ACTIVITY_ICON[l.routine.activity] ?? "•", " ", l.asleep ? "asleep (talk to her to wake her up)" : l.routine.label, _jsxs("span", { className: "hint", children: [" \u00B7 ", l.routine.start, "\u2013", l.routine.end] })] }), l.events.map((e) => _jsxs("p", { className: "life-event", children: ["\uD83C\uDF89 ", e.name, "! ", e.free_item && _jsxs("span", { className: "hint", children: ["free item: ", e.free_item] })] }, e.id))] }), l.story && _jsx(News, { story: l.story, onLife: props.onLife }), _jsxs("section", { children: [_jsx("h3", { children: "Friendship" }), _jsxs("p", { children: ["Level ", b.level, ": ", _jsx("b", { children: b.name }), " ", _jsxs("span", { className: "hint", children: ["(", b.points, " pts)"] })] }), _jsx("div", { className: "bond-bar", role: "progressbar", "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100, children: _jsx("i", { style: { width: `${pct}%` } }) }), _jsxs("p", { className: "hint", children: [b.next_at ? `${b.next_at - b.points} to “${b.next_name}”` : "max level!", " \u00B7 grows as you hang out and play; never goes down, no streaks, can't be bought."] }), b.upcoming && _jsxs("p", { className: "hint", children: ["Next unlocks: ", [...b.upcoming.topics, ...b.upcoming.items].join(", ")] }), b.items.length > 0 && _jsxs("p", { className: "hint", children: ["Earned: ", b.items.join(", ")] })] }), _jsxs("section", { children: [_jsx("h3", { children: "Birthdays and holidays" }), _jsx(Birthday, { life: l, onLife: props.onLife }), l.nami_birthday && _jsxs("p", { className: "hint", children: ["Nami's birthday: ", prettyDate(l.nami_birthday)] }), l.upcoming.length > 0 && _jsxs("p", { className: "hint", children: ["Coming up: ", l.upcoming.slice(0, 3).map((u) => `${u.name} (in ${u.in_days} d)`).join(", ")] })] }), _jsxs("section", { children: [_jsx("h3", { children: "Nami's diary" }), _jsx(Diary, {})] })] }));
}
