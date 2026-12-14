import { describe, expect, it } from "vitest";
import { routineMove } from "./routine";
const reading = { start: "20:00", end: "23:30", activity: "reading", label: "reading", places: ["couch", "bed"], seats: ["couch", "bed"] };
const gaming = { start: "12:30", end: "18:00", activity: "gaming", label: "gaming", places: ["desk"], seats: ["chair"] };
const stretch = { start: "07:30", end: "10:00", activity: "stretching", label: "stretching", places: ["window", "center"], seats: [] };
const neon = { places: ["center", "desk", "bed", "window", "tv", "shelves"], seats: ["chair", "bed"] };
describe("routineMove", () => {
    it("uses the first seat the room has", () => {
        expect(routineMove(reading, { location: "center", sitting: null, ...neon })).toEqual({ type: "sit", target: "bed" });
        expect(routineMove(reading, { location: "center", sitting: null, places: ["center", "couch"], seats: ["couch"] }))
            .toEqual({ type: "sit", target: "couch" });
        expect(routineMove(gaming, { location: "desk", sitting: "chair", ...neon })).toBeNull();
    });
    it("stands up before walking, then walks", () => {
        expect(routineMove(stretch, { location: "bed", sitting: "bed", ...neon })).toEqual({ type: "stand", target: "none" });
        expect(routineMove(stretch, { location: "bed", sitting: null, ...neon })).toEqual({ type: "walk_to", target: "window" });
        expect(routineMove(stretch, { location: "window", sitting: null, ...neon })).toBeNull();
    });
    it("stays put when the room has nothing that fits", () => {
        expect(routineMove(gaming, { location: "center", sitting: null, places: ["center"], seats: [] })).toBeNull();
        expect(routineMove(gaming, { location: "center", sitting: null, places: null, seats: null })).toBeNull();
    });
});
