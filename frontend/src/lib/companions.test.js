import { describe, expect, it } from "vitest";
import { applyArchetype, blankCompanion, formOf, parseInterests, sliderWords } from "./companions";
describe("companion helpers", () => {
    it("applies a personality type's slider preset and keeps the rest", () => {
        const f = { ...blankCompanion(["energy", "sass", "humor"]), name: "Rin" };
        const types = { tsundere: { label: "Tsundere", blurb: "", sliders: { sass: 85, energy: 65 } }, none: { label: "None", blurb: "", sliders: {} } };
        const t = applyArchetype(f, "tsundere", types);
        expect(t.archetype).toBe("tsundere");
        expect(t.sliders).toEqual({ energy: 65, sass: 85, humor: 50 });
        expect(applyArchetype(t, "none", types).sliders).toEqual(t.sliders);
    });
    it("describes slider values like the backend", () => {
        expect(sliderWords(10, ["shy", "bold"])).toBe("very shy");
        expect(sliderWords(30, ["shy", "bold"])).toBe("fairly shy");
        expect(sliderWords(50, ["shy", "bold"])).toBe("between shy and bold");
        expect(sliderWords(70, ["shy", "bold"])).toBe("fairly bold");
        expect(sliderWords(95, ["shy", "bold"])).toBe("very bold");
    });
    it("parses interests: trims, dedupes, caps", () => {
        expect(parseInterests("rhythm games, tea,  , Tea\nhorror")).toEqual(["rhythm games", "tea", "horror"]);
        expect(parseInterests(Array.from({ length: 20 }, (_, i) => `i${i}`).join(","))).toHaveLength(12);
        expect(parseInterests("x".repeat(60))[0]).toHaveLength(40);
    });
    it("starts every slider in the middle and strips server fields", () => {
        const f = blankCompanion(["energy", "sass"]);
        expect(f.sliders).toEqual({ energy: 50, sass: 50 });
        const c = { ...f, name: "Kiri", id: "abc123", avatar: null, avatar_license: null, has_avatar: false, created_at: 1, updated_at: 2 };
        expect(formOf(c)).toEqual({ ...f, name: "Kiri" });
    });
});
