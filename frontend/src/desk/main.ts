/**
 * Nami on the game (http://127.0.0.1:8765/desk, shown in the see-through Electron window
 * from desk-overlay/). Just Nami, no room, no background. She copies what Nami is doing in
 * the NAMI app: talking (lip sync), listening/thinking, moods, gestures and her lines.
 * The app keeps the voice; this page is silent.
 * Options: ?shot=full_body for her whole body, ?bubble=0 to hide the speech bubble.
 */
import { Stage } from "../avatar/stage";
import { api, BASE } from "../lib/api";
import { toExpression, type Gesture } from "../lib/types";
import { MouthFollower, unpackMouth } from "./mirrorCore";
import { deskGazeBias } from "../avatar/gaze";
import "./desk.css";

const params = new URLSearchParams(location.search);
const root = document.getElementById("desk")!;
root.innerHTML = `<div class="dk-stage"></div><div class="dk-phase" hidden></div><div class="dk-say gone"></div>
  <div class="dk-frame"></div><div class="dk-help">Drag to move her.<br>Ctrl+Alt+N when done (clicks go to your game again).<br>Sizes and corners: right-click the NAMI tray icon.</div>`;
const host = root.querySelector<HTMLDivElement>(".dk-stage")!;
const bubble = root.querySelector<HTMLDivElement>(".dk-say")!;
const phaseTag = root.querySelector<HTMLDivElement>(".dk-phase")!;
const showBubble = params.get("bubble") !== "0";

// 30 fps cap: enough for talking and blinking, and leaves the GPU to the game
const stage = new Stage(host, { transparent: true, fps: 30 });
stage.autoQuality = true;
const mouth = new MouthFollower();
stage.mouthSource = (dt) => mouth.sample(dt, performance.now());
stage.setShot(params.get("shot") === "full_body" ? "full_body" : "face");
api.avatars().then(async (r) => { if (r.default) await stage.loadVrm(api.avatarUrl(r.default)); }).catch(() => {});

// She sits in a corner of the screen: "eye contact" means the middle of the screen (where your
// face is), not straight out of her little window. Re-aim when the window moves.
function aimAtScreenCentre() {
  const sc = screen as Screen & { availLeft?: number; availTop?: number };   // this monitor's origin (Chromium)
  stage.director.eyes.bias = deskGazeBias(
    { x: window.screenX - (sc.availLeft ?? 0), y: window.screenY - (sc.availTop ?? 0), w: window.outerWidth, h: window.outerHeight },
    { w: screen.width, h: screen.height });
}
aimAtScreenCentre();
window.setInterval(aimAtScreenCentre, 2000);

let hideTimer = 0;
function say(text: string) {
  if (!showBubble) return;
  bubble.textContent = text.length > 180 ? text.slice(0, 177).replace(/\s+\S*$/, "") + "…" : text;
  bubble.classList.remove("gone");
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => bubble.classList.add("gone"), Math.max(4000, Math.min(12000, 3000 + text.length * 55)));
}
const PHASE: Record<string, string> = { listening: "listening", thinking: "thinking…" };

function onEvent(raw: string) {
  let e: { t?: string; phase?: string; m?: unknown; text?: string; expression?: unknown; gesture?: string };
  try { e = JSON.parse(raw); } catch { return; }
  switch (e.t) {
    case "mouth": mouth.set(unpackMouth(e.m), performance.now()); break;
    case "phase":
      if (e.phase) {
        stage.world.dispatch({ type: "set_phase", phase: e.phase as never });
        phaseTag.hidden = !PHASE[e.phase];
        phaseTag.textContent = PHASE[e.phase] ?? "";
      }
      break;
    case "expr": stage.director.express(toExpression(e.expression)); break;
    case "gesture": if (e.gesture) stage.director.playGesture(e.gesture as Gesture); break;
    case "say": if (e.text) say(e.text); break;
  }
}

const source = new EventSource(`${BASE}/api/desk/stream`);
source.onmessage = (m) => onEvent(m.data);
source.onopen = () => document.body.classList.remove("offline");
source.onerror = () => document.body.classList.add("offline");   // EventSource reconnects by itself

// called by the Electron window (desk-overlay/main.cjs) when move mode turns on or off
(window as unknown as { namiDesk: object }).namiDesk = {
  setEdit: (on: boolean) => document.body.classList.toggle("edit", on),
  setShot: (s: string) => stage.setShot(s === "full_body" ? "full_body" : "face"),
};
(window as unknown as { namiStage: Stage }).namiStage = stage;
