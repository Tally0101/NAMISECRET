/**
 * Three.js stage: renderer, camera, room, avatar and the frame loop.
 * Tuned for integrated GPUs: capped pixel ratio that adapts to frame time and
 * rendering paused while the window is hidden. Room graphics have two levels:
 * "high" adds one soft shadow map and a bloom pass on the neon; "low" has
 * neither (and is chosen automatically if "high" can't keep up).
 */
import * as THREE from "three";
import { reportError } from "../safety/safetyApi";
import { dancePose, easeEnergy, mergeDance } from "./dance";
import { CLOSED } from "../audio/lipsync";
import { AnimationDirector } from "./director";
import { CharacterStore } from "../state/characterStore";
import { clipFor } from "./body";
import { MOVES, PHOTO_POSES } from "./moves";
import { clampOrbit, orbitCamera, SHOT_PRESETS } from "../photo/photo";
import { ProceduralAvatar } from "./proceduralAvatar";
import { disposeTree } from "./rig";
import { loadCustomRoom, roomSeats, roomSpots } from "./customRoom";
import { mergeSit, NEON_SEATS, SEAT_NAMES, seatedAngles, seatsOf, Sitter, DEFAULT_LEGS } from "./sitting";
import { animateDecorations, buildDecorations, disposeDecorations } from "./decorations";
import { buildRoom, contactShadowTexture } from "./room";
import { LightFader } from "./lightFade";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
const QUALITY_KEY = "nami.graphics";
const ROOM_KEY = "nami.room";
/** The built-in neon bedroom; other names are folders in assets/rooms. */
export const BUILTIN_ROOM = "neon";
export function savedRoom() {
    try {
        return localStorage.getItem(ROOM_KEY) || BUILTIN_ROOM;
    }
    catch {
        return BUILTIN_ROOM;
    }
}
export function savedQuality() {
    try {
        return localStorage.getItem(QUALITY_KEY) === "low" ? "low" : "high";
    }
    catch {
        return "high";
    }
}
import { loadVrm } from "./vrmAvatar";
import { mergeWalk, PLACES, placesOf, Walker, walkPose, yawToward } from "./locomotion";
import { SHOTS, Webcam } from "./webcam";
import { DecorLayer, decorDef } from "./decor";
import { floorOf, walkSegments } from "./floor";
import { duoFraming, gazeYaw, partnerSpot, stepToward } from "./duo";
import { BUILTIN_ROOMS } from "./rooms";
import { Pet } from "./pets";
import { applyLook, lookById, outfitLabel, saveOutfit, savedOutfit } from "./outfits";
const PHOTO_FOV = 34;
export class Stage {
    host;
    director = new AnimationDirector();
    /** Central character-state manager: every change goes through world.dispatch(). */
    world = new CharacterStore();
    renderer;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(32, 1, 0.05, 30);
    room;
    avatar;
    clock = new THREE.Clock();
    raf = 0;
    ro;
    focus = new THREE.Vector3(0, 1.48, 0);
    /** Moves and turns Nami around the room (the avatar's own root stays local). */
    mover = new THREE.Group();
    walker = new Walker();
    sitter = new Sitter();
    seats = NEON_SEATS;
    swivelFrom = 0;
    webcam;
    feet = new THREE.Vector3();
    actionToken = 0;
    /** Called when her spot, webcam shot or walking changes (the app reports it to the backend). */
    onScene = () => { };
    frameMs = 16;
    pixelRatio;
    lastAdapt = 0;
    mouthSource = () => CLOSED;
    /** Music: where the beat is (null = no music) and how much she hums (0..1, set per note). */
    beatClock = null;
    danceEnergy = 0;
    danceTarget = 0;
    lastBeat = { phase: 0, beat: 0 };
    /** Study buddy focus: sit still, lean in over the desk, barely bop (keeps her hair off the chair back). */
    study = false;
    studyW = 0;
    hum = 0;
    /** Sing mode: the mouth shape for the syllable she's singing (null = not singing). Smoothed below. */
    sing = null;
    singMouth = { ...CLOSED };
    /** Debug/test: pin the mouth to a fixed shape (null = use mouthSource). */
    mouthOverride = null;
    lightFade = new LightFader();
    stats = { fps: 0, pixelRatio: 1, avatar: "procedural", quality: "high", autoLowered: false };
    quality = savedQuality();
    composer = null;
    envMap = null;
    slowChecks = 0;
    /** Drop to "low" automatically when "high" is too slow (tests turn this off). */
    autoQuality = true;
    roomName = BUILTIN_ROOM;
    roomToken = 0;
    /** The window whose frames drive the loop: the app window, or the game overlay window. */
    win = window;
    homeHost;
    /** Game overlay: frames are capped (0 = uncapped) to leave the GPU to the game. */
    frameCap = 0;
    sinceFrame = 0;
    overlayShot = null;
    /** Furniture placed with room decorating (per room). */
    decor = new DecorLayer();
    /** Saved layouts by room name (the app loads them from the backend and saves changes). */
    decorLayouts = {};
    onDecorSave = () => { };
    onDecorUi = () => { };
    builtInSeats = NEON_SEATS;
    pet = null;
    raycaster = new THREE.Raycaster();
    /** Transparent stage (OBS co-host overlay): no room, no background, see-through canvas. */
    transparent;
    /** The 3D canvas (the clip recorder captures it). */
    get canvas() { return this.renderer.domElement; }
    /** Duo mode: the second companion beside her (null = solo). Max two on stage, for frame time. */
    partner = null;
    partnerToken = 0;
    partnerMouthSource = () => CLOSED;
    /** Who is talking right now (the other one looks at them). */
    talker = null;
    gaze = { lead: 0, partner: 0 };
    partnerFocus = new THREE.Vector3();
    baseFaceDistance = 1.4;
    /** The mouth shape of the last frame drawn, and when (the desk overlay mirror reads it). */
    lastMouth = CLOSED;
    lastMouthAt = 0;
    baseCap = 0;
    constructor(host, opts = {}) {
        this.host = host;
        this.transparent = !!opts.transparent;
        this.baseCap = this.frameCap = opts.fps ?? 0;
        if (this.transparent)
            this.quality = "low"; // bloom/post-processing would paint over the alpha
        this.homeHost = host;
        this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "default", alpha: this.transparent });
        this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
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
        if (this.transparent)
            this.room.group.traverse((o) => {
                const x = o;
                if (x.isMesh || x.isSprite || x.isPoints || x.isLine)
                    o.visible = false;
            });
        this.scene.add(this.room.group);
        this.scene.add(this.decor.group);
        this.scene.add(this.mover);
        // soft contact shadow under her feet (moves with her)
        const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.5), new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: 0.6, depthWrite: false }));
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
        this.director.override = (name) => this.avatar.vrma?.play(name) ?? false;
        // The avatar follows the store: phase drives body language, gestures play on request.
        this.world.subscribe((w, changed, action) => {
            if (changed.includes("phase"))
                this.director.setPhase(w.phase);
            if (action.type === "gesture" && action.gesture)
                this.director.playGesture(action.gesture);
        });
        this.ro = new ResizeObserver(() => this.resize());
        this.ro.observe(host);
        this.resize();
        document.addEventListener("visibilitychange", this.onVisibility);
        this.loop();
        const saved = savedRoom();
        if (saved !== BUILTIN_ROOM && !this.transparent)
            void this.setRoom(saved, false);
    }
    onVisibility = () => {
        // in the overlay the app window is usually hidden behind the game: only the overlay counts
        if (this.overlaid)
            return;
        if (document.hidden)
            cancelAnimationFrame(this.raf);
        else {
            this.clock.getDelta();
            this.loop();
        }
    };
    // ---- game overlay ---------------------------------------------------------
    get overlaid() { return this.win !== window; }
    /**
     * Move the picture into another window (the always-on-top game overlay) and frame her face.
     * Frames then come from that window (the app window may be minimised or hidden behind
     * a game, where the browser stops its frames) and are capped at `fps`.
     */
    attach(host, win, fps = 30) {
        if (this.overlaid)
            this.detach();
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
        if (!this.overlaid)
            return;
        this.win.removeEventListener("resize", this.onWinResize);
        this.win.cancelAnimationFrame(this.raf);
        this.win = window;
        this.host = this.homeHost;
        this.frameCap = this.baseCap;
        this.host.appendChild(this.renderer.domElement);
        this.ro.observe(this.host);
        if (this.overlayShot && this.overlayShot !== "face")
            this.setShot(this.overlayShot);
        this.overlayShot = null;
        this.resize();
        this.clock.getDelta();
        if (!document.hidden)
            this.loop();
    }
    onWinResize = () => this.resize();
    /** Shift the picture sideways (fraction of the width, + = right), e.g. to keep her visible beside a game panel. */
    viewShift = 0;
    /** Vertical shift (fraction of the height, + = down): photo mode centres her above its panel. */
    viewShiftY = 0;
    setViewShift(fraction) {
        this.viewShift = fraction;
        this.resize();
    }
    resize() {
        const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
        if (this.viewShift || this.viewShiftY)
            this.camera.setViewOffset(w, h, -this.viewShift * w, -this.viewShiftY * h, w, h);
        else
            this.camera.clearViewOffset();
        this.renderer.setSize(w, h, false);
        this.composer?.setPixelRatio(this.pixelRatio);
        this.composer?.setSize(w, h);
        this.camera.aspect = w / h;
        // Portrait windows need a wider view to keep the head in frame.
        this.webcam.portrait = w / h < 1;
        this.camera.updateProjectionMatrix();
    }
    frameCamera() {
        // VRMs are real-scale (smaller head than the stylised placeholder): sit closer.
        this.webcam.faceDistance = this.baseFaceDistance = this.avatar.kind === "vrm" ? 1.4 : 1.75;
        this.mover.updateMatrixWorld(true);
        this.avatar.focusPoint(this.focus);
        this.webcam.update(0, this.focus, this.feet.set(this.walker.state.x, 0, this.walker.state.z));
        this.webcam.snap();
    }
    // ---- her body and webcam in the room ---------------------------------------
    /** Point the webcam (smoothly). */
    setShot(shot) {
        this.webcam.setShot(shot);
        this.onScene({ camera: shot });
    }
    /** Walk to a spot, then face the webcam. Resolves false if another action interrupts. */
    async walkTo(place, follow = true) {
        if (this.sitter.active && !await this.standUp())
            return false;
        if (this.walker.place === place && !this.walker.busy)
            return true;
        const prevShot = this.webcam.shot;
        if (follow)
            this.setShot("follow");
        this.onScene({ walking: true });
        const ok = await this.walker.walkTo(place, 0);
        if (ok)
            this.onScene({ location: place, walking: false });
        if (ok && follow && prevShot !== "follow" && prevShot !== "face")
            this.setShot(prevShot);
        return ok;
    }
    /** Walk to a seat and sit down. Resolves true once she's seated. */
    async sit(name) {
        const seat = this.seats[name];
        if (!seat)
            return false;
        if (this.sitter.name === name && this.sitter.seated)
            return true;
        if (this.sitter.active && !await this.standUp())
            return false;
        const prevShot = this.webcam.shot;
        this.setShot("follow");
        this.onScene({ walking: true });
        if (!await this.walker.walkPoints([...seat.via, seat.stand], seat.yaw, seat.place, seat.via))
            return false;
        this.onScene({ location: seat.place, walking: false });
        const chair = seat.swivel ? this.room.group.getObjectByName(seat.swivel.name) : null;
        this.swivelFrom = chair?.rotation.y ?? 0;
        if (!await this.sitter.sitDown(name, seat))
            return false;
        this.setShot(prevShot === "follow" ? "full_body" : prevShot);
        this.onScene({ sitting: name });
        return true;
    }
    /** Stand up from the seat she's on (no-op when standing). */
    async standUp() {
        if (!this.sitter.active)
            return true;
        const ok = await this.sitter.standUp();
        if (ok)
            this.onScene({ standing: true });
        return ok;
    }
    /** Glance toward a spot's feature (turns her body), then back to the webcam. */
    async present(place, token) {
        const st = this.walker.state, look = (this.walker.spots[place] ?? this.walker.spots.center).look;
        if (place !== "center" && await this.walker.turnTo(yawToward(st.x, st.z, look[0], look[2]) * 0.6) && token === this.actionToken) {
            this.director.playGesture("explain");
            await this.wait(1.4);
        }
        if (token === this.actionToken)
            await this.walker.turnTo(0);
    }
    wait(seconds) { return new Promise((r) => setTimeout(r, seconds * 1000)); }
    /** Perform a validated action. The result is what the app reports back to Nami. */
    async perform(action) {
        const token = ++this.actionToken;
        const t = action.target;
        // Each room has its own walk spots; anything else is refused (and she's told so).
        const here = placesOf(this.walker.spots);
        const unknownSpot = (action.type === "walk_to" || (action.type === "camera" && PLACES.includes(t))) && !this.walker.has(t);
        if (unknownSpot || (action.type === "tour" && here.length < 3))
            return { ok: false, detail: here.length > 1
                    ? `there's no ${t} to go to in this room; places here: ${here.join(", ")}`
                    : "can't walk around in this room yet; face, full body, room and follow shots work" };
        if (action.type === "sit") {
            const here = seatsOf(this.seats);
            if (!SEAT_NAMES.includes(t) || !this.seats[t])
                return { ok: false, detail: here.length ? `there's no ${t} to sit on here; seats here: ${here.join(", ")}` : "there's nowhere to sit in this room yet" };
            const ok = await this.sit(t);
            return ok ? { ok: true, detail: `sitting on the ${t}` } : { ok: false, detail: "interrupted before sitting down" };
        }
        if (action.type === "pet")
            return this.petThePet(token);
        if (action.type === "move") {
            const clip = clipFor(t);
            if (!clip || !(t in MOVES))
                return { ok: false, detail: `there's no move called ${t}` };
            if (this.sitter.active && !await this.standUp())
                return { ok: false, detail: "interrupted" };
            if (this.webcam.shot === "face")
                this.setShot("full_body");
            this.director.playMove(t);
            return { ok: true, detail: `doing ${t === "spin" ? "a twirl" : t === "victory" ? "a victory jump" : "the " + t}` };
        }
        if (action.type === "stand") {
            if (!this.sitter.active)
                return { ok: true, detail: "already standing" };
            return await this.standUp() ? { ok: true, detail: "stood up" } : { ok: false, detail: "interrupted" };
        }
        if (action.type === "camera") {
            if (!SHOTS.includes(t))
                return { ok: false, detail: `unknown camera target ${t}` };
            this.setShot(t);
            return { ok: true, detail: `webcam now ${t === "face" || t === "room" || t === "follow" || t === "full_body" ? t.replace("_", " ") : "on the " + t}` };
        }
        if (action.type === "walk_to") {
            if (!PLACES.includes(t))
                return { ok: false, detail: `unknown place ${t}` };
            const ok = await this.walkTo(t);
            if (!ok)
                return { ok: false, detail: "interrupted" };
            if (token === this.actionToken)
                void this.present(t, token);
            return { ok: true, detail: `arrived at the ${t}` };
        }
        if (action.type === "tour") {
            this.setShot("room");
            await this.wait(2.2);
            const stops = ["desk", "shelves", "window", "bed", "tv", "couch", "counter", "table", "shore", "bonfire", "cabinets", "prizes"].filter((p) => this.walker.has(p));
            for (const place of stops) {
                if (token !== this.actionToken)
                    return { ok: false, detail: "tour interrupted" };
                if (!await this.walkTo(place))
                    return { ok: false, detail: "tour interrupted" };
                this.setShot(place);
                await this.present(place, token);
                await this.wait(1.2);
            }
            if (token !== this.actionToken)
                return { ok: false, detail: "tour interrupted" };
            await this.walkTo("center");
            this.setShot("face");
            return { ok: true, detail: `showed the ${stops.join(", ")}, then came back` };
        }
        return { ok: true, detail: "" };
    }
    // ---- her pet -------------------------------------------------------------------
    /** Adopt / change / remove her pet (null = no pet). */
    setPet(cfg) {
        if (this.pet) {
            this.scene.remove(this.pet.group);
            this.pet.dispose();
            this.pet = null;
        }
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
    async petThePet(token) {
        const pet = this.pet;
        if (!pet)
            return { ok: false, detail: "there's no pet here yet (Tally can adopt one in the 👗 panel)" };
        if (this.webcam.shot === "face")
            this.setShot("full_body");
        if (this.sitter.active && !await this.standUp())
            return { ok: false, detail: "interrupted" };
        await this.walker.turnTo(0);
        const st = this.walker.state;
        const came = await Promise.race([pet.comeTo(st.x + 0.08, st.z + 0.42), this.wait(6).then(() => false)]);
        if (token !== this.actionToken)
            return { ok: false, detail: "interrupted" };
        if (!came)
            return { ok: false, detail: `${pet.name} didn't come over` };
        this.director.playMove("pet");
        pet.petted(3.4);
        await this.wait(3.4);
        return { ok: true, detail: `petted ${pet.name}` };
    }
    // ---- room decorating -------------------------------------------------------------
    /** Saved layouts arrived from the backend: show this room's. */
    setDecorLayouts(rooms) {
        this.decorLayouts = rooms ?? {};
        if (this.editing || this.visit)
            return;
        this.decor.setItems(this.decorLayouts[this.roomName] ?? []);
        this.refreshSeats();
        if (this.decorKinds.length || this.storyProps.length)
            this.setDecorations(this.decorKinds, this.storyProps, true);
    }
    /** Footprints of the room's furniture plus placed items (for the pet and placement). */
    solidRects() { return [...floorOf(this.roomName).blocked, ...this.decor.rects()]; }
    refreshSeats(report = true) {
        this.seats = { ...this.builtInSeats, ...this.decor.seats() };
        if (report)
            this.onScene({ seats: seatsOf(this.seats), decor: this.decor.items.map((i) => i.kind) });
    }
    editing = false;
    editCam = new THREE.Vector3();
    editPos = new THREE.Vector3();
    shiftBeforeEdit = 0;
    placing = null;
    selected = null;
    placeRot = 0;
    editBefore = [];
    hover = null;
    get decorating() { return this.editing; }
    // ---- visiting a friend's room (room codes, idea 6) ------------------------------------
    /** The room code being visited (null = your own room). Nothing is saved while visiting. */
    visit = null;
    onVisit = () => { };
    /** Show a friend's layout in a copy of their room. Their items you don't have show as
     *  "get this look" boxes. If you don't have the room itself, the layout goes in your
     *  bedroom and anything that doesn't fit there is left out. */
    async visitRoom(room, items, missing) {
        this.stopDecorating(false);
        const from = this.visit?.from ?? this.roomName;
        await this.setRoom(room, false);
        const same = this.roomName === room;
        let shown = items, skipped = 0;
        if (same)
            this.decor.setItems(items, missing);
        else {
            this.decor.setItems([], []);
            shown = [];
            for (const it of items) {
                if (this.decor.check(it.kind, it.x, it.z, it.rot, floorOf(this.roomName), this.segments()).ok)
                    shown.push(this.decor.add(it.kind, it.x, it.z, it.rot));
                else
                    skipped++;
            }
        }
        this.refreshSeats();
        if (this.pet)
            this.pet.placeIn(floorOf(this.roomName), this.solidRects());
        if (this.decorKinds.length || this.storyProps.length)
            this.setDecorations(this.decorKinds, this.storyProps, true);
        this.visit = { room, shownIn: this.roomName, from, items: shown, missing: same ? missing : [], skipped };
        this.setShot("room");
        this.onVisit(this.visit);
        return this.visit;
    }
    /** Go home: your own room and layout come back. */
    async endVisit() {
        if (!this.visit)
            return;
        const from = this.visit.from;
        await this.setRoom(from, false);
        this.setShot("face");
    }
    /** Keep the visited layout as yours (for the room it's shown in). Placeholders aren't copied. */
    keepVisit() {
        if (!this.visit)
            return 0;
        const room = this.visit.shownIn;
        this.decorLayouts[room] = this.decor.items.map((i) => ({ ...i }));
        this.onDecorSave(room, this.decorLayouts[room]);
        const n = this.decorLayouts[room].length;
        this.decor.setItems(this.decorLayouts[room]);
        this.visit = null;
        this.onVisit(null);
        try {
            localStorage.setItem(ROOM_KEY, room);
        }
        catch { /* private mode */ }
        return n;
    }
    /** Edit mode: wide room shot, click the floor to place or move things. */
    startDecorating() {
        if (this.editing || this.visit)
            return;
        this.editing = true;
        this.editBefore = this.decor.items.map((i) => i.id);
        this.editPos.copy(this.camera.position);
        // the 👗 panel sits on the right: slide the picture left so the floor stays visible
        this.shiftBeforeEdit = this.viewShift;
        if (window.innerWidth > 760)
            this.setViewShift(-0.17);
        const el = this.renderer.domElement;
        el.addEventListener("pointermove", this.onEditMove);
        el.addEventListener("pointerdown", this.onEditDown);
        el.style.cursor = "crosshair";
        this.decorUi("Pick an item, then click the floor to place it. Click something to move it.");
    }
    /** Leave edit mode. Returns the kinds of items that are new since editing began. */
    stopDecorating(save = true) {
        if (!this.editing)
            return [];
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
        if (this.decorKinds.length || this.storyProps.length)
            this.setDecorations(this.decorKinds, this.storyProps, true); // Tally's furniture may have moved
        this.setViewShift(this.shiftBeforeEdit);
        this.setShot("face");
        this.decorUi("");
        return this.decor.items.filter((i) => !this.editBefore.includes(i.id)).map((i) => i.kind);
    }
    /** Choose an item from the catalogue to place (null = stop placing). */
    decorPick(kind) {
        this.placing = kind && decorDef(kind) ? kind : null;
        this.selected = null;
        this.placeRot = 0;
        if (!this.placing)
            this.decor.showGhost(null);
        this.decorUi(this.placing ? `Click the floor to place the ${decorDef(this.placing).name.toLowerCase()}.` : "");
    }
    /** Turn the item being placed (or the selected one) by 90 degrees. */
    decorRotate() {
        if (this.selected) {
            const it = this.decor.items.find((i) => i.id === this.selected);
            if (!it)
                return;
            const rot = (it.rot + Math.PI / 2) % (Math.PI * 2);
            const ok = this.decor.check(it.kind, it.x, it.z, rot, floorOf(this.roomName), this.segments(), it.id);
            if (ok.ok) {
                this.decor.move(it.id, it.x, it.z, rot);
                this.refreshSeats();
                this.decorUi("Turned.");
            }
            else
                this.decorUi(`Can't turn it there: ${ok.why}.`);
            return;
        }
        this.placeRot = (this.placeRot + Math.PI / 2) % (Math.PI * 2);
        if (this.hover && this.placing)
            this.previewAt(this.hover);
    }
    /** Remove the selected item. */
    decorRemove() {
        if (!this.selected)
            return;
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
    decorUi(message) {
        this.onDecorUi({ editing: this.editing, placing: this.placing, selected: this.selected, message });
    }
    segments() { return walkSegments(this.walker.spots, this.builtInSeats); }
    floorPoint(e) {
        const r = this.renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        this.raycaster.setFromCamera(ndc, this.camera);
        const hit = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
        if (!hit)
            return null;
        return [Math.round(hit.x * 10) / 10, Math.round(hit.z * 10) / 10];
    }
    previewAt(p) {
        const kind = this.placing ?? this.decor.items.find((i) => i.id === this.selected)?.kind;
        if (!kind)
            return;
        const rot = this.placing ? this.placeRot : this.decor.items.find((i) => i.id === this.selected).rot;
        const ok = this.decor.check(kind, p[0], p[1], rot, floorOf(this.roomName), this.segments(), this.selected ?? undefined);
        if (this.placing)
            this.decor.showGhost(kind, p[0], p[1], rot, ok.ok);
        else
            this.decor.mark(p, ok.ok, Math.max(decorDef(kind).w, decorDef(kind).d) / 2);
    }
    onEditMove = (e) => {
        const p = this.floorPoint(e);
        this.hover = p;
        if (p && (this.placing || this.selected))
            this.previewAt(p);
    };
    onEditDown = (e) => {
        if (e.button !== 0)
            return;
        // clicked an item: select it (or move the selected one onto the floor point)
        const r = this.renderer.domElement.getBoundingClientRect();
        this.raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
        const id = !this.placing ? this.decor.pick(this.raycaster) : null;
        if (id && id !== this.selected) {
            this.selected = id;
            const it = this.decor.items.find((i) => i.id === id);
            this.decor.mark([it.x, it.z], true, Math.max(decorDef(it.kind).w, decorDef(it.kind).d) / 2);
            this.decorUi(`Selected the ${decorDef(it.kind).name.toLowerCase()}: click the floor to move it, or turn / remove it.`);
            return;
        }
        const p = this.floorPoint(e);
        if (!p)
            return;
        const fl = floorOf(this.roomName);
        if (this.placing) {
            const ok = this.decor.check(this.placing, p[0], p[1], this.placeRot, fl, this.segments());
            if (!ok.ok) {
                this.decorUi(`Can't put it there: ${ok.why}.`);
                return;
            }
            const it = this.decor.add(this.placing, p[0], p[1], this.placeRot);
            this.refreshSeats();
            this.decorUi(`Placed the ${decorDef(it.kind).name.toLowerCase()}. Click again to place another, or pick something else.`);
        }
        else if (this.selected) {
            const it = this.decor.items.find((i) => i.id === this.selected);
            if (!it)
                return;
            const ok = this.decor.check(it.kind, p[0], p[1], it.rot, fl, this.segments(), it.id);
            if (!ok.ok) {
                this.decorUi(`Can't move it there: ${ok.why}.`);
                return;
            }
            this.decor.move(it.id, p[0], p[1], it.rot);
            this.decor.mark([it.x, it.z], true, Math.max(decorDef(it.kind).w, decorDef(it.kind).d) / 2);
            this.refreshSeats();
            this.decorUi("Moved.");
        }
    };
    // ---- outfits (wardrobe) ------------------------------------------------------
    /** What she's wearing now (a colour look on her own model, or an outfit .vrm file). */
    outfit = savedOutfit();
    /** URL of her own model (used when going back from an outfit file to a look). */
    baseVrmUrl = null;
    /**
     * Change outfit: a quick twirl, the change happens mid-spin, then she's told.
     * Looks recolour her clothes in memory; files swap the whole model.
     */
    async wearOutfit(o, twirl = true) {
        const label = outfitLabel(o);
        if (o.kind === "look") {
            const look = lookById(o.id);
            if (!look)
                return { ok: false, detail: `there's no outfit called ${o.id}` };
            if (this.avatar.kind !== "vrm")
                return { ok: false, detail: "outfits need a VRM model loaded" };
            // coming back from an outfit file: load her own model first
            if (this.outfit.kind === "file" && this.baseVrmUrl) {
                const next = await loadVrm(this.baseVrmUrl);
                if (twirl) {
                    this.director.playMove("spin");
                    await this.wait(0.75);
                }
                this.swapAvatar(next);
                applyLook(next.root, look);
            }
            else {
                if (twirl) {
                    this.director.playMove("spin");
                    await this.wait(0.75);
                }
                applyLook(this.avatar.root, look);
            }
        }
        else {
            let next;
            try {
                next = await loadVrm(`/avatars/outfits/${encodeURIComponent(o.id)}`);
            }
            catch (e) {
                return { ok: false, detail: `couldn't load outfit ${label}: ${e.message}` };
            }
            if (twirl) {
                this.director.playMove("spin");
                await this.wait(0.75);
            }
            this.swapAvatar(next);
        }
        this.outfit = o;
        saveOutfit(o);
        this.onScene({ outfit: label });
        return { ok: true, detail: `now wearing ${label}` };
    }
    swapAvatar(next) {
        this.mover.remove(this.avatar.root);
        this.avatar.dispose();
        this.avatar = next;
        this.mover.add(next.root);
        this.castAvatarShadow();
        this.stats.avatar = next.mouth ? "vrm + 3D mouth" : "vrm";
        this.frameCamera();
    }
    /** Load her model (and put the saved outfit on it). */
    async loadVrm(url, onProgress) {
        if (!url.includes("/avatars/outfits/"))
            this.baseVrmUrl = url;
        const o = this.outfit;
        if (o.kind === "file" && url === this.baseVrmUrl && !url.startsWith("blob:")) {
            // last time she wore an outfit file: put that on instead (falls back to her own model)
            try {
                url = `/avatars/outfits/${encodeURIComponent(o.id)}`;
                await this.loadModel(url, onProgress);
                return;
            }
            catch {
                this.outfit = { kind: "look", id: "original" };
                url = this.baseVrmUrl;
            }
        }
        await this.loadModel(url, onProgress);
        const look = this.outfit.kind === "look" ? lookById(this.outfit.id) : undefined;
        if (look && look.id !== "original")
            applyLook(this.avatar.root, look);
    }
    async loadModel(url, onProgress) {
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
    async setPartner(url) {
        const token = ++this.partnerToken;
        if (url && this.partner?.url === url)
            return;
        let next = null;
        if (url === "procedural")
            next = new ProceduralAvatar();
        else if (url)
            next = await loadVrm(url);
        if (token !== this.partnerToken) {
            next?.dispose();
            return;
        } // changed again while loading
        this.removePartner();
        if (!next) {
            this.frameCamera();
            return;
        }
        const mover = new THREE.Group();
        const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.5), new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: 0.6, depthWrite: false }));
        blob.rotation.x = -Math.PI / 2;
        blob.position.y = 0.012;
        blob.renderOrder = 2;
        mover.add(blob, next.root);
        const spot = partnerSpot({ x: this.walker.state.x, z: this.walker.state.z }, floorOf(this.roomName).bounds, this.solidRects());
        mover.position.set(spot.x, 0, spot.z);
        this.scene.add(mover);
        const hi = this.quality === "high";
        next.root.traverse((o) => { if (o.isMesh)
            o.castShadow = hi; });
        this.partner = { avatar: next, director: new AnimationDirector(), mover, x: spot.x, z: spot.z, yaw: spot.yaw, walkPhase: 0, url: url ?? "" };
        this.stats.partner = next.kind;
        this.frameCamera();
    }
    removePartner() {
        if (!this.partner)
            return;
        this.scene.remove(this.partner.mover);
        this.partner.avatar.dispose();
        disposeTree(this.partner.mover);
        this.partner = null;
        this.stats.partner = null;
        this.talker = null;
    }
    /** The partner's face and gesture (validated ExpressionEvent, same as hers). */
    partnerExpress(e) {
        const d = this.partner?.director;
        if (!d)
            return;
        d.express(e);
        if (e.gesture && e.gesture !== "none")
            d.playGesture(e.gesture);
    }
    setPartnerPhase(phase) { this.partner?.director.setPhase(phase); }
    /** One frame for the partner: follow her to the spot beside her, animate, talk. */
    updatePartner(dt, her) {
        const p = this.partner;
        if (!p)
            return;
        const spot = partnerSpot(her, floorOf(this.roomName).bounds, this.solidRects());
        const step = stepToward(p, spot, dt);
        p.x = step.x;
        p.z = step.z;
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
        const a = this.avatar;
        return {
            director: this.director,
            camera: this.camera,
            mouth: a.mouth ?? null,
            avatar: this.avatar,
            setMouth: (m) => { this.mouthOverride = m; },
            gesture: (g, force = true) => this.director.playGesture(g, { force }),
            idle: (name) => this.director.body.playIdle(name),
            perform: (a) => this.perform(a),
            walker: this.walker,
            sitter: this.sitter,
            sit: (n) => this.sit(n),
            standUp: () => this.standUp(),
            webcam: this.webcam,
            room: this.room,
            THREE,
        };
    }
    /** Dance to music: `clock` says where the beat is; null stops (she eases out). */
    setDance(clock, energy = 1) {
        this.beatClock = clock;
        this.danceTarget = Math.max(0, Math.min(1, energy));
        if (!clock) {
            this.hum = 0;
            this.sing = null;
        }
    }
    get dancing() { return this.danceEnergy > 0.05; }
    setStudy(on) { this.study = on; }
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
    loop = () => {
        this.raf = this.win.requestAnimationFrame(this.loop);
        let dt = this.clock.getDelta();
        if (this.frameCap) {
            // overlay: skip frames above the cap (the screen still refreshes at its own rate)
            this.sinceFrame += dt;
            if (this.sinceFrame < 1 / this.frameCap - 0.004)
                return;
            dt = Math.min(this.sinceFrame, 0.1);
            this.sinceFrame = 0;
        }
        const t = this.clock.elapsedTime;
        const ph = this.photo;
        const adt = ph?.frozen ? 0 : dt; // photo mode pause: her body, steps and hair hold still
        const mouth = this.mouthOverride ?? (ph ? CLOSED : this.mouthSource(dt));
        this.lastMouth = mouth;
        this.lastMouthAt = performance.now();
        const pose = this.director.update(dt, mouth);
        const w = this.walker.update(adt);
        const walk = walkPose(w.phase, Math.min(w.speed / 0.5, 1));
        pose.bones = mergeWalk(pose.bones, walk.bones);
        pose.bounce += walk.bob;
        const sit = this.sitter.update(adt);
        if (sit) {
            w.x = sit.x;
            w.z = sit.z;
        }
        // seated facing away from the webcam side (e.g. the Lonely Starlight couch): shots come round to her front
        const sy = this.sitter.seat?.yaw ?? 0;
        this.webcam.facingYaw = this.sitter.seated && Math.abs(Math.atan2(Math.sin(sy), Math.cos(sy))) > 0.6 ? sy : null;
        if (this.sitter.w > 0 && this.sitter.seat) {
            const a = seatedAngles(this.avatar.legs?.() ?? DEFAULT_LEGS, this.sitter.seat.height);
            pose.bones = mergeSit(pose.bones, this.sitter.w, a);
            pose.bounce += a.drop * this.sitter.w;
            const sw = this.sitter.seat.swivel;
            const chair = sw && this.sitter.state === "sitting_down" ? this.room.group.getObjectByName(sw.name) : null;
            if (chair && sw)
                chair.rotation.y = this.swivelFrom + (sw.yaw - this.swivelFrom) * Math.min(1, this.sitter.w * 1.6);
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
            pose.head.pitch += d.head.pitch;
            pose.head.yaw += d.head.yaw;
            pose.head.roll += d.head.roll;
            pose.bounce += d.bounce;
        }
        if (this.studyW > 0.01) {
            const k = this.studyW;
            pose.head.yaw *= 1 - 0.75 * k;
            pose.head.roll *= 1 - 0.75 * k;
            pose.head.pitch = pose.head.pitch * (1 - 0.6 * k) + 0.1 * k; // eyes on her notes
            pose.bones = mergeDance(pose.bones, { spine: [0.12 * k, 0, 0], chest: [0.08 * k, 0, 0] });
        }
        { // singing her own lyrics: vowel shapes, eased so syllables flow into each other
            const target = this.sing ?? CLOSED;
            const k = 1 - Math.exp(-dt * 22);
            const m = this.singMouth;
            m.open += (target.open * still - m.open) * k;
            m.aa += (target.aa * still - m.aa) * k;
            m.oh += (target.oh * still - m.oh) * k;
            m.ee += (target.ee * still - m.ee) * k;
            if (m.open > 0.02 && pose.mouth.open < 0.05)
                pose.mouth = { ...m };
        }
        if (this.hum * still > 0.01 && pose.mouth.open < 0.05) { // humming along: a small round "mm/oo" mouth
            pose.mouth = { open: 0.1 * this.hum, aa: 0, oh: 0.5 * this.hum, ee: 0 };
        }
        if (ph)
            this.photoPose(ph, pose, dt);
        // duo: she looks over at the partner while they talk (a copy: the director keeps its own pose)
        let shown = pose;
        if (this.partner) {
            this.gaze.lead += (gazeYaw("lead", this.talker, w.x, this.partner.x) - this.gaze.lead) * Math.min(1, dt * 5);
            shown = { ...pose, head: { ...pose.head, yaw: pose.head.yaw + this.gaze.lead } };
        }
        this.mover.position.set(w.x, 0, w.z);
        this.mover.rotation.y = w.yaw;
        this.updatePartner(adt, w); // photo pause freezes the duo partner too
        this.avatar.apply(shown, this.camera);
        this.avatar.update(adt);
        this.mover.updateMatrixWorld();
        this.avatar.focusPoint(this.focus);
        if (ph)
            this.photoCamera(ph, dt, w.x, w.z, w.yaw);
        else if (!this.editing) {
            this.feet.set(w.x, 0, w.z);
            if (this.partner && (this.webcam.shot === "face" || this.webcam.shot === "full_body")) {
                // two people in the shot: aim between them and step back to fit both
                this.partner.avatar.focusPoint(this.partnerFocus);
                const f = duoFraming(this.focus, this.partnerFocus, this.baseFaceDistance);
                this.webcam.faceDistance = f.distance;
                this.focus.set(f.focus.x, f.focus.y, f.focus.z);
                this.feet.set((w.x + this.partner.x) / 2, 0, (w.z + this.partner.z) / 2);
            }
            else
                this.webcam.faceDistance = this.baseFaceDistance;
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
            if (this.camera.fov !== 52) {
                this.camera.fov = 52;
                this.camera.updateProjectionMatrix();
            }
        }
        if (this.pet) {
            const fl = floorOf(this.roomName);
            const bed = this.decor.petBed();
            this.pet.update(dt, { herX: w.x, herZ: w.z, herYaw: w.yaw, herWalking: w.walking, map: fl, rects: this.solidRects(),
                nap: bed ?? fl.nap ?? null, napLabel: bed ? "in its pet bed" : fl.nap ? "on your bed" : "on the floor" });
        }
        this.lightFade.restore();
        this.room.update(t);
        this.lightFade.apply(w.x, w.z); // a lamp right next to her can't light her arm white
        animateDecorations(this.holidayDecor, t);
        if (this.composer)
            this.composer.render(dt);
        else
            this.renderer.render(this.scene, this.camera);
        if (!this.frameCap)
            this.adapt(dt, t);
        else
            this.stats.fps = Math.round(1 / Math.max(dt, 0.001));
    };
    // ---- photo mode (src/photo): pause her, pose, face, orbit camera, high-res capture ----
    photo = null;
    get photoActive() { return !!this.photo; }
    /** Start photo mode: the camera leaves the webcam and orbits her. Returns the starting orbit. */
    enterPhoto() {
        if (this.editing)
            this.stopDecorating();
        const start = { ...(this.webcam.shot === "face" ? SHOT_PRESETS.face : this.webcam.shot === "full_body" || this.webcam.shot === "room" ? SHOT_PRESETS.full : SHOT_PRESETS.half) };
        this.photoPrevShift = this.viewShift;
        this.viewShift = 0;
        this.resize();
        this.photo = { orbit: start, pos: this.camera.position.clone(), aim: this.focus.clone(), roll: 0, frozen: false, snap: null,
            pose: null, lastPose: null, poseW: 0, face: null };
        return start;
    }
    exitPhoto() {
        if (!this.photo)
            return;
        this.photo = null;
        this.viewShift = this.photoPrevShift;
        this.viewShiftY = 0;
        this.resize();
        this.director.express({ emotion: "neutral", intensity: 0, gesture: "none", source: "photo" });
        this.camera.up.set(0, 1, 0);
        this.webcam.snap();
    }
    photoPrevShift = 0;
    /** Centre the picture on a part of the window (CSS px): photo mode keeps her above its panel. */
    setPhotoArea(centerY) {
        const h = this.host.clientHeight || 1;
        this.viewShiftY = this.photo ? (centerY - h / 2) / h : 0;
        this.resize();
    }
    setPhotoOrbit(o) { if (this.photo)
        this.photo.orbit = clampOrbit(o); }
    setPhotoFrozen(on) { if (this.photo) {
        this.photo.frozen = on;
        if (!on)
            this.photo.snap = null;
    } }
    /** A held pose from PHOTO_POSES (null = whatever she's doing). */
    setPhotoPose(name) {
        if (!this.photo)
            return;
        this.photo.pose = name && PHOTO_POSES[name] ? name : null;
        if (this.photo.pose)
            this.photo.lastPose = this.photo.pose;
    }
    setPhotoFace(e) {
        if (!this.photo)
            return;
        this.photo.face = e;
        this.director.express({ emotion: e ?? "neutral", intensity: e ? 1 : 0, gesture: "none", source: "photo" });
    }
    photoPose(ph, pose, dt) {
        if (ph.face)
            this.director.express({ emotion: ph.face, intensity: 1, gesture: "none", source: "photo" });
        if (ph.frozen) {
            if (!ph.snap)
                ph.snap = { bones: { ...pose.bones }, head: { ...pose.head }, spine: { ...pose.spine }, lean: pose.lean, breath: pose.breath, bounce: pose.bounce, gaze: { ...pose.gaze } };
            const sn = ph.snap;
            pose.bones = { ...sn.bones };
            Object.assign(pose.head, sn.head);
            Object.assign(pose.spine, sn.spine);
            pose.lean = sn.lean;
            pose.breath = sn.breath;
            pose.bounce = sn.bounce;
            Object.assign(pose.gaze, sn.gaze);
        }
        ph.poseW += ((ph.pose ? 1 : 0) - ph.poseW) * (1 - Math.exp(-dt * 7));
        const held = ph.lastPose ? PHOTO_POSES[ph.lastPose] : null;
        if (held && ph.poseW > 0.001) {
            const k = ph.poseW;
            const bones = { ...pose.bones };
            for (const [name, v] of Object.entries(held.bones)) {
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
        if (ph.face || ph.pose) {
            pose.gaze.x = 0;
            pose.gaze.y = 0;
        }
    }
    photoCamera(ph, dt, x, z, facing) {
        const { pos, aim } = orbitCamera(ph.orbit, { x, z }, this.focus.y, facing);
        const k = 1 - Math.exp(-dt * 10);
        ph.pos.lerp(this.tmpV.set(pos.x, pos.y, pos.z), k);
        ph.aim.lerp(this.tmpV.set(aim.x, aim.y, aim.z), k);
        ph.roll += (ph.orbit.roll - ph.roll) * k;
        this.camera.position.copy(ph.pos);
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(ph.aim);
        if (ph.roll)
            this.camera.rotateZ(ph.roll);
        if (this.camera.fov !== PHOTO_FOV) {
            this.camera.fov = PHOTO_FOV;
            this.camera.updateProjectionMatrix();
        }
    }
    tmpV = new THREE.Vector3();
    /**
     * Render one picture at outW x outH showing `crop` (CSS pixels of the visible view), whatever
     * the window size: the renderer is resized just for this frame and put back before the
     * browser paints. Returns a 2D canvas copy (the WebGL buffer is cleared after the frame).
     */
    capturePhoto(outW, outH, crop) {
        const vw = this.host.clientWidth || 1, vh = this.host.clientHeight || 1;
        if (this.photo) { // snap the camera to where it's heading so the shot matches the preview
            const ph = this.photo;
            const w = this.walker.state;
            const { pos, aim } = orbitCamera(ph.orbit, { x: w.x, z: w.z }, this.focus.y, w.yaw);
            ph.pos.set(pos.x, pos.y, pos.z);
            ph.aim.set(aim.x, aim.y, aim.z);
            ph.roll = ph.orbit.roll;
            this.camera.position.copy(ph.pos);
            this.camera.up.set(0, 1, 0);
            this.camera.lookAt(ph.aim);
            if (ph.roll)
                this.camera.rotateZ(ph.roll);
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
            }
            else
                this.renderer.render(this.scene, this.camera);
            const g = out.getContext("2d");
            if (!g)
                throw new Error("2D canvas unavailable");
            g.drawImage(this.renderer.domElement, 0, 0, outW, outH);
        }
        finally {
            this.renderer.setPixelRatio(this.pixelRatio);
            this.resize();
        }
        return out;
    }
    /** Drop resolution if the GPU can't keep up (integrated graphics). */
    adapt(dt, t) {
        this.frameMs = this.frameMs * 0.95 + dt * 1000 * 0.05;
        this.stats.fps = Math.round(1000 / this.frameMs);
        this.stats.pixelRatio = this.pixelRatio;
        if (t - this.lastAdapt < 3)
            return;
        this.lastAdapt = t;
        let next = this.pixelRatio;
        if (this.frameMs > 30 && this.pixelRatio > 0.6)
            next = Math.max(0.6, this.pixelRatio - 0.25);
        else if (this.frameMs < 14 && this.pixelRatio < Math.min(window.devicePixelRatio || 1, 1.5))
            next = this.pixelRatio + 0.25;
        // "high" still too slow at the lowest resolution: drop to "low" for this session
        if (this.autoQuality && this.quality === "high" && this.frameMs > 40 && this.pixelRatio <= 0.6) {
            if (++this.slowChecks >= 2) {
                this.stats.autoLowered = true;
                this.setQuality("low", false);
                return;
            }
        }
        else
            this.slowChecks = 0;
        if (next !== this.pixelRatio) {
            this.pixelRatio = next;
            this.renderer.setPixelRatio(next);
            this.resize();
        }
    }
    // ---- room graphics quality ----------------------------------------------
    get roomQuality() { return this.quality; }
    /** Switch room graphics (rebuilds the room). `remember` saves it for next launch. */
    setQuality(q, remember = true) {
        if (remember)
            try {
                localStorage.setItem(QUALITY_KEY, q);
            }
            catch { /* private mode */ }
        if (q === this.quality)
            return;
        this.quality = q;
        void this.setRoom(this.roomName, false);
    }
    get currentRoom() { return this.roomName; }
    /** Birthday/holiday props (closed set, from /api/life). Re-laid out when the room changes. */
    holidayDecor = null;
    decorKinds = [];
    storyProps = [];
    /** Holiday decorations plus the things she added herself (story events: guitar, easel...). */
    setDecorations(kinds, storyProps = this.storyProps, force = false) {
        const key = kinds.join(",") + "|" + storyProps.join(",");
        if (!force && this.holidayDecor && key === this.decorKinds.join(",") + "|" + this.storyProps.join(",") && this.holidayDecor.userData.room === this.roomName)
            return;
        this.decorKinds = [...kinds];
        this.storyProps = [...storyProps];
        if (this.holidayDecor) {
            this.scene.remove(this.holidayDecor);
            disposeDecorations(this.holidayDecor);
            this.holidayDecor = null;
        }
        if (!kinds.length && !storyProps.length)
            return;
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
    async setRoom(name, remember = true) {
        const token = ++this.roomToken;
        if (this.visit) {
            this.visit = null;
            this.onVisit(null);
        }
        let next;
        try {
            next = name === BUILTIN_ROOM ? buildRoom(this.quality)
                : BUILTIN_ROOMS[name] ? BUILTIN_ROOMS[name].build(this.quality)
                    : await loadCustomRoom(name, this.quality);
        }
        catch (err) {
            console.warn("room failed to load", name, err);
            if (name !== BUILTIN_ROOM && token === this.roomToken)
                return this.setRoom(BUILTIN_ROOM, remember);
            return false;
        }
        if (token !== this.roomToken) {
            disposeTree(next.group);
            return false;
        }
        if (remember)
            try {
                localStorage.setItem(ROOM_KEY, name);
            }
            catch { /* private mode */ }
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
        if (this.pet)
            this.pet.placeIn(floorOf(name), this.solidRects());
        this.onScene({ location: "center", walking: false, room: name, places: placesOf(spots),
            seats: seatsOf(this.seats), standing: true, decor: this.decor.items.map((i) => i.kind) });
        if (PLACES.includes(this.webcam.shot))
            this.setShot("face");
        this.scene.add(next.group);
        this.scene.background.set(next.background ?? 0x1a0f2e);
        const fog = this.scene.fog;
        fog.color.set(next.fog?.color ?? 0x1a0f2e);
        fog.near = next.fog?.near ?? 4.5;
        fog.far = next.fog?.far ?? 9;
        if (this.decorKinds.length || this.storyProps.length)
            this.setDecorations(this.decorKinds, this.storyProps);
        this.applyQuality();
        return true;
    }
    applyQuality() {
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
        }
        else {
            this.scene.environment = null;
        }
        // every material changed: recompile with/without shadows
        this.scene.traverse((o) => {
            const m = o.material;
            for (const mat of Array.isArray(m) ? m : m ? [m] : [])
                mat.needsUpdate = true;
        });
        this.castAvatarShadow();
    }
    castAvatarShadow() {
        const hi = this.quality === "high";
        this.avatar?.root.traverse((o) => { if (o.isMesh)
            o.castShadow = hi; });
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
