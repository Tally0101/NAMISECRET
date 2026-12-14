/**
 * Nami's bedroom: neon Y2K gamer room (purple/magenta night lighting).
 *
 * Layout follows the user's reference image: desk with dual monitors, mic arm,
 * lava lamp and a gaming chair on the left; game shelves with hanging vines and
 * a neon cat sign; a night-city window with blinds, curtains and star string
 * lights; a daybed with a leopard throw and plushies; a CRT on a dresser;
 * posters, a cat rug and lived-in props. Everything is original art drawn on
 * canvases and built from primitives (no third-party logos, characters or
 * downloaded assets), so there is nothing to license.
 *
 * Two quality levels (Settings → Room graphics):
 *  - "high": PBR materials, one soft shadow-casting light, bloom on the neon
 *    (the bloom pass lives in stage.ts). Neon parts use colours above 1.0 so
 *    only they bloom.
 *  - "low": Lambert materials, no shadows, no post-processing; neon glow is
 *    faked with additive sprites. Meant for weak integrated GPUs.
 */
import { drawTv } from "./tvShows";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type RoomQuality = "high" | "low";

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

function canvasTexture(w: number, h: number, draw: Draw, repeat?: [number, number]) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

/** Small deterministic PRNG so the room looks the same every launch. */
function prng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const NEON_PINK = "#ff4fd8";

// ---------------------------------------------------------------- textures

function glowTexture() {
  return canvasTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.35, "rgba(255,255,255,0.35)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}

/** Scale a lit material's output so its brightest channel stays at or below `max` (keeps the hue). */
export function capBrightness(m: THREE.Material, max = 0.92) {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>",
      `outgoingLight *= min( 1.0, ${max.toFixed(3)} / max( max( outgoingLight.r, outgoingLight.g ), max( outgoingLight.b, 1e-4 ) ) );\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `cap${max}`;
  return m;
}

/** Soft dark blob used as a contact shadow under things. */
export function contactShadowTexture() {
  return canvasTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(0,0,0,0.75)");
    r.addColorStop(0.6, "rgba(0,0,0,0.3)");
    r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}

/** Neon tube drawing helper: draws a path three times for a glowing look. */
function neon(g: CanvasRenderingContext2D, color: string, width: number, path: () => void) {
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const [w, a, blur] of [[width * 3, 0.25, 18], [width * 1.6, 0.6, 8], [width * 0.6, 1, 0]] as const) {
    g.save();
    g.strokeStyle = blur ? color : "#fff";
    g.globalAlpha = a;
    g.lineWidth = w;
    g.shadowColor = color;
    g.shadowBlur = blur;
    g.beginPath();
    path();
    g.stroke();
    g.restore();
  }
}

/** Original cat-face outline (round head, pointy ears, whiskers; no bow). */
function catPath(g: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  g.moveTo(cx - 0.9 * s, cy - 0.1 * s);
  g.lineTo(cx - 0.8 * s, cy - 0.95 * s);
  g.lineTo(cx - 0.35 * s, cy - 0.6 * s);
  g.quadraticCurveTo(cx, cy - 0.72 * s, cx + 0.35 * s, cy - 0.6 * s);
  g.lineTo(cx + 0.8 * s, cy - 0.95 * s);
  g.lineTo(cx + 0.9 * s, cy - 0.1 * s);
  g.bezierCurveTo(cx + 1.0 * s, cy + 0.7 * s, cx - 1.0 * s, cy + 0.7 * s, cx - 0.9 * s, cy - 0.1 * s);
  // eyes: start each circle ON its rim (moving to the centre drew a stray bar)
  for (const ex of [-0.42, 0.42]) {
    g.moveTo(cx + ex * s + 0.07 * s, cy);
    g.arc(cx + ex * s, cy, 0.07 * s, 0, Math.PI * 2);
  }
  // nose
  g.moveTo(cx - 0.06 * s, cy + 0.18 * s); g.lineTo(cx + 0.06 * s, cy + 0.18 * s);
  // whiskers
  for (const sx of [-1, 1]) {
    g.moveTo(cx + sx * 0.75 * s, cy + 0.12 * s); g.lineTo(cx + sx * 1.15 * s, cy + 0.05 * s);
    g.moveTo(cx + sx * 0.75 * s, cy + 0.26 * s); g.lineTo(cx + sx * 1.15 * s, cy + 0.3 * s);
  }
}

function neonCatSign() {
  return canvasTexture(256, 256, (g) => {
    g.clearRect(0, 0, 256, 256);
    neon(g, NEON_PINK, 5, () => catPath(g, 128, 140, 80));
  });
}

function skyline() {
  return canvasTexture(512, 320, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#1a0d3d");
    sky.addColorStop(0.55, "#6b2a8f");
    sky.addColorStop(0.8, "#d0569e");
    sky.addColorStop(1, "#ff9ac8");
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#fff";
    for (let i = 0; i < 60; i++) g.fillRect((i * 97) % w, (i * 53) % (h * 0.4), 1, 1);
    g.fillStyle = "rgba(255,240,250,0.9)";
    g.beginPath(); g.arc(400, 48, 16, 0, Math.PI * 2); g.fill(); // moon
    const layers: [string, number, number][] = [["#3a1d5c", 0.45, 1], ["#1c0f33", 0.6, 2]];
    const rnd = prng(7);
    for (const [col, minTop, layer] of layers) {
      let x = 0;
      while (x < w) {
        const bw = 22 + rnd() * 40;
        const top = h * (minTop + rnd() * 0.3) - (layer === 1 && x > w * 0.42 && x < w * 0.5 ? 90 : 0);
        g.fillStyle = col;
        g.fillRect(x, top, bw, h - top);
        if (layer === 1 && x > w * 0.42 && x < w * 0.5) g.fillRect(x + bw / 2 - 2, top - 30, 4, 30);
        for (let wy = top + 6; wy < h; wy += 9)
          for (let wx = x + 4; wx < x + bw - 4; wx += 7)
            if (rnd() < 0.35) {
              g.fillStyle = rnd() < 0.7 ? "#ffd98a" : "#ff9be8";
              g.fillRect(wx, wy, 3, 4);
            }
        x += bw + 2;
      }
    }
    g.strokeStyle = g.fillStyle = "#12081f";
    for (const [px, ph] of [[70, 0.42], [430, 0.36], [470, 0.5]] as const) {
      const top = h * ph;
      g.lineWidth = 5;
      g.beginPath(); g.moveTo(px, h); g.quadraticCurveTo(px + 10, (h + top) / 2, px + 4, top); g.stroke();
      for (let a = 0; a < 7; a++) {
        const ang = -Math.PI + (a / 6) * Math.PI;
        g.lineWidth = 4;
        g.beginPath(); g.moveTo(px + 4, top);
        g.quadraticCurveTo(px + 4 + Math.cos(ang) * 30, top - 18, px + 4 + Math.cos(ang) * 48, top + 14 + Math.abs(Math.sin(ang)) * 6);
        g.stroke();
      }
    }
  });
}

function monitorScreen(main: boolean) {
  return canvasTexture(256, 160, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#2a0f5e");
    bg.addColorStop(1, "#7a2fb8");
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#fff";
    for (let i = 0; i < 40; i++) g.fillRect((i * 37) % w, (i * 23) % (h * 0.6), 1, 1);
    if (main) {
      g.fillStyle = "#1a0a3a";
      for (let x = 0; x < w; x += 14) g.fillRect(x, h - 20 - ((x * 7) % 30), 12, 40);
      g.font = "bold 30px monospace";
      g.fillStyle = "#ffd6ff";
      g.shadowColor = NEON_PINK;
      g.shadowBlur = 10;
      g.fillText("NAMI♡", 40, 80);
      g.beginPath();
      g.arc(200, 50, 16, 0, Math.PI * 2);
      g.arc(208, 44, 14, 0, Math.PI * 2, true);
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = "rgba(20,8,40,0.85)"; // taskbar
      g.fillRect(0, h - 12, w, 12);
    } else {
      g.font = "10px monospace";
      for (let i = 0; i < 12; i++) {
        g.fillStyle = i % 3 ? "#c9a4ff" : "#7df9ff";
        g.fillText(["> build laundromat.exe", "  ok 0 warnings", "#gaming  lol gg", "♪ breakcore mix 04"][i % 4], 8, 16 + i * 12);
      }
    }
  });
}

function poster(title: string, sub: string, a: string, b: string, motif: "eye" | "girl" | "ghost" | "stars") {
  return canvasTexture(200, 280, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, a);
    grad.addColorStop(1, b);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = g.fillStyle = "rgba(255,255,255,0.85)";
    g.lineWidth = 3;
    g.beginPath();
    if (motif === "eye") { g.ellipse(100, 110, 60, 28, 0, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(100, 110, 16, 0, Math.PI * 2); g.fill(); }
    if (motif === "ghost") { g.arc(100, 100, 40, Math.PI, 0); g.lineTo(140, 160); for (let i = 0; i < 4; i++) g.lineTo(130 - i * 20, 150 + (i % 2) * 10); g.lineTo(60, 160); g.closePath(); g.fill(); }
    if (motif === "girl") { g.arc(100, 95, 38, 0, Math.PI * 2); g.fill(); g.fillStyle = a; g.fillRect(58, 60, 84, 28); g.fillStyle = "#fff"; g.fillRect(62, 150, 76, 70); }
    if (motif === "stars") for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(30 + (i * 47) % 150, 40 + (i * 61) % 160, 3 + (i % 3) * 3, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = "#fff";
    g.font = "bold 22px Verdana, sans-serif";
    g.textAlign = "center";
    g.fillText(title, w / 2, h - 46);
    g.font = "12px Verdana, sans-serif";
    g.fillText(sub, w / 2, h - 24);
    // paper sheen + slight wear at the edges
    const sheen = g.createLinearGradient(0, 0, w, h);
    sheen.addColorStop(0, "rgba(255,255,255,0.08)");
    sheen.addColorStop(0.5, "rgba(255,255,255,0)");
    g.fillStyle = sheen;
    g.fillRect(0, 0, w, h);
  });
}

function leopard() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#c9935f";
    g.fillRect(0, 0, w, h);
    const r = prng(3);
    for (let i = 0; i < 70; i++) {
      const x = r() * w, y = r() * h, rad = 6 + r() * 8;
      g.fillStyle = "#7a4a2a";
      g.beginPath(); g.ellipse(x, y, rad * 0.6, rad * 0.5, r() * 3, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#1e120a";
      g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, rad, r() * 2, r() * 2 + 4.2); g.stroke();
    }
    weave(g, w, h, 0.06);
  }, [2.5, 2]);
}

/** Fine fabric weave noise on top of whatever is drawn. */
function weave(g: CanvasRenderingContext2D, w: number, h: number, strength: number) {
  const r = prng(11);
  for (let y = 0; y < h; y += 2) {
    g.fillStyle = `rgba(0,0,0,${strength * (0.5 + r() * 0.5)})`;
    g.fillRect(0, y, w, 1);
  }
  for (let i = 0; i < w * h * 0.03; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(255,255,255,${strength})` : `rgba(0,0,0,${strength})`;
    g.fillRect(r() * w, r() * h, 1, 1);
  }
}

