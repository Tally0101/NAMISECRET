/**
 * Birthday and holiday decorations (feature 10): small low-poly props added to
 * her room on the days the backend says (GET /api/life -> decor). Closed set of
 * kinds; nothing here comes from the model. Cheap on integrated GPUs: a few
 * dozen low-segment meshes, shared materials, no shadows, no lights.
 */
import * as THREE from "three";
import { buildStoryProps } from "./storyProps";

export const DECOR_KINDS = ["birthday", "halloween", "christmas", "new_year", "valentine"] as const;
export type DecorKind = (typeof DECOR_KINDS)[number];

export const isDecor = (k: string): k is DecorKind => (DECOR_KINDS as readonly string[]).includes(k);

type V3 = [number, number, number];
/** Where things go. The neon bedroom has room for them along the walls; other rooms get a compact set. */
interface Layout { corner: V3; front: V3; side: V3; wall: V3; wallWidth: number }
const NEON: Layout = { corner: [-1.3, 0, 0.55], front: [0.8, 0, 0.6], side: [1.35, 0, 0.35], wall: [0, 2.05, -1.55], wallWidth: 2.6 };
const COMPACT: Layout = { corner: [-0.9, 0, 0.5], front: [0.7, 0, 0.55], side: [1.0, 0, 0.2], wall: [0, 1.9, -0.9], wallWidth: 1.6 };

const mat = (color: number, emissive = 0, rough = 0.6) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, emissive, emissiveIntensity: emissive ? 0.6 : 0 });

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, at: V3, name = "decor"): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.position.set(...at);
  o.name = name;
  o.castShadow = false;
  o.receiveShadow = false;
  return o;
}

/** Text on a plane (a banner) from a small canvas. */
function banner(text: string, color: string, at: V3, width: number): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 64;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "rgba(0,0,0,0)";
    g.clearRect(0, 0, c.width, c.height);
    g.font = "bold 44px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = color;
    g.fillText(text, 256, 34);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return mesh(new THREE.PlaneGeometry(width, width / 8),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }), at, "decor-banner");
}

function balloons(at: V3, colors: number[]): THREE.Group {
  const g = new THREE.Group();
  g.position.set(...at);
  const string = new THREE.LineBasicMaterial({ color: 0xdddddd });
  colors.forEach((c, i) => {
    const x = (i - (colors.length - 1) / 2) * 0.16, y = 1.45 + (i % 2) * 0.14, z = (i % 3) * 0.05;
    const b = mesh(new THREE.SphereGeometry(0.11, 10, 8), mat(c, 0, 0.35), [x, y, z], "decor-balloon");
    b.scale.y = 1.2;
    b.userData.bob = i * 1.3;
    b.userData.baseY = y;
    g.add(b);
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, y - 0.13, z), new THREE.Vector3(0, 0.55, 0)]), string));
  });
  return g;
}

function cake(at: V3): THREE.Group {
  const g = new THREE.Group();
  g.position.set(...at);
  g.add(mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.5, 10), mat(0x5b3a8c), [0, 0.25, 0]));            // stool
  g.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.09, 14), mat(0xfff0f5), [0, 0.545, 0]));          // cake
  g.add(mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.02, 14), mat(0xff6fb5), [0, 0.6, 0]));          // icing
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    g.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 5), mat(0x9fd8ff), [Math.cos(a) * 0.06, 0.635, Math.sin(a) * 0.06]));
    const flame = mesh(new THREE.SphereGeometry(0.012, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffc04d }), [Math.cos(a) * 0.06, 0.67, Math.sin(a) * 0.06], "decor-flame");
    flame.userData.flicker = i;
    g.add(flame);
  }
  return g;
}

function pumpkin(at: V3, s = 1): THREE.Group {
  const g = new THREE.Group();
  g.position.set(...at);
  g.scale.setScalar(s);
  const body = mesh(new THREE.SphereGeometry(0.14, 10, 8), mat(0xff7a1a, 0x401800), [0, 0.11, 0], "decor-pumpkin");
  body.scale.y = 0.75;
  g.add(body);
  g.add(mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.06, 5), mat(0x3a5a1a), [0, 0.24, 0]));
  return g;
}

function tree(at: V3): THREE.Group {
  const g = new THREE.Group();
  g.position.set(...at);
  g.add(mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.16, 6), mat(0x5a3a22), [0, 0.08, 0]));
  [[0.36, 0.42, 0.3], [0.28, 0.36, 0.6], [0.19, 0.3, 0.86]].forEach(([r, h, y]) =>
    g.add(mesh(new THREE.ConeGeometry(r, h, 8), mat(0x1f7a3f), [0, y, 0], "decor-tree")));
  g.add(mesh(new THREE.OctahedronGeometry(0.06), new THREE.MeshBasicMaterial({ color: 0xffe066 }), [0, 1.07, 0], "decor-star"));
  const colors = [0xff4d6d, 0x4dd2ff, 0xffe066, 0xb388ff];
  for (let i = 0; i < 10; i++) {
    const y = 0.28 + (i / 10) * 0.65, r = 0.34 - (i / 10) * 0.22, a = i * 2.1;
    g.add(mesh(new THREE.SphereGeometry(0.025, 6, 4), new THREE.MeshBasicMaterial({ color: colors[i % 4] }),
      [Math.cos(a) * r, y, Math.sin(a) * r], "decor-light"));
  }
  return g;
}

