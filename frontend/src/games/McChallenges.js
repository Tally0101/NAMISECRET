import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Minecraft challenge modes (backend/nami/gaming/challenges.py): one click starts a game in
 * Tally's world. The backend drives her body and her reactions; this only shows the timer,
 * the splits and the buttons Tally needs (I'm done, split, end).
 */
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { clockText, outcomeText } from "../play/chatVote";
const STAGE = {
    building: "building…", hiding: "Nami is hiding: count to 30, then go find her!", counting: "Nami is counting to 30. Hide!",
    seeking: "Nami is looking for you…", waiting_night: "waiting for nightfall", night: "🌙 night: keep her alive!",
    running: "run in progress", alive: "still alive",
};
export function McChallenges({ view, busy, run }) {
    const ch = view.challenge;
    const [blueprint, setBlueprint] = useState("");
    const [role, setRole] = useState("nami_hides");
    const [now, setNow] = useState(() => Date.now());
    const r = ch?.run ?? null;
    const live = r?.phase === "running";
    useEffect(() => {
        if (!live)
            return;
        const id = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(id);
    }, [live]);
    // the panel polls every few seconds; tick the clock locally in between
    const [base, setBase] = useState({ elapsed: 0, at: Date.now() });
    useEffect(() => { if (r)
        setBase({ elapsed: r.elapsed, at: Date.now() }); }, [r?.elapsed]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!ch)
        return null;
    const elapsed = live ? base.elapsed + (now - base.at) / 1000 : r?.elapsed ?? 0;
    const start = (kind) => run(() => api.mcChallenge("start", {
        kind, ...(kind === "blueprint" && blueprint ? { blueprint } : {}), ...(kind === "hide_seek" ? { role } : {}),
    }));
    return (_jsxs("section", { className: "mc-challenges", children: [_jsx("h4", { children: "Challenges" }), r && (_jsxs("div", { className: `challenge-run ${r.phase}`, children: [_jsxs("b", { children: [ch.catalog[r.kind].icon, " ", r.title] }), " \u00B7 \u23F1 ", clockText(elapsed), live ? _jsxs("span", { children: [" \u00B7 ", STAGE[r.stage] ?? r.stage] }) : _jsxs("span", { children: [" \u00B7 ", outcomeText(r.outcome), " ", r.result_text] }), r.kind === "blueprint" && _jsxs("div", { className: "hint", children: ["Blueprint: ", r.blueprint_text] }), r.kind === "speedrun" && r.splits.length > 0 && (_jsx("ol", { className: "splits", children: r.splits.map((s) => _jsxs("li", { children: [s.label, " ", _jsx("b", { children: clockText(s.t) })] }, s.key)) })), live && (_jsxs("div", { className: "row wrap", children: [r.kind === "blueprint" && _jsx("button", { className: "pill-btn small", disabled: busy, onClick: () => run(() => api.mcChallenge("tally_done")), children: "\u2705 I finished mine" }), r.kind === "speedrun" && _jsxs(_Fragment, { children: [_jsx("button", { className: "pill-btn small ghost", disabled: busy, onClick: () => run(() => api.mcChallenge("split")), children: "\u23F1 split" }), _jsx("button", { className: "pill-btn small", disabled: busy, onClick: () => run(() => api.mcChallenge("finished")), children: "\uD83C\uDFC1 we beat it" })] }), r.kind === "hide_seek" && r.opts.role === "nami_hides" && _jsx("button", { className: "pill-btn small ghost", disabled: busy, onClick: () => run(() => api.mcChallenge("found")), children: "\uD83D\uDC40 found her" }), _jsx("button", { className: "pill-btn small ghost", disabled: busy, onClick: () => run(() => api.mcChallenge("end")), children: "\u23F9 end" })] }))] })), !live && (_jsx("ul", { className: "challenge-list", children: Object.keys(ch.catalog).map((k) => (_jsxs("li", { children: [_jsxs("button", { className: "pill-btn small", disabled: busy, onClick: () => start(k), children: [ch.catalog[k].icon, " ", ch.catalog[k].title] }), _jsxs("span", { className: "hint", children: [" ", ch.catalog[k].blurb, k === "speedrun" && ch.records.best.speedrun ? ` Best: ${clockText(ch.records.best.speedrun)}.` : "", k === "hardcore" && ch.records.best.hardcore ? ` Longest: ${clockText(ch.records.best.hardcore)}.` : ""] }), k === "blueprint" && (_jsxs("select", { value: blueprint, onChange: (e) => setBlueprint(e.target.value), title: "Blueprint", children: [_jsx("option", { value: "", children: "random blueprint" }), Object.keys(ch.blueprints).map((b) => _jsx("option", { value: b, children: b }, b))] })), k === "hide_seek" && (_jsxs("select", { value: role, onChange: (e) => setRole(e.target.value), title: "Who hides", children: [_jsx("option", { value: "nami_hides", children: "Nami hides" }), _jsx("option", { value: "nami_seeks", children: "Nami seeks" })] }))] }, k))) }))] }));
}
