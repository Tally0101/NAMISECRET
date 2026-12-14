/**
 * Neon Rally: an original paddle-and-ball versus game. Tally is player 1 (left),
 * Nami is player 2 (right). Pure, deterministic logic (no DOM, seeded RNG) so it
 * is unit-testable and Nami's play never depends on the chat model: her side is
 * a small local policy (NamiAI) with honest limits (reaction time, aim error,
 * top speed), so she can genuinely win or lose.
 */
export const FIELD = { w: 160, h: 100 };
export const PADDLE = { w: 2.5, h: 20, inset: 6 };
export const BALL = { size: 2.5, start: 72, gain: 1.08, max: 200 };
export const WIN_SCORE = 7;
const PLAYER_SPEED = 120; // keyboard paddle speed (units/s)
const MOUSE_SPEED = 240; // mouse target follow cap
const SERVE_DELAY = 1.0; // seconds before each serve
/** Small deterministic PRNG (mulberry32). */
export function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
export function newRally(seed = 1) {
    return {
        ball: { x: FIELD.w / 2, y: FIELD.h / 2, vx: 0, vy: 0 },
        paddles: [FIELD.h / 2, FIELD.h / 2],
        score: [0, 0],
        hits: 0,
        serveIn: SERVE_DELAY * 1.5,
        serveTo: seed % 2 ? 1 : 0,
        over: false,
        winner: null,
        seed,
    };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clampPaddle = (y) => clamp(y, PADDLE.h / 2, FIELD.h - PADDLE.h / 2);
const paddleX = (side) => (side === 0 ? PADDLE.inset : FIELD.w - PADDLE.inset);
function serve(s) {
    const r = rng(s.seed + s.score[0] * 31 + s.score[1] * 17);
    const angle = (r() - 0.5) * 0.8; // radians, gentle
    const dir = s.serveTo === 0 ? -1 : 1;
    s.ball = { x: FIELD.w / 2, y: FIELD.h / 2 + (r() - 0.5) * 30, vx: dir * BALL.start * Math.cos(angle), vy: BALL.start * Math.sin(angle) };
    s.hits = 0;
}
function movePaddle(y, input, dt) {
    if (input.target !== undefined) {
        const d = clamp(input.target - y, -MOUSE_SPEED * dt, MOUSE_SPEED * dt);
        return clampPaddle(y + d);
    }
    return clampPaddle(y + (input.dir ?? 0) * PLAYER_SPEED * dt);
}
/** Advance the game. Nami's paddle moves toward `namiTarget` at her own top speed. */
export function stepRally(s, dt, p1, namiTarget, namiSpeed) {
    const ev = [];
    if (s.over)
        return ev;
    s.paddles[0] = movePaddle(s.paddles[0], p1, dt);
    s.paddles[1] = clampPaddle(s.paddles[1] + clamp(namiTarget - s.paddles[1], -namiSpeed * dt, namiSpeed * dt));
    if (s.serveIn > 0) {
        s.serveIn -= dt;
        if (s.serveIn <= 0) {
            serve(s);
            ev.push({ type: "serve", to: s.serveTo });
        }
        return ev;
    }
    const b = s.ball;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const half = BALL.size / 2;
    if (b.y < half) {
        b.y = half;
        b.vy = Math.abs(b.vy);
    }
    if (b.y > FIELD.h - half) {
        b.y = FIELD.h - half;
        b.vy = -Math.abs(b.vy);
    }
    for (const side of [0, 1]) {
        const px = paddleX(side);
        const moving = side === 0 ? b.vx < 0 : b.vx > 0;
        const reached = side === 0 ? b.x - half <= px + PADDLE.w / 2 : b.x + half >= px - PADDLE.w / 2;
        const notPast = side === 0 ? b.x > px - PADDLE.w : b.x < px + PADDLE.w;
        if (moving && reached && notPast && Math.abs(b.y - s.paddles[side]) <= PADDLE.h / 2 + half) {
            // bounce: angle depends on where it hit the paddle
            const off = (b.y - s.paddles[side]) / (PADDLE.h / 2);
            const speed = Math.min(Math.hypot(b.vx, b.vy) * BALL.gain, BALL.max);
            const angle = off * 0.9;
            b.vx = (side === 0 ? 1 : -1) * speed * Math.cos(angle);
            b.vy = speed * Math.sin(angle);
            b.x = side === 0 ? px + PADDLE.w / 2 + half : px - PADDLE.w / 2 - half;
            s.hits++;
            ev.push({ type: "hit", by: side, hits: s.hits });
        }
    }
    if (b.x < -BALL.size || b.x > FIELD.w + BALL.size) {
        const scorer = b.x < 0 ? 1 : 0;
        s.score[scorer]++;
        ev.push({ type: "point", scorer, hits: s.hits, score: [s.score[0], s.score[1]] });
        b.vx = b.vy = 0;
        b.x = FIELD.w / 2;
        b.y = FIELD.h / 2;
        if (s.score[scorer] >= WIN_SCORE) {
            s.over = true;
            s.winner = scorer;
            ev.push({ type: "game_over", winner: scorer, score: [s.score[0], s.score[1]] });
        }
        else {
            s.serveTo = scorer === 0 ? 1 : 0; // serve toward whoever lost the point
            s.serveIn = SERVE_DELAY;
        }
    }
    return ev;
}
/** Where the ball will cross x (accounting for wall bounces), or null if it's moving away. */
export function predictY(s, x) {
    const b = s.ball;
    if (b.vx === 0 || (x - b.x) / b.vx < 0)
        return null;
    const t = (x - b.x) / b.vx;
    const lo = BALL.size / 2, span = FIELD.h - BALL.size;
    let y = b.y + b.vy * t - lo;
    const period = 2 * span;
    y = ((y % period) + period) % period;
    return lo + (y > span ? period - y : y);
}
/** reaction: seconds; error: aim spread (std-dev, field units; the paddle half-height is 10); speed: units/s. */
export const AI_LEVELS = {
    easy: { reaction: 0.3, error: 8.5, speed: 70 },
    normal: { reaction: 0.2, error: 6.5, speed: 85 },
    hard: { reaction: 0.12, error: 5, speed: 105 },
};
/**
 * Nami's local game policy. Deterministic for a given seed. She reads the ball
 * like a person would: a short reaction delay after it turns toward her, an aim
 * error picked per approach, and a capped paddle speed.
 */
export class NamiAI {
    difficulty;
    r;
    seen = 0; // seconds since the ball started coming toward her
    aimError = 0;
    wasComing = false;
    constructor(difficulty = "normal", seed = 7) {
        this.difficulty = difficulty;
        this.r = rng(seed);
    }
    get speed() { return AI_LEVELS[this.difficulty].speed; }
    target(s, dt) {
        const lvl = AI_LEVELS[this.difficulty];
        const coming = s.serveIn <= 0 && s.ball.vx > 0;
        if (coming && !this.wasComing) {
            this.seen = 0;
            this.aimError = (this.r() + this.r() + this.r() - 1.5) * 2 * lvl.error; // ~normal spread
        }
        this.wasComing = coming;
        if (!coming)
            return FIELD.h / 2 + (s.paddles[1] - FIELD.h / 2) * 0.6; // drift back to the middle
        this.seen += dt;
        if (this.seen < lvl.reaction)
            return s.paddles[1];
        const y = predictY(s, FIELD.w - PADDLE.inset);
        return (y ?? FIELD.h / 2) + this.aimError;
    }
}
