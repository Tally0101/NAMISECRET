/**
 * Stream co-host overlay (OBS Browser Source at http://127.0.0.1:8765/overlay).
 * See-through page: Nami (no room), a speech bubble, and her voice. It shows what the co-host
 * (backend/nami/play/cohost.py) decided to say: chat replies and thank-yous, already filtered.
 * Options: ?chat=1 also shows the last filtered chat lines, ?shot=full_body for her whole body.
 */
import { Stage } from "../avatar/stage";
import { api } from "../lib/api";
import { toExpression } from "../lib/types";
import { playApi, type CoHostFeedItem } from "../play/playApi";
import { ReplyVoice } from "../voice/replyVoice";
import "./overlay.css";

const params = new URLSearchParams(location.search);
const root = document.getElementById("overlay")!;
root.innerHTML = `<div class="ov-stage"></div><div class="ov-say" hidden></div><ul class="ov-chat" ${params.get("chat") === "1" ? "" : "hidden"}></ul>`;
const host = root.querySelector<HTMLDivElement>(".ov-stage")!;
const bubble = root.querySelector<HTMLDivElement>(".ov-say")!;
const chat = root.querySelector<HTMLUListElement>(".ov-chat")!;

const stage = new Stage(host, { transparent: true });
stage.autoQuality = true;
const voice = new ReplyVoice();
stage.mouthSource = (dt) => voice.sample(dt);
stage.setShot(params.get("shot") === "full_body" ? "full_body" : "face");

api.avatars().then(async (r) => { if (r.default) await stage.loadVrm(api.avatarUrl(r.default)); }).catch(() => {});
api.ttsVoices().then((r) => {
  const def = r.voices.find((x) => x.id === r.default && x.installed);
  voice.voice = def ? def.id : "browser";
}).catch(() => { voice.voice = "browser"; });

let since = 0;
let primed = false;
const queue: CoHostFeedItem[] = [];
let talking = false;
let hideTimer = 0;

function show(item: CoHostFeedItem) {
  talking = true;
  bubble.hidden = false;
  bubble.textContent = item.text;
  if (item.expression) stage.director.express(toExpression(item.expression));
  window.clearTimeout(hideTimer);
  const done = () => {
    stage.world.dispatch({ type: "set_phase", phase: "idle" });
    hideTimer = window.setTimeout(() => { bubble.hidden = true; }, 2500);
    talking = false;
    next();
  };
  voice.speak(item.text, () => stage.world.dispatch({ type: "set_phase", phase: "speaking" }), done);
  window.setTimeout(() => { if (talking) done(); }, 20_000);   // never stall on a lost audio end
}

function next() {
  if (!talking && queue.length) show(queue.shift()!);
}

async function poll() {
  try {
    const v = await playApi.cohost(since);
    if (v.feed.length) {
      since = v.feed[v.feed.length - 1].id;
      if (primed) { queue.push(...v.feed.slice(-3)); next(); }   // don't replay old lines on load
    }
    primed = true;
    chat.innerHTML = "";
    for (const c of v.chat.slice(-5)) {
      const li = document.createElement("li");
      li.textContent = `${c.user}: ${c.text}`;   // textContent: chat can't inject markup
      chat.appendChild(li);
    }
  } catch { /* backend restarting */ }
}
void poll();
window.setInterval(poll, 1500);