function fabric(base: string, strength = 0.08, repeat: [number, number] = [2, 2]) {
  return canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    weave(g, w, h, strength);
  }, repeat);
}

/** Warm wooden floorboards (staggered planks, grain, seams). */
function planks() {
  return canvasTexture(512, 512, (g, w, h) => {
    const r = prng(5);
    const rows = 8, rowH = h / rows;
    for (let row = 0; row < rows; row++) {
      let x = -r() * 200;
      while (x < w) {
        const len = 180 + r() * 160;
        const l = 26 + r() * 9;
        g.fillStyle = `hsl(${12 + r() * 10}, ${28 + r() * 10}%, ${l}%)`;
        g.fillRect(x, row * rowH, len, rowH);
        // grain
        for (let k = 0; k < 14; k++) {
          g.strokeStyle = `rgba(40,20,12,${0.12 + r() * 0.15})`;
          g.lineWidth = 0.6 + r();
          const y0 = row * rowH + r() * rowH;
          g.beginPath();
          g.moveTo(x, y0);
          g.bezierCurveTo(x + len * 0.3, y0 + (r() - 0.5) * 8, x + len * 0.7, y0 + (r() - 0.5) * 8, x + len, y0 + (r() - 0.5) * 4);
          g.stroke();
        }
        g.fillStyle = "rgba(15,6,6,0.75)";
        g.fillRect(x, row * rowH, 2, rowH); // end seam
        x += len;
      }
      g.fillStyle = "rgba(15,6,6,0.8)";
      g.fillRect(0, row * rowH, w, 2); // long seam
    }
  }, [4, 2.5]);
}

/** Painted wall: faint roller texture so it isn't a flat colour. */
function wallPaint() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, w, h);
    const r = prng(9);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${0.03 + r() * 0.04})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
    }
  }, [6, 3]);
}

function catRug() {
  return canvasTexture(512, 512, (g, w, h) => {
    const r = prng(21);
    g.fillStyle = "#2a1638";
    g.fillRect(0, 0, w, h);
    // shaggy pile: lots of short strokes
    for (let i = 0; i < 9000; i++) {
      const x = r() * w, y = r() * h, a = r() * Math.PI * 2;
      g.strokeStyle = `hsla(${280 + r() * 20}, 35%, ${12 + r() * 14}%, 0.6)`;
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4); g.stroke();
    }
    g.strokeStyle = "#ecb3ef";
    g.lineWidth = 14;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath(); catPath(g, 256, 280, 140); g.stroke();
    // fuzz the outline so it reads as tufted yarn
    for (let i = 0; i < 2500; i++) {
      const x = r() * w, y = r() * h;
      g.fillStyle = `rgba(42,22,56,${0.25 * r()})`;
      g.fillRect(x, y, 2, 2);
    }
  });
}

function keyboardKeys() {
  return canvasTexture(256, 80, (g, w, h) => {
    g.fillStyle = "#120c1f";
    g.fillRect(0, 0, w, h);
    for (let row = 0; row < 5; row++)
      for (let k = 0; k < 15; k++) {
        const x = 4 + k * 16.6, y = 4 + row * 15;
        const hue = 270 + (k + row) * 6;
        g.fillStyle = `hsl(${hue}, 90%, 70%)`;
        g.fillRect(x, y, 14, 12);
        g.fillStyle = "#1c1430";
        g.fillRect(x + 2, y + 2, 10, 8);
      }
  });
}

function polaroid(seed: number) {
  return canvasTexture(64, 76, (g) => {
    const r = prng(seed);
    g.fillStyle = "#f4f0f6";
    g.fillRect(0, 0, 64, 76);
    const grd = g.createLinearGradient(0, 4, 0, 60);
    grd.addColorStop(0, `hsl(${260 + r() * 80}, 60%, ${40 + r() * 20}%)`);
    grd.addColorStop(1, `hsl(${300 + r() * 60}, 70%, ${55 + r() * 20}%)`);
    g.fillStyle = grd;
    g.fillRect(5, 5, 54, 54);
    g.fillStyle = "rgba(255,255,255,0.8)";
    for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(12 + r() * 40, 14 + r() * 36, 3 + r() * 7, 0, Math.PI * 2); g.fill(); }
  });
}

function clockFace() {
  return canvasTexture(64, 24, (g) => {
    g.fillStyle = "#08040e";
    g.fillRect(0, 0, 64, 24);
    g.fillStyle = "#ff5fd2";
    g.font = "bold 16px monospace";
    g.fillText("02:14", 6, 18);
  });
}

// ---------------------------------------------------------------- room

export interface Room {
  group: THREE.Group;
  /** The one light that casts shadows in "high". */
  keyLight: THREE.DirectionalLight;
  update(t: number): void;
  /** Where Nami stands, so glows right behind her can fade instead of shining through her. */
  near?(x: number, z: number): void;
  /**
   * Walls of the room (world box). Photo mode keeps its free camera inside it, so you can look
   * all around her without ending up behind a wall. Rooms without walls (the beach) leave it out.
   */
  interior?: { min: [number, number, number]; max: [number, number, number] };
  /** Called every frame with the camera position, e.g. to hide the wall the camera stands behind. */
  viewFrom?(x: number, y: number, z: number): void;
  /** Scene background colour and fog for this room (default: the bedroom's purple). */
  background?: THREE.ColorRepresentation;
  fog?: { color: THREE.ColorRepresentation; near: number; far: number };
}

