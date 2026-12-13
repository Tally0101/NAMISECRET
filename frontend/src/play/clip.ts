/**
 * Clip button logic (pure, tested): the rolling buffer of recorded pieces, the 9:16 layout,
 * captions, and spotting "Nami, clip that!" in what Tally said.
 */

export const CLIP_W = 540;            // 9:16, half of 1080x1920 (light enough for integrated GPUs)
export const CLIP_H = 960;
export const PIECE_MS = 10_000;       // record in ~10 s pieces...
export const KEEP_PIECES = 4;         // ...and keep only the last four in memory
export const CLIP_SECONDS = 30;

/** "Nami, clip that!", "clip it", "clip this" (only in Tally's own lines). */
export function isClipCommand(text: string): boolean {
  return /\b(clip (that|it|this)( nami)?|clip-?it|make (a|that) clip|save (a|that) clip)\b/i.test(text);
}

export interface Piece { blob: Blob; ms: number }

/** Last few recorded pieces. */
export class PieceRing {
  pieces: Piece[] = [];
  constructor(private keep = KEEP_PIECES) {}
  push(p: Piece) {
    if (p.blob.size === 0) return;
    this.pieces.push(p);
    while (this.pieces.length > this.keep) this.pieces.shift();
  }
  /** Newest pieces that together cover at least `seconds` (all of them if they're shorter). */
  take(seconds: number): { pieces: Piece[]; totalSeconds: number } {
    const out: Piece[] = [];
    let ms = 0;
    for (let i = this.pieces.length - 1; i >= 0 && ms < seconds * 1000; i--) {
      out.unshift(this.pieces[i]);
      ms += this.pieces[i].ms;
    }
    return { pieces: out, totalSeconds: ms / 1000 };
  }
  clear() { this.pieces = []; }
}

export interface Rect { x: number; y: number; w: number; h: number }

/** Source rectangle to crop so `src` fills `dst` without stretching (CSS object-fit: cover). */
export function coverCrop(srcW: number, srcH: number, dstW: number, dstH: number, focusY = 0.5): Rect {
  const s = Math.max(dstW / srcW, dstH / srcH);
  const w = dstW / s, h = dstH / s;
  return { x: (srcW - w) / 2, y: Math.max(0, Math.min(srcH - h, (srcH - h) * focusY)), w, h };
}

/** Where things go on the 9:16 frame: game on top, Nami below; Nami alone fills it. */
export function clipLayout(hasScreen: boolean, W = CLIP_W, H = CLIP_H): { screen: Rect | null; nami: Rect } {
  if (!hasScreen) return { screen: null, nami: { x: 0, y: 0, w: W, h: H } };
  const top = Math.round(H * 0.42);
  return { screen: { x: 0, y: 0, w: W, h: top }, nami: { x: 0, y: top, w: W, h: H - top } };
}

/** Break a caption into lines of at most `max` characters (on spaces). */
export function wrap(text: string, max = 30): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (cur && (cur + " " + word).length > max) { lines.push(cur); cur = word; }
    else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) lines.push(cur);
  return lines;
}

export interface Caption { who: "Tally" | "Nami"; text: string; until: number }

/** What both of you said lately, shown for a few seconds each (burned into the clip). */
export class Captions {
  items: Caption[] = [];
  add(who: Caption["who"], text: string, now: number) {
    const t = text.replace(/^[🎮🖥⛏🍿❓\s]+/u, "").trim().slice(0, 160);
    if (!t) return;
    this.items.push({ who, text: t, until: now + 2500 + 55 * t.length });
    if (this.items.length > 2) this.items.shift();
  }
  current(now: number): Caption[] {
    this.items = this.items.filter((c) => c.until > now);
    return this.items;
  }
}

/** Best recorder format this browser has (WebView2/Chromium: VP8 or VP9 + Opus in WebM). */
export function pickMime(isSupported: (m: string) => boolean): string | null {
  for (const m of ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm"]) {
    if (isSupported(m)) return m;
  }
  return null;
}
