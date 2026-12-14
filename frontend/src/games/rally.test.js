import { describe, expect, it } from "vitest";
import { FIELD, NamiAI, newRally, PADDLE, predictY, rng, stepRally, WIN_SCORE } from "./rally";
/** A stand-in human: reads the ball once it's past the middle, aims with some error. */
function playGame(diff, seed) {
    const s = newRally(seed);
    const ai = new NamiAI(diff, seed + 1);
    const r = rng(seed + 99);
    const events = [];
    const dt = 1 / 120;
    let err = 0, coming = false;
    for (let i = 0; i < 120 * 60 * 15 && !s.over; i++) {
        const now = s.serveIn <= 0 && s.ball.vx < 0;
        if (now && !coming)
            err = (r() + r() + r() - 1.5) * 2 * 6;
        coming = now;
        const want = now && s.ball.x < FIELD.w * 0.6 ? (predictY(s, PADDLE.inset) ?? 50) + err : s.paddles[0];
        const dir = want > s.paddles[0] + 1 ? 1 : want < s.paddles[0] - 1 ? -1 : 0;
        events.push(...stepRally(s, dt, { dir }, ai.target(s, dt), ai.speed));
    }
    return { s, events };
}
describe("Neon Rally", () => {
    it("plays to the win score and reports it", () => {
        const { s, events } = playGame("normal", 3);
        expect(s.over).toBe(true);
        expect(Math.max(...s.score)).toBe(WIN_SCORE);
        const over = events.find((e) => e.type === "game_over");
        expect(over).toBeTruthy();
        expect(events.filter((e) => e.type === "point").length).toBe(s.score[0] + s.score[1]);
    });
    it("is deterministic for a seed", () => {
        expect(playGame("normal", 11).s.score).toEqual(playGame("normal", 11).s.score);
    });
    it("harder Nami wins more", () => {
        const wins = (d) => [1, 2, 3, 4, 5, 6].filter((seed) => playGame(d, seed).s.winner === 1).length;
        expect(wins("hard")).toBeGreaterThanOrEqual(wins("easy"));
        expect(wins("hard")).toBeGreaterThan(0);
    });
    it("predicts the ball through wall bounces", () => {
        const s = newRally(1);
        s.serveIn = 0;
        s.ball = { x: 80, y: 90, vx: 50, vy: 50 };
        const y = predictY(s, FIELD.w - PADDLE.inset);
        // simulate the ball alone to the same x
        const b = { ...s.ball };
        while (b.x < FIELD.w - PADDLE.inset) {
            b.x += b.vx / 1000;
            b.y += b.vy / 1000;
            if (b.y > FIELD.h - 1.25) {
                b.y = FIELD.h - 1.25;
                b.vy = -Math.abs(b.vy);
            }
            if (b.y < 1.25) {
                b.y = 1.25;
                b.vy = Math.abs(b.vy);
            }
        }
        expect(y).toBeCloseTo(b.y, 0);
        s.ball.vx = -50;
        expect(predictY(s, FIELD.w - PADDLE.inset)).toBeNull();
    });
});
