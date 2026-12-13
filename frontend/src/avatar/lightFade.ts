import * as THREE from "three";

/**
 * Room point lights dim as Nami gets close to them.
 *
 * A small point light (bedside lamp, CRT, campfire) falls off with distance squared,
 * so a lamp 30 cm from her arm lit that arm pure white (tally's "glowing" arm at the
 * window spot, next to the bedside lamp). Her MToon brightness cap can't stop that,
 * and the glow-sprite fade in room.ts only handles sprites. This scales each light by
 * (distance to her body / reach)^2, which turns "intensity / d^2" into roughly
 * "intensity / reach^2" near her: the lamp still lights her, it just can't blow her out.
 */
export const BODY_RADIUS = 0.25;   // arms hang about this far from her centre line
export const BODY_BOTTOM = 0.2, BODY_TOP = 1.55;
export const REACH = 0.9;
export const MIN_SCALE = 0.1;

/** Distance from a light to the nearest point of a rough capsule around her body. */
export function distanceToBody(lx: number, ly: number, lz: number, x: number, z: number): number {
  const dh = Math.max(0.05, Math.hypot(lx - x, lz - z) - BODY_RADIUS);
  const dy = ly < BODY_BOTTOM ? BODY_BOTTOM - ly : ly > BODY_TOP ? ly - BODY_TOP : 0;
  return Math.hypot(dh, dy);
}

/** How much of a light's intensity to keep when it is `d` metres from her body. */
export function nearLightScale(d: number, reach = REACH): number {
  if (d >= reach) return 1;
  return Math.max(MIN_SCALE, (d / reach) ** 2);
}

export class LightFader {
  private lights: { light: THREE.PointLight; scale: number }[] = [];
  private tmp = new THREE.Vector3();

  /** Collect the room's point lights (call when a room is built or swapped). */
  track(root: THREE.Object3D) {
    this.lights = [];
    root.traverse((o) => { if ((o as THREE.PointLight).isPointLight) this.lights.push({ light: o as THREE.PointLight, scale: 1 }); });
  }

  /** Undo last frame's scaling, so rooms that set intensity once keep their base value. Call before room.update. */
  restore() {
    for (const l of this.lights) { if (l.scale !== 1) l.light.intensity /= l.scale; l.scale = 1; }
  }

  /** Dim each light by how close it is to her. Call after room.update (which may animate intensity). */
  apply(x: number, z: number) {
    for (const l of this.lights) {
      const p = l.light.getWorldPosition(this.tmp);
      l.scale = nearLightScale(distanceToBody(p.x, p.y, p.z, x, z));
      l.light.intensity *= l.scale;
    }
  }
}
