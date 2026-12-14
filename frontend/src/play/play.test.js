import { describe, expect, it } from "vitest";
import { clockText, outcomeText, voteBars } from "./chatVote";
import { Captions, clipLayout, coverCrop, isClipCommand, PieceRing, pickMime, wrap } from "./clip";
import { bestSuit, canPlay, draw, namiTurn, newEights, pass, play, playable, top } from "./games/cards";
import { accuracy, finished, judge, makeSong, namiPlays, newScore, press, sweep } from "./games/rhythm";
import { answer, done, namiPick, newQuiz, result } from "./games/quiz";
import { PlayBus } from "./bus";
const blob = (n) => ({ size: n });
describe("clip", () => {
    it("spots 'clip that' only as a request", () => {
        for (const t of ["Nami, clip that!", "clip it", "CLIP THIS", "ok save that clip", "clipit"])
            expect(isClipCommand(t)).toBe(true);
        for (const t of ["eclipse tonight", "paper clips", "clipping through walls"])
            expect(isClipCommand(t)).toBe(false);
    });
    it("keeps the last pieces and takes enough for 30 s", () => {
        const r = new PieceRing(4);
        for (let i = 0; i < 6; i++)
            r.push({ blob: blob(10), ms: 10_000 });
        r.push({ blob: blob(0), ms: 10_000 }); // empty piece ignored
        expect(r.pieces.length).toBe(4);
        const t = r.take(30);
        expect(t.pieces.length).toBe(3);
        expect(t.totalSeconds).toBe(30);
        expect(r.take(100).totalSeconds).toBe(40);
    });
    it("lays out 9:16 with the game on top only while sharing", () => {
        expect(clipLayout(false).screen).toBeNull();
        const l = clipLayout(true, 540, 960);
        expect(l.screen.h + l.nami.h).toBe(960);
        expect(l.nami.y).toBe(l.screen.h);
    });
    it("crops like object-fit: cover", () => {
        const c = coverCrop(1920, 1080, 540, 960);
        expect(c.h).toBe(1080);
        expect(Math.round(c.w)).toBe(608);
        expect(Math.round(c.x)).toBe(656);
    });
    it("wraps and expires captions", () => {
        expect(wrap("one two three four five six", 9)).toEqual(["one two", "three", "four five", "six"]);
        const c = new Captions();
        c.add("Tally", "🎮 gg", 0);
        c.add("Nami", "rematch!", 0);
        c.add("Nami", "now!", 100);
        expect(c.current(200).map((x) => x.text)).toEqual(["rematch!", "now!"]);
        expect(c.current(60_000)).toEqual([]);
    });
    it("picks a recorder format", () => {
        expect(pickMime((m) => m === "video/webm")).toBe("video/webm");
        expect(pickMime(() => false)).toBeNull();
    });
});
describe("Neon Eights", () => {
    it("deals fairly and follows the matching rules", () => {
        const s = newEights(42);
        expect(s.hands[0].length).toBe(7);
        expect(s.hands[1].length).toBe(7);
        expect(s.deck.length + s.pile.length + 14).toBe(52);
        expect(top(s).rank).not.toBe(8);
        expect(canPlay(s, { suit: s.suit, rank: 2 })).toBe(true);
        expect(canPlay(s, { suit: "pink", rank: 8 })).toBe(true);
    });
    it("8s are wild and set the colour; turns alternate; can't play out of turn", () => {
        const s = { hands: [[{ suit: "pink", rank: 8 }, { suit: "lime", rank: 3 }], [{ suit: "cyan", rank: 5 }]],
            deck: [{ suit: "gold", rank: 2 }], pile: [{ suit: "gold", rank: 9 }], suit: "gold", turn: 0, winner: null, drewThisTurn: false };
        expect(play(s, 1, s.hands[1][0])).toBe(false);
        expect(play(s, 0, { suit: "lime", rank: 3 })).toBe(false); // doesn't match
        expect(play(s, 0, { suit: "pink", rank: 8 }, "cyan")).toBe(true);
        expect(s.suit).toBe("cyan");
        expect(s.turn).toBe(1);
        const n = namiTurn(s);
        expect(n.played).toEqual({ suit: "cyan", rank: 5 });
        expect(s.winner).toBe(1);
    });
    it("draw once, then pass", () => {
        const s = { hands: [[{ suit: "lime", rank: 3 }], [{ suit: "lime", rank: 4 }]],
            deck: [{ suit: "pink", rank: 2 }], pile: [{ suit: "gold", rank: 9 }], suit: "gold", turn: 0, winner: null, drewThisTurn: false };
        expect(playable(s, 0)).toEqual([]);
        expect(pass(s, 0)).toBe(false); // draw first
        expect(draw(s, 0)).toEqual({ suit: "pink", rank: 2 });
        expect(draw(s, 0)).toBeNull();
        expect(pass(s, 0)).toBe(true);
        expect(s.turn).toBe(1);
    });
    it("Nami keeps her 8s and picks her best colour", () => {
        expect(bestSuit([{ suit: "lime", rank: 2 }, { suit: "lime", rank: 5 }, { suit: "cyan", rank: 8 }])).toBe("lime");
        const s = newEights(7);
        let turns = 0;
        while (s.winner === null && turns < 400) {
            if (s.turn === 0) {
                const c = playable(s, 0)[0];
                if (c)
                    play(s, 0, c, "pink");
                else {
                    draw(s, 0);
                    const d = playable(s, 0)[0];
                    if (d)
                        play(s, 0, d, "pink");
                    else
                        pass(s, 0);
                }
            }
            else
                namiTurn(s);
            turns++;
        }
        expect(s.winner).not.toBeNull(); // games end
    });
});
describe("Neon Beat", () => {
    it("makes the same song from the same seed", () => {
        expect(makeSong(5).notes).toEqual(makeSong(5).notes);
        const easy = makeSong(5, "easy"), hard = makeSong(5, "hard");
        expect(hard.notes.length).toBeGreaterThan(easy.notes.length);
    });
    it("judges timing and counts misses", () => {
        expect(judge(30)).toBe("perfect");
        expect(judge(-100)).toBe("good");
        expect(judge(200)).toBeNull();
        const song = makeSong(1, "easy", 2);
        const s = newScore();
        const n0 = song.notes[0];
        expect(press(song, s, n0.lane, n0.t + 20)).toBe("perfect");
        expect(press(song, s, n0.lane, n0.t + 20)).toBeNull(); // already hit
        sweep(song, s, song.lengthMs + 1000);
        expect(finished(song)).toBe(true);
        expect(s.perfect).toBe(1);
        expect(s.miss).toBe(song.notes.length - 1);
        expect(accuracy(s)).toBeCloseTo(1 / song.notes.length);
    });
    it("Nami is good, not perfect", () => {
        const song = makeSong(3);
        const s = namiPlays(song, "normal", 3);
        expect(s.perfect + s.good + s.miss).toBe(song.notes.length);
        expect(accuracy(s)).toBeGreaterThan(0.4);
        expect(accuracy(s)).toBeLessThan(1);
    });
});
describe("quiz", () => {
    const qs = [{ q: "a?", choices: ["1", "2", "3", "4"], answer: 2 }, { q: "b?", choices: ["1", "2", "3", "4"], answer: 0 }];
    it("scores both players", () => {
        const s = newQuiz(qs);
        expect(answer(s, 2, 1)).toEqual({ tallyRight: true, namiRight: false });
        expect(answer(s, 3, 0)).toEqual({ tallyRight: false, namiRight: true });
        expect(done(s)).toBe(true);
        expect(result(s)).toBe("draw");
    });
    it("Nami picks a wrong answer when she misses", () => {
        expect(namiPick(qs[0], () => 0.1, 0.7)).toBe(2);
        expect(namiPick(qs[0], () => 0.9, 0.7)).not.toBe(2);
    });
});
describe("bus", () => {
    it("delivers and unsubscribes", () => {
        const b = new PlayBus();
        const got = [];
        const off = b.on((e) => { if (e.type === "line")
            got.push(e.text); });
        b.on(() => { throw new Error("bad listener"); });
        b.emit({ type: "line", role: "user", text: "hi" });
        off();
        b.emit({ type: "line", role: "user", text: "again" });
        expect(got).toEqual(["hi"]);
    });
});
import { clipCaption, clipReason, HALF_LIFE_MS, HypeMeter, MAX_PER_HOUR, scoreEvent, scoreLine, TUNING } from "./hype";
describe("auto-clips", () => {
    const line = (text, role = "assistant") => ({ type: "line", role, text });
    it("scores laughing, hype words and shouting, not small talk", () => {
        expect(scoreLine("how was your day?", true)).toBeNull();
        expect(scoreLine("hahaha I'm dying", false).kind).toBe("laugh");
        expect(scoreLine("LET'S GOOO that was CLUTCH!!", true).points).toBeGreaterThan(3);
        expect(scoreLine("NOOO why would you do that 😭", false).kind).toBe("fail");
        expect(scoreEvent(line("omg no way", "assistant"))).not.toBeNull();
        expect(scoreEvent({ type: "line", role: "system", text: "hahaha" })).toBeNull();
    });
    it("scores game moments and her face", () => {
        expect(scoreEvent({ type: "moment", game: "minecraft", kind: "death", detail: "killed by a zombie" }).points).toBe(5);
        expect(scoreEvent({ type: "moment", game: "minecraft", kind: "joined", detail: "x joined" })).toBeNull();
        expect(scoreEvent({ type: "moment", game: "rally", kind: "match_end", detail: "Tally won 7-5 against you" }).kind).toBe("loss");
        expect(scoreEvent({ type: "expression", emotion: "laughing", intensity: 0.8 }).kind).toBe("laugh");
        expect(scoreEvent({ type: "expression", emotion: "happy", intensity: 1 })).toBeNull();
    });
    it("clips when hype piles up, then cools down", () => {
        const m = new HypeMeter("normal");
        expect(m.feed(line("hahaha"), 0, 30)).toBeNull();
        const call = m.feed({ type: "moment", game: "minecraft", kind: "death", detail: "killed by a creeper" }, 1000, 30);
        expect(call).not.toBeNull();
        expect(call.kind).toBe("fail");
        expect(call.game).toBe("minecraft");
        // more hype straight after: cooldown
        m.feed(line("hahaha", "user"), 2000, 30);
        expect(m.feed({ type: "moment", game: "minecraft", kind: "death", detail: "again" }, 3000, 30)).toBeNull();
        const later = TUNING.normal.cooldownMs + 5000;
        m.feed(line("hahaha", "user"), later, 30);
        expect(m.feed({ type: "moment", game: "minecraft", kind: "found", detail: "picked up diamond!" }, later + 500, 30)).not.toBeNull();
    });
    it("lets hype fade, needs enough buffer, and respects manual clips", () => {
        const m = new HypeMeter("normal");
        m.feed(line("hahaha"), 0, 30);
        expect(m.feed(line("LETS GO!!", "user"), HALF_LIFE_MS * 4, 30)).toBeNull(); // too far apart
        const n = new HypeMeter("normal");
        n.feed({ type: "moment", game: "minecraft", kind: "death", detail: "x" }, 0, 5);
        expect(n.feed(line("hahaha"), 100, 5)).toBeNull(); // buffer barely started
        const k = new HypeMeter("normal");
        k.noteManualClip(0);
        k.feed({ type: "moment", game: "minecraft", kind: "death", detail: "x" }, 1000, 30);
        expect(k.feed(line("hahaha"), 1100, 30)).toBeNull(); // Tally just clipped
    });
    it("counts her face once per few seconds and caps clips per hour", () => {
        const m = new HypeMeter("high");
        expect(m.feed({ type: "expression", emotion: "laughing", intensity: 0.9 }, 0, 30)).toBeNull();
        expect(m.feed({ type: "expression", emotion: "laughing", intensity: 0.9 }, 500, 30)).toBeNull();
        expect(m.level(500)).toBeLessThan(3);
        const h = new HypeMeter("high");
        let made = 0;
        for (let i = 0; i < 20; i++) {
            const t = i * (TUNING.high.cooldownMs + 1000);
            if (h.feed({ type: "moment", game: "minecraft", kind: "death", detail: "x" }, t, 30))
                made++;
            if (h.feed({ type: "moment", game: "minecraft", kind: "death", detail: "x" }, t + 10, 30))
                made++;
            if (t > 3_600_000)
                break;
        }
        expect(made).toBe(MAX_PER_HOUR);
    });
    it("writes a caption ready to post", () => {
        const c = clipCaption({ kind: "fail", game: "minecraft" }, 0.4);
        expect(c).toContain("Minecraft");
        expect(c).toContain("#Minecraft");
        expect(c).toContain("#funny");
        expect(clipCaption({ kind: "laugh" }, 0)).toContain("#NAMI");
        expect(clipReason({ kind: "loot", game: "minecraft", why: "", score: 7 })).toBe("Minecraft loot");
    });
});
describe("chat vs nami helpers", () => {
    it("vote bars add up to 100", () => {
        expect(voteBars([1, 1, 1])).toEqual([34, 33, 33]);
        expect(voteBars([0, 0])).toEqual([0, 0]);
        expect(voteBars([3, 1]).reduce((a, b) => a + b, 0)).toBe(100);
    });
    it("formats run times and outcomes", () => {
        expect(clockText(65)).toBe("1:05");
        expect(clockText(3723)).toBe("1:02:03");
        expect(outcomeText("tally_won")).toContain("You won");
    });
});
