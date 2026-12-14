/**
 * Her pet (feature 15): a small cat or robot that lives in the room. It wanders,
 * naps (on the bed, or in a pet bed if one is placed), follows her when she
 * walks around, and comes over to be petted. Low-poly primitives with Lambert
 * materials, a few dozen triangles per part: cheap on integrated graphics.
 *
 * Pets never get hungry, sick or sad, and nothing happens to them while the app
 * is closed: no care mechanics that turn into guilt (docs/DECISIONS.md).
 */
import * as THREE from "three";
import { inside, lineClear, randomFreePoint } from "./floor";
import { yawToward } from "./locomotion";
export const PET_KINDS = [
    { id: "cat", name: "Cat", emoji: "🐱", colors: [
            { id: "orange", name: "Orange tabby", hex: "#e8964a" }, { id: "black", name: "Black", hex: "#2b2730" },
            { id: "white", name: "White", hex: "#f2eef5" }, { id: "grey", name: "Grey", hex: "#8d8a99" },
        ] },
    { id: "robot", name: "Little robot", emoji: "🤖", colors: [
            { id: "lilac", name: "Lilac", hex: "#b9a8ff" }, { id: "mint", name: "Mint", hex: "#8ff0d0" },
            { id: "pink", name: "Pink", hex: "#ff9de6" },
        ] },
];
const KEY = "nami.pet";
export function savedPet() {
    try {
        const v = JSON.parse(localStorage.getItem(KEY) || "null");
        if (v === false)
            return null;
        if (v && (v.kind === "cat" || v.kind === "robot") && typeof v.name === "string")
            return { kind: v.kind, name: cleanPetName(v.name), color: String(v.color ?? "") };
    }
    catch { /* nothing saved */ }
    return { kind: "cat", name: "Mochi", color: "orange" }; // the free starter pet
}
export function savePet(p) {
    try {
        localStorage.setItem(KEY, JSON.stringify(p ?? false));
    }
    catch { /* private mode */ }
}
/** Names are shown to Nami: letters, numbers, spaces, - and ' only, max 20 characters. */
export function cleanPetName(s) {
    return s.replace(/[^\p{L}\p{N} '\-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 20) || "Mochi";
}
const lam = (c) => new THREE.MeshLambertMaterial({ color: c });
/** What the pet's doing, in words for her prompt. */
export function petDoing(state, onBed, napSpot) {
    switch (state) {
        case "nap": return `napping ${napSpot}`;
        case "follow": return "following you around";
        case "come": return "trotting over to you";
        case "petted": return "being petted by you";
        case "wander": return "exploring the room";
        default: return onBed ? "sitting on the bed" : "sitting nearby, watching you";
    }
}
export class Pet {
    cfg;
    rng;
    group = new THREE.Group();
    body = new THREE.Group();
    legs = [];
    tail = [];
    eyes = [];
    antennaTip = null;
    hearts;
    zzz;
    x = 0.6;
    z = 0.5;
    y = 0;
    yaw = 0;
    state = "idle";
    timer = 2;
    target = null;
    hop = null;
    phase = 0;
    speed = 0;
    t = 0;
    arrive = null;
    lastDoing = "";
    /** Called when what it's doing changes (reported to the backend for her prompt). */
    onDoing = () => { };
    constructor(cfg, rng = Math.random) {
        this.cfg = cfg;
        this.rng = rng;
        const color = PET_KINDS.find((k) => k.id === cfg.kind)?.colors.find((c) => c.id === cfg.color)?.hex
            ?? PET_KINDS.find((k) => k.id === cfg.kind).colors[0].hex;
        if (cfg.kind === "cat")
            this.buildCat(color);
        else
            this.buildRobot(color);
        this.group.add(this.body);
        this.hearts = textSprite("♥", "#ff5fa8");
        this.zzz = textSprite("z z", "#c7b8ff");
        this.group.add(this.hearts, this.zzz);
        this.hearts.visible = this.zzz.visible = false;
        this.group.name = `pet:${cfg.kind}`;
        this.group.traverse((o) => { o.castShadow = false; });
    }
    buildCat(hex) {
        const fur = lam(hex), pink = lam(0xffb3c8), dark = new THREE.MeshBasicMaterial({ color: 0x15101c });
        const S = (r) => new THREE.SphereGeometry(r, 12, 8);
        const add = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1, parent = this.body) => {
            const mesh = new THREE.Mesh(geo, m);
            mesh.position.set(x, y, z);
            mesh.scale.set(sx, sy, sz);
            parent.add(mesh);
            return mesh;
        };
        add(S(0.1), fur, 0, 0.14, 0, 0.85, 0.8, 1.5); // body
        const head = new THREE.Group();
        head.position.set(0, 0.22, 0.15);
        this.body.add(head);
        add(S(0.075), fur, 0, 0, 0, 1.1, 0.95, 1, head);
        for (const s of [-1, 1]) {
            const ear = add(new THREE.ConeGeometry(0.03, 0.06, 4), fur, s * 0.045, 0.07, -0.005, 1, 1, 0.6, head);
            ear.rotation.z = -s * 0.25;
            add(new THREE.ConeGeometry(0.018, 0.035, 4), pink, s * 0.045, 0.066, 0.006, 1, 1, 0.4, head).rotation.z = -s * 0.25;
            this.eyes.push(add(S(0.013), dark, s * 0.03, 0.012, 0.068, 1, 1.2, 0.6, head));
        }
        add(S(0.01), pink, 0, -0.012, 0.078, 1.2, 0.8, 0.8, head);
        for (const [x, z] of [[-0.05, 0.1], [0.05, 0.1], [-0.05, -0.1], [0.05, -0.1]]) {
            const leg = new THREE.Group();
            leg.position.set(x, 0.1, z);
            this.body.add(leg);
            add(new THREE.CylinderGeometry(0.018, 0.016, 0.1, 6), fur, 0, -0.05, 0, 1, 1, 1, leg);
            this.legs.push(leg);
        }
        let parent = this.body, y = 0.16, z = -0.15;
        for (let i = 0; i < 4; i++) {
            const seg = new THREE.Group();
            seg.position.set(0, y, z);
            parent.add(seg);
            add(new THREE.CylinderGeometry(0.014, 0.016, 0.07, 6), fur, 0, 0.03, 0, 1, 1, 1, seg).rotation.x = -0.2;
            this.tail.push(seg);
            parent = seg;
            y = 0.065;
            z = -0.01;
        }
        this.tail[0].rotation.x = -0.9;
    }
    buildRobot(hex) {
        const shell = lam(hex), dark = lam(0x2a2433), screen = new THREE.MeshBasicMaterial({ color: 0x120c24 });
        const eye = new THREE.MeshBasicMaterial({ color: 0x7df9ff });
        const add = (geo, m, x, y, z, parent = this.body) => {
            const mesh = new THREE.Mesh(geo, m);
            mesh.position.set(x, y, z);
            parent.add(mesh);
            return mesh;
        };
        add(new THREE.SphereGeometry(0.11, 14, 10), shell, 0, 0.2, 0).scale.set(1, 0.85, 1);
        add(new THREE.CylinderGeometry(0.06, 0.08, 0.05, 12), dark, 0, 0.1, 0);
        const face = add(new THREE.CircleGeometry(0.07, 18), screen, 0, 0.22, 0.1);
        face.rotation.x = -0.1;
        for (const s of [-1, 1])
            this.eyes.push(add(new THREE.BoxGeometry(0.022, 0.03, 0.005), eye, s * 0.028, 0.225, 0.104));
        add(new THREE.CylinderGeometry(0.005, 0.005, 0.08, 6), dark, 0, 0.33, 0);
        this.antennaTip = new THREE.MeshBasicMaterial({ color: 0xff5fa8 });
        add(new THREE.SphereGeometry(0.018, 8, 6), this.antennaTip, 0, 0.375, 0);
        for (const s of [-1, 1]) {
            const arm = new THREE.Group();
            arm.position.set(s * 0.11, 0.2, 0);
            this.body.add(arm);
            add(new THREE.SphereGeometry(0.025, 8, 6), shell, 0, -0.03, 0, arm).scale.set(0.8, 1.4, 0.8);
            this.legs.push(arm);
        }
    }
    get pos() { return [this.x, this.z]; }
    get name() { return this.cfg.name; }
    /** Put it somewhere free when the room changes. */
    placeIn(map, rects) {
        const p = randomFreePoint([0, 0], map, rects, this.rng) ?? [0.5, 0.6];
        this.x = p[0];
        this.z = p[1];
        this.y = 0;
        this.state = "idle";
        this.timer = 2;
        this.target = null;
        this.hop = null;
        this.arrive?.(false);
        this.arrive = null;
    }
    /** Come over to (x, z) (e.g. in front of her to be petted). Resolves on arrival. */
    comeTo(x, z) {
        this.arrive?.(false);
        if (this.y > 0.05)
            this.hopDown();
        this.state = "come";
        this.target = [x, z];
        return new Promise((res) => { this.arrive = res; });
    }
    /** She's petting it: hearts, happy wiggle, then it settles down. */
    petted(seconds = 3.2) {
        this.state = "petted";
        this.timer = seconds;
        this.target = null;
    }
    hopDown() {
        const from = new THREE.Vector3(this.x, this.y, this.z);
        const dx = -Math.sign(this.x || 1) * 0.55;
        this.hop = { from, to: new THREE.Vector3(this.x + dx, 0, this.z + 0.2), t: 0 };
    }
    pickNext(ctx) {
        const r = this.rng();
        const solid = ctx.rects;
        if (r < 0.3 && ctx.nap) {
            this.state = "nap";
            const [nx, ny, nz] = ctx.nap;
            if (ny > 0.05) {
                // up on the bed: walk to the floor beside it, then hop up
                const fx = nx - Math.sign(nx || 1) * 0.65, fz = nz + 0.35;
                this.target = [fx, fz];
            }
            else
                this.target = [nx, nz];
            this.timer = 25 + this.rng() * 30;
            return;
        }
        if (r < 0.55) { // go sit near her
            const a = this.rng() * Math.PI * 2;
            const p = [ctx.herX + Math.cos(a) * 0.6, ctx.herZ + Math.abs(Math.sin(a)) * 0.5 + 0.2];
            if (inside(p[0], p[1], ctx.map.bounds) && !solid.some((x) => inside(p[0], p[1], x, 0.1))) {
                this.state = "wander";
                this.target = p;
                this.timer = 4 + this.rng() * 5;
                return;
            }
        }
        const p = randomFreePoint([this.x, this.z], ctx.map, solid, this.rng);
        this.state = p ? "wander" : "idle";
        this.target = p;
        this.timer = 3 + this.rng() * 6;
    }
    update(dt, ctx) {
        this.t += dt;
        dt = Math.min(dt, 0.1);
        // she walks around: it tags along (unless napping)
        if (ctx.herWalking && this.state !== "nap" && this.state !== "come" && this.state !== "petted") {
            this.state = "follow";
            if (this.y > 0.05 && !this.hop)
                this.hopDown();
        }
        if (this.state === "follow") {
            const bx = ctx.herX - Math.sin(ctx.herYaw) * 0.55 + Math.cos(ctx.herYaw) * 0.25;
            const bz = ctx.herZ - Math.cos(ctx.herYaw) * 0.55 - Math.sin(ctx.herYaw) * 0.25;
            this.target = [bx, bz];
            if (!ctx.herWalking && Math.hypot(this.x - bx, this.z - bz) < 0.15) {
                this.state = "idle";
                this.timer = 3 + this.rng() * 4;
            }
        }
        let moving = false;
        if (this.hop) {
            const h = this.hop;
            h.t = Math.min(1, h.t + dt / 0.55);
            const p = new THREE.Vector3().lerpVectors(h.from, h.to, h.t);
            p.y += Math.sin(h.t * Math.PI) * 0.35;
            this.x = p.x;
            this.y = p.y;
            this.z = p.z;
            this.yaw = turn(this.yaw, yawToward(h.from.x, h.from.z, h.to.x, h.to.z), dt * 8);
            if (h.t >= 1)
                this.hop = null;
        }
        else if (this.target && this.state !== "petted") {
            const [tx, tz] = this.target;
            const d = Math.hypot(tx - this.x, tz - this.z);
            const want = yawToward(this.x, this.z, tx, tz);
            this.yaw = turn(this.yaw, want, dt * 5);
            const maxSpeed = this.state === "follow" ? 0.85 : this.state === "come" ? 0.7 : 0.42;
            const aligned = Math.abs(angDiff(this.yaw, want)) < 0.9;
            this.speed += ((aligned && d > 0.04 ? Math.min(maxSpeed, d * 2 + 0.1) : 0) - this.speed) * Math.min(1, dt * 4);
            if (d > 0.03) {
                const step = Math.min(d, this.speed * dt);
                this.x += ((tx - this.x) / d) * step;
                this.z += ((tz - this.z) / d) * step;
                moving = this.speed > 0.05;
            }
            else {
                this.target = null;
                this.speed = 0;
                if (this.state === "come") {
                    this.state = "idle";
                    this.timer = 6;
                    this.arrive?.(true);
                    this.arrive = null;
                }
                else if (this.state === "nap" && ctx.nap && ctx.nap[1] > 0.05 && this.y < 0.05) {
                    this.hop = { from: new THREE.Vector3(this.x, 0, this.z), to: new THREE.Vector3(...ctx.nap), t: 0 };
                }
            }
        }
        else {
            this.speed = 0;
            if (this.state !== "nap" && this.state !== "petted") {
                // idle: face her now and then
                this.yaw = turn(this.yaw, yawToward(this.x, this.z, ctx.herX, ctx.herZ), dt * 1.2);
            }
            this.timer -= dt;
            if (this.timer <= 0) {
                if (this.state === "nap" && this.y > 0.05)
                    this.hopDown();
                if (this.state === "petted") {
                    this.state = "idle";
                    this.timer = 4;
                }
                else
                    this.pickNext(ctx);
            }
        }
        // stay out of the furniture if something got placed on top of it
        if (!this.hop && this.y < 0.05 && this.state !== "follow" && ctx.rects.some((r) => inside(this.x, this.z, r, 0.02)) && !this.target) {
            const p = randomFreePoint([this.x, this.z], ctx.map, ctx.rects, this.rng);
            if (p && lineClear([this.x, this.z], p, [])) {
                this.target = p;
                this.state = "wander";
            }
        }
        this.animate(dt, moving, ctx);
        const doing = petDoing(this.state, this.y > 0.3, ctx.napLabel);
        if (doing !== this.lastDoing && !(this.state === "nap" && this.target)) {
            this.lastDoing = doing;
            this.onDoing(doing);
        }
    }
    animate(dt, moving, ctx) {
        this.phase += dt * (moving ? this.speed * 22 : 0);
        const napping = this.state === "nap" && !this.target && !this.hop;
        const t = this.t;
        this.group.position.set(this.x, this.y, this.z);
        this.group.rotation.y = this.yaw;
        if (this.cfg.kind === "cat") {
            this.legs.forEach((l, i) => { l.rotation.x = moving ? Math.sin(this.phase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.6 : 0; l.visible = !napping; });
            // curl up to nap, breathe slowly
            const lie = napping ? 1 : 0;
            this.body.position.y += ((napping ? -0.09 : 0) - this.body.position.y) * Math.min(1, dt * 4);
            this.body.scale.set(1 + lie * 0.08, 1 + (napping ? 0.04 * Math.sin(t * 1.8) : 0), 1 - lie * 0.15);
            this.tail.forEach((s, i) => {
                s.rotation.y = napping ? 0.5 : Math.sin(t * (this.state === "petted" ? 6 : 2) + i * 0.6) * (0.15 + i * 0.08);
                if (i > 0)
                    s.rotation.x = napping ? 0.3 : -0.2;
            });
            this.tail[0].rotation.x = napping ? -1.5 : -0.9;
            const blink = napping ? 0.15 : (t % 4.3 < 0.12 ? 0.2 : 1);
            this.eyes.forEach((e) => { e.scale.y = 1.2 * blink; });
        }
        else {
            const hover = napping ? 0.0 : 0.03 + Math.sin(t * 2.2) * 0.015;
            this.body.position.y += (hover - this.body.position.y) * Math.min(1, dt * 4);
            this.body.rotation.x = moving ? 0.18 : 0;
            this.legs.forEach((a, i) => { a.rotation.z = (i ? -1 : 1) * (this.state === "petted" ? 0.6 + Math.sin(t * 10) * 0.3 : 0.1 + Math.sin(t * 1.5) * 0.05); });
            const blink = napping ? 0.15 : (t % 3.7 < 0.1 ? 0.2 : 1);
            this.eyes.forEach((e) => { e.scale.y = blink; });
            if (this.antennaTip)
                this.antennaTip.color.setHSL(napping ? 0.2 : 0.9, 1, napping ? 0.4 + 0.2 * Math.sin(t) : 0.65);
        }
        this.hearts.visible = this.state === "petted";
        if (this.hearts.visible) {
            const u = (t * 0.7) % 1;
            this.hearts.position.set(0, 0.38 + u * 0.25, 0.05);
            this.hearts.material.opacity = 1 - u;
        }
        this.zzz.visible = napping;
        if (napping) {
            const u = (t * 0.4) % 1;
            this.zzz.position.set(0.08, 0.25 + u * 0.2, 0);
            this.zzz.material.opacity = Math.sin(u * Math.PI);
        }
        void ctx;
    }
    dispose() {
        this.arrive?.(false);
        this.group.traverse((o) => {
            const m = o;
            m.geometry?.dispose?.();
            const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
            for (const x of mats) {
                x.map?.dispose();
                x.dispose();
            }
        });
    }
}
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
function turn(from, to, maxStep) {
    const d = angDiff(from, to);
    return from + Math.sign(d) * Math.min(Math.abs(d), maxStep);
}
function textSprite(text, color) {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 32;
    const g = c.getContext("2d");
    g.font = "bold 24px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = color;
    g.fillText(text, 32, 17);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    s.scale.set(0.16, 0.08, 1);
    return s;
}
