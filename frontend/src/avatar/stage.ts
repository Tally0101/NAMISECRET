/**
 * Three.js stage: renderer, camera, room, avatar and the frame loop.
 * Tuned for integrated GPUs: capped pixel ratio that adapts to frame time,
 * no shadows, no post-processing, rendering paused while the window is hidden.
 */
import * as THREE from "three";
import type { MouthShape } from "../audio/lipsync";
import { CLOSED } from "../audio/lipsync";
import { AnimationDirector } from "./director";
import { CharacterStore } from "../state/characterStore";
import type { IdleClip } from "./body";
import type { Gesture } from "../lib/types";
import { ProceduralAvatar } from "./proceduralAvatar";
import type { AvatarRig } from "./rig";
import { buildRoom, type Room } from "./room";
import { loadVrm, type VrmAvatar } from "./vrmAvatar";
import { mergeWalk, PLACES, SPOTS, Walker, walkPose, yawToward, type Place } from "./locomotion";
import { SHOTS, Webcam, type Shot } from "./webcam";

/** A validated room action (see backend/nami/scene.py). */
export interface SceneAction { type: "walk_to" | "camera" | "tour" | "none"; target: string }
export interface SceneResult { ok: boolean; detail: string }
export interface SceneUpdate { location?: Place; camera?: Shot; walking?: boolean }

export interface StageStats { fps: number; pixelRatio: number; avatar: string }

