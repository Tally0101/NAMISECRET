/**
 * Runs one script mod, locked away from NAMI (idea 10, step 2).
 *
 *   NAMI page ──MessageChannel──▶ <iframe sandbox="allow-scripts" src="mod-sandbox.html">
 *                                       └─▶ Worker (the mod's code + a small `nami` API)
 *
 * The iframe has an opaque origin (no cookies, storage, or access to this page, the backend's
 * data or keys) and its own CSP: connect-src 'none' (no fetch, WebSocket, nothing online),
 * scripts only from its own hashed bootstrap and the worker blob. The worker is pinged every
 * second; if it doesn't answer for 3 s (stuck in a loop, or hogging the CPU) it is terminated.
 * Every message it sends comes back through checkModMessage (protocol.ts), cooldowns and a rate
 * limit; a mod that floods is stopped. The page never builds HTML from mod text.
 */
import { checkModMessage, COOLDOWN_MS, RateLimit, type ModAction, type ModEvent, type ModPerms } from "./protocol";

export type ModRunState = { state: "starting" | "running" | "dead"; why?: "slow" | "error" | "spam" | "stopped"; detail?: string };

export interface SandboxOptions {
  id: string;
  title: string;
  code: string;
  perms: ModPerms;
  onAction: (a: ModAction) => void;
  onState: (s: ModRunState) => void;
  /** where mod-sandbox.html is served (tests point this elsewhere) */
  url?: string;
}

export class ModSandbox {
  private frame: HTMLIFrameElement | null = null;
  private port: MessagePort | null = null;
  private limit = new RateLimit(30, 10_000);
  private last: Partial<Record<ModAction["kind"], number>> = {};
  private dead = false;

  constructor(private o: SandboxOptions) {}

  start() {
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");          // no allow-same-origin: opaque origin
    f.setAttribute("aria-hidden", "true");
    f.setAttribute("tabindex", "-1");
    f.title = `mod ${this.o.title}`;
    f.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;";
    f.src = this.o.url ?? new URL("mod-sandbox.html", document.baseURI).href;
    f.addEventListener("load", () => {
      if (this.dead || this.port) return;
      const ch = new MessageChannel();
      this.port = ch.port1;
      ch.port1.onmessage = (e) => this.fromSandbox(e.data);
      f.contentWindow?.postMessage({ type: "nami-mod-init", code: this.o.code, events: this.o.perms.events, timer_s: this.o.perms.timer_s }, "*", [ch.port2]);
    });
    this.frame = f;
    this.o.onState({ state: "starting" });
    document.body.appendChild(f);
  }

  private fromSandbox(d: { type?: string; msg?: unknown; why?: ModRunState["why"]; detail?: string }) {
    if (this.dead || !d) return;
    if (d.type === "ready") { this.o.onState({ state: "running" }); return; }
    if (d.type === "dead") { this.finish(d.why ?? "error", d.detail); return; }
    if (d.type !== "out") return;
    if (!this.limit.hit()) { this.stop("spam"); return; }
    const a = checkModMessage(d.msg, this.o.perms);
    if (!a) return;
    const now = Date.now();
    if (now - (this.last[a.kind] ?? 0) < COOLDOWN_MS[a.kind]) return;
    this.last[a.kind] = now;
    this.o.onAction(a);
  }

  /** Pass an event on, only if the mod asked for it. */
  send(name: ModEvent, data: Record<string, unknown>) {
    if (this.dead || !this.port || !this.o.perms.events.includes(name)) return;
    this.port.postMessage({ type: "event", name, data });
  }

  stop(why: ModRunState["why"] = "stopped") {
    try { this.port?.postMessage({ type: "stop" }); } catch { /* closed */ }
    this.finish(why);
  }

  private finish(why: ModRunState["why"], detail?: string) {
    if (this.dead) return;
    this.dead = true;
    this.port?.close();
    this.frame?.remove();
    this.frame = null;
    this.o.onState({ state: "dead", why, detail });
  }
}
