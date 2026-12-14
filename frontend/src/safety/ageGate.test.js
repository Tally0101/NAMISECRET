import { describe, expect, it } from "vitest";
import { canSubmit, MONTHS, yearOptions } from "./ageGate";
describe("age gate", () => {
    it("offers every year without a preselected answer", () => {
        const ys = yearOptions(new Date(2026, 11, 14));
        expect(ys[0]).toBe(2026);
        expect(ys).toContain(2008);
        expect(ys).toContain(2015); // young years are offered too: no hint of the right answer
        expect(ys.length).toBe(101);
        expect(MONTHS).toHaveLength(12);
    });
    it("needs both a month and a year", () => {
        expect(canSubmit("", "")).toBe(false);
        expect(canSubmit("3", "")).toBe(false);
        expect(canSubmit("", "1999")).toBe(false);
        expect(canSubmit("12", "1999")).toBe(true);
        expect(canSubmit("13", "1999")).toBe(false);
    });
});
