import { describe, expect, it } from "vitest";
import { AiReminder, IDLE_RESET_MS, REMIND_EVERY_MS } from "./aiReminder";
const MIN = 60_000;
describe("AI reminder", () => {
    it("fires after 3 hours of continuous use, then every 3 hours", () => {
        const r = new AiReminder(0);
        let fired = [];
        for (let t = MIN; t <= 7 * 60 * MIN; t += MIN) {
            r.activity(t);
            if (r.tick(t))
                fired.push(t);
        }
        expect(fired).toEqual([REMIND_EVERY_MS, 2 * REMIND_EVERY_MS]);
        fired = [];
    });
    it("doesn't fire before 3 hours", () => {
        const r = new AiReminder(0);
        for (let t = MIN; t < REMIND_EVERY_MS; t += MIN) {
            r.activity(t);
            expect(r.tick(t)).toBe(false);
        }
    });
    it("a long break starts the count again", () => {
        const r = new AiReminder(0);
        for (let t = MIN; t <= 2 * 60 * MIN; t += MIN) {
            r.activity(t);
            r.tick(t);
        }
        const back = 2 * 60 * MIN + IDLE_RESET_MS + MIN;
        r.activity(back);
        expect(r.tick(back + 61 * MIN)).toBe(false); // only ~1 h since coming back
        expect(r.minutes(back + 10 * MIN)).toBe(10);
    });
    it("stays quiet while nobody's there", () => {
        const r = new AiReminder(0);
        r.activity(MIN);
        expect(r.tick(REMIND_EVERY_MS + MIN)).toBe(false);
    });
});
