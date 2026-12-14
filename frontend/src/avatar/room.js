/**
 * Nami's bedroom: neon Y2K gamer room (purple/magenta night lighting).
 *
 * Layout follows the user's reference image: desk with dual monitors, mic arm,
 * lava lamp and a gaming chair on the left; game shelves with hanging vines and
 * a neon cat sign; a night-city window with blinds, curtains and star string
 * lights; a daybed with a leopard throw and plushies; a CRT on a dresser;
 * posters, a cat rug and lived-in props. Everything is original art drawn on
 * canvases and built from primitives (no third-party logos, characters or
 * downloaded assets), so there is nothing to license.
 *
 * Two quality levels (Settings → Room graphics):
 *  - "high": PBR materials, one soft shadow-casting light, bloom on the neon
 *    (the bloom pass lives in stage.ts). Neon parts use colours above 1.0 so
 *    only they bloom.
 *  - "low": Lambert materials, no shadows, no post-processing; neon glow is
 *    faked with additive sprites. Meant for weak integrated GPUs.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
function canvasTexture(w, h, draw, repeat) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repeat[0], repeat[1]);
    }
    return t;
}
/** Small deterministic PRNG so the room looks the same every launch. */
function prng(seed) {
    let s = seed;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
const NEON_PINK = "#ff4fd8";
// ---------------------------------------------------------------- textures
function glowTexture() {
    return canvasTexture(64, 64, (g) => {
        const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        r.addColorStop(0, "rgba(255,255,255,1)");
        r.addColorStop(0.35, "rgba(255,255,255,0.35)");
        r.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = r;
        g.fillRect(0, 0, 64, 64);
    });
}
/** Scale a lit material's output so its brightest channel stays at or below `max` (keeps the hue). */
export function capBrightness(m, max = 0.92) {
    m.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `outgoingLight *= min( 1.0, ${max.toFixed(3)} / max( max( outgoingLight.r, outgoingLight.g ), max( outgoingLight.b, 1e-4 ) ) );\n#include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => `cap${max}`;
    return m;
}
/** Soft dark blob used as a contact shadow under things. */
export function contactShadowTexture() {
    return canvasTexture(64, 64, (g) => {
        const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        r.addColorStop(0, "rgba(0,0,0,0.75)");
        r.addColorStop(0.6, "rgba(0,0,0,0.3)");
        r.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = r;
        g.fillRect(0, 0, 64, 64);
    });
}
/** Neon tube drawing helper: draws a path three times for a glowing look. */
function neon(g, color, width, path) {
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const [w, a, blur] of [[width * 3, 0.25, 18], [width * 1.6, 0.6, 8], [width * 0.6, 1, 0]]) {
        g.save();
        g.strokeStyle = blur ? color : "#fff";
        g.globalAlpha = a;
        g.lineWidth = w;
        g.shadowColor = color;
        g.shadowBlur = blur;
        g.beginPath();
        path();
        g.stroke();
        g.restore();
    }
}
/** Original cat-face outline (round head, pointy ears, whiskers; no bow). */
function catPath(g, cx, cy, s) {
    g.moveTo(cx - 0.9 * s, cy - 0.1 * s);
    g.lineTo(cx - 0.8 * s, cy - 0.95 * s);
    g.lineTo(cx - 0.35 * s, cy - 0.6 * s);
    g.quadraticCurveTo(cx, cy - 0.72 * s, cx + 0.35 * s, cy - 0.6 * s);
    g.lineTo(cx + 0.8 * s, cy - 0.95 * s);
    g.lineTo(cx + 0.9 * s, cy - 0.1 * s);
    g.bezierCurveTo(cx + 1.0 * s, cy + 0.7 * s, cx - 1.0 * s, cy + 0.7 * s, cx - 0.9 * s, cy - 0.1 * s);
    // eyes: start each circle ON its rim (moving to the centre drew a stray bar)
    for (const ex of [-0.42, 0.42]) {
        g.moveTo(cx + ex * s + 0.07 * s, cy);
        g.arc(cx + ex * s, cy, 0.07 * s, 0, Math.PI * 2);
    }
    // nose
    g.moveTo(cx - 0.06 * s, cy + 0.18 * s);
    g.lineTo(cx + 0.06 * s, cy + 0.18 * s);
    // whiskers
    for (const sx of [-1, 1]) {
        g.moveTo(cx + sx * 0.75 * s, cy + 0.12 * s);
        g.lineTo(cx + sx * 1.15 * s, cy + 0.05 * s);
        g.moveTo(cx + sx * 0.75 * s, cy + 0.26 * s);
        g.lineTo(cx + sx * 1.15 * s, cy + 0.3 * s);
    }
}
function neonCatSign() {
    return canvasTexture(256, 256, (g) => {
        g.clearRect(0, 0, 256, 256);
        neon(g, NEON_PINK, 5, () => catPath(g, 128, 140, 80));
    });
}
function skyline() {
    return canvasTexture(512, 320, (g, w, h) => {
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, "#1a0d3d");
        sky.addColorStop(0.55, "#6b2a8f");
        sky.addColorStop(0.8, "#d0569e");
        sky.addColorStop(1, "#ff9ac8");
        g.fillStyle = sky;
        g.fillRect(0, 0, w, h);
        g.fillStyle = "#fff";
        for (let i = 0; i < 60; i++)
            g.fillRect((i * 97) % w, (i * 53) % (h * 0.4), 1, 1);
        g.fillStyle = "rgba(255,240,250,0.9)";
        g.beginPath();
        g.arc(400, 48, 16, 0, Math.PI * 2);
        g.fill(); // moon
        const layers = [["#3a1d5c", 0.45, 1], ["#1c0f33", 0.6, 2]];
        const rnd = prng(7);
        for (const [col, minTop, layer] of layers) {
            let x = 0;
            while (x < w) {
                const bw = 22 + rnd() * 40;
                const top = h * (minTop + rnd() * 0.3) - (layer === 1 && x > w * 0.42 && x < w * 0.5 ? 90 : 0);
                g.fillStyle = col;
                g.fillRect(x, top, bw, h - top);
                if (layer === 1 && x > w * 0.42 && x < w * 0.5)
                    g.fillRect(x + bw / 2 - 2, top - 30, 4, 30);
                for (let wy = top + 6; wy < h; wy += 9)
                    for (let wx = x + 4; wx < x + bw - 4; wx += 7)
                        if (rnd() < 0.35) {
                            g.fillStyle = rnd() < 0.7 ? "#ffd98a" : "#ff9be8";
                            g.fillRect(wx, wy, 3, 4);
                        }
                x += bw + 2;
            }
        }
        g.strokeStyle = g.fillStyle = "#12081f";
        for (const [px, ph] of [[70, 0.42], [430, 0.36], [470, 0.5]]) {
            const top = h * ph;
            g.lineWidth = 5;
            g.beginPath();
            g.moveTo(px, h);
            g.quadraticCurveTo(px + 10, (h + top) / 2, px + 4, top);
            g.stroke();
            for (let a = 0; a < 7; a++) {
                const ang = -Math.PI + (a / 6) * Math.PI;
                g.lineWidth = 4;
                g.beginPath();
                g.moveTo(px + 4, top);
                g.quadraticCurveTo(px + 4 + Math.cos(ang) * 30, top - 18, px + 4 + Math.cos(ang) * 48, top + 14 + Math.abs(Math.sin(ang)) * 6);
                g.stroke();
            }
        }
    });
}
function monitorScreen(main) {
    return canvasTexture(256, 160, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, "#2a0f5e");
        bg.addColorStop(1, "#7a2fb8");
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);
        g.fillStyle = "#fff";
        for (let i = 0; i < 40; i++)
            g.fillRect((i * 37) % w, (i * 23) % (h * 0.6), 1, 1);
        if (main) {
            g.fillStyle = "#1a0a3a";
            for (let x = 0; x < w; x += 14)
                g.fillRect(x, h - 20 - ((x * 7) % 30), 12, 40);
            g.font = "bold 30px monospace";
            g.fillStyle = "#ffd6ff";
            g.shadowColor = NEON_PINK;
            g.shadowBlur = 10;
            g.fillText("NAMI♡", 40, 80);
            g.beginPath();
            g.arc(200, 50, 16, 0, Math.PI * 2);
            g.arc(208, 44, 14, 0, Math.PI * 2, true);
            g.fill();
            g.shadowBlur = 0;
            g.fillStyle = "rgba(20,8,40,0.85)"; // taskbar
            g.fillRect(0, h - 12, w, 12);
        }
        else {
            g.font = "10px monospace";
            for (let i = 0; i < 12; i++) {
                g.fillStyle = i % 3 ? "#c9a4ff" : "#7df9ff";
                g.fillText(["> build laundromat.exe", "  ok 0 warnings", "#gaming  lol gg", "♪ breakcore mix 04"][i % 4], 8, 16 + i * 12);
            }
        }
    });
}
function poster(title, sub, a, b, motif) {
    return canvasTexture(200, 280, (g, w, h) => {
        const grad = g.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, a);
        grad.addColorStop(1, b);
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
        g.strokeStyle = g.fillStyle = "rgba(255,255,255,0.85)";
        g.lineWidth = 3;
        g.beginPath();
        if (motif === "eye") {
            g.ellipse(100, 110, 60, 28, 0, 0, Math.PI * 2);
            g.stroke();
            g.beginPath();
            g.arc(100, 110, 16, 0, Math.PI * 2);
            g.fill();
        }
        if (motif === "ghost") {
            g.arc(100, 100, 40, Math.PI, 0);
            g.lineTo(140, 160);
            for (let i = 0; i < 4; i++)
                g.lineTo(130 - i * 20, 150 + (i % 2) * 10);
            g.lineTo(60, 160);
            g.closePath();
            g.fill();
        }
        if (motif === "girl") {
            g.arc(100, 95, 38, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = a;
            g.fillRect(58, 60, 84, 28);
            g.fillStyle = "#fff";
            g.fillRect(62, 150, 76, 70);
        }
        if (motif === "stars")
            for (let i = 0; i < 9; i++) {
                g.beginPath();
                g.arc(30 + (i * 47) % 150, 40 + (i * 61) % 160, 3 + (i % 3) * 3, 0, Math.PI * 2);
                g.fill();
            }
        g.fillStyle = "#fff";
        g.font = "bold 22px Verdana, sans-serif";
        g.textAlign = "center";
        g.fillText(title, w / 2, h - 46);
        g.font = "12px Verdana, sans-serif";
        g.fillText(sub, w / 2, h - 24);
        // paper sheen + slight wear at the edges
        const sheen = g.createLinearGradient(0, 0, w, h);
        sheen.addColorStop(0, "rgba(255,255,255,0.08)");
        sheen.addColorStop(0.5, "rgba(255,255,255,0)");
        g.fillStyle = sheen;
        g.fillRect(0, 0, w, h);
    });
}
function leopard() {
    return canvasTexture(256, 256, (g, w, h) => {
        g.fillStyle = "#c9935f";
        g.fillRect(0, 0, w, h);
        const r = prng(3);
        for (let i = 0; i < 70; i++) {
            const x = r() * w, y = r() * h, rad = 6 + r() * 8;
            g.fillStyle = "#7a4a2a";
            g.beginPath();
            g.ellipse(x, y, rad * 0.6, rad * 0.5, r() * 3, 0, Math.PI * 2);
            g.fill();
            g.strokeStyle = "#1e120a";
            g.lineWidth = 3;
            g.beginPath();
            g.arc(x, y, rad, r() * 2, r() * 2 + 4.2);
            g.stroke();
        }
        weave(g, w, h, 0.06);
    }, [2.5, 2]);
}
/** Fine fabric weave noise on top of whatever is drawn. */
function weave(g, w, h, strength) {
    const r = prng(11);
    for (let y = 0; y < h; y += 2) {
        g.fillStyle = `rgba(0,0,0,${strength * (0.5 + r() * 0.5)})`;
        g.fillRect(0, y, w, 1);
    }
    for (let i = 0; i < w * h * 0.03; i++) {
        g.fillStyle = r() < 0.5 ? `rgba(255,255,255,${strength})` : `rgba(0,0,0,${strength})`;
        g.fillRect(r() * w, r() * h, 1, 1);
    }
}
function fabric(base, strength = 0.08, repeat = [2, 2]) {
    return canvasTexture(128, 128, (g, w, h) => {
        g.fillStyle = base;
        g.fillRect(0, 0, w, h);
        weave(g, w, h, strength);
    }, repeat);
}
/** Warm wooden floorboards (staggered planks, grain, seams). */
function planks() {
    return canvasTexture(512, 512, (g, w, h) => {
        const r = prng(5);
        const rows = 8, rowH = h / rows;
        for (let row = 0; row < rows; row++) {
            let x = -r() * 200;
            while (x < w) {
                const len = 180 + r() * 160;
                const l = 26 + r() * 9;
                g.fillStyle = `hsl(${12 + r() * 10}, ${28 + r() * 10}%, ${l}%)`;
                g.fillRect(x, row * rowH, len, rowH);
                // grain
                for (let k = 0; k < 14; k++) {
                    g.strokeStyle = `rgba(40,20,12,${0.12 + r() * 0.15})`;
                    g.lineWidth = 0.6 + r();
                    const y0 = row * rowH + r() * rowH;
                    g.beginPath();
                    g.moveTo(x, y0);
                    g.bezierCurveTo(x + len * 0.3, y0 + (r() - 0.5) * 8, x + len * 0.7, y0 + (r() - 0.5) * 8, x + len, y0 + (r() - 0.5) * 4);
                    g.stroke();
                }
                g.fillStyle = "rgba(15,6,6,0.75)";
                g.fillRect(x, row * rowH, 2, rowH); // end seam
                x += len;
            }
            g.fillStyle = "rgba(15,6,6,0.8)";
            g.fillRect(0, row * rowH, w, 2); // long seam
        }
    }, [4, 2.5]);
}
/** Painted wall: faint roller texture so it isn't a flat colour. */
function wallPaint() {
    return canvasTexture(256, 256, (g, w, h) => {
        g.fillStyle = "#ffffff";
        g.fillRect(0, 0, w, h);
        const r = prng(9);
        for (let i = 0; i < 2600; i++) {
            g.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${0.03 + r() * 0.04})`;
            g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
        }
    }, [6, 3]);
}
function catRug() {
    return canvasTexture(512, 512, (g, w, h) => {
        const r = prng(21);
        g.fillStyle = "#2a1638";
        g.fillRect(0, 0, w, h);
        // shaggy pile: lots of short strokes
        for (let i = 0; i < 9000; i++) {
            const x = r() * w, y = r() * h, a = r() * Math.PI * 2;
            g.strokeStyle = `hsla(${280 + r() * 20}, 35%, ${12 + r() * 14}%, 0.6)`;
            g.lineWidth = 1;
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4);
            g.stroke();
        }
        g.strokeStyle = "#ecb3ef";
        g.lineWidth = 14;
        g.lineCap = "round";
        g.lineJoin = "round";
        g.beginPath();
        catPath(g, 256, 280, 140);
        g.stroke();
        // fuzz the outline so it reads as tufted yarn
        for (let i = 0; i < 2500; i++) {
            const x = r() * w, y = r() * h;
            g.fillStyle = `rgba(42,22,56,${0.25 * r()})`;
            g.fillRect(x, y, 2, 2);
        }
    });
}
function keyboardKeys() {
    return canvasTexture(256, 80, (g, w, h) => {
        g.fillStyle = "#120c1f";
        g.fillRect(0, 0, w, h);
        for (let row = 0; row < 5; row++)
            for (let k = 0; k < 15; k++) {
                const x = 4 + k * 16.6, y = 4 + row * 15;
                const hue = 270 + (k + row) * 6;
                g.fillStyle = `hsl(${hue}, 90%, 70%)`;
                g.fillRect(x, y, 14, 12);
                g.fillStyle = "#1c1430";
                g.fillRect(x + 2, y + 2, 10, 8);
            }
    });
}
function polaroid(seed) {
    return canvasTexture(64, 76, (g) => {
        const r = prng(seed);
        g.fillStyle = "#f4f0f6";
        g.fillRect(0, 0, 64, 76);
        const grd = g.createLinearGradient(0, 4, 0, 60);
        grd.addColorStop(0, `hsl(${260 + r() * 80}, 60%, ${40 + r() * 20}%)`);
        grd.addColorStop(1, `hsl(${300 + r() * 60}, 70%, ${55 + r() * 20}%)`);
        g.fillStyle = grd;
        g.fillRect(5, 5, 54, 54);
        g.fillStyle = "rgba(255,255,255,0.8)";
        for (let i = 0; i < 3; i++) {
            g.beginPath();
            g.arc(12 + r() * 40, 14 + r() * 36, 3 + r() * 7, 0, Math.PI * 2);
            g.fill();
        }
    });
}
function clockFace() {
    return canvasTexture(64, 24, (g) => {
        g.fillStyle = "#08040e";
        g.fillRect(0, 0, 64, 24);
        g.fillStyle = "#ff5fd2";
        g.font = "bold 16px monospace";
        g.fillText("02:14", 6, 18);
    });
}
export function buildRoom(quality = "high") {
    const hi = quality === "high";
    const group = new THREE.Group();
    const add = (o, x, y, z, ry = 0, parent = group) => {
        o.position.set(x, y, z);
        o.rotation.y = ry;
        parent.add(o);
        return o;
    };
    const mat = (color, o = {}) => {
        const common = { color, map: o.map ?? null, side: o.side ?? THREE.FrontSide, transparent: o.transparent ?? false, opacity: o.opacity ?? 1 };
        const em = o.emissive !== undefined ? { emissive: new THREE.Color(o.emissive), emissiveIntensity: o.emissiveIntensity ?? 1 } : {};
        if (!hi)
            return new THREE.MeshLambertMaterial({ ...common, ...em });
        const m = new THREE.MeshStandardMaterial({ ...common, ...em, roughness: o.rough ?? 0.8, metalness: o.metal ?? 0 });
        // Lit surfaces stay under the bloom threshold (1.0): only the neon (unlit, above 1) glows,
        // so a lamp or the key light can't blow the bed or the furniture out into a haze.
        if (o.emissive === undefined)
            capBrightness(m);
        return m;
    };
    /** Unlit "light-emitting" material; values above 1 bloom in high quality. */
    const lit = (color, boost = 1, extra = {}) => {
        const m = new THREE.MeshBasicMaterial({ ...extra });
        m.color.set(color).multiplyScalar(hi ? boost : 1);
        return m;
    };
    const mesh = (geo, m, x, y, z, ry = 0, parent) => add(new THREE.Mesh(geo, m), x, y, z, ry, parent);
    const box = (w, h, d, m, x, y, z, ry = 0, parent) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z, ry, parent);
    /** Rounded box: soft edges catch light and read as real furniture. */
    const rbox = (w, h, d, radius, m, x, y, z, ry = 0, parent) => mesh(new RoundedBoxGeometry(w, h, d, hi ? 3 : 2, Math.min(radius, w / 2, h / 2, d / 2) - 1e-4), m, x, y, z, ry, parent);
    const cyl = (rt, rb, h, m, x, y, z, seg = 16, parent) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z, 0, parent);
    const sphere = (r, m, x, y, z, parent) => mesh(new THREE.SphereGeometry(r, hi ? 20 : 12, hi ? 14 : 8), m, x, y, z, 0, parent);
    const plane = (w, h, m, x, y, z, ry = 0, parent) => mesh(new THREE.PlaneGeometry(w, h), m, x, y, z, ry, parent);
    const noShadow = (o) => { o.userData.noShadow = true; return o; };
    const glowTex = glowTexture();
    const glows = [];
    let herX = 0, herZ = 0;
    const glow = (color, size, x, y, z, opacity = 0.6) => {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({
            map: glowTex, color, transparent: true, opacity: hi ? opacity * 0.55 : opacity, blending: THREE.AdditiveBlending, depthWrite: false,
        }));
        s.scale.set(size, size, 1);
        // Drawn before everything else see-through: her VRoid clothes don't write depth, so a
        // glow behind her would otherwise be added on top of her (the white blow-out at the CRT).
        s.renderOrder = -1;
        glows.push({ s, base: s.material.opacity });
        return noShadow(add(s, x, y, z));
    };
    const shadowTex = contactShadowTexture();
    /** Soft contact shadow on the floor (sells "standing on the floor" in both qualities). */
    const contact = (w, d, x, z, opacity = 0.55) => {
        const p = plane(w, d, new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity, depthWrite: false }), x, 0.004, z);
        p.rotation.x = -Math.PI / 2;
        p.renderOrder = 1;
        return noShadow(p);
    };
    const frameMat = mat(0x0e0a14, { rough: 0.5 });
    const framed = (tex, w, h, x, y, z, ry) => {
        const g = new THREE.Group();
        rbox(w + 0.03, h + 0.03, 0.015, 0.004, frameMat, 0, 0, 0, 0, g);
        plane(w, h, mat(0xffffff, { map: tex, rough: 0.35 }), 0, 0, 0.0085, 0, g);
        add(g, x, y, z, ry);
    };
    // Layout (matches the reference): desk + chair on the left with game shelves
    // and the neon cat above; a wooden cubby unit with the CRT in the middle; the
    // window back-right with the bed coming out from under it toward the viewer;
    // posters covering the right wall; a low table in the front-right corner.
    // ------------------------------------------------------------ shell
    const paint = wallPaint();
    const wallMat = mat(0x4a2f6e, { map: paint, rough: 0.95 });
    const back = plane(8, 3.2, wallMat, 0, 1.6, -1.6);
    const left = plane(4.5, 3.2, wallMat, -2.3, 1.6, 0.6, Math.PI / 2);
    const right = plane(4.5, 3.2, wallMat, 2.4, 1.6, 0.6, -Math.PI / 2);
    const floor = plane(8, 5, mat(0xa58a88, { map: planks(), rough: 0.5 }), 0, 0, 0.5);
    floor.rotation.x = -Math.PI / 2;
    const ceiling = plane(8, 5, mat(0x24163a, { rough: 1 }), 0, 2.75, 0.5);
    ceiling.rotation.x = Math.PI / 2;
    noShadow(ceiling);
    const trimMat = mat(0x2a1a3e, { rough: 0.6 });
    box(4.7, 0.09, 0.02, trimMat, 0.05, 0.045, -1.59);
    box(0.02, 0.09, 4.5, trimMat, -2.29, 0.045, 0.6);
    box(0.02, 0.09, 4.5, trimMat, 2.39, 0.045, 0.6);
    const ledMat = lit(0xff4fd8, 2.2);
    noShadow(box(4.7, 0.012, 0.012, ledMat, 0.05, 2.7, -1.58));
    noShadow(box(0.012, 0.012, 4.5, ledMat, -2.28, 2.7, 0.6));
    noShadow(box(0.012, 0.012, 4.5, ledMat, 2.38, 2.7, 0.6));
    glow(0xff4fd8, 2.2, 0, 2.65, -1.5, 0.18);
    // shaggy cat rug in the middle of the floor
    const rug = mesh(new THREE.CylinderGeometry(1, 1, 0.016, 48, 1, true), mat(0x24122f, { rough: 1 }), -0.15, 0.008, 0.15);
    rug.scale.set(0.95, 1, 0.72);
    const rugTop = mesh(new THREE.CircleGeometry(1, 48), mat(0xffffff, { map: catRug(), rough: 1 }), 0, 0.0081, 0, 0, rug);
    rugTop.rotation.set(-Math.PI / 2, 0, Math.PI);
    rugTop.userData.noCast = true;
    rug.userData.noCast = true;
    const handleMat = mat(0x3a2f4a, { metal: 0.7, rough: 0.3 });
    const chrome = mat(0x1a1720, { metal: 0.8, rough: 0.3 });
    const woodMat = mat(0x8a5f4a, { rough: 0.55 });
    const woodDark = mat(0x4a3228, { rough: 0.7 });
    const q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    const m4 = new THREE.Matrix4();
    const col = new THREE.Color();
    // ------------------------------------------------------------ window (back-right)
    const winX = 1.4, winY = 1.6;
    plane(1.25, 0.95, new THREE.MeshBasicMaterial({ map: skyline() }), winX, winY, -1.595);
    const frame = mat(0x2a1d3a, { rough: 0.5 });
    box(1.37, 0.06, 0.07, frame, winX, winY + 0.5, -1.565);
    box(1.45, 0.05, 0.16, frame, winX, winY - 0.5, -1.53); // sill
    box(0.05, 0.98, 0.07, frame, winX - 0.66, winY, -1.565);
    box(0.05, 0.98, 0.07, frame, winX + 0.66, winY, -1.565);
    box(0.03, 0.95, 0.04, frame, winX, winY, -1.575);
    const slatMat = mat(0x5a4078, { rough: 0.6 });
    for (let i = 0; i < 12; i++)
        box(1.28, 0.012, 0.035, slatMat, winX, winY + 0.45 - i * 0.026, -1.555).rotation.x = 0.6;
    box(1.3, 0.02, 0.04, slatMat, winX, winY + 0.15, -1.55); // bottom rail of the half-lowered blinds
    glow(0xd05cff, 1.8, winX, winY - 0.2, -1.5, 0.25);
    // star string lights: from above the middle shelf across the window
    const starShape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.018 : 0.042, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
        if (i === 0)
            starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else
            starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const starMat = lit(0xffd76a, 1.6);
    const stars = new THREE.InstancedMesh(new THREE.ShapeGeometry(starShape), starMat, 16);
    const starPts = [];
    for (let i = 0; i < 16; i++) {
        const u = i / 15, x = 0.35 + u * 1.95, y = 2.42 - Math.sin(u * Math.PI * 2.5) ** 2 * 0.12;
        stars.setMatrixAt(i, m4.makeTranslation(x, y - 0.04, -1.56));
        starPts.push(new THREE.Vector3(x, y, -1.565));
    }
    noShadow(stars);
    group.add(stars);
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(starPts), new THREE.LineBasicMaterial({ color: 0x1a1022 })));
    // ------------------------------------------------------------ game shelves + neon cat (above the desk)
    const shelfMat = mat(0xeee6fa, { rough: 0.5 });
    const cases = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.19, 0.14), mat(0xffffff, { rough: 0.35 }), 120);
    const caseColors = [0x15131c, 0x23203a, 0x0d0d14, 0x2b2350, 0x3b1530, 0x1d2a4a, 0xd9d4e6];
    let n = 0;
    for (const shelfY of [1.6, 2.02]) {
        rbox(1.25, 0.035, 0.26, 0.008, shelfMat, -1.65, shelfY, -1.46);
        for (const bx of [-2.15, -1.15])
            box(0.02, 0.12, 0.02, mat(0x2b2238, { metal: 0.5, rough: 0.4 }), bx, shelfY - 0.07, -1.56);
        let x = -2.22;
        while (x < -1.25 && n < 120) {
            if ((n * 7) % 23 === 0) {
                cases.setMatrixAt(n, m4.makeScale(0, 0, 0));
                x += 0.06;
                n++;
                continue;
            } // gap (an unset instance would sit at the origin: that was the "bar" in the rug)
            cases.setMatrixAt(n, m4.compose(p.set(x, shelfY + 0.113, -1.45), q.identity(), sc.set(1, 1, 1)));
            cases.setColorAt(n, col.setHex(caseColors[(n * 5) % caseColors.length]));
            x += 0.033;
            n++;
        }
    }
    cases.count = n;
    group.add(cases);
    for (let i = 0; i < 3; i++)
        rbox(0.2, 0.03, 0.15, 0.004, mat([0xb48cff, 0xff8ad8, 0x2b2350][i], { rough: 0.7 }), -1.15, 1.635 + i * 0.031, -1.45, 0.1 * i);
    const fig = new THREE.Group();
    cyl(0.03, 0.035, 0.01, mat(0x111111), 0, 0.005, 0, 12, fig);
    mesh(new THREE.CapsuleGeometry(0.018, 0.05, 4, 8), mat(0x7df9ff, { rough: 0.3 }), 0, 0.05, 0, 0, fig);
    sphere(0.02, mat(0xffe0f0, { rough: 0.4 }), 0, 0.1, 0, fig);
    add(fig, -1.15, 2.04, -1.44);
    rbox(0.14, 0.09, 0.14, 0.01, mat(0x16121e, { rough: 0.4 }), -1.15, 1.75, -1.45); // console box
    const catSign = noShadow(plane(0.5, 0.5, lit(0xffffff, 1.9, { map: neonCatSign(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), -0.82, 2.33, -1.578));
    noShadow(rbox(0.54, 0.54, 0.01, 0.02, mat(0xffffff, { transparent: true, opacity: 0.08, rough: 0.1 }), -0.82, 2.33, -1.588));
    const catGlow = glow(0xff3fd2, 1.1, -0.82, 2.32, -1.5, 0.45);
    // vines from the shelves and over the CRT
    const leafGeo = new THREE.CircleGeometry(0.024, 6);
    leafGeo.scale(1, 1.5, 1);
    const leaves = new THREE.InstancedMesh(leafGeo, mat(0x6a9a3e, { side: THREE.DoubleSide, rough: 0.7 }), 360);
    let li = 0;
    const vine = (x0, y0, z0, len) => {
        for (let k = 0; k < len && li < 360; k++) {
            p.set(x0 + Math.sin(k * 0.9) * 0.035 + (k % 2 ? 0.025 : -0.025), y0 - k * 0.05, z0 + 0.012 * Math.sin(k));
            e.set(0.3 * Math.sin(k * 1.3), 0.6 * Math.cos(k), (k % 2 ? 1 : -1) * 0.7);
            sc.setScalar(0.8 + ((k * 13) % 5) * 0.08);
            leaves.setMatrixAt(li, m4.compose(p, q.setFromEuler(e), sc));
            leaves.setColorAt(li, col.setHSL(0.25 + (k % 3) * 0.03, 0.5, 0.4 + (k % 2) * 0.08));
            li++;
        }
    };
    vine(-2.2, 2.0, -1.32, 14);
    vine(-1.75, 2.0, -1.32, 8);
    vine(-1.3, 2.0, -1.32, 16);
    vine(-2.0, 1.58, -1.32, 9);
    vine(-1.45, 1.58, -1.32, 6);
    vine(-0.5, 1.72, -1.33, 18);
    vine(0.32, 1.72, -1.33, 22);
    vine(-0.1, 2.6, -1.52, 10);
    vine(0.6, 2.6, -1.52, 12);
    vine(2.2, 2.55, -1.52, 16);
    leaves.count = li;
    group.add(leaves);
    // ------------------------------------------------------------ desk (left, along the back wall)
    const deskMat = mat(0xe6def2, { rough: 0.45 });
    rbox(1.52, 0.04, 0.62, 0.012, deskMat, -1.5, 0.76, -1.27);
    rbox(0.04, 0.74, 0.56, 0.01, deskMat, -2.24, 0.37, -1.27);
    rbox(0.42, 0.74, 0.56, 0.01, deskMat, -0.97, 0.37, -1.27); // drawer unit on the right
    for (let i = 0; i < 4; i++) {
        rbox(0.38, 0.16, 0.015, 0.006, mat(0xd9cfe8, { rough: 0.45 }), -0.97, 0.1 + i * 0.178, -0.985);
        rbox(0.12, 0.012, 0.015, 0.005, handleMat, -0.97, 0.15 + i * 0.178, -0.97);
    }
    const deskPad = plane(0.95, 0.38, mat(0x1d1430, { rough: 0.95 }), -1.5, 0.7815, -1.12);
    deskPad.rotation.x = -Math.PI / 2;
    rbox(0.46, 0.025, 0.15, 0.006, mat(0x1b1530, { rough: 0.4 }), -1.55, 0.795, -1.07);
    const keys = noShadow(plane(0.44, 0.135, lit(0xffffff, 1.25, { map: keyboardKeys() }), -1.55, 0.8085, -1.07));
    keys.rotation.x = -Math.PI / 2;
    sphere(0.035, mat(0x221a33, { rough: 0.3 }), -1.17, 0.79, -1.07).scale.set(0.8, 0.45, 1.2);
    const bezel = mat(0x121018, { rough: 0.35, metal: 0.2 });
    const mon = (x, z, ry, main) => {
        const g = new THREE.Group();
        rbox(0.66, 0.4, 0.025, 0.012, bezel, 0, 0, 0, 0, g);
        rbox(0.3, 0.2, 0.04, 0.02, bezel, 0, 0, -0.03, 0, g);
        noShadow(plane(0.63, 0.365, lit(0xffffff, 1.15, { map: monitorScreen(main) }), 0, 0.006, 0.0135, 0, g));
        box(0.04, 0.2, 0.03, bezel, 0, -0.25, -0.04, 0, g);
        rbox(0.22, 0.015, 0.16, 0.007, bezel, 0, -0.28, -0.02, 0, g);
        add(g, x, 1.07, z, ry);
    };
    mon(-1.45, -1.42, 0, true);
    mon(-1.98, -1.2, 0.55, false); // angled in, clear of the left wall (x=-2.3) and in front of the main one
    noShadow(box(1.4, 0.01, 0.01, lit(0xb26bff, 2.4), -1.5, 0.79, -1.57));
    glow(0x9b5cff, 1.2, -1.5, 1.05, -1.45, 0.35);
    // speaker + lava lamp on the drawer side, a figure, mic arm from the left
    rbox(0.15, 0.25, 0.15, 0.02, mat(0x1a1622, { rough: 0.6 }), -1.03, 0.905, -1.4);
    mesh(new THREE.CircleGeometry(0.048, 18), mat(0x2c2a36, { rough: 0.9 }), -1.03, 0.88, -1.324);
    mesh(new THREE.CircleGeometry(0.02, 12), mat(0x2c2a36, { rough: 0.9 }), -1.03, 0.97, -1.324);
    noShadow(cyl(0.035, 0.06, 0.24, new THREE.MeshBasicMaterial({ color: 0x9b2bd6, transparent: true, opacity: 0.55 }), -0.86, 0.94, -1.2, 16));
    cyl(0.06, 0.07, 0.08, mat(0x2a2a33, { metal: 0.6, rough: 0.3 }), -0.86, 0.82, -1.2, 16);
    mesh(new THREE.ConeGeometry(0.035, 0.07, 16), mat(0x2a2a33, { metal: 0.6, rough: 0.3 }), -0.86, 1.09, -1.2);
    const blobMat = lit(0xff6ad5, 1.8);
    const blobs = [0, 1, 2].map(() => noShadow(sphere(0.022, blobMat, -0.86, 0.9, -1.2)));
    const lavaGlow = glow(0xff4fd8, 0.55, -0.86, 0.95, -1.15, 0.5);
    const fig2 = fig.clone();
    add(fig2, -1.12, 0.78, -1.3);
    const armMat = mat(0x141414, { metal: 0.6, rough: 0.35 });
    cyl(0.03, 0.03, 0.05, armMat, -2.18, 0.8, -1.5, 10);
    const a1 = box(0.018, 0.018, 0.42, armMat, -2.15, 1.0, -1.38);
    a1.rotation.x = 0.9;
    const a2 = box(0.018, 0.018, 0.4, armMat, -2.05, 1.18, -1.1);
    a2.rotation.set(-0.3, -0.45, 0);
    const mic = mesh(new THREE.CapsuleGeometry(0.034, 0.1, 4, 12), mat(0x222222, { metal: 0.3, rough: 0.3 }), -1.95, 1.12, -0.93);
    mic.rotation.x = 0.4;
    // PC tower under the desk with a glow strip
    rbox(0.2, 0.45, 0.45, 0.01, mat(0x15111d, { rough: 0.35 }), -2.05, 0.23, -1.3);
    noShadow(box(0.005, 0.38, 0.01, lit(0xff4fd8, 2.2), -1.948, 0.23, -1.08));
    // ------------------------------------------------------------ gaming chair (front-left, faces the desk)
    const chair = new THREE.Group();
    const leather = mat(0x2a2236, { rough: 0.45 });
    const leatherPink = mat(0xf3e9ff, { rough: 0.5 });
    for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        rbox(0.29, 0.035, 0.05, 0.012, chrome, Math.cos(a) * 0.14, 0.085, Math.sin(a) * 0.14, -a, chair);
        sphere(0.026, mat(0x0c0a10, { rough: 0.5 }), Math.cos(a) * 0.28, 0.03, Math.sin(a) * 0.28, chair);
    }
    cyl(0.045, 0.05, 0.12, chrome, 0, 0.15, 0, 14, chair);
    cyl(0.022, 0.022, 0.22, mat(0x9a96a6, { metal: 0.9, rough: 0.2 }), 0, 0.3, 0, 12, chair);
    rbox(0.38, 0.05, 0.36, 0.015, chrome, 0, 0.41, 0, 0, chair);
    rbox(0.52, 0.1, 0.5, 0.045, leather, 0, 0.48, 0, 0, chair);
    for (const s of [-1, 1])
        rbox(0.08, 0.08, 0.48, 0.035, leatherPink, s * 0.25, 0.53, 0, 0, chair);
    for (const s of [-1, 1]) {
        box(0.04, 0.2, 0.05, chrome, s * 0.31, 0.6, 0.02, 0, chair);
        rbox(0.08, 0.035, 0.26, 0.015, leather, s * 0.31, 0.71, -0.02, 0, chair);
    }
    const backrest = new THREE.Group();
    rbox(0.5, 0.82, 0.1, 0.045, leather, 0, 0.41, 0, 0, backrest);
    for (const s of [-1, 1])
        rbox(0.09, 0.72, 0.13, 0.04, leatherPink, s * 0.245, 0.37, -0.02, s * 0.25, backrest);
    rbox(0.28, 0.13, 0.08, 0.05, leatherPink, 0, 0.72, -0.075, 0, backrest);
    rbox(0.3, 0.12, 0.07, 0.05, leatherPink, 0, 0.2, -0.07, 0, backrest);
    noShadow(plane(0.17, 0.21, lit(0xffffff, 1.6, { map: canvasTexture(64, 80, (g) => {
            g.clearRect(0, 0, 64, 80);
            neon(g, "#ffb3ec", 2, () => {
                g.ellipse(22, 22, 6, 18, -0.15, 0, Math.PI * 2);
                g.moveTo(48, 22);
                g.ellipse(42, 22, 6, 18, 0.15, 0, Math.PI * 2);
                g.moveTo(52, 56);
                g.arc(32, 56, 20, 0, Math.PI * 2);
            });
        }), transparent: true }), 0, 0.5, 0.0515, 0, backrest));
    backrest.position.set(0, 0.52, 0.25);
    backrest.rotation.x = -0.12;
    chair.add(backrest);
    chair.name = "gamerChair"; // swivels round when she sits (stage.ts / sitting.ts)
    add(chair, -1.55, 0, -0.42, 0.55);
    contact(0.75, 0.75, -1.55, -0.42, 0.5);
    // ------------------------------------------------------------ wooden cubby unit + CRT (middle)
    const unitX = -0.1;
    rbox(1.0, 0.03, 0.4, 0.008, woodMat, unitX, 0.94, -1.38);
    rbox(1.0, 0.03, 0.4, 0.008, woodMat, unitX, 0.05, -1.38);
    for (const dx of [-0.485, 0, 0.485])
        rbox(0.03, 0.9, 0.4, 0.008, woodMat, unitX + dx, 0.495, -1.38);
    for (const y of [0.35, 0.65])
        box(0.96, 0.02, 0.38, woodMat, unitX, y, -1.38);
    box(0.98, 0.9, 0.01, woodDark, unitX, 0.495, -1.575);
    const consoleBox = (w, h, c, x, y) => rbox(w, h, 0.26, 0.012, mat(c, { rough: 0.35 }), x, y, -1.36);
    consoleBox(0.36, 0.07, 0xdedbe6, unitX - 0.24, 0.7); // grey console
    consoleBox(0.34, 0.06, 0x141418, unitX - 0.24, 0.4); // black console
    consoleBox(0.3, 0.08, 0xe9e4f2, unitX - 0.24, 0.1); // white console
    for (let i = 0; i < 6; i++)
        rbox(0.015, 0.17, 0.13, 0.003, mat(caseColors[i % caseColors.length], { rough: 0.4 }), unitX + 0.06 + i * 0.02, 0.15, -1.38);
    // a white cat plush peeking from a cubby
    const peek = new THREE.Group();
    const peekMat = mat(0xfaf6ff, { map: fabric("#ffffff", 0.08), rough: 1 });
    sphere(0.1, peekMat, 0, 0, 0, peek).scale.set(1.2, 1, 0.9);
    for (const s of [-1, 1])
        mesh(new THREE.ConeGeometry(0.03, 0.06, 4), peekMat, s * 0.07, 0.09, 0, 0, peek);
    for (const s of [-1, 1])
        noShadow(sphere(0.01, mat(0x15101c, { rough: 0.2 }), s * 0.04, 0.0, 0.088, peek));
    noShadow(sphere(0.012, mat(0xff4f9a), 0.07, 0.07, 0.05, peek)); // bow-less: a little pink flower
    add(peek, unitX + 0.24, 0.75, -1.33);
    // tiny glowing screen in the bottom-right cubby
    noShadow(plane(0.2, 0.22, lit(0xffffff, 1.4, { map: polaroid(77) }), unitX + 0.3, 0.2, -1.4));
    noShadow(box(0.96, 0.01, 0.01, lit(0xff4fd8, 2.2), unitX, 0.02, -1.18)); // LED under the unit
    // wall shelf above the CRT with a console and a box
    rbox(0.9, 0.03, 0.26, 0.008, shelfMat, unitX, 1.72, -1.47);
    consoleBox(0.3, 0.12, 0x17131f, unitX - 0.15, 1.8);
    rbox(0.14, 0.2, 0.14, 0.01, mat(0x221a33, { rough: 0.4 }), unitX + 0.22, 1.84, -1.46);
    // CRT: rounded front, tapered tube behind
    const crt = new THREE.Group();
    const shell = mat(0x2b2733, { rough: 0.45 });
    rbox(0.52, 0.44, 0.2, 0.03, shell, 0, 0, 0.1, 0, crt);
    const tube = mesh(new THREE.CylinderGeometry(0.13, 0.28, 0.2, 4, 1), shell, 0, 0.01, -0.09, 0, crt);
    tube.rotation.set(Math.PI / 2, Math.PI / 4, 0);
    tube.scale.set(1, 1, 0.82);
    rbox(0.45, 0.35, 0.02, 0.02, mat(0x0f0c14, { rough: 0.3 }), 0, 0.02, 0.2, 0, crt);
    const screenTex = canvasTexture(128, 96, () => { });
    noShadow(plane(0.4, 0.3, lit(0xffffff, 1.2, { map: screenTex }), 0, 0.02, 0.212, 0, crt));
    for (let i = 0; i < 3; i++)
        cyl(0.008, 0.008, 0.01, mat(0x5a5466), -0.18 + i * 0.03, -0.19, 0.2, 8, crt).rotation.x = Math.PI / 2;
    noShadow(sphere(0.006, lit(0x4dff9c, 2), 0.19, -0.19, 0.205, crt));
    add(crt, unitX - 0.05, 1.18, -1.4);
    glow(0x9fa8ff, 0.9, unitX, 1.2, -1.1, 0.3);
    contact(1.2, 0.55, unitX, -1.35, 0.6);
    framed(poster("STARCORE", "vol. 2", "#3a1d7a", "#ff4fd8", "stars"), 0.28, 0.4, -0.75, 1.42, -1.59, 0);
    framed(poster("MIDNIGHT", "idol club", "#ff8ad8", "#3a1d7a", "girl"), 0.24, 0.34, 0.52, 1.36, -1.59, 0);
    // ------------------------------------------------------------ nightstand + lamp
    const nsX = 0.63;
    rbox(0.34, 0.55, 0.34, 0.015, mat(0xd8d0e6, { rough: 0.5 }), nsX, 0.275, -1.4);
    box(0.3, 0.015, 0.3, mat(0xcac0da), nsX, 0.2, -1.4);
    rbox(0.24, 0.05, 0.2, 0.01, mat(0xe4e0ec, { rough: 0.4 }), nsX, 0.58, -1.42); // little console on top
    cyl(0.045, 0.055, 0.025, mat(0x2a2236, { metal: 0.5, rough: 0.3 }), nsX - 0.08, 0.618, -1.47, 16);
    cyl(0.007, 0.007, 0.16, mat(0x2a2236, { metal: 0.5, rough: 0.3 }), nsX - 0.08, 0.7, -1.47, 8);
    noShadow(mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.13, 20, 1, true), lit(0xff9ae6, 1.15, { side: THREE.DoubleSide }), nsX - 0.08, 0.82, -1.47));
    const clock = new THREE.Group();
    rbox(0.1, 0.045, 0.045, 0.01, mat(0x16121e, { rough: 0.4 }), 0, 0, 0, 0, clock);
    noShadow(plane(0.085, 0.032, lit(0xffffff, 1.5, { map: clockFace() }), 0, 0, 0.0231, 0, clock));
    add(clock, nsX + 0.08, 0.628, -1.33, -0.3);
    glow(0xff8ad8, 0.7, nsX - 0.08, 0.82, -1.4, 0.55);
    contact(0.5, 0.5, nsX, -1.38, 0.5);
    // ------------------------------------------------------------ bed (head under the window, foot toward the viewer)
    const bedX = 1.62, bedZ = -0.6, bedW = 1.45, bedL = 1.9;
    const bedFrame = mat(0x3a2a4a, { rough: 0.5 });
    rbox(bedW + 0.04, 0.22, bedL, 0.03, bedFrame, bedX, 0.17, bedZ);
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
        cyl(0.025, 0.02, 0.07, chrome, bedX + lx * (bedW / 2 - 0.05), 0.035, bedZ + lz * (bedL / 2 - 0.05), 10);
    rbox(bedW + 0.04, 0.4, 0.06, 0.03, bedFrame, bedX, 0.48, bedZ - bedL / 2 + 0.01); // low headboard
    rbox(bedW, 0.2, bedL - 0.06, 0.06, mat(0xf2ecfa, { map: fabric("#ffffff", 0.05), rough: 0.95 }), bedX, 0.38, bedZ + 0.02); // mattress
    const sheet = mat(0xcbb6e6, { map: fabric("#ffffff", 0.07, [3, 3]), rough: 0.95 });
    rbox(bedW + 0.03, 0.05, 1.35, 0.025, sheet, bedX, 0.5, bedZ + 0.25); // duvet
    rbox(0.03, 0.22, 1.35, 0.014, sheet, bedX - bedW / 2 - 0.02, 0.4, bedZ + 0.25); // duvet hanging over the side
    const throwMat = mat(0xffffff, { map: leopard(), rough: 0.95 });
    rbox(1.2, 0.045, 1.05, 0.022, throwMat, bedX - 0.1, 0.545, bedZ + 0.35); // leopard throw
    rbox(0.03, 0.3, 1.05, 0.014, throwMat, bedX - 0.72, 0.42, bedZ + 0.35); // ...draping off the side
    rbox(1.2, 0.18, 0.03, 0.014, throwMat, bedX - 0.1, 0.46, bedZ + 0.89); // ...and off the foot
    // pillows against the headboard (resting ON the mattress)
    const pillow = (x, color, tilt) => {
        const pl = rbox(0.6, 0.3, 0.16, 0.07, mat(color, { map: fabric("#ffffff", 0.06), rough: 0.95 }), x, 0.62, bedZ - bedL / 2 + 0.16);
        pl.rotation.set(-0.35, 0, tilt);
        pl.scale.set(1, 1, 0.8);
    };
    pillow(bedX - 0.35, 0xf5eefc, 0.04);
    pillow(bedX + 0.33, 0xe3d6f2, -0.04);
    const bigStar = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.075 : 0.16, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
        if (i === 0)
            bigStar.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else
            bigStar.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const starGeo = new THREE.ExtrudeGeometry(bigStar, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: hi ? 4 : 2 });
    const starPillow = mesh(starGeo, mat(0xff7ad9, { emissive: 0xff3fc8, emissiveIntensity: hi ? 0.45 : 0.25, rough: 0.9 }), bedX + 0.62, 0.7, bedZ - 0.45, -0.6);
    starPillow.rotation.x = -0.25;
    glow(0xff5fcf, 0.6, bedX + 0.62, 0.7, bedZ - 0.35, 0.35);
    // plushies SITTING on the bed in front of the pillows
    const plushBody = (m, g) => {
        sphere(0.085, m, 0, 0.075, 0, g).scale.set(1, 0.95, 0.85);
        for (const s of [-1, 1]) {
            sphere(0.028, m, s * 0.04, 0.025, 0.07, g).scale.set(1, 0.8, 1.2);
            sphere(0.022, m, s * 0.075, 0.07, 0.04, g);
        }
        sphere(0.09, m, 0, 0.205, 0.01, g).scale.set(1.15, 0.95, 0.95);
    };
    const cat = new THREE.Group();
    const catMat = mat(0x221b2c, { map: fabric("#ffffff", 0.12), rough: 1 });
    plushBody(catMat, cat);
    for (const s of [-1, 1])
        mesh(new THREE.ConeGeometry(0.034, 0.07, 4), catMat, s * 0.058, 0.295, 0, 0, cat).rotation.z = -s * 0.3;
    const tail = mesh(new THREE.TorusGeometry(0.07, 0.016, 8, 16, Math.PI * 1.1), catMat, 0.04, 0.04, -0.06, 0, cat);
    tail.rotation.set(Math.PI / 2, 0, 0.4);
    noShadow(plane(0.12, 0.045, new THREE.MeshBasicMaterial({ map: canvasTexture(64, 24, (g) => {
            g.clearRect(0, 0, 64, 24);
            g.strokeStyle = "#ff8ad8";
            g.lineWidth = 3;
            for (const cx of [14, 50]) {
                g.beginPath();
                g.moveTo(cx - 6, 6);
                g.lineTo(cx + 6, 18);
                g.moveTo(cx + 6, 6);
                g.lineTo(cx - 6, 18);
                g.stroke();
            }
        }), transparent: true }), 0, 0.21, 0.097, 0, cat));
    add(cat, bedX - 0.3, 0.52, bedZ - 0.62, 0.35);
    const bun = new THREE.Group();
    const bunMat = mat(0xfaf6ff, { map: fabric("#ffffff", 0.08), rough: 1 });
    plushBody(bunMat, bun);
    for (const s of [-1, 1]) {
        const ear = mesh(new THREE.CapsuleGeometry(0.022, 0.1, 4, 10), bunMat, s * 0.035, 0.34, -0.01, 0, bun);
        ear.rotation.z = -0.18 * s;
        ear.scale.set(1, 1, 0.6);
        cyl(0.034, 0.034, 0.025, mat(0xb26bff, { rough: 0.4 }), s * 0.103, 0.205, 0.01, 14, bun).rotation.z = Math.PI / 2;
    }
    mesh(new THREE.TorusGeometry(0.105, 0.009, 6, 18, Math.PI), mat(0x2a2236, { rough: 0.4 }), 0, 0.205, 0.01, 0, bun);
    for (const s of [-1, 1])
        noShadow(sphere(0.011, mat(0x15101c, { rough: 0.2 }), s * 0.035, 0.215, 0.09, bun));
    noShadow(sphere(0.008, mat(0xff8ac8), 0, 0.19, 0.098, bun));
    add(bun, bedX + 0.15, 0.52, bedZ - 0.62, 0.15);
    noShadow(box(bedW, 0.01, 0.01, lit(0xff4fd8, 2.2), bedX, 0.06, bedZ + bedL / 2 + 0.005)); // LED under the bed
    contact(bedW + 0.3, bedL + 0.2, bedX, bedZ, 0.45);
    // ------------------------------------------------------------ poster wall (right)
    framed(poster("SPIRAL HILL", "a quiet town", "#1a1a22", "#4a3a5a", "ghost"), 0.42, 0.58, 2.385, 2.12, -1.15, -Math.PI / 2);
    framed(poster("MECHA DUSK", "episode 26", "#f2efe6", "#c9c2d8", "eye"), 0.42, 0.58, 2.385, 2.12, -0.62, -Math.PI / 2);
    framed(poster("LAUNDR0MAT", "spin cycle of fear", "#2b0f2e", "#ff5e9a", "eye"), 0.38, 0.5, 2.385, 1.5, -1.15, -Math.PI / 2);
    framed(poster("MOON ARCADE", "insert heart", "#ffb02e", "#ff5e3a", "girl"), 0.38, 0.5, 2.385, 1.5, -0.62, -Math.PI / 2);
    framed(poster("GHOST LOOP 3", "now on disc", "#3a1d7a", "#7df9ff", "ghost"), 0.32, 0.44, 2.385, 1.82, -0.12, -Math.PI / 2);
    // ------------------------------------------------------------ low table (front-right) with neon pixel invader
    const tX = 1.68, tZ = 0.95;
    const tableMat = mat(0x3a2a48, { rough: 0.45 });
    rbox(0.8, 0.04, 0.5, 0.012, tableMat, tX, 0.4, tZ);
    rbox(0.78, 0.36, 0.46, 0.01, mat(0x2a1f36, { rough: 0.6 }), tX, 0.19, tZ);
    noShadow(plane(0.24, 0.18, lit(0xffffff, 1.9, { map: canvasTexture(48, 36, (g) => {
            g.clearRect(0, 0, 48, 36);
            const px = ["  X     X  ", "   X   X   ", "  XXXXXXX  ", " XX XXX XX ", "XXXXXXXXXXX", "X XXXXXXX X", "X X     X X", "   XX XX   "];
            g.fillStyle = "#ff6ad8";
            px.forEach((row, y) => [...row].forEach((c, x) => { if (c === "X")
                g.fillRect(2 + x * 4, 2 + y * 4, 4, 4); }));
        }), transparent: true }), tX, 0.2, tZ + 0.231));
    glow(0xff4fd8, 0.6, tX, 0.2, tZ + 0.3, 0.4);
    cyl(0.034, 0.034, 0.13, mat(0xb9b0d0, { metal: 0.85, rough: 0.25 }), tX + 0.25, 0.485, tZ - 0.05, 16);
    for (const [dx, dz] of [[-0.2, 0.05], [-0.06, 0.1]])
        mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.004, 24), mat(0xe6e0ff, { metal: 0.9, rough: 0.15 }), tX + dx, 0.422, tZ + dz);
    rbox(0.16, 0.025, 0.12, 0.005, mat(0x101014, { rough: 0.4 }), tX + 0.05, 0.433, tZ + 0.02, 0.2); // disc case
    const pad = new THREE.Group();
    rbox(0.14, 0.03, 0.08, 0.02, mat(0x8f7cff, { rough: 0.4 }), 0, 0, 0, 0, pad);
    for (const s of [-1, 1])
        sphere(0.035, mat(0x8f7cff, { rough: 0.4 }), s * 0.06, 0, 0.02, pad).scale.set(1, 0.45, 1.2);
    add(pad, tX - 0.2, 0.44, tZ - 0.12, -0.6);
    contact(1.0, 0.7, tX, tZ, 0.55);
    // ------------------------------------------------------------ props: plant, fairy lights, polaroids
    cyl(0.13, 0.1, 0.28, mat(0xf3d6ec, { rough: 0.55 }), -2.05, 0.14, 0.45, 20);
    cyl(0.12, 0.12, 0.01, mat(0x2a1a12, { rough: 1 }), -2.05, 0.275, 0.45, 20);
    const bigLeafGeo = new THREE.CircleGeometry(0.08, 10);
    bigLeafGeo.scale(0.7, 1.4, 1);
    bigLeafGeo.translate(0, 0.1, 0);
    const plantLeaves = new THREE.InstancedMesh(bigLeafGeo, mat(0x3f7a3a, { side: THREE.DoubleSide, rough: 0.6 }), 14);
    const pr = prng(31);
    for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + pr() * 0.4, h = 0.35 + pr() * 0.65;
        p.set(-2.05 + Math.cos(a) * 0.06, 0.28 + h, 0.45 + Math.sin(a) * 0.06);
        e.set(0.5 + pr() * 0.6, -a + Math.PI / 2, 0, "YXZ");
        plantLeaves.setMatrixAt(i, m4.compose(p, q.setFromEuler(e), sc.setScalar(0.8 + pr() * 0.5)));
        plantLeaves.setColorAt(i, col.setHSL(0.3, 0.45, 0.28 + pr() * 0.1));
    }
    group.add(plantLeaves);
    for (let i = 0; i < 5; i++)
        cyl(0.004, 0.004, 0.5 + i * 0.1, mat(0x2f5a2a), -2.05 + Math.cos(i) * 0.03, 0.28 + (0.5 + i * 0.1) / 2, 0.45 + Math.sin(i) * 0.03, 5);
    contact(0.45, 0.45, -2.05, 0.45, 0.6);
    const fairyPts = [];
    for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        fairyPts.push(new THREE.Vector3(-2.285, 1.75 - Math.sin(u * Math.PI * 3) ** 2 * 0.08 - Math.sin(u * Math.PI) * 0.05, -0.75 + u * 1.7));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(fairyPts), new THREE.LineBasicMaterial({ color: 0x1a1022 })));
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.012, 8, 6), lit(0xffe6a8, 2.2), fairyPts.length);
    fairyPts.forEach((v, i) => bulbs.setMatrixAt(i, m4.makeTranslation(v.x + 0.01, v.y - 0.015, v.z)));
    noShadow(bulbs);
    group.add(bulbs);
    for (let i = 0; i < 6; i++) {
        const v = fairyPts[2 + i * 4];
        const ph = plane(0.11, 0.13, mat(0xffffff, { map: polaroid(40 + i), rough: 0.4 }), v.x + 0.012, v.y - 0.1, v.z, Math.PI / 2);
        ph.rotation.z = (i % 2 ? 1 : -1) * 0.08;
        noShadow(box(0.006, 0.025, 0.012, mat(0xffb3e6), v.x + 0.016, v.y - 0.03, v.z));
    }
    glow(0xffd9a0, 1.4, -2.2, 1.7, 0.1, 0.2);
    // ------------------------------------------------------------ lights
    group.add(new THREE.HemisphereLight(0xc7a2ff, 0x1a0b2e, hi ? 0.75 : 1.25));
    const key = new THREE.DirectionalLight(0xffe6f6, hi ? 1.25 : 1.35);
    key.position.set(-0.6, 3.4, 1.4);
    key.target.position.set(0, 0.6, -0.8);
    group.add(key, key.target);
    if (hi) {
        key.castShadow = true;
        key.shadow.mapSize.set(1024, 1024);
        const sc2 = key.shadow.camera;
        sc2.left = -3;
        sc2.right = 3;
        sc2.top = 2.6;
        sc2.bottom = -2.2;
        sc2.near = 0.5;
        sc2.far = 9;
        key.shadow.bias = -0.0006;
        key.shadow.normalBias = 0.02;
        key.shadow.radius = 4;
    }
    const rim = new THREE.DirectionalLight(0xff4fd8, 0.8);
    rim.position.set(-1.0, 2.2, -1.5);
    group.add(rim);
    const signLight = new THREE.PointLight(0xff3fd2, 3.0, 3.5, 1.6);
    signLight.position.set(-0.82, 2.2, -1.2);
    const deskLight = new THREE.PointLight(0x9b5cff, 2.2, 3, 1.6);
    deskLight.position.set(-1.5, 1.1, -0.85);
    const windowLight = new THREE.PointLight(0xc25cff, 2.0, 3.5, 1.6);
    windowLight.position.set(winX, 1.5, -1.1);
    // close to the screen, not where she stands at the TV spot (z -0.88): a point light
    // inside her made her flat white
    const crtLight = new THREE.PointLight(0x8fa0ff, 0.45, 1.6, 2);
    crtLight.position.set(unitX, 1.2, -1.2);
    const lampLight = new THREE.PointLight(0xff9ad8, 1.1, 1.6, 2);
    lampLight.position.set(nsX - 0.08, 0.85, -1.25);
    group.add(signLight, deskLight, windowLight, crtLight, lampLight);
    // shadow flags: everything solid casts/receives, glows and unlit decals don't
    if (hi)
        group.traverse((o) => {
            const m = o;
            if (!m.isMesh || o.userData.noShadow)
                return;
            m.receiveShadow = true;
            m.castShadow = !o.userData.noCast && !(m.material instanceof THREE.MeshBasicMaterial);
        });
    for (const w of [back, left, right, floor, ceiling])
        w.castShadow = false;
    // ------------------------------------------------------------ animation (cheap)
    const sctx = screenTex.image.getContext("2d");
    let lastDraw = -1;
    const blobPhase = [0, 2.1, 4.2];
    const catMatBasic = catSign.material;
    const starBase = starMat.color.clone();
    return {
        group,
        keyLight: key,
        near(x, z) { herX = x; herZ = z; },
        update(t) {
            // neon sign: steady hum with a rare flicker
            const flicker = Math.sin(t * 0.7) > 0.985 ? 0.4 : 1;
            catMatBasic.opacity = flicker;
            catGlow.material.opacity = (hi ? 0.25 : 0.45) * flicker;
            signLight.intensity = 3.0 * flicker;
            starMat.color.copy(starBase).multiplyScalar(0.9 + 0.1 * Math.sin(t * 1.5));
            blobs.forEach((b, i) => {
                const u = (Math.sin(t * 0.35 + blobPhase[i]) + 1) / 2;
                b.position.y = 0.86 + u * 0.16;
                b.scale.setScalar(0.8 + 0.4 * Math.sin(t * 0.5 + i));
            });
            const lava = glows.find((g) => g.s === lavaGlow);
            if (lava)
                lava.base = (hi ? 0.25 : 0.42) + 0.08 * Math.sin(t * 0.8);
            for (const g of glows) {
                const d = Math.hypot(g.s.position.x - herX, g.s.position.z - herZ);
                const k = Math.min(1, Math.max(0, (d - 0.35) / 0.55));
                g.s.material.opacity = g.base * k * k * (3 - 2 * k);
            }
            crtLight.intensity = 0.4 + 0.1 * Math.sin(t * 13) * Math.sin(t * 3.1);
            if (t - lastDraw < 0.1)
                return; // redraw the CRT at 10 fps
            lastDraw = t;
            sctx.fillStyle = "#1a0d33";
            sctx.fillRect(0, 0, 128, 96);
            sctx.fillStyle = "#3b2a6e";
            sctx.fillRect(34, 14, 60, 64);
            sctx.fillStyle = "#f7d6c6";
            sctx.fillRect(44, 28, 40, 40);
            sctx.fillStyle = "#2a2140";
            sctx.fillRect(40, 18, 48, 14);
            sctx.fillStyle = "#7a4dff";
            const blink = Math.floor(t * 1.3) % 7 === 0;
            sctx.fillRect(52, 42, 7, blink ? 2 : 8);
            sctx.fillRect(69, 42, 7, blink ? 2 : 8);
            sctx.fillStyle = "#ff6fc1";
            sctx.fillRect(60, 58, 8, 3);
            sctx.fillStyle = "rgba(0,0,0,0.35)";
            for (let y = (t * 20) % 3; y < 96; y += 3)
                sctx.fillRect(0, y, 128, 1);
            screenTex.needsUpdate = true;
        },
    };
}
