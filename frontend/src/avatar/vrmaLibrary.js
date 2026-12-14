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
import { createVRMAnimationClip, VRMAnimationLoaderPlugin } from "@pixiv/three-vrm-animation";
const FADE = 0.35; // seconds
/** Names (without .vrma) of the files the backend serves, fetched once. */
let listing = null;
export function vrmaNames() {
    listing ??= fetch("/api/animations").then((r) => (r.ok ? r.json() : { animations: [] }))
        .then((j) => new Set(j.animations)).catch(() => new Set());
    return listing;
}
export class VrmaPlayer {
    vrm;
    mixer;
    clips = new Map();
    action = null;
    t = 0;
    dur = 0;
    nodes = [];
    saved = [];
    savedHips = new THREE.Vector3();
    hips;
    hipsRest = new THREE.Vector3();
    names = new Set();
    /** Name of the file clip playing now (null = procedural body). */
    playing = null;
    constructor(vrm) {
        this.vrm = vrm;
        this.mixer = new THREE.AnimationMixer(vrm.scene);
        this.hips = vrm.humanoid.getNormalizedBoneNode("hips");
        if (this.hips)
            this.hipsRest.copy(this.hips.position);
        void vrmaNames().then((n) => { this.names = n; });
    }
    has(name) { return this.names.has(name); }
    load(name) {
        if (!this.clips.has(name)) {
            const loader = new GLTFLoader();
            loader.register((p) => new VRMAnimationLoaderPlugin(p));
            this.clips.set(name, loader.loadAsync(`/animations/${encodeURIComponent(name)}.vrma`).then((g) => {
                const anim = g.userData.vrmAnimations?.[0];
                return anim ? createVRMAnimationClip(anim, this.vrm) : null;
            }).catch((e) => { console.warn("[nami] .vrma failed to load", name, e); return null; }));
        }
        return this.clips.get(name);
    }
    /** Start a file move if there is one. Returns false when the procedural move should play. */
    play(name) {
        if (!this.has(name))
            return false;
        void this.load(name).then((clip) => {
            if (!clip)
                return;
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
            this.vrm.scene.traverse((o) => { if (names.has(o.name))
                this.nodes.push(o); });
            this.saved = this.nodes.map(() => new THREE.Quaternion());
        });
        return true;
    }
    stop() {
        this.action?.stop();
        this.action = null;
        this.playing = null;
        // normalized bones rest at identity; the procedural pose sets the ones it drives next frame
        for (const n of this.nodes)
            n.quaternion.identity();
        this.nodes = [];
        this.hips?.position.copy(this.hipsRest);
    }
    /** Call after the procedural pose is applied and before vrm.update(). */
    update(dt) {
        if (!this.action)
            return;
        this.t += dt;
        if (this.t >= this.dur) {
            this.stop();
            return;
        }
        const w = Math.min(1, this.t / FADE, (this.dur - this.t) / FADE);
        this.nodes.forEach((n, i) => this.saved[i].copy(n.quaternion));
        if (this.hips)
            this.savedHips.copy(this.hips.position);
        this.mixer.update(dt);
        if (w < 1) {
            this.nodes.forEach((n, i) => n.quaternion.copy(this.saved[i].slerp(n.quaternion, w)));
            if (this.hips)
                this.hips.position.lerpVectors(this.savedHips, this.hips.position, w);
        }
    }
    dispose() {
        this.stop();
        this.mixer.stopAllAction();
        this.mixer.uncacheRoot(this.vrm.scene);
    }
}
