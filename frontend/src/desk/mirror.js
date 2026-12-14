import { BASE } from "../lib/api";
import { MOUTH_HZ, MouthGate, packMouth } from "./mirrorCore";
export class DeskMirror {
    stage;
    listeners = 0;
    queue = [];
    gate = new MouthGate();
    timers = [];
    phase = "idle";
    lastExpr = null;
    lastSay = "";
    undo = [];
    constructor(stage) {
        this.stage = stage;
        const d = stage.director;
        const express = d.express.bind(d), gesture = d.playGesture.bind(d);
        let inExpress = false;
        d.express = (e) => {
            this.lastExpr = e;
            this.push({ t: "expr", expression: e });
            inExpress = true;
            try {
                return express(e);
            }
            finally {
                inExpress = false;
            }
        };
        d.playGesture = (g, opts) => {
            if (!inExpress)
                this.push({ t: "gesture", gesture: g });
            return gesture(g, opts);
        };
        this.undo.push(() => { d.express = express; d.playGesture = gesture; });
        this.undo.push(stage.world.subscribe((w, changed) => {
            if (changed.includes("phase")) {
                this.phase = w.phase;
                this.push({ t: "phase", phase: w.phase });
            }
        }));
        this.timers.push(window.setInterval(() => this.tick(), 1000 / MOUTH_HZ));
        this.timers.push(window.setInterval(() => void this.poll(), 3000));
        void this.poll();
    }
    /** A line she said (chat reply, caption, game or screen reaction). */
    say(text) {
        const t = text.trim();
        if (!t || t === this.lastSay)
            return;
        this.lastSay = t;
        this.push({ t: "say", text: t.slice(0, 600) });
    }
    push(e) {
        if (!this.listeners)
            return;
        this.queue.push(e);
        if (this.queue.length > 40)
            this.queue.splice(0, this.queue.length - 40);
    }
    tick() {
        if (!this.listeners)
            return;
        // the app window may be hidden behind the game (no frames drawn there): sample the mouth here
        const s = this.stage;
        const m = performance.now() - s.lastMouthAt < 120 ? s.lastMouth : s.mouthSource(1 / MOUTH_HZ);
        if (this.gate.shouldSend(m))
            this.queue.push({ t: "mouth", m: packMouth(m) });
        void this.flush();
    }
    sending = false;
    async flush() {
        if (this.sending || !this.queue.length)
            return;
        const events = this.queue.splice(0, 40);
        this.sending = true;
        try {
            const r = await fetch(`${BASE}/api/desk/mirror`, {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events }),
            });
            if (r.ok)
                this.setListeners((await r.json()).listeners ?? 0);
        }
        catch { /* backend restarting */ }
        finally {
            this.sending = false;
        }
    }
    async poll() {
        try {
            const r = await fetch(`${BASE}/api/desk/status`);
            if (r.ok)
                this.setListeners((await r.json()).listeners ?? 0);
        }
        catch { /* backend restarting */ }
    }
    setListeners(n) {
        const was = this.listeners;
        this.listeners = n;
        if (n > 0 && was === 0) { // a new overlay: catch it up
            this.queue.push({ t: "phase", phase: this.phase });
            if (this.lastExpr)
                this.queue.push({ t: "expr", expression: this.lastExpr });
        }
    }
    dispose() {
        this.timers.forEach((t) => window.clearInterval(t));
        this.undo.forEach((u) => u());
    }
}
/** Ask the backend to open (or close) the see-through window. */
export async function deskStart() {
    const r = await fetch(`${BASE}/api/desk/start`, { method: "POST" });
    const j = await r.json();
    if (!r.ok)
        throw new Error(typeof j.detail === "string" ? j.detail : "couldn't open the overlay");
    return j;
}
export async function deskStatus() {
    return (await fetch(`${BASE}/api/desk/status`)).json();
}
export async function deskStop() { await fetch(`${BASE}/api/desk/stop`, { method: "POST" }); }
