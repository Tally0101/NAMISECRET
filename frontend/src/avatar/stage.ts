/**
 * Three.js stage: renderer, camera, room, avatar and the frame loop.
 * Tuned for integrated GPUs: capped pixel ratio that adapts to frame time and
 * rendering paused while the window is hidden. Room graphics have two levels:
 * "high" adds one soft shadow map and a bloom pass on the neon; "low" has
 * neither (and is chosen automatically if "high" can't keep up).
 */
import * as THREE from "three";
import { dancePose, easeEnergy, mergeDance } from "./dance";
import type { MouthShape } from "../audio/lipsync";
import { CLOSED } from "../audio/lipsync";
import { AnimationDirector } from "./director";
import { CharacterStore } from "../state/characterStore";
import type { IdleClip } from "./body";
import type { Gesture } from "../lib/types";
import { ProceduralAvatar } from "./proceduralAvatar";
import { disposeTree, type AvatarRig } from "./rig";
import { loadCustomRoom, roomSeats, roomSpots } from "./customRoom";
import { mergeSit, NEON_SEATS, SEAT_NAMES, seatedAngles, seatsOf, Sitter, DEFAULT_LEGS, type RoomSeats, type SeatName } from "./sitting";
import { animateDecorations, buildDecorations, disposeDecorations } from "./decorations";
import { buildRoom, contactShadowTexture, type Room, type RoomQuality } from "./room";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const QUALITY_KEY = "nami.graphics";
const ROOM_KEY = "nami.room";
/** The built-in neon bedroom; other names are folders in assets/rooms. */
export const BUILTIN_ROOM = "neon";
export function savedRoom(): string {
  try { return localStorage.getItem(ROOM_KEY) || BUILTIN_ROOM; } catch { return BUILTIN_ROOM; }
}
export function savedQuality(): RoomQuality {
  try { return localStorage.getItem(QUALITY_KEY) === "low" ? "low" : "high"; } catch { return "high"; }
}
import { loadVrm, type VrmAvatar } from "./vrmAvatar";
import { mergeWalk, PLACES, placesOf, Walker, walkPose, yawToward, type Place } from "./locomotion";
import { SHOTS, Webcam, type Shot } from "./webcam";

/** A validated room action (see backend/nami/scene.py). */
export interface SceneAction { type: "walk_to" | "camera" | "tour" | "play" | "sit" | "stand" | "none"; target: string }
export interface SceneResult { ok: boolean; detail: string }
export interface SceneUpdate {
  location?: Place; camera?: Shot; walking?: boolean; room?: string; places?: Place[];
  seats?: SeatName[]; sitting?: SeatName; standing?: boolean;
}

