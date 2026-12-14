import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Neon Beat on screen: 4 lanes, D F J K. A generated synth tune plays through WebAudio and the
 * game clock follows the audio clock, so notes stay on the beat. Nami "plays" the same chart
 * and you compare scores at the end.
 */
import { useEffect, useRef, useState } from "react";
import { playBus } from "../bus";
import { react } from "../playApi";
import { accuracy, KEYS, LANES, makeSong, namiPlays, newScore, press, sweep } from "./rhythm";
const COLORS = ["#ff4fd8", "#7df9ff", "#b8ff5c", "#ffd36e"];
const FALL_MS = 1600; // how long a note takes to fall to the hit line
function scheduleTune(ctx, song, at) {
    const beat = 60 / song.bpm;
    const out = ctx.createGain();
    out.gain.value = 0.18;
    out.connect(ctx.destination);
    const lead = 2;
    song.melody.forEach((deg, i) => {
        const t = at + lead + i * beat;
        // kick on every beat
        const k = ctx.createOscillator(), kg = ctx.createGain();
        k.frequency.setValueAtTime(120, t);
        k.frequency.exponentialRampToValueAtTime(40, t + 0.12);
        kg.gain.setValueAtTime(0.9, t);
        kg.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        k.connect(kg).connect(out);
        k.start(t);
        k.stop(t + 0.16);
        // pluck melody
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "triangle";
        o.frequency.value = 440 * Math.pow(2, (deg - 9) / 12);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t + beat * 0.9);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + beat);
    });
    return out;
}
export function RhythmGame(props) {
    const { nami } = props;
    const canvas = useRef(null);
    const [level, setLevel] = useState("normal");
    const [phase, setPhase] = useState("menu");
    const [score, setScore] = useState(newScore());
    const [hers, setHers] = useState(null);
    const [bubble, setBubble] = useState(null);
    const game = useRef(null);
    const raf = useRef(0);
    const now = () => { const g = game.current; return (g.ctx.currentTime - g.t0) * 1000; };
    const stopAudio = () => {
        const g = game.current;
        if (g) {
            try {
                g.out.disconnect();
            }
            catch { /* gone */ }
            void g.ctx.close().catch(() => { });
        }
    };
    const start = () => {
        stopAudio();
        const seed = (Date.now() & 0xfffff) | 1;
        const song = makeSong(seed, level);
        const ctx = new AudioContext();
        const t0 = ctx.currentTime + 0.1;
        const out = scheduleTune(ctx, song, t0);
        game.current = { song, score: newScore(), ctx, t0, flash: [0, 0, 0, 0], level, seed, out };
        setScore(newScore());
        setHers(null);
        setPhase("playing");
        setBubble("Ready? Follow the beat!");
        nami.express({ emotion: "excited", intensity: 0.6, gesture: "cheer" });
    };
    const finish = async () => {
        const g = game.current;
        const her = namiPlays(g.song, g.level, g.seed);
        setHers(her);
        setPhase("over");
        const res = g.score.score > her.score ? "win" : g.score.score < her.score ? "loss" : "draw";
        playBus.emit({ type: "game", game: "rhythm", result: res, seconds: g.song.lengthMs / 1000 });
        const detail = `rhythm song over on ${g.level}: Tally ${Math.round(g.score.score)} points (${Math.round(accuracy(g.score) * 100)}%, best combo ${g.score.best}), you ${Math.round(her.score)} points`;
        setBubble(await react(nami, "rhythm", "song over", detail, res === "win" ? "Okay, you've got rhythm. I'm impressed!" : res === "loss" ? "Hehe, I'm the rhythm queen!" : "Exactly the same score?!", res === "loss" ? { emotion: "smug", intensity: 0.7, gesture: "cheer" } : { emotion: "happy", intensity: 0.7, gesture: "laugh" }, { important: true }));
    };
    // draw + game loop
    useEffect(() => {
        if (phase !== "playing")
            return;
        const loop = () => {
            const g = game.current, c = canvas.current;
            if (!g || !c)
                return;
            const t = now();
            const missed = sweep(g.song, g.score, t);
            if (missed && g.score.miss % 8 === 0)
                nami.express({ emotion: "playful", intensity: 0.4, gesture: "smirk" });
            draw(c, g.song, t, g.flash);
            setScore({ ...g.score });
            if (t > g.song.lengthMs) {
                void finish();
                return;
            }
            raf.current = requestAnimationFrame(loop);
        };
        raf.current = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(raf.current);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase]);
    useEffect(() => {
        const onKey = (e) => {
            const tag = e.target?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.repeat)
                return;
            const lane = KEYS.indexOf(e.key.toLowerCase());
            const g = game.current;
            if (lane < 0 || !g || phase !== "playing")
                return;
            e.preventDefault();
            g.flash[lane] = performance.now();
            const hit = press(g.song, g.score, lane, now());
            if (hit && g.score.combo > 0 && g.score.combo % 25 === 0) {
                setBubble(`${g.score.combo} combo!`);
                nami.express({ emotion: "excited", intensity: 0.7, gesture: "cheer" });
                if (g.score.combo === 50)
                    playBus.emit({ type: "moment", game: "rhythm", kind: "combo", detail: "50 combo" });
            }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    });
    useEffect(() => () => { cancelAnimationFrame(raf.current); stopAudio(); }, []);
    return (_jsxs("div", { className: "game-panel play-game", role: "dialog", "aria-label": "Neon Beat", children: [_jsxs("header", { children: [_jsx("span", { className: "game-title", children: "NEON BEAT" }), _jsxs("span", { className: "game-score", children: [_jsx("b", { children: Math.round(score.score) }), " \u00B7 combo ", score.combo, " \u00B7 ", Math.round(accuracy(score) * 100), "%"] }), _jsx("button", { className: "icon-btn", onClick: () => { stopAudio(); props.onClose(); }, "aria-label": "Close game", children: "\u2715" })] }), _jsxs("div", { className: "game-stage", children: [_jsx("canvas", { ref: canvas, width: 480, height: 560 }), bubble && _jsx("div", { className: "game-bubble", children: bubble }), phase !== "playing" && (_jsxs("div", { className: "game-menu", children: [phase === "over" && hers && (_jsxs("p", { className: "game-result", children: [score.score > hers.score ? "You win!" : score.score < hers.score ? "Nami wins!" : "Tie!", " ", Math.round(score.score), " \u2013 ", Math.round(hers.score)] })), _jsxs("label", { children: ["Song level", _jsxs("select", { value: level, onChange: (e) => setLevel(e.target.value), children: [_jsx("option", { value: "easy", children: "easy" }), _jsx("option", { value: "normal", children: "normal" }), _jsx("option", { value: "hard", children: "hard" })] })] }), _jsx("button", { className: "pill-btn", onClick: start, children: phase === "over" ? "play again" : "start" }), _jsx("p", { className: "hint", children: "Press D F J K when a note reaches the line. Each song is new (made from a seed)." })] }))] })] }));
}
function draw(c, song, t, flash) {
    const g = c.getContext("2d");
    const W = c.width, H = c.height, lw = W / LANES, hitY = H - 70;
    g.fillStyle = "#12081f";
    g.fillRect(0, 0, W, H);
    const pnow = performance.now();
    for (let l = 0; l < LANES; l++) {
        g.fillStyle = l % 2 ? "rgba(155,92,255,0.07)" : "rgba(155,92,255,0.12)";
        g.fillRect(l * lw, 0, lw, H);
        const lit = Math.max(0, 1 - (pnow - flash[l]) / 160);
        if (lit) {
            g.fillStyle = `${COLORS[l]}${Math.round(lit * 80).toString(16).padStart(2, "0")}`;
            g.fillRect(l * lw, hitY - 30, lw, 60);
        }
        g.fillStyle = "rgba(255,255,255,0.6)";
        g.font = "bold 18px monospace";
        g.textAlign = "center";
        g.fillText(KEYS[l].toUpperCase(), l * lw + lw / 2, H - 22);
    }
    g.strokeStyle = "rgba(255,255,255,0.8)";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, hitY);
    g.lineTo(W, hitY);
    g.stroke();
    for (const n of song.notes) {
        const dt = n.t - t;
        if (dt > FALL_MS || (n.hit && n.hit !== "miss") || dt < -250)
            continue;
        const y = hitY - (dt / FALL_MS) * hitY;
        g.save();
        g.shadowColor = COLORS[n.lane];
        g.shadowBlur = 16;
        g.fillStyle = n.hit === "miss" ? "rgba(120,120,120,0.6)" : COLORS[n.lane];
        g.fillRect(n.lane * lw + 10, y - 9, lw - 20, 18);
        g.restore();
    }
}
