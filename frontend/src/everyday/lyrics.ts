/**
 * Sing mode: Nami's own lyrics for her radio stations and the vocal line that
 * carries them. The words were written for NAMI (original, no licence needed),
 * one 4-line verse per sung section, syllables split with "-".
 *
 * The vocal line is composed from the words, not the other way round: each
 * 2-bar phrase sings one lyric line, a syllable per eighth note (sixteenths
 * when a line is long), last syllable held, pitches from the station's scale
 * with chord tones on the strong beats. Pure, so it is unit-tested.
 */
import { rng, sectionOf, type Station } from "./stations";

export type Vowel = "a" | "e" | "i" | "o" | "u";
export type Onset = "none" | "hiss" | "stop" | "nasal" | "glide";

export interface Syllable { text: string; vowel: Vowel; onset: Onset; wordEnd: boolean }

export interface VocalNote {
  step: number;        // 0..31 within the 2-bar phrase
  len: number;         // steps
  note: number;        // MIDI, in her range
  syl: Syllable;
  line: number;        // which lyric line (0..3) of the verse
  index: number;       // syllable index in the line
}

export const LYRICS: Record<string, string[][]> = {
  "starlight-lofi": [
    ["stay up late with me", "star-light on the win-dow", "no-where we need to be", "just you and the ra-di-o"],
    ["cof-fee's get-ting cold", "la la la la la", "we don't have to go", "slow-ly, slow-ly, slow"],
  ],
  "neon-drift": [
    ["ne-on on the high-way", "we drive till the sun-rise", "chas-ing all the red lights", "you and me in blue light"],
    ["turn the ra-di-o up", "lost in the af-ter-glow", "nev-er want to stop", "ride in o-ver-drive"],
  ],
  "pixel-party": [
    ["press start, here we go", "one more lev-el, one more try", "high score, glow-ing bright", "we're the boss-es of to-night"],
    ["jump jump, dodge and run", "team-ing up is twice the fun", "e-ven if we lose a life", "na na na na na na"],
  ],
  "cozy-rain": [
    ["rain on the roof to-night", "pa-ges turn-ing slow", "warm tea and lamp-light", "there's no-where else to go"],
    ["hum-ming with the rain", "breathe in, breathe out", "we'll be o-kay", "ooh, ooh, ooh"],
  ],
};

const VOWEL_RULES: [RegExp, Vowel][] = [
  [/^(by|my|fly|try|why|cry|shy|sky)$|igh|i[^aeiou]e[sd]?$/, "a"], // try, light, drive, life: sung open "ah(-ee)"
  [/oo|ew|you|ue|ui|lose|^(to|do|who)$/, "u"],                    // roof, blue, you, lose, to
  [/ow$|oa|^o$|o[^aeiou]e$/, "o"],                                // slow, glow, go, mode
  [/ou|ow/, "a"],                                                 // out, down
  [/ay|ai|a[^aeiou]e[sd]?$/, "e"],                                // way, rain, late
  [/ee|ea|ie|^[^aeiou]{1,2}e$|y$/, "i"],                          // see, tea, me, we, slowly
  [/o/, "o"],
  [/a|u/, "a"],                                                   // cat, fun ("uh" sings open)
  [/e/, "e"],
  [/i/, "i"],
];

/** The vowel her mouth shapes for a syllable (rough English spelling rules, good enough to sing). */
export function vowelOf(syl: string): Vowel {
  const s = syl.toLowerCase().replace(/[^a-z]/g, "");
  for (const [re, v] of VOWEL_RULES) if (re.test(s)) return v;
  return "a";
}

export function onsetOf(syl: string): Onset {
  const s = syl.toLowerCase().replace(/[^a-z]/g, "");
  if (/^(s|sh|ch|f|h|th|z)/.test(s)) return "hiss";
  if (/^(t|k|c|p|b|d|g|j|q)/.test(s)) return "stop";
  if (/^(m|n)/.test(s)) return "nasal";
  if (/^(l|r|w|y|v)/.test(s)) return "glide";
  return "none";
}

export function syllables(line: string): Syllable[] {
  const out: Syllable[] = [];
  for (const word of line.split(/\s+/).filter(Boolean)) {
    const parts = word.split("-");
    parts.forEach((p, i) => out.push({ text: p, vowel: vowelOf(p), onset: onsetOf(p), wordEnd: i === parts.length - 1 }));
  }
  return out;
}

