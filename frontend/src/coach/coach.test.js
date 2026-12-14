import { describe, expect, it } from "vitest";
import { recapText } from "./coachApi";
describe("recapText", () => {
    it("puts both wins and the tip on one line", () => {
        const t = recapText({ wins: ["Great dodging", "Smart healing"], tip: "Try the left path", line: "gg!", game: "Neon Arena", source: "model" });
        expect(t).toContain("Neon Arena");
        expect(t).toContain("Great dodging");
        expect(t).toContain("Smart healing");
        expect(t).toContain("Tip: Try the left path");
    });
});
