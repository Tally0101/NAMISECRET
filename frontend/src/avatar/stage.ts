/**
 * Three.js stage: renderer, camera, room, avatar and the frame loop.
 * Tuned for integrated GPUs: capped pixel ratio that adapts to frame time and
 * rendering paused while the window is hidden. Graphics come in four tiers
 * (perfPolicy.ts: High / Balanced / Low / Battery) picked automatically from the GPU,
 * a warm-up and the frame times, or chosen in Settings. "high" rooms add one soft
 * shadow map (and on the High tier a bloom pass on the neon); "low" rooms have neither.
 */
import * as THREE from "three";
import { reportError } from "../safety/safetyApi";
import { dancePose, easeEnergy, mergeDance } from "./dance";
import type { MouthShape } from "../audio/lipsync";
import { CLOSED } from "../audio/lipsync";
import { AnimationDirector } from "./director";
import { CharacterStore } from "../state/characterStore";
import { clipFor, type IdleClip } from "./body";
import { MOVES, PHOTO_POSES } from "./moves";
import type { BonePose, Vec3 } from "./body";
import type { AvatarPose } from "./director";
import type { Emotion } from "../lib/types";
import { clampOrbit, keepInside, orbitCamera, SHOT_PRESETS, type Orbit, type Rect } from "../photo/photo";
import type { Gesture } from "../lib/types";
import { ProceduralAvatar } from "./proceduralAvatar";
import { disposeTree, type AvatarRig } from "./rig";
import { loadCustomRoom, roomSeats, roomSpots } from "./customRoom";
import { mergeSit, NEON_SEATS, SEAT_NAMES, seatedAngles, seatsOf, Sitter, DEFAULT_LEGS, type RoomSeats, type SeatName } from "./sitting";
import { animateDecorations, buildDecorations, disposeDecorations } from "./decorations";
import { buildRoom, contactShadowTexture, type Room, type RoomQuality } from "./room";
import { LightFader } from "./lightFade";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  firstGuess, frameCapFor, GRAPHICS_KEY, LEARNED_KEY, NO_CONTEXT, parseChoice, parseLearned, PerfGovernor, TIERS,
  type GraphicsChoice, type PerfChange, type PerfContext, type Tier,
} from "./perfPolicy";

const ROOM_KEY = "nami.room";
/** The built-in neon bedroom; other names are folders in assets/rooms. */
export const BUILTIN_ROOM = "neon";
export function savedRoom(): string {
  try { return localStorage.getItem(ROOM_KEY) || BUILTIN_ROOM; } catch { return BUILTIN_ROOM; }
}
/** Settings → Graphics: "auto" or a fixed tier (old "high"/"low" saves migrate, see parseChoice). */
export function savedGraphics(): GraphicsChoice {
  try { return parseChoice(localStorage.getItem(GRAPHICS_KEY)); } catch { return "auto"; }
}
import { loadVrm, type VrmAvatar } from "./vrmAvatar";
import { mergeWalk, PLACES, placesOf, Walker, walkPose, yawToward, type Place } from "./locomotion";
import { SHOTS, Webcam, type Shot } from "./webcam";
import { DecorLayer, decorDef, type DecorItem } from "./decor";
import { floorOf, walkSegments } from "./floor";
import { duoFraming, gazeYaw, partnerSpot, stepToward } from "./duo";
import type { CallPhase, ExpressionEvent } from "../lib/types";
import { BUILTIN_ROOMS } from "./rooms";
import { Pet, type PetConfig } from "./pets";
import { applyLook, lookById, outfitLabel, saveOutfit, savedOutfit, type OutfitChoice } from "./outfits";

/** A validated room action (see backend/nami/scene.py). */
export interface SceneAction { type: "walk_to" | "camera" | "tour" | "play" | "sit" | "stand" | "move" | "pet" | "none"; target: string }
export interface SceneResult { ok: boolean; detail: string }
export interface SceneUpdate {
  location?: Place; camera?: Shot; walking?: boolean; room?: string; places?: Place[];
  seats?: SeatName[]; sitting?: SeatName; standing?: boolean;
  /** What she's wearing, e.g. "Sakura". */
  outfit?: string;
  /** Her pet (null = no pet) and what it's doing. */
  pet?: { kind: string; name: string; doing: string } | null;
  /** Decorations placed in this room (item kinds). */
  decor?: string[];
}

/** A friend's room being visited from a room code. */
export interface VisitState {
  /** The room the code is for, and the room it's shown in (your bedroom if you don't have it). */
  room: string; shownIn: string;
  /** Your room before the visit (where "Go home" goes). */
  from: string;
  items: DecorItem[]; missing: DecorItem[];
  /** Items left out because they didn't fit in the room it's shown in. */
  skipped: number;
}

/** Room decorating UI state (what the Decorate tab shows). */
export interface DecorUi { editing: boolean; placing: string | null; selected: string | null; message: string }

const PHOTO_FOV = 34;
interface PhotoState {
  orbit: Orbit; pos: THREE.Vector3; aim: THREE.Vector3; roll: number;
  frozen: boolean;
  snap: Pick<AvatarPose, "bones" | "head" | "spine" | "lean" | "breath" | "bounce" | "gaze"> | null;
  pose: string | null; lastPose: string | null; poseW: number;
  face: Emotion | null;
}

