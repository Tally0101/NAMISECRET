/**
 * Nami's bedroom: a cheap, cosy placeholder environment.
 * All geometry is primitives and all textures are drawn on canvases at
 * startup, so there are no asset licences to worry about and it stays light
 * on integrated graphics (no shadows, ~60 draw calls).
 */
import * as THREE from "three";
import { toon } from "./rig";

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function poster(title: string, sub: string, a: string, b: string) {
  return canvasTexture(256, 360, (g) => {
    const grad = g.createLinearGradient(0, 0, 256, 360);
    grad.addColorStop(0, a);
    grad.addColorStop(1, b);
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 360);
    g.globalAlpha = 0.35;
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      g.arc(40 + ((i * 53) % 200), 60 + ((i * 97) % 240), 10 + (i % 4) * 14, 0, Math.PI * 2);
      g.fillStyle = i % 2 ? "#ffffff" : "#000000";
      g.fill();
    }
    g.globalAlpha = 1;
    g.fillStyle = "#fff";
    g.font = "bold 34px Verdana, sans-serif";
    g.textAlign = "center";
    g.fillText(title, 128, 290);
    g.font = "16px Verdana, sans-serif";
    g.fillText(sub, 128, 320);
  });
}

export interface Room {
  group: THREE.Group;
  update(t: number): void;
}

