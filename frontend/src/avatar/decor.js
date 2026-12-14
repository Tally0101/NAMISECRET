/**
 * Room decorating (feature 12): a catalogue of small low-poly furniture and the
 * layer that places them in the current room. Every item is built from a few
 * primitives with cheap Lambert materials (no textures, no shadows), so a full
 * room of decorations stays light on integrated graphics.
 *
 * Layouts are saved per room by the backend (data/decor.json, validated there:
 * backend/nami/decor.py keeps the same item ids). Some items are things she
 * uses: she can sit on a beanbag or floor cushion, and her pet naps in a pet bed.
 */
import * as THREE from "three";
import { canPlace, footprint } from "./floor";
export const DECOR = [
    { id: "beanbag", name: "Beanbag", w: 0.7, d: 0.7, seat: 0.3, tier: "free", emoji: "🫘" },
    { id: "cushion", name: "Floor cushion", w: 0.55, d: 0.55, seat: 0.2, tier: "free", emoji: "🟣" },
    { id: "plant", name: "Potted plant", w: 0.4, d: 0.4, tier: "free", emoji: "🪴" },
    { id: "floor_lamp", name: "Floor lamp", w: 0.35, d: 0.35, tier: "free", emoji: "💡" },
    { id: "rug", name: "Star rug", w: 1.2, d: 0.8, flat: true, tier: "free", emoji: "⭐" },
    { id: "plush_bear", name: "Big plush bear", w: 0.45, d: 0.4, tier: "free", emoji: "🧸" },
    { id: "side_table", name: "Side table", w: 0.45, d: 0.45, tier: "free", emoji: "☕" },
    { id: "bookshelf", name: "Bookshelf", w: 0.8, d: 0.3, tier: "earned", emoji: "📚" },
    { id: "wardrobe", name: "Wardrobe", w: 0.9, d: 0.5, tier: "free", emoji: "🚪" },
    { id: "pet_bed", name: "Pet bed", w: 0.55, d: 0.45, tier: "free", emoji: "🐾" },
    { id: "mini_arcade", name: "Mini arcade cabinet", w: 0.6, d: 0.55, tier: "earned", emoji: "🕹" },
    { id: "holiday_tree", name: "Holiday tree", w: 0.7, d: 0.7, tier: "seasonal", emoji: "🎄" },
    // invite gift (idea 6): you have it once a friend you invited joins (or you joined with an invite)
    { id: "friend_poster", name: "Best friends poster", w: 0.6, d: 0.45, tier: "gift", emoji: "🖼" },
];
/** Items you only have once earned (everything else is free). Same list as REWARDS in backend/nami/rooms.py. */
export const GIFT_ITEMS = new Set(DECOR.filter((d) => d.tier === "gift").map((d) => d.id));
export const decorDef = (id) => DECOR.find((d) => d.id === id);
// ---- builders ------------------------------------------------------------------
const lam = (c) => new THREE.MeshLambertMaterial({ color: c });
const glowMat = (c) => new THREE.MeshBasicMaterial({ color: c });
function part(g, geo, m, x, y, z, sx = 1, sy = 1, sz = 1) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    g.add(mesh);
    return mesh;
}
/** Build the 3D model of an item (origin on the floor at its centre, front facing +Z). */
export function buildDecor(kind) {
    const g = new THREE.Group();
    const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const C = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s);
    const S = (r) => new THREE.SphereGeometry(r, 12, 8);
    switch (kind) {
        case "beanbag":
            part(g, S(0.36), lam(0xff7ad9), 0, 0.2, 0, 1, 0.58, 1);
            part(g, S(0.3), lam(0xff8fe0), 0, 0.32, -0.12, 1, 0.75, 0.6);
            break;
        case "cushion":
            part(g, C(0.27, 0.27, 0.14, 16), lam(0x8a5cff), 0, 0.07, 0);
            part(g, S(0.05), lam(0xffd1f3), 0, 0.15, 0, 1, 0.4, 1);
            break;
        case "plant": {
            part(g, C(0.15, 0.11, 0.26), lam(0xe9e2f5), 0, 0.13, 0);
            part(g, C(0.14, 0.14, 0.02), lam(0x3a2616), 0, 0.26, 0);
            const leaf = lam(0x3fbf6a), leaf2 = lam(0x2e9a52);
            for (let i = 0; i < 7; i++) {
                const a = (i / 7) * Math.PI * 2, r = 0.12 + (i % 2) * 0.05;
                const m = part(g, S(0.1), i % 2 ? leaf : leaf2, Math.cos(a) * r, 0.42 + (i % 3) * 0.1, Math.sin(a) * r, 0.5, 1.4, 0.9);
                m.rotation.set(Math.sin(a) * 0.5, a, Math.cos(a) * 0.5);
            }
            part(g, C(0.01, 0.015, 0.3, 6), leaf2, 0, 0.4, 0);
            break;
        }
        case "floor_lamp":
            part(g, C(0.13, 0.15, 0.03), lam(0x2a2433), 0, 0.015, 0);
            part(g, C(0.012, 0.012, 1.35, 8), lam(0x2a2433), 0, 0.69, 0);
            part(g, C(0.12, 0.17, 0.2, 16), glowMat(0xffd9a8), 0, 1.42, 0);
            break;
        case "rug": {
            const rug = part(g, new THREE.CircleGeometry(0.5, 5), lam(0xffd36e), 0, 0.006, 0, 1.15, 1, 0.75);
            rug.rotation.x = -Math.PI / 2;
            const inner = part(g, new THREE.CircleGeometry(0.32, 5), lam(0xff8a3d), 0, 0.008, 0, 1.15, 1, 0.75);
            inner.rotation.x = -Math.PI / 2;
            break;
        }
        case "plush_bear": {
            const fur = lam(0xc89566), light = lam(0xf1d6b4);
            part(g, S(0.17), fur, 0, 0.17, 0, 1, 1.05, 0.9);
            part(g, S(0.12), fur, 0, 0.4, 0.02);
            for (const s of [-1, 1]) {
                part(g, S(0.045), fur, s * 0.1, 0.5, 0.01);
                part(g, S(0.06), fur, s * 0.15, 0.06, 0.1, 1, 0.8, 1.3);
                part(g, S(0.05), fur, s * 0.17, 0.24, 0.05, 0.8, 1.4, 0.8);
                part(g, S(0.012), glowMat(0x1a1018), s * 0.04, 0.43, 0.115);
            }
            part(g, S(0.045), light, 0, 0.38, 0.1, 1, 0.8, 0.7);
            part(g, S(0.09), light, 0, 0.18, 0.12, 1, 1.1, 0.5);
            break;
        }
        case "side_table":
            part(g, C(0.22, 0.22, 0.03, 16), lam(0xf2ecfa), 0, 0.5, 0);
            part(g, C(0.02, 0.02, 0.49, 8), lam(0x2a2433), 0, 0.25, 0);
            part(g, C(0.14, 0.16, 0.02, 16), lam(0x2a2433), 0, 0.01, 0);
            part(g, C(0.035, 0.03, 0.08, 10), lam(0xff7ad9), 0.06, 0.555, 0.03);
            break;
        case "bookshelf": {
            const wood = lam(0x5a3d6e);
            part(g, B(0.8, 0.02, 0.3), wood, 0, 0.01, 0);
            for (const y of [0.4, 0.8, 1.2])
                part(g, B(0.8, 0.02, 0.3), wood, 0, y, 0);
            for (const s of [-1, 1])
                part(g, B(0.02, 1.2, 0.3), wood, s * 0.39, 0.6, 0);
            part(g, B(0.8, 1.2, 0.01), lam(0x3c2850), 0, 0.6, -0.145);
            const cols = [0xff7ad9, 0x7df9ff, 0xffd36e, 0x8a5cff, 0x4dff9c, 0xff8a3d];
            for (let shelf = 0; shelf < 3; shelf++) {
                let x = -0.35;
                for (let i = 0; x < 0.3; i++) {
                    const w = 0.035 + ((i * 7 + shelf * 3) % 4) * 0.01, h = 0.24 + ((i * 5 + shelf) % 3) * 0.04;
                    part(g, B(w, h, 0.2), lam(cols[(i + shelf * 2) % cols.length]), x + w / 2, shelf * 0.4 + 0.02 + h / 2, 0.02);
                    x += w + 0.005;
                }
            }
            break;
        }
        case "wardrobe": {
            const body = lam(0xf2ecfa), trim = lam(0xb9a8ff);
            part(g, B(0.9, 1.8, 0.5), body, 0, 0.92, 0);
            part(g, B(0.92, 0.04, 0.52), trim, 0, 1.84, 0);
            part(g, B(0.004, 1.6, 0.01), trim, 0, 0.95, 0.252);
            for (const s of [-1, 1]) {
                part(g, B(0.02, 0.18, 0.03), lam(0xffd36e), s * 0.05, 1.0, 0.27);
                part(g, B(0.06, 0.06, 0.06), trim, s * 0.38, 0.03, 0.2);
            }
            part(g, B(0.3, 0.3, 0.01), glowMat(0xff7ad9), 0.2, 1.45, 0.253).visible = true;
            break;
        }
        case "pet_bed": {
            const torus = part(g, new THREE.TorusGeometry(0.2, 0.07, 8, 20), lam(0x8a5cff), 0, 0.08, 0, 1.1, 1, 0.9);
            torus.rotation.x = Math.PI / 2;
            part(g, C(0.2, 0.2, 0.05, 20), lam(0xffd1f3), 0, 0.04, 0, 1.1, 1, 0.9);
            break;
        }
        case "mini_arcade": {
            const shell = lam(0x22184a);
            part(g, B(0.55, 1.5, 0.5), shell, 0, 0.75, -0.02);
            part(g, B(0.57, 0.18, 0.52), glowMat(0xff4fd8), 0, 1.42, -0.02);
            const screen = part(g, new THREE.PlaneGeometry(0.42, 0.34), new THREE.MeshBasicMaterial({ map: arcadeScreen() }), 0, 1.08, 0.235);
            screen.rotation.x = -0.15;
            part(g, B(0.55, 0.08, 0.22), lam(0x3a2c6e), 0, 0.86, 0.3);
            part(g, S(0.025), glowMat(0xff3b3b), -0.12, 0.92, 0.32);
            for (let i = 0; i < 3; i++)
                part(g, C(0.02, 0.02, 0.02, 8), glowMat([0x7df9ff, 0xffd36e, 0x4dff9c][i]), 0.05 + i * 0.06, 0.905, 0.33);
            break;
        }
        case "holiday_tree": {
            part(g, C(0.05, 0.06, 0.2), lam(0x6b4423), 0, 0.1, 0);
            const green = lam(0x1f7a46);
            for (let i = 0; i < 4; i++)
                part(g, new THREE.ConeGeometry(0.34 - i * 0.07, 0.42, 10), green, 0, 0.36 + i * 0.26, 0);
            const bulbs = [0xff4f6d, 0xffd36e, 0x7df9ff, 0xff7ad9];
            for (let i = 0; i < 16; i++) {
                const y = 0.3 + (i / 16) * 0.95, r = 0.3 * (1 - (y - 0.2) / 1.25) + 0.02, a = i * 2.4;
                part(g, S(0.025), glowMat(bulbs[i % 4]), Math.cos(a) * r, y, Math.sin(a) * r);
            }
            part(g, new THREE.OctahedronGeometry(0.07), glowMat(0xfff2a8), 0, 1.45, 0);
            break;
        }
        case "friend_poster": {
            // a poster on a little easel: two hearts and a star on pink
            const wood = lam(0x8a5a3c);
            for (const s of [-1, 1]) {
                const leg = part(g, B(0.04, 1.1, 0.04), wood, s * 0.22, 0.55, 0.05);
                leg.rotation.x = -0.12;
            }
            const back = part(g, B(0.04, 1.0, 0.04), wood, 0, 0.5, -0.16);
            back.rotation.x = 0.3;
            const board = part(g, B(0.5, 0.64, 0.025), lam(0xffb3d1), 0, 0.88, 0.0);
            board.rotation.x = -0.12;
            const heart = (x, c) => {
                const h = new THREE.Group();
                part(h, S(0.06), glowMat(c), -0.04, 0, 0);
                part(h, S(0.06), glowMat(c), 0.04, 0, 0);
                const tip = part(h, new THREE.ConeGeometry(0.083, 0.11, 4), glowMat(c), 0, -0.06, 0);
                tip.rotation.z = Math.PI;
                h.position.set(x, 0.84, 0.025);
                h.scale.set(1, 1, 0.3);
                h.rotation.x = -0.12;
                g.add(h);
            };
            heart(-0.1, 0xff4f6d);
            heart(0.1, 0x8a5cff);
            const star = part(g, new THREE.OctahedronGeometry(0.05), glowMat(0xffd36e), 0, 1.06, 0.01);
            star.scale.z = 0.3;
            part(g, B(0.42, 0.04, 0.03), lam(0xffffff), 0, 0.64, 0.04);
            break;
        }
        default:
            part(g, B(0.3, 0.3, 0.3), lam(0xff00ff), 0, 0.15, 0);
    }
    g.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
    g.name = `decor:${kind}`;
    return g;
}
/** A visitor's stand-in for an item they don't have yet: a see-through gift box. */
export function buildPlaceholder() {
    const g = new THREE.Group();
    const glass = new THREE.MeshBasicMaterial({ color: 0xb48cff, transparent: true, opacity: 0.35, depthWrite: false });
    part(g, new THREE.BoxGeometry(0.4, 0.34, 0.4), glass, 0, 0.17, 0);
    const ribbon = glowMat(0xff7ad9);
    part(g, new THREE.BoxGeometry(0.42, 0.05, 0.06), ribbon, 0, 0.345, 0);
    part(g, new THREE.BoxGeometry(0.06, 0.05, 0.42), ribbon, 0, 0.345, 0);
    part(g, new THREE.TorusGeometry(0.06, 0.018, 6, 12), ribbon, 0, 0.4, 0);
    g.name = "decor:placeholder";
    return g;
}
function arcadeScreen() {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 52;
    const g = c.getContext("2d");
    g.fillStyle = "#0b0620";
    g.fillRect(0, 0, 64, 52);
    g.fillStyle = "#ff4fd8";
    g.fillRect(4, 18, 3, 14);
    g.fillStyle = "#7df9ff";
    g.fillRect(57, 22, 3, 14);
    g.fillStyle = "#fff";
    g.fillRect(30, 26, 3, 3);
    g.fillStyle = "#ffd36e";
    g.font = "8px monospace";
    g.fillText("3  2", 22, 10);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    return t;
}
// ---- the layer in the room --------------------------------------------------------
const MAX_ITEMS = 40;
let nextId = 1;
const newId = () => `d${Date.now().toString(36)}${(nextId++).toString(36)}`;
export class DecorLayer {
    group = new THREE.Group();
    items = [];
    objects = new Map();
    ghost = null;
    ghostKind = null;
    marker;
    constructor() {
        this.group.name = "decor";
        // selection / placement marker on the floor
        this.marker = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.34, 32), new THREE.MeshBasicMaterial({ color: 0x4dff9c, transparent: true, opacity: 0.85, depthWrite: false }));
        this.marker.rotation.x = -Math.PI / 2;
        this.marker.position.y = 0.012;
        this.marker.visible = false;
        this.group.add(this.marker);
    }
    /** "Get this look" boxes shown while visiting a friend's room (not items: nothing to sit on or bump). */
    placeholders = [];
    /** Replace everything (room change or loading a saved layout). Unknown kinds are skipped. */
    setItems(items, placeholders = []) {
        for (const o of [...this.objects.values(), ...this.placeholders]) {
            this.group.remove(o);
            disposeObj(o);
        }
        this.objects.clear();
        this.placeholders = [];
        this.items = [];
        for (const it of items.slice(0, MAX_ITEMS))
            if (decorDef(it.kind))
                this.spawn({ ...it });
        for (const it of placeholders.slice(0, MAX_ITEMS)) {
            const o = buildPlaceholder();
            o.position.set(it.x, 0, it.z);
            o.rotation.y = it.rot;
            this.group.add(o);
            this.placeholders.push(o);
        }
    }
    spawn(it) {
        const o = buildDecor(it.kind);
        o.position.set(it.x, 0, it.z);
        o.rotation.y = it.rot;
        o.userData.decorId = it.id;
        this.group.add(o);
        this.objects.set(it.id, o);
        this.items.push(it);
    }
    rectOf(it) {
        const d = decorDef(it.kind);
        return footprint(it.x, it.z, d.w, d.d, it.rot);
    }
    /** Footprints of solid items (rugs don't count), optionally leaving one out. */
    rects(except) {
        return this.items.filter((it) => it.id !== except && !decorDef(it.kind)?.flat).map((it) => this.rectOf(it));
    }
    check(kind, x, z, rot, map, segs, except) {
        const d = decorDef(kind);
        if (!d)
            return { ok: false, why: "unknown item" };
        if (!except && this.items.length >= MAX_ITEMS)
            return { ok: false, why: `that's the most items a room can hold (${MAX_ITEMS})` };
        const r = footprint(x, z, d.w, d.d, rot);
        if (d.flat) {
            const b = map.bounds;
            return r[0] < b[0] || r[1] < b[1] || r[2] > b[2] || r[3] > b[3] ? { ok: false, why: "too close to the wall" } : { ok: true };
        }
        return canPlace(r, map, this.rects(except), segs);
    }
    add(kind, x, z, rot) {
        const it = { id: newId(), kind, x: round(x), z: round(z), rot };
        this.spawn(it);
        return it;
    }
    move(id, x, z, rot) {
        const it = this.items.find((i) => i.id === id), o = this.objects.get(id);
        if (!it || !o)
            return;
        Object.assign(it, { x: round(x), z: round(z), rot });
        o.position.set(it.x, 0, it.z);
        o.rotation.y = rot;
    }
    remove(id) {
        const o = this.objects.get(id);
        if (o) {
            this.group.remove(o);
            disposeObj(o);
        }
        this.objects.delete(id);
        this.items = this.items.filter((i) => i.id !== id);
    }
    /** Which item (if any) a ray hits. */
    pick(ray) {
        const hits = ray.intersectObjects([...this.objects.values()], true);
        for (const h of hits) {
            let o = h.object;
            while (o && !o.userData.decorId)
                o = o.parent;
            if (o)
                return o.userData.decorId;
        }
        return null;
    }
    /** See-through preview of an item while placing it (null hides it). */
    showGhost(kind, x = 0, z = 0, rot = 0, ok = true) {
        if (kind !== this.ghostKind) {
            if (this.ghost) {
                this.group.remove(this.ghost);
                disposeObj(this.ghost);
                this.ghost = null;
            }
            this.ghostKind = kind;
            if (kind) {
                this.ghost = buildDecor(kind);
                this.ghost.traverse((o) => {
                    const m = o.material;
                    if (m) {
                        m.transparent = true;
                        m.opacity = 0.55;
                        m.depthWrite = false;
                    }
                });
                this.group.add(this.ghost);
            }
        }
        if (this.ghost) {
            this.ghost.position.set(x, 0, z);
            this.ghost.rotation.y = rot;
        }
        this.mark(kind ? [x, z] : null, ok, kind ? Math.max(decorDef(kind).w, decorDef(kind).d) / 2 : 0.3);
    }
    /** Ring on the floor: green = fine, red = can't go here. */
    mark(at, ok = true, radius = 0.3) {
        this.marker.visible = !!at;
        if (!at)
            return;
        this.marker.position.set(at[0], 0.012, at[1]);
        this.marker.scale.setScalar(radius / 0.32);
        this.marker.material.color.set(ok ? 0x4dff9c : 0xff4f6d);
    }
    /** Seats from items she can sit on: the first beanbag and the first floor cushion. */
    seats() {
        const out = {};
        for (const kind of ["beanbag", "cushion"]) {
            const it = this.items.find((i) => i.kind === kind);
            if (!it)
                continue;
            // she stands in front of it (its +Z side, turned by rot) with her back to it
            const fx = Math.sin(it.rot), fz = Math.cos(it.rot);
            const stand = [round(it.x + fx * 0.42), round(it.z + fz * 0.42)];
            out[kind] = { place: "center", via: [], stand, hips: [round(it.x + fx * 0.05), round(it.z + fz * 0.05)],
                yaw: it.rot, height: decorDef(kind).seat };
        }
        return out;
    }
    /** Where a pet bed is (her pet naps there instead of the default spot). */
    petBed() {
        const it = this.items.find((i) => i.kind === "pet_bed");
        return it ? [it.x, 0.07, it.z] : null;
    }
    dispose() {
        this.setItems([]);
        this.showGhost(null);
        disposeObj(this.marker);
    }
}
const round = (v) => Math.round(v * 100) / 100;
function disposeObj(o) {
    o.traverse((x) => {
        const m = x;
        m.geometry?.dispose?.();
        for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
            mat.map?.dispose();
            mat.dispose();
        }
    });
}
