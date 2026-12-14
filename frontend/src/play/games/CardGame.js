import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** Neon Eights against Nami: match the colour or the number; 8s are wild. Just for fun. */
import { useRef, useState } from "react";
import { playBus } from "../bus";
import { react } from "../playApi";
import { canPlay, draw, label, namiTurn, newEights, pass, play, playable, SUITS, top } from "./cards";
const HEX = { pink: "#ff4fd8", cyan: "#7df9ff", lime: "#b8ff5c", gold: "#ffd36e" };
function CardFace(p) {
    return (_jsxs("button", { className: `card ${p.big ? "big" : ""} ${p.dim ? "dim" : ""}`, style: { borderColor: HEX[p.c.suit], color: HEX[p.c.suit] }, onClick: p.onClick, disabled: !p.onClick, "aria-label": `${p.c.suit} ${label(p.c)}`, children: [label(p.c), _jsx("small", { children: p.c.rank === 8 ? "wild" : p.c.suit })] }));
}
export function CardGame(props) {
    const { nami } = props;
    const [s, setS] = useState(null);
    const [, rerender] = useState(0);
    const [picking, setPicking] = useState(null);
    const [bubble, setBubble] = useState(null);
    const startedAt = useRef(0);
    const refresh = () => rerender((x) => x + 1);
    const start = () => {
        setS(newEights((Date.now() & 0xfffff) | 1));
        startedAt.current = Date.now();
        setBubble("Neon Eights! Match the colour or the number. Eights are wild.");
        nami.express({ emotion: "playful", intensity: 0.6, gesture: "smirk" });
    };
    const end = async (st) => {
        const res = st.winner === 0 ? "win" : "loss";
        playBus.emit({ type: "game", game: "cards", result: res, seconds: (Date.now() - startedAt.current) / 1000 });
        setBubble(await react(nami, "cards", "game over", `${res === "win" ? "Tally" : "you"} won Neon Eights; the other still had ${st.hands[res === "win" ? 1 : 0].length} cards`, res === "win" ? "Noooo, I had a plan!" : "Read 'em and weep!", res === "win" ? { emotion: "frustrated", intensity: 0.5, gesture: "facepalm" } : { emotion: "smug", intensity: 0.7, gesture: "cheer" }, { important: true }));
    };
    const herTurn = (st) => {
        window.setTimeout(() => {
            if (st.winner !== null || st.turn !== 1)
                return;
            const m = namiTurn(st);
            if (m.played?.rank === 8) {
                setBubble(`Eight! Colour is now ${m.suit}.`);
                nami.express({ emotion: "smug", intensity: 0.6, gesture: "smirk" });
            }
            else if (!m.played) {
                setBubble(m.drew ? "Ugh, nothing. I'll pass." : "Pass.");
                nami.express({ emotion: "annoyed", intensity: 0.4, gesture: "eye_roll" });
            }
            else if (st.hands[1].length === 1) {
                setBubble("Last card~");
                nami.express({ emotion: "excited", intensity: 0.7, gesture: "cheer" });
            }
            refresh();
            if (st.winner !== null)
                void end(st);
        }, 900);
    };
    const mine = (c) => {
        if (!s || s.turn !== 0 || s.winner !== null || !canPlay(s, c))
            return;
        if (c.rank === 8) {
            setPicking(c);
            return;
        }
        play(s, 0, c);
        afterMine();
    };
    const afterMine = () => {
        if (!s)
            return;
        refresh();
        if (s.winner !== null) {
            void end(s);
            return;
        }
        if (s.hands[0].length === 1)
            setBubble("Wait, you're on your last card?!");
        herTurn(s);
    };
    const choose = (suit) => {
        if (!s || !picking)
            return;
        play(s, 0, picking, suit);
        setPicking(null);
        afterMine();
    };
    const drawOne = () => {
        if (!s)
            return;
        draw(s, 0);
        refresh();
    };
    const passTurn = () => {
        if (!s || !pass(s, 0))
            return;
        refresh();
        herTurn(s);
    };
    const canAct = s && s.turn === 0 && s.winner === null;
    return (_jsxs("div", { className: "game-panel play-game", role: "dialog", "aria-label": "Neon Eights", children: [_jsxs("header", { children: [_jsx("span", { className: "game-title", children: "NEON EIGHTS" }), s && _jsxs("span", { className: "game-score", children: ["Nami has ", _jsx("b", { className: "nami", children: s.hands[1].length }), " cards \u00B7 deck ", s.deck.length] }), _jsx("button", { className: "icon-btn", onClick: props.onClose, "aria-label": "Close game", children: "\u2715" })] }), _jsxs("div", { className: "play-body", children: [bubble && _jsx("div", { className: "game-bubble static", children: bubble }), !s ? (_jsxs("div", { className: "play-menu", children: [_jsx("button", { className: "pill-btn", onClick: start, children: "deal" }), _jsx("p", { className: "hint", children: "Get rid of all your cards first. Match the colour or the number; an 8 is wild and lets you pick the colour." })] })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: "card-row nami-hand", children: s.hands[1].map((_, i) => _jsx("span", { className: "card back" }, i)) }), _jsxs("div", { className: "card-table", children: [_jsx(CardFace, { c: top(s), big: true }), _jsx("span", { className: "suit-dot", style: { background: HEX[s.suit] }, title: `colour to match: ${s.suit}` }), _jsx("span", { className: "hint", children: s.winner === 0 ? "You win!" : s.winner === 1 ? "Nami wins!" : s.turn === 0 ? "Your turn" : "Nami is thinking…" })] }), picking ? (_jsx("div", { className: "card-row", children: SUITS.map((x) => _jsx("button", { className: "pill-btn small", style: { borderColor: HEX[x], color: HEX[x] }, onClick: () => choose(x), children: x }, x)) })) : (_jsx("div", { className: "card-row", children: s.hands[0].map((c, i) => _jsx(CardFace, { c: c, dim: !canAct || !canPlay(s, c), onClick: canAct && canPlay(s, c) ? () => mine(c) : undefined }, `${c.suit}${c.rank}${i}`)) })), _jsxs("div", { className: "card-row", children: [canAct && !playable(s, 0).length && !s.drewThisTurn && _jsx("button", { className: "pill-btn small", onClick: drawOne, children: "draw a card" }), canAct && s.drewThisTurn && _jsx("button", { className: "pill-btn small ghost", onClick: passTurn, children: "pass" }), s.winner !== null && _jsx("button", { className: "pill-btn", onClick: start, children: "deal again" })] })] }))] })] }));
}
