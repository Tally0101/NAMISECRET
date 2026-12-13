/**
 * Nami's bedroom: neon Y2K gamer room (purple/magenta night lighting).
 *
 * Layout follows the user's reference image: desk with dual monitors, mic arm,
 * lava lamp and gaming chair on the left; game shelves with hanging vines and a
 * neon cat sign above; a night-city window with blinds and star string lights;
 * a bed with a leopard throw and plushies; a CRT on a shelf unit; posters and a
 * cat rug. Everything is original placeholder art drawn on canvases (no
 * third-party logos or characters), built from primitives.
 *
 * Budget for integrated GPUs: no shadows, no post-processing, repeated items
 * (game cases, leaves, star bulbs) are InstancedMeshes, neon "glow" is faked
 * with additive sprites instead of bloom.
 */
import * as THREE from "three";
import { toon } from "./rig";

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

function canvasTexture(w: number, h: number, draw: Draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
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
  // eyes + nose
  g.moveTo(cx - 0.42 * s, cy - 0.02 * s); g.arc(cx - 0.42 * s, cy, 0.07 * s, -Math.PI / 2, Math.PI * 1.5);
  g.moveTo(cx + 0.42 * s, cy - 0.02 * s); g.arc(cx + 0.42 * s, cy, 0.07 * s, -Math.PI / 2, Math.PI * 1.5);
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
    // buildings: back layer then front layer, with lit windows
    const layers: [string, number, number][] = [["#3a1d5c", 0.45, 1], ["#1c0f33", 0.6, 2]];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const [col, minTop, layer] of layers) {
      let x = 0;
      while (x < w) {
        const bw = 22 + rnd() * 40;
        const top = h * (minTop + rnd() * 0.3) - (layer === 1 && x > w * 0.42 && x < w * 0.5 ? 90 : 0);
        g.fillStyle = col;
        g.fillRect(x, top, bw, h - top);
        if (layer === 1 && x > w * 0.42 && x < w * 0.5) g.fillRect(x + bw / 2 - 2, top - 30, 4, 30); // spire
        for (let wy = top + 6; wy < h; wy += 9)
          for (let wx = x + 4; wx < x + bw - 4; wx += 7)
            if (rnd() < 0.35) {
              g.fillStyle = rnd() < 0.7 ? "#ffd98a" : "#ff9be8";
              g.fillRect(wx, wy, 3, 4);
            }
        x += bw + 2;
      }
    }
    // palm silhouettes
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
  });
}

function leopard() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#d8a777";
    g.fillRect(0, 0, w, h);
    let s = 3;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 70; i++) {
      const x = r() * w, y = r() * h, rad = 6 + r() * 8;
      g.fillStyle = "#7a4a2a";
      g.beginPath(); g.ellipse(x, y, rad * 0.6, rad * 0.5, r() * 3, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#1e120a";
      g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, rad, r() * 2, r() * 2 + 4.2); g.stroke();
    }
  });
}

