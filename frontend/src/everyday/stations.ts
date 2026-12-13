/**
 * Nami's built-in radio: original music composed on the fly from a seed.
 *
 * Nothing here is a recording or a sample of anyone's song: every note comes
 * from the chord progressions and rules below, played by simple synths in
 * music.ts. That keeps the stations free to ship in a paid app (no music
 * licence needed). Pure functions only, so the composer is unit-tested.
 */

export type Inst = "kick" | "snare" | "hat" | "bass" | "keys" | "pad" | "lead";

export interface NoteEvent {
  step: number;   // 0..15 sixteenth notes in the bar
  inst: Inst;
  note: number;   // MIDI note (drums: 0)
  len: number;    // length in steps
  vel: number;    // 0..1
  hum?: boolean;  // Nami hums this note (melody notes in hummed sections)
}

export interface Station {
  id: string;
  name: string;
  mood: string;
  bpm: number;
  swing: number;            // 0..0.3 delay of off-beat 16ths, as a fraction of a step
  chords: number[][];       // MIDI voicings, one per bar, looped
  scale: number[];          // MIDI notes the melody may use
  bassWave: OscillatorType;
  leadWave: OscillatorType;
  texture: "vinyl" | "rain" | "none";
  drums: "lofi" | "synthwave" | "chip" | "soft";
  focus: boolean;           // calm enough for the study timer
}

const C4 = 60;
const n = (name: string, octave: number) =>
  ({ C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 }[name]! + 12 * (octave + 1));
const scaleFrom = (root: number, steps: number[], octaves = 2) =>
  Array.from({ length: octaves }, (_, o) => steps.map((s) => root + s + 12 * o)).flat();
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const PENTA_MINOR = [0, 3, 5, 7, 10];

export const STATIONS: Station[] = [
  {
    id: "starlight-lofi", name: "Starlight Lo-fi", mood: "chill beats to hang out to", bpm: 78, swing: 0.18,
    chords: [[n("F", 3), n("A", 3), n("C", 4), n("E", 4)], [n("E", 3), n("G", 3), n("B", 3), n("D", 4)],
             [n("D", 3), n("F", 3), n("A", 3), n("C", 4)], [n("C", 3), n("E", 3), n("G", 3), n("B", 3)]],
    scale: scaleFrom(C4, MAJOR), bassWave: "triangle", leadWave: "triangle", texture: "vinyl", drums: "lofi",
    focus: true,
  },
  {
    id: "neon-drift", name: "Neon Drift", mood: "synthwave night drive", bpm: 100, swing: 0,
    chords: [[n("A", 3), n("C", 4), n("E", 4)], [n("F", 3), n("A", 3), n("C", 4)],
             [n("C", 3), n("E", 3), n("G", 3)], [n("G", 3), n("B", 3), n("D", 4)]],
    scale: scaleFrom(n("A", 4), MINOR), bassWave: "sawtooth", leadWave: "sawtooth", texture: "none",
    drums: "synthwave", focus: false,
  },
  {
    id: "pixel-party", name: "Pixel Party", mood: "8-bit boss-fight energy", bpm: 132, swing: 0,
    chords: [[n("C", 4), n("E", 4), n("G", 4)], [n("G", 3), n("B", 3), n("D", 4)],
             [n("A", 3), n("C", 4), n("E", 4)], [n("F", 3), n("A", 3), n("C", 4)]],
    scale: scaleFrom(n("C", 5), MAJOR), bassWave: "square", leadWave: "square", texture: "none", drums: "chip",
    focus: false,
  },
  {
    id: "cozy-rain", name: "Cozy Rain", mood: "soft keys and rain for studying", bpm: 64, swing: 0.1,
    chords: [[n("D", 3), n("F", 3), n("A", 3), n("C", 4)], [n("A#", 2), n("D", 3), n("F", 3), n("A", 3)],
             [n("F", 3), n("A", 3), n("C", 4), n("E", 4)], [n("C", 3), n("E", 3), n("G", 3), n("A#", 3)]],
    scale: scaleFrom(n("D", 4), PENTA_MINOR), bassWave: "sine", leadWave: "sine", texture: "rain", drums: "soft",
    focus: true,
  },
];

export const stationById = (id: string) => STATIONS.find((s) => s.id === id);

/** Small deterministic RNG (mulberry32), so a phrase repeats exactly when it should. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

/**
 * Song form: 8-bar sections (intro, A, A', B, ...). Inside a section the
 * melody is a 2-bar idea played, repeated, varied, answered. Nami hums along in
 * every other section so it isn't constant.
 */
