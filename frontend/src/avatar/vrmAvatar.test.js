import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { darkenMouthInterior, MOUTH_INTERIOR } from "./vrmAvatar";
describe("darkenMouthInterior", () => {
    it("tints only the FaceMouth material dark", () => {
        const root = new THREE.Group();
        const mouthMat = new THREE.ShaderMaterial({ uniforms: {
                litFactor: { value: new THREE.Color(1, 0.7, 0.7) }, shadeColorFactor: { value: new THREE.Color(1, 0.6, 0.6) }
            } });
        mouthMat.name = "N00_000_00_FaceMouth_00_FACE (Instance)";
        const skin = new THREE.MeshBasicMaterial({ color: 0xffccbb });
        skin.name = "N00_000_00_Face_00_SKIN (Instance)";
        root.add(new THREE.Mesh(new THREE.BufferGeometry(), mouthMat), new THREE.Mesh(new THREE.BufferGeometry(), skin));
        expect(darkenMouthInterior(root)).toBe(1);
        const lit = mouthMat.uniforms.litFactor.value;
        expect(lit.r).toBeCloseTo(MOUTH_INTERIOR.lit[0]);
        expect(lit.r + lit.g + lit.b).toBeLessThan(0.3);
        expect(skin.color.getHex()).toBe(0xffccbb);
    });
});
describe("capAvatarBrightness", () => {
    it("keeps MToon output under the bloom threshold, once per material", async () => {
        const THREE = await import("three");
        const { capAvatarBrightness } = await import("./vrmAvatar");
        const m = new THREE.ShaderMaterial({ fragmentShader: "void main(){ vec3 col; gl_FragColor = vec4( col, diffuseColor.a ); }" });
        const root = new THREE.Group();
        root.add(new THREE.Mesh(new THREE.BufferGeometry(), [m, new THREE.MeshBasicMaterial()]));
        expect(capAvatarBrightness(root)).toBe(1);
        expect(m.fragmentShader).toContain("col *= min( 1.0, 0.900 /");
    });
});