function stringLights(l: Layout, colors: number[]): THREE.Group {
  const g = new THREE.Group();
  const n = 14;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const x = l.wall[0] + (u - 0.5) * l.wallWidth;
    const y = l.wall[1] - Math.sin(u * Math.PI * 3) ** 2 * 0.12;
    const bulb = mesh(new THREE.SphereGeometry(0.022, 6, 4), new THREE.MeshBasicMaterial({ color: colors[i % colors.length] }),
      [x, y, l.wall[2] + 0.02], "decor-light");
    bulb.userData.twinkle = i;
    g.add(bulb);
  }
  return g;
}

function hearts(l: Layout): THREE.Group {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.05);
  shape.bezierCurveTo(0.08, 0.02, 0.05, 0.09, 0, 0.05);
  shape.bezierCurveTo(-0.05, 0.09, -0.08, 0.02, 0, -0.05);
  const geo = new THREE.ShapeGeometry(shape, 6);
  for (let i = 0; i < 9; i++) {
    const u = i / 8;
    g.add(mesh(geo, new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff4d8d : 0xffb3d1, side: THREE.DoubleSide }),
      [l.wall[0] + (u - 0.5) * l.wallWidth, l.wall[1] - Math.sin(u * Math.PI) * 0.1, l.wall[2] + 0.02], "decor-heart"));
  }
  return g;
}

function confetti(l: Layout): THREE.Group {
  const g = new THREE.Group();
  const colors = [0xffe066, 0xff4d8d, 0x4dd2ff, 0xb388ff];
  const geo = new THREE.PlaneGeometry(0.03, 0.015);
  for (let i = 0; i < 40; i++) {
    const m = mesh(geo, new THREE.MeshBasicMaterial({ color: colors[i % 4], side: THREE.DoubleSide }),
      [(((i * 37) % 100) / 100 - 0.5) * l.wallWidth, 0.01, (((i * 53) % 100) / 100) * 1.2 - 0.6], "decor-confetti");
    m.rotation.set(-Math.PI / 2, 0, i);
    g.add(m);
  }
  return g;
}

/** Build the props for today's decorations. Returns an empty group for nothing. */
export function buildDecorations(kinds: string[], room: string, storyProps: string[] = []): THREE.Group {
  const root = new THREE.Group();
  root.name = "decorations";
  const l = room === "neon" ? NEON : COMPACT;
  const want = kinds.filter(isDecor);
  for (const k of want) {
    switch (k) {
      case "birthday":
        root.add(balloons(l.corner, [0xff6fb5, 0x6fd3ff, 0xffe066, 0xb388ff, 0x7dffb3]));
        root.add(cake(l.front));
        root.add(banner("HAPPY BIRTHDAY", "#ffd1ec", [l.wall[0], l.wall[1] - 0.25, l.wall[2] + 0.03], l.wallWidth * 0.7));
        break;
      case "halloween":
        root.add(pumpkin(l.corner), pumpkin([l.corner[0] + 0.25, 0, l.corner[2] - 0.15], 0.7), pumpkin(l.side, 0.85));
        root.add(stringLights(l, [0xff8c1a, 0x9b4dff]));
        break;
      case "christmas":
        root.add(tree(want.includes("birthday") ? l.side : l.corner));
        root.add(stringLights(l, [0xff4d6d, 0x7dffb3, 0xffe066, 0x4dd2ff]));
        break;
      case "new_year":
        root.add(banner("HAPPY NEW YEAR", "#ffe680", [l.wall[0], l.wall[1] - 0.25, l.wall[2] + 0.03], l.wallWidth * 0.7));
        root.add(confetti(l));
        root.add(balloons(l.side, [0xffe066, 0xc0c0c0, 0xffe066]));
        break;
      case "valentine":
        root.add(hearts(l));
        break;
    }
  }
  if (storyProps.length) root.add(buildStoryProps(storyProps, room));   // things she added (story events)
  return root;
}

/** Gentle motion (balloons bob, lights twinkle, candles flicker). Call each frame. */
export function animateDecorations(root: THREE.Object3D | null, t: number): void {
  if (!root || root.children.length === 0) return;
  root.traverse((o) => {
    const u = o.userData;
    if (u.bob !== undefined) o.position.y = u.baseY + Math.sin(t * 1.1 + u.bob) * 0.025;
    if (u.flicker !== undefined) o.scale.setScalar(0.85 + 0.25 * Math.abs(Math.sin(t * 9 + u.flicker * 2)));
    if (u.sway !== undefined) o.rotation.x = Math.sin(t * 0.8 + u.sway) * 0.15;
    if (u.twinkle !== undefined) o.visible = Math.sin(t * 1.7 + u.twinkle * 1.9) > -0.85;
  });
}

export function disposeDecorations(root: THREE.Object3D | null): void {
  root?.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const x of mats) { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); }
  });
}
