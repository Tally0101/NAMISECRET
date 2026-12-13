/**
 * 3D mouth interior (dark mouth cavity, upper teeth, lower teeth, tongue) for VRM avatars.
 *
 * Default style "pack": the detailed meshes from nami_mouth.glb (Tally's mouth
 * asset pack, see assets/mouth/README.md). Style "anime" (ANIME_TUNING) builds
 * simple flat shapes in code instead: a tooth band, a tongue and a dark cavity.
 * Many VRMs, including VRoid exports, only open the
 * mouth with morph targets and have no jaw bone, so this module:
 *
 *   1. Measures the mouth from the avatar's own "aa" morph target: where the
 *      lips meet, how wide the mouth is, and how far the lower lip drops for
 *      each expression (aa, oh, happy, surprised...). Nothing is hard-coded
 *      per model, and the VRM file is never modified.
 *   2. Parents the upper teeth to the head bone at that spot.
 *   3. Moves the lower teeth and tongue down each frame by the lower lip's
 *      drop, computed from the expressions' live output weights, so lip sync
 *      keeps driving the mouth exactly as before.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { VRM } from "@pixiv/three-vrm";

/** Width of the pack's dental arch, metres (from its README). */
export const PACK_DENTAL_WIDTH = 0.037;

export interface MouthFit {
  /** Point where the lips meet at rest, in the morph mesh's space. */
  seam: THREE.Vector3;
  /** Mouth width (corner to corner of the moving region), metres. */
  width: number;
  /** Indices (into the positions array) of lower-lip vertices. */
  lowerLip: number[];
}

/**
 * Pure fit from one morph target (normally "aa"): rest positions and
 * relative deltas, both xyz-interleaved. Returns null when the morph doesn't
 * open the mouth (nothing drops).
 */
export function fitMouth(positions: ArrayLike<number>, deltas: ArrayLike<number>): MouthFit | null {
  const n = Math.min(positions.length, deltas.length) / 3;
  let minDy = 0, maxDy = 0, maxMag = 0;
  for (let i = 0; i < n; i++) {
    const dy = deltas[i * 3 + 1];
    minDy = Math.min(minDy, dy);
    maxDy = Math.max(maxDy, dy);
    maxMag = Math.max(maxMag, Math.hypot(deltas[i * 3], dy, deltas[i * 3 + 2]));
  }
  if (minDy > -1e-4) return null;

  // Front-most moving vertex: lips are in front of the mouth cavity.
  let frontZ = -Infinity, minX = Infinity, maxX = -Infinity;
  for (let i = 0; i < n; i++) {
    const mag = Math.hypot(deltas[i * 3], deltas[i * 3 + 1], deltas[i * 3 + 2]);
    if (mag < maxMag * 0.25) continue;
    frontZ = Math.max(frontZ, positions[i * 3 + 2]);
    minX = Math.min(minX, positions[i * 3]);
    maxX = Math.max(maxX, positions[i * 3]);
  }
  const lipDepth = 0.006; // lips are within ~6 mm of the front-most moving vertex
  const lower: number[] = [];
  let ly = 0, uy = 0, lz = 0, uc = 0, lx = 0;
  for (let i = 0; i < n; i++) {
    if (positions[i * 3 + 2] < frontZ - lipDepth) continue;
    const dy = deltas[i * 3 + 1];
    if (dy <= minDy * 0.6) { lower.push(i); ly += positions[i * 3 + 1]; lz += positions[i * 3 + 2]; lx += positions[i * 3]; }
    else if (maxDy > 0 && dy >= maxDy * 0.6) { uy += positions[i * 3 + 1]; uc++; }
  }
  if (!lower.length) return null;
  ly /= lower.length; lz /= lower.length; lx /= lower.length;
  const seamY = uc ? (ly + uy / uc) / 2 : ly;
  return { seam: new THREE.Vector3(lx, seamY, lz), width: maxX - minX, lowerLip: lower };
}

/** Mean y-delta of the given vertices in one morph target (negative = drops). */
export function meanDy(deltas: ArrayLike<number>, verts: number[]): number {
  if (!verts.length) return 0;
  let s = 0;
  for (const i of verts) s += deltas[i * 3 + 1] ?? 0;
  return s / verts.length;
}

