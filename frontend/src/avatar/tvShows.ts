/**
 * What the CRT in the neon room shows: a small loop of original "channels" drawn on a
 * 128x96 canvas (cheap; the room redraws it at 10 fps). It flips channel every
 * CHANNEL_SECONDS with a short burst of static, like an old TV.
 */

export const TV_W = 128;
export const TV_H = 96;
export const CHANNEL_SECONDS = 24;
const STATIC_SECONDS = 0.45;

export type TvChannel = "sunset" | "aquarium" | "starfield";
export const TV_CHANNELS: TvChannel[] = ["sunset", "aquarium", "starfield"];

/** Which channel is on at time t (seconds), and whether it is mid channel-flip. */
export function tvChannelAt(t: number): { channel: TvChannel; flipping: boolean } {
  const n = Math.floor(Math.max(0, t) / CHANNEL_SECONDS);
  const into = Math.max(0, t) - n * CHANNEL_SECONDS;
  return { channel: TV_CHANNELS[n % TV_CHANNELS.length], flipping: n > 0 && into < STATIC_SECONDS };
}

type Ctx = CanvasRenderingContext2D;

/** Retro sunset drive: striped sun, purple mountains, a scrolling neon grid. */
function sunset(c: Ctx, t: number) {
  const sky = c.createLinearGradient(0, 0, 0, 56);
  sky.addColorStop(0, "#1b0a3a");
  sky.addColorStop(1, "#ff5fa2");
  c.fillStyle = sky;
  c.fillRect(0, 0, TV_W, 56);
  for (let i = 0; i < 14; i++) {
    const x = (i * 37 + 11) % TV_W, y = (i * 23 + 5) % 30;
    c.fillStyle = (i + Math.floor(t * 2)) % 5 === 0 ? "#ffffff" : "#c9b7ff";
    c.fillRect(x, y, 1, 1);
  }
  // sun with horizontal cut-outs that slide down
  const sun = c.createLinearGradient(0, 20, 0, 56);
  sun.addColorStop(0, "#ffe66e");
  sun.addColorStop(1, "#ff4f8b");
  c.fillStyle = sun;
  c.beginPath();
  c.arc(64, 50, 22, Math.PI, 0);
  c.fill();
  c.fillStyle = "#ff5fa2";
  for (let k = 0; k < 5; k++) {
    const y = 38 + ((k * 4 + t * 3) % 18);
    c.fillRect(40, y, 48, 1 + k * 0.4);
  }
  // mountains
  c.fillStyle = "#3a1d6b";
  c.beginPath();
  c.moveTo(0, 56);
  [[0, 44], [18, 36], [34, 47], [50, 40], [64, 50], [82, 38], [100, 46], [116, 35], [128, 43], [128, 56]].forEach(([x, y]) => c.lineTo(x, y));
  c.fill();
  // floor + grid
  c.fillStyle = "#12062a";
  c.fillRect(0, 56, TV_W, TV_H - 56);
  c.strokeStyle = "#ff3fd0";
  c.lineWidth = 1;
  c.beginPath();
  for (let i = -8; i <= 8; i++) {
    c.moveTo(64 + i * 4, 56);
    c.lineTo(64 + i * 22, TV_H);
  }
  const s = (t * 0.6) % 1;
  for (let k = 0; k < 7; k++) {
    const u = (k + s) / 7;
    const y = 56 + (TV_H - 56) * u * u;
    c.moveTo(0, y);
    c.lineTo(TV_W, y);
  }
  c.stroke();
  c.fillStyle = "#ff8be0";
  c.fillRect(0, 56, TV_W, 1);
}

