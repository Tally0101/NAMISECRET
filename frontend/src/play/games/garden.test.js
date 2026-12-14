import { describe, expect, it } from "vitest";
import { buyPlot, buySeed, harvest, MAX_PLOTS, minutesLeft, namiHelps, needsWater, newGarden, plant, plotCost, restore, ripe, STAGES, tick, water, weather } from "./garden";
const MIN = 60_000;
const never = () => 0.99; // no sparkle
// a sunny day (weather is fixed per date), so growth depends only on watering
let SUNNY = Date.UTC(2026, 11, 13, 12);
while (weather(SUNNY) !== "sunny")
    SUNNY += 24 * 60 * MIN;
let RAINY = Date.UTC(2026, 11, 13, 12);
while (weather(RAINY) !== "rainy")
    RAINY += 24 * 60 * MIN;
describe("Moonpatch Garden", () => {
    it("grows only while watered and asks for water each stage", () => {
        const g = newGarden(SUNNY);
        expect(plant(g, 0, "starberry", never)).toBe(true);
        expect(plant(g, 0, "starberry", never)).toBe(false); // plot taken
        expect(plant(g, 1, "moontulip", never)).toBe(false); // not unlocked yet
        tick(g, SUNNY + 10 * MIN);
        expect(g.plots[0].stage).toBe(0); // dry: waits, never dies
        expect(needsWater(g.plots[0])).toBe(true);
        expect(water(g, 0)).toBe(true);
        expect(water(g, 0)).toBe(false);
        tick(g, SUNNY + 11 * MIN + 1000);
        expect(g.plots[0].stage).toBe(1);
        expect(needsWater(g.plots[0])).toBe(true);
        for (let s = 1; s < STAGES; s++) {
            water(g, 0);
            tick(g, g.updated + MIN);
        }
        expect(ripe(g.plots[0])).toBe(true);
        expect(minutesLeft(g.plots[0])).toBeNull();
    });
    it("rain waters everything and a long absence ripens crops without harm", () => {
        const g = newGarden(RAINY);
        plant(g, 0, "starberry", never);
        const ripened = tick(g, RAINY + 30 * MIN);
        expect(ripened).toEqual([0]);
    });
    it("harvest pays petals, sparkly crops pay double, and petals buy seeds and plots", () => {
        const g = newGarden(SUNNY);
        plant(g, 0, "starberry", () => 0); // sparkly
        g.plots[0].stage = STAGES;
        expect(harvest(g, 0)).toMatchObject({ petals: 2, sparkle: true });
        expect(harvest(g, 0)).toBeNull();
        expect(g.harvested).toBe(1);
        expect(buySeed(g, "moontulip")).toBe(false); // 2 < 6
        g.petals = 6;
        expect(buySeed(g, "moontulip")).toBe(true);
        expect(g.unlocked).toContain("moontulip");
        expect(g.petals).toBe(0);
        g.petals = 1000;
        while (buyPlot(g)) { /* keep buying */ }
        expect(g.plots.length).toBe(MAX_PLOTS);
        expect(plotCost(4)).toBe(4);
    });
    it("Nami waters up to two dry plots once a day", () => {
        const g = newGarden(SUNNY);
        for (let i = 0; i < 3; i++)
            plant(g, i, "starberry", never);
        expect(namiHelps(g, SUNNY)).toEqual([0, 1]);
        expect(needsWater(g.plots[2])).toBe(true);
        expect(namiHelps(g, SUNNY + MIN)).toEqual([]); // already helped today
    });
    it("restores saved gardens safely", () => {
        const g = restore({ plots: [{ seed: "hack", stage: 99 }, { seed: "starberry", stage: 99, wet: 1 }, null, {}], petals: -5,
            unlocked: ["glowmelon", "nope"], updated: SUNNY + 10 * 24 * 60 * MIN }, SUNNY);
        expect(g.plots[0].seed).toBeNull();
        expect(g.plots[1]).toMatchObject({ seed: "starberry", stage: STAGES, wet: true });
        expect(g.petals).toBe(0);
        expect(g.unlocked).toEqual(["starberry", "glowmelon"]);
        expect(g.updated).toBe(SUNNY); // a future clock is ignored
        expect(restore("junk", SUNNY).plots.length).toBe(4);
    });
});
