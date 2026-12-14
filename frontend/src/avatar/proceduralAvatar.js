/**
 * Placeholder Nami built from primitives so the app always has a character,
 * even with no VRM file. Stylised, cel-shaded, low-poly (PS2-era budget):
 * dark hair with a pink streak, cat-ear gaming headset, oversized hoodie.
 * Replace with a real VRM by dropping one into assets/avatars (see README).
 */
import * as THREE from "three";
import { disposeTree, toon } from "./rig";
const C = {
    skin: 0xf7d6c6,
    hair: 0x2a2140,
    streak: 0xff6fc1,
    hoodie: 0xb9a7ff,
    trim: 0x2d2a4a,
    headset: 0x8af5d8,
    iris: 0x7a4dff,
    mouth: 0x7a2f45,
    blush: 0xff7a9c,
};
export class ProceduralAvatar {
    kind = "procedural";
    root = new THREE.Group();
    body = new THREE.Group();
    chest = new THREE.Group();
    head = new THREE.Group();
    eyes = [];
    pupils = [];
    brows = [];
    mouth;
    smile;
    blush = [];
    ledMat;
    t = 0;
    constructor() {
        const seg = 20;
        this.root.add(this.body);
        this.body.add(this.chest);
        // torso: oversized hoodie + hood bunched behind neck
        const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.28, 6, seg), toon(C.hoodie));
        torso.scale.set(1.0, 1, 0.68);
        torso.position.y = 1.05;
        this.chest.add(torso);
        const hood = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.045, 8, seg), toon(C.hoodie));
        hood.rotation.x = Math.PI / 2.3;
        hood.position.set(0, 1.3, -0.04);
        this.chest.add(hood);
        for (const s of [-1, 1]) {
            const string = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 4), toon(C.trim));
            string.position.set(0.04 * s, 1.2, 0.12);
            this.chest.add(string);
            const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.3, 4, 10), toon(C.hoodie));
            arm.position.set(0.25 * s, 1.0, 0);
            arm.rotation.z = 0.12 * s;
            this.chest.add(arm);
        }
        // pixel heart print
        const print = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.07), new THREE.MeshBasicMaterial({ color: C.streak }));
        print.position.set(0.07, 1.1, 0.138);
        print.rotation.z = Math.PI / 4;
        this.chest.add(print);
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.1, 10), toon(C.skin));
        neck.position.y = 1.36;
        this.chest.add(neck);
        // head pivots at the top of the neck
        this.head.position.y = 1.41;
        this.head.scale.setScalar(1.25); // anime proportions: bigger head
        this.chest.add(this.head);
        const face = new THREE.Mesh(new THREE.SphereGeometry(0.105, seg, 16), toon(C.skin));
        face.scale.set(0.95, 1.05, 0.92);
        face.position.y = 0.09;
        this.head.add(face);
        // chin taper for an anime face shape
        const chin = new THREE.Mesh(new THREE.SphereGeometry(0.07, seg, 12), toon(C.skin));
        chin.position.set(0, 0.035, 0.018);
        chin.scale.set(1.05, 0.85, 1.0);
        this.head.add(chin);
        // hair: back volume, bangs, side locks, pink streak
        const hairMat = toon(C.hair);
        const back = new THREE.Mesh(new THREE.SphereGeometry(0.125, seg, 16), hairMat);
        back.scale.set(1.0, 1.08, 0.9);
        back.position.set(0, 0.11, -0.05);
        this.head.add(back);
        // long hair falls behind the shoulders: back half of a tapered tube only
        const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.1, 0.26, seg, 1, true, Math.PI / 2, Math.PI), toon(C.hair, { side: THREE.DoubleSide }));
        lower.position.set(0, -0.03, -0.035);
        this.head.add(lower);
        for (let i = -3; i <= 3; i++) {
            const isStreak = i === 2;
            const bang = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.11, 5), isStreak ? toon(C.streak) : hairMat);
            bang.rotation.x = Math.PI + 0.35;
            bang.rotation.z = i * 0.08;
            bang.position.set(i * 0.027, 0.15, 0.085 - Math.abs(i) * 0.008);
            this.head.add(bang);
        }
        for (const s of [-1, 1]) {
            const lock = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.2, 5), s > 0 ? toon(C.streak) : hairMat);
            lock.rotation.x = Math.PI;
            lock.position.set(0.095 * s, 0.0, 0.03);
            this.head.add(lock);
        }
        // cat-ear headset
        const hsMat = toon(C.headset);
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.012, 6, seg, Math.PI), hsMat);
        band.position.y = 0.1;
        this.head.add(band);
        this.ledMat = new THREE.MeshBasicMaterial({ color: C.streak });
        for (const s of [-1, 1]) {
            const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.035, seg), hsMat);
            cup.rotation.z = Math.PI / 2;
            cup.position.set(0.128 * s, 0.08, 0);
            this.head.add(cup);
            const led = new THREE.Mesh(new THREE.CircleGeometry(0.025, seg), this.ledMat);
            led.position.set(0.147 * s, 0.08, 0);
            led.rotation.y = (Math.PI / 2) * s;
            this.head.add(led);
            const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.07, 4), hsMat);
            ear.position.set(0.085 * s, 0.235, -0.01);
            ear.rotation.z = -0.35 * s;
            this.head.add(ear);
        }
        // eyes: white + iris + pupil + highlight, grouped so blinking squashes them
        for (const s of [-1, 1]) {
            const eye = new THREE.Group();
            eye.position.set(0.04 * s, 0.085, 0.092);
            eye.rotation.y = 0.2 * s;
            const white = new THREE.Mesh(new THREE.CircleGeometry(0.024, seg), new THREE.MeshBasicMaterial({ color: 0xffffff }));
            white.scale.set(1, 1.25, 1);
            eye.add(white);
            const pupilGroup = new THREE.Group();
            const iris = new THREE.Mesh(new THREE.CircleGeometry(0.017, seg), new THREE.MeshBasicMaterial({ color: C.iris }));
            iris.scale.set(1, 1.2, 1);
            iris.position.z = 0.001;
            const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.008, seg), new THREE.MeshBasicMaterial({ color: 0x140b2a }));
            pupil.position.z = 0.002;
            const shine = new THREE.Mesh(new THREE.CircleGeometry(0.005, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
            shine.position.set(0.006, 0.008, 0.003);
            pupilGroup.add(iris, pupil, shine);
            eye.add(pupilGroup);
            const lash = new THREE.Mesh(new THREE.PlaneGeometry(0.054, 0.007), new THREE.MeshBasicMaterial({ color: 0x1a1025 }));
            lash.position.set(0, 0.03, 0.003);
            lash.rotation.z = -0.15 * s;
            eye.add(lash);
            this.head.add(eye);
            this.eyes.push(eye);
            this.pupils.push(pupilGroup);
            const brow = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.007), new THREE.MeshBasicMaterial({ color: C.hair }));
            brow.position.set(0.042 * s, 0.135, 0.1);
            brow.rotation.y = 0.2 * s;
            this.head.add(brow);
            this.brows.push(brow);
            const blush = new THREE.Mesh(new THREE.CircleGeometry(0.018, 12), new THREE.MeshBasicMaterial({ color: C.blush, transparent: true, opacity: 0, depthWrite: false }));
            blush.scale.set(1.5, 0.7, 1);
            blush.position.set(0.058 * s, 0.045, 0.094);
            blush.rotation.y = 0.35 * s;
            this.head.add(blush);
            this.blush.push(blush);
        }
        // mouth: open shape + closed smile line
        this.mouth = new THREE.Mesh(new THREE.CircleGeometry(0.014, seg), new THREE.MeshBasicMaterial({ color: C.mouth }));
        this.mouth.position.set(0, 0.022, 0.1);
        this.head.add(this.mouth);
        this.smile = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0022, 4, 12, Math.PI), new THREE.MeshBasicMaterial({ color: C.mouth }));
        this.smile.rotation.z = Math.PI;
        this.smile.position.set(0, 0.03, 0.101);
        this.head.add(this.smile);
    }
    focusPoint(target) {
        return this.head.getWorldPosition(target).add(new THREE.Vector3(0, 0.08, 0));
    }
    apply(p) {
        this.head.rotation.set(p.head.pitch, p.head.yaw, p.head.roll);
        this.chest.rotation.set(p.spine.pitch, 0, p.spine.roll);
        this.body.position.set(0, p.bounce, p.lean * 0.03);
        this.chest.scale.set(1 + p.breath * 0.01, 1 + p.breath * 0.006, 1 + p.breath * 0.012);
        const f = p.face;
        const open = Math.max(1 - p.blink, 0.06) * (1 - f.happy * 0.25) * (1 + f.surprised * 0.25);
        for (const e of this.eyes)
            e.scale.set(1, open, 1);
        this.pupils.forEach((g) => g.position.set(p.gaze.x * 0.006, p.gaze.y * 0.006, 0));
        // brows: angry slants inward/down, sad tilts up in the middle, surprise lifts
        this.brows.forEach((b, i) => {
            const s = i === 0 ? -1 : 1;
            b.position.y = 0.135 + f.surprised * 0.012 - f.angry * 0.006 + f.sad * 0.004;
            b.rotation.z = s * (0.04 + f.angry * 0.35 - f.sad * 0.4);
        });
        const m = p.mouth;
        const wide = 1 + m.ee * 0.5 - m.oh * 0.35 + f.happy * 0.25;
        const tall = 0.12 + m.open * 1.15 + m.oh * 0.3 + f.surprised * 0.4;
        this.mouth.scale.set(wide, tall, 1);
        this.mouth.visible = m.open > 0.04 || f.surprised > 0.3;
        this.smile.visible = !this.mouth.visible;
        this.smile.scale.set(1 + f.happy * 0.3, 0.4 + f.happy * 0.9 - f.sad * 1.2, 1);
        for (const b of this.blush)
            b.material.opacity = Math.min(0.7, f.blush * 0.6 + f.happy * 0.12);
    }
    update(dt) {
        this.t += dt;
        this.ledMat.color.setHSL((this.t * 0.05) % 1, 0.9, 0.65); // RGB headset, obviously
    }
    dispose() { disposeTree(this.root); }
}
