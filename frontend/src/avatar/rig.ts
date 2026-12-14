import * as THREE from "three";
import type { AvatarPose } from "./director";

/** Anything the stage can render as Nami. */
export interface AvatarRig {
  readonly kind: "procedural" | "vrm";
  readonly root: THREE.Object3D;
  /** World-space point the camera should frame (roughly between the eyes). */
  focusPoint(target: THREE.Vector3): THREE.Vector3;
  apply(pose: AvatarPose, camera: THREE.Camera): void;
  update(dt: number): void;
  /** Performance mode: run hair/skirt physics every Nth frame (1 = every frame). */
  hairEvery?: number;
  dispose(): void;
  /** Leg geometry at rest (for sitting so her feet reach the floor). */
  legs?(): import("./sitting").Legs;
}

let toonGradient: THREE.DataTexture | null = null;

/** 3-step gradient for cel shading (the PS2/anime look, cheap on iGPUs). */
export function toonGradientMap(): THREE.DataTexture {
  if (toonGradient) return toonGradient;
  const data = new Uint8Array([90, 90, 90, 255, 180, 180, 180, 255, 255, 255, 255, 255]);
  toonGradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  toonGradient.minFilter = THREE.NearestFilter;
  toonGradient.magFilter = THREE.NearestFilter;
  toonGradient.needsUpdate = true;
  return toonGradient;
}

export function toon(color: THREE.ColorRepresentation, extra: Partial<THREE.MeshToonMaterialParameters> = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: toonGradientMap(), ...extra });
}

export function disposeTree(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose?.();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      mat.dispose();
    }
  });
}