export class Stage {
  readonly director = new AnimationDirector();
  /** Central character-state manager: every change goes through world.dispatch(). */
  readonly world = new CharacterStore();
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.05, 30);
  private room: Room;
  private avatar: AvatarRig;
  private clock = new THREE.Clock();
  private raf = 0;
  private ro: ResizeObserver;
  private focus = new THREE.Vector3(0, 1.48, 0);
  /** Moves and turns Nami around the room (the avatar's own root stays local). */
  private mover = new THREE.Group();
  readonly walker = new Walker();
  readonly webcam: Webcam;
  private feet = new THREE.Vector3();
  private actionToken = 0;
  /** Called when her spot, webcam shot or walking changes (the app reports it to the backend). */
  onScene: (u: SceneUpdate) => void = () => {};
  private frameMs = 16;
  private pixelRatio: number;
  private lastAdapt = 0;
  mouthSource: (dt: number) => MouthShape = () => CLOSED;
  /** Debug/test: pin the mouth to a fixed shape (null = use mouthSource). */
  private mouthOverride: MouthShape | null = null;
  stats: StageStats = { fps: 0, pixelRatio: 1, avatar: "procedural" };

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "default" });
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x1a0f2e);
    this.scene.fog = new THREE.Fog(0x1a0f2e, 4.5, 9);
    this.room = buildRoom();
    this.scene.add(this.room.group);
    this.scene.add(this.mover);
    this.webcam = new Webcam(this.camera);
    this.avatar = new ProceduralAvatar();
    this.mover.add(this.avatar.root);
    this.frameCamera();

    // The avatar follows the store: phase drives body language, gestures play on request.
    this.world.subscribe((w, changed, action) => {
      if (changed.includes("phase")) this.director.setPhase(w.phase);
      if (action.type === "gesture" && action.gesture) this.director.playGesture(action.gesture as Gesture);
    });

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    document.addEventListener("visibilitychange", this.onVisibility);
    this.loop();
  }

  private onVisibility = () => {
    if (document.hidden) cancelAnimationFrame(this.raf);
    else { this.clock.getDelta(); this.loop(); }
  };

  private resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Portrait windows need a wider view to keep the head in frame.
    this.webcam.portrait = w / h < 1;
    this.camera.updateProjectionMatrix();
  }

  private frameCamera() {
    // VRMs are real-scale (smaller head than the stylised placeholder): sit closer.
    this.webcam.faceDistance = this.avatar.kind === "vrm" ? 1.4 : 1.75;
    this.mover.updateMatrixWorld(true);
    this.avatar.focusPoint(this.focus);
    this.webcam.update(0, this.focus, this.feet.set(this.walker.state.x, 0, this.walker.state.z));
    this.webcam.snap();
  }

  // ---- her body and webcam in the room ---------------------------------------

  /** Point the webcam (smoothly). */
  setShot(shot: Shot) {
    this.webcam.setShot(shot);
    this.onScene({ camera: shot });
  }

  /** Walk to a spot, then face the webcam. Resolves false if another action interrupts. */
  async walkTo(place: Place, follow = true): Promise<boolean> {
    if (this.walker.place === place && !this.walker.busy) return true;
    const prevShot = this.webcam.shot;
    if (follow) this.setShot("follow");
    this.onScene({ walking: true });
    const ok = await this.walker.walkTo(place, 0);
    if (ok) this.onScene({ location: place, walking: false });
    if (ok && follow && prevShot !== "follow" && prevShot !== "face") this.setShot(prevShot);
    return ok;
  }

  /** Glance toward a spot's feature (turns her body), then back to the webcam. */
  private async present(place: Place, token: number) {
    const st = this.walker.state, look = SPOTS[place].look;
    if (place !== "center" && await this.walker.turnTo(yawToward(st.x, st.z, look[0], look[2]) * 0.6) && token === this.actionToken) {
      this.director.playGesture("explain");
      await this.wait(1.4);
    }
    if (token === this.actionToken) await this.walker.turnTo(0);
  }

  private wait(seconds: number) { return new Promise<void>((r) => setTimeout(r, seconds * 1000)); }

  /** Perform a validated action. The result is what the app reports back to Nami. */
  async perform(action: SceneAction): Promise<SceneResult> {
    const token = ++this.actionToken;
    const t = action.target;
    if (action.type === "camera") {
      if (!(SHOTS as string[]).includes(t)) return { ok: false, detail: `unknown camera target ${t}` };
      this.setShot(t as Shot);
      return { ok: true, detail: `webcam now ${t === "face" || t === "room" || t === "follow" || t === "full_body" ? t.replace("_", " ") : "on the " + t}` };
    }
    if (action.type === "walk_to") {
      if (!(PLACES as string[]).includes(t)) return { ok: false, detail: `unknown place ${t}` };
      const ok = await this.walkTo(t as Place);
      if (!ok) return { ok: false, detail: "interrupted" };
      if (token === this.actionToken) void this.present(t as Place, token);
      return { ok: true, detail: `arrived at the ${t}` };
    }
    if (action.type === "tour") {
      this.setShot("room");
      await this.wait(2.2);
      for (const place of ["desk", "shelves", "window", "bed", "tv"] as Place[]) {
        if (token !== this.actionToken) return { ok: false, detail: "tour interrupted" };
        if (!await this.walkTo(place)) return { ok: false, detail: "tour interrupted" };
        this.setShot(place);
        await this.present(place, token);
        await this.wait(1.2);
      }
      if (token !== this.actionToken) return { ok: false, detail: "tour interrupted" };
      await this.walkTo("center");
      this.setShot("face");
      return { ok: true, detail: "showed the desk, shelves, window, bed and TV, then came back" };
    }
    return { ok: true, detail: "" };
  }


  async loadVrm(url: string, onProgress?: (p: number) => void) {
    const next = await loadVrm(url, onProgress);
    this.mover.remove(this.avatar.root);
    this.avatar.dispose();
    this.avatar = next;
    this.mover.add(next.root);
    this.stats.avatar = next.mouth ? "vrm + 3D mouth" : "vrm";
    this.frameCamera();
  }

  /** Debug/test hooks (window.namiStage in dev and the debug panel). */
  get debug() {
    const a = this.avatar as Partial<VrmAvatar>;
    return {
      director: this.director,
      camera: this.camera,
      mouth: a.mouth ?? null,
      setMouth: (m: MouthShape | null) => { this.mouthOverride = m; },
      gesture: (g: Gesture, force = true) => this.director.playGesture(g, { force }),
      idle: (name: IdleClip) => this.director.body.playIdle(name),
      perform: (a: SceneAction) => this.perform(a),
      walker: this.walker,
      webcam: this.webcam,
    };
  }

  useProcedural() {
    this.mover.remove(this.avatar.root);
    this.avatar.dispose();
    this.avatar = new ProceduralAvatar();
    this.mover.add(this.avatar.root);
    this.stats.avatar = "procedural";
    this.frameCamera();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = this.clock.getDelta();
    const t = this.clock.elapsedTime;
    const pose = this.director.update(dt, this.mouthOverride ?? this.mouthSource(dt));
    const w = this.walker.update(dt);
    const walk = walkPose(w.phase, Math.min(w.speed / 0.5, 1));
    pose.bones = mergeWalk(pose.bones, walk.bones);
    pose.bounce += walk.bob;
    this.mover.position.set(w.x, 0, w.z);
    this.mover.rotation.y = w.yaw;
    this.avatar.apply(pose, this.camera);
    this.avatar.update(dt);
    this.mover.updateMatrixWorld();
    this.avatar.focusPoint(this.focus);
    this.webcam.update(dt, this.focus, this.feet.set(w.x, 0, w.z));
    this.room.update(t);
    this.renderer.render(this.scene, this.camera);
    this.adapt(dt, t);
  };

  /** Drop resolution if the GPU can't keep up (integrated graphics). */
  private adapt(dt: number, t: number) {
    this.frameMs = this.frameMs * 0.95 + dt * 1000 * 0.05;
    this.stats.fps = Math.round(1000 / this.frameMs);
    this.stats.pixelRatio = this.pixelRatio;
    if (t - this.lastAdapt < 3) return;
    this.lastAdapt = t;
    let next = this.pixelRatio;
    if (this.frameMs > 30 && this.pixelRatio > 0.6) next = Math.max(0.6, this.pixelRatio - 0.25);
    else if (this.frameMs < 14 && this.pixelRatio < Math.min(window.devicePixelRatio || 1, 1.5)) next = this.pixelRatio + 0.25;
    if (next !== this.pixelRatio) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.ro.disconnect();
    this.avatar.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
