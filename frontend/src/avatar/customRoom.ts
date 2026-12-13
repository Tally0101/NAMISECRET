/**
 * Extra rooms supplied by the user (assets/rooms/<name>/room.fbx + baked
 * textures/<Material>.png, served by the backend at /rooms/<name>/). These are
 * typically VRChat-style worlds with all lighting baked into the textures, so
 * they're drawn unlit (MeshBasicMaterial): that looks like the original and is
 * the cheapest thing a GPU can render. Glowing parts are pushed above 1.0 so
 * the bloom pass picks them up in "high".
 *
 * The model is scaled/placed with a small per-room layout (ROOM_LAYOUTS) so
 * Nami stands on its floor in front of the webcam.
 */
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import type { Room, RoomQuality } from "./room";
import { NEON_SPOTS, type RoomSpots } from "./locomotion";
import { NEON_SEATS, type RoomSeats } from "./sitting";
import { BUILTIN_ROOMS } from "./rooms";

export interface RoomLayout {
  /** Uniform scale applied to the model (FBX from Unity is often in cm). */
  scale: number;
  /** Where the model's origin goes in Nami's room frame (x, y, z) and its yaw. */
  offset: [number, number, number];
  yaw: number;
  /** Material names that glow (bloom), and ones to hide (colliders etc). */
  glow: string[];
  hide: string[];
  /** FBX material name -> texture file name (without .png); "#rrggbb" = flat colour. */
  textures: Record<string, string>;
  /** Materials drawn see-through (e.g. window glass), with their opacity. */
  glass: Record<string, number>;
  /** Equirectangular sky seen through the windows (sky.jpg), if the room has one. */
  sky: boolean;
  /** Where she can walk in this room (Nami's room frame). Without it she stays on her mark. */
  spots?: RoomSpots;
  /** Where she can sit (Nami's room frame). */
  seats?: RoomSeats;
}

export const ROOM_LAYOUTS: Record<string, RoomLayout> = {
  "lonely-starlight": {
    // Nami stands on open floor in front of the hex-light wall, bed to her left
    scale: 0.01, offset: [-1.0, 0, 1.4], yaw: 0,
    glow: ["HexLights", "LampLights", "CeilingLight"],
    hide: ["Invis", "BedCollider"],
    textures: { LampLight: "LampLights", HEX: "Hex", Frame: "#0a0610", RugRim: "#0a0610" },
    glass: { Window: 0.55 },
    sky: true,
    // From a raycast floor map of the model (bed x -4..-1.1 / z -1.8..0.7, cushions z 1.5..2.3,
    // hex wall at z -1.6). Routes go through the open floor right of the bed.
    spots: {
      center: { pos: [0, 0.05], via: [], look: [0, 1.4, 2] },
      bed: { pos: [-0.8, -0.45], via: [[-0.35, -0.2]], look: [-2.4, 0.6, -0.5] },
      window: { pos: [-0.55, -1.05], via: [[-0.2, -0.5]], look: [-1.0, 1.3, -1.6] },
      couch: { pos: [-1.4, 1.05], via: [[-0.6, 0.9]], look: [-1.5, 0.5, 2.0] },
    },
    // Heights from the same raycast map: bed top ~0.5 with its right edge at x -1.15; the
    // couch seat ~0.35 between its front lip (z 1.5) and the back cushions.
    seats: {
      bed: { place: "bed", via: [[-0.35, -0.2]], stand: [-0.92, -0.3], hips: [-1.4, -0.3], yaw: Math.PI / 2, height: 0.5 },
      couch: { place: "couch", via: [[-0.6, 0.9]], stand: [-1.4, 1.22], hips: [-1.4, 1.76], yaw: Math.PI, height: 0.36 },
    },
  },
};

/** A room's walk spots: the neon bedroom's, a custom room's map, or just its center mark. */
export function roomSpots(name: string, builtin: string): RoomSpots {
  if (name === builtin) return NEON_SPOTS;
  if (BUILTIN_ROOMS[name]) return BUILTIN_ROOMS[name].spots;
  return ROOM_LAYOUTS[name]?.spots ?? { center: { pos: [0, 0.05], via: [], look: [0, 1.4, 2] } };
}

