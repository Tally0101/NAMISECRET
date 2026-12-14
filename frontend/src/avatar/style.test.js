import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { canPlace, FLOORS, floorOf, footprint, inside, lineClear, randomFreePoint, walkSegments } from "./floor";
import { DecorLayer, DECOR } from "./decor";
import { applyLook, clothPart, LOOKS, lookById, outfitLabel } from "./outfits";
import { MOVES, MOVE_GESTURES } from "./moves";
import { clipFor, isBodyGesture } from "./body";
import { GESTURES } from "../lib/types";
import { cleanPetName, petDoing } from "./pets";
import { BUILTIN_ROOMS } from "./rooms";
import { NEON_SPOTS, PLACES } from "./locomotion";
import { NEON_SEATS } from "./sitting";
describe("moves", () => {
    it("are well-formed clips the AI can ask for", () => {
        for (const [name, c] of Object.entries(MOVES)) {
            expect(c.name).toBe(name);
            expect(c.keys.length).toBeGreaterThan(0);
            let last = 0;
            for (const k of c.keys) {
                expect(k.t).toBeGreaterThan(last);
                expect(k.t).toBeLessThan(1);
                last = k.t;
            }
            expect(clipFor(name)).toBe(c);
        }
        for (const g of MOVE_GESTURES) {
            expect(GESTURES).toContain(g);
            expect(isBodyGesture(g)).toBe(true);
        }
    });
    it("the twirl ends facing forward again", () => {
        const end = MOVES.spin.keys[MOVES.spin.keys.length - 1].bones.hips;
        expect(end[1]).toBeCloseTo(Math.PI * 2);
    });
});
describe("outfits", () => {
    it("finds clothing materials by VRoid name and leaves skin and hair alone", () => {
        expect(clothPart("N00_010_01_Onepiece_00_CLOTH_01 (Instance)")).toBe("dress");
        expect(clothPart("N00_002_03_Tops_01_CLOTH_02 (Instance)")).toBe("top");
        expect(clothPart("N00_008_01_Shoes_01_CLOTH_01 (Instance)")).toBe("shoes");
        expect(clothPart("N00_000_00_Body_00_SKIN (Instance)")).toBeNull();
        expect(clothPart("N00_000_Hair_00_HAIR (Instance)")).toBeNull();
    });
    it("tints from the model's own colours, so looks never stack", () => {
        const m = new THREE.MeshBasicMaterial({ color: 0xffffff, name: "N00_010_01_Onepiece_00_CLOTH_01" });
        const skin = new THREE.MeshBasicMaterial({ color: 0xffeeee, name: "Body_00_SKIN" });
        const root = new THREE.Group();
        root.add(new THREE.Mesh(new THREE.BoxGeometry(), m), new THREE.Mesh(new THREE.BoxGeometry(), skin));
        expect(applyLook(root, lookById("sakura"))).toBe(1);
        const once = m.color.getHex();
        applyLook(root, lookById("sakura"));
        expect(m.color.getHex()).toBe(once);
        applyLook(root, lookById("original"));
        expect(m.color.getHex()).toBe(0xffffff);
        expect(skin.color.getHex()).toBe(0xffeeee);
        expect(LOOKS.map((l) => l.id)).toContain("holiday");
        expect(outfitLabel({ kind: "file", id: "summer_dress.vrm" })).toBe("summer dress");
    });
});
describe("floor maps and placing furniture", () => {
    const neon = floorOf("neon");
    const segs = walkSegments(NEON_SPOTS, NEON_SEATS);
    it("refuses walls, furniture and her paths", () => {
        expect(canPlace(footprint(0, 1.65, 0.5, 0.5, 0), neon, [], segs)).toEqual({ ok: false, why: "too close to the wall" });
        expect(canPlace(footprint(1.6, -0.6, 0.4, 0.4, 0), neon, [], segs).ok).toBe(false); // on the bed
        expect(canPlace(footprint(0, 0.05, 0.4, 0.4, 0), neon, [], segs)).toEqual({ ok: false, why: "that would block where Nami walks" });
        expect(canPlace(footprint(-0.9, 1.1, 0.7, 0.7, 0), neon, [], segs)).toEqual({ ok: true });
        const other = footprint(-0.9, 1.1, 0.7, 0.7, 0);
        expect(canPlace(footprint(-0.7, 1.1, 0.4, 0.4, 0), neon, [other], segs).ok).toBe(false);
    });
    it("turns footprints by 90 degrees", () => {
        expect(footprint(0, 0, 0.8, 0.3, Math.PI / 2)).toEqual([-0.15, -0.4, 0.15, 0.4]);
    });
    it("decor layer: rugs can go anywhere on the floor, seats come from beanbags", () => {
        const d = new DecorLayer();
        expect(d.check("rug", 0, 0.05, 0, neon, segs).ok).toBe(true);
        expect(d.check("rocket", 0, 0, 0, neon, segs).ok).toBe(false);
        d.add("beanbag", -0.9, 1.1, 0);
        expect(d.check("plant", -0.8, 1.1, 0, neon, segs).ok).toBe(false);
        const seat = d.seats().beanbag;
        expect(seat.height).toBeGreaterThan(0.2);
        expect(seat.stand[1]).toBeGreaterThan(1.1); // she stands in front of it
        expect(DECOR.length).toBeGreaterThanOrEqual(12);
    });
    it("pets find free spots they can walk to in a straight line", () => {
        let n = 0;
        const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
        const rects = neon.blocked;
        for (let i = 0; i < 20; i++) {
            const p = randomFreePoint([0, 0.3], neon, rects, rng);
            if (!p)
                continue;
            expect(rects.some((r) => inside(p[0], p[1], r))).toBe(false);
            expect(lineClear([0, 0.3], p, rects)).toBe(true);
        }
    });
});
describe("new rooms", () => {
    it("have their spots and seat approaches on open floor, and known place names", () => {
        for (const [name, room] of Object.entries(BUILTIN_ROOMS)) {
            const fl = FLOORS[name];
            expect(fl, name).toBeDefined();
            for (const [p, s] of Object.entries(room.spots)) {
                expect(PLACES, `${name}.${p}`).toContain(p);
                expect(fl.blocked.some((r) => inside(s.pos[0], s.pos[1], r)), `${name} spot ${p} is inside furniture`).toBe(false);
                for (const v of s.via)
                    expect(fl.blocked.some((r) => inside(v[0], v[1], r)), `${name} ${p} via`).toBe(false);
            }
            for (const [k, seat] of Object.entries(room.seats)) {
                expect(fl.blocked.some((r) => inside(seat.stand[0], seat.stand[1], r)), `${name} seat ${k} stand point`).toBe(false);
                expect(room.spots[seat.place], `${name} seat ${k} place`).toBeDefined();
            }
            // walking routes don't run through furniture
            for (const [a, b] of walkSegments(room.spots, room.seats)) {
                expect(lineClear(a, b, fl.blocked, 0), `${name} route ${a} -> ${b}`).toBe(true);
            }
        }
    });
});
describe("pets", () => {
    it("names are safe to show her, with a fallback", () => {
        expect(cleanPetName("  Sir <b>Fluff</b>!! ")).toBe("Sir bFluffb");
        expect(cleanPetName("🐱")).toBe("Mochi");
        expect(cleanPetName("a".repeat(40))).toHaveLength(20);
    });
    it("never describes need or neglect", () => {
        for (const st of ["idle", "wander", "nap", "follow", "come", "petted"]) {
            expect(petDoing(st, false, "on your bed")).not.toMatch(/hungry|sad|lonely|miss/);
        }
    });
});
