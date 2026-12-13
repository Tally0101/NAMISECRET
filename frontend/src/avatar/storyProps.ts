/**
 * Things Nami adds to her room through story events (backend/nami/life/story.py):
 * a guitar, an easel, a telescope... Closed set of kinds, low-poly, no lights or
 * shadows. Placed along walls and on furniture so they never block her walking
 * paths. Tally can put any of them away from the Life panel.
 */
import * as THREE from "three";

export const STORY_PROPS = ["guitar", "easel", "telescope", "succulents", "cranes", "poster", "yarn", "snow_globe", "lanterns"] as const;
export type StoryProp = (typeof STORY_PROPS)[number];
export const isStoryProp = (p: string): p is StoryProp => (STORY_PROPS as readonly string[]).includes(p);

type V3 = [number, number, number];
/** Spot, turn (radians about Y) and scale per prop. Neon bedroom first, then a compact fallback for other rooms. */
const NEON_AT: Record<StoryProp, [V3, number, number?]> = {
  guitar: [[1.2, 0.6, 0.15], -1.3, 0.85], // lying on her bed
  easel: [[-1.5, 0, 0.12], 1.0, 0.85],
  telescope: [[0.62, 0.98, -1.42], 2.6, 0.32],
  succulents: [[0.95, 0.98, -1.45], 0],
  cranes: [[-1.62, 1.95, 0.25], Math.PI / 2],
  poster: [[-1.68, 1.45, 0.55], Math.PI / 2],
  yarn: [[1.0, 0.5, -0.35], 0, 0.8],
  snow_globe: [[-0.72, 0.78, -1.2], 0],
  lanterns: [[0, 2.2, -0.7], 0],
};
const COMPACT_AT: Record<StoryProp, [V3, number, number?]> = Object.fromEntries(
  Object.entries(NEON_AT).map(([k, [[x, y, z], r, sc]]) => [k, [[x * 0.6, y, z * 0.6], r, sc]]),
) as unknown as Record<StoryProp, [V3, number, number?]>;

const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c });
const glow = (c: number) => new THREE.MeshBasicMaterial({ color: c });

function add(g: THREE.Group, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  g.add(o);
  return o;
}

function guitar(g: THREE.Group) {
  const wood = lam(0xc9844a), dark = lam(0x3a2418);
  const body = new THREE.Group();
  body.rotation.z = 0.25;   // leaning on the wall
  add(body, new THREE.CylinderGeometry(0.16, 0.16, 0.08, 14), wood, 0, 0.2, 0, Math.PI / 2);
  add(body, new THREE.CylinderGeometry(0.12, 0.12, 0.08, 14), wood, 0, 0.42, 0, Math.PI / 2);
  add(body, new THREE.CylinderGeometry(0.04, 0.04, 0.085, 10), dark, 0, 0.32, 0.001, Math.PI / 2);
  add(body, new THREE.BoxGeometry(0.05, 0.42, 0.03), dark, 0, 0.75, 0);
  add(body, new THREE.BoxGeometry(0.08, 0.1, 0.03), dark, 0, 1.0, 0);
  g.add(body);
}

function easel(g: THREE.Group) {
  const wood = lam(0x8a5a32);
  add(g, new THREE.BoxGeometry(0.03, 1.3, 0.03), wood, -0.2, 0.62, 0, 0, 0, -0.12);
  add(g, new THREE.BoxGeometry(0.03, 1.3, 0.03), wood, 0.2, 0.62, 0, 0, 0, 0.12);
  add(g, new THREE.BoxGeometry(0.03, 1.2, 0.03), wood, 0, 0.58, -0.22, 0.35);
  add(g, new THREE.BoxGeometry(0.5, 0.03, 0.06), wood, 0, 0.62, 0.03);
  // a little sunset painting
  const c = document.createElement("canvas");
  c.width = 64; c.height = 48;
  const x = c.getContext("2d");
  if (x) {
    const grad = x.createLinearGradient(0, 0, 0, 48);
    grad.addColorStop(0, "#ff7eb6"); grad.addColorStop(0.6, "#ffb86b"); grad.addColorStop(0.61, "#3b2a6b"); grad.addColorStop(1, "#2a1d4f");
    x.fillStyle = grad; x.fillRect(0, 0, 64, 48);
    x.fillStyle = "#ffe066"; x.beginPath(); x.arc(32, 29, 8, Math.PI, 0); x.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  add(g, new THREE.BoxGeometry(0.46, 0.36, 0.02), new THREE.MeshBasicMaterial({ map: tex }), 0, 0.84, 0.05);
}

function telescope(g: THREE.Group) {
  const metal = lam(0x2b2f45), brass = lam(0xd6b25e);
  for (const a of [0, 2.1, 4.2]) add(g, new THREE.CylinderGeometry(0.012, 0.012, 0.9, 5), metal, Math.cos(a) * 0.12, 0.42, Math.sin(a) * 0.12, Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25);
  add(g, new THREE.CylinderGeometry(0.05, 0.035, 0.6, 10), lam(0xe8e8f0), 0, 0.92, -0.05, -1.0);
  add(g, new THREE.CylinderGeometry(0.055, 0.055, 0.05, 10), brass, 0, 1.1, -0.3, -1.0);
}

function succulents(g: THREE.Group) {
  const pots = [0xf2a0c4, 0x9fd8ff, 0xffe066, 0xb8f0c8];
  pots.forEach((c, i) => {
    const x = (i - 1.5) * 0.11;
    add(g, new THREE.CylinderGeometry(0.035, 0.028, 0.06, 8), lam(c), x, 0.03, 0);
    add(g, new THREE.IcosahedronGeometry(0.035, 0), lam(0x4fae6a), x, 0.08, 0);
  });
}

function cranes(g: THREE.Group) {
  const colors = [0xff8fc7, 0x8fd3ff, 0xffe680, 0xc3a6ff, 0x9fffc2];
  for (let s = 0; s < 3; s++) {
    const z = (s - 1) * 0.28;
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.2, z), new THREE.Vector3(0, -0.75, z)]),
      new THREE.LineBasicMaterial({ color: 0xffffff })));
    for (let i = 0; i < 4; i++) {
      const c = add(g, new THREE.ConeGeometry(0.035, 0.07, 3), glow(colors[(s * 4 + i) % 5]), 0, -0.1 - i * 0.18, z, 0, i, Math.PI / 2);
      c.userData.sway = s * 4 + i;
    }
  }
}