/** How far the jaw drops given expression weights and per-expression drops. */
export function jawDrop(weights: Record<string, number>, drops: Record<string, number>, max: number): number {
  let d = 0;
  for (const [name, w] of Object.entries(weights)) d += w * (drops[name] ?? 0);
  return Math.min(Math.max(d, 0), max);
}

// ---- anime-style mouth parts ------------------------------------------------

/** Colours for the anime mouth (flat, unlit like the MToon face). */
export const ANIME_COLORS = { cavity: 0x2b0d18, upperTeeth: 0xf6f1ea, lowerTeeth: 0xe4dbd3, tongue: 0xb84a5c };

/** Pack-space front of the teeth (pack README: +Z front, bite line y=0). */
const FRONT_Z = 0.0074;

function flat(color: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
}

/** A curved band following the dental arch: front at FRONT_Z - inset, given half-width and height. */
function archBand(halfWidth: number, height: number, inset: number, color: number): THREE.Mesh {
  const r = 0.02;
  const span = 2 * Math.asin(Math.min(halfWidth / r, 0.99));
  const geo = new THREE.CylinderGeometry(r, r, height, 24, 1, true, -span / 2, span);
  const m = new THREE.Mesh(geo, flat(color));
  m.position.z = FRONT_Z - inset - r;
  return m;
}

/**
 * Build the anime mouth in pack units (dental width {@link PACK_DENTAL_WIDTH}).
 * The cavity's height is driven by the jaw in {@link MouthRig.update}.
 */
export function buildAnimeMouth(): { upper: THREE.Object3D; lower: THREE.Object3D; tongue: THREE.Object3D; cavity: THREE.Mesh } {
  const upper = archBand(0.0152, 0.0045, 0.0012, ANIME_COLORS.upperTeeth);
  upper.position.y = 0.0040; // bottom edge just below the bite line, top hidden by the upper lip
  upper.name = "upper_teeth";
  const lower = archBand(0.0125, 0.0014, 0.0022, ANIME_COLORS.lowerTeeth);
  lower.position.y = -0.0010;
  lower.name = "lower_teeth";
  const tongue = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), flat(ANIME_COLORS.tongue));
  tongue.scale.set(0.012, 0.0032, 0.0065);
  tongue.position.set(0, -0.0012, FRONT_Z - 0.0085);
  tongue.name = "tongue";
  // Unit circle, scaled each frame: dark back of the mouth so it never reads as a flat pink gash.
  const cavity = new THREE.Mesh(new THREE.CircleGeometry(1, 32), flat(ANIME_COLORS.cavity));
  cavity.position.z = FRONT_Z - 0.0095;
  cavity.name = "cavity";
  return { upper, lower, tongue, cavity };
}

// ---- three.js / VRM glue --------------------------------------------------

type MorphBind = { primitives: THREE.Mesh[]; index: number; weight: number };
const isMorphBind = (b: unknown): b is MorphBind =>
  !!b && typeof (b as MorphBind).index === "number" && Array.isArray((b as MorphBind).primitives);

function morphBinds(vrm: VRM, name: string): MorphBind[] {
  const e = vrm.expressionManager?.getExpression(name);
  return e ? (e.binds as unknown[]).filter(isMorphBind) : [];
}

const MOUTH_EXPRESSIONS = ["aa", "ih", "ou", "ee", "oh", "happy", "angry", "sad", "relaxed", "surprised"];

/** Tuning, in metres. Exposed so the debug API can nudge the fit live. */
export interface MouthTuning {
  /** How far behind the lip surface the front teeth sit. */
  back: number;
  /** Raise the bite line above the lip seam (shows upper teeth on "aa"). */
  lift: number;
  /** Dental arch width as a fraction of mouth width. */
  widthRatio: number;
  /** Jaw travel as a fraction of the lower lip's drop. */
  jawFollow: number;
  /** Extra retreat when the lips are closed, so teeth never poke through the seam. */
  closedRetreat: number;
  /** "pack": the detailed glb meshes (default). "anime": flat shapes built in code. */
  style?: "anime" | "pack";
  /** Show the lower teeth. Off by default: a row of lower teeth looked like a snarl. */
  lowerTeeth?: boolean;
}
// Tuned visually on the default avatar (ryoko 2) from front and side views.
export const DEFAULT_TUNING: MouthTuning = { back: 0.002, lift: 0.0012, widthRatio: 0.88, jawFollow: 0.85, closedRetreat: 0.007, style: "pack", lowerTeeth: false };
/** Tuning for the flat anime-style mouth (style "anime"). */
export const ANIME_TUNING: MouthTuning = { back: -0.002, lift: 0.0004, widthRatio: 0.8, jawFollow: 0.85, closedRetreat: 0.011, style: "anime" };

