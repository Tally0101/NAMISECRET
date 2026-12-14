import * as THREE from "three";
let toonGradient = null;
/** 3-step gradient for cel shading (the PS2/anime look, cheap on iGPUs). */
export function toonGradientMap() {
    if (toonGradient)
        return toonGradient;
    const data = new Uint8Array([90, 90, 90, 255, 180, 180, 180, 255, 255, 255, 255, 255]);
    toonGradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
    toonGradient.minFilter = THREE.NearestFilter;
    toonGradient.magFilter = THREE.NearestFilter;
    toonGradient.needsUpdate = true;
    return toonGradient;
}
export function toon(color, extra = {}) {
    return new THREE.MeshToonMaterial({ color, gradientMap: toonGradientMap(), ...extra });
}
export function disposeTree(obj) {
    obj.traverse((o) => {
        const m = o;
        m.geometry?.dispose?.();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mat of mats) {
            for (const v of Object.values(mat))
                if (v instanceof THREE.Texture)
                    v.dispose();
            mat.dispose();
        }
    });
}