function poster(g: THREE.Group) {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 90;
  const x = c.getContext("2d");
  if (x) {   // an original retro-game style poster: pixel heart and a star field
    x.fillStyle = "#1b1440"; x.fillRect(0, 0, 64, 90);
    x.fillStyle = "#ffffff";
    for (let i = 0; i < 25; i++) x.fillRect((i * 37) % 64, (i * 53) % 60, 1, 1);
    x.fillStyle = "#ff4d8d";
    const heart = ["01100110", "11111111", "11111111", "01111110", "00111100", "00011000"];
    heart.forEach((row, r) => [...row].forEach((b, col) => { if (b === "1") x.fillRect(12 + col * 5, 24 + r * 5, 5, 5); }));
    x.fillStyle = "#7df9ff"; x.font = "bold 10px monospace"; x.textAlign = "center"; x.fillText("PRESS START", 32, 78);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  add(g, new THREE.PlaneGeometry(0.42, 0.6), new THREE.MeshBasicMaterial({ map: tex }), 0, 0, 0);
}

function yarn(g: THREE.Group) {
  add(g, new THREE.CylinderGeometry(0.17, 0.14, 0.16, 12, 1, true), lam(0xb98a55), 0, 0.08, 0);
  add(g, new THREE.CylinderGeometry(0.14, 0.14, 0.01, 12), lam(0x8a6038), 0, 0.005, 0);
  [[0xff8fc7, -0.06, 0.02], [0x8fd3ff, 0.06, -0.03], [0xfff0a0, 0, 0.06]].forEach(([c, x, z]) =>
    add(g, new THREE.SphereGeometry(0.07, 10, 8), lam(c), x, 0.15, z));
  add(g, new THREE.CylinderGeometry(0.006, 0.006, 0.35, 5), lam(0xdddddd), 0.04, 0.26, 0, 0, 0, 0.5);
}

function snowGlobe(g: THREE.Group) {
  add(g, new THREE.CylinderGeometry(0.05, 0.06, 0.04, 12), lam(0x6b3fa0), 0, 0.02, 0);
  const glass = new THREE.MeshLambertMaterial({ color: 0xcfe9ff, transparent: true, opacity: 0.35, depthWrite: false });
  add(g, new THREE.SphereGeometry(0.055, 12, 10), glass, 0, 0.09, 0);
  add(g, new THREE.ConeGeometry(0.02, 0.05, 6), lam(0x2f8f55), 0, 0.08, 0);
}

function lanterns(g: THREE.Group) {
  [[-0.75, 0xff9ec7], [-0.25, 0xffd27f], [0.25, 0xa8e6ff], [0.75, 0xd2b3ff]].forEach(([x, c], i) => {
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, 0.2, 0), new THREE.Vector3(x, 0.06, 0)]),
      new THREE.LineBasicMaterial({ color: 0x777777 })));
    const l = add(g, new THREE.SphereGeometry(0.065, 10, 8), glow(c), x, 0, 0);
    l.scale.y = 0.8;
    l.userData.sway = i;
  });
}

const BUILD: Record<StoryProp, (g: THREE.Group) => void> = {
  guitar, easel, telescope, succulents, cranes, poster, yarn, snow_globe: snowGlobe, lanterns,
};

/** Where her story props stand in this room (so holiday decorations can keep clear of them). */
export function storyPropPositions(props: string[], room: string): V3[] {
  const at = room === "neon" ? NEON_AT : COMPACT_AT;
  return props.filter(isStoryProp).map((p) => at[p][0]);
}

/** Build her story props for this room (unknown names are ignored). */
export function buildStoryProps(props: string[], room: string): THREE.Group {
  const root = new THREE.Group();
  root.name = "story-props";
  const at = room === "neon" ? NEON_AT : COMPACT_AT;
  for (const p of props.filter(isStoryProp)) {
    const g = new THREE.Group();
    g.name = `story:${p}`;
    BUILD[p](g);
    const [[x, y, z], r, sc] = at[p];
    g.position.set(x, y, z);
    g.scale.setScalar(sc ?? 1);
    if (p === "guitar") g.rotation.set(-Math.PI / 2 + 0.08, 0, r, "XZY");   // left lying on the bed / floor
    g.rotation.y = r;
    root.add(g);
  }
  return root;
}
