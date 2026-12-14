/**
 * Audio-driven lip sync.
 *
 * Loudness of Nami's voice sets how open her mouth is (fast attack, slower release, so it
 * reads as speech rather than jitter). Which shape comes from the spectrum: rough formant
 * bands pick between the five VRM vowels (aa ih ou ee oh). Replies we synthesise ourselves
 * also carry timed visemes from the backend (audio/visemeTrack.ts), which replace the
 * guessed shape; live calls only have the audio, so they use this analysis (ADR-006, ADR-044).
 */

export interface MouthShape {
  open: number; // 0..1 overall mouth openness
  aa: number;
  oh: number;
  ee: number;
  /** "i" (narrow smile shape) and "u" (small rounded): optional so older senders still fit. */
  ih?: number;
  ou?: number;
}

export const CLOSED: MouthShape = { open: 0, aa: 0, oh: 0, ee: 0 };

/** Pure envelope follower: testable without WebAudio. */
export class EnvelopeFollower {
  private value = 0;
  constructor(
    private attack = 0.55, // fraction moved toward a rising target per 1/60 s
    private release = 0.18,
    private noiseFloor = 0.015,
    private gain = 7.0,
  ) {}

  /** rms: 0..1 loudness; dt in seconds. Returns smoothed 0..1 openness. */
  step(rms: number, dt: number): number {
    const target = Math.min(1, Math.max(0, (rms - this.noiseFloor) * this.gain));
    const k = target > this.value ? this.attack : this.release;
    const frames = Math.max(0, dt * 60);
    const alpha = 1 - Math.pow(1 - k, frames);
    this.value += (target - this.value) * alpha;
    if (this.value < 0.002) this.value = 0;
    return this.value;
  }

  reset() { this.value = 0; }
}

export function rmsOf(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, samples.length));
}

/** Split 0..1 openness into vowel shapes using low/high band energy ratio. */
export function shapeFrom(open: number, lowEnergy: number, highEnergy: number): MouthShape {
  if (open <= 0) return CLOSED;
  const total = lowEnergy + highEnergy + 1e-6;
  const bright = highEnergy / total; // 0 dark ("oh") .. 1 bright ("ee")
  return {
    open,
    aa: open * (1 - Math.abs(bright - 0.5) * 1.2),
    oh: open * Math.max(0, 0.5 - bright) * 1.4,
    ee: open * Math.max(0, bright - 0.5) * 1.4,
  };
}

/**
 * Vowel shapes from three formant-ish bands of a voice:
 *   f1  300-900 Hz   jaw opening (high in "a", low in "i"/"u")
 *   f2lo 900-1600 Hz back vowels' second formant ("o", "u")
 *   f2hi 1600-3200 Hz front vowels' second formant ("i", "e")
 * Openness = how much of the energy sits in f1; frontness = f2hi vs f2lo. The weights are
 * a rough, speaker-independent map; good enough to stop every syllable looking like "a".
 */
export function shapeFromBands(open: number, f1: number, f2lo: number, f2hi: number): MouthShape {
  if (open <= 0) return CLOSED;
  const total = f1 + f2lo + f2hi + 1e-6;
  const jaw = f1 / total;                        // ~0.5+ for "a", lower for i/u
  const front = f2hi / (f2lo + f2hi + 1e-6);     // 0 back (o/u) .. 1 front (i/e)
  const openV = clamp01((jaw - 0.3) / 0.35);     // 0 close vowel .. 1 open vowel
  const w = {
    aa: openV * (1 - Math.abs(front - 0.5)),
    oh: (1 - Math.abs(openV - 0.5) * 2) * (1 - front),
    ou: (1 - openV) * (1 - front),
    ee: (1 - Math.abs(openV - 0.5) * 2) * front,
    ih: (1 - openV) * front,
  };
  const sum = w.aa + w.oh + w.ou + w.ee + w.ih + 1e-6;
  return { open, aa: open * w.aa / sum, oh: open * w.oh / sum, ou: open * w.ou / sum,
           ee: open * w.ee / sum, ih: open * w.ih / sum };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Lip sync from a WebAudio analyser on any audio node. */
export class AnalyserLipSync {
  readonly analyser: AnalyserNode;
  private time: Float32Array<ArrayBuffer>;
  private freq: Uint8Array<ArrayBuffer>;
  private env = new EnvelopeFollower();

  constructor(readonly ctx: AudioContext) {
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.3;
    this.time = new Float32Array(this.analyser.fftSize);
    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
  }

  async resume() { if (this.ctx.state === "suspended") await this.ctx.resume(); }

  sample(dt: number): MouthShape {
    this.analyser.getFloatTimeDomainData(this.time);
    const open = this.env.step(rmsOf(this.time), dt);
    if (open === 0) return CLOSED;
    this.analyser.getByteFrequencyData(this.freq);
    const binHz = this.ctx.sampleRate / this.analyser.fftSize;
    let f1 = 0, f2lo = 0, f2hi = 0;
    for (let i = 0; i < this.freq.length; i++) {
      const hz = i * binHz;
      if (hz >= 300 && hz < 900) f1 += this.freq[i];
      else if (hz >= 900 && hz < 1600) f2lo += this.freq[i];
      else if (hz >= 1600 && hz < 3200) f2hi += this.freq[i];
    }
    // per-Hz energy so the wider bands don't win by size
    return shapeFromBands(open, f1 / 600, f2lo / 700, f2hi / 1600);
  }

  /** Just the loudness envelope (0..1), for replies whose shapes come from timed visemes. */
  level(dt: number): number {
    this.analyser.getFloatTimeDomainData(this.time);
    return this.env.step(rmsOf(this.time), dt);
  }
}

/** WebAudio analyser bound to a MediaStream (e.g. the remote WebRTC track). */
export class StreamLipSync extends AnalyserLipSync {
  private source: MediaStreamAudioSourceNode;

  constructor(stream: MediaStream) {
    super(new AudioContext());
    this.source = this.ctx.createMediaStreamSource(stream);
    this.source.connect(this.analyser); // not to destination: an <audio> element plays it
  }

  close() {
    try { this.source.disconnect(); } catch { /* already gone */ }
    void this.ctx.close();
  }
}

/**
 * Synthetic mouth for browser TTS (speechSynthesis output can't be analysed).
 * Produces a plausible talking rhythm while `speaking` is true.
 */
export class SyntheticLipSync {
  private t = 0;
  private env = new EnvelopeFollower(0.5, 0.25, 0, 1);
  speaking = false;

  sample(dt: number): MouthShape {
    this.t += dt;
    const syll = this.speaking
      ? 0.35 + 0.35 * Math.max(0, Math.sin(this.t * 17)) + 0.2 * Math.max(0, Math.sin(this.t * 6.3))
      : 0;
    const open = this.env.step(syll, dt);
    return shapeFrom(open, 1 + Math.sin(this.t * 3), 1 + Math.cos(this.t * 2.2));
  }
}