/** Which verse a sung section uses (sections alternate instrumental / sung). */
export function verseFor(st: Station, bar: number): string[] | null {
  const verses = LYRICS[st.id];
  const { section, hummed } = sectionOf(bar);
  if (!verses || !hummed) return null;
  return verses[Math.floor(section / 2) % verses.length];
}

/** The lyric line (as syllables) sung in `bar`, or null in instrumental parts. */
export function lineAt(st: Station, bar: number): Syllable[] | null {
  const verse = verseFor(st, bar);
  return verse ? syllables(verse[Math.floor((bar % 8) / 2)]) : null;
}

/** The sung notes for the 2-bar phrase that `bar` is in (steps 0..31 of the phrase). */
export function vocalPhrase(st: Station, bar: number, songSeed = 1): VocalNote[] {
  const verse = verseFor(st, bar);
  if (!verse) return [];
  const lineNo = Math.floor((bar % 8) / 2);
  const syl = syllables(verse[lineNo]);
  if (!syl.length) return [];
  const startBar = bar - (bar % 2);
  const chordAt = (step: number) => new Set(st.chords[(startBar + (step >= 16 ? 1 : 0)) % st.chords.length].map((n) => n % 12));
  // her range: roughly A3..E5, centred on the station's scale
  const tones = st.scale.map((n) => { while (n > 76) n -= 12; while (n < 57) n += 12; return n; })
    .filter((n, i, a) => a.indexOf(n) === i).sort((a, b) => a - b);
  const r = rng((songSeed * 7349) ^ (lineNo * 613) ^ (Math.floor(bar / 8) * 31) ^ st.bpm);
  const step = syl.length * 2 <= 26 ? 2 : 1;
  const notes: VocalNote[] = [];
  let at = syl.length * step <= 24 ? 2 : 0;     // short lines start on the "and" of 1, like a pickup
  let idx = Math.floor(tones.length / 2);
  syl.forEach((s, i) => {
    const last = i === syl.length - 1;
    idx = Math.max(0, Math.min(tones.length - 1, idx + Math.round((r() - 0.5) * 3)));
    let note = tones[idx];
    const chord = chordAt(at);
    if ((at % 4 === 0 || last) && !chord.has(note % 12)) {
      const near = tones.filter((t) => chord.has(t % 12)).sort((a, b) => Math.abs(a - note) - Math.abs(b - note))[0];
      if (near !== undefined) { note = near; idx = tones.indexOf(near); }
    }
    const len = last ? Math.max(step, Math.min(8, 30 - at)) : step;
    notes.push({ step: at, len, note, syl: s, line: lineNo, index: i });
    at += step + (s.wordEnd && !last && step === 1 && r() < 0.2 ? 1 : 0);
  });
  return notes.filter((n) => n.step < 32);
}

/** The vocal notes that start in `bar` (steps 0..15 of that bar). */
export function vocalBar(st: Station, bar: number, songSeed = 1): VocalNote[] {
  const off = (bar % 2) * 16;
  return vocalPhrase(st, bar, songSeed).filter((n) => n.step >= off && n.step < off + 16)
    .map((n) => ({ ...n, step: n.step - off }));
}

/** Formants (Hz) for a light female singing voice, per vowel: F1, F2, F3. */
export const FORMANTS: Record<Vowel, [number, number, number]> = {
  a: [850, 1220, 2810],
  e: [610, 2330, 2990],
  i: [350, 2700, 3300],
  o: [560, 920, 2710],
  u: [390, 950, 2670],
};

/** Mouth shape for a vowel (drives the avatar's visemes while she sings). */
export function mouthFor(v: Vowel, level: number) {
  const k = Math.max(0, Math.min(1, level));
  const shape = { a: { open: 0.55, aa: 0.8, oh: 0.1, ee: 0 }, e: { open: 0.35, aa: 0.2, oh: 0, ee: 0.6 },
                  i: { open: 0.25, aa: 0, oh: 0, ee: 0.8 }, o: { open: 0.45, aa: 0.1, oh: 0.8, ee: 0 },
                  u: { open: 0.25, aa: 0, oh: 0.9, ee: 0 } }[v];
  return { open: shape.open * k, aa: shape.aa * k, oh: shape.oh * k, ee: shape.ee * k };
}