/** Cozy aquarium: two fish, rising bubbles, swaying weed. */
function aquarium(c: Ctx, t: number) {
  const water = c.createLinearGradient(0, 0, 0, TV_H);
  water.addColorStop(0, "#1f6fa8");
  water.addColorStop(1, "#0b2347");
  c.fillStyle = water;
  c.fillRect(0, 0, TV_W, TV_H);
  c.fillStyle = "rgba(255,255,255,0.08)";
  for (let i = 0; i < 4; i++) c.fillRect(((i * 41 + t * 6) % 160) - 16, 0, 10, TV_H);
  c.fillStyle = "#e7c98f";
  c.fillRect(0, 86, TV_W, 10);
  for (let w = 0; w < 5; w++) {
    const bx = 10 + w * 27;
    c.strokeStyle = w % 2 ? "#3fbf7a" : "#2c9c63";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(bx, 88);
    for (let y = 1; y <= 4; y++) c.lineTo(bx + Math.sin(t * 1.4 + w + y) * 3, 88 - y * 8);
    c.stroke();
  }
  const fish = (x: number, y: number, dir: number, body: string, fin: string) => {
    c.fillStyle = body;
    c.beginPath();
    c.ellipse(x, y, 9, 5, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = fin;
    c.beginPath();
    c.moveTo(x - dir * 8, y);
    c.lineTo(x - dir * 15, y - 5);
    c.lineTo(x - dir * 15, y + 5);
    c.fill();
    c.fillStyle = "#1a1030";
    c.fillRect(x + dir * 5 - 1, y - 2, 2, 2);
  };
  const p1 = (t * 14) % 170 - 20;
  fish(p1, 34 + Math.sin(t * 1.7) * 4, 1, "#ff9a3c", "#ff6f3c");
  const p2 = 150 - ((t * 10 + 60) % 175);
  fish(p2, 60 + Math.sin(t * 1.3 + 1) * 5, -1, "#ff8fd0", "#c77dff");
  c.fillStyle = "rgba(220,240,255,0.7)";
  for (let b = 0; b < 7; b++) {
    const y = 86 - ((t * 12 + b * 17) % 86);
    c.fillRect(100 + Math.sin(t * 3 + b) * 2 + (b % 2) * 4, y, 2, 2);
  }
}

/** Space screensaver: stars flying past and a little ringed planet. */
function starfield(c: Ctx, t: number) {
  c.fillStyle = "#07041a";
  c.fillRect(0, 0, TV_W, TV_H);
  for (let i = 0; i < 40; i++) {
    const a = i * 2.399;
    const z = 1 - ((t * 0.25 + i / 40) % 1);
    const r = 4 + (1 - z) * 90;
    const x = 64 + Math.cos(a) * r, y = 48 + Math.sin(a) * r * 0.75;
    const sz = z < 0.35 ? 2 : 1;
    c.fillStyle = i % 6 === 0 ? "#ffb3e6" : "#e6e0ff";
    c.fillRect(x, y, sz, sz);
  }
  const px = 92 + Math.sin(t * 0.2) * 6, py = 30;
  c.fillStyle = "#8a6bff";
  c.beginPath();
  c.arc(px, py, 10, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#b9a7ff";
  c.beginPath();
  c.arc(px - 3, py - 3, 4, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#ffd36e";
  c.lineWidth = 2;
  c.beginPath();
  c.ellipse(px, py, 17, 4, -0.3, 0, Math.PI * 2);
  c.stroke();
}

function snow(c: Ctx, t: number) {
  const seed = Math.floor(t * 30);
  for (let y = 0; y < TV_H; y += 2) {
    for (let x = 0; x < TV_W; x += 2) {
      const v = ((x * 73856093) ^ (y * 19349663) ^ (seed * 83492791)) & 255;
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.fillRect(x, y, 2, 2);
    }
  }
}

/** Draw the CRT picture for time t (seconds) onto a TV_W x TV_H canvas. */
export function drawTv(c: Ctx, t: number): void {
  const { channel, flipping } = tvChannelAt(t);
  if (flipping) snow(c, t);
  else if (channel === "sunset") sunset(c, t);
  else if (channel === "aquarium") aquarium(c, t);
  else starfield(c, t);
  // scanlines + slight vignette keep the CRT feel
  c.fillStyle = "rgba(0,0,0,0.28)";
  for (let y = (t * 20) % 3; y < TV_H; y += 3) c.fillRect(0, y, TV_W, 1);
  const v = c.createRadialGradient(64, 48, 30, 64, 48, 80);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.45)");
  c.fillStyle = v;
  c.fillRect(0, 0, TV_W, TV_H);
}
