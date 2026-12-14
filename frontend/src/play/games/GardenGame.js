import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** Moonpatch Garden: a little original farming game you and Nami tend together (logic in garden.ts). */
import { useEffect, useRef, useState } from "react";
import { playBus } from "../bus";
import { react } from "../playApi";
import { buyPlot, buySeed, harvest, minutesLeft, namiHelps, needsWater, newGarden, plant, plotCost, plotIcon, restore, ripe, SEED_ORDER, SEEDS, tick, water, weather, MAX_PLOTS } from "./garden";
const KEY = "nami.garden";
function load(now) {
    try {
        return restore(JSON.parse(localStorage.getItem(KEY) || "null"), now);
    }
    catch {
        return newGarden(now);
    }
}
function save(g) {
    try {
        localStorage.setItem(KEY, JSON.stringify(g));
    }
    catch { /* storage full / private mode */ }
}
export function GardenGame(props) {
    const { nami } = props;
    const g = useRef(load(Date.now()));
    const [, rerender] = useState(0);
    const [seed, setSeed] = useState("starberry");
    const [bubble, setBubble] = useState(null);
    const opened = useRef(Date.now());
    const picked = useRef(0);
    const refresh = () => { save(g.current); rerender((x) => x + 1); };
    useEffect(() => {
        const now = Date.now();
        const ripened = tick(g.current, now);
        const helped = namiHelps(g.current, now);
        if (helped.length) {
            const names = [...new Set(helped.map((i) => SEEDS[g.current.plots[i].seed].name.toLowerCase()))].join(" and ");
            setBubble(`I watered the ${names} for you~ They were thirsty.`);
            nami.express({ emotion: "happy", intensity: 0.6, gesture: "wave" });
        }
        else if (ripened.length || g.current.plots.some(ripe)) {
            setBubble("Ooh, something's ripe! Go pick it!");
            nami.express({ emotion: "excited", intensity: 0.6, gesture: "cheer" });
        }
        else if (!g.current.plots.some((p) => p.seed)) {
            setBubble(weather(now) === "rainy" ? "Rainy day! Perfect for planting. The sky waters for us." : "Our little garden! Plant something and keep it watered.");
        }
        refresh();
        const id = window.setInterval(() => {
            const r = tick(g.current, Date.now());
            if (r.length) {
                setBubble(`${SEEDS[g.current.plots[r[0]].seed].icon} Ready to pick!`);
                nami.express({ emotion: "excited", intensity: 0.5, gesture: "nod" });
            }
            refresh();
        }, 5000);
        return () => {
            window.clearInterval(id);
            save(g.current);
            if (picked.current)
                playBus.emit({ type: "game", game: "garden", result: "finished", seconds: (Date.now() - opened.current) / 1000 });
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const click = (i) => {
        const G = g.current;
        tick(G, Date.now());
        const p = G.plots[i];
        if (!p.seed) {
            if (plant(G, i, seed, Math.random))
                setBubble(weather(Date.now()) === "rainy" ? "Planted! The rain's got it." : "Planted! Now some water.");
        }
        else if (ripe(p)) {
            const r = harvest(G, i);
            if (r) {
                picked.current++;
                const detail = `Tally picked ${r.seed.name.toLowerCase()} in your shared garden${r.sparkle ? ", a rare SPARKLY one worth double" : ""}; +${r.petals} petals, ${G.harvested} crops so far`;
                if (r.sparkle || picked.current === 1) {
                    void react(nami, "garden", r.sparkle ? "sparkly harvest" : "harvest", detail, r.sparkle ? "It's SPARKLING! That's the best one we've grown!" : `${r.seed.icon} Look at that! We grew that together.`, { emotion: "excited", intensity: r.sparkle ? 0.9 : 0.6, gesture: "cheer" }, { important: true }).then(setBubble);
                }
                else
                    setBubble(`+${r.petals} 🌸`);
            }
        }
        else if (needsWater(p)) {
            water(G, i);
            setBubble(null);
        }
        else {
            setBubble(`Still growing… about ${minutesLeft(p)} min.`);
        }
        tick(G, Date.now()); // rain waters a fresh seedling at once
        refresh();
    };
    const G = g.current;
    const next = SEED_ORDER.find((s) => !G.unlocked.includes(s));
    const rainy = weather(Date.now()) === "rainy";
    return (_jsxs("div", { className: "game-panel play-game", role: "dialog", "aria-label": "Moonpatch Garden", children: [_jsxs("header", { children: [_jsx("span", { className: "game-title", children: "MOONPATCH GARDEN" }), _jsxs("span", { className: "game-score", title: `${rainy ? "Rainy" : "Sunny"} today · ${G.harvested} picked so far`, children: [rainy ? "🌧" : "☀", " ", _jsx("b", { children: G.petals }), " \uD83C\uDF38"] }), _jsx("button", { className: "icon-btn", onClick: props.onClose, "aria-label": "Close game", children: "\u2715" })] }), _jsxs("div", { className: "play-body", children: [bubble && _jsx("div", { className: "game-bubble static", children: bubble }), _jsx("div", { className: "garden-seeds", children: G.unlocked.map((s) => (_jsxs("button", { className: `pill-btn small ${seed === s ? "" : "ghost"}`, onClick: () => setSeed(s), title: `${SEEDS[s].stageMin * 3} min to grow (if watered), ${SEEDS[s].petals} 🌸`, children: [SEEDS[s].icon, " ", SEEDS[s].name] }, s))) }), _jsx("div", { className: `garden-grid n${G.plots.length}`, children: G.plots.map((p, i) => {
                            const state = !p.seed ? "empty" : ripe(p) ? "ripe" : needsWater(p) ? "dry" : "wet";
                            const label = !p.seed ? `plant ${SEEDS[seed].name}` : ripe(p) ? "pick" : needsWater(p) ? "water" : `${minutesLeft(p)} min`;
                            return (_jsxs("button", { className: `garden-plot ${state} ${p.sparkle && ripe(p) ? "sparkle" : ""}`, onClick: () => click(i), "aria-label": `plot ${i + 1}: ${label}`, children: [_jsx("span", { className: "plot-icon", children: plotIcon(p) }), _jsx("small", { children: label === "water" ? "💧 water" : label })] }, i));
                        }) }), _jsxs("div", { className: "card-row", children: [next && _jsxs("button", { className: "pill-btn small", disabled: G.petals < SEEDS[next].unlock, onClick: () => { buySeed(G, next); setSeed(next); refresh(); }, children: ["buy ", SEEDS[next].icon, " ", SEEDS[next].name, " \u00B7 ", SEEDS[next].unlock, " \uD83C\uDF38"] }), G.plots.length < MAX_PLOTS && _jsxs("button", { className: "pill-btn small ghost", disabled: G.petals < plotCost(G.plots.length), onClick: () => { buyPlot(G); refresh(); }, children: ["new plot \u00B7 ", plotCost(G.plots.length), " \uD83C\uDF38"] })] }), _jsx("p", { className: "hint", children: "Crops grow in real time while watered, even with this closed. Dry crops just wait; nothing ever dies. Nami waters a little when you drop by." })] })] }));
}
