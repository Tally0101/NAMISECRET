/**
 * VRM avatar via @pixiv/three-vrm (MIT). Supports VRM 0.x and 1.0; three-vrm
 * maps VRM 0.x preset names (joy, a, ...) to VRM 1.0 names (happy, aa, ...).
 */
import { DEFAULT_LEGS, type Legs } from "./sitting";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRM, VRMCore, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import type { AvatarPose } from "./director";
import type { AvatarRig } from "./rig";
import type { BoneName, Vec3 } from "./body";
import { MouthRig } from "./mouthRig";
import { VrmaPlayer } from "./vrmaLibrary";

/** 3D teeth + tongue pack, served from frontend/public/models. */
/** Colour of the inside of the mouth: a dark wine red, like anime mouths. */
export const MOUTH_INTERIOR = { lit: [0.13, 0.035, 0.055], shade: [0.08, 0.02, 0.035] } as const;

/**
 * VRoid draws the inside of the mouth (and its own flat teeth) with a bright pink
 * "FaceMouth" material. Open, it reads as a pink gash, so tint it dark at load time.
 * Only the in-memory material changes; the VRM file is never modified.
 */
export function darkenMouthInterior(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!/FaceMouth/i.test(m.name)) continue;
      const u = (m as THREE.ShaderMaterial).uniforms;
      if (u?.litFactor?.value) (u.litFactor.value as THREE.Color).setRGB(...MOUTH_INTERIOR.lit);
      if (u?.shadeColorFactor?.value) (u.shadeColorFactor.value as THREE.Color).setRGB(...MOUTH_INTERIOR.shade);
      const c = (m as THREE.MeshBasicMaterial).color;
      if (!u && c) c.setRGB(...MOUTH_INTERIOR.lit);
      n++;
    }
  });
  return n;
}

/**
 * Keep her below the bloom threshold: MToon adds every light, the rim and emission
 * without a cap, so a white outfit under the room's coloured lights went over 1.0
 * and the High-quality bloom blew her up into a glow. Scale the colour down (keeps
 * the hue) so only the room's neon, which is deliberately above 1.0, blooms.
 */
export const AVATAR_MAX = 0.9;

/** Pose sign for a model: VRM 0.x normalized bones face the other way, so X and Z rotations flip. */
export const vrmFlip = (metaVersion: string | undefined) => (metaVersion === "0" ? -1 : 1);
const MTOON_OUT = "gl_FragColor = vec4( col, diffuseColor.a );";
export function capAvatarBrightness(root: THREE.Object3D, max = AVATAR_MAX): number {
  let n = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const sm = m as THREE.ShaderMaterial;
      if (typeof sm.fragmentShader !== "string" || !sm.fragmentShader.includes(MTOON_OUT)) continue;
      sm.fragmentShader = sm.fragmentShader.replace(MTOON_OUT,
        `col *= min( 1.0, ${max.toFixed(3)} / max( max( col.r, col.g ), max( col.b, 1e-4 ) ) );\n  ${MTOON_OUT}`);
      sm.needsUpdate = true;
      n++;
    }
  });
  return n;
}

export const MOUTH_PACK_URL = `${import.meta.env.BASE_URL}models/nami_mouth.glb`;

export async function loadVrm(url: string, onProgress?: (p: number) => void): Promise<VrmAvatar> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(url, (e) => {
    if (e.lengthComputable) onProgress?.(e.loaded / e.total);
  });
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error("File is not a VRM model");
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm); // VRM 0.x faces -Z; make everything face +Z
  vrm.scene.traverse((o) => { o.frustumCulled = false; });
  darkenMouthInterior(vrm.scene);
  capAvatarBrightness(vrm.scene);
  const avatar = new VrmAvatar(vrm);
  try {
    avatar.mouth = await MouthRig.attach(vrm, MOUTH_PACK_URL);
    if (!avatar.mouth) console.info("[nami] VRM has no 'aa' morph to fit the 3D mouth to; using the model's own mouth");
  } catch (e) {
    // The avatar still works with its built-in mouth if the pack is missing or broken.
    console.warn("[nami] 3D mouth not attached:", (e as Error).message);
  }
  return avatar;
}

export class VrmAvatar implements AvatarRig {
  readonly kind = "vrm" as const;
  readonly root: THREE.Object3D;
  private lookTarget = new THREE.Object3D();
  private available: Set<string>;
  private basePos: THREE.Vector3;
  /** 3D teeth and tongue, if the pack fitted this model. */
  mouth: MouthRig | null = null;
  /** Hand-made .vrma moves from assets/animations (replace procedural moves of the same name). */
  readonly vrma: VrmaPlayer;

  constructor(private vrm: VRM) {
    this.vrma = new VrmaPlayer(vrm);
    this.root = vrm.scene;
    this.basePos = this.root.position.clone();
    this.available = new Set(Object.keys(vrm.expressionManager?.expressionMap ?? {}));
    if (vrm.lookAt) vrm.lookAt.target = this.lookTarget;
  }

