/**
 * Amplitude-driven lip sync.
 *
 * Sprint 1 approach: measure the loudness of Nami's output audio every frame
 * and map it to how open her mouth is, with fast attack / slower release so
 * it reads as speech rather than jitter. A light spectral split picks between
 * "aa"/"oh"/"ee" mouth shapes for variety. Phoneme-accurate visemes are a
 * Sprint 4 upgrade (see docs/DECISIONS.md, ADR-006).
 */

export interface MouthShape {
  open: number; // 0..1 overall mouth openness
  aa: number;
  oh: number;
  ee: number;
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
    let low = 0, high = 0;
    for (let i = 0; i < this.freq.length; i++) {
      const hz = i * binHz;
      if (hz >= 200 && hz < 1000) low += this.freq[i];
      else if (hz >= 1800 && hz < 4500) high += this.freq[i];
    }
    return shapeFrom(open, low, high);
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
