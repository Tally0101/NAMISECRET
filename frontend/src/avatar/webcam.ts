/**
 * Nami's webcam: the view of her room, which she can aim. Shots frame her face,
 * her whole body, the whole room, follow her while she walks, or point at a
 * spot. Every move is smoothed (critically damped) so it never jumps.
 */
import * as THREE from "three";
import { NEON_SPOTS, PLACES, type Place, type RoomSpots } from "./locomotion";

export type Shot = "face" | "full_body" | "room" | "follow" | Place;
export const SHOTS: Shot[] = ["face", "full_body", "room", "follow", ...PLACES];

/** Field of view per spot shot (the framing itself is computed from her and the spot). */
const SPOT_FOV: Record<Place, number> = { center: 42, desk: 50, bed: 52, window: 50, tv: 48, shelves: 52, couch: 52,
  shore: 58, bonfire: 52, counter: 50, table: 50, cabinets: 54, prizes: 50 };
function damp(current: THREE.Vector3, target: THREE.Vector3, vel: THREE.Vector3, smooth: number, dt: number) {
  // critically damped spring (Game Programming Gems 4, "SmoothDamp")
  const omega = 2 / smooth;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current.clone().sub(target);
  const temp = vel.clone().addScaledVector(change, omega).multiplyScalar(dt);
  vel.sub(temp.clone().multiplyScalar(omega)).multiplyScalar(exp);
  current.copy(target).add(change.add(temp).multiplyScalar(exp));
}

export class Webcam {
  shot: Shot = "face";
  /** The current room's spots (what a spot shot points at). */
  spots: RoomSpots = NEON_SPOTS;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private posVel = new THREE.Vector3();
  private lookVel = new THREE.Vector3();
  private fov = 32;
  private targetPos = new THREE.Vector3();
  private targetLook = new THREE.Vector3();
  private started = false;
  /** Portrait windows need a wider view. */
  portrait = false;
  /** Seconds the camera takes to settle (smaller = snappier). */
  smooth = 0.45;
  /** Face-shot distance; VRMs are real-scale so sit closer than the placeholder. */
  faceDistance = 1.4;

  constructor(private camera: THREE.PerspectiveCamera) {}

  setShot(shot: Shot) { this.shot = shot; }
  /** When she's seated facing somewhere other than the webcam side, face/full-body shots come round to her front. */
  facingYaw: number | null = null;

  /** head: her head (world); body: her feet position (world, y=0). */
  update(dt: number, head: THREE.Vector3, body: THREE.Vector3) {
    let fov = 32;
    switch (this.shot) {
      case "face": {
        const f = head.clone(); f.y -= 0.12;
        this.targetLook.copy(f);
        const y = this.facingYaw ?? 0;
        this.targetPos.set(f.x + Math.sin(y) * this.faceDistance, f.y + 0.08, f.z + Math.cos(y) * this.faceDistance);
        break;
      }
      case "full_body": {
        const y = this.facingYaw ?? 0;
        this.targetLook.set(body.x, 0.85, body.z);
        this.targetPos.set(body.x + Math.sin(y) * 2.6, 1.25, body.z + Math.cos(y) * 2.6);
        fov = 40;
        break;
      }
      case "follow":
        this.targetLook.set(body.x, 1.1, body.z);
        this.targetPos.set(body.x * 0.7, 1.5, Math.max(body.z + 2.0, 1.3));
        fov = 44;
        break;
      case "room":
        this.targetLook.set(0.1, 0.95, -0.85);
        this.targetPos.set(0.15, 1.75, 2.9);
        fov = 56;
        break;
      default: {
        // Frame her and the spot's feature together, from the webcam side of the room.
        const spot = this.spots[this.shot as Place] ?? this.spots.center;
        const [ox, oy, oz] = spot.look;
        const mx = (body.x + ox) / 2, mz = (body.z + oz) / 2;
        this.targetLook.set(mx, (1.15 + Math.min(oy, 1.7)) / 2, mz);
        this.targetPos.set(mx * 0.75, 1.5, Math.max(body.z, oz) + 1.75);
        fov = SPOT_FOV[this.shot];
      }
    }
    if (this.portrait) fov = Math.max(fov, 45) * 1.15;
    if (!this.started) {
      this.pos.copy(this.targetPos); this.look.copy(this.targetLook); this.fov = fov; this.started = true;
    } else {
      damp(this.pos, this.targetPos, this.posVel, this.smooth, dt);
      damp(this.look, this.targetLook, this.lookVel, this.smooth * 0.8, dt);
      this.fov += (fov - this.fov) * (1 - Math.exp(-dt * 4));
    }
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
  }

  /** Jump straight to the current shot (no easing), e.g. after loading an avatar. */
  snap() { this.started = false; }

  /** True once the camera has (nearly) reached its shot. */
  get settled() { return this.pos.distanceTo(this.targetPos) < 0.03 && this.look.distanceTo(this.targetLook) < 0.03; }
}
