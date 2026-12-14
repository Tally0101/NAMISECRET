/**
 * Pure parts of the desk-overlay mirror (tested): packing the mouth for the wire, deciding when
 * to send it, and smoothing it back out on the overlay side.
 */
import type { MouthShape } from "../audio/lipsync";
import { CLOSED } from "../audio/lipsync";

/** How often the app sends her mouth while she talks (per second). */
export const MOUTH_HZ = 20;
/** Overlay: a mouth older than this eases shut (lost packets, she stopped talking). */
export const MOUTH_STALE_MS = 260;

export function packMouth(m: MouthShape): number[] {
  const r = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000;
  return [r(m.open), r(m.aa), r(m.oh), r(m.ee), r(m.ih ?? 0), r(m.ou ?? 0)];
}
export function unpackMouth(a: unknown): MouthShape {
  if (!Array.isArray(a)) return CLOSED;
  const v = (i: number) => { const x = Number(a[i]); return Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0; };
  return { open: v(0), aa: v(1), oh: v(2), ee: v(3), ih: v(4), ou: v(5) };   // 4-number packets: ih/ou 0
}

/** Send a mouth sample only when it's open or just closed (one closing frame), not while silent. */
export class MouthGate {
  private wasOpen = false;
  shouldSend(m: MouthShape): boolean {
    const open = m.open > 0.01;
    const send = open || this.wasOpen;
    this.wasOpen = open;
    return send;
  }
}

/** Overlay side: follow the latest mouth sample smoothly; close it if samples stop coming. */
export class MouthFollower {
  private target: MouthShape = CLOSED;
  private at = -Infinity;
  current: MouthShape = { ...CLOSED };
  set(m: MouthShape, now: number) { this.target = m; this.at = now; }
  sample(dt: number, now: number): MouthShape {
    const t = now - this.at > MOUTH_STALE_MS ? CLOSED : this.target;
    const k = 1 - Math.exp(-dt * 30);   // ~33 ms to catch up: hides the 50 ms packet steps
    const c = this.current;
    c.open += (t.open - c.open) * k;
    c.aa += (t.aa - c.aa) * k;
    c.oh += (t.oh - c.oh) * k;
    c.ee += (t.ee - c.ee) * k;
    c.ih = (c.ih ?? 0) + ((t.ih ?? 0) - (c.ih ?? 0)) * k;
    c.ou = (c.ou ?? 0) + ((t.ou ?? 0) - (c.ou ?? 0)) * k;
    return c;
  }
}