export function buildRoom(): Room {
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    group.add(m);
    return m;
  };

  // shell
  const wallTex = canvasTexture(64, 64, (g) => {
    g.fillStyle = "#3b2f5c";
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = "#43356a";
    for (let i = 0; i < 64; i += 16) g.fillRect(i, 0, 8, 64);
  });
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  wallTex.repeat.set(10, 4);
  add(new THREE.PlaneGeometry(8, 3.2), new THREE.MeshLambertMaterial({ map: wallTex }), 0, 1.6, -1.6);
  add(new THREE.PlaneGeometry(4, 3.2), new THREE.MeshLambertMaterial({ map: wallTex }), -2.2, 1.6, 0.2, Math.PI / 2);
  const floor = add(new THREE.PlaneGeometry(8, 5), new THREE.MeshLambertMaterial({ color: 0x5a4a6b }), 0, 0, 0.5);
  floor.rotation.x = -Math.PI / 2;
  const rug = add(new THREE.CircleGeometry(0.9, 24), new THREE.MeshLambertMaterial({ color: 0xff9ad5 }), 0.4, 0.005, -0.3);
  rug.rotation.x = -Math.PI / 2;

  // window with night sky
  const sky = canvasTexture(128, 128, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, "#0b0a2a");
    grad.addColorStop(1, "#3a2a6e");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#fff";
    for (let i = 0; i < 40; i++) g.fillRect((i * 37) % 128, (i * 59) % 90, 1, 1);
    g.beginPath();
    g.arc(96, 30, 10, 0, Math.PI * 2);
    g.fillStyle = "#fff6c8";
    g.fill();
  });
  add(new THREE.PlaneGeometry(0.9, 0.8), new THREE.MeshBasicMaterial({ map: sky }), -1.0, 1.9, -1.59);
  add(new THREE.BoxGeometry(0.98, 0.05, 0.06), toon(0xe9e2ff), -1.0, 1.48, -1.57);

  // bed (left) with pillow and plush
  add(new THREE.BoxGeometry(1.4, 0.35, 1.0), toon(0x6c5ce7), -1.4, 0.2, -1.0);
  add(new THREE.BoxGeometry(1.42, 0.08, 1.02), toon(0xf8c8ff), -1.4, 0.41, -1.0);
  add(new THREE.CapsuleGeometry(0.12, 0.35, 4, 8), toon(0xffffff), -1.85, 0.52, -1.0, Math.PI / 2);
  add(new THREE.SphereGeometry(0.12, 12, 10), toon(0x9ef0ff), -1.1, 0.55, -1.2);

  // desk (right) with CRT, consoles, game stack
  add(new THREE.BoxGeometry(1.3, 0.05, 0.6), toon(0xd9c6a5), 1.3, 0.75, -1.2);
  for (const x of [0.72, 1.88]) add(new THREE.BoxGeometry(0.05, 0.75, 0.55), toon(0xbfa98a), x, 0.37, -1.2);
  const crt = add(new THREE.BoxGeometry(0.55, 0.45, 0.45), toon(0xcfcac0), 1.1, 1.0, -1.25);
  const screenTex = canvasTexture(128, 96, () => {});
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.33), new THREE.MeshBasicMaterial({ map: screenTex }));
  screen.position.set(0, 0.01, 0.226);
  crt.add(screen);
  add(new THREE.BoxGeometry(0.3, 0.07, 0.25), toon(0x2b2b33), 1.6, 0.81, -1.15); // black console
  add(new THREE.BoxGeometry(0.18, 0.04, 0.16), toon(0x8b8fa3), 1.65, 0.865, -1.15);
  for (let i = 0; i < 6; i++) {
    add(new THREE.BoxGeometry(0.14, 0.015, 0.19), toon([0x222244, 0x3366ff, 0x111111, 0xcc3344][i % 4]),
      1.75, 0.785 + i * 0.016, -1.38, (i % 3) * 0.08);
  }

  // posters (original artwork, no third-party IP)
  add(new THREE.PlaneGeometry(0.45, 0.63), new THREE.MeshBasicMaterial({ map: poster("LAUNDR0MAT", "a haunted wash cycle", "#ff6fc1", "#3b1c6e") }), 0.25, 2.0, -1.59);
  add(new THREE.PlaneGeometry(0.4, 0.56), new THREE.MeshBasicMaterial({ map: poster("BREAK//CORE", "live @ basement", "#29e3c2", "#1b2a6b") }), 0.85, 2.05, -1.59);
  add(new THREE.PlaneGeometry(0.4, 0.56), new THREE.MeshBasicMaterial({ map: poster("Y2K FOREVER", "frutiger dreams", "#7ab8ff", "#f3f7ff") }), -2.19, 1.9, -0.6, Math.PI / 2);

  // fairy lights along the top of the wall
  const bulbs: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < 26; i++) {
    const x = -2.0 + i * 0.16;
    const y = 2.55 - Math.sin((i / 25) * Math.PI * 3) * 0.06;
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff0b3 });
    bulbs.push(mat);
    add(new THREE.SphereGeometry(0.018, 6, 4), mat, x, y, -1.55);
  }

  // LED strip glow under the desk
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xff4fd8 });
  add(new THREE.BoxGeometry(1.25, 0.015, 0.015), ledMat, 1.3, 0.72, -0.92);

  // lights: warm ambient + pink/cyan accents (no shadows: iGPU friendly)
  group.add(new THREE.HemisphereLight(0xffe7f7, 0x2a1f40, 1.4));
  const key = new THREE.DirectionalLight(0xfff1e6, 1.6);
  key.position.set(0.6, 2.2, 2.0);
  group.add(key);
  const pink = new THREE.PointLight(0xff5fcf, 2.5, 4, 1.5);
  pink.position.set(1.4, 0.9, -0.6);
  group.add(pink);
  const cyan = new THREE.PointLight(0x55e6ff, 1.8, 4, 1.5);
  cyan.position.set(-1.4, 1.8, -0.4);
  group.add(cyan);
  const tvGlow = new THREE.PointLight(0x7da8ff, 1.2, 2.5, 2);
  tvGlow.position.set(1.1, 1.0, -0.8);
  group.add(tvGlow);

  // animated CRT: idle "title screen" with scanlines
  const sctx = (screenTex.image as HTMLCanvasElement).getContext("2d")!;
  let lastDraw = -1;
  return {
    group,
    update(t: number) {
      ledMat.color.setHSL((t * 0.03) % 1, 0.85, 0.6);
      bulbs.forEach((m, i) => m.color.setHSL(0.13, 1, 0.65 + 0.2 * Math.sin(t * 2 + i)));
      tvGlow.intensity = 1.0 + 0.3 * Math.sin(t * 13) * Math.sin(t * 3.1);
      if (t - lastDraw < 0.1) return; // redraw the CRT at 10 fps
      lastDraw = t;
      sctx.fillStyle = "#0d0d2b";
      sctx.fillRect(0, 0, 128, 96);
      sctx.fillStyle = "#ff6fc1";
      sctx.font = "bold 14px monospace";
      sctx.fillText("LAUNDR0MAT", 22, 40);
      if (Math.floor(t * 2) % 2) { sctx.fillStyle = "#fff"; sctx.font = "9px monospace"; sctx.fillText("PRESS START", 34, 64); }
      sctx.fillStyle = "rgba(0,0,0,0.35)";
      for (let y = (t * 20) % 3; y < 96; y += 3) sctx.fillRect(0, y, 128, 1);
      screenTex.needsUpdate = true;
    },
  };
}
