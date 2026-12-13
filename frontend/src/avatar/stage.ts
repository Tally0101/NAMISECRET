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
    this.avatar = new ProceduralAvatar();
    this.scene.add(this.avatar.root);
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
    this.camera.fov = w / h < 1 ? 45 : 32;
    this.camera.updateProjectionMatrix();
  }

  private frameCamera() {
    this.avatar.root.updateMatrixWorld(true);
    this.avatar.focusPoint(this.focus);
    this.focus.y -= 0.12; // head-and-shoulders with some room visible, like a video call
    // VRMs are real-scale (smaller head than the stylised placeholder): sit closer.
    const dist = this.avatar.kind === "vrm" ? 1.4 : 1.75;
    this.camera.position.set(this.focus.x, this.focus.y + 0.08, this.focus.z + dist);
    this.camera.lookAt(this.focus);
  }

  async loadVrm(url: string, onProgress?: (p: number) => void) {
    const next = await loadVrm(url, onProgress);
    this.scene.remove(this.avatar.root);
    this.avatar.dispose();
    this.avatar = next;
    this.scene.add(next.root);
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
    };
  }

  useProcedural() {
    this.scene.remove(this.avatar.root);
    this.avatar.dispose();
    this.avatar = new ProceduralAvatar();
    this.scene.add(this.avatar.root);
    this.stats.avatar = "procedural";
    this.frameCamera();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = this.clock.getDelta();
    const t = this.clock.elapsedTime;
    const pose = this.director.update(dt, this.mouthOverride ?? this.mouthSource(dt));
    this.avatar.apply(pose, this.camera);
    this.avatar.update(dt);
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
