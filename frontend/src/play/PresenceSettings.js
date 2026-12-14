import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** Settings → Discord status: the off switch, "show game names", and what Discord shows now. */
import { useEffect, useRef, useState } from "react";
import { photoApi } from "../photo/photoApi";
import { PRESENCE_HEARTBEAT_MS, presenceFor, presenceProblem, sameUpdate } from "./presence";
/** Keep the Discord status in step with what the app is doing. */
export function usePresence(input) {
    const last = useRef(null);
    const now = presenceFor(input);
    const key = `${now.activity}|${now.title ?? ""}`;
    useEffect(() => {
        const send = () => { last.current = now; photoApi.setPresence(now.activity, now.title).catch(() => { }); };
        if (!sameUpdate(last.current, now))
            send();
        const id = window.setInterval(send, PRESENCE_HEARTBEAT_MS);
        return () => window.clearInterval(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
}
export function PresenceSettings() {
    const [s, setS] = useState(null);
    const [err, setErr] = useState(null);
    useEffect(() => {
        let alive = true;
        const load = () => photoApi.presence().then((x) => { if (alive)
            setS(x); }).catch((e) => alive && setErr(e.message));
        load();
        const id = window.setInterval(load, 5000);
        return () => { alive = false; window.clearInterval(id); };
    }, []);
    const change = (patch) => photoApi.presenceSettings(patch).then(setS).catch((e) => setErr(e.message));
    const problem = presenceProblem(s?.problem ?? null);
    return (_jsxs("section", { className: "presence-settings", children: [_jsx("h3", { children: "Discord status" }), _jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: s?.enabled ?? false, disabled: !s, onChange: (e) => void change({ enabled: e.target.checked }) }), "Show \u201CPlaying \u2026 with Nami\u201D on my Discord profile"] }), _jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: s?.show_game ?? true, disabled: !s?.enabled, onChange: (e) => void change({ show_game: e.target.checked }) }), "Include the name of the game I'm playing"] }), _jsx("p", { className: "hint", children: !s ? (err ? `Can't reach NAMI: ${err}` : "checking…")
                    : !s.enabled ? "Off. Your friends don't see NAMI on your profile."
                        : s.showing ? _jsxs(_Fragment, { children: ["Friends see: ", _jsxs("b", { children: ["Playing ", s.showing.details] }), " \u00B7 ", s.showing.state, s.site_url_set ? " · with a “Get NAMI” button" : ""] })
                            : problem ?? "Waiting for Discord…" }), s?.enabled && s.showing && problem && _jsx("p", { className: "hint", children: problem }), _jsx("p", { className: "hint", children: "It only works with the Discord app open on this PC. NAMI sends Discord nothing else: no chat, no screen, no voice." })] }));
}