export interface StageStats { fps: number; pixelRatio: number; avatar: string; quality: RoomQuality; autoLowered: boolean }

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
  readonly sitter = new Sitter();
  private seats: RoomSeats = NEON_SEATS;
  private swivelFrom = 0;
  readonly webcam: Webcam;
  private feet = new THREE.Vector3();
  private actionToken = 0;
  /** Called when her spot, webcam shot or walking changes (the app reports it to the backend). */
  onScene: (u: SceneUpdate) => void = () => {};
  private frameMs = 16;
  private pixelRatio: number;
  private lastAdapt = 0;
  mouthSource: (dt: number) => MouthShape = () => CLOSED;
  /** Music: where the beat is (null = no music) and how much she hums (0..1, set per note). */
  private beatClock: (() => { phase: number; beat: number; energy?: number }) | null = null;
  private danceEnergy = 0;
  private danceTarget = 0;
  private lastBeat: { phase: number; beat: number; energy?: number } = { phase: 0, beat: 0 };
  hum = 0;
  /** Debug/test: pin the mouth to a fixed shape (null = use mouthSource). */
  private mouthOverride: MouthShape | null = null;
  stats: StageStats = { fps: 0, pixelRatio: 1, avatar: "procedural", quality: "high", autoLowered: false };
  private quality: RoomQuality = savedQuality();
  private composer: EffectComposer | null = null;
  private envMap: THREE.Texture | null = null;
  private slowChecks = 0;
  /** Drop to "low" automatically when "high" is too slow (tests turn this off). */
  autoQuality = true;
  private roomName = BUILTIN_ROOM;
  private roomToken = 0;
  /** The window whose frames drive the loop: the app window, or the game overlay window. */
  private win: Window = window;
  private homeHost: HTMLElement;
  /** Game overlay: frames are capped (0 = uncapped) to leave the GPU to the game. */
  private frameCap = 0;
  private sinceFrame = 0;
  private overlayShot: Shot | null = null;

  constructor(private host: HTMLElement) {
    this.homeHost = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "default" });
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x1a0f2e);
    this.scene.fog = new THREE.Fog(0x1a0f2e, 4.5, 9);
    this.room = buildRoom(this.quality);
    this.scene.add(this.room.group);
    this.scene.add(this.mover);
    // soft contact shadow under her feet (moves with her)
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.5),
      new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: 0.6, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.012;
    blob.renderOrder = 2;
    this.mover.add(blob);
    this.applyQuality();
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
    const saved = savedRoom();
    if (saved !== BUILTIN_ROOM) void this.setRoom(saved, false);
  }

  private onVisibility = () => {
    // in the overlay the app window is usually hidden behind the game: only the overlay counts
    if (this.overlaid) return;
    if (document.hidden) cancelAnimationFrame(this.raf);
    else { this.clock.getDelta(); this.loop(); }
  };

  // ---- game overlay ---------------------------------------------------------

  get overlaid() { return this.win !== window; }

  /**
   * Move the picture into another window (the always-on-top game overlay) and frame her face.
   * Frames then come from that window (the app window may be minimised or hidden behind
   * a game, where the browser stops its frames) and are capped at `fps`.
   */
  attach(host: HTMLElement, win: Window, fps = 30) {
    if (this.overlaid) this.detach();
    this.win.cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.win = win;
    this.host = host;
    this.frameCap = fps;
    host.appendChild(this.renderer.domElement);
    win.addEventListener("resize", this.onWinResize);
    this.overlayShot = this.webcam.shot;
    this.setShot("face");
    this.resize();
    this.webcam.snap();
    this.clock.getDelta();
    this.loop();
  }

  /** Back into the app window (overlay closed). */
  detach() {
    if (!this.overlaid) return;
    this.win.removeEventListener("resize", this.onWinResize);
    this.win.cancelAnimationFrame(this.raf);
    this.win = window;
    this.host = this.homeHost;
    this.frameCap = 0;
    this.host.appendChild(this.renderer.domElement);
    this.ro.observe(this.host);
    if (this.overlayShot && this.overlayShot !== "face") this.setShot(this.overlayShot);
    this.overlayShot = null;
    this.resize();
    this.clock.getDelta();
    if (!document.hidden) this.loop();
  }

  private onWinResize = () => this.resize();

  /** Shift the picture sideways (fraction of the width, + = right), e.g. to keep her visible beside a game panel. */
  private viewShift = 0;
  setViewShift(fraction: number) {
    this.viewShift = fraction;
    this.resize();
  }

  private resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    if (this.viewShift) this.camera.setViewOffset(w, h, -this.viewShift * w, 0, w, h);
    else this.camera.clearViewOffset();
    this.renderer.setSize(w, h, false);
    this.composer?.setPixelRatio(this.pixelRatio);
    this.composer?.setSize(w, h);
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
    if (this.sitter.active && !await this.standUp()) return false;
    if (this.walker.place === place && !this.walker.busy) return true;
    const prevShot = this.webcam.shot;
    if (follow) this.setShot("follow");
    this.onScene({ walking: true });
    const ok = await this.walker.walkTo(place, 0);
    if (ok) this.onScene({ location: place, walking: false });
    if (ok && follow && prevShot !== "follow" && prevShot !== "face") this.setShot(prevShot);
    return ok;
  }

  /** Walk to a seat and sit down. Resolves true once she's seated. */
  async sit(name: SeatName): Promise<boolean> {
    const seat = this.seats[name];
    if (!seat) return false;
    if (this.sitter.name === name && this.sitter.seated) return true;
    if (this.sitter.active && !await this.standUp()) return false;
    const prevShot = this.webcam.shot;
    this.setShot("follow");
    this.onScene({ walking: true });
    if (!await this.walker.walkPoints([...seat.via, seat.stand], seat.yaw, seat.place, seat.via)) return false;
    this.onScene({ location: seat.place, walking: false });
    const chair = seat.swivel ? this.room.group.getObjectByName(seat.swivel.name) : null;
    this.swivelFrom = chair?.rotation.y ?? 0;
    if (!await this.sitter.sitDown(name, seat)) return false;
    this.setShot(prevShot === "follow" ? "full_body" : prevShot);
    this.onScene({ sitting: name });
    return true;
  }

  /** Stand up from the seat she's on (no-op when standing). */
  async standUp(): Promise<boolean> {
    if (!this.sitter.active) return true;
    const ok = await this.sitter.standUp();
    if (ok) this.onScene({ standing: true });
    return ok;
  }

  /** Glance toward a spot's feature (turns her body), then back to the webcam. */
  private async present(place: Place, token: number) {
    const st = this.walker.state, look = (this.walker.spots[place] ?? this.walker.spots.center).look;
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
    // Each room has its own walk spots; anything else is refused (and she's told so).
    const here = placesOf(this.walker.spots);
    const unknownSpot = (action.type === "walk_to" || (action.type === "camera" && (PLACES as string[]).includes(t))) && !this.walker.has(t);
    if (unknownSpot || (action.type === "tour" && here.length < 3))
      return { ok: false, detail: here.length > 1
        ? `there's no ${t} to go to in this room; places here: ${here.join(", ")}`
        : "can't walk around in this room yet; face, full body, room and follow shots work" };
    if (action.type === "sit") {
      const here = seatsOf(this.seats);
      if (!(SEAT_NAMES as string[]).includes(t) || !this.seats[t as SeatName])
        return { ok: false, detail: here.length ? `there's no ${t} to sit on here; seats here: ${here.join(", ")}` : "there's nowhere to sit in this room yet" };
      const ok = await this.sit(t as SeatName);
      return ok ? { ok: true, detail: `sitting on the ${t}` } : { ok: false, detail: "interrupted before sitting down" };
    }
    if (action.type === "stand") {
      if (!this.sitter.active) return { ok: true, detail: "already standing" };
      return await this.standUp() ? { ok: true, detail: "stood up" } : { ok: false, detail: "interrupted" };
    }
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
      const stops = (["desk", "shelves", "window", "bed", "tv", "couch"] as Place[]).filter((p) => this.walker.has(p));
      for (const place of stops) {
        if (token !== this.actionToken) return { ok: false, detail: "tour interrupted" };
        if (!await this.walkTo(place)) return { ok: false, detail: "tour interrupted" };
        this.setShot(place);
        await this.present(place, token);
        await this.wait(1.2);
      }
      if (token !== this.actionToken) return { ok: false, detail: "tour interrupted" };
      await this.walkTo("center");
      this.setShot("face");
      return { ok: true, detail: `showed the ${stops.join(", ")}, then came back` };
    }
    return { ok: true, detail: "" };
  }


  async loadVrm(url: string, onProgress?: (p: number) => void) {
    const next = await loadVrm(url, onProgress);
    this.mover.remove(this.avatar.root);
    this.avatar.dispose();
    this.avatar = next;
    this.mover.add(next.root);
    this.castAvatarShadow();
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
      avatar: this.avatar,
      setMouth: (m: MouthShape | null) => { this.mouthOverride = m; },
      gesture: (g: Gesture, force = true) => this.director.playGesture(g, { force }),
      idle: (name: IdleClip) => this.director.body.playIdle(name),
      perform: (a: SceneAction) => this.perform(a),
      walker: this.walker,
      sitter: this.sitter,
      sit: (n: SeatName) => this.sit(n),
      standUp: () => this.standUp(),
      webcam: this.webcam,
      room: this.room,
      THREE,
    };
  }

  /** Dance to music: `clock` says where the beat is; null stops (she eases out). */
  setDance(clock: (() => { phase: number; beat: number; energy?: number }) | null, energy = 1) {
    this.beatClock = clock;
    this.danceTarget = Math.max(0, Math.min(1, energy));
    if (!clock) this.hum = 0;
  }

  get dancing() { return this.danceEnergy > 0.05; }

  useProcedural() {
    this.mover.remove(this.avatar.root);
    this.avatar.dispose();
    this.avatar = new ProceduralAvatar();
    this.mover.add(this.avatar.root);
    this.castAvatarShadow();
    this.stats.avatar = "procedural";
    this.frameCamera();
  }

  private loop = () => {
    this.raf = this.win.requestAnimationFrame(this.loop);
    let dt = this.clock.getDelta();
    if (this.frameCap) {
      // overlay: skip frames above the cap (the screen still refreshes at its own rate)
      this.sinceFrame += dt;
      if (this.sinceFrame < 1 / this.frameCap - 0.004) return;
      dt = Math.min(this.sinceFrame, 0.1);
      this.sinceFrame = 0;
    }
    const t = this.clock.elapsedTime;
    const pose = this.director.update(dt, this.mouthOverride ?? this.mouthSource(dt));
    const w = this.walker.update(dt);
    const walk = walkPose(w.phase, Math.min(w.speed / 0.5, 1));
    pose.bones = mergeWalk(pose.bones, walk.bones);
    pose.bounce += walk.bob;
    const sit = this.sitter.update(dt);
    if (sit) { w.x = sit.x; w.z = sit.z; }
    // seated facing away from the webcam side (e.g. the Lonely Starlight couch): shots come round to her front
    const sy = this.sitter.seat?.yaw ?? 0;
    this.webcam.facingYaw = this.sitter.seated && Math.abs(Math.atan2(Math.sin(sy), Math.cos(sy))) > 0.6 ? sy : null;
    if (this.sitter.w > 0 && this.sitter.seat) {
      const a = seatedAngles(this.avatar.legs?.() ?? DEFAULT_LEGS, this.sitter.seat.height);
      pose.bones = mergeSit(pose.bones, this.sitter.w, a);
      pose.bounce += a.drop * this.sitter.w;
      const sw = this.sitter.seat.swivel;
      const chair = sw && this.sitter.state === "sitting_down" ? this.room.group.getObjectByName(sw.name) : null;
      if (chair && sw) chair.rotation.y = this.swivelFrom + (sw.yaw - this.swivelFrom) * Math.min(1, this.sitter.w * 1.6);
    }
    this.danceEnergy = easeEnergy(this.danceEnergy, this.beatClock ? this.danceTarget : 0, dt);
    if (this.danceEnergy > 0.002) {
      const b = this.beatClock?.() ?? this.lastBeat;
      this.lastBeat = b;
      const talking = pose.mouth.open > 0.05;
      const d = dancePose({ phase: b.phase, beat: b.beat, energy: this.danceEnergy * (b.energy ?? 1) * (talking ? 0.5 : 1),
                            seated: this.sitter.w > 0.5, walking: w.speed > 0.05 });
      pose.bones = mergeDance(pose.bones, d.bones);
      pose.head.pitch += d.head.pitch; pose.head.yaw += d.head.yaw; pose.head.roll += d.head.roll;
      pose.bounce += d.bounce;
    }
    if (this.hum > 0.01 && pose.mouth.open < 0.05) {   // humming along: a small round "mm/oo" mouth
      pose.mouth = { open: 0.1 * this.hum, aa: 0, oh: 0.5 * this.hum, ee: 0 };
    }
    this.mover.position.set(w.x, 0, w.z);
    this.mover.rotation.y = w.yaw;
    this.avatar.apply(pose, this.camera);
    this.avatar.update(dt);
    this.mover.updateMatrixWorld();
    this.avatar.focusPoint(this.focus);
    this.webcam.update(dt, this.focus, this.feet.set(w.x, 0, w.z));
    this.room.near?.(w.x, w.z);
    this.room.update(t);
    animateDecorations(this.decor, t);
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    if (!this.frameCap) this.adapt(dt, t);
    else this.stats.fps = Math.round(1 / Math.max(dt, 0.001));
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
    // "high" still too slow at the lowest resolution: drop to "low" for this session
    if (this.autoQuality && this.quality === "high" && this.frameMs > 40 && this.pixelRatio <= 0.6) {
      if (++this.slowChecks >= 2) { this.stats.autoLowered = true; this.setQuality("low", false); return; }
    } else this.slowChecks = 0;
    if (next !== this.pixelRatio) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }

  // ---- room graphics quality ----------------------------------------------

  get roomQuality() { return this.quality; }

  /** Switch room graphics (rebuilds the room). `remember` saves it for next launch. */
  setQuality(q: RoomQuality, remember = true) {
    if (remember) try { localStorage.setItem(QUALITY_KEY, q); } catch { /* private mode */ }
    if (q === this.quality) return;
    this.quality = q;
    void this.setRoom(this.roomName, false);
  }

  get currentRoom() { return this.roomName; }

  /** Birthday/holiday props (closed set, from /api/life). Re-laid out when the room changes. */
  private decor: THREE.Group | null = null;
  private decorKinds: string[] = [];
  setDecorations(kinds: string[]) {
    const key = kinds.join(",");
    if (this.decor && key === this.decorKinds.join(",") && this.decor.userData.room === this.roomName) return;
    this.decorKinds = [...kinds];
    if (this.decor) { this.scene.remove(this.decor); disposeDecorations(this.decor); this.decor = null; }
    if (!kinds.length) return;
    this.decor = buildDecorations(kinds, this.roomName);
    this.decor.userData.room = this.roomName;
    this.scene.add(this.decor);
  }

  /** Tell the backend which room this is and where she can walk (so she only offers real moves). */
  reportRoom() {
    this.onScene({ room: this.roomName, places: placesOf(this.walker.spots), seats: seatsOf(this.seats),
      location: this.walker.place, ...(this.sitter.seated && this.sitter.name ? { sitting: this.sitter.name } : { standing: true }) });
  }

  /** Show the built-in neon bedroom or an extra room from assets/rooms. */
  async setRoom(name: string, remember = true): Promise<boolean> {
    const token = ++this.roomToken;
    let next: Room;
    try {
      next = name === BUILTIN_ROOM ? buildRoom(this.quality) : await loadCustomRoom(name, this.quality);
    } catch (err) {
      console.warn("room failed to load", name, err);
      if (name !== BUILTIN_ROOM && token === this.roomToken) return this.setRoom(BUILTIN_ROOM, remember);
      return false;
    }
    if (token !== this.roomToken) { disposeTree(next.group); return false; }
    if (remember) try { localStorage.setItem(ROOM_KEY, name); } catch { /* private mode */ }
    this.scene.remove(this.room.group);
    disposeTree(this.room.group);
    this.room = next;
    this.roomName = name;
    // new room, new walk map: she starts on its center mark
    const spots = roomSpots(name, BUILTIN_ROOM);
    this.sitter.reset();
    this.seats = roomSeats(name, BUILTIN_ROOM);
    this.walker.setSpots(spots);
    this.webcam.spots = spots;
    this.onScene({ location: "center", walking: false, room: name, places: placesOf(spots),
      seats: seatsOf(this.seats), standing: true });
    if ((PLACES as string[]).includes(this.webcam.shot)) this.setShot("face");
    this.scene.add(next.group);
    if (this.decorKinds.length) this.setDecorations(this.decorKinds);
    this.applyQuality();
    return true;
  }

  private applyQuality() {
    const hi = this.quality === "high";
    this.stats.quality = this.quality;
    this.renderer.shadowMap.enabled = hi;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.needsUpdate = true;
    this.composer?.dispose();
    this.composer = null;
    if (hi) {
      if (!this.envMap) {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        pmrem.dispose();
      }
      this.scene.environment = this.envMap;
      this.scene.environmentIntensity = 0.12;
      const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
      const composer = new EffectComposer(this.renderer);
      composer.addPass(new RenderPass(this.scene, this.camera));
      // only the neon (colours pushed above 1.0 in room.ts) crosses the threshold
      composer.addPass(new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.8, 0.5, 1.0));
      composer.addPass(new OutputPass());
      composer.setPixelRatio(this.pixelRatio);
      composer.setSize(w, h);
      this.composer = composer;
    } else {
      this.scene.environment = null;
    }
    // every material changed: recompile with/without shadows
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) mat.needsUpdate = true;
    });
    this.castAvatarShadow();
  }

  private castAvatarShadow() {
    const hi = this.quality === "high";
    this.avatar?.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = hi; });
  }

  dispose() {
    this.detach();
    cancelAnimationFrame(this.raf);
    this.composer?.dispose();
    disposeTree(this.room.group);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.ro.disconnect();
    this.avatar.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
