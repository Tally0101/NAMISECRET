import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { distanceToBody, LightFader, MIN_SCALE, nearLightScale } from "./lightFade";
describe("lights near Nami", () => {
    it("leaves far lights alone and dims close ones", () => {
        expect(nearLightScale(2)).toBe(1);
        expect(nearLightScale(0.45)).toBeCloseTo(0.25, 2);
        expect(nearLightScale(0)).toBe(MIN_SCALE);
    });
    it("measures to her body, not her feet", () => {
        // bedside lamp (0.55, 0.85, -1.25) with her at the window spot (0.58, -0.78)
        const d = distanceToBody(0.55, 0.85, -1.25, 0.58, -0.78);
        expect(d).toBeLessThan(0.3);
        // a ceiling-height sign light far across the room is untouched
        expect(nearLightScale(distanceToBody(-0.82, 2.2, -1.2, 0.58, -0.78))).toBe(1);
    });
    it("restores the base intensity every frame, so dimming never accumulates", () => {
        const root = new THREE.Group();
        const lamp = new THREE.PointLight(0xffffff, 1.1);
        lamp.position.set(0.55, 0.85, -1.25);
        root.add(lamp);
        root.updateMatrixWorld();
        const f = new LightFader();
        f.track(root);
        for (let i = 0; i < 5; i++) {
            f.restore();
            f.apply(0.58, -0.78);
        }
        expect(lamp.intensity).toBeLessThan(0.3);
        f.restore();
        f.apply(3, 3); // she walks away
        expect(lamp.intensity).toBeCloseTo(1.1, 5);
    });
});
