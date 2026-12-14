import { describe, expect, it } from "vitest";
import { BeatTracker } from "./beat";
import { OFF, PRESETS, fmt, msLeft, pause, pick, resume, startFocus, tick } from "./focus";
import { composeBar, sectionOf, STATIONS } from "./stations";
describe("stations", () => {
    it("compose the same bar the same way and differently per song", () => {
        const st = STATIONS[0];
        expect(composeBar(st, 9, 3)).toEqual(composeBar(st, 9, 3));
        const a = composeBar(st, 9, 3).filter((e) => e.inst === "lead").map((e) => e.note);
        const b = composeBar(st, 9, 4).filter((e) => e.inst === "lead").map((e) => e.note);
        expect(a).not.toEqual(b);
    });
    it("keep every note in range and on the 16-step grid", () => {
        for (const st of STATIONS)
            for (let bar = 0; bar < 32; bar++)
                for (const e of composeBar(st, bar, 7)) {
                    expect(e.step).toBeGreaterThanOrEqual(0);
                    expect(e.step).toBeLessThan(16);
                    expect(e.vel).toBeGreaterThan(0);
                    expect(e.vel).toBeLessThanOrEqual(1);
                    if (e.inst !== "kick" && e.inst !== "snare" && e.inst !== "hat") {
                        expect(e.note).toBeGreaterThan(20);
                        expect(e.note).toBeLessThan(100);
                    }
                }
    });
    it("start with a drumless intro, kick on beat one after it, and hum only in hummed sections", () => {
        const st = STATIONS[1];
        expect(composeBar(st, 0).some((e) => e.inst === "kick")).toBe(false);
        expect(composeBar(st, 4).some((e) => e.inst === "kick" && e.step === 0)).toBe(true);
        for (let bar = 0; bar < 32; bar++) {
            const hums = composeBar(st, bar, 2).some((e) => e.hum);
            if (!sectionOf(bar).hummed)
                expect(hums).toBe(false);
        }
        expect(Array.from({ length: 8 }, (_, i) => composeBar(st, 8 + i, 2).some((e) => e.hum)).some(Boolean)).toBe(true);
    });
    it("land the melody on chord tones on strong beats", () => {
        const st = STATIONS[0];
        for (let bar = 4; bar < 16; bar++) {
            const chord = new Set(st.chords[bar % st.chords.length].map((n) => n % 12));
            for (const e of composeBar(st, bar, 5))
                if (e.inst === "lead" && e.step % 4 === 0)
                    expect(chord.has(e.note % 12)).toBe(true);
        }
    });
});
describe("beat tracker", () => {
    const run = (bpm, seconds = 20, jitter = 0.01) => {
        const tr = new BeatTracker();
        const period = 60 / bpm;
        let seed = 1;
        const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        for (let t = 0; t < seconds; t += 1 / 60) {
            const sinceBeat = t % period;
            const e = sinceBeat < 0.05 ? 0.9 : 0.1 + rand() * 0.05;
            tr.feed(t + (rand() - 0.5) * jitter, e);
        }
        return tr.at(seconds);
    };
    it("finds the tempo of a steady beat", () => {
        for (const bpm of [90, 120, 140]) {
            const s = run(bpm);
            expect(Math.abs(s.bpm - bpm)).toBeLessThanOrEqual(2);
            expect(s.confidence).toBeGreaterThan(0.3);
        }
    });
    it("loses confidence when the music goes quiet", () => {
        const tr = new BeatTracker();
        for (let t = 0; t < 10; t += 1 / 60)
            tr.feed(t, t % 0.5 < 0.05 ? 0.9 : 0.1);
        expect(tr.at(10).confidence).toBeGreaterThan(0.3);
        expect(tr.at(20).confidence).toBe(0);
    });
});
describe("focus timer", () => {
    const plan = { work: 25, brk: 5, longBrk: 15, rounds: 2 };
    it("runs focus -> break -> focus -> done", () => {
        let s = startFocus(plan, 0, "maths");
        expect(s.phase).toBe("focus");
        expect(tick(s, 60_000).event).toBeNull();
        let r = tick(s, 25 * 60_000);
        expect(r.event).toMatchObject({ type: "break_start", round: 1, minutes: 5, focusedMin: 25 });
        s = r.state;
        r = tick(s, 30 * 60_000);
        expect(r.event).toMatchObject({ type: "focus_start", round: 2 });
        r = tick(r.state, 55 * 60_000);
        expect(r.event).toMatchObject({ type: "done", rounds: 2 });
        expect(tick(r.state, 99 * 60_000).event).toBeNull();
    });
    it("pauses, resumes and skips", () => {
        let s = startFocus(plan, 0);
        s = pause(s, 10 * 60_000);
        expect(msLeft(s, 50 * 60_000)).toBe(15 * 60_000);
        expect(tick(s, 50 * 60_000).event).toBeNull();
        s = resume(s, 50 * 60_000);
        expect(s.endsAt).toBe(65 * 60_000);
        const r = tick(s, 51 * 60_000, true);
        expect(r.event).toMatchObject({ type: "break_start" });
    });
    it("clamps silly plans and formats time", () => {
        expect(startFocus({ work: 0, brk: 999, longBrk: -1, rounds: 50 }, 0).plan).toEqual({ work: 1, brk: 60, longBrk: 1, rounds: 12 });
        expect(fmt(65_000)).toBe("1:05");
        expect(OFF.phase).toBe("off");
        expect(PRESETS[0].plan.work).toBe(25);
        expect(pick(["round {n}!"], { n: 3 })).toBe("round 3!");
    });
});
// ---- sing mode -----------------------------------------------------------------
import { LYRICS, lineAt, mouthFor, syllables, vocalBar, vocalPhrase, vowelOf } from "./lyrics";
describe("sing mode lyrics", () => {
    it("has original words for every station", () => {
        for (const st of STATIONS) {
            expect(LYRICS[st.id]?.length).toBeGreaterThan(0);
            for (const verse of LYRICS[st.id])
                expect(verse).toHaveLength(4);
        }
    });
    it("splits syllables and picks a mouth vowel", () => {
        const s = syllables("star-light on the win-dow");
        expect(s.map((x) => x.text)).toEqual(["star", "light", "on", "the", "win", "dow"]);
        expect(s.map((x) => x.wordEnd)).toEqual([false, true, true, true, false, true]);
        expect(["me", "we", "tea", "need"].map(vowelOf)).toEqual(["i", "i", "i", "i"]);
        expect(["you", "blue", "roof", "lose"].map(vowelOf)).toEqual(["u", "u", "u", "u"]);
        expect(["slow", "go", "glow"].map(vowelOf)).toEqual(["o", "o", "o"]);
        expect(["light", "try", "drive", "out"].map(vowelOf)).toEqual(["a", "a", "a", "a"]);
        expect(["way", "rain", "late"].map(vowelOf)).toEqual(["e", "e", "e"]);
    });
    it("sings only in the sung sections, one lyric line per two bars", () => {
        for (const st of STATIONS) {
            for (let bar = 0; bar < 48; bar++) {
                const notes = vocalBar(st, bar, 5);
                if (!sectionOf(bar).hummed) {
                    expect(notes).toEqual([]);
                    expect(lineAt(st, bar)).toBeNull();
                    continue;
                }
                const phrase = vocalPhrase(st, bar, 5);
                expect(phrase.length).toBe(lineAt(st, bar).length); // every syllable gets a note
                for (const n of phrase) {
                    expect(n.note).toBeGreaterThanOrEqual(57);
                    expect(n.note).toBeLessThanOrEqual(76);
                    expect(n.step).toBeGreaterThanOrEqual(0);
                    expect(n.step + n.len).toBeLessThanOrEqual(32);
                }
                for (let i = 1; i < phrase.length; i++)
                    expect(phrase[i].step).toBeGreaterThan(phrase[i - 1].step);
                for (const n of notes) {
                    expect(n.step).toBeGreaterThanOrEqual(0);
                    expect(n.step).toBeLessThan(16);
                }
            }
        }
    });
    it("is deterministic for a song seed", () => {
        const st = STATIONS[1];
        expect(vocalPhrase(st, 10, 42)).toEqual(vocalPhrase(st, 10, 42));
    });
    it("shapes the mouth per vowel and scales with level", () => {
        expect(mouthFor("a", 1).aa).toBeGreaterThan(mouthFor("i", 1).aa);
        expect(mouthFor("i", 1).ee).toBeGreaterThan(0.5);
        expect(mouthFor("o", 0).open).toBe(0);
    });
});
