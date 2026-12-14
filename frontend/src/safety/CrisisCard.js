import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Shown when the player says something that sounds like a crisis. The text is fixed (from the
 * backend, never generated). It can't be closed for the first 10 seconds.
 */
import { useEffect, useState } from "react";
import "./safety.css";
export const CRISIS_HOLD_S = 10;
export function CrisisCard(props) {
    const [left, setLeft] = useState(CRISIS_HOLD_S);
    useEffect(() => {
        if (left <= 0)
            return;
        const id = window.setTimeout(() => setLeft((x) => x - 1), 1000);
        return () => window.clearTimeout(id);
    }, [left]);
    const lines = props.text.split("\n");
    return (_jsx("div", { className: "safety-screen crisis", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "crisis-title", children: _jsxs("div", { className: "safety-card", children: [_jsx("h2", { id: "crisis-title", children: "You matter. Help is here." }), lines.map((l, i) => _jsx("p", { className: l.startsWith("•") ? "crisis-line" : "", children: l }, i)), _jsx("p", { className: "hint", children: "Nothing you said was saved by this safety check." }), _jsxs("div", { className: "safety-actions", children: [_jsx("a", { className: "pill-btn", href: "https://findahelpline.com", target: "_blank", rel: "noreferrer", children: "find a helpline" }), _jsx("button", { className: "pill-btn ghost", disabled: left > 0, onClick: props.onClose, children: left > 0 ? `close (${left})` : "close" })] })] }) }));
}
