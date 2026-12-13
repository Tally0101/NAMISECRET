/**
 * Optional hand-made animations from .vrma files (VRM Animation, loaded with
 * @pixiv/three-vrm-animation, MIT). Put `<move>.vrma` in assets/animations and
 * it replaces the procedural move of the same name (dance, victory, sulk, spin,
 * bow, pet, wave, cheer...). Only files whose license allows use in a paid app
 * should go there if NAMI is sold (see assets/animations/README.md).
 *
 * The clip drives the VRM's normalized bones through an AnimationMixer after
 * the procedural pose is applied, and is blended in and out by slerping from
 * the procedural pose, so it starts and ends smoothly.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { VRM } from "@pixiv/three-vrm";
import { createVRMAnimationClip, VRMAnimationLoaderPlugin, type VRMAnimation } from "@pixiv/three-vrm-animation";

const FADE = 0.35; // seconds

/** Names (without .vrma) of the files the backend serves, fetched once. */
let listing: Promise<Set<string>> | null = null;
export function vrmaNames(): Promise<Set<string>> {
  listing ??= fetch("/api/animations").then((r) => (r.ok ? r.json() : { animations: [] }))
    .then((j: { animations: string[] }) => new Set(j.animations)).catch(() => new Set<string>());
  return listing;
}

export class VrmaPlayer {
  private mixer: THREE.AnimationMixer;
  private clips = new Map<string, Promise<THREE.AnimationClip | null>>();
  private action: THREE.AnimationAction | null = null;
  private t = 0;
  private dur = 0;
  private nodes: THREE.Object3D[] = [];
  private saved: THREE.Quaternion[] = [];
  private savedHips = new THREE.Vector3();
  private hips: THREE.Object3D | null;
  private hipsRest = new THREE.Vector3();
  names = new Set<string>();
  /** Name of the file clip playing now (null = procedural body). */
  playing: string | null = null;

  constructor(private vrm: VRM) {
    this.mixer = new THREE.AnimationMixer(vrm.scene);
    this.hips = vrm.humanoid.getNormalizedBoneNode("hips");
    if (this.hips) this.hipsRest.copy(this.hips.position);
    void vrmaNames().then((n) => { this.names = n; });
  }

  has(name: string) { return this.names.has(name); }

  private load(name: string) {
    if (!this.clips.has(name)) {
      const loader = new GLTFLoader();
      loader.register((p) => new VRMAnimationLoaderPlugin(p));
      this.clips.set(name, loader.loadAsync(`/animations/${encodeURIComponent(name)}.vrma`).then((g) => {
        const anim = (g.userData.vrmAnimations as VRMAnimation[] | undefined)?.[0];
        return anim ? createVRMAnimationClip(anim, this.vrm) : null;
      }).catch((e) => { console.warn("[nami] .vrma failed to load", name, e); return null; }));
    }
    return this.clips.get(name)!;
  }

  /** Start a file move if there is one. Returns false when the procedural move should play. */
  play(name: string): boolean {
    if (!this.has(name)) return false;
    void this.load(name).then((clip) => {
      if (!clip) return;
      this.stop();
      const action = this.mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.reset().play();
      this.action = action;
      this.t = 0;
      this.dur = clip.duration;
      this.playing = name;
      // the bones this clip moves (track names are "<node>.quaternion" / "<node>.position")
      const names = new Set(clip.tracks.map((tr) => tr.name.split(".")[0]));
      this.nodes = [];
      this.vrm.scene.traverse((o) => { if (names.has(o.name)) this.nodes.push(o); });
      this.saved = this.nodes.map(() => new THREE.Quaternion());
    });
    return true;
  }

  stop() {
    this.action?.stop();
    this.action = null;
    this.playing = null;
    // normalized bones rest at identity; the procedural pose sets the ones it drives next frame
    for (const n of this.nodes) n.quaternion.identity();
    this.nodes = [];
    this.hips?.position.copy(this.hipsRest);
  }

  /** Call after the procedural pose is applied and before vrm.update(). */
  update(dt: number) {
    if (!this.action) return;
    this.t += dt;
    if (this.t >= this.dur) { this.stop(); return; }
    const w = Math.min(1, this.t / FADE, (this.dur - this.t) / FADE);
    this.nodes.forEach((n, i) => this.saved[i].copy(n.quaternion));
    if (this.hips) this.savedHips.copy(this.hips.position);
    this.mixer.update(dt);
    if (w < 1) {
      this.nodes.forEach((n, i) => n.quaternion.copy(this.saved[i].slerp(n.quaternion, w)));
      if (this.hips) this.hips.position.lerpVectors(this.savedHips, this.hips.position, w);
    }
  }

  dispose() {
    this.stop();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.vrm.scene);
  }
}