export interface StageStats {
  fps: number; pixelRatio: number; avatar: string; quality: RoomQuality; partner?: string | null;
  /** Performance mode: tier in use, Settings choice, why it last changed, frame cap, GPU name. */
  tier: Tier; graphics: GraphicsChoice; tierReason: string; cap: number; gpu: string;
}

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
  /** Study buddy focus: sit still, lean in over the desk, barely bop (keeps her hair off the chair back). */
  private study = false;
  private studyW = 0;
  hum = 0;
  /** Sing mode: the mouth shape for the syllable she's singing (null = not singing). Smoothed below. */
  sing: MouthShape | null = null;
  private singMouth: MouthShape = { ...CLOSED };
  /** Debug/test: pin the mouth to a fixed shape (null = use mouthSource). */
  private mouthOverride: MouthShape | null = null;
  private lightFade = new LightFader();
  stats: StageStats = { fps: 0, pixelRatio: 1, avatar: "procedural", quality: "high", tier: "high", graphics: "auto",
                        tierReason: "", cap: 0, gpu: "" };
  private quality: RoomQuality = "high";
  /** Performance mode (null on the see-through pages, which keep their own caps). */
  private governor: PerfGovernor | null = null;
  private gpu = "";
  private bloom = true;
  private onBattery = false;
  private lastTalkAt = 0;
  private lastLower = -Infinity;
  private frameNo = 0;
  private petDt = 0;
  private composer: EffectComposer | null = null;
  private envMap: THREE.Texture | null = null;
  /** Let Auto graphics react to frame times (tests turn this off). */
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
  /** Furniture placed with room decorating (per room). */
  readonly decor = new DecorLayer();
  /** Saved layouts by room name (the app loads them from the backend and saves changes). */
  decorLayouts: Record<string, DecorItem[]> = {};
  onDecorSave: (room: string, items: DecorItem[]) => void = () => {};
  onDecorUi: (u: DecorUi) => void = () => {};
  private builtInSeats: RoomSeats = NEON_SEATS;
  pet: Pet | null = null;
  private raycaster = new THREE.Raycaster();

  /** Transparent stage (OBS co-host overlay): no room, no background, see-through canvas. */
  readonly transparent: boolean;
  /** The 3D canvas (the clip recorder captures it). */
  get canvas(): HTMLCanvasElement { return this.renderer.domElement; }

  /** Duo mode: the second companion beside her (null = solo). Max two on stage, for frame time. */
  private partner: { avatar: AvatarRig; director: AnimationDirector; mover: THREE.Group; x: number; z: number;
                     yaw: number; walkPhase: number; url: string } | null = null;
  private partnerToken = 0;
  partnerMouthSource: (dt: number) => MouthShape = () => CLOSED;
  /** Who is talking right now (the other one looks at them). */
  talker: "lead" | "partner" | null = null;
  private gaze = { lead: 0, partner: 0 };
  private partnerFocus = new THREE.Vector3();
  private baseFaceDistance = 1.4;

  /** The mouth shape of the last frame drawn, and when (the desk overlay mirror reads it). */
  lastMouth: MouthShape = CLOSED;
  lastMouthAt = 0;
  private baseCap = 0;

  constructor(private host: HTMLElement, opts: { transparent?: boolean; fps?: number } = {}) {
    this.transparent = !!opts.transparent;
    this.baseCap = this.frameCap = opts.fps ?? 0;
    if (this.transparent) { this.quality = "low"; this.bloom = false; }   // bloom/post-processing would paint over the alpha
    this.homeHost = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "default", alpha: this.transparent });
    this.gpu = gpuName(this.renderer);
    this.stats.gpu = this.gpu;
    let maxPr = 1.5;
    if (!this.transparent) {
      const spec = TIERS[this.startGovernor(savedGraphics())];
      this.quality = spec.room;
      this.bloom = spec.bloom;
      maxPr = spec.maxPixelRatio;
      watchBattery((on) => { this.onBattery = on; });
    }
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, maxPr);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    // the most likely crash on integrated GPUs: the driver drops the 3D context
    this.renderer.domElement.addEventListener("webglcontextlost", () => {
      reportError("webgl", "WebGL context lost", undefined, `quality ${this.quality}, ${Math.round(this.stats.fps)} fps`);
    });

    this.scene.background = this.transparent ? null : new THREE.Color(0x1a0f2e);
    this.scene.fog = this.transparent ? null : new THREE.Fog(0x1a0f2e, 4.5, 9);
    this.room = buildRoom(this.quality);
    this.lightFade.track(this.room.group);
    // overlay: keep the room's lights (she'd be unlit without them), hide everything you'd see
    if (this.transparent) this.room.group.traverse((o) => {
      const x = o as THREE.Mesh & { isSprite?: boolean; isPoints?: boolean; isLine?: boolean };
      if (x.isMesh || x.isSprite || x.isPoints || x.isLine) o.visible = false;
    });
    this.scene.add(this.room.group);
    this.scene.add(this.decor.group);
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

    // A .vrma file in assets/animations replaces the procedural move of the same name.
    this.director.override = (name) => (this.avatar as Partial<VrmAvatar>).vrma?.play(name) ?? false;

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
    if (saved !== BUILTIN_ROOM && !this.transparent) void this.setRoom(saved, false);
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
    this.frameCap = this.baseCap;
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
  /** Vertical shift (fraction of the height, + = down): photo mode centres her above its panel. */
  private viewShiftY = 0;
  setViewShift(fraction: number) {
    this.viewShift = fraction;
    this.resize();
  }

  private resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    if (this.viewShift || this.viewShiftY) this.camera.setViewOffset(w, h, -this.viewShift * w, -this.viewShiftY * h, w, h);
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
    this.webcam.faceDistance = this.baseFaceDistance = this.avatar.kind === "vrm" ? 1.4 : 1.75;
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
    if (action.type === "pet") return this.petThePet(token);
    if (action.type === "move") {
      const clip = clipFor(t);
      if (!clip || !(t in MOVES)) return { ok: false, detail: `there's no move called ${t}` };
      if (this.sitter.active && !await this.standUp()) return { ok: false, detail: "interrupted" };
      if (this.webcam.shot === "face") this.setShot("full_body");
      this.director.playMove(t);
      return { ok: true, detail: `doing ${t === "spin" ? "a twirl" : t === "victory" ? "a victory jump" : "the " + t}` };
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
      const stops = (["desk", "shelves", "window", "bed", "tv", "couch", "counter", "table", "shore", "bonfire", "cabinets", "prizes"] as Place[]).filter((p) => this.walker.has(p));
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


  // ---- her pet -------------------------------------------------------------------

  /** Adopt / change / remove her pet (null = no pet). */
  setPet(cfg: PetConfig | null) {
    if (this.pet) { this.scene.remove(this.pet.group); this.pet.dispose(); this.pet = null; }
    if (cfg) {
      const pet = new Pet(cfg);
      pet.placeIn(floorOf(this.roomName), this.solidRects());
      pet.onDoing = (doing) => this.onScene({ pet: { kind: cfg.kind, name: pet.name, doing } });
      this.scene.add(pet.group);
      this.pet = pet;
    }
    this.onScene({ pet: cfg ? { kind: cfg.kind, name: cfg.name, doing: "around the room" } : null });
  }

  /** The pet comes over, she crouches and pets it. */
  private async petThePet(token: number): Promise<SceneResult> {
    const pet = this.pet;
    if (!pet) return { ok: false, detail: "there's no pet here yet (Tally can adopt one in the 👗 panel)" };
    if (this.webcam.shot === "face") this.setShot("full_body");
    if (this.sitter.active && !await this.standUp()) return { ok: false, detail: "interrupted" };
    await this.walker.turnTo(0);
    const st = this.walker.state;
    const came = await Promise.race([pet.comeTo(st.x + 0.08, st.z + 0.42), this.wait(6).then(() => false)]);
    if (token !== this.actionToken) return { ok: false, detail: "interrupted" };
    if (!came) return { ok: false, detail: `${pet.name} didn't come over` };
    this.director.playMove("pet");
    pet.petted(3.4);
    await this.wait(3.4);
    return { ok: true, detail: `petted ${pet.name}` };
  }

  // ---- room decorating -------------------------------------------------------------

  /** Saved layouts arrived from the backend: show this room's. */
  setDecorLayouts(rooms: Record<string, DecorItem[]>) {
    this.decorLayouts = rooms ?? {};
    if (this.editing || this.visit) return;
    this.decor.setItems(this.decorLayouts[this.roomName] ?? []);
    this.refreshSeats();
    if (this.decorKinds.length || this.storyProps.length) this.setDecorations(this.decorKinds, this.storyProps, true);
  }

  /** Footprints of the room's furniture plus placed items (for the pet and placement). */
  private solidRects() { return [...floorOf(this.roomName).blocked, ...this.decor.rects()]; }

  private refreshSeats(report = true) {
    this.seats = { ...this.builtInSeats, ...this.decor.seats() };
    if (report) this.onScene({ seats: seatsOf(this.seats), decor: this.decor.items.map((i) => i.kind) });
  }

  private editing = false;
  private editCam = new THREE.Vector3();
  private editPos = new THREE.Vector3();
  private shiftBeforeEdit = 0;
  private placing: string | null = null;
  private selected: string | null = null;
  private placeRot = 0;
  private editBefore: string[] = [];
  private hover: [number, number] | null = null;

  get decorating() { return this.editing; }

  // ---- visiting a friend's room (room codes, idea 6) ------------------------------------

  /** The room code being visited (null = your own room). Nothing is saved while visiting. */
  visit: VisitState | null = null;
  onVisit: (v: VisitState | null) => void = () => {};

  /** Show a friend's layout in a copy of their room. Their items you don't have show as
   *  "get this look" boxes. If you don't have the room itself, the layout goes in your
   *  bedroom and anything that doesn't fit there is left out. */
  async visitRoom(room: string, items: DecorItem[], missing: DecorItem[]): Promise<VisitState> {
    this.stopDecorating(false);
    const from = this.visit?.from ?? this.roomName;
    await this.setRoom(room, false);
    const same = this.roomName === room;
    let shown = items, skipped = 0;
    if (same) this.decor.setItems(items, missing);
    else {
      this.decor.setItems([], []);
      shown = [];
      for (const it of items) {
        if (this.decor.check(it.kind, it.x, it.z, it.rot, floorOf(this.roomName), this.segments()).ok) shown.push(this.decor.add(it.kind, it.x, it.z, it.rot));
        else skipped++;
      }
    }
    this.refreshSeats();
    if (this.pet) this.pet.placeIn(floorOf(this.roomName), this.solidRects());
    if (this.decorKinds.length || this.storyProps.length) this.setDecorations(this.decorKinds, this.storyProps, true);
    this.visit = { room, shownIn: this.roomName, from, items: shown, missing: same ? missing : [], skipped };
    this.setShot("room");
    this.onVisit(this.visit);
    return this.visit;
  }

  /** Go home: your own room and layout come back. */
  async endVisit() {
    if (!this.visit) return;
    const from = this.visit.from;
    await this.setRoom(from, false);
    this.setShot("face");
  }

  /** Keep the visited layout as yours (for the room it's shown in). Placeholders aren't copied. */
  keepVisit(): number {
    if (!this.visit) return 0;
    const room = this.visit.shownIn;
    this.decorLayouts[room] = this.decor.items.map((i) => ({ ...i }));
    this.onDecorSave(room, this.decorLayouts[room]);
    const n = this.decorLayouts[room].length;
    this.decor.setItems(this.decorLayouts[room]);
    this.visit = null;
    this.onVisit(null);
    try { localStorage.setItem(ROOM_KEY, room); } catch { /* private mode */ }
    return n;
  }

  /** Edit mode: wide room shot, click the floor to place or move things. */
  startDecorating() {
    if (this.editing || this.visit) return;
    this.editing = true;
    this.editBefore = this.decor.items.map((i) => i.id);
    this.editPos.copy(this.camera.position);
    // the 👗 panel sits on the right: slide the picture left so the floor stays visible
    this.shiftBeforeEdit = this.viewShift;
    if (window.innerWidth > 760) this.setViewShift(-0.17);
    const el = this.renderer.domElement;
    el.addEventListener("pointermove", this.onEditMove);
    el.addEventListener("pointerdown", this.onEditDown);
    el.style.cursor = "crosshair";
    this.decorUi("Pick an item, then click the floor to place it. Click something to move it.");
  }

  /** Leave edit mode. Returns the kinds of items that are new since editing began. */
  stopDecorating(save = true): string[] {
    if (!this.editing) return [];
    this.editing = false;
    this.placing = this.selected = null;
    this.decor.showGhost(null);
    this.decor.mark(null);
    const el = this.renderer.domElement;
    el.removeEventListener("pointermove", this.onEditMove);
    el.removeEventListener("pointerdown", this.onEditDown);
    el.style.cursor = "";
    if (save) {
      this.decorLayouts[this.roomName] = this.decor.items.map((i) => ({ ...i }));
      this.onDecorSave(this.roomName, this.decorLayouts[this.roomName]);
    }
    if (this.decorKinds.length || this.storyProps.length) this.setDecorations(this.decorKinds, this.storyProps, true);  // Tally's furniture may have moved
    this.setViewShift(this.shiftBeforeEdit);
    this.setShot("face");
    this.decorUi("");
    return this.decor.items.filter((i) => !this.editBefore.includes(i.id)).map((i) => i.kind);
  }

  /** Choose an item from the catalogue to place (null = stop placing). */
  decorPick(kind: string | null) {
    this.placing = kind && decorDef(kind) ? kind : null;
    this.selected = null;
    this.placeRot = 0;
    if (!this.placing) this.decor.showGhost(null);
    this.decorUi(this.placing ? `Click the floor to place the ${decorDef(this.placing)!.name.toLowerCase()}.` : "");
  }

  /** Turn the item being placed (or the selected one) by 90 degrees. */
  decorRotate() {
    if (this.selected) {
      const it = this.decor.items.find((i) => i.id === this.selected);
      if (!it) return;
      const rot = (it.rot + Math.PI / 2) % (Math.PI * 2);
      const ok = this.decor.check(it.kind, it.x, it.z, rot, floorOf(this.roomName), this.segments(), it.id);
      if (ok.ok) { this.decor.move(it.id, it.x, it.z, rot); this.refreshSeats(); this.decorUi("Turned."); }
      else this.decorUi(`Can't turn it there: ${ok.why}.`);
      return;
    }
    this.placeRot = (this.placeRot + Math.PI / 2) % (Math.PI * 2);
    if (this.hover && this.placing) this.previewAt(this.hover);
  }

  /** Remove the selected item. */
  decorRemove() {
    if (!this.selected) return;
    this.decor.remove(this.selected);
    this.selected = null;
    this.decor.mark(null);
    this.refreshSeats();
    this.decorUi("Removed.");
  }

  /** Remove everything placed in this room. */
  decorClear() {
    this.decor.setItems([]);
    this.selected = null;
    this.decor.mark(null);
    this.refreshSeats();
    this.decorUi("Cleared this room's decorations.");
  }

  private decorUi(message: string) {
    this.onDecorUi({ editing: this.editing, placing: this.placing, selected: this.selected, message });
  }

  private segments() { return walkSegments(this.walker.spots, this.builtInSeats); }

  private floorPoint(e: PointerEvent): [number, number] | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!hit) return null;
    return [Math.round(hit.x * 10) / 10, Math.round(hit.z * 10) / 10];
  }

  private previewAt(p: [number, number]) {
    const kind = this.placing ?? this.decor.items.find((i) => i.id === this.selected)?.kind;
    if (!kind) return;
    const rot = this.placing ? this.placeRot : this.decor.items.find((i) => i.id === this.selected)!.rot;
    const ok = this.decor.check(kind, p[0], p[1], rot, floorOf(this.roomName), this.segments(), this.selected ?? undefined);
    if (this.placing) this.decor.showGhost(kind, p[0], p[1], rot, ok.ok);
    else this.decor.mark(p, ok.ok, Math.max(decorDef(kind)!.w, decorDef(kind)!.d) / 2);
  }

  private onEditMove = (e: PointerEvent) => {
    const p = this.floorPoint(e);
    this.hover = p;
    if (p && (this.placing || this.selected)) this.previewAt(p);
  };

  private onEditDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    // clicked an item: select it (or move the selected one onto the floor point)
    const r = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    const id = !this.placing ? this.decor.pick(this.raycaster) : null;
    if (id && id !== this.selected) {
      this.selected = id;
      const it = this.decor.items.find((i) => i.id === id)!;
      this.decor.mark([it.x, it.z], true, Math.max(decorDef(it.kind)!.w, decorDef(it.kind)!.d) / 2);
      this.decorUi(`Selected the ${decorDef(it.kind)!.name.toLowerCase()}: click the floor to move it, or turn / remove it.`);
      return;
    }
    const p = this.floorPoint(e);
    if (!p) return;
    const fl = floorOf(this.roomName);
    if (this.placing) {
      const ok = this.decor.check(this.placing, p[0], p[1], this.placeRot, fl, this.segments());
      if (!ok.ok) { this.decorUi(`Can't put it there: ${ok.why}.`); return; }
      const it = this.decor.add(this.placing, p[0], p[1], this.placeRot);
      this.refreshSeats();
      this.decorUi(`Placed the ${decorDef(it.kind)!.name.toLowerCase()}. Click again to place another, or pick something else.`);
    } else if (this.selected) {
      const it = this.decor.items.find((i) => i.id === this.selected);
      if (!it) return;
      const ok = this.decor.check(it.kind, p[0], p[1], it.rot, fl, this.segments(), it.id);
      if (!ok.ok) { this.decorUi(`Can't move it there: ${ok.why}.`); return; }
      this.decor.move(it.id, p[0], p[1], it.rot);
      this.decor.mark([it.x, it.z], true, Math.max(decorDef(it.kind)!.w, decorDef(it.kind)!.d) / 2);
      this.refreshSeats();
      this.decorUi("Moved.");
    }
  };

  // ---- outfits (wardrobe) ------------------------------------------------------

  /** What she's wearing now (a colour look on her own model, or an outfit .vrm file). */
  outfit: OutfitChoice = savedOutfit();
  /** URL of her own model (used when going back from an outfit file to a look). */
  private baseVrmUrl: string | null = null;

  /**
   * Change outfit: a quick twirl, the change happens mid-spin, then she's told.
   * Looks recolour her clothes in memory; files swap the whole model.
   */
  async wearOutfit(o: OutfitChoice, twirl = true): Promise<SceneResult> {
    const label = outfitLabel(o);
    if (o.kind === "look") {
      const look = lookById(o.id);
      if (!look) return { ok: false, detail: `there's no outfit called ${o.id}` };
      if (this.avatar.kind !== "vrm") return { ok: false, detail: "outfits need a VRM model loaded" };
      // coming back from an outfit file: load her own model first
      if (this.outfit.kind === "file" && this.baseVrmUrl) {
        const next = await loadVrm(this.baseVrmUrl);
        if (twirl) { this.director.playMove("spin"); await this.wait(0.75); }
        this.swapAvatar(next);
        applyLook(next.root, look);
      } else {
        if (twirl) { this.director.playMove("spin"); await this.wait(0.75); }
        applyLook(this.avatar.root, look);
      }
    } else {
      let next: VrmAvatar;
      try { next = await loadVrm(`/avatars/outfits/${encodeURIComponent(o.id)}`); }
      catch (e) { return { ok: false, detail: `couldn't load outfit ${label}: ${(e as Error).message}` }; }
      if (twirl) { this.director.playMove("spin"); await this.wait(0.75); }
      this.swapAvatar(next);
    }
    this.outfit = o;
    saveOutfit(o);
    this.onScene({ outfit: label });
    return { ok: true, detail: `now wearing ${label}` };
  }

  private swapAvatar(next: VrmAvatar) {
    this.mover.remove(this.avatar.root);
    this.avatar.dispose();
    this.avatar = next;
    this.mover.add(next.root);
    this.castAvatarShadow();
    this.stats.avatar = next.mouth ? "vrm + 3D mouth" : "vrm";
    this.frameCamera();
  }

  /** Load her model (and put the saved outfit on it). */
  async loadVrm(url: string, onProgress?: (p: number) => void) {
    if (!url.includes("/avatars/outfits/")) this.baseVrmUrl = url;
    const o = this.outfit;
    if (o.kind === "file" && url === this.baseVrmUrl && !url.startsWith("blob:")) {
      // last time she wore an outfit file: put that on instead (falls back to her own model)
      try { url = `/avatars/outfits/${encodeURIComponent(o.id)}`; await this.loadModel(url, onProgress); return; }
      catch { this.outfit = { kind: "look", id: "original" }; url = this.baseVrmUrl; }
    }
    await this.loadModel(url, onProgress);
    const look = this.outfit.kind === "look" ? lookById(this.outfit.id) : undefined;
    if (look && look.id !== "original") applyLook(this.avatar.root, look);
  }

  private async loadModel(url: string, onProgress?: (p: number) => void) {
    const next = await loadVrm(url, onProgress);
    this.mover.remove(this.avatar.root);
    this.avatar.dispose();
    this.avatar = next;
    this.mover.add(next.root);
    this.castAvatarShadow();
    this.stats.avatar = next.mouth ? "vrm + 3D mouth" : "vrm";
    this.frameCamera();
  }

  // ---- duo mode: a second companion beside her ----------------------------------

  get hasPartner() { return this.partner !== null; }

  /** Put a second companion in the room ("procedural" = the built-in placeholder), or null to remove them. */
  async setPartner(url: string | null): Promise<void> {
    const token = ++this.partnerToken;
    if (url && this.partner?.url === url) return;
    let next: AvatarRig | null = null;
    if (url === "procedural") next = new ProceduralAvatar();
    else if (url) next = await loadVrm(url);
    if (token !== this.partnerToken) { next?.dispose(); return; }   // changed again while loading
    this.removePartner();
    if (!next) { this.frameCamera(); return; }
    const mover = new THREE.Group();
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.5),
      new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: 0.6, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.012;
    blob.renderOrder = 2;
    mover.add(blob, next.root);
    const spot = partnerSpot({ x: this.walker.state.x, z: this.walker.state.z }, floorOf(this.roomName).bounds, this.solidRects());
    mover.position.set(spot.x, 0, spot.z);
    this.scene.add(mover);
    const hi = this.quality === "high";
    next.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = hi; });
    this.partner = { avatar: next, director: new AnimationDirector(), mover, x: spot.x, z: spot.z, yaw: spot.yaw, walkPhase: 0, url: url ?? "" };
    this.stats.partner = next.kind;
    this.frameCamera();
  }

  private removePartner() {
    if (!this.partner) return;
    this.scene.remove(this.partner.mover);
    this.partner.avatar.dispose();
    disposeTree(this.partner.mover);
    this.partner = null;
    this.stats.partner = null;
    this.talker = null;
  }

  /** The partner's face and gesture (validated ExpressionEvent, same as hers). */
  partnerExpress(e: ExpressionEvent) {
    const d = this.partner?.director;
    if (!d) return;
    d.express(e);
    if (e.gesture && e.gesture !== "none") d.playGesture(e.gesture as Gesture);
  }

  setPartnerPhase(phase: CallPhase) { this.partner?.director.setPhase(phase); }

  /** One frame for the partner: follow her to the spot beside her, animate, talk. */
  private updatePartner(dt: number, her: { x: number; z: number }) {
    const p = this.partner;
    if (!p) return;
    const spot = partnerSpot(her, floorOf(this.roomName).bounds, this.solidRects());
    const step = stepToward(p, spot, dt);
    p.x = step.x; p.z = step.z;
    const walking = step.speed > 0.05;
    const targetYaw = walking ? step.heading : spot.yaw;
    p.yaw += Math.atan2(Math.sin(targetYaw - p.yaw), Math.cos(targetYaw - p.yaw)) * Math.min(1, dt * 6);
    p.walkPhase = (p.walkPhase + dt * step.speed * 2.4) % 1;
    const pose = p.director.update(dt, this.partnerMouthSource(dt));
    if (walking) {
      const walk = walkPose(p.walkPhase, Math.min(step.speed / 0.5, 1));
      pose.bones = mergeWalk(pose.bones, walk.bones);
      pose.bounce += walk.bob;
    }
    this.gaze.partner += (gazeYaw("partner", this.talker, p.x, her.x) - this.gaze.partner) * Math.min(1, dt * 5);
    const shown = { ...pose, head: { ...pose.head, yaw: pose.head.yaw + this.gaze.partner } };
    p.mover.position.set(p.x, 0, p.z);
    p.mover.rotation.y = p.yaw;
    p.avatar.apply(shown, this.camera);
    p.avatar.update(dt);
    p.mover.updateMatrixWorld();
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
    if (!clock) { this.hum = 0; this.sing = null; }
  }

  get dancing() { return this.danceEnergy > 0.05; }

  setStudy(on: boolean) { this.study = on; }
  get studying() { return this.studyW > 0.5; }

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
    const cap = this.currentCap();
    if (cap) {
      // skip frames above the cap (the screen still refreshes at its own rate); the remainder
      // carries over so a 45 cap on a 60 Hz screen averages 45, not 30
      this.sinceFrame += dt;
      const step = 1 / cap;
      if (this.sinceFrame < step - 0.004) return;
      dt = Math.min(this.sinceFrame, 0.1);
      this.sinceFrame = Math.min(Math.max(this.sinceFrame - step, 0), step);
    }
    this.frameNo++;
    const t = this.clock.elapsedTime;
    const ph = this.photo;
    const adt = ph?.frozen ? 0 : dt;   // photo mode pause: her body, steps and hair hold still
    const mouth = this.mouthOverride ?? (ph ? CLOSED : this.mouthSource(dt));
    if (mouth.open > 0.03) this.lastTalkAt = performance.now();
    this.lastMouth = mouth;
    this.lastMouthAt = performance.now();
    const pose = this.director.update(dt, mouth);
    const w = this.walker.update(adt);
    const walk = walkPose(w.phase, Math.min(w.speed / 0.5, 1));
    pose.bones = mergeWalk(pose.bones, walk.bones);
    pose.bounce += walk.bob;
    const sit = this.sitter.update(adt);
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
    this.studyW = easeEnergy(this.studyW, this.study && this.sitter.w > 0.5 ? 1 : 0, dt, 2);
    const still = 1 - 0.85 * this.studyW;
    this.danceEnergy = easeEnergy(this.danceEnergy, this.beatClock ? this.danceTarget * still : 0, dt);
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
    if (this.studyW > 0.01) {
      const k = this.studyW;
      pose.head.yaw *= 1 - 0.75 * k;
      pose.head.roll *= 1 - 0.75 * k;
      pose.head.pitch = pose.head.pitch * (1 - 0.6 * k) + 0.1 * k;   // eyes on her notes
      pose.bones = mergeDance(pose.bones, { spine: [0.12 * k, 0, 0], chest: [0.08 * k, 0, 0] });
    }
    {   // singing her own lyrics: vowel shapes, eased so syllables flow into each other
      const target = this.sing ?? CLOSED;
      const k = 1 - Math.exp(-dt * 22);
      const m = this.singMouth;
      m.open += (target.open * still - m.open) * k; m.aa += (target.aa * still - m.aa) * k;
      m.oh += (target.oh * still - m.oh) * k; m.ee += (target.ee * still - m.ee) * k;
      if (m.open > 0.02 && pose.mouth.open < 0.05) pose.mouth = { ...m };
    }
    if (this.hum * still > 0.01 && pose.mouth.open < 0.05) {   // humming along: a small round "mm/oo" mouth
      pose.mouth = { open: 0.1 * this.hum, aa: 0, oh: 0.5 * this.hum, ee: 0 };
    }
    if (ph) this.photoPose(ph, pose, dt);
    // duo: she looks over at the partner while they talk (a copy: the director keeps its own pose)
    let shown = pose;
    if (this.partner) {
      this.gaze.lead += (gazeYaw("lead", this.talker, w.x, this.partner.x) - this.gaze.lead) * Math.min(1, dt * 5);
      shown = { ...pose, head: { ...pose.head, yaw: pose.head.yaw + this.gaze.lead } };
    }
    this.mover.position.set(w.x, 0, w.z);
    this.mover.rotation.y = w.yaw;
    this.updatePartner(adt, w);   // photo pause freezes the duo partner too
    this.avatar.apply(shown, this.camera);
    const spec = TIERS[this.stats.tier];
    if (!this.transparent) this.avatar.hairEvery = spec.hairEvery;
    this.avatar.update(adt);
    this.mover.updateMatrixWorld();
    this.avatar.focusPoint(this.focus);
    if (ph) this.photoCamera(ph, dt, w.x, w.z, w.yaw);
    else if (!this.editing) {
      this.feet.set(w.x, 0, w.z);
      if (this.partner && (this.webcam.shot === "face" || this.webcam.shot === "full_body")) {
        // two people in the shot: aim between them and step back to fit both
        this.partner.avatar.focusPoint(this.partnerFocus);
        const f = duoFraming(this.focus, this.partnerFocus, this.baseFaceDistance);
        this.webcam.faceDistance = f.distance;
        this.focus.set(f.focus.x, f.focus.y, f.focus.z);
        this.feet.set((w.x + this.partner.x) / 2, 0, (w.z + this.partner.z) / 2);
      } else this.webcam.faceDistance = this.baseFaceDistance;
      this.webcam.update(dt, this.focus, this.feet);
    }
    this.room.near?.(w.x, w.z);
    if (this.editing) {
      // decorating: a high three-quarter view over the whole floor
      const b = floorOf(this.roomName).bounds;
      const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2;
      this.editCam.set(cx, 3.3, b[3] + 2.3);
      this.editPos.lerp(this.editCam, Math.min(1, dt * 3));
      this.camera.position.copy(this.editPos);
      this.camera.lookAt(cx, 0, cz - 0.1);
      if (this.camera.fov !== 52) { this.camera.fov = 52; this.camera.updateProjectionMatrix(); }
    }
    this.petDt += dt;
    if (this.pet && (spec.petEvery <= 1 || this.frameNo % spec.petEvery === 0)) {
      const pdt = this.petDt;
      const fl = floorOf(this.roomName);
      const bed = this.decor.petBed();
      this.pet.update(pdt, { herX: w.x, herZ: w.z, herYaw: w.yaw, herWalking: w.walking, map: fl, rects: this.solidRects(),
        nap: bed ?? fl.nap ?? null, napLabel: bed ? "in its pet bed" : fl.nap ? "on your bed" : "on the floor" });
    }
    if (!this.pet || spec.petEvery <= 1 || this.frameNo % spec.petEvery === 0) this.petDt = 0;
    this.lightFade.restore();
    this.room.viewFrom?.(this.camera.position.x, this.camera.position.y, this.camera.position.z);
    this.room.update(t);
    this.lightFade.apply(w.x, w.z);   // a lamp right next to her can't light her arm white
    if (spec.decorAnim || this.transparent) animateDecorations(this.holidayDecor, t);
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    this.adapt(dt, t, cap);
  };

  // ---- photo mode (src/photo): pause her, pose, face, orbit camera, high-res capture ----

  private photo: PhotoState | null = null;
  get photoActive() { return !!this.photo; }

  /** Start photo mode: the camera leaves the webcam and orbits her. Returns the starting orbit. */
  enterPhoto(): Orbit {
    if (this.editing) this.stopDecorating();
    const start = { ...(this.webcam.shot === "face" ? SHOT_PRESETS.face : this.webcam.shot === "full_body" || this.webcam.shot === "room" ? SHOT_PRESETS.full : SHOT_PRESETS.half) };
    this.photoPrevShift = this.viewShift;
    this.viewShift = 0;
    this.resize();
    this.photo = { orbit: start, pos: this.camera.position.clone(), aim: this.focus.clone(), roll: 0, frozen: false, snap: null,
                   pose: null, lastPose: null, poseW: 0, face: null };
    return start;
  }

  exitPhoto() {
    if (!this.photo) return;
    this.photo = null;
    this.viewShift = this.photoPrevShift;
    this.viewShiftY = 0;
    this.resize();
    this.director.express({ emotion: "neutral", intensity: 0, gesture: "none", source: "photo" });
    this.camera.up.set(0, 1, 0);
    this.webcam.snap();
  }

  private photoPrevShift = 0;
  /** Centre the picture on a part of the window (CSS px): photo mode keeps her above its panel. */
  setPhotoArea(centerY: number) {
    const h = this.host.clientHeight || 1;
    this.viewShiftY = this.photo ? (centerY - h / 2) / h : 0;
    this.resize();
  }
  setPhotoOrbit(o: Orbit) { if (this.photo) this.photo.orbit = clampOrbit(o); }
  setPhotoFrozen(on: boolean) { if (this.photo) { this.photo.frozen = on; if (!on) this.photo.snap = null; } }
  /** A held pose from PHOTO_POSES (null = whatever she's doing). */
  setPhotoPose(name: string | null) {
    if (!this.photo) return;
    this.photo.pose = name && PHOTO_POSES[name] ? name : null;
    if (this.photo.pose) this.photo.lastPose = this.photo.pose;
  }
  setPhotoFace(e: Emotion | null) {
    if (!this.photo) return;
    this.photo.face = e;
    this.director.express({ emotion: e ?? "neutral", intensity: e ? 1 : 0, gesture: "none", source: "photo" });
  }

  private photoPose(ph: PhotoState, pose: AvatarPose, dt: number) {
    if (ph.face) this.director.express({ emotion: ph.face, intensity: 1, gesture: "none", source: "photo" });
    if (ph.frozen) {
      if (!ph.snap) ph.snap = { bones: { ...pose.bones }, head: { ...pose.head }, spine: { ...pose.spine }, lean: pose.lean, breath: pose.breath, bounce: pose.bounce, gaze: { ...pose.gaze } };
      const sn = ph.snap;
      pose.bones = { ...sn.bones };
      Object.assign(pose.head, sn.head);
      Object.assign(pose.spine, sn.spine);
      pose.lean = sn.lean; pose.breath = sn.breath; pose.bounce = sn.bounce;
      Object.assign(pose.gaze, sn.gaze);
    }
    ph.poseW += ((ph.pose ? 1 : 0) - ph.poseW) * (1 - Math.exp(-dt * 7));
    const held = ph.lastPose ? PHOTO_POSES[ph.lastPose] : null;
    if (held && ph.poseW > 0.001) {
      const k = ph.poseW;
      const bones: BonePose = { ...pose.bones };
      for (const [name, v] of Object.entries(held.bones) as [keyof BonePose, Vec3][]) {
        const a = bones[name] ?? [0, 0, 0];
        bones[name] = [a[0] + (v[0] - a[0]) * k, a[1] + (v[1] - a[1]) * k, a[2] + (v[2] - a[2]) * k];
      }
      pose.bones = bones;
      pose.head.pitch += (held.head?.pitch ?? 0) * k;
      pose.head.yaw += (held.head?.yaw ?? 0) * k;
      pose.head.roll += (held.head?.roll ?? 0) * k;
    }
    // eyes open and on the camera (sleepy keeps them heavy)
    pose.blink = ph.face === "sleepy" ? 0.55 : 0;
    if (ph.face || ph.pose) { pose.gaze.x = 0; pose.gaze.y = 0; }
  }

  private photoCamera(ph: PhotoState, dt: number, x: number, z: number, facing: number) {
    const { pos: free, aim } = orbitCamera(ph.orbit, { x, z }, this.focus.y, facing);
    const pos = this.room.interior ? keepInside(free, aim, this.room.interior) : free;
    const k = 1 - Math.exp(-dt * 10);
    ph.pos.lerp(this.tmpV.set(pos.x, pos.y, pos.z), k);
    ph.aim.lerp(this.tmpV.set(aim.x, aim.y, aim.z), k);
    ph.roll += (ph.orbit.roll - ph.roll) * k;
    this.camera.position.copy(ph.pos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(ph.aim);
    if (ph.roll) this.camera.rotateZ(ph.roll);
    if (this.camera.fov !== PHOTO_FOV) { this.camera.fov = PHOTO_FOV; this.camera.updateProjectionMatrix(); }
  }
  private tmpV = new THREE.Vector3();

  /**
   * Render one picture at outW x outH showing `crop` (CSS pixels of the visible view), whatever
   * the window size: the renderer is resized just for this frame and put back before the
   * browser paints. Returns a 2D canvas copy (the WebGL buffer is cleared after the frame).
   */
  capturePhoto(outW: number, outH: number, crop: Rect): HTMLCanvasElement {
    const vw = this.host.clientWidth || 1, vh = this.host.clientHeight || 1;
    if (this.photo) {   // snap the camera to where it's heading so the shot matches the preview
      const ph = this.photo;
      const w = this.walker.state;
      const { pos: free, aim } = orbitCamera(ph.orbit, { x: w.x, z: w.z }, this.focus.y, w.yaw);
      const pos = this.room.interior ? keepInside(free, aim, this.room.interior) : free;
      ph.pos.set(pos.x, pos.y, pos.z); ph.aim.set(aim.x, aim.y, aim.z); ph.roll = ph.orbit.roll;
      this.camera.position.copy(ph.pos); this.camera.up.set(0, 1, 0); this.camera.lookAt(ph.aim);
      if (ph.roll) this.camera.rotateZ(ph.roll);
    }
    const out = document.createElement("canvas");
    out.width = outW;
    out.height = outH;
    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(outW, outH, false);
      this.camera.aspect = vw / vh;
      this.camera.setViewOffset(vw, vh, crop.x - this.viewShift * vw, crop.y - this.viewShiftY * vh, crop.w, crop.h);
      this.camera.updateProjectionMatrix();
      if (this.composer) {
        this.composer.setPixelRatio(1);
        this.composer.setSize(outW, outH);
        this.composer.render(0);
      } else this.renderer.render(this.scene, this.camera);
      const g = out.getContext("2d");
      if (!g) throw new Error("2D canvas unavailable");
      g.drawImage(this.renderer.domElement, 0, 0, outW, outH);
    } finally {
      this.renderer.setPixelRatio(this.pixelRatio);
      this.resize();
    }
    return out;
  }

  /** Resolution first, then the graphics tier (perfPolicy.ts), when the GPU can't keep up. */
  private adapt(dt: number, t: number, cap: number) {
    this.frameMs = this.frameMs * 0.95 + dt * 1000 * 0.05;
    this.stats.fps = Math.round(1000 / this.frameMs);
    this.stats.pixelRatio = this.pixelRatio;
    this.stats.cap = cap;
    const spec = this.governor ? TIERS[this.governor.tier] : { maxPixelRatio: 1.5, minPixelRatio: 0.6 };
    const maxPr = Math.min(window.devicePixelRatio || 1, spec.maxPixelRatio);
    const minPr = Math.min(spec.minPixelRatio, maxPr);
    if (this.governor && this.autoQuality) {
      const change = this.governor.sample(dt * 1000, t, this.perfContext(), cap,
                                          this.pixelRatio <= minPr + 1e-3, this.pixelRatio >= maxPr - 1e-3);
      if (change) this.applyTier(change);
    }
    if (t - this.lastAdapt < 3) return;
    this.lastAdapt = t;
    const budget = 1000 / (cap || 60);
    let next = Math.min(Math.max(this.pixelRatio, minPr), maxPr);
    if (this.frameMs > budget * 1.25 && next > minPr) { next = Math.max(minPr, next - 0.25); this.lastLower = t; }
    else if (this.frameMs <= budget * 1.05 && next < maxPr && t - this.lastLower > 30) next = Math.min(maxPr, next + 0.25);
    if (next !== this.pixelRatio) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }

  // ---- performance mode (perfPolicy.ts) ---------------------------------------

  /** The frame cap in force: the page's/overlay's own cap, and on the app stage the tier's. */
  private currentCap(): number {
    if (!this.governor) return this.frameCap;
    return frameCapFor(this.governor.tier, this.perfContext(), this.frameCap);
  }

  private perfContext(): PerfContext {
    if (!this.governor) return NO_CONTEXT;
    const talking = performance.now() - this.lastTalkAt < 3000;
    let focused = true;
    try { focused = document.hasFocus(); } catch { /* not in a browser */ }
    return { overlay: this.overlaid, onBattery: this.onBattery, idle: !focused && !talking && !this.overlaid };
  }

  /** Start (or restart) the governor for a Settings choice; returns the tier to use. */
  private startGovernor(choice: GraphicsChoice): Tier {
    let learnedRaw: string | null = null;
    try { learnedRaw = localStorage.getItem(LEARNED_KEY); } catch { /* private mode */ }
    const learned = parseLearned(learnedRaw, this.gpu);
    const guess = firstGuess(this.gpu);
    this.governor = new PerfGovernor({
      choice,
      start: learned?.tier ?? guess.tier,
      startReason: learned ? "remembered from last time on this GPU" : guess.reason,
      warmup: !learned,
    });
    this.stats.tier = this.governor.tier;
    this.stats.graphics = choice;
    this.stats.tierReason = this.governor.reason;
    return this.governor.tier;
  }

  /** Settings → Graphics. "auto" lets it pick; a tier fixes it (battery still caps it). */
  setGraphics(choice: GraphicsChoice) {
    try { localStorage.setItem(GRAPHICS_KEY, choice); } catch { /* private mode */ }
    if (this.transparent) return;
    const tier = this.startGovernor(choice);
    this.applyTier({ tier, reason: this.governor!.reason });
  }

  get graphics(): GraphicsChoice { return this.governor?.choice ?? "low"; }

  private applyTier(change: PerfChange) {
    const g = this.governor;
    if (!g) return;
    this.stats.tier = change.tier;
    this.stats.tierReason = change.reason;
    if (g.auto) {
      try { localStorage.setItem(LEARNED_KEY, JSON.stringify({ tier: g.learned, gpu: this.gpu, at: Date.now() })); } catch { /* private mode */ }
    }
    const spec = TIERS[change.tier];
    const bloomChanged = spec.bloom !== this.bloom;
    this.bloom = spec.bloom;
    if (spec.room !== this.quality) this.setQuality(spec.room);   // rebuilds the room, then applyQuality
    else if (bloomChanged) this.applyQuality();
    const maxPr = Math.min(window.devicePixelRatio || 1, spec.maxPixelRatio);
    const next = Math.min(Math.max(this.pixelRatio, Math.min(spec.minPixelRatio, maxPr)), maxPr);
    if (next !== this.pixelRatio) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }

  // ---- room graphics quality ----------------------------------------------

  get roomQuality() { return this.quality; }

  /** Switch the room build (rebuilds the room). Tiers call this; Settings uses setGraphics. */
  private setQuality(q: RoomQuality) {
    if (q === this.quality) return;
    this.quality = q;
    void this.setRoom(this.roomName, false);
  }

  get currentRoom() { return this.roomName; }

  /** Birthday/holiday props (closed set, from /api/life). Re-laid out when the room changes. */
  private holidayDecor: THREE.Group | null = null;
  private decorKinds: string[] = [];
  private storyProps: string[] = [];
  /** Holiday decorations plus the things she added herself (story events: guitar, easel...). */
  setDecorations(kinds: string[], storyProps: string[] = this.storyProps, force = false) {
    const key = kinds.join(",") + "|" + storyProps.join(",");
    if (!force && this.holidayDecor && key === this.decorKinds.join(",") + "|" + this.storyProps.join(",") && this.holidayDecor.userData.room === this.roomName) return;
    this.decorKinds = [...kinds];
    this.storyProps = [...storyProps];
    if (this.holidayDecor) { this.scene.remove(this.holidayDecor); disposeDecorations(this.holidayDecor); this.holidayDecor = null; }
    if (!kinds.length && !storyProps.length) return;
    // keep clear of her spots, walk paths, the webcam's view and Tally's own furniture
    this.holidayDecor = buildDecorations(kinds, this.roomName, storyProps, this.decor.rects());
    this.holidayDecor.userData.room = this.roomName;
    this.scene.add(this.holidayDecor);
  }

  /** Tell the backend which room this is and where she can walk (so she only offers real moves). */
  reportRoom() {
    this.onScene({ outfit: outfitLabel(this.outfit), decor: this.decor.items.map((i) => i.kind),
      pet: this.pet ? { kind: this.pet.cfg.kind, name: this.pet.name, doing: "around the room" } : null, room: this.roomName, places: placesOf(this.walker.spots), seats: seatsOf(this.seats),
      location: this.walker.place, ...(this.sitter.seated && this.sitter.name ? { sitting: this.sitter.name } : { standing: true }) });
  }

  /** Show the built-in neon bedroom or an extra room from assets/rooms. */
  async setRoom(name: string, remember = true): Promise<boolean> {
    const token = ++this.roomToken;
    if (this.visit) { this.visit = null; this.onVisit(null); }
    let next: Room;
    try {
      next = name === BUILTIN_ROOM ? buildRoom(this.quality)
        : BUILTIN_ROOMS[name] ? BUILTIN_ROOMS[name].build(this.quality)
        : await loadCustomRoom(name, this.quality);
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
    this.lightFade.track(next.group);
    // new room, new walk map: she starts on its center mark
    const spots = roomSpots(name, BUILTIN_ROOM);
    this.sitter.reset();
    this.builtInSeats = roomSeats(name, BUILTIN_ROOM);
    this.walker.setSpots(spots);
    this.webcam.spots = spots;
    this.stopDecorating(false);
    this.decor.setItems(this.decorLayouts[name] ?? []);
    this.refreshSeats(false);
    if (this.pet) this.pet.placeIn(floorOf(name), this.solidRects());
    this.onScene({ location: "center", walking: false, room: name, places: placesOf(spots),
      seats: seatsOf(this.seats), standing: true, decor: this.decor.items.map((i) => i.kind) });
    if ((PLACES as string[]).includes(this.webcam.shot)) this.setShot("face");
    this.scene.add(next.group);
    (this.scene.background as THREE.Color).set(next.background ?? 0x1a0f2e);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(next.fog?.color ?? 0x1a0f2e);
    fog.near = next.fog?.near ?? 4.5;
    fog.far = next.fog?.far ?? 9;
    if (this.decorKinds.length || this.storyProps.length) this.setDecorations(this.decorKinds, this.storyProps);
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
    } else {
      this.scene.environment = null;
    }
    if (hi && this.bloom) {
      const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
      const composer = new EffectComposer(this.renderer);
      composer.addPass(new RenderPass(this.scene, this.camera));
      // only the neon (colours pushed above 1.0 in room.ts) crosses the threshold
      composer.addPass(new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.8, 0.5, 1.0));
      composer.addPass(new OutputPass());
      composer.setPixelRatio(this.pixelRatio);
      composer.setSize(w, h);
      this.composer = composer;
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
    this.stopDecorating(false);
    this.pet?.dispose();
    this.decor.dispose();
    this.composer?.dispose();
    disposeTree(this.room.group);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.ro.disconnect();
    this.removePartner();
    this.avatar.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

/** The GPU's name as WebGL reports it ("" when the driver hides it). */
function gpuName(r: THREE.WebGLRenderer): string {
  try {
    const gl = r.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return typeof name === "string" ? name : "";
  } catch { return ""; }
}

/** Laptop on battery (Battery Status API; WebView2/Chromium have it, other browsers may not). */
function watchBattery(cb: (onBattery: boolean) => void) {
  const nav = navigator as Navigator & { getBattery?: () => Promise<EventTarget & { charging: boolean }> };
  nav.getBattery?.().then((b) => {
    const update = () => cb(!b.charging);
    update();
    b.addEventListener("chargingchange", update);
  }).catch(() => { /* not available */ });
}