/** A room's seats: the neon bedroom's, a custom room's, or none. */
export function roomSeats(name: string, builtin: string): RoomSeats {
  if (name === builtin) return NEON_SEATS;
  if (BUILTIN_ROOMS[name]) return BUILTIN_ROOMS[name].seats;
  return ROOM_LAYOUTS[name]?.seats ?? {};
}

/** Friendly names of places, for what she's told. */
export const PLACE_NAMES: Record<string, Partial<Record<string, string>>> = {
  "lonely-starlight": { bed: "the bed", window: "the hex-light window", couch: "the couch and cushions", center: "the middle of the room" },
};
const DEFAULT_LAYOUT: RoomLayout = { scale: 1, offset: [0, 0, 0], yaw: 0, glow: [], hide: ["Invis"], textures: {}, glass: {}, sky: false };

export interface CustomRoom extends Room {
  /** For debugging/tuning: mesh + material names and the model's bounds. */
  info: { meshes: { name: string; materials: string[] }[]; min: number[]; max: number[] };
}

export async function loadCustomRoom(name: string, quality: RoomQuality): Promise<CustomRoom> {
  const base = `/rooms/${encodeURIComponent(name)}/`;
  const layout = ROOM_LAYOUTS[name] ?? DEFAULT_LAYOUT;
  // The FBX names its original texture files; we use our own textures, so skip those requests.
  const manager = new THREE.LoadingManager();
  const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
  manager.setURLModifier((url) => (url.endsWith("room.fbx") ? url : BLANK));
  const model = await new FBXLoader(manager).loadAsync(base + "room.fbx");
  const texLoader = new THREE.TextureLoader();
  const textures = new Map<string, THREE.Texture>();
  const tex = (mat: string) => {
    if (!textures.has(mat)) {
      const t = texLoader.load(`${base}textures/${encodeURIComponent(mat)}.png`);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      textures.set(mat, t);
    }
    return textures.get(mat)!;
  };
  const meshes: CustomRoom["info"]["meshes"] = [];
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const old = Array.isArray(m.material) ? m.material : [m.material];
    meshes.push({ name: m.name, materials: old.map((x) => x.name) });
    const next = old.map((x) => {
      const nm = x.name.replace(/\.\d+$/, "");
      const file = layout.textures[nm] ?? nm;
      const b = file.startsWith("#")
        ? new THREE.MeshBasicMaterial({ color: file, name: nm })
        : new THREE.MeshBasicMaterial({ map: tex(file), name: nm });
      if (nm in layout.glass) { b.transparent = true; b.opacity = layout.glass[nm]; b.depthWrite = false; }
      if (layout.glow.includes(nm) && quality === "high") b.color.multiplyScalar(1.8);
      if (layout.hide.includes(nm)) b.visible = false;
      return b;
    });
    m.material = Array.isArray(m.material) ? next : next[0];
    for (const x of old) x.dispose();
  });
  const group = new THREE.Group();
  model.scale.setScalar(layout.scale);
  model.rotation.y = layout.yaw;
  model.position.set(...layout.offset);
  group.add(model);
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  if (layout.sky && quality === "high") {
    const sky = texLoader.load(base + "sky.jpg");
    sky.colorSpace = THREE.SRGBColorSpace;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide, fog: false }));
    group.add(dome);
  }
  // a little light for Nami herself (the room is unlit/baked)
  group.add(new THREE.HemisphereLight(0xc7a2ff, 0x1a0b2e, 1.2));
  const key = new THREE.DirectionalLight(0xe9d8ff, 1.2);
  key.position.set(0.5, 3, 2.5);
  group.add(key, key.target);
  return {
    group,
    keyLight: key,
    update() {},
    info: { meshes, min: box.min.toArray(), max: box.max.toArray() },
  };
}
