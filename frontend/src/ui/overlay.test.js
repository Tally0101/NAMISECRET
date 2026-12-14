import { describe, expect, it } from "vitest";
import { bubbleMs, bubbleText, OVERLAY_FPS, OVERLAY_SIZES } from "./overlay";
describe("game overlay", () => {
    it("keeps short lines up a few seconds and long lines longer, within limits", () => {
        expect(bubbleMs("hi")).toBe(4000);
        expect(bubbleMs("x".repeat(100))).toBeGreaterThan(bubbleMs("x".repeat(20)));
        expect(bubbleMs("x".repeat(1000))).toBe(12000);
    });
    it("cuts long lines on a word and adds an ellipsis", () => {
        expect(bubbleText("  nice   shot!  ")).toBe("nice shot!");
        const long = "that boss is way too tanky, you should really try the fire materia first and then heal up before ".repeat(3);
        const out = bubbleText(long, 60);
        expect(out.length).toBeLessThanOrEqual(61);
        expect(out.endsWith("…")).toBe(true);
        expect(out).not.toMatch(/\s…$/);
    });
    it("sizes are portrait and get bigger, and the frame cap is light", () => {
        const sizes = [OVERLAY_SIZES.small, OVERLAY_SIZES.medium, OVERLAY_SIZES.large];
        for (const [w, h] of sizes)
            expect(h).toBeGreaterThan(w);
        expect(sizes[0][0]).toBeLessThan(sizes[1][0]);
        expect(sizes[1][0]).toBeLessThan(sizes[2][0]);
        expect(OVERLAY_FPS).toBeLessThanOrEqual(30);
    });
});