  private legCache: Legs | null = null;
  /** Hip-joint height, thigh and shin lengths of this model, measured once (rest pose, root at origin). */
  legs(): Legs {
    if (this.legCache) return this.legCache;
    const h = this.vrm.humanoid;
    const up = h.getRawBoneNode("leftUpperLeg"), lo = h.getRawBoneNode("leftLowerLeg"), ft = h.getRawBoneNode("leftFoot");
    if (!up || !lo || !ft) return (this.legCache = DEFAULT_LEGS);
    this.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const a = up.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
    const b = lo.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
    const c = ft.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
    const legs = { joint: a.y, thigh: a.distanceTo(b), shin: b.distanceTo(c) + Math.max(0.03, c.y) };
    const ok = legs.joint > 0.4 && legs.joint < 1.3 && legs.thigh > 0.2 && legs.shin > 0.2;
    return (this.legCache = ok ? legs : DEFAULT_LEGS);
  }

  focusPoint(target: THREE.Vector3) {
    const head = this.vrm.humanoid.getNormalizedBoneNode("head");
    if (!head) return target.set(0, 1.4, 0);
    return head.getWorldPosition(target).add(new THREE.Vector3(0, 0.06, 0));
  }

  private setExpr(name: string, v: number) {
    if (this.available.has(name)) this.vrm.expressionManager?.setValue(name, v);
  }

  apply(p: AvatarPose, camera: THREE.Camera) {
    const f = p.face;
    this.setExpr("happy", f.happy);
    this.setExpr("angry", f.angry);
    this.setExpr("sad", f.sad);
    this.setExpr("relaxed", f.relaxed);
    this.setExpr("surprised", f.surprised);
    if (this.available.has("blush")) this.setExpr("blush", f.blush);
    // Many models' "happy" already closes the eyes: don't stack blink on top.
    this.setExpr("blink", Math.min(p.blink, 1 - f.happy * 0.6));
    this.setExpr("aa", p.mouth.aa);
    this.setExpr("oh", p.mouth.oh);
    this.setExpr("ee", p.mouth.ee);
    this.setExpr("ih", p.mouth.ih ?? 0);
    this.setExpr("ou", p.mouth.ou ?? 0);

    const h = this.vrm.humanoid;
    const head = h.getNormalizedBoneNode("head");
    const neck = h.getNormalizedBoneNode("neck");
    const spine = h.getNormalizedBoneNode("spine");
    const chest = h.getNormalizedBoneNode("chest") ?? h.getNormalizedBoneNode("upperChest");
    // Poses are written for VRM 1.0. A VRM 0.x model (many imported companions) has its
    // normalized bones turned 180° about Y, so X and Z flip: without this her arms went
    // up over her head instead of down by her sides.
    const k = this.flip;
    const set = (n: THREE.Object3D | null | undefined, x: number, y: number, z: number) => n?.rotation.set(x * k, y, z * k);
    // Split head motion between neck and head for a natural look.
    set(neck, p.head.pitch * 0.4, p.head.yaw * 0.4, p.head.roll * 0.4);
    set(head, p.head.pitch * 0.6, p.head.yaw * 0.6, p.head.roll * 0.6);
    // Body layers (posture, idle, gestures) set every driven bone each frame.
    for (const [name, r] of Object.entries(p.bones) as [BoneName, Vec3][]) {
      if (name === "spine" || name === "chest" || name === "neck") continue; // combined below
      set(h.getNormalizedBoneNode(name), r[0], r[1], r[2]);
    }
    const sp = p.bones.spine ?? [0, 0, 0], ch = p.bones.chest ?? [0, 0, 0];
    set(spine, sp[0] + p.spine.pitch + p.lean * 0.05, sp[1], sp[2] + p.spine.roll);
    set(chest, ch[0] - (p.breath - 0.5) * 0.02, ch[1], ch[2]);
    this.root.position.set(this.basePos.x, this.basePos.y + p.bounce, this.basePos.z);

    // Eye contact: look at the camera, offset by the director's gaze (gaze.ts: habits, saccades,
    // and in the desk overlay a bias toward the middle of the screen where the viewer is).
    camera.getWorldPosition(this.lookTarget.position);
    this.lookTarget.position.x += p.gaze.x * 0.25;
    this.lookTarget.position.y += p.gaze.y * 0.2;
  }

  /** -1 for VRM 0.x models (bone X/Z axes flipped vs VRM 1.0), else 1. */
  get flip(): number { return vrmFlip(this.vrm.meta?.metaVersion); }

  /** The VRM itself, for outfit tints and similar (read-only use). */
  get model(): VRM { return this.vrm; }

  /** Performance mode: hair/skirt physics (spring bones) every Nth frame. */
  hairEvery = 1;
  private hairTick = 0;
  private hairDt = 0;

  update(dt: number) {
    this.vrma.update(dt);
    if (this.hairEvery <= 1) this.vrm.update(dt);
    else {
      // VRM.update without the spring bones (same order as three-vrm's VRM.update), then the
      // spring bones on every Nth frame with the time they missed
      VRMCore.prototype.update.call(this.vrm, dt);
      this.vrm.nodeConstraintManager?.update();
      this.hairDt += dt;
      if (++this.hairTick % this.hairEvery === 0) {
        this.vrm.springBoneManager?.update(Math.min(this.hairDt, 0.1));
        this.hairDt = 0;
      }
      this.vrm.materials?.forEach((m) => (m as { update?: (d: number) => void }).update?.(dt));
    }
    this.mouth?.update(); // after expressions resolve, so the jaw matches the lips
  }

  dispose() {
    this.vrma.dispose();
    this.mouth?.dispose();
    VRMUtils.deepDispose(this.root);
  }
}
