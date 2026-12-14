import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Neon Rally on screen: Tally (left, W/S, arrow keys or mouse) vs Nami (right,
 * played by NamiAI). Fixed-step simulation at 120 Hz, drawn on a canvas in the
 * room's neon style. Game events go to the parent so Nami can react (face,
 * gestures, a line in a speech bubble) and so the backend knows the score.
 */
import { useEffect, useRef, useState } from "react";
import { Banter } from "./banter";
import { FIELD, NamiAI, newRally, PADDLE, BALL, stepRally, WIN_SCORE } from "./rally";
const DIFF_KEY = "nami.rallyDifficulty";
const STEP = 1 / 120;
export function RallyGame(props) {
    const canvas = useRef(null);
    const [difficulty, setDifficulty] = useState(() => localStorage.getItem(DIFF_KEY) || "normal");
    const [phase, setPhase] = useState("menu");
    const [score, setScore] = useState([0, 0]);
    const [bubble, setBubble] = useState(null);
    const game = useRef(null);
    const keys = useRef({ up: false, down: false, mouseY: null });
    const cb = useRef(props);
    cb.current = props;
    const phaseRef = useRef(phase);
    phaseRef.current = phase;
    const bubbleTimer = useRef(0);
    const startedAt = useRef(0);
    const show = (line) => {
        if (!line)
            return;
        setBubble(line);
        window.clearTimeout(bubbleTimer.current);
        bubbleTimer.current = window.setTimeout(() => setBubble(null), 3200);
    };
    const say = (r) => {
        if (!r)
            return;
        const said = cb.current.onReact(r);
        if (said instanceof Promise)
            void said.then(show);
        else
            show(r.line);
    };
    const start = () => {
        localStorage.setItem(DIFF_KEY, difficulty);
        const seed = (Date.now() & 0xffff) | 1;
        game.current = { s: newRally(seed), ai: new NamiAI(difficulty, seed + 1), banter: new Banter(seed + 2, difficulty) };
        setScore([0, 0]);
        setPhase("playing");
        startedAt.current = Date.now();
        cb.current.onScore([0, 0], difficulty);
        say(game.current.banter.start());
    };
    const quit = () => {
        const g = game.current;
        if (g && phaseRef.current !== "over" && phaseRef.current !== "menu")
            cb.current.onEnd({ winner: null, score: [g.s.score[0], g.s.score[1]], difficulty, quit: true, seconds: (Date.now() - startedAt.current) / 1000 });
        cb.current.onClose();
    };
    // input
    useEffect(() => {
        const down = (e, v) => {
            const tag = e.target?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT")
                return; // typing in chat
            const k = e.key.toLowerCase();
            if (k === "w" || k === "arrowup") {
                keys.current.up = v;
                keys.current.mouseY = null;
                e.preventDefault();
            }
            else if (k === "s" || k === "arrowdown") {
                keys.current.down = v;
                keys.current.mouseY = null;
                e.preventDefault();
            }
            else if (v && k === "escape") {
                e.stopPropagation();
                setPhase((p) => (p === "playing" ? "paused" : p === "paused" ? "playing" : p));
            }
            else if (v && (k === " " || k === "enter") && phaseRef.current !== "playing") {
                e.preventDefault();
                if (phaseRef.current === "paused")
                    setPhase("playing");
                else
                    start();
            }
        };
        const kd = (e) => down(e, true), ku = (e) => down(e, false);
        window.addEventListener("keydown", kd, true);
        window.addEventListener("keyup", ku, true);
        return () => { window.removeEventListener("keydown", kd, true); window.removeEventListener("keyup", ku, true); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [difficulty]);
    // simulation + drawing
    useEffect(() => {
        let raf = 0, last = performance.now(), acc = 0;
        const loop = (now) => {
            raf = requestAnimationFrame(loop);
            const g = game.current, c = canvas.current;
            if (!c)
                return;
            acc = Math.min(acc + (now - last) / 1000, 0.25);
            last = now;
            if (g && phaseRef.current === "playing") {
                while (acc >= STEP) {
                    acc -= STEP;
                    const k = keys.current;
                    const input = k.mouseY !== null ? { target: k.mouseY } : { dir: (k.down ? 1 : 0) - (k.up ? 1 : 0) };
                    const evs = stepRally(g.s, STEP, input, g.ai.target(g.s, STEP), g.ai.speed);
                    for (const e of evs)
                        handle(g, e);
                }
            }
            else
                acc = 0;
            draw(c, g?.s ?? null);
        };
        const handle = (g, e) => {
            say(g.banter.react(e));
            if (e.type === "point") {
                setScore(e.score);
                cb.current.onScore(e.score, g.ai.difficulty);
            }
            if (e.type === "game_over") {
                setPhase("over");
                cb.current.onEnd({ winner: e.winner === 0 ? "Tally" : "Nami", score: e.score, difficulty: g.ai.difficulty, quit: false, seconds: (Date.now() - startedAt.current) / 1000 });
            }
        };
        raf = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(raf);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const onMouse = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        keys.current.mouseY = ((e.clientY - r.top) / r.height) * FIELD.h;
    };
    return (_jsxs("div", { className: "game-panel", role: "dialog", "aria-label": "Neon Rally", children: [_jsxs("header", { children: [_jsx("span", { className: "game-title", children: "NEON RALLY" }), _jsxs("span", { className: "game-score", children: [_jsxs("b", { children: ["Tally ", score[0]] }), " \u00B7 ", _jsxs("b", { className: "nami", children: [score[1], " Nami"] })] }), _jsx("button", { className: "icon-btn", onClick: quit, "aria-label": "Close game", children: "\u2715" })] }), _jsxs("div", { className: "game-stage", children: [_jsx("canvas", { ref: canvas, width: 960, height: 600, onMouseMove: onMouse, onMouseLeave: () => { keys.current.mouseY = null; } }), bubble && _jsx("div", { className: "game-bubble", children: bubble }), phase !== "playing" && (_jsxs("div", { className: "game-menu", children: [phase === "over" && _jsxs("p", { className: "game-result", children: [score[0] > score[1] ? "You win!" : "Nami wins!", " ", score[0], " \u2013 ", score[1]] }), phase === "paused" && _jsx("p", { className: "game-result", children: "Paused" }), phase !== "paused" && (_jsxs("label", { children: ["Nami plays", _jsxs("select", { value: difficulty, onChange: (e) => setDifficulty(e.target.value), children: [_jsx("option", { value: "easy", children: "easy" }), _jsx("option", { value: "normal", children: "normal" }), _jsx("option", { value: "hard", children: "hard" })] })] })), _jsx("button", { className: "pill-btn", onClick: () => (phase === "paused" ? setPhase("playing") : start()), children: phase === "paused" ? "resume" : phase === "over" ? "rematch" : "start" }), _jsxs("p", { className: "hint", children: ["First to ", WIN_SCORE, ". Move with W/S, the arrow keys or your mouse. Esc pauses."] })] }))] })] }));
}
function draw(c, s) {
    const g = c.getContext("2d");
    const sx = c.width / FIELD.w, sy = c.height / FIELD.h;
    g.fillStyle = "#12081f";
    g.fillRect(0, 0, c.width, c.height);
    // grid floor
    g.strokeStyle = "rgba(155,92,255,0.12)";
    g.lineWidth = 1;
    for (let x = 0; x <= FIELD.w; x += 10) {
        g.beginPath();
        g.moveTo(x * sx, 0);
        g.lineTo(x * sx, c.height);
        g.stroke();
    }
    for (let y = 0; y <= FIELD.h; y += 10) {
        g.beginPath();
        g.moveTo(0, y * sy);
        g.lineTo(c.width, y * sy);
        g.stroke();
    }
    // centre line
    g.setLineDash([10, 12]);
    g.strokeStyle = "rgba(255,255,255,0.25)";
    g.beginPath();
    g.moveTo(c.width / 2, 0);
    g.lineTo(c.width / 2, c.height);
    g.stroke();
    g.setLineDash([]);
    const st = s ?? newRally(1);
    const glowRect = (x, y, w, h, color) => {
        g.save();
        g.shadowColor = color;
        g.shadowBlur = 24;
        g.fillStyle = color;
        g.fillRect(x, y, w, h);
        g.shadowBlur = 0;
        g.fillStyle = "rgba(255,255,255,0.85)";
        g.fillRect(x + w * 0.3, y + 2, w * 0.4, h - 4);
        g.restore();
    };
    const ph = PADDLE.h * sy, pw = PADDLE.w * sx;
    glowRect(PADDLE.inset * sx - pw / 2, st.paddles[0] * sy - ph / 2, pw, ph, "#7df9ff");
    glowRect((FIELD.w - PADDLE.inset) * sx - pw / 2, st.paddles[1] * sy - ph / 2, pw, ph, "#ff4fd8");
    if (s && s.serveIn <= 0) {
        const b = s.ball, r = (BALL.size / 2) * sx;
        g.save();
        g.shadowColor = "#ffe6a8";
        g.shadowBlur = 20;
        g.fillStyle = "#fff6e0";
        g.beginPath();
        g.arc(b.x * sx, b.y * sy, r, 0, Math.PI * 2);
        g.fill();
        g.restore();
    }
    else if (s && !s.over) {
        g.fillStyle = "rgba(255,255,255,0.7)";
        g.font = "bold 28px monospace";
        g.textAlign = "center";
        g.fillText(s.serveTo === 1 ? "→" : "←", c.width / 2, c.height / 2 + 10);
    }
}
