import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** ✨ panel → 🎓 coach: the two switches and what they do. */
import { useEffect, useState } from "react";
import { coachApi } from "./coachApi";
export function CoachTab() {
    const [s, setS] = useState(null);
    const [err, setErr] = useState("");
    useEffect(() => { coachApi.status().then(setS).catch((e) => setErr(e.message)); }, []);
    const set = async (v) => {
        try {
            setS(await coachApi.set(v));
            setErr("");
        }
        catch (e) {
            setErr(e.message);
        }
    };
    return (_jsxs("div", { className: "play-list", children: [_jsx("p", { className: "hint", children: "Share your game with \uD83D\uDDA5 and Nami watches along. When you stop, she gives a short, friendly recap: two things you did well and one tip. Ask her \u201Chow do I beat this?\u201D and she gives a small hint first, then the full answer if you ask again." }), s && (_jsxs(_Fragment, { children: [_jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: s.recap_on, onChange: (e) => void set({ recap: e.target.checked }) }), "Recap after each game session"] }), _jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: s.no_spoilers, onChange: (e) => void set({ no_spoilers: e.target.checked }) }), "No spoilers (story, twists, endings, secret areas stay secret)"] }), s.collecting && _jsxs("p", { className: "hint", children: ["Watching now: ", s.notes, " notes so far (kept in memory only, gone after the recap)."] })] })), _jsx("p", { className: "hint", children: "Privacy: her notes of what she saw stay in this PC's memory only and are deleted as soon as the recap is made, or after 15 minutes. Nothing goes in her long-term memory." }), err && _jsx("p", { className: "hint warn", children: err })] }));
}
