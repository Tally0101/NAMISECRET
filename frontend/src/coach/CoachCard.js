import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
export function CoachCard(props) {
    const r = props.recap;
    return (_jsxs("div", { className: "coach-card", role: "dialog", "aria-label": "Nami's game recap", children: [_jsxs("div", { className: "coach-head", children: [_jsxs("b", { children: ["\uD83C\uDF93 Nami's recap", r.game ? ` · ${r.game}` : ""] }), _jsx("button", { className: "pill-btn small ghost", onClick: props.onClose, "aria-label": "Close recap", children: "\u2715" })] }), _jsx("ul", { className: "coach-wins", children: r.wins.map((w, i) => _jsxs("li", { children: ["\u2713 ", w] }, i)) }), _jsxs("p", { className: "coach-tip", children: [_jsx("span", { children: "Tip" }), " ", r.tip] }), _jsxs("p", { className: "hint", children: [r.source === "template" ? "Short version (no AI was used)." : "Made from what she watched; nothing was kept.", " Turn recaps off in \u2728 \u2192 \uD83C\uDF93 coach."] })] }));
}
