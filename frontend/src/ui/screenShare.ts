/**
 * Screen watching (opt-in): Tally picks a window or the whole screen in the browser's own
 * picker, and NAMI samples it so Nami can watch along.
 *
 * Adaptive sampling: every TICK_MS a tiny grey thumbnail is compared with the last one SENT.
 * A frame goes to the backend only when the picture changed enough and MIN_GAP_MS has passed,
 * or as a HEARTBEAT_MS keep-alive. Never while sharing is off, never two at once.
 * Frames live only in memory; nothing is saved.
 */

export const TICK_MS = 1500;
export const MIN_GAP_MS = 8000;
export const HEARTBEAT_MS = 60000;
export const CHANGE = 0.04;          // mean brightness change (0..1) that counts as "something happened"
export const THUMB_W = 32;
export const THUMB_H = 18;
export const MAX_W = 1024;

/** Grey 32x18 signature of an RGBA thumbnail. */
export function signature(rgba: Uint8ClampedArray): Float32Array {
  const n = rgba.length / 4;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255;
  }
  return out;
}

/** Mean absolute difference of two signatures (1 = completely different). */
export function difference(a: Float32Array | null, b: Float32Array): number {
  if (!a || a.length !== b.length) return 1;
  let d = 0;
  for (let i = 0; i < b.length; i++) d += Math.abs(a[i] - b[i]);
  return d / b.length;
}

/** When to send a frame (pure, tested). */
export class SamplePolicy {
  lastSent = -Infinity;
  last: Float32Array | null = null;

  shouldSend(now: number, sig: Float32Array): boolean {
    const since = now - this.lastSent;
    if (since >= HEARTBEAT_MS) return true;
    return since >= MIN_GAP_MS && difference(this.last, sig) >= CHANGE;
  }

  sent(now: number, sig: Float32Array): void {
    this.lastSent = now;
    this.last = sig;
  }
}

/** Fit (w, h) inside MAX_W wide, keeping the aspect ratio. */
export function fitSize(w: number, h: number, max = MAX_W): [number, number] {
  if (w <= max) return [w, h];
  return [max, Math.round((h * max) / w)];
}

export class ScreenShare {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private timer = 0;
  /** Whose timers tick the sampler (the game overlay's while it is open: browsers slow
   *  timers right down in a window hidden behind a game). */
  private clock: Window = window;
  private busy = false;
  private policy = new SamplePolicy();
  private thumb = document.createElement("canvas");
  private big = document.createElement("canvas");
  active = false;

  constructor(
    private onFrame: (jpegDataUrl: string) => Promise<void>,
    private onEnded: () => void,
  ) {
    this.thumb.width = THUMB_W;
    this.thumb.height = THUMB_H;
  }

  /** Opens the browser picker (window, tab or whole screen). Throws if Tally cancels. */
  async start(): Promise<void> {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
    this.stream = stream;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    this.video = video;
    this.policy = new SamplePolicy();
    // the browser's own "Stop sharing" bar (or closing the shared window) ends it too
    stream.getVideoTracks()[0]?.addEventListener("ended", () => { if (this.stream) { this.stop(); this.onEnded(); } });
  }

  /** Start sending frames (after the backend agreed). */
  begin(): void {
    if (!this.stream) return;
    this.active = true;
    this.timer = this.clock.setInterval(() => void this.tick(), TICK_MS);
    this.clock.setTimeout(() => void this.tick(), 600);   // first look soon after starting
  }

  /** Tick on another window's timers (null = the app window again). */
  useClock(win: Window | null): void {
    const next = win ?? window;
    if (next === this.clock) return;
    try { this.clock.clearInterval(this.timer); } catch { /* that window is gone */ }
    this.clock = next;
    if (this.active) this.timer = this.clock.setInterval(() => void this.tick(), TICK_MS);
  }

  stop(): void {
    this.active = false;
    try { this.clock.clearInterval(this.timer); } catch { /* that window is gone */ }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
    this.video = null;
  }

  private async tick(): Promise<void> {
    const v = this.video;
    if (!this.active || this.busy || !v || !v.videoWidth) return;
    const tctx = this.thumb.getContext("2d", { willReadFrequently: true });
    if (!tctx) return;
    tctx.drawImage(v, 0, 0, THUMB_W, THUMB_H);
    const sig = signature(tctx.getImageData(0, 0, THUMB_W, THUMB_H).data);
    const now = performance.now();
    if (!this.policy.shouldSend(now, sig)) return;
    const [w, h] = fitSize(v.videoWidth, v.videoHeight);
    this.big.width = w;
    this.big.height = h;
    this.big.getContext("2d")?.drawImage(v, 0, 0, w, h);
    const url = this.big.toDataURL("image/jpeg", 0.7);
    this.policy.sent(now, sig);
    if (!this.active) return;                       // stopped meanwhile: nothing goes out
    this.busy = true;
    try { await this.onFrame(url); } finally { this.busy = false; }
  }
}
