import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * The 18+ gate, before anything else on first launch (and once for players from before it
 * existed). Under 18: NAMI stops here; only a "refused" flag is stored.
 */
import { useState } from "react";
import { canSubmit, MONTHS, yearOptions } from "./ageGate";
import { safetyApi } from "./safetyApi";
import "./safety.css";
export function AgeGate(props) {
    const [month, setMonth] = useState("");
    const [year, setYear] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const submit = async () => {
        setBusy(true);
        setError(null);
        try {
            props.onStatus(await safetyApi.answerAge(Number(year), Number(month)));
        }
        catch (e) {
            setError(e.message);
        }
        finally {
            setBusy(false);
        }
    };
    if (props.status.refused) {
        return (_jsx("div", { className: "safety-screen", role: "dialog", "aria-modal": "true", "aria-label": "NAMI is for adults", children: _jsxs("div", { className: "safety-card", children: [_jsx("h2", { children: "Sorry, NAMI is for adults only." }), _jsx("p", { children: "Thanks for being honest. You can close this window." }), _jsx("p", { className: "hint", children: "If you ever need someone to talk to, in the US you can call or text 988, in the UK call Childline on 0800 1111, or find a free line at findahelpline.com." })] }) }));
    }
    return (_jsx("div", { className: "safety-screen", role: "dialog", "aria-modal": "true", "aria-label": "Your date of birth", children: _jsxs("form", { className: "safety-card", onSubmit: (e) => { e.preventDefault(); if (canSubmit(month, year))
                void submit(); }, children: [_jsx("h2", { children: "Before we start" }), _jsx("p", { children: "When were you born?" }), _jsxs("div", { className: "age-row", children: [_jsxs("select", { "aria-label": "Month", value: month, onChange: (e) => setMonth(e.target.value), children: [_jsx("option", { value: "", children: "Month" }), MONTHS.map((m, i) => _jsx("option", { value: String(i + 1), children: m }, m))] }), _jsxs("select", { "aria-label": "Year", value: year, onChange: (e) => setYear(e.target.value), children: [_jsx("option", { value: "", children: "Year" }), yearOptions(new Date()).map((y) => _jsx("option", { value: String(y), children: y }, y))] })] }), _jsx("p", { className: "hint", children: "We only keep a yes or no, never your birthday." }), error && _jsx("p", { className: "hint error", children: error }), _jsx("div", { className: "safety-actions", children: _jsx("button", { className: "pill-btn", type: "submit", disabled: !canSubmit(month, year) || busy, children: "continue" }) })] }) }));
}
