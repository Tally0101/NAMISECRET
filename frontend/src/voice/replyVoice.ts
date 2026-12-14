/**
 * Voice for text-chat replies. Plays speech made by the backend (Piper, free and
 * local, or ElevenLabs, paid) through WebAudio so lip sync follows the real
 * audio. Falls back to the browser's built-in voice ("browser", or when the
 * backend can't speak). Voice calls use the realtime path instead.
 */
import { AnalyserLipSync, type MouthShape } from "../audio/lipsync";
import { VisemeTrack, mouthFromTrack, parseTrack } from "../audio/visemeTrack";
import { ApiError, api } from "../lib/api";
import { BrowserSpeech } from "./browserSpeech";

export const VOICE_KEY = "nami.ttsVoice";

export class ReplyVoice {
  readonly browser = new BrowserSpeech();
  voice = "browser";
  /** Playback pitch/speed (1 = normal). Duo mode raises the partner's when both share a voice. */
  get pitch() { return this.browser.pitch; }
  set pitch(v: number) { this.browser.pitch = v; }
  onError: (message: string) => void = () => {};
  private ctx: AudioContext | null = null;
  private lip: AnalyserLipSync | null = null;
  private source: AudioBufferSourceNode | null = null;
  private token = 0;
  private playing = false;
  /** Timed mouth shapes for the reply that's playing, and when (audio clock) it started. */
  private track: VisemeTrack | null = null;
  private trackStart = 0;
  private rate = 1;
  /** false after the backend answered 404 (older backend without /api/tts/timed). */
  private timedOk = true;

  get supported() { return true; }
  get speaking() { return this.playing || this.browser.speaking; }

  /** Output device for the voice (Chromium's AudioContext.setSinkId), if chosen. */
  async setOutput(deviceId?: string) {
    const ctx = this.ctx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (ctx?.setSinkId && deviceId) await ctx.setSinkId(deviceId).catch(() => {});
    this.outputId = deviceId;
  }
  private outputId?: string;

  private audio(): AnalyserLipSync {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.lip = new AnalyserLipSync(this.ctx);
      this.lip.analyser.connect(this.ctx.destination);
      void this.setOutput(this.outputId);
    }
    return this.lip!;
  }

  private tapNode: MediaStreamAudioDestinationNode | null = null;

  /** Her voice as a MediaStream (for clips). Browser-voice replies can't be captured. */
  tap(): MediaStream | null {
    try {
      const lip = this.audio();
      if (!this.tapNode) {
        this.tapNode = lip.ctx.createMediaStreamDestination();
        lip.analyser.connect(this.tapNode);
      }
      return this.tapNode.stream;
    } catch { return null; }
  }

  sample(dt: number): MouthShape {
    if (!this.playing || !this.lip) return this.browser.lipSync.sample(dt);
    if (!this.track) return this.lip.sample(dt);
    // Visemes by the audio clock (not timers), so slow frames can't drift the mouth off the voice.
    const ctx = this.lip.ctx;
    const lag = (ctx as AudioContext & { outputLatency?: number }).outputLatency ?? ctx.baseLatency ?? 0;
    const t = (ctx.currentTime - this.trackStart - lag) * this.rate;
    return mouthFromTrack(this.track.at(t), this.lip.level(dt));
  }

  /** Audio and (when the backend can) the timed visemes for it. */
  private async fetchSpeech(text: string, sessionId?: string): Promise<{ data: ArrayBuffer; track: VisemeTrack | null }> {
    if (this.timedOk) {
      try {
        const r = await api.ttsTimed(text, this.voice, sessionId);
        const segs = parseTrack(r.visemes);
        return { data: r.audio, track: segs.length ? new VisemeTrack(segs) : null };
      } catch (e) {
        if (!(e instanceof ApiError && (e.status === 404 || e.status === 405))) throw e;
        this.timedOk = false;
      }
    }
    return { data: await api.tts(text, this.voice, sessionId), track: null };
  }

  speak(text: string, onStart?: () => void, onEnd?: () => void, sessionId?: string) {
    this.cancel();
    if (this.voice === "browser") { this.browser.speak(text, onStart, onEnd); return; }
    const token = ++this.token;
    let lip: AnalyserLipSync;
    try {
      lip = this.audio(); // create the context now, inside the user's send action
    } catch {
      this.onError("This window can't play audio itself; using the Windows voice.");
      this.browser.speak(text, onStart, onEnd);
      return;
    }
    void (async () => {
      try {
        const { data, track } = await this.fetchSpeech(text, sessionId);
        await lip.resume();
        const buf = await lip.ctx.decodeAudioData(data);
        if (token !== this.token) return; // cancelled while loading
        const src = lip.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = this.pitch;
        src.connect(lip.analyser);
        src.onended = () => {
          if (this.source !== src) return;
          this.source = null;
          this.playing = false;
          onEnd?.();
        };
        this.source = src;
        this.playing = true;
        this.track = track;
        this.rate = this.pitch;
        this.trackStart = lip.ctx.currentTime;
        src.start(this.trackStart);
        onStart?.();
      } catch (e) {
        if (token !== this.token) return;
        this.onError(`Voice "${this.voice}" failed (${(e as Error).message}); using the Windows voice.`);
        this.browser.speak(text, onStart, onEnd);
      }
    })();
  }

  cancel() {
    this.token++;
    this.browser.cancel();
    const src = this.source;
    this.source = null;
    this.playing = false;
    this.track = null;
    try { src?.stop(); } catch { /* not started */ }
  }
}