export class MouthRig {
  readonly group = new THREE.Group();
  private slide = new THREE.Group();
  private jaw = new THREE.Group();
  private drops: Record<string, number> = {};
  private maxDrop = 0.02;
  private restScale = 1;
  private restPos = new THREE.Vector3();
  private jawBack = 0;
  private cavity: THREE.Mesh | null = null;
  tuning: MouthTuning;
  lastDrop = 0;

  private constructor(private vrm: VRM, private fit: MouthFit, pack: THREE.Object3D | null, tuning: MouthTuning) {
    this.tuning = { ...tuning };
    this.group.name = "NamiMouth";
    this.jaw.name = "NamiMouthJaw";
    let upper: THREE.Object3D | undefined, lower: THREE.Object3D | undefined, tongue: THREE.Object3D | undefined;
    if (pack) {
      upper = pack.getObjectByName("upper_teeth");
      lower = pack.getObjectByName("lower_teeth");
      tongue = pack.getObjectByName("tongue");
      if (!upper || !lower || !tongue) throw new Error("mouth pack is missing upper_teeth, lower_teeth or tongue");
      for (const [obj, shade] of [[upper, 0.92], [lower, 0.85], [tongue, 0.8]] as const) {
        obj.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) m.material = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(shade, shade, shade) });
        });
      }
    } else {
      const parts = buildAnimeMouth();
      ({ upper, lower, tongue } = parts);
      this.cavity = parts.cavity;
    }
    lower.visible = this.tuning.lowerTeeth !== false;
    if (this.cavity) this.slide.add(this.cavity);
    this.slide.add(upper);
    this.jaw.add(lower, tongue);
    this.slide.add(this.jaw);
    this.group.add(this.slide);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.frustumCulled = false;
      m.renderOrder = -1; // draw before the (possibly blended) face so lips occlude it
    });
  }

  /** Measure the avatar, load the pack and attach. Returns null if the VRM has no usable "aa" morph. */
  static async attach(vrm: VRM, url: string, tuning: MouthTuning = DEFAULT_TUNING): Promise<MouthRig | null> {
    const binds = morphBinds(vrm, "aa");
    // Use the primitive with the most vertices moved by "aa" (the face skin, not the eyes).
    let best: { mesh: THREE.Mesh; fit: MouthFit; deltas: ArrayLike<number> } | null = null;
    for (const b of binds) {
      for (const mesh of b.primitives) {
        const pos = mesh.geometry.getAttribute("position");
        const morph = mesh.geometry.morphAttributes.position?.[b.index];
        if (!pos || !morph) continue;
        const fit = fitMouth(pos.array, morph.array);
        if (fit && (!best || fit.lowerLip.length > best.fit.lowerLip.length)) best = { mesh, fit, deltas: morph.array };
      }
    }
    const head = vrm.humanoid.getRawBoneNode("head");
    if (!best || !head) return null;

    const pack = tuning.style === "pack" ? (await new GLTFLoader().loadAsync(url)).scene : null;
    const rig = new MouthRig(vrm, best.fit, pack, tuning);
    rig.measureDrops(best.mesh);
    rig.place(best.mesh, head);
    return rig;
  }

  /** Per-expression lower-lip drop, so any mix of visemes/emotions moves the jaw. */
  private measureDrops(mesh: THREE.Mesh) {
    let maxDrop = 0;
    for (const name of MOUTH_EXPRESSIONS) {
      let d = 0;
      for (const b of morphBinds(this.vrm, name)) {
        if (!b.primitives.includes(mesh)) continue;
        const morph = mesh.geometry.morphAttributes.position?.[b.index];
        if (morph) d += -meanDy(morph.array, this.fit.lowerLip) * b.weight;
      }
      this.drops[name] = d;
      maxDrop = Math.max(maxDrop, d);
    }
    this.maxDrop = maxDrop * 1.2 || 0.02;
  }

  private place(mesh: THREE.Mesh, head: THREE.Object3D) {
    const t = this.tuning;
    const scene = this.vrm.scene;
    scene.updateMatrixWorld(true);
    // Seam in the VRM scene's local space (rest pose; skinning is identity here).
    const seamWorld = mesh.localToWorld(this.fit.seam.clone());
    const headWorld = head.getWorldPosition(new THREE.Vector3());
    const seamLocal = scene.worldToLocal(seamWorld.clone());
    const headLocal = scene.worldToLocal(headWorld.clone());
    // Which way is "front" in scene space? (VRM 0.x is rotated 180° by rotateVRM0.)
    const front = seamLocal.z >= headLocal.z ? 1 : -1;
    this.restScale = THREE.MathUtils.clamp((this.fit.width * t.widthRatio) / PACK_DENTAL_WIDTH, 0.5, 1.6);
    // The pack's front teeth are at z≈+0.0074 (its README: +Z toward front, bite line at y=0).
    this.restPos.set(seamLocal.x, seamLocal.y + t.lift, seamLocal.z - front * (t.back + 0.0074 * this.restScale));
    this.group.position.copy(this.restPos);
    this.group.rotation.set(0, front > 0 ? 0 : Math.PI, 0);
    this.group.scale.setScalar(this.restScale);
    scene.add(this.group);
    this.group.updateMatrixWorld(true);
    head.attach(this.group); // keeps the world transform; now follows the head
    this.jawBack = 0.35;
  }

  /** Re-apply tuning (debug only). */
  retune(next: Partial<MouthTuning>) {
    const head = this.group.parent;
    Object.assign(this.tuning, next);
    const lower = this.jaw.getObjectByName("lower_teeth");
    if (lower) lower.visible = this.tuning.lowerTeeth !== false;
    if (!head) return;
    // Rebuild from scratch: detach, recompute, re-attach.
    head.remove(this.group);
    this.group.position.set(0, 0, 0); this.group.rotation.set(0, 0, 0); this.group.scale.setScalar(1);
    const mesh = this.faceMesh();
    if (mesh) this.place(mesh, head);
  }

  private faceMesh(): THREE.Mesh | null {
    for (const b of morphBinds(this.vrm, "aa")) for (const m of b.primitives) return m;
    return null;
  }

  /** Call after expressions are set (reads their live output weights, overrides included). */
  update() {
    const em = this.vrm.expressionManager;
    if (!em) return;
    const w: Record<string, number> = {};
    for (const name of MOUTH_EXPRESSIONS) {
      const e = em.getExpression(name);
      if (e) w[name] = e.outputWeight;
    }
    // The jaw group is in pack units (scaled with the group).
    const drop = jawDrop(w, this.drops, this.maxDrop) * this.tuning.jawFollow;
    this.lastDrop = drop;
    const local = drop / this.restScale;
    this.jaw.position.set(0, -local, -local * this.jawBack);
    // Ease the whole mouth back as the lips close (pack +Z is front).
    const open = Math.min(drop / (this.drops.aa || this.maxDrop * 0.5), 1);
    this.slide.position.z = -(1 - open) * this.tuning.closedRetreat / this.restScale;
    this.jaw.rotation.x = Math.min(drop * 8, 0.18); // slight hinge so the lower arch tips back
    if (this.cavity) {
      // Spans from above the bite line down to the dropped jaw; slightly narrower than the mouth.
      const half = 0.006 + local / 2;
      this.cavity.scale.set(0.022, half, 1);
      this.cavity.position.y = 0.006 - half;
      this.cavity.visible = drop > 0.0006;
    }
  }

  info() {
    return { seam: this.fit.seam.toArray(), width: this.fit.width, scale: this.restScale, drops: this.drops, maxDrop: this.maxDrop, drop: this.lastDrop };
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
  }
}
