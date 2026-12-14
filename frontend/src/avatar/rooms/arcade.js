/**
 * Retro arcade (feature 13): a row of cabinets with live attract-mode screens
 * (one plays a Neon Rally demo), a claw machine full of plushies, a racing
 * cabinet with a seat, a lounge sofa, neon signs and a glow-in-the-dark carpet.
 * Procedural original art; all screens share one small canvas redrawn at ~10 fps.
 */
import * as THREE from "three";
import { canvasTex, makeKit, neonText, prng } from "./kit";
export const ARCADE_SPOTS = {
    center: { pos: [0, 0.05], via: [], look: [0, 1.4, 2] },
    cabinets: { pos: [-0.3, -0.75], via: [[-0.2, -0.35]], look: [-0.4, 1.3, -1.6] },
    prizes: { pos: [1.15, -0.55], via: [[0.6, -0.25]], look: [1.85, 1.1, -1.1] },
    couch: { pos: [1.0, 0.75], via: [[0.5, 0.5]], look: [1.7, 0.5, 1.2] },
};
export const ARCADE_SEATS = {
    chair: { place: "center", via: [[-0.7, 0.65]], stand: [-1.45, 0.64], hips: [-1.45, 1.0], yaw: Math.PI, height: 0.45 },
    couch: { place: "couch", via: [[0.5, 0.5]], stand: [1.35, 0.95], hips: [1.75, 0.95], yaw: -Math.PI / 2, height: 0.42 },
};
function carpet() {
    const r = prng(21);
    return canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = "#120a2a";
        g.fillRect(0, 0, w, h);
        const cols = ["#ff4fd8", "#7df9ff", "#ffd36e", "#4dff9c"];
        for (let i = 0; i < 70; i++) {
            g.strokeStyle = cols[i % 4];
            g.lineWidth = 3;
            const x = r() * w, y = r() * h, s = 6 + r() * 10;
            if (i % 3 === 0) {
                g.beginPath();
                g.arc(x, y, s, 0, Math.PI * 2);
                g.stroke();
            }
            else if (i % 3 === 1) {
                g.beginPath();
                g.moveTo(x, y - s);
                g.lineTo(x + s, y + s);
                g.lineTo(x - s, y + s);
                g.closePath();
                g.stroke();
            }
            else {
                g.beginPath();
                for (let k = 0; k < 5; k++)
                    g.lineTo(x + k * 5, y + (k % 2 ? s : -s) * 0.5);
                g.stroke();
            }
        }
    }, [4, 4]);
}
/** Shared attract-mode screens: 4 games side by side on one canvas. */
function screens() {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const g = c.getContext("2d");
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    const draw = (t) => {
        // 0: Neon Rally demo
        g.fillStyle = "#0b0620";
        g.fillRect(0, 0, 64, 64);
        const by = 32 + Math.sin(t * 2.3) * 24, bx = 32 + Math.sin(t * 3.1) * 26;
        g.fillStyle = "#ff4fd8";
        g.fillRect(3, by - 8 + Math.sin(t * 2.3 - 0.3) * 2, 3, 16);
        g.fillStyle = "#7df9ff";
        g.fillRect(58, by - 8, 3, 16);
        g.fillStyle = "#fff";
        g.fillRect(bx, by, 3, 3);
        g.fillStyle = "#ffd36e";
        g.font = "7px monospace";
        g.fillText("NEON RALLY", 12, 8);
        // 1: starfield shooter
        g.fillStyle = "#05030f";
        g.fillRect(64, 0, 64, 64);
        for (let i = 0; i < 20; i++) {
            g.fillStyle = "#fff";
            g.fillRect(64 + ((i * 37) % 64), (i * 13 + t * 30 * (1 + (i % 3))) % 64, 1, 1);
        }
        g.fillStyle = "#4dff9c";
        g.fillRect(64 + 28 + Math.sin(t * 2) * 14, 54, 8, 4);
        for (let i = 0; i < 5; i++) {
            g.fillStyle = "#ff4f6d";
            g.fillRect(64 + 6 + i * 12 + Math.sin(t + i) * 3, 12 + (i % 2) * 6, 6, 4);
        }
        // 2: falling blocks
        g.fillStyle = "#0e0a24";
        g.fillRect(128, 0, 64, 64);
        const cols = ["#ffd36e", "#7df9ff", "#ff7ad9", "#8a5cff"];
        for (let i = 0; i < 16; i++) {
            g.fillStyle = cols[i % 4];
            g.fillRect(128 + 8 + (i % 6) * 8, 56 - Math.floor(i / 6) * 8, 7, 7);
        }
        g.fillStyle = "#4dff9c";
        g.fillRect(128 + 24, (t * 18) % 40, 15, 7);
        // 3: title screen blinking "INSERT COIN"
        g.fillStyle = "#1a0b3a";
        g.fillRect(192, 0, 64, 64);
        g.fillStyle = "#ff4fd8";
        g.font = "bold 10px monospace";
        g.fillText("STAR", 210, 24);
        g.fillText("CATS", 210, 36);
        if (Math.floor(t * 2) % 2) {
            g.fillStyle = "#ffd36e";
            g.font = "6px monospace";
            g.fillText("INSERT COIN", 199, 54);
        }
        tex.needsUpdate = true;
    };
    draw(0);
    return { tex, draw };
}
export function buildArcade(quality) {
    const k = makeKit(quality);
    const { group, mat, lit, box, cyl, sphere, plane, flat, add } = k;
    const wall = mat(0x1b1036, { rough: 0.95 });
    plane(8, 3.2, wall, 0, 1.6, -1.6);
    plane(4.6, 3.2, wall, -2.3, 1.6, 0.7, Math.PI / 2);
    plane(4.6, 3.2, wall, 2.4, 1.6, 0.7, -Math.PI / 2);
    flat(8, 5, mat(0xffffff, { map: carpet(), rough: 1 }), 0, 0, 0.5);
    const ceil = flat(8, 5, mat(0x0c0820), 0, 2.75, 0.5);
    ceil.rotation.x = Math.PI / 2;
    // ceiling neon strips + wall stripes
    for (const [c, z] of [[0xff4fd8, -1.0], [0x7df9ff, 0.2], [0xff4fd8, 1.4]])
        box(4.2, 0.02, 0.04, lit(c, 1.4), 0, 2.72, z);
    box(4.7, 0.03, 0.02, lit(0x7df9ff, 1.3), 0.05, 0.35, -1.585);
    box(4.7, 0.03, 0.02, lit(0xff4fd8, 1.3), 0.05, 0.42, -1.585);
    // neon sign
    const sign = plane(2.0, 0.5, lit(0xffffff, 1.15, { map: neonText("ARCADE", "#7df9ff"), transparent: true, depthWrite: false }), -0.4, 2.3, -1.58);
    sign.renderOrder = 2;
    const star = plane(0.6, 0.6, lit(0xffffff, 1.15, { map: neonText("★", "#ffd36e", 128, 128, "bold 100px sans-serif"), transparent: true, depthWrite: false }), 1.5, 2.25, -1.58);
    star.renderOrder = 2;
    // row of cabinets along the back wall, each showing a quarter of the shared screen canvas
    const scr = screens();
    const shellCols = [0x3a1d7a, 0x7a1d5a, 0x1d4a7a, 0x5a1d7a];
    for (let i = 0; i < 4; i++) {
        const cab = new THREE.Group();
        box(0.62, 1.7, 0.6, mat(shellCols[i], { rough: 0.5 }), 0, 0.85, 0, 0, cab);
        box(0.64, 0.2, 0.62, lit([0xff4fd8, 0x7df9ff, 0xffd36e, 0x4dff9c][i], 1.15), 0, 1.6, 0.01, 0, cab);
        const t = scr.tex.clone();
        t.repeat.set(0.25, 1);
        t.offset.set(i * 0.25, 0);
        t.needsUpdate = true;
        const screen = plane(0.48, 0.42, new THREE.MeshBasicMaterial({ map: t }), 0, 1.2, 0.29, 0, cab);
        screen.rotation.x = -0.12;
        screen.userData.shared = t;
        box(0.62, 0.1, 0.25, mat(0x1a1428, { rough: 0.5 }), 0, 0.92, 0.38, 0, cab);
        sphere(0.03, lit(0xff3b3b, 1.6), -0.15, 0.99, 0.4, cab);
        for (let b = 0; b < 3; b++)
            cyl(0.022, 0.022, 0.02, lit([0x7df9ff, 0xffd36e, 0x4dff9c][b], 1.6), 0.02 + b * 0.07, 0.975, 0.42, 8, cab);
        add(cab, -1.65 + i * 0.72, 0, -1.25);
    }
    const screenTextures = [];
    group.traverse((o) => { if (o.userData.shared)
        screenTextures.push(o.userData.shared); });
    // claw machine (prizes)
    const claw = new THREE.Group();
    box(0.9, 0.8, 0.8, mat(0xff7ad9, { rough: 0.4 }), 0, 0.4, 0, 0, claw);
    box(0.86, 0.9, 0.76, lit(0xc8d8ff, 0.9, { transparent: true, opacity: 0.12, depthWrite: false }), 0, 1.25, 0, 0, claw);
    box(0.9, 0.12, 0.8, lit(0xffd36e, 1.15), 0, 1.76, 0, 0, claw);
    for (const [x, z] of [[-0.43, -0.38], [0.43, -0.38], [-0.43, 0.38], [0.43, 0.38]])
        box(0.04, 0.9, 0.04, mat(0xfff2f8), x, 1.25, z, 0, claw);
    const plushCols = [0xffd36e, 0x7df9ff, 0xff9de6, 0x8a5cff, 0x4dff9c, 0xff8a3d];
    const r = prng(9);
    for (let i = 0; i < 14; i++)
        sphere(0.08, mat(plushCols[i % 6]), (r() - 0.5) * 0.6, 0.86 + r() * 0.12, (r() - 0.5) * 0.55, claw);
    const clawHead = new THREE.Group();
    clawHead.position.set(0, 1.55, 0);
    claw.add(clawHead);
    cyl(0.008, 0.008, 0.25, mat(0xc9c4d6, { metal: 0.7, rough: 0.3 }), 0, 0.05, 0, 6, clawHead);
    for (let i = 0; i < 3; i++) {
        const f = box(0.015, 0.1, 0.015, mat(0xc9c4d6, { metal: 0.7, rough: 0.3 }), Math.cos(i * 2.1) * 0.04, -0.1, Math.sin(i * 2.1) * 0.04, 0, clawHead);
        f.rotation.z = 0.3;
    }
    add(claw, 1.85, 0, -1.1);
    // racing cabinet with a seat (front left; she sits facing the screen)
    const race = new THREE.Group();
    box(0.8, 1.3, 0.5, mat(0x1d2a7a, { rough: 0.5 }), 0, 0.65, 0, 0, race);
    const rs = plane(0.66, 0.45, new THREE.MeshBasicMaterial({ map: scr.tex }), 0, 1.0, 0.255, 0, race);
    rs.rotation.x = -0.1;
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.02, 8, 20), mat(0x2a2433));
    wheel.position.set(0, 0.85, 0.35);
    wheel.rotation.x = -0.9;
    race.add(wheel);
    box(0.6, 0.15, 0.25, mat(0x1d2a7a), 0, 0.72, 0.32, 0, race);
    add(race, -1.45, 0, 0.25, 0);
    // the seat (faces the racing screen, i.e. away from the webcam)
    const seat = new THREE.Group();
    box(0.5, 0.12, 0.5, mat(0x2a2433, { rough: 0.6 }), 0, 0.39, 0, 0, seat);
    box(0.5, 0.6, 0.12, mat(0xff4fd8, { rough: 0.6 }), 0, 0.7, 0.24, 0, seat);
    box(0.4, 0.33, 0.4, mat(0x1a1428), 0, 0.165, 0, 0, seat);
    add(seat, -1.45, 0, 1.0);
    // lounge sofa (right front, faces the middle of the room)
    const sofa = mat(0x5a2d9e, { rough: 0.8 });
    box(0.55, 0.4, 1.3, sofa, 1.95, 0.2, 0.95);
    box(0.18, 0.75, 1.3, sofa, 2.2, 0.38, 0.95);
    box(0.55, 0.5, 0.15, sofa, 1.95, 0.25, 0.32);
    box(0.55, 0.5, 0.15, sofa, 1.95, 0.25, 1.58);
    sphere(0.12, mat(0x7df9ff), 2.0, 0.5, 0.6).scale.set(1, 0.7, 0.5);
    group.add(new THREE.HemisphereLight(0x9b7cff, 0x1a0b2e, k.hi ? 0.8 : 1.3));
    const key = new THREE.DirectionalLight(0xffd6f6, k.hi ? 1.1 : 1.3);
    key.position.set(-0.6, 3.4, 1.6);
    key.target.position.set(0, 0.6, -0.8);
    group.add(key, key.target);
    const pink = new THREE.PointLight(0xff4fd8, 2.0, 4, 1.6);
    pink.position.set(-1.0, 2.0, -0.9);
    const cyan = new THREE.PointLight(0x7df9ff, 1.6, 4, 1.6);
    cyan.position.set(1.5, 1.8, -0.6);
    group.add(pink, cyan);
    k.finishShadows(key);
    let last = -1;
    return {
        group,
        keyLight: key,
        background: 0x0c0820,
        fog: { color: 0x0c0820, near: 6, far: 12 },
        update(t) {
            clawHead.position.x = Math.sin(t * 0.4) * 0.25;
            clawHead.position.z = Math.cos(t * 0.33) * 0.2;
            if (t - last < 0.1)
                return; // screens at 10 fps
            last = t;
            scr.draw(t);
            for (const tx of screenTextures)
                tx.needsUpdate = true;
        },
    };
}