export function sectionOf(bar: number) {
  const section = Math.floor(bar / 8);
  return { section, intro: section === 0 && bar < 4, hummed: section % 2 === 1 };
}

export function composeBar(st: Station, bar: number, songSeed = 1): NoteEvent[] {
  const ev: NoteEvent[] = [];
  const chord = st.chords[bar % st.chords.length];
  const { section, intro, hummed } = sectionOf(bar);

  // drums
  const k = (step: number, vel = 0.9) => ev.push({ step, inst: "kick", note: 0, len: 1, vel });
  const s = (step: number, vel = 0.7) => ev.push({ step, inst: "snare", note: 0, len: 1, vel });
  const h = (step: number, vel = 0.35) => ev.push({ step, inst: "hat", note: 0, len: 1, vel });
  if (!intro) {
    if (st.drums === "lofi") {
      k(0); k(7, 0.6); k(10, 0.8); s(4); s(12);
      for (let i = 0; i < 16; i += 2) h(i, i % 4 === 0 ? 0.3 : 0.2);
    } else if (st.drums === "synthwave") {
      k(0); k(4); k(8); k(12); s(4, 0.8); s(12, 0.8);
      for (let i = 2; i < 16; i += 4) h(i, 0.4);
    } else if (st.drums === "chip") {
      k(0); k(6, 0.7); k(8); s(4, 0.6); s(12, 0.6);
      for (let i = 0; i < 16; i += 2) h(i, 0.25);
    } else {
      k(0, 0.5); s(8, 0.35);
      for (let i = 4; i < 16; i += 8) h(i, 0.15);
    }
  }
  // bass: root on 1, variation by style
  const root = chord[0] - 12;
  if (st.drums === "synthwave" || st.drums === "chip") {
    for (let i = 0; i < 16; i += 2) ev.push({ step: i, inst: "bass", note: root + (i % 8 === 6 ? 12 : 0), len: 1.6, vel: 0.6 });
  } else {
    ev.push({ step: 0, inst: "bass", note: root, len: 6, vel: 0.7 });
    ev.push({ step: 8, inst: "bass", note: root + (bar % 2 ? 7 : 0), len: 5, vel: 0.6 });
  }
  // harmony
  if (st.drums === "chip") {
    for (let i = 0; i < 16; i++) ev.push({ step: i, inst: "keys", note: chord[i % chord.length] + 12, len: 0.8, vel: 0.18 });
  } else if (st.drums === "synthwave") {
    ev.push(...chord.map((note) => ({ step: 0, inst: "pad" as Inst, note, len: 16, vel: 0.3 })));
  } else {
    ev.push(...chord.map((note) => ({ step: 0, inst: "keys" as Inst, note, len: 7, vel: 0.35 })));
    ev.push(...chord.map((note) => ({ step: 10, inst: "keys" as Inst, note, len: 5, vel: 0.22 })));
  }
  // melody: a 2-bar idea, repeated, then varied
  if (!intro) {
    const idea = bar % 8 < 4 ? bar % 2 : 2 + (bar % 2);   // A A A A B B ... per 2 bars
    const m = rng(hash(st.id) ^ (songSeed * 40503) ^ (section * 131) ^ (idea * 7919));
    const density = st.drums === "chip" ? 0.75 : st.drums === "soft" ? 0.3 : 0.5;
    const tones = st.scale;
    const chordPcs = new Set(chord.map((x) => x % 12));
    let idx = Math.floor(tones.length / 2);
    for (let step = 0; step < 16; step += 2) {
      if (m() > density) continue;
      idx = Math.max(0, Math.min(tones.length - 1, idx + Math.round((m() - 0.5) * 4)));
      let note = tones[idx];
      // land on chord tones on strong beats
      if (step % 4 === 0 && !chordPcs.has(note % 12)) {
        const near = tones.filter((t) => chordPcs.has(t % 12)).sort((a, b) => Math.abs(a - note) - Math.abs(b - note))[0];
        if (near !== undefined) note = near;
      }
      const len = m() < 0.3 ? 4 : 2;
      ev.push({ step, inst: "lead", note, len, vel: 0.35 + m() * 0.2, hum: hummed && note >= 55 && note <= 84 });
    }
  }
  return ev.sort((a, b) => a.step - b.step);
}

export const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
