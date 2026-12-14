/**
 * Beach at sunset (feature 13): sand, a gently moving sea, a low sun, two palm
 * trees, a beach umbrella and towel, a bonfire and a driftwood bench. All
 * procedural (original art), a handful of draw calls, no textures from disk.
 */
import * as THREE from "three";
import { canvasTex, makeKit, prng } from "./kit";
export const BEACH_SPOTS = {
    center: { pos: [0, 0.05], via: [], look: [0, 1.4, 2] },
    shore: { pos: [-0.2, -1.05], via: [[-0.1, -0.5]], look: [-0.3, 1.0, -6] },
    bonfire: { pos: [0.75, -0.1], via: [], look: [1.45, 0.35, -0.45] },
    couch: { pos: [-0.95, 0.1], via: [[-0.5, 0.1]], look: [-1.5, 0.4, -0.5] },
};
export const BEACH_SEATS = {
    couch: { place: "couch", via: [[-0.5, 0.1]], stand: [-1.45, 0.08], hips: [-1.45, -0.34], yaw: 0, height: 0.4 },
};
function skyTexture() {
    return canvasTex(16, 256, (g, w, h) => {
        const grad = g.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, "#2a1b5e");
        grad.addColorStop(0.35, "#7b3f9e");
        grad.addColorStop(0.5, "#ff7a8a");
        grad.addColorStop(0.56, "#ffb26b");
        grad.addColorStop(0.6, "#ffd59a");
        grad.addColorStop(1, "#3a2a5a");
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
    });
}
function sandTexture() {
    const r = prng(7);
    return canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = "#e8c49a";
        g.fillRect(0, 0, w, h);
        for (let i = 0; i < 2200; i++) {
            const v = r();
            g.fillStyle = v < 0.5 ? "rgba(255,240,220,0.25)" : "rgba(150,110,80,0.18)";
            g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
        }
        // ripples
        g.strokeStyle = "rgba(170,125,90,0.15)";
        g.lineWidth = 2;
        for (let y = 8; y < h; y += 22) {
            g.beginPath();
            for (let x = 0; x <= w; x += 8)
                g.lineTo(x, y + Math.sin(x * 0.05 + y) * 3);
            g.stroke();
        }
    }, [6, 6]);
}
function seaTexture() {
    const r = prng(3);
    return canvasTex(256, 256, (g, w, h) => {
        const grad = g.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, "#5a3f8e");
        grad.addColorStop(1, "#2c4f8a");
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
        for (let i = 0; i < 260; i++) {
            g.fillStyle = r() < 0.5 ? "rgba(255,190,140,0.55)" : "rgba(255,255,255,0.25)";
            g.fillRect(r() * w, r() * h, 6 + r() * 18, 1);
        }
    }, [8, 8]);
}
export function buildBeach(quality) {
    const k = makeKit(quality);
    const { group, mat, lit, box, cyl, sphere, flat, add } = k;
    // sky dome + sun + sea + sand
    const dome = new THREE.Mesh(new THREE.SphereGeometry(24, 24, 16), new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false }));
    group.add(dome);
    const sun = new THREE.Mesh(new THREE.CircleGeometry(1.3, 32), lit(0xffe0a0, 1.6, { fog: false }));
    sun.position.set(-2.6, 1.7, -21);
    group.add(sun);
    const seaTex = seaTexture();
    const sea = flat(40, 20, mat(0xffffff, { map: seaTex, rough: 0.25, metal: 0.1 }), 0, -0.02, -12);
    const sunPath = flat(2.0, 19, lit(0xffb070, 0.9, { transparent: true, opacity: 0.16, depthWrite: false }), -2.4, 0.0, -11.5);
    sunPath.renderOrder = 1;
    flat(40, 8, mat(0xffffff, { map: sandTexture(), rough: 1 }), 0, 0, 1.8);
    // wet sand + foam line where the waves come in
    const wet = flat(40, 1.4, mat(0xb08a70, { rough: 0.4 }), 0, 0.002, -2.6);
    const foam = flat(40, 0.18, lit(0xfff4ea, 1.0, { transparent: true, opacity: 0.8 }), 0, 0.004, -2.1);
    // palm trees (left and right)
    const trunk = mat(0x7a5236, { rough: 0.9 }), leaf = mat(0x2f8f5a, { rough: 0.8, side: THREE.DoubleSide });
    const palm = (x, z, lean, h = 3.2) => {
        const p = new THREE.Group();
        for (let i = 0; i < 8; i++) {
            const s = cyl(0.11 - i * 0.008, 0.13 - i * 0.008, h / 8 + 0.02, trunk, Math.sin(lean) * (i * h / 8) * 0.35, (i + 0.5) * h / 8, 0, 8, p);
            s.rotation.z = -lean * 0.4;
        }
        const top = new THREE.Group();
        top.position.set(Math.sin(lean) * h * 0.35, h, 0);
        p.add(top);
        for (let i = 0; i < 7; i++) {
            const f = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.28, 4, 1), leaf);
            const pos = f.geometry.attributes.position;
            for (let v = 0; v < pos.count; v++) {
                const x0 = pos.getX(v);
                pos.setY(v, pos.getY(v) - (x0 + 0.65) ** 2 * 0.22);
            }
            f.geometry.translate(0.65, 0, 0);
            f.rotation.set(-Math.PI / 2 + 0.25, (i / 7) * Math.PI * 2, 0);
            top.add(f);
        }
        for (let i = 0; i < 3; i++)
            sphere(0.08, mat(0x5a3a22), Math.cos(i * 2) * 0.12, -0.1, Math.sin(i * 2) * 0.12, top);
        add(p, x, 0, z);
        return p;
    };
    palm(-2.3, -1.2, 0.35);
    palm(2.5, -0.6, -0.3, 3.6);
    // umbrella + towel (front left)
    const umb = new THREE.Group();
    cyl(0.02, 0.02, 2.1, mat(0xf2ecfa), 0, 1.05, 0, 8, umb);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.0, 0.4, 10, 1, true), mat(0xff7ad9, { side: THREE.DoubleSide }));
    canopy.position.y = 2.0;
    umb.add(canopy);
    const stripe = new THREE.Mesh(new THREE.ConeGeometry(1.01, 0.4, 10, 1, true, 0, Math.PI / 5), mat(0xfff2f8, { side: THREE.DoubleSide }));
    stripe.position.y = 2.0;
    umb.add(stripe);
    add(umb, -2.0, 0, 0.9);
    const towel = flat(0.7, 1.5, mat(0xffffff, { map: canvasTex(64, 128, (g, w, h) => {
            for (let y = 0; y < h; y += 16) {
                g.fillStyle = (y / 16) % 2 ? "#7df9ff" : "#ff7ad9";
                g.fillRect(0, y, w, 16);
            }
        }), rough: 1 }), -1.6, 0.01, 1.0);
    towel.rotation.z = 0.3;
    // driftwood bench (seat "couch")
    const drift = mat(0x9c8670, { rough: 0.95 });
    const log = cyl(0.17, 0.19, 1.3, drift, -1.45, 0.22, -0.42, 10);
    log.rotation.z = Math.PI / 2;
    box(1.1, 0.05, 0.3, drift, -1.45, 0.38, -0.42);
    // bonfire (stones, logs, flame cones that flicker)
    const fire = new THREE.Group();
    const stone = mat(0x6a6070, { rough: 1 });
    for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        sphere(0.09, stone, Math.cos(a) * 0.32, 0.05, Math.sin(a) * 0.32, fire).scale.set(1, 0.6, 1);
    }
    for (let i = 0; i < 4; i++) {
        const l = cyl(0.04, 0.05, 0.5, drift, 0, 0.12, 0, 8, fire);
        l.rotation.set(0.9, (i / 4) * Math.PI * 2, 0);
    }
    const flames = [];
    for (const [c, s, y] of [[0xff5a2a, 0.2, 0.3], [0xffa53a, 0.14, 0.34], [0xffe08a, 0.08, 0.3]]) {
        const f = new THREE.Mesh(new THREE.ConeGeometry(s, 0.6, 8), lit(c, 2.2, { transparent: true, opacity: 0.9, depthWrite: false }));
        f.position.y = y;
        fire.add(f);
        flames.push(f);
    }
    add(fire, 1.45, 0, -0.45);
    const fireLight = new THREE.PointLight(0xff8a3d, 2.4, 4, 1.6);
    fireLight.position.set(1.45, 0.6, -0.45);
    group.add(fireLight);
    // cooler box + a couple of shells
    box(0.45, 0.32, 0.3, mat(0x7df9ff, { rough: 0.5 }), 1.9, 0.16, 0.9);
    box(0.47, 0.06, 0.32, mat(0xf2ecfa), 1.9, 0.34, 0.9);
    for (const [x, z] of [[0.4, 1.2], [-0.6, -1.6], [1.1, 1.5]])
        sphere(0.05, mat(0xffd1e0), x, 0.02, z).scale.set(1, 0.4, 1.2);
    // lights: warm low sun from behind-left, soft sky fill
    group.add(new THREE.HemisphereLight(0xffb3a0, 0x4a3a6e, k.hi ? 0.9 : 1.3));
    const key = new THREE.DirectionalLight(0xffc08a, k.hi ? 1.5 : 1.4);
    key.position.set(-1.5, 3.2, 2.2);
    key.target.position.set(0, 0.6, -0.6);
    group.add(key, key.target);
    const rim = new THREE.DirectionalLight(0xff7a8a, 1.0);
    rim.position.set(-2, 1.5, -5);
    group.add(rim);
    k.finishShadows(key, [dome, sea, sun, sunPath, wet, foam]);
    return {
        group,
        keyLight: key,
        background: 0xff9a7a,
        fog: { color: 0xc77a9a, near: 12, far: 40 },
        update(t) {
            seaTex.offset.set(t * 0.004, t * 0.01);
            foam.material.opacity = 0.55 + 0.3 * Math.sin(t * 0.8);
            foam.position.z = -2.1 + Math.sin(t * 0.8) * 0.12;
            flames.forEach((f, i) => {
                f.scale.set(1 + 0.12 * Math.sin(t * 9 + i), 0.85 + 0.25 * Math.abs(Math.sin(t * 7.3 + i * 2)), 1);
                f.rotation.y = t * (0.6 + i * 0.3);
            });
            fireLight.intensity = 2.0 + 0.5 * Math.sin(t * 11) * Math.sin(t * 3.7);
        },
    };
}