function catRug() {
  return canvasTexture(256, 256, (g) => {
    g.fillStyle = "#2a1638";
    g.beginPath(); g.ellipse(128, 128, 126, 110, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#e6a6e9";
    g.lineWidth = 8;
    g.beginPath(); catPath(g, 128, 140, 70); g.stroke();
  });
}

// ---------------------------------------------------------------- room

export interface Room {
  group: THREE.Group;
  update(t: number): void;
}

export function buildRoom(): Room {
  const group = new THREE.Group();
  const add = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, ry = 0): T => {
    o.position.set(x, y, z);
    o.rotation.y = ry;
    group.add(o);
    return o;
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0) =>
    add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z, ry);
  const plane = (w: number, h: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0) =>
    add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat), x, y, z, ry);
  const basic = (map: THREE.Texture, extra: THREE.MeshBasicMaterialParameters = {}) =>
    new THREE.MeshBasicMaterial({ map, ...extra });

  const glowTex = glowTexture();
  const glow = (color: THREE.ColorRepresentation, size: number, x: number, y: number, z: number, opacity = 0.6) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    s.scale.set(size, size, 1);
    return add(s, x, y, z);
  };

  // --- shell: dark violet walls, wooden floor
  const wallMat = new THREE.MeshLambertMaterial({ color: 0x3a2457 });
  plane(8, 3.2, wallMat, 0, 1.6, -1.6);
  plane(4, 3.2, wallMat, -2.3, 1.6, 0.4, Math.PI / 2);
  plane(4, 3.2, wallMat, 2.4, 1.6, 0.4, -Math.PI / 2);
  const floor = plane(8, 5, new THREE.MeshLambertMaterial({ color: 0x3b2433 }), 0, 0, 0.5);
  floor.rotation.x = -Math.PI / 2;
  const rug = plane(1.5, 1.3, basic(catRug(), { transparent: true }), 0.15, 0.006, -0.1);
  rug.rotation.x = -Math.PI / 2;

  // --- window with night city, blinds and sill (right-centre)
  const winX = 1.0, winY = 1.62;
  plane(1.25, 0.95, basic(skyline()), winX, winY, -1.595);
  const frame = toon(0x1c1028);
  box(1.33, 0.05, 0.06, frame, winX, winY + 0.5, -1.57);
  box(1.33, 0.06, 0.12, frame, winX, winY - 0.5, -1.55);
  box(0.04, 0.95, 0.05, frame, winX - 0.645, winY, -1.57);
  box(0.04, 0.95, 0.05, frame, winX + 0.645, winY, -1.57);
  box(0.03, 0.95, 0.04, frame, winX, winY, -1.575);
  const slatMat = toon(0x4a3266);
  for (let i = 0; i < 6; i++) box(1.3, 0.018, 0.03, slatMat, winX, winY + 0.45 - i * 0.035, -1.56);
  glow(0xd05cff, 1.8, winX, winY - 0.2, -1.5, 0.25);

  // --- star string lights across the top, sagging
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.018 : 0.042, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const starMat = new THREE.MeshBasicMaterial({ color: 0xffd76a });
  const stars = new THREE.InstancedMesh(new THREE.ShapeGeometry(starShape), starMat, 14);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 14; i++) {
    const u = i / 13, x = -0.1 + u * 2.3, y = 2.2 - Math.sin(u * Math.PI * 2) ** 2 * 0.1;
    stars.setMatrixAt(i, m4.makeTranslation(x, y, -1.56));
  }
  group.add(stars);

  // --- left: shelves of games with hanging vines, neon cat sign
  const shelfMat = toon(0xe9dff7);
  const caseGeo = new THREE.BoxGeometry(0.03, 0.19, 0.14);
  const cases = new THREE.InstancedMesh(caseGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), 80);
  const caseColors = [0x15131c, 0x23203a, 0x0d0d14, 0x2b2350, 0x3b1530, 0x1d2a4a];
  let n = 0;
  const col = new THREE.Color();
  for (const shelfY of [1.62, 2.02]) {
    box(1.0, 0.035, 0.24, shelfMat, -1.35, shelfY, -1.45);
    let x = -1.82;
    while (x < -0.9 && n < 80) {
      if ((n * 7) % 23 === 0) { x += 0.08; n++; continue; } // gaps, like a real shelf
      cases.setMatrixAt(n, m4.makeTranslation(x, shelfY + 0.113, -1.45));
      cases.setColorAt(n, col.setHex(caseColors[(n * 5) % caseColors.length]));
      x += 0.034;
      n++;
    }
  }
  cases.count = n;
  group.add(cases);
  // a little figure and a console box on the shelves
  box(0.16, 0.12, 0.16, toon(0x1a1a22), -0.98, 1.7, -1.45);
  add(new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.06, 4, 8), toon(0x7df9ff)), -0.95, 2.1, -1.42);

  const catSign = plane(0.56, 0.56, basic(neonCatSign(), { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), -0.62, 1.93, -1.58);
  const catGlow = glow(0xff3fd2, 1.1, -0.62, 1.92, -1.5, 0.45);

  // vines: instanced leaves hanging from shelf edges and the ceiling
  const leafGeo = new THREE.CircleGeometry(0.022, 5);
  leafGeo.scale(1, 1.4, 1);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshLambertMaterial({ color: 0x5f8f3a, side: THREE.DoubleSide }), 220);
  let li = 0;
  const q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const vine = (x0: number, y0: number, z0: number, len: number) => {
    for (let k = 0; k < len && li < 220; k++) {
      p.set(x0 + Math.sin(k * 0.9) * 0.035 + (k % 2 ? 0.025 : -0.025), y0 - k * 0.055, z0 + 0.01 * Math.sin(k));
      e.set(0.3 * Math.sin(k * 1.3), 0.6 * Math.cos(k), (k % 2 ? 1 : -1) * 0.7);
      sc.setScalar(0.8 + ((k * 13) % 5) * 0.08);
      leaves.setMatrixAt(li, m4.compose(p, q.setFromEuler(e), sc));
      leaves.setColorAt(li, col.setHSL(0.25 + (k % 3) * 0.03, 0.5, 0.42 + (k % 2) * 0.08));
      li++;
    }
  };
  vine(-1.75, 2.0, -1.33, 12); vine(-1.4, 2.0, -1.33, 7); vine(-0.88, 2.0, -1.33, 14);
  vine(-1.6, 1.6, -1.33, 8); vine(-0.9, 1.6, -1.33, 10);
  vine(0.35, 2.5, -1.5, 16); vine(1.75, 2.45, -1.5, 20); vine(2.15, 2.5, -1.5, 12);
  leaves.count = li;
  group.add(leaves);

  // --- desk with dual monitors, keyboard, mic arm, speaker, lava lamp
  const deskMat = toon(0xd9d0e6);
  box(1.35, 0.05, 0.62, deskMat, -1.15, 0.76, -1.22);
  box(0.42, 0.74, 0.55, deskMat, -0.66, 0.37, -1.22); // drawer unit
  for (let i = 0; i < 3; i++) box(0.36, 0.005, 0.01, toon(0xa99cc0), -0.66, 0.2 + i * 0.22, -0.94);
  box(0.04, 0.74, 0.55, deskMat, -1.8, 0.37, -1.22);
  const bezel = toon(0x111018);
  const mon = (x: number, ry: number, main: boolean) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.38, 0.03), bezel));
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.34), basic(monitorScreen(main)));
    scr.position.z = 0.016;
    g.add(scr);
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.05), bezel);
    stand.position.set(0, -0.25, -0.03);
    g.add(stand);
    add(g, x, 1.03, -1.35, ry);
  };
  mon(-0.95, -0.12, true);
  mon(-1.6, 0.35, false);
  glow(0x9b5cff, 1.1, -1.1, 1.03, -1.2, 0.35);
  const kb = box(0.45, 0.025, 0.15, toon(0x1b1530), -1.0, 0.795, -1.0);
  const kbGlow = plane(0.44, 0.14, new THREE.MeshBasicMaterial({ color: 0xc86bff, transparent: true, opacity: 0.6 }), -1.0, 0.809, -1.0);
  kbGlow.rotation.x = -Math.PI / 2;
  void kb;
  box(0.16, 0.26, 0.16, toon(0x1a1622), -0.5, 0.92, -1.3); // speaker
  add(new THREE.Mesh(new THREE.CircleGeometry(0.05, 14), toon(0x2c2a36)), -0.5, 0.88, -1.219);
  // mic on boom arm
  const arm = box(0.02, 0.02, 0.5, toon(0x111111), -1.55, 1.2, -1.0, 0.6);
  arm.rotation.x = 0.4;
  add(new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.1, 4, 10), toon(0x222222)), -1.4, 1.1, -0.8);
  // lava lamp: tapered glass with rising blobs
  const lavaGlass = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.24, 14),
    new THREE.MeshBasicMaterial({ color: 0x9b2bd6, transparent: true, opacity: 0.55 })), -0.78, 0.94, -1.15);
  void lavaGlass;
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.08, 14), toon(0x2a2a33)), -0.78, 0.82, -1.15);
  add(new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.07, 14), toon(0x2a2a33)), -0.78, 1.09, -1.15);
  const blobMat = new THREE.MeshBasicMaterial({ color: 0xff6ad5 });
  const blobs = [0, 1, 2].map(() => add(new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), blobMat), -0.78, 0.9, -1.15));
  const lavaGlow = glow(0xff4fd8, 0.55, -0.78, 0.95, -1.1, 0.5);

  // gaming chair (back to camera-left, bunny emblem)
  const chairMat = toon(0x2a2236);
  const chair = new THREE.Group();
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.75, 0.1), chairMat);
  back.position.y = 0.95;
  chair.add(back);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.77, 0.08), toon(0xd8cfe6));
  trim.position.set(0, 0.95, -0.015);
  chair.add(trim);
  const emblem = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.2), basic(canvasTexture(64, 80, (g) => {
    g.clearRect(0, 0, 64, 80);
    neon(g, "#ffffff", 2, () => {
      g.ellipse(22, 22, 6, 18, -0.15, 0, Math.PI * 2);
      g.moveTo(48, 22); g.ellipse(42, 22, 6, 18, 0.15, 0, Math.PI * 2);
      g.moveTo(52, 56); g.arc(32, 56, 20, 0, Math.PI * 2);
    });
  }), { transparent: true }));
  emblem.position.set(0, 1.05, 0.052);
  chair.add(emblem);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.5), chairMat);
  seat.position.set(0, 0.5, -0.25);
  chair.add(seat);
  add(chair, -1.2, 0, -0.55, Math.PI + 0.35).rotation.y = 0.35; // seat faces the desk

  // --- shelf unit with CRT (right of window)
  const woodMat = toon(0x6b4a3a);
  const unitX = 1.95;
  box(0.6, 1.0, 0.4, woodMat, unitX, 0.5, -1.38);
  for (const y of [0.35, 0.68]) box(0.56, 0.02, 0.38, toon(0x4a3228), unitX, y, -1.36);
  box(0.3, 0.07, 0.25, toon(0xdedbe6), unitX - 0.1, 0.4, -1.32); // grey console
  box(0.34, 0.06, 0.22, toon(0x141418), unitX + 0.05, 0.74, -1.32); // black console
  const crt = box(0.5, 0.42, 0.42, toon(0x2b2733), unitX, 1.22, -1.36);
  const screenTex = canvasTexture(128, 96, () => {});
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), basic(screenTex));
  screen.position.set(0, 0.01, 0.211);
  crt.add(screen);
  glow(0x9fa8ff, 0.9, unitX, 1.22, -1.1, 0.3);

  // --- posters (original art) on the right wall and back wall
  plane(0.42, 0.59, basic(poster("LAUNDR0MAT", "spin cycle of fear", "#2b0f2e", "#7a1e4a", "eye")), 2.39, 1.95, -0.9, -Math.PI / 2);
  plane(0.42, 0.59, basic(poster("GHOST LOOP 3", "now on disc", "#ffb02e", "#ff5e3a", "ghost")), 2.39, 1.95, -0.35, -Math.PI / 2);
  plane(0.36, 0.5, basic(poster("MOON ARCADE", "insert heart", "#ff8ad8", "#6b2fd0", "girl")), 2.39, 1.4, -0.62, -Math.PI / 2);
  plane(0.32, 0.45, basic(poster("STARCORE", "vol. 2", "#3a1d7a", "#ff4fd8", "stars")), 0.03, 1.95, -1.59);

  // --- bed under the window: leopard throw, pillows, plushies
  const bedX = 1.05;
  box(1.5, 0.3, 1.0, toon(0x2a1f33), bedX, 0.15, -1.05); // frame
  box(1.48, 0.18, 0.98, toon(0xe8dcf0), bedX, 0.39, -1.05); // mattress
  const throwMesh = box(1.2, 0.04, 1.02, new THREE.MeshLambertMaterial({ map: leopard() }), bedX + 0.12, 0.5, -0.95);
  void throwMesh;
  for (const [x, c] of [[bedX - 0.35, 0xf0e8f8], [bedX + 0.3, 0xd9c8ec]] as const)
    add(new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.3, 4, 10), toon(c)), x, 0.6, -1.42).rotation.z = Math.PI / 2;
  // black cat plush with x eyes
  const plush = new THREE.Group();
  const pm = toon(0x1a1520);
  const ph = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), pm);
  ph.scale.set(1.2, 0.9, 0.9);
  plush.add(ph);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.07, 4), pm);
    ear.position.set(0.07 * s, 0.09, 0);
    plush.add(ear);
  }
  const xEyes = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.05), basic(canvasTexture(64, 24, (g) => {
    g.clearRect(0, 0, 64, 24);
    g.strokeStyle = "#ff8ad8"; g.lineWidth = 3;
    for (const cx of [14, 50]) { g.beginPath(); g.moveTo(cx - 6, 6); g.lineTo(cx + 6, 18); g.moveTo(cx + 6, 6); g.lineTo(cx - 6, 18); g.stroke(); }
  }), { transparent: true }));
  xEyes.position.set(0, 0.01, 0.092);
  plush.add(xEyes);
  add(plush, bedX - 0.15, 0.72, -1.3);
  // white bunny-ish plush with headphones (original)
  const bun = new THREE.Group();
  const bm = toon(0xfaf6ff);
  bun.add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), bm));
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.09, 4, 8), bm);
    ear.position.set(0.04 * s, 0.14, 0);
    ear.rotation.z = -0.2 * s;
    bun.add(ear);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), toon(0xb26bff));
    cup.rotation.z = Math.PI / 2;
    cup.position.set(0.1 * s, 0, 0);
    bun.add(cup);
  }
  add(bun, bedX + 0.3, 0.72, -1.3);
  // glowing star pillow
  const starPillow = add(new THREE.Mesh(new THREE.ShapeGeometry(starShape), new THREE.MeshBasicMaterial({ color: 0xff7ad9 })), bedX + 0.65, 0.72, -1.2);
  starPillow.scale.setScalar(3.2);
  glow(0xff5fcf, 0.5, bedX + 0.65, 0.72, -1.15, 0.4);

  // bedside table + lamp (left of bed)
  box(0.36, 0.5, 0.34, toon(0xcfc6dc), 0.12, 0.25, -1.35);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 6), toon(0x222222)), 0.12, 0.59, -1.35);
  const shade = add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.12, 14, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff9ae6, side: THREE.DoubleSide })), 0.12, 0.72, -1.35);
  void shade;
  glow(0xff8ad8, 0.7, 0.12, 0.72, -1.3, 0.55);

  // energy can + discs on a low table front-right (visible in wide windows)
  box(0.7, 0.35, 0.5, toon(0x3a2a48), 2.0, 0.175, 0.1);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 12), toon(0x9b8cff)), 1.85, 0.41, 0.05);
  for (const dx of [0, 0.13]) {
    const d = add(new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), new THREE.MeshBasicMaterial({ color: 0xe6e0ff })), 2.05 + dx, 0.352, 0.15);
    d.rotation.x = -Math.PI / 2;
  }

  // --- lights: violet ambient, soft front key for Nami, magenta/violet accents
  group.add(new THREE.HemisphereLight(0xc7a2ff, 0x1a0b2e, 1.25));
  const key = new THREE.DirectionalLight(0xffe6f6, 1.35);
  key.position.set(0.4, 2.0, 2.2);
  group.add(key);
  const rim = new THREE.DirectionalLight(0xff4fd8, 0.9); // magenta rim from behind
  rim.position.set(-1.0, 2.2, -1.5);
  group.add(rim);
  const signLight = new THREE.PointLight(0xff3fd2, 3.0, 3.5, 1.6);
  signLight.position.set(-0.6, 1.9, -1.2);
  group.add(signLight);
  const deskLight = new THREE.PointLight(0x9b5cff, 2.2, 3, 1.6);
  deskLight.position.set(-1.1, 1.1, -0.8);
  group.add(deskLight);
  const windowLight = new THREE.PointLight(0xc25cff, 2.0, 3.5, 1.6);
  windowLight.position.set(1.0, 1.5, -1.1);
  group.add(windowLight);
  const crtLight = new THREE.PointLight(0x8fa0ff, 1.0, 2, 2);
  crtLight.position.set(unitX, 1.22, -0.9);
  group.add(crtLight);

  // --- animation (cheap: a few colour/position tweaks per frame)
  const sctx = (screenTex.image as HTMLCanvasElement).getContext("2d")!;
  let lastDraw = -1;
  const blobPhase = [0, 2.1, 4.2];
  return {
    group,
    update(t: number) {
      // neon sign: steady hum with a rare flicker
      const flicker = Math.sin(t * 0.7) > 0.985 ? 0.4 : 1;
      (catSign.material as THREE.MeshBasicMaterial).opacity = flicker;
      (catGlow.material as THREE.SpriteMaterial).opacity = 0.45 * flicker;
      signLight.intensity = 3.0 * flicker;
      starMat.color.setHSL(0.12, 1, 0.62 + 0.06 * Math.sin(t * 1.5));
      blobs.forEach((b, i) => {
        const u = (Math.sin(t * 0.35 + blobPhase[i]) + 1) / 2;
        b.position.y = 0.86 + u * 0.16;
        b.scale.setScalar(0.8 + 0.4 * Math.sin(t * 0.5 + i));
      });
      (lavaGlow.material as THREE.SpriteMaterial).opacity = 0.42 + 0.08 * Math.sin(t * 0.8);
      crtLight.intensity = 0.9 + 0.25 * Math.sin(t * 13) * Math.sin(t * 3.1);
      if (t - lastDraw < 0.1) return; // redraw the CRT at 10 fps
      lastDraw = t;
      sctx.fillStyle = "#1a0d33";
      sctx.fillRect(0, 0, 128, 96);
      // a pixel "girl" face idle screen (original)
      sctx.fillStyle = "#3b2a6e";
      sctx.fillRect(34, 14, 60, 64);
      sctx.fillStyle = "#f7d6c6";
      sctx.fillRect(44, 28, 40, 40);
      sctx.fillStyle = "#2a2140";
      sctx.fillRect(40, 18, 48, 14);
      sctx.fillStyle = "#7a4dff";
      const blink = Math.floor(t * 1.3) % 7 === 0;
      sctx.fillRect(52, 42, 7, blink ? 2 : 8);
      sctx.fillRect(69, 42, 7, blink ? 2 : 8);
      sctx.fillStyle = "#ff6fc1";
      sctx.fillRect(60, 58, 8, 3);
      sctx.fillStyle = "rgba(0,0,0,0.35)";
      for (let y = (t * 20) % 3; y < 96; y += 3) sctx.fillRect(0, y, 128, 1);
      screenTex.needsUpdate = true;
    },
  };
}
