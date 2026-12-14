/**
 * Cosy café (feature 13): counter with an espresso machine and a glowing cake
 * case, a chalkboard menu, pendant lamps, a rainy-evening window with a booth,
 * and a little round table with chairs. Procedural original art.
 */
import * as THREE from "three";
import { canvasTex, makeKit, neonText, prng } from "./kit";
export const CAFE_SPOTS = {
    center: { pos: [0, 0.05], via: [], look: [0, 1.4, 2] },
    counter: { pos: [-0.2, -0.75], via: [[-0.1, -0.35]], look: [-0.4, 1.1, -1.5] },
    window: { pos: [1.05, -0.6], via: [[0.6, -0.3]], look: [2.4, 1.4, 0.3] },
    table: { pos: [-0.7, 0.3], via: [], look: [-1.25, 0.75, 0.75] },
};
export const CAFE_SEATS = {
    chair: { place: "table", via: [[-0.4, 0.6], [-0.6, 1.25]], stand: [-1.25, 1.27], hips: [-1.25, 1.66], yaw: Math.PI, height: 0.46 },
    couch: { place: "window", via: [[1.0, 0.75]], stand: [1.62, 0.65], hips: [2.02, 0.65], yaw: -Math.PI / 2, height: 0.44 },
};
function woodFloor() {
    const r = prng(11);
    return canvasTex(256, 256, (g, w, h) => {
        for (let y = 0; y < h; y += 32) {
            for (let x = (y / 32) % 2 ? -64 : 0; x < w; x += 128) {
                const l = 34 + r() * 10;
                g.fillStyle = `hsl(25, 38%, ${l}%)`;
                g.fillRect(x, y, 128, 32);
                g.fillStyle = "rgba(0,0,0,0.25)";
                g.fillRect(x, y, 2, 32);
                g.fillRect(x, y, 128, 2);
            }
        }
    }, [3, 3]);
}
function menuBoard() {
    return canvasTex(256, 192, (g, w, h) => {
        g.fillStyle = "#1f2a26";
        g.fillRect(0, 0, w, h);
        g.fillStyle = "#f6efe3";
        g.font = "bold 26px serif";
        g.textAlign = "center";
        g.fillText("~ menu ~", w / 2, 34);
        g.font = "17px sans-serif";
        g.textAlign = "left";
        const rows = [["latte", "3.5"], ["matcha", "4"], ["hot choc", "3"], ["strawberry cake", "4.5"], ["melon soda", "3"]];
        rows.forEach(([a, b], i) => { g.fillText(a, 22, 70 + i * 24); g.textAlign = "right"; g.fillText(b, w - 22, 70 + i * 24); g.textAlign = "left"; });
        g.strokeStyle = "#ffb3d1";
        g.lineWidth = 2;
        g.strokeRect(8, 8, w - 16, h - 16);
    });
}
function rainyWindow() {
    const r = prng(5);
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 192;
    const g = c.getContext("2d");
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const drops = Array.from({ length: 60 }, () => ({ x: r() * 256, y: r() * 192, v: 30 + r() * 60 }));
    const lights = Array.from({ length: 14 }, () => ({ x: r() * 256, y: 110 + r() * 60, c: ["#ffd36e", "#ff7ad9", "#7df9ff"][Math.floor(r() * 3)], s: 6 + r() * 10 }));
    const draw = (t) => {
        const grad = g.createLinearGradient(0, 0, 0, 192);
        grad.addColorStop(0, "#1d1a3a");
        grad.addColorStop(1, "#3a2a5a");
        g.fillStyle = grad;
        g.fillRect(0, 0, 256, 192);
        for (const l of lights) {
            g.globalAlpha = 0.55;
            g.fillStyle = l.c;
            g.beginPath();
            g.arc(l.x, l.y, l.s, 0, Math.PI * 2);
            g.fill();
        }
        g.globalAlpha = 1;
        g.fillStyle = "#151226";
        for (let i = 0; i < 6; i++)
            g.fillRect(i * 46, 120 - (i % 3) * 18, 38, 80);
        g.strokeStyle = "rgba(200,210,255,0.5)";
        g.lineWidth = 1;
        for (const d of drops) {
            const y = (d.y + t * d.v) % 200 - 8;
            g.beginPath();
            g.moveTo(d.x, y);
            g.lineTo(d.x - 1, y + 7);
            g.stroke();
        }
        tex.needsUpdate = true;
    };
    draw(0);
    return { tex, draw };
}
export function buildCafe(quality) {
    const k = makeKit(quality);
    const { group, mat, lit, box, cyl, sphere, plane, flat, add } = k;
    // shell: cream walls with a wood wainscot, wood floor
    const wall = mat(0xf3e3cf, { rough: 0.95 }), wains = mat(0x8a5a3c, { rough: 0.7 });
    plane(8, 3.2, wall, 0, 1.6, -1.6);
    plane(4.6, 3.2, wall, -2.3, 1.6, 0.7, Math.PI / 2);
    plane(4.6, 3.2, wall, 2.4, 1.6, 0.7, -Math.PI / 2);
    box(4.7, 0.9, 0.03, wains, 0.05, 0.45, -1.585);
    box(0.03, 0.9, 4.6, wains, -2.285, 0.45, 0.7);
    flat(8, 5, mat(0xffffff, { map: woodFloor(), rough: 0.6 }), 0, 0, 0.5);
    const ceil = flat(8, 5, mat(0x5a3a2a), 0, 2.75, 0.5);
    ceil.rotation.x = Math.PI / 2;
    // counter along the back wall
    const counterMat = mat(0x6e4330, { rough: 0.6 }), top = mat(0xf2ecfa, { rough: 0.3 });
    box(2.6, 1.0, 0.6, counterMat, -0.5, 0.5, -1.28);
    box(2.7, 0.05, 0.66, top, -0.5, 1.02, -1.28);
    // espresso machine
    const steel = mat(0xc9c4d6, { rough: 0.3, metal: 0.7 });
    box(0.5, 0.42, 0.38, steel, -1.35, 1.26, -1.35);
    box(0.46, 0.06, 0.3, mat(0x2a2433), -1.35, 1.08, -1.22);
    for (const x of [-1.47, -1.23])
        cyl(0.025, 0.025, 0.08, mat(0x2a2433), x, 1.16, -1.16, 8);
    cyl(0.04, 0.035, 0.07, mat(0xffffff), -1.47, 1.08, -1.16, 10);
    // cake case (glowing glass)
    box(0.8, 0.36, 0.45, k.lit(0xfff1e0, 1.05, { transparent: true, opacity: 0.35, depthWrite: false }), 0.2, 1.23, -1.25);
    for (let i = 0; i < 4; i++) {
        const cake = cyl(0.07, 0.07, 0.08, mat(i % 2 ? 0xffb3d1 : 0xfff2e0), -0.05 + i * 0.17, 1.1, -1.25, 12);
        sphere(0.02, mat(0xff3b5c), cake.position.x, 1.16, -1.25);
    }
    // register + cups
    box(0.3, 0.2, 0.25, mat(0x2a2433), 0.85, 1.15, -1.3);
    for (let i = 0; i < 5; i++)
        cyl(0.035, 0.03, 0.09, mat(0xffffff), -0.95 + i * 0.09, 1.09, -1.05, 10);
    // shelves with jars on the back wall + chalkboard menu
    for (const y of [1.75, 2.15])
        box(1.4, 0.04, 0.2, wains, -1.1, y, -1.5);
    const jarCols = [0xffd36e, 0x8a5c3c, 0xffb3d1, 0x9fe8cf];
    for (let i = 0; i < 8; i++)
        cyl(0.06, 0.06, 0.16, mat(jarCols[i % 4], { rough: 0.3 }), -1.7 + (i % 4) * 0.4, (i < 4 ? 1.75 : 2.15) + 0.1, -1.5, 10);
    plane(0.95, 0.72, mat(0xffffff, { map: menuBoard(), rough: 0.9 }), 0.55, 1.95, -1.585);
    const sign = plane(1.2, 0.3, lit(0xffffff, 1.1, { map: neonText("café nami", "#ff7ad9"), transparent: true, depthWrite: false }), 0.55, 2.5, -1.58);
    sign.renderOrder = 2;
    // pendant lamps
    const lampMat = mat(0x2a2433, { rough: 0.5 });
    for (const x of [-1.2, -0.2, 0.8]) {
        cyl(0.005, 0.005, 0.6, lampMat, x, 2.45, -1.05, 6);
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.16, 14, 1, true), mat(0x2f6b54, { side: THREE.DoubleSide }));
        add(shade, x, 2.1, -1.05);
        sphere(0.05, lit(0xffe2b0, 1.6), x, 2.03, -1.05);
    }
    // big window on the right wall + booth under it
    const rain = rainyWindow();
    plane(1.8, 1.25, new THREE.MeshBasicMaterial({ map: rain.tex }), 2.39, 1.55, 0.6, -Math.PI / 2);
    const frame = mat(0x6e4330);
    box(0.06, 0.06, 1.9, frame, 2.36, 2.2, 0.6);
    box(0.06, 0.06, 1.9, frame, 2.36, 0.9, 0.6);
    box(0.06, 1.35, 0.06, frame, 2.36, 1.55, -0.35);
    box(0.06, 1.35, 0.06, frame, 2.36, 1.55, 1.55);
    box(0.04, 1.3, 0.04, frame, 2.37, 1.55, 0.6);
    const booth = mat(0xb84a6a, { rough: 0.8 });
    box(0.55, 0.44, 1.5, mat(0x6e4330), 2.08, 0.22, 0.6);
    box(0.5, 0.1, 1.45, booth, 2.06, 0.47, 0.6);
    box(0.14, 0.55, 1.45, booth, 2.3, 0.78, 0.6);
    // booth table
    cyl(0.04, 0.05, 0.7, lampMat, 1.55, 0.35, 0.05, 8);
    box(0.55, 0.04, 0.7, top, 1.55, 0.72, 0.05);
    cyl(0.05, 0.04, 0.1, mat(0xffffff), 1.5, 0.79, 0.0, 10);
    // round table + two chairs (front left)
    const tableX = -1.25, tableZ = 0.75;
    cyl(0.38, 0.38, 0.04, top, tableX, 0.74, tableZ, 20);
    cyl(0.03, 0.03, 0.72, lampMat, tableX, 0.37, tableZ, 8);
    cyl(0.22, 0.25, 0.03, lampMat, tableX, 0.015, tableZ, 14);
    cyl(0.05, 0.04, 0.09, mat(0xffffff), tableX + 0.1, 0.8, tableZ - 0.05, 10);
    sphere(0.06, mat(0xffb3d1), tableX - 0.12, 0.79, tableZ + 0.05).scale.set(1, 0.6, 1);
    const chairMat = mat(0x8a5a3c, { rough: 0.6 });
    const chair = (x, z, ry) => {
        const c = new THREE.Group();
        box(0.42, 0.04, 0.42, chairMat, 0, 0.45, 0, 0, c);
        for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]])
            box(0.035, 0.45, 0.035, chairMat, lx, 0.225, lz, 0, c);
        box(0.42, 0.45, 0.035, chairMat, 0, 0.7, -0.19, 0, c);
        add(c, x, 0, z, ry);
    };
    chair(-1.25, 1.7, Math.PI); // pulled out from the table: the one she sits on (facing the table)
    chair(-1.85, 0.4, Math.PI / 2 + 0.3);
    // plants
    for (const [x, z] of [[-2.0, -1.3], [2.1, -1.3]]) {
        cyl(0.16, 0.12, 0.35, mat(0xe9e2f5), x, 0.175, z, 12);
        for (let i = 0; i < 6; i++)
            sphere(0.14, mat(i % 2 ? 0x3fbf6a : 0x2e9a52), x + Math.cos(i) * 0.12, 0.5 + (i % 3) * 0.12, z + Math.sin(i) * 0.12);
    }
    group.add(new THREE.HemisphereLight(0xfff0dd, 0x5a3a2a, k.hi ? 0.85 : 1.3));
    const key = new THREE.DirectionalLight(0xffe6c8, k.hi ? 1.2 : 1.3);
    key.position.set(-0.6, 3.4, 1.6);
    key.target.position.set(0, 0.6, -0.8);
    group.add(key, key.target);
    const warm = new THREE.PointLight(0xffc98a, 1.6, 4, 1.6);
    warm.position.set(-0.2, 2.0, -0.9);
    const windowLight = new THREE.PointLight(0x8aa0ff, 1.0, 3, 1.6);
    windowLight.position.set(2.0, 1.6, 0.6);
    group.add(warm, windowLight);
    k.finishShadows(key);
    let last = -1;
    return {
        group,
        keyLight: key,
        background: 0x3a2a22,
        fog: { color: 0x3a2a22, near: 6, far: 12 },
        update(t) {
            if (t - last < 0.08)
                return; // rain at ~12 fps
            last = t;
            rain.draw(t);
        },
    };
}
