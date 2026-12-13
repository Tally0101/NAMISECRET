/**
 * Small toolkit for the procedural rooms (beach, café, arcade): materials that
 * follow the High/Low graphics setting, primitive helpers and canvas textures.
 * Same rules as room.ts: PBR in High, Lambert in Low, lit surfaces capped under
 * the bloom threshold so only "neon" (values above 1) glows.
 */
import * as THREE from "three";
import { capBrightness, type RoomQuality } from "../room";

export interface Kit {
  hi: boolean;
  group: THREE.Group;
  mat(color: THREE.ColorRepresentation, o?: { map?: THREE.Texture | null; rough?: number; metal?: number; side?: THREE.Side; transparent?: boolean; opacity?: number }): THREE.Material;
  /** Unlit; values above 1 bloom in High. */
  lit(color: THREE.ColorRepresentation, boost?: number, extra?: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial;
  add<T extends THREE.Object3D>(o: T, x: number, y: number, z: number, ry?: number, parent?: THREE.Object3D): T;
  box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry?: number, parent?: THREE.Object3D): THREE.Mesh;
  cyl(rt: number, rb: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg?: number, parent?: THREE.Object3D): THREE.Mesh;
  sphere(r: number, m: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D): THREE.Mesh;
  plane(w: number, h: number, m: THREE.Material, x: number, y: number, z: number, ry?: number, parent?: THREE.Object3D): THREE.Mesh;
  /** Horizontal plane (floors, rugs, water). */
  flat(w: number, d: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh;
  /** Shadows on in High for solid meshes (call once at the end). */
  finishShadows(key: THREE.DirectionalLight, skip?: THREE.Object3D[]): void;
}

export function makeKit(quality: RoomQuality): Kit {
  const hi = quality === "high";
  const group = new THREE.Group();
  const add = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, ry = 0, parent: THREE.Object3D = group): T => {
    o.position.set(x, y, z); o.rotation.y = ry; parent.add(o); return o;
  };
  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0, parent?: THREE.Object3D) =>
    add(new THREE.Mesh(geo, m), x, y, z, ry, parent);
  const kit: Kit = {
    hi, group,
    mat(color, o = {}) {
      const common = { color, map: o.map ?? null, side: o.side ?? THREE.FrontSide, transparent: o.transparent ?? false, opacity: o.opacity ?? 1 };
      if (!hi) return new THREE.MeshLambertMaterial(common);
      const m = new THREE.MeshStandardMaterial({ ...common, roughness: o.rough ?? 0.8, metalness: o.metal ?? 0 });
      capBrightness(m);
      return m;
    },
    lit(color, boost = 1, extra = {}) {
      const m = new THREE.MeshBasicMaterial({ ...extra });
      m.color.set(color).multiplyScalar(hi ? boost : 1);
      return m;
    },
    add,
    box: (w, h, d, m, x, y, z, ry = 0, parent) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z, ry, parent),
    cyl: (rt, rb, h, m, x, y, z, seg = 14, parent) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z, 0, parent),
    sphere: (r, m, x, y, z, parent) => mesh(new THREE.SphereGeometry(r, hi ? 16 : 10, hi ? 12 : 8), m, x, y, z, 0, parent),
    plane: (w, h, m, x, y, z, ry = 0, parent) => mesh(new THREE.PlaneGeometry(w, h), m, x, y, z, ry, parent),
    flat(w, d, m, x, y, z) {
      const p = mesh(new THREE.PlaneGeometry(w, d), m, x, y, z);
      p.rotation.x = -Math.PI / 2;
      return p;
    },
    finishShadows(key, skip = []) {
      if (!hi) return;
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      const c = key.shadow.camera;
      c.left = -3; c.right = 3; c.top = 2.6; c.bottom = -2.2; c.near = 0.5; c.far = 10;
      key.shadow.bias = -0.0006;
      key.shadow.normalBias = 0.02;
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.receiveShadow = true;
        m.castShadow = !(m.material instanceof THREE.MeshBasicMaterial) && !skip.includes(o);
      });
    },
  };
  return kit;
}

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
export function canvasTex(w: number, h: number, draw: Draw, repeat?: [number, number]) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

/** Deterministic noise for textures (same look every launch). */
export function prng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Neon text on a transparent canvas (for signs). */
export function neonText(text: string, color: string, w = 512, h = 128, font = "bold 84px sans-serif") {
  return canvasTex(w, h, (g) => {
    g.font = font; g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = color; g.shadowBlur = 18;
    g.strokeStyle = color; g.lineWidth = 6; g.strokeText(text, w / 2, h / 2);
    g.shadowBlur = 0; g.fillStyle = "#ffffff"; g.fillText(text, w / 2, h / 2);
  });
}