export function buildRoom(quality: RoomQuality = "high"): Room {
  const hi = quality === "high";
  const group = new THREE.Group();
  const add = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, ry = 0, parent: THREE.Object3D = group): T => {
    o.position.set(x, y, z);
    o.rotation.y = ry;
    parent.add(o);
    return o;
  };

  // materials: PBR in high, Lambert in low (much cheaper per pixel)
  type MatOpts = { map?: THREE.Texture; rough?: number; metal?: number; emissive?: THREE.ColorRepresentation; emissiveIntensity?: number; side?: THREE.Side; transparent?: boolean; opacity?: number };
  const mat = (color: THREE.ColorRepresentation, o: MatOpts = {}): THREE.Material => {
    const common = { color, map: o.map ?? null, side: o.side ?? THREE.FrontSide, transparent: o.transparent ?? false, opacity: o.opacity ?? 1 };
    const em = o.emissive !== undefined ? { emissive: new THREE.Color(o.emissive), emissiveIntensity: o.emissiveIntensity ?? 1 } : {};
    if (!hi) return new THREE.MeshLambertMaterial({ ...common, ...em });
    const m = new THREE.MeshStandardMaterial({ ...common, ...em, roughness: o.rough ?? 0.8, metalness: o.metal ?? 0 });
    // Lit surfaces stay under the bloom threshold (1.0): only the neon (unlit, above 1) glows,
    // so a lamp or the key light can't blow the bed or the furniture out into a haze.
    if (o.emissive === undefined) capBrightness(m);
    return m;
  };
  /** Unlit "light-emitting" material; values above 1 bloom in high quality. */
  const lit = (color: THREE.ColorRepresentation, boost = 1, extra: THREE.MeshBasicMaterialParameters = {}) => {
    const m = new THREE.MeshBasicMaterial({ ...extra });
    m.color.set(color).multiplyScalar(hi ? boost : 1);
    return m;
  };

  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0, parent?: THREE.Object3D) =>
    add(new THREE.Mesh(geo, m), x, y, z, ry, parent);
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry = 0, parent?: THREE.Object3D) =>
    mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z, ry, parent);
  /** Rounded box: soft edges catch light and read as real furniture. */
  const rbox = (w: number, h: number, d: number, radius: number, m: THREE.Material, x: number, y: number, z: number, ry = 0, parent?: THREE.Object3D) =>
    mesh(new RoundedBoxGeometry(w, h, d, hi ? 3 : 2, Math.min(radius, w / 2, h / 2, d / 2) - 1e-4), m, x, y, z, ry, parent);
  const cyl = (rt: number, rb: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 16, parent?: THREE.Object3D) =>
    mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z, 0, parent);
  const sphere = (r: number, m: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D) =>
    mesh(new THREE.SphereGeometry(r, hi ? 20 : 12, hi ? 14 : 8), m, x, y, z, 0, parent);
  const plane = (w: number, h: number, m: THREE.Material, x: number, y: number, z: number, ry = 0, parent?: THREE.Object3D) =>
    mesh(new THREE.PlaneGeometry(w, h), m, x, y, z, ry, parent);
  const noShadow = <T extends THREE.Object3D>(o: T) => { o.userData.noShadow = true; return o; };

  const glowTex = glowTexture();
  const glows: { s: THREE.Sprite; base: number }[] = [];
  let herX = 0, herZ = 0;
  const glow = (color: THREE.ColorRepresentation, size: number, x: number, y: number, z: number, opacity = 0.6) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color, transparent: true, opacity: hi ? opacity * 0.55 : opacity, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    s.scale.set(size, size, 1);
    // Drawn before everything else see-through: her VRoid clothes don't write depth, so a
    // glow behind her would otherwise be added on top of her (the white blow-out at the CRT).
    s.renderOrder = -1;
    glows.push({ s, base: s.material.opacity });
    return noShadow(add(s, x, y, z));
  };
  const shadowTex = contactShadowTexture();
  /** Soft contact shadow on the floor (sells "standing on the floor" in both qualities). */
  const contact = (w: number, d: number, x: number, z: number, opacity = 0.55) => {
    const p = plane(w, d, new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity, depthWrite: false }), x, 0.004, z);
    p.rotation.x = -Math.PI / 2;
    p.renderOrder = 1;
    return noShadow(p);
  };

  const frameMat = mat(0x0e0a14, { rough: 0.5 });
  const framed = (tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, ry: number) => {
    const g = new THREE.Group();
    rbox(w + 0.03, h + 0.03, 0.015, 0.004, frameMat, 0, 0, 0, 0, g);
    plane(w, h, mat(0xffffff, { map: tex, rough: 0.35 }), 0, 0, 0.0085, 0, g);
    add(g, x, y, z, ry);
  };
  // Layout (matches the reference): desk + chair on the left with game shelves
  // and the neon cat above; a wooden cubby unit with the CRT in the middle; the
  // window back-right with the bed coming out from under it toward the viewer;
  // posters covering the right wall; a low table in the front-right corner.

  // ------------------------------------------------------------ shell
  const paint = wallPaint();
  const wallMat = mat(0x4a2f6e, { map: paint, rough: 0.95 });
  const back = plane(8, 3.2, wallMat, 0, 1.6, -1.6);
  const left = plane(4.5, 3.2, wallMat, -2.3, 1.6, 0.6, Math.PI / 2);
  const right = plane(4.5, 3.2, wallMat, 2.4, 1.6, 0.6, -Math.PI / 2);
  const floor = plane(8, 5, mat(0xa58a88, { map: planks(), rough: 0.5 }), 0, 0, 0.5);
  floor.rotation.x = -Math.PI / 2;
  const ceiling = plane(8, 5, mat(0x24163a, { rough: 1 }), 0, 2.75, 0.5);
  ceiling.rotation.x = Math.PI / 2;
  noShadow(ceiling);
  const trimMat = mat(0x2a1a3e, { rough: 0.6 });
  box(4.7, 0.09, 0.02, trimMat, 0.05, 0.045, -1.59);
  box(0.02, 0.09, 4.5, trimMat, -2.29, 0.045, 0.6);
  box(0.02, 0.09, 4.5, trimMat, 2.39, 0.045, 0.6);
  const ledMat = lit(0xff4fd8, 2.2);
  noShadow(box(4.7, 0.012, 0.012, ledMat, 0.05, 2.7, -1.58));
  noShadow(box(0.012, 0.012, 4.5, ledMat, -2.28, 2.7, 0.6));
  noShadow(box(0.012, 0.012, 4.5, ledMat, 2.38, 2.7, 0.6));
  glow(0xff4fd8, 2.2, 0, 2.65, -1.5, 0.18);

  // shaggy cat rug in the middle of the floor
  const rug = mesh(new THREE.CylinderGeometry(1, 1, 0.016, 48, 1, true), mat(0x24122f, { rough: 1 }), -0.15, 0.008, 0.15);
  rug.scale.set(0.95, 1, 0.72);
  const rugTop = mesh(new THREE.CircleGeometry(1, 48), mat(0xffffff, { map: catRug(), rough: 1 }), 0, 0.0081, 0, 0, rug);
  rugTop.rotation.set(-Math.PI / 2, 0, Math.PI);
  rugTop.userData.noCast = true;
  rug.userData.noCast = true;

  const handleMat = mat(0x3a2f4a, { metal: 0.7, rough: 0.3 });
  const chrome = mat(0x1a1720, { metal: 0.8, rough: 0.3 });
  const woodMat = mat(0x8a5f4a, { rough: 0.55 });
  const woodDark = mat(0x4a3228, { rough: 0.7 });
  const q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();

  // ------------------------------------------------------------ window (back-right)
  const winX = 1.4, winY = 1.6;
  plane(1.25, 0.95, new THREE.MeshBasicMaterial({ map: skyline() }), winX, winY, -1.595);
  const frame = mat(0x2a1d3a, { rough: 0.5 });
  box(1.37, 0.06, 0.07, frame, winX, winY + 0.5, -1.565);
  box(1.45, 0.05, 0.16, frame, winX, winY - 0.5, -1.53); // sill
  box(0.05, 0.98, 0.07, frame, winX - 0.66, winY, -1.565);
  box(0.05, 0.98, 0.07, frame, winX + 0.66, winY, -1.565);
  box(0.03, 0.95, 0.04, frame, winX, winY, -1.575);
  const slatMat = mat(0x5a4078, { rough: 0.6 });
  for (let i = 0; i < 12; i++) box(1.28, 0.012, 0.035, slatMat, winX, winY + 0.45 - i * 0.026, -1.555).rotation.x = 0.6;
  box(1.3, 0.02, 0.04, slatMat, winX, winY + 0.15, -1.55); // bottom rail of the half-lowered blinds
  glow(0xd05cff, 1.8, winX, winY - 0.2, -1.5, 0.25);

  // star string lights: from above the middle shelf across the window
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.018 : 0.042, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const starMat = lit(0xffd76a, 1.6);
  const stars = new THREE.InstancedMesh(new THREE.ShapeGeometry(starShape), starMat, 16);
  const starPts: THREE.Vector3[] = [];
  for (let i = 0; i < 16; i++) {
    const u = i / 15, x = 0.35 + u * 1.95, y = 2.42 - Math.sin(u * Math.PI * 2.5) ** 2 * 0.12;
    stars.setMatrixAt(i, m4.makeTranslation(x, y - 0.04, -1.56));
    starPts.push(new THREE.Vector3(x, y, -1.565));
  }
  noShadow(stars);
  group.add(stars);
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(starPts), new THREE.LineBasicMaterial({ color: 0x1a1022 })));

  // ------------------------------------------------------------ game shelves + neon cat (above the desk)
  const shelfMat = mat(0xeee6fa, { rough: 0.5 });
  const cases = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.19, 0.14), mat(0xffffff, { rough: 0.35 }), 120);
  const caseColors = [0x15131c, 0x23203a, 0x0d0d14, 0x2b2350, 0x3b1530, 0x1d2a4a, 0xd9d4e6];
  let n = 0;
  for (const shelfY of [1.6, 2.02]) {
    rbox(1.25, 0.035, 0.26, 0.008, shelfMat, -1.65, shelfY, -1.46);
    for (const bx of [-2.15, -1.15]) box(0.02, 0.12, 0.02, mat(0x2b2238, { metal: 0.5, rough: 0.4 }), bx, shelfY - 0.07, -1.56);
    let x = -2.22;
    while (x < -1.25 && n < 120) {
      if ((n * 7) % 23 === 0) { cases.setMatrixAt(n, m4.makeScale(0, 0, 0)); x += 0.06; n++; continue; } // gap (an unset instance would sit at the origin: that was the "bar" in the rug)
      cases.setMatrixAt(n, m4.compose(p.set(x, shelfY + 0.113, -1.45), q.identity(), sc.set(1, 1, 1)));
      cases.setColorAt(n, col.setHex(caseColors[(n * 5) % caseColors.length]));
      x += 0.033;
      n++;
    }
  }
  cases.count = n;
  group.add(cases);
  for (let i = 0; i < 3; i++) rbox(0.2, 0.03, 0.15, 0.004, mat([0xb48cff, 0xff8ad8, 0x2b2350][i], { rough: 0.7 }), -1.15, 1.635 + i * 0.031, -1.45, 0.1 * i);
  const fig = new THREE.Group();
  cyl(0.03, 0.035, 0.01, mat(0x111111), 0, 0.005, 0, 12, fig);
  mesh(new THREE.CapsuleGeometry(0.018, 0.05, 4, 8), mat(0x7df9ff, { rough: 0.3 }), 0, 0.05, 0, 0, fig);
  sphere(0.02, mat(0xffe0f0, { rough: 0.4 }), 0, 0.1, 0, fig);
  add(fig, -1.15, 2.04, -1.44);
  rbox(0.14, 0.09, 0.14, 0.01, mat(0x16121e, { rough: 0.4 }), -1.15, 1.75, -1.45); // console box

  const catSign = noShadow(plane(0.5, 0.5, lit(0xffffff, 1.9, { map: neonCatSign(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), -0.82, 2.33, -1.578));
  noShadow(rbox(0.54, 0.54, 0.01, 0.02, mat(0xffffff, { transparent: true, opacity: 0.08, rough: 0.1 }), -0.82, 2.33, -1.588));
  const catGlow = glow(0xff3fd2, 1.1, -0.82, 2.32, -1.5, 0.45);

  // vines from the shelves and over the CRT
  const leafGeo = new THREE.CircleGeometry(0.024, 6);
  leafGeo.scale(1, 1.5, 1);
  const leaves = new THREE.InstancedMesh(leafGeo, mat(0x6a9a3e, { side: THREE.DoubleSide, rough: 0.7 }), 360);
  let li = 0;
  const vine = (x0: number, y0: number, z0: number, len: number) => {
    for (let k = 0; k < len && li < 360; k++) {
      p.set(x0 + Math.sin(k * 0.9) * 0.035 + (k % 2 ? 0.025 : -0.025), y0 - k * 0.05, z0 + 0.012 * Math.sin(k));
      e.set(0.3 * Math.sin(k * 1.3), 0.6 * Math.cos(k), (k % 2 ? 1 : -1) * 0.7);
      sc.setScalar(0.8 + ((k * 13) % 5) * 0.08);
      leaves.setMatrixAt(li, m4.compose(p, q.setFromEuler(e), sc));
      leaves.setColorAt(li, col.setHSL(0.25 + (k % 3) * 0.03, 0.5, 0.4 + (k % 2) * 0.08));
      li++;
    }
  };
  vine(-2.2, 2.0, -1.32, 14); vine(-1.75, 2.0, -1.32, 8); vine(-1.3, 2.0, -1.32, 16);
  vine(-2.0, 1.58, -1.32, 9); vine(-1.45, 1.58, -1.32, 6);
  vine(-0.5, 1.72, -1.33, 18); vine(0.32, 1.72, -1.33, 22); vine(-0.1, 2.6, -1.52, 10);
  vine(0.6, 2.6, -1.52, 12); vine(2.2, 2.55, -1.52, 16);
  leaves.count = li;
  group.add(leaves);

  // ------------------------------------------------------------ desk (left, along the back wall)
  const deskMat = mat(0xe6def2, { rough: 0.45 });
  rbox(1.52, 0.04, 0.62, 0.012, deskMat, -1.5, 0.76, -1.27);
  rbox(0.04, 0.74, 0.56, 0.01, deskMat, -2.24, 0.37, -1.27);
  rbox(0.42, 0.74, 0.56, 0.01, deskMat, -0.97, 0.37, -1.27); // drawer unit on the right
  for (let i = 0; i < 4; i++) {
    rbox(0.38, 0.16, 0.015, 0.006, mat(0xd9cfe8, { rough: 0.45 }), -0.97, 0.1 + i * 0.178, -0.985);
    rbox(0.12, 0.012, 0.015, 0.005, handleMat, -0.97, 0.15 + i * 0.178, -0.97);
  }
  const deskPad = plane(0.95, 0.38, mat(0x1d1430, { rough: 0.95 }), -1.5, 0.7815, -1.12);
  deskPad.rotation.x = -Math.PI / 2;
  rbox(0.46, 0.025, 0.15, 0.006, mat(0x1b1530, { rough: 0.4 }), -1.55, 0.795, -1.07);
  const keys = noShadow(plane(0.44, 0.135, lit(0xffffff, 1.25, { map: keyboardKeys() }), -1.55, 0.8085, -1.07));
  keys.rotation.x = -Math.PI / 2;
  sphere(0.035, mat(0x221a33, { rough: 0.3 }), -1.17, 0.79, -1.07).scale.set(0.8, 0.45, 1.2);
  const bezel = mat(0x121018, { rough: 0.35, metal: 0.2 });
  const mon = (x: number, z: number, ry: number, main: boolean) => {
    const g = new THREE.Group();
    rbox(0.66, 0.4, 0.025, 0.012, bezel, 0, 0, 0, 0, g);
    rbox(0.3, 0.2, 0.04, 0.02, bezel, 0, 0, -0.03, 0, g);
    noShadow(plane(0.63, 0.365, lit(0xffffff, 1.15, { map: monitorScreen(main) }), 0, 0.006, 0.0135, 0, g));
    box(0.04, 0.2, 0.03, bezel, 0, -0.25, -0.04, 0, g);
    rbox(0.22, 0.015, 0.16, 0.007, bezel, 0, -0.28, -0.02, 0, g);
    add(g, x, 1.07, z, ry);
  };
  mon(-1.45, -1.42, 0, true);
  mon(-1.98, -1.2, 0.55, false); // angled in, clear of the left wall (x=-2.3) and in front of the main one
  noShadow(box(1.4, 0.01, 0.01, lit(0xb26bff, 2.4), -1.5, 0.79, -1.57));
  glow(0x9b5cff, 1.2, -1.5, 1.05, -1.45, 0.35);
  // speaker + lava lamp on the drawer side, a figure, mic arm from the left
  rbox(0.15, 0.25, 0.15, 0.02, mat(0x1a1622, { rough: 0.6 }), -1.03, 0.905, -1.4);
  mesh(new THREE.CircleGeometry(0.048, 18), mat(0x2c2a36, { rough: 0.9 }), -1.03, 0.88, -1.324);
  mesh(new THREE.CircleGeometry(0.02, 12), mat(0x2c2a36, { rough: 0.9 }), -1.03, 0.97, -1.324);
  noShadow(cyl(0.035, 0.06, 0.24, new THREE.MeshBasicMaterial({ color: 0x9b2bd6, transparent: true, opacity: 0.55 }), -0.86, 0.94, -1.2, 16));
  cyl(0.06, 0.07, 0.08, mat(0x2a2a33, { metal: 0.6, rough: 0.3 }), -0.86, 0.82, -1.2, 16);
  mesh(new THREE.ConeGeometry(0.035, 0.07, 16), mat(0x2a2a33, { metal: 0.6, rough: 0.3 }), -0.86, 1.09, -1.2);
  const blobMat = lit(0xff6ad5, 1.8);
  const blobs = [0, 1, 2].map(() => noShadow(sphere(0.022, blobMat, -0.86, 0.9, -1.2)));
  const lavaGlow = glow(0xff4fd8, 0.55, -0.86, 0.95, -1.15, 0.5);
  const fig2 = fig.clone();
  add(fig2, -1.12, 0.78, -1.3);
  const armMat = mat(0x141414, { metal: 0.6, rough: 0.35 });
  cyl(0.03, 0.03, 0.05, armMat, -2.18, 0.8, -1.5, 10);
  const a1 = box(0.018, 0.018, 0.42, armMat, -2.15, 1.0, -1.38);
  a1.rotation.x = 0.9;
  const a2 = box(0.018, 0.018, 0.4, armMat, -2.05, 1.18, -1.1);
  a2.rotation.set(-0.3, -0.45, 0);
  const mic = mesh(new THREE.CapsuleGeometry(0.034, 0.1, 4, 12), mat(0x222222, { metal: 0.3, rough: 0.3 }), -1.95, 1.12, -0.93);
  mic.rotation.x = 0.4;
  // PC tower under the desk with a glow strip
  rbox(0.2, 0.45, 0.45, 0.01, mat(0x15111d, { rough: 0.35 }), -2.05, 0.23, -1.3);
  noShadow(box(0.005, 0.38, 0.01, lit(0xff4fd8, 2.2), -1.948, 0.23, -1.08));

  // ------------------------------------------------------------ gaming chair (front-left, faces the desk)
  const chair = new THREE.Group();
  const leather = mat(0x2a2236, { rough: 0.45 });
  const leatherPink = mat(0xf3e9ff, { rough: 0.5 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    rbox(0.29, 0.035, 0.05, 0.012, chrome, Math.cos(a) * 0.14, 0.085, Math.sin(a) * 0.14, -a, chair);
    sphere(0.026, mat(0x0c0a10, { rough: 0.5 }), Math.cos(a) * 0.28, 0.03, Math.sin(a) * 0.28, chair);
  }
  cyl(0.045, 0.05, 0.12, chrome, 0, 0.15, 0, 14, chair);
  cyl(0.022, 0.022, 0.22, mat(0x9a96a6, { metal: 0.9, rough: 0.2 }), 0, 0.3, 0, 12, chair);
  rbox(0.38, 0.05, 0.36, 0.015, chrome, 0, 0.41, 0, 0, chair);
  rbox(0.52, 0.1, 0.5, 0.045, leather, 0, 0.48, 0, 0, chair);
  for (const s of [-1, 1]) rbox(0.08, 0.08, 0.48, 0.035, leatherPink, s * 0.25, 0.53, 0, 0, chair);
  for (const s of [-1, 1]) {
    box(0.04, 0.2, 0.05, chrome, s * 0.31, 0.6, 0.02, 0, chair);
    rbox(0.08, 0.035, 0.26, 0.015, leather, s * 0.31, 0.71, -0.02, 0, chair);
  }
  const backrest = new THREE.Group();
  rbox(0.5, 0.82, 0.1, 0.045, leather, 0, 0.41, 0, 0, backrest);
  for (const s of [-1, 1]) rbox(0.09, 0.72, 0.13, 0.04, leatherPink, s * 0.245, 0.37, -0.02, s * 0.25, backrest);
  rbox(0.28, 0.13, 0.08, 0.05, leatherPink, 0, 0.72, -0.075, 0, backrest);
  rbox(0.3, 0.12, 0.07, 0.05, leatherPink, 0, 0.2, -0.07, 0, backrest);
  noShadow(plane(0.17, 0.21, lit(0xffffff, 1.6, { map: canvasTexture(64, 80, (g) => {
    g.clearRect(0, 0, 64, 80);
    neon(g, "#ffb3ec", 2, () => {
      g.ellipse(22, 22, 6, 18, -0.15, 0, Math.PI * 2);
      g.moveTo(48, 22); g.ellipse(42, 22, 6, 18, 0.15, 0, Math.PI * 2);
      g.moveTo(52, 56); g.arc(32, 56, 20, 0, Math.PI * 2);
    });
  }), transparent: true }), 0, 0.5, 0.0515, 0, backrest));
  backrest.position.set(0, 0.52, 0.25);
  backrest.rotation.x = -0.12;
  chair.add(backrest);
  chair.name = "gamerChair"; // swivels round when she sits (stage.ts / sitting.ts)
  add(chair, -1.55, 0, -0.42, 0.55);
  contact(0.75, 0.75, -1.55, -0.42, 0.5);

  // ------------------------------------------------------------ wooden cubby unit + CRT (middle)
  const unitX = -0.1;
  rbox(1.0, 0.03, 0.4, 0.008, woodMat, unitX, 0.94, -1.38);
  rbox(1.0, 0.03, 0.4, 0.008, woodMat, unitX, 0.05, -1.38);
  for (const dx of [-0.485, 0, 0.485]) rbox(0.03, 0.9, 0.4, 0.008, woodMat, unitX + dx, 0.495, -1.38);
  for (const y of [0.35, 0.65]) box(0.96, 0.02, 0.38, woodMat, unitX, y, -1.38);
  box(0.98, 0.9, 0.01, woodDark, unitX, 0.495, -1.575);
  const consoleBox = (w: number, h: number, c: number, x: number, y: number) => rbox(w, h, 0.26, 0.012, mat(c, { rough: 0.35 }), x, y, -1.36);
  consoleBox(0.36, 0.07, 0xdedbe6, unitX - 0.24, 0.7);   // grey console
  consoleBox(0.34, 0.06, 0x141418, unitX - 0.24, 0.4);   // black console
  consoleBox(0.3, 0.08, 0xe9e4f2, unitX - 0.24, 0.1);    // white console
  for (let i = 0; i < 6; i++) rbox(0.015, 0.17, 0.13, 0.003, mat(caseColors[i % caseColors.length], { rough: 0.4 }), unitX + 0.06 + i * 0.02, 0.15, -1.38);
  // a white cat plush peeking from a cubby
  const peek = new THREE.Group();
  const peekMat = mat(0xfaf6ff, { map: fabric("#ffffff", 0.08), rough: 1 });
  sphere(0.1, peekMat, 0, 0, 0, peek).scale.set(1.2, 1, 0.9);
  for (const s of [-1, 1]) mesh(new THREE.ConeGeometry(0.03, 0.06, 4), peekMat, s * 0.07, 0.09, 0, 0, peek);
  for (const s of [-1, 1]) noShadow(sphere(0.01, mat(0x15101c, { rough: 0.2 }), s * 0.04, 0.0, 0.088, peek));
  noShadow(sphere(0.012, mat(0xff4f9a), 0.07, 0.07, 0.05, peek)); // bow-less: a little pink flower
  add(peek, unitX + 0.24, 0.75, -1.33);
  // tiny glowing screen in the bottom-right cubby
  noShadow(plane(0.2, 0.22, lit(0xffffff, 1.4, { map: polaroid(77) }), unitX + 0.3, 0.2, -1.4));
  noShadow(box(0.96, 0.01, 0.01, lit(0xff4fd8, 2.2), unitX, 0.02, -1.18)); // LED under the unit
  // wall shelf above the CRT with a console and a box
  rbox(0.9, 0.03, 0.26, 0.008, shelfMat, unitX, 1.72, -1.47);
  consoleBox(0.3, 0.12, 0x17131f, unitX - 0.15, 1.8);
  rbox(0.14, 0.2, 0.14, 0.01, mat(0x221a33, { rough: 0.4 }), unitX + 0.22, 1.84, -1.46);
  // CRT: rounded front, tapered tube behind
  const crt = new THREE.Group();
  const shell = mat(0x2b2733, { rough: 0.45 });
  rbox(0.52, 0.44, 0.2, 0.03, shell, 0, 0, 0.1, 0, crt);
  const tube = mesh(new THREE.CylinderGeometry(0.13, 0.28, 0.2, 4, 1), shell, 0, 0.01, -0.09, 0, crt);
  tube.rotation.set(Math.PI / 2, Math.PI / 4, 0);
  tube.scale.set(1, 1, 0.82);
  rbox(0.45, 0.35, 0.02, 0.02, mat(0x0f0c14, { rough: 0.3 }), 0, 0.02, 0.2, 0, crt);
  const screenTex = canvasTexture(128, 96, () => {});
  noShadow(plane(0.4, 0.3, lit(0xffffff, 1.2, { map: screenTex }), 0, 0.02, 0.212, 0, crt));
  for (let i = 0; i < 3; i++) cyl(0.008, 0.008, 0.01, mat(0x5a5466), -0.18 + i * 0.03, -0.19, 0.2, 8, crt).rotation.x = Math.PI / 2;
  noShadow(sphere(0.006, lit(0x4dff9c, 2), 0.19, -0.19, 0.205, crt));
  add(crt, unitX - 0.05, 1.18, -1.4);
  glow(0x9fa8ff, 0.9, unitX, 1.2, -1.1, 0.3);
  contact(1.2, 0.55, unitX, -1.35, 0.6);
  framed(poster("STARCORE", "vol. 2", "#3a1d7a", "#ff4fd8", "stars"), 0.28, 0.4, -0.75, 1.42, -1.59, 0);
  framed(poster("MIDNIGHT", "idol club", "#ff8ad8", "#3a1d7a", "girl"), 0.24, 0.34, 0.52, 1.36, -1.59, 0);

  // ------------------------------------------------------------ nightstand + lamp
  const nsX = 0.63;
  rbox(0.34, 0.55, 0.34, 0.015, mat(0xd8d0e6, { rough: 0.5 }), nsX, 0.275, -1.4);
  box(0.3, 0.015, 0.3, mat(0xcac0da), nsX, 0.2, -1.4);
  rbox(0.24, 0.05, 0.2, 0.01, mat(0xe4e0ec, { rough: 0.4 }), nsX, 0.58, -1.42); // little console on top
  cyl(0.045, 0.055, 0.025, mat(0x2a2236, { metal: 0.5, rough: 0.3 }), nsX - 0.08, 0.618, -1.47, 16);
  cyl(0.007, 0.007, 0.16, mat(0x2a2236, { metal: 0.5, rough: 0.3 }), nsX - 0.08, 0.7, -1.47, 8);
  noShadow(mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.13, 20, 1, true), lit(0xff9ae6, 1.15, { side: THREE.DoubleSide }), nsX - 0.08, 0.82, -1.47));
  const clock = new THREE.Group();
  rbox(0.1, 0.045, 0.045, 0.01, mat(0x16121e, { rough: 0.4 }), 0, 0, 0, 0, clock);
  noShadow(plane(0.085, 0.032, lit(0xffffff, 1.5, { map: clockFace() }), 0, 0, 0.0231, 0, clock));
  add(clock, nsX + 0.08, 0.628, -1.33, -0.3);
  glow(0xff8ad8, 0.7, nsX - 0.08, 0.82, -1.4, 0.55);
  contact(0.5, 0.5, nsX, -1.38, 0.5);

  // ------------------------------------------------------------ bed (head under the window, foot toward the viewer)
  const bedX = 1.62, bedZ = -0.6, bedW = 1.45, bedL = 1.9;
  const bedFrame = mat(0x3a2a4a, { rough: 0.5 });
  rbox(bedW + 0.04, 0.22, bedL, 0.03, bedFrame, bedX, 0.17, bedZ);
  for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) cyl(0.025, 0.02, 0.07, chrome, bedX + lx * (bedW / 2 - 0.05), 0.035, bedZ + lz * (bedL / 2 - 0.05), 10);
  rbox(bedW + 0.04, 0.4, 0.06, 0.03, bedFrame, bedX, 0.48, bedZ - bedL / 2 + 0.01); // low headboard
  rbox(bedW, 0.2, bedL - 0.06, 0.06, mat(0xf2ecfa, { map: fabric("#ffffff", 0.05), rough: 0.95 }), bedX, 0.38, bedZ + 0.02); // mattress
  const sheet = mat(0xcbb6e6, { map: fabric("#ffffff", 0.07, [3, 3]), rough: 0.95 });
  rbox(bedW + 0.03, 0.05, 1.35, 0.025, sheet, bedX, 0.5, bedZ + 0.25); // duvet
  rbox(0.03, 0.22, 1.35, 0.014, sheet, bedX - bedW / 2 - 0.02, 0.4, bedZ + 0.25); // duvet hanging over the side
  const throwMat = mat(0xffffff, { map: leopard(), rough: 0.95 });
  rbox(1.2, 0.045, 1.05, 0.022, throwMat, bedX - 0.1, 0.545, bedZ + 0.35); // leopard throw
  rbox(0.03, 0.3, 1.05, 0.014, throwMat, bedX - 0.72, 0.42, bedZ + 0.35); // ...draping off the side
  rbox(1.2, 0.18, 0.03, 0.014, throwMat, bedX - 0.1, 0.46, bedZ + 0.89); // ...and off the foot
  // pillows against the headboard (resting ON the mattress)
  const pillow = (x: number, color: number, tilt: number) => {
    const pl = rbox(0.6, 0.3, 0.16, 0.07, mat(color, { map: fabric("#ffffff", 0.06), rough: 0.95 }), x, 0.62, bedZ - bedL / 2 + 0.16);
    pl.rotation.set(-0.35, 0, tilt);
    pl.scale.set(1, 1, 0.8);
  };
  pillow(bedX - 0.35, 0xf5eefc, 0.04);
  pillow(bedX + 0.33, 0xe3d6f2, -0.04);
  const bigStar = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.075 : 0.16, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) bigStar.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else bigStar.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const starGeo = new THREE.ExtrudeGeometry(bigStar, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: hi ? 4 : 2 });
  const starPillow = mesh(starGeo, mat(0xff7ad9, { emissive: 0xff3fc8, emissiveIntensity: hi ? 0.45 : 0.25, rough: 0.9 }), bedX + 0.62, 0.7, bedZ - 0.45, -0.6);
  starPillow.rotation.x = -0.25;
  glow(0xff5fcf, 0.6, bedX + 0.62, 0.7, bedZ - 0.35, 0.35);

  // plushies SITTING on the bed in front of the pillows
  const plushBody = (m: THREE.Material, g: THREE.Group) => {
    sphere(0.085, m, 0, 0.075, 0, g).scale.set(1, 0.95, 0.85);
    for (const s of [-1, 1]) {
      sphere(0.028, m, s * 0.04, 0.025, 0.07, g).scale.set(1, 0.8, 1.2);
      sphere(0.022, m, s * 0.075, 0.07, 0.04, g);
    }
    sphere(0.09, m, 0, 0.205, 0.01, g).scale.set(1.15, 0.95, 0.95);
  };
  const cat = new THREE.Group();
  const catMat = mat(0x221b2c, { map: fabric("#ffffff", 0.12), rough: 1 });
  plushBody(catMat, cat);
  for (const s of [-1, 1]) mesh(new THREE.ConeGeometry(0.034, 0.07, 4), catMat, s * 0.058, 0.295, 0, 0, cat).rotation.z = -s * 0.3;
  const tail = mesh(new THREE.TorusGeometry(0.07, 0.016, 8, 16, Math.PI * 1.1), catMat, 0.04, 0.04, -0.06, 0, cat);
  tail.rotation.set(Math.PI / 2, 0, 0.4);
  noShadow(plane(0.12, 0.045, new THREE.MeshBasicMaterial({ map: canvasTexture(64, 24, (g) => {
    g.clearRect(0, 0, 64, 24);
    g.strokeStyle = "#ff8ad8"; g.lineWidth = 3;
    for (const cx of [14, 50]) { g.beginPath(); g.moveTo(cx - 6, 6); g.lineTo(cx + 6, 18); g.moveTo(cx + 6, 6); g.lineTo(cx - 6, 18); g.stroke(); }
  }), transparent: true }), 0, 0.21, 0.097, 0, cat));
  add(cat, bedX - 0.3, 0.52, bedZ - 0.62, 0.35);
  const bun = new THREE.Group();
  const bunMat = mat(0xfaf6ff, { map: fabric("#ffffff", 0.08), rough: 1 });
  plushBody(bunMat, bun);
  for (const s of [-1, 1]) {
    const ear = mesh(new THREE.CapsuleGeometry(0.022, 0.1, 4, 10), bunMat, s * 0.035, 0.34, -0.01, 0, bun);
    ear.rotation.z = -0.18 * s;
    ear.scale.set(1, 1, 0.6);
    cyl(0.034, 0.034, 0.025, mat(0xb26bff, { rough: 0.4 }), s * 0.103, 0.205, 0.01, 14, bun).rotation.z = Math.PI / 2;
  }
  mesh(new THREE.TorusGeometry(0.105, 0.009, 6, 18, Math.PI), mat(0x2a2236, { rough: 0.4 }), 0, 0.205, 0.01, 0, bun);
  for (const s of [-1, 1]) noShadow(sphere(0.011, mat(0x15101c, { rough: 0.2 }), s * 0.035, 0.215, 0.09, bun));
  noShadow(sphere(0.008, mat(0xff8ac8), 0, 0.19, 0.098, bun));
  add(bun, bedX + 0.15, 0.52, bedZ - 0.62, 0.15);
  noShadow(box(bedW, 0.01, 0.01, lit(0xff4fd8, 2.2), bedX, 0.06, bedZ + bedL / 2 + 0.005)); // LED under the bed
  contact(bedW + 0.3, bedL + 0.2, bedX, bedZ, 0.45);

  // ------------------------------------------------------------ poster wall (right)
  framed(poster("SPIRAL HILL", "a quiet town", "#1a1a22", "#4a3a5a", "ghost"), 0.42, 0.58, 2.385, 2.12, -1.15, -Math.PI / 2);
  framed(poster("MECHA DUSK", "episode 26", "#f2efe6", "#c9c2d8", "eye"), 0.42, 0.58, 2.385, 2.12, -0.62, -Math.PI / 2);
  framed(poster("LAUNDR0MAT", "spin cycle of fear", "#2b0f2e", "#ff5e9a", "eye"), 0.38, 0.5, 2.385, 1.5, -1.15, -Math.PI / 2);
  framed(poster("MOON ARCADE", "insert heart", "#ffb02e", "#ff5e3a", "girl"), 0.38, 0.5, 2.385, 1.5, -0.62, -Math.PI / 2);
  framed(poster("GHOST LOOP 3", "now on disc", "#3a1d7a", "#7df9ff", "ghost"), 0.32, 0.44, 2.385, 1.82, -0.12, -Math.PI / 2);

  // ------------------------------------------------------------ low table (front-right) with neon pixel invader
  const tX = 1.68, tZ = 0.95;
  const tableMat = mat(0x3a2a48, { rough: 0.45 });
  rbox(0.8, 0.04, 0.5, 0.012, tableMat, tX, 0.4, tZ);
  rbox(0.78, 0.36, 0.46, 0.01, mat(0x2a1f36, { rough: 0.6 }), tX, 0.19, tZ);
  noShadow(plane(0.24, 0.18, lit(0xffffff, 1.9, { map: canvasTexture(48, 36, (g) => {
    g.clearRect(0, 0, 48, 36);
    const px = ["  X     X  ", "   X   X   ", "  XXXXXXX  ", " XX XXX XX ", "XXXXXXXXXXX", "X XXXXXXX X", "X X     X X", "   XX XX   "];
    g.fillStyle = "#ff6ad8";
    px.forEach((row, y) => [...row].forEach((c, x) => { if (c === "X") g.fillRect(2 + x * 4, 2 + y * 4, 4, 4); }));
  }), transparent: true }), tX, 0.2, tZ + 0.231));
  glow(0xff4fd8, 0.6, tX, 0.2, tZ + 0.3, 0.4);
  cyl(0.034, 0.034, 0.13, mat(0xb9b0d0, { metal: 0.85, rough: 0.25 }), tX + 0.25, 0.485, tZ - 0.05, 16);
  for (const [dx, dz] of [[-0.2, 0.05], [-0.06, 0.1]]) mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.004, 24), mat(0xe6e0ff, { metal: 0.9, rough: 0.15 }), tX + dx, 0.422, tZ + dz);
  rbox(0.16, 0.025, 0.12, 0.005, mat(0x101014, { rough: 0.4 }), tX + 0.05, 0.433, tZ + 0.02, 0.2); // disc case
  const pad = new THREE.Group();
  rbox(0.14, 0.03, 0.08, 0.02, mat(0x8f7cff, { rough: 0.4 }), 0, 0, 0, 0, pad);
  for (const s of [-1, 1]) sphere(0.035, mat(0x8f7cff, { rough: 0.4 }), s * 0.06, 0, 0.02, pad).scale.set(1, 0.45, 1.2);
  add(pad, tX - 0.2, 0.44, tZ - 0.12, -0.6);
  contact(1.0, 0.7, tX, tZ, 0.55);

  // ------------------------------------------------------------ props: plant, fairy lights, polaroids
  cyl(0.13, 0.1, 0.28, mat(0xf3d6ec, { rough: 0.55 }), -2.05, 0.14, 0.45, 20);
  cyl(0.12, 0.12, 0.01, mat(0x2a1a12, { rough: 1 }), -2.05, 0.275, 0.45, 20);
  const bigLeafGeo = new THREE.CircleGeometry(0.08, 10);
  bigLeafGeo.scale(0.7, 1.4, 1);
  bigLeafGeo.translate(0, 0.1, 0);
  const plantLeaves = new THREE.InstancedMesh(bigLeafGeo, mat(0x3f7a3a, { side: THREE.DoubleSide, rough: 0.6 }), 14);
  const pr = prng(31);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + pr() * 0.4, h = 0.35 + pr() * 0.65;
    p.set(-2.05 + Math.cos(a) * 0.06, 0.28 + h, 0.45 + Math.sin(a) * 0.06);
    e.set(0.5 + pr() * 0.6, -a + Math.PI / 2, 0, "YXZ");
    plantLeaves.setMatrixAt(i, m4.compose(p, q.setFromEuler(e), sc.setScalar(0.8 + pr() * 0.5)));
    plantLeaves.setColorAt(i, col.setHSL(0.3, 0.45, 0.28 + pr() * 0.1));
  }
  group.add(plantLeaves);
  for (let i = 0; i < 5; i++) cyl(0.004, 0.004, 0.5 + i * 0.1, mat(0x2f5a2a), -2.05 + Math.cos(i) * 0.03, 0.28 + (0.5 + i * 0.1) / 2, 0.45 + Math.sin(i) * 0.03, 5);
  contact(0.45, 0.45, -2.05, 0.45, 0.6);
  const fairyPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    fairyPts.push(new THREE.Vector3(-2.285, 1.75 - Math.sin(u * Math.PI * 3) ** 2 * 0.08 - Math.sin(u * Math.PI) * 0.05, -0.75 + u * 1.7));
  }
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(fairyPts), new THREE.LineBasicMaterial({ color: 0x1a1022 })));
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.012, 8, 6), lit(0xffe6a8, 2.2), fairyPts.length);
  fairyPts.forEach((v, i) => bulbs.setMatrixAt(i, m4.makeTranslation(v.x + 0.01, v.y - 0.015, v.z)));
  noShadow(bulbs);
  group.add(bulbs);
  for (let i = 0; i < 6; i++) {
    const v = fairyPts[2 + i * 4];
    const ph = plane(0.11, 0.13, mat(0xffffff, { map: polaroid(40 + i), rough: 0.4 }), v.x + 0.012, v.y - 0.1, v.z, Math.PI / 2);
    ph.rotation.z = (i % 2 ? 1 : -1) * 0.08;
    noShadow(box(0.006, 0.025, 0.012, mat(0xffb3e6), v.x + 0.016, v.y - 0.03, v.z));
  }
  glow(0xffd9a0, 1.4, -2.2, 1.7, 0.1, 0.2);

  // ------------------------------------------------------------ the fourth wall (front, z = 2.85)
  // Usually behind the camera, but photo mode and close shots look all around her. Everything
  // here hangs off `front`, which hides itself when the camera stands at or behind that wall
  // (the usual room shots sit at z ~2.9), so it never blocks the view. Lambert/flat only, no
  // new lights; repeated bits are instanced.
  const FZ = 2.85;
  const front = new THREE.Group();
  group.add(front);
  const frontWall = plane(4.7, 3.2, wallMat, 0.05, 1.6, FZ, Math.PI, front);
  box(4.7, 0.09, 0.02, trimMat, 0.05, 0.045, FZ - 0.01, 0, front);
  noShadow(box(4.7, 0.012, 0.012, ledMat, 0.05, 2.7, FZ - 0.02, 0, front));

  // door (right of centre) with a frame, knob, a door hanger and a little "GAME ON" sign
  const doorX = 0.55;
  const doorMat = mat(0x7d5a8f, { rough: 0.6 });
  const frameWood = mat(0x3a2440, { rough: 0.55 });
  box(0.86, 2.06, 0.045, doorMat, doorX, 1.03, FZ - 0.025, 0, front);
  for (const [dx, dy, w, h] of [[-0.24, 1.48, 0.3, 0.7], [0.24, 1.48, 0.3, 0.7], [-0.24, 0.55, 0.3, 0.8], [0.24, 0.55, 0.3, 0.8]] as const)
    box(w, h, 0.012, mat(0x6c4c7e, { rough: 0.65 }), doorX + dx, dy, FZ - 0.052, 0, front);
  box(0.06, 2.12, 0.07, frameWood, doorX - 0.46, 1.06, FZ - 0.03, 0, front);
  box(0.06, 2.12, 0.07, frameWood, doorX + 0.46, 1.06, FZ - 0.03, 0, front);
  box(0.98, 0.06, 0.07, frameWood, doorX, 2.1, FZ - 0.03, 0, front);
  sphere(0.028, mat(0xd9c8f0, { metal: 0.8, rough: 0.25 }), doorX + 0.33, 1.0, FZ - 0.075, front);
  box(0.02, 0.05, 0.02, mat(0xd9c8f0, { metal: 0.8, rough: 0.25 }), doorX + 0.33, 1.0, FZ - 0.055, 0, front);
  const hanger = canvasTexture(64, 112, (g) => {
    g.fillStyle = "#ff9ad8"; g.fillRect(0, 0, 64, 112);
    g.fillStyle = "#2a1040"; g.beginPath(); g.arc(32, 18, 10, 0, Math.PI * 2); g.fill();
    g.font = "bold 13px Verdana, sans-serif"; g.textAlign = "center";
    g.fillText("GAMING", 32, 56); g.fillText("DO NOT", 32, 76); g.fillText("DISTURB", 32, 92);
  });
  noShadow(plane(0.09, 0.16, mat(0xffffff, { map: hanger, rough: 0.6 }), doorX + 0.33, 0.85, FZ - 0.082, Math.PI, front));
  const sign = canvasTexture(160, 48, (g) => {
    g.clearRect(0, 0, 160, 48);
    g.font = "bold 30px Verdana, sans-serif"; g.textAlign = "center";
    g.shadowColor = "#7df9ff"; g.shadowBlur = 10;
    g.fillStyle = "#9ffcff"; g.fillText("GAME ON", 80, 35);
  });
  noShadow(plane(0.5, 0.15, lit(0xffffff, 1.6, { map: sign, transparent: true }), doorX, 2.32, FZ - 0.012, Math.PI, front));
  // coat hooks with a hoodie and headphones, sneakers on the floor
  const hookMat = mat(0x2a2236, { metal: 0.5, rough: 0.4 });
  for (const hx of [1.3, 1.52]) cyl(0.012, 0.012, 0.07, hookMat, hx, 1.62, FZ - 0.035, 8, front).rotation.x = Math.PI / 2;
  const hoodie = new THREE.Group();
  rbox(0.34, 0.5, 0.08, 0.04, mat(0xb39dff, { rough: 0.9 }), 0, -0.25, 0, 0, hoodie);
  rbox(0.2, 0.14, 0.06, 0.05, mat(0x9d86ee, { rough: 0.9 }), 0, 0.03, 0.01, 0, hoodie);
  rbox(0.22, 0.1, 0.02, 0.02, mat(0x9d86ee, { rough: 0.9 }), 0, -0.38, 0.045, 0, hoodie); // pocket
  for (const s of [-1, 1]) rbox(0.08, 0.42, 0.07, 0.035, mat(0xa892f8, { rough: 0.9 }), s * 0.19, -0.28, 0.005, 0, hoodie).rotation.z = s * 0.08;
  add(hoodie, 1.3, 1.6, FZ - 0.07, Math.PI, front);
  const phones = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.012, 6, 20, Math.PI), mat(0x1c1626, { rough: 0.4 }));
  add(phones, 1.52, 1.52, FZ - 0.06, Math.PI, front);
  for (const s of [-1, 1]) rbox(0.05, 0.075, 0.045, 0.02, mat(0xff6ad5, { rough: 0.5 }), 1.52 + s * 0.09, 1.5, FZ - 0.06, 0, front);
  const shoe = (x: number, z: number, ry: number) => {
    const g = new THREE.Group();
    rbox(0.1, 0.06, 0.26, 0.03, mat(0xf2eefc, { rough: 0.7 }), 0, 0.04, 0, 0, g);
    rbox(0.104, 0.02, 0.264, 0.008, mat(0xff6ad5, { rough: 0.5 }), 0, 0.012, 0, 0, g);
    add(g, x, 0, z, ry, front);
  };
  shoe(1.2, 2.55, 0.25); shoe(1.36, 2.6, 0.1);

  // wardrobe (front-left) and a leaning full-length mirror
  const wdX = -1.62, wdZ = FZ - 0.3;
  const wdMat = mat(0xe6def2, { rough: 0.45 });
  rbox(1.0, 2.0, 0.56, 0.015, wdMat, wdX, 1.0, wdZ, 0, front);
  for (const s of [-1, 1]) {
    rbox(0.47, 1.8, 0.015, 0.006, mat(0xd9cfe8, { rough: 0.45 }), wdX + s * 0.245, 1.05, wdZ - 0.283, 0, front);
    box(0.014, 0.22, 0.02, handleMat, wdX + s * 0.035, 1.1, wdZ - 0.3, 0, front);
  }
  // stickers on the wardrobe doors
  const sticker = canvasTexture(64, 64, (g) => {
    g.clearRect(0, 0, 64, 64);
    g.fillStyle = "#ff6ad5"; g.beginPath(); g.arc(20, 22, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#7df9ff"; g.beginPath(); g.moveTo(44, 30); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 6 : 14; g.lineTo(44 + Math.cos(a) * r, 46 + Math.sin(a) * r); } g.fill();
    g.fillStyle = "#ffe66e"; g.fillRect(8, 44, 18, 12);
  });
  noShadow(plane(0.22, 0.22, mat(0xffffff, { map: sticker, transparent: true, rough: 0.5 }), wdX - 0.2, 1.35, wdZ - 0.292, Math.PI, front));
  // boxes on top
  rbox(0.4, 0.22, 0.4, 0.01, mat(0xc9a27a, { rough: 0.85 }), wdX - 0.2, 2.11, wdZ, 0.1, front);
  rbox(0.32, 0.16, 0.34, 0.01, mat(0xff9ad8, { rough: 0.7 }), wdX + 0.24, 2.08, wdZ - 0.02, -0.15, front);
  front.add(contact(1.1, 0.65, wdX, wdZ, 0.5));
  const mirror = new THREE.Group();
  rbox(0.5, 1.55, 0.04, 0.03, mat(0xffc4ec, { rough: 0.4 }), 0, 0, 0, 0, mirror);
  const glass = canvasTexture(32, 96, (g) => {
    const gr = g.createLinearGradient(0, 0, 32, 96);
    gr.addColorStop(0, "#d8d0ff"); gr.addColorStop(0.45, "#8f7cc8"); gr.addColorStop(0.55, "#b9a7ff"); gr.addColorStop(1, "#5a4890");
    g.fillStyle = gr; g.fillRect(0, 0, 32, 96);
    g.fillStyle = "rgba(255,255,255,0.35)"; g.save(); g.translate(16, 48); g.rotate(-0.5); g.fillRect(-20, -6, 40, 4); g.fillRect(-20, 4, 40, 2); g.restore();
  });
  plane(0.43, 1.47, mat(0xffffff, { map: glass, rough: 0.1, metal: 0.3 }), 0, 0, 0.022, 0, mirror);
  mirror.rotation.order = "YXZ";
  add(mirror, -0.72, 0.8, FZ - 0.12, Math.PI, front).rotation.x = -0.12;   // leans back on the wall

  // right of the door: low bookcase with manga, a record player and a plush; cork board above
  const bcX = 1.98, bcZ = FZ - 0.2;
  rbox(0.72, 0.86, 0.36, 0.01, woodMat, bcX, 0.43, bcZ, 0, front);
  for (const y of [0.3, 0.6]) box(0.66, 0.02, 0.33, woodDark, bcX, y, bcZ + 0.01, 0, front);
  box(0.66, 0.84, 0.01, woodDark, bcX, 0.43, bcZ + 0.17, 0, front);
  const spineGeo = new THREE.BoxGeometry(0.028, 1, 0.17);
  const spines = new THREE.InstancedMesh(spineGeo, mat(0xffffff, { rough: 0.7 }), 30);
  const sr = prng(77);
  let si = 0;
  for (const [shelfY, n] of [[0.03, 16], [0.32, 14]] as const) {
    let x = bcX - 0.31;
    for (let i = 0; i < n && si < 30; i++, si++) {
      const h = 0.2 + sr() * 0.05;
      p.set(x + 0.016, shelfY + h / 2, bcZ + 0.04);
      spines.setMatrixAt(si, m4.compose(p, q.identity(), sc.set(1, h, 1)));
      spines.setColorAt(si, col.setHSL((0.75 + sr() * 0.4) % 1, 0.55, 0.45 + sr() * 0.25));
      x += 0.034 + sr() * 0.006;
    }
  }
  spines.count = si;
  sc.set(1, 1, 1);
  front.add(spines);
  // record player on top
  rbox(0.34, 0.06, 0.28, 0.01, mat(0x2a1f36, { rough: 0.5 }), bcX - 0.12, 0.89, bcZ, 0, front);
  cyl(0.11, 0.11, 0.006, mat(0x101014, { rough: 0.3 }), bcX - 0.14, 0.923, bcZ, 24, front);
  cyl(0.035, 0.035, 0.007, mat(0xff6ad5, { rough: 0.5 }), bcX - 0.14, 0.924, bcZ, 16, front);
  box(0.012, 0.01, 0.14, mat(0xd9c8f0, { metal: 0.8, rough: 0.3 }), bcX - 0.02, 0.93, bcZ + 0.02, 0.4, front);
  // plush cat
  const plush = new THREE.Group();
  sphere(0.07, mat(0xffd1ec, { rough: 0.95 }), 0, 0.07, 0, plush).scale.set(1, 0.9, 0.85);
  sphere(0.055, mat(0xffd1ec, { rough: 0.95 }), 0, 0.17, 0, plush);
  for (const s of [-1, 1]) mesh(new THREE.ConeGeometry(0.02, 0.04, 6), mat(0xffd1ec, { rough: 0.95 }), s * 0.03, 0.225, 0, 0, plush);
  for (const s of [-1, 1]) sphere(0.008, mat(0x2a1040), s * 0.02, 0.18, -0.05, plush);
  add(plush, bcX + 0.2, 0.86, bcZ, Math.PI, front);
  // cork board with polaroids and notes
  rbox(0.7, 0.5, 0.025, 0.006, mat(0xb98a5e, { rough: 1 }), bcX - 0.02, 1.9, FZ - 0.015, 0, front);
  for (let i = 0; i < 5; i++) {
    const ph = plane(0.11, 0.13, mat(0xffffff, { map: polaroid(60 + i), rough: 0.4 }), bcX - 0.26 + i * 0.12, 1.9 + (i % 2 ? 0.09 : -0.07), FZ - 0.03, Math.PI, front);
    ph.rotation.z = (i % 2 ? 1 : -1) * 0.1;
    sphere(0.008, mat([0xff6ad5, 0x7df9ff, 0xffe66e][i % 3]), ph.position.x, ph.position.y + 0.055, FZ - 0.035, front);
  }
  for (const [nx, ny, c] of [[-0.3, 2.07, 0xfff59d], [0.27, 1.73, 0xb2fff0]] as const)
    plane(0.09, 0.08, mat(c, { rough: 0.9 }), bcX + nx, ny, FZ - 0.031, Math.PI, front).rotation.z = 0.15;

  // left of the mirror: a light switch and a wall calendar; a laundry basket on the floor
  box(0.07, 0.11, 0.012, mat(0xf2eefc, { rough: 0.5 }), -0.02, 1.15, FZ - 0.008, 0, front);
  const cal = canvasTexture(96, 128, (g) => {
    g.fillStyle = "#fdf7ff"; g.fillRect(0, 0, 96, 128);
    g.fillStyle = "#b388ff"; g.fillRect(0, 0, 96, 52);
    g.fillStyle = "#fff"; g.beginPath(); g.arc(48, 26, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#2a1040"; g.font = "bold 11px Verdana, sans-serif"; g.textAlign = "center"; g.fillText("DECEMBER", 48, 66);
    g.fillStyle = "#c9bde0";
    for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) g.fillRect(6 + c * 12.5, 74 + r * 10.5, 9, 7);
    g.fillStyle = "#ff6ad5"; g.fillRect(6 + 5 * 12.5, 74 + 3 * 10.5, 9, 7);
  });
  plane(0.26, 0.35, mat(0xffffff, { map: cal, rough: 0.8 }), -0.26, 1.6, FZ - 0.008, Math.PI, front);
  const basket = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.36, 14, 1, true), mat(0xe8d3b0, { rough: 1, side: THREE.DoubleSide }), 0, 0.18, 0, 0, basket);
  cyl(0.15, 0.15, 0.01, mat(0xd8c3a0, { rough: 1 }), 0, 0.005, 0, 14, basket);
  rbox(0.3, 0.1, 0.25, 0.05, mat(0x8f7cff, { rough: 0.95 }), 0.02, 0.34, 0.01, 0.4, basket); // a sweater spilling out
  rbox(0.18, 0.06, 0.14, 0.03, mat(0xff9ad8, { rough: 0.95 }), -0.06, 0.38, -0.05, -0.3, basket);
  add(basket, -0.1, 0, FZ - 0.35, 0, front);

  // left wall, front half: a pixel-landscape canvas and a floating shelf with plushies
  const scape = canvasTexture(120, 80, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 80); sky.addColorStop(0, "#2a1060"); sky.addColorStop(1, "#ff7ac8");
    g.fillStyle = sky; g.fillRect(0, 0, 120, 80);
    g.fillStyle = "#ffe66e"; g.beginPath(); g.arc(84, 34, 12, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#4a2a80"; for (let x = 0; x < 120; x += 6) g.fillRect(x, 50 - Math.abs(Math.sin(x * 0.07)) * 18, 6, 40);
    g.fillStyle = "#1e0f3a"; for (let x = 0; x < 120; x += 4) g.fillRect(x, 62 - Math.abs(Math.sin(x * 0.13 + 1)) * 8, 4, 30);
  });
  const lf = new THREE.Group();
  rbox(0.93, 0.63, 0.02, 0.005, frameMat, 0, 0, 0, 0, lf);
  plane(0.9, 0.6, mat(0xffffff, { map: scape, rough: 0.5 }), 0, 0, 0.011, 0, lf);
  add(lf, -2.29, 1.7, 1.75, Math.PI / 2, group);
  box(0.2, 0.025, 0.7, woodMat, -2.19, 1.12, 1.75, 0, group);
  const blob = (x: number, z: number, c: number) => {
    sphere(0.06, mat(c, { rough: 0.95 }), x, 1.19, z, group).scale.set(1, 0.85, 1);
    sphere(0.006, mat(0x2a1040), x + 0.055, 1.2, z - 0.018, group); sphere(0.006, mat(0x2a1040), x + 0.055, 1.2, z + 0.018, group);
  };
  blob(-2.18, 1.55, 0xb2fff0); blob(-2.18, 1.75, 0xffd1ec); blob(-2.18, 1.95, 0xfff59d);

  // right wall, front half: a big moon tapestry above the low table
  const tap = canvasTexture(128, 160, (g) => {
    g.fillStyle = "#1b0e3a"; g.fillRect(0, 0, 128, 160);
    g.fillStyle = "#f3e9ff"; g.beginPath(); g.arc(64, 70, 34, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1b0e3a"; g.beginPath(); g.arc(78, 62, 30, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ffe66e"; for (let i = 0; i < 18; i++) g.fillRect((i * 53) % 124, (i * 37) % 150, 2, 2);
    g.strokeStyle = "#ff9ad8"; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 150); for (let x = 0; x <= 128; x += 8) g.lineTo(x, 146 + (x / 8 % 2) * 8); g.stroke();
  });
  const tp = plane(0.8, 1.0, mat(0xffffff, { map: tap, rough: 0.95, side: THREE.DoubleSide }), 2.385, 1.6, 1.35, -Math.PI / 2, group);
  tp.userData.noCast = true;
  box(0.02, 0.02, 0.86, mat(0x8a5f4a, { rough: 0.6 }), 2.375, 2.11, 1.35, 0, group);

  // ceiling: a round flush light and glow-in-the-dark stars (instanced)
  const ceilLamp = noShadow(cyl(0.22, 0.24, 0.05, lit(0xcdb6e6, 0.9), 0.05, 2.72, 0.6, hi ? 32 : 20));
  cyl(0.25, 0.25, 0.012, mat(0xd9cfe8, { rough: 0.4 }), 0.05, 2.745, 0.6, hi ? 32 : 20);
  void ceilLamp;
  const ceilStarGeo = new THREE.CircleGeometry(0.035, 5);
  ceilStarGeo.rotateX(Math.PI / 2);
  const ceilStars = new THREE.InstancedMesh(ceilStarGeo, lit(0x9fe0b8, 0.85, { side: THREE.DoubleSide }), 26);
  const cr = prng(55);
  for (let i = 0; i < 26; i++) {
    p.set(-2.1 + cr() * 4.3, 2.745, -1.3 + cr() * 3.9);
    if (Math.hypot(p.x - 0.05, p.z - 0.6) < 0.35) p.x += 0.6;
    ceilStars.setMatrixAt(i, m4.compose(p, q.setFromEuler(e.set(0, cr() * 6, 0)), sc.setScalar(0.45 + cr() * 0.5)));
  }
  sc.set(1, 1, 1);
  noShadow(ceilStars);
  group.add(ceilStars);

  /** Hide the front side while the camera stands near or behind that wall (default room shots). */
  const frontHideZ = FZ - 0.62;

  // ------------------------------------------------------------ lights
  group.add(new THREE.HemisphereLight(0xc7a2ff, 0x1a0b2e, hi ? 0.75 : 1.25));
  const key = new THREE.DirectionalLight(0xffe6f6, hi ? 1.25 : 1.35);
  key.position.set(-0.6, 3.4, 1.4);
  key.target.position.set(0, 0.6, -0.8);
  group.add(key, key.target);
  if (hi) {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc2 = key.shadow.camera;
    sc2.left = -3; sc2.right = 3; sc2.top = 2.6; sc2.bottom = -2.2; sc2.near = 0.5; sc2.far = 9;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 4;
  }
  const rim = new THREE.DirectionalLight(0xff4fd8, 0.8);
  rim.position.set(-1.0, 2.2, -1.5);
  group.add(rim);
  const signLight = new THREE.PointLight(0xff3fd2, 3.0, 3.5, 1.6);
  signLight.position.set(-0.82, 2.2, -1.2);
  const deskLight = new THREE.PointLight(0x9b5cff, 2.2, 3, 1.6);
  deskLight.position.set(-1.5, 1.1, -0.85);
  const windowLight = new THREE.PointLight(0xc25cff, 2.0, 3.5, 1.6);
  windowLight.position.set(winX, 1.5, -1.1);
  // close to the screen, not where she stands at the TV spot (z -0.88): a point light
  // inside her made her flat white
  const crtLight = new THREE.PointLight(0x8fa0ff, 0.45, 1.6, 2);
  crtLight.position.set(unitX, 1.2, -1.2);
  const lampLight = new THREE.PointLight(0xff9ad8, 1.1, 1.6, 2);
  lampLight.position.set(nsX - 0.08, 0.85, -1.25);
  group.add(signLight, deskLight, windowLight, crtLight, lampLight);

  // shadow flags: everything solid casts/receives, glows and unlit decals don't
  if (hi) group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || o.userData.noShadow) return;
    m.receiveShadow = true;
    m.castShadow = !o.userData.noCast && !(m.material instanceof THREE.MeshBasicMaterial);
  });
  for (const w of [back, left, right, frontWall, floor, ceiling]) w.castShadow = false;

  // ------------------------------------------------------------ animation (cheap)
  const sctx = (screenTex.image as HTMLCanvasElement).getContext("2d")!;
  let lastDraw = -1;
  const blobPhase = [0, 2.1, 4.2];
  const catMatBasic = catSign.material as THREE.MeshBasicMaterial;
  const starBase = starMat.color.clone();
  return {
    group,
    keyLight: key,
    near(x: number, z: number) { herX = x; herZ = z; },
    interior: { min: [-2.2, 0.12, -1.48], max: [2.3, 2.62, frontHideZ - 0.04] },
    viewFrom(_x: number, _y: number, z: number) { front.visible = z < frontHideZ; },
    update(t: number) {
      // neon sign: steady hum with a rare flicker
      const flicker = Math.sin(t * 0.7) > 0.985 ? 0.4 : 1;
      catMatBasic.opacity = flicker;
      (catGlow.material as THREE.SpriteMaterial).opacity = (hi ? 0.25 : 0.45) * flicker;
      signLight.intensity = 3.0 * flicker;
      starMat.color.copy(starBase).multiplyScalar(0.9 + 0.1 * Math.sin(t * 1.5));
      blobs.forEach((b, i) => {
        const u = (Math.sin(t * 0.35 + blobPhase[i]) + 1) / 2;
        b.position.y = 0.86 + u * 0.16;
        b.scale.setScalar(0.8 + 0.4 * Math.sin(t * 0.5 + i));
      });
      const lava = glows.find((g) => g.s === lavaGlow);
      if (lava) lava.base = (hi ? 0.25 : 0.42) + 0.08 * Math.sin(t * 0.8);
      for (const g of glows) {
        const d = Math.hypot(g.s.position.x - herX, g.s.position.z - herZ);
        const k = Math.min(1, Math.max(0, (d - 0.35) / 0.55));
        g.s.material.opacity = g.base * k * k * (3 - 2 * k);
      }
      crtLight.intensity = 0.4 + 0.1 * Math.sin(t * 13) * Math.sin(t * 3.1);
      if (t - lastDraw < 0.1) return; // redraw the CRT at 10 fps
      lastDraw = t;
      drawTv(sctx, t);
      screenTex.needsUpdate = true;
    },
  };
}
