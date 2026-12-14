/**
 * Clip buffer: records a 9:16 picture (Nami's 3D view, plus the shared screen only while
 * screen sharing is on, plus captions and a small "made with NAMI" tag) with her voice, in
 * ~10 s WebM pieces kept in memory. Only the last few pieces are kept; nothing touches the
 * disk until Tally saves a clip. Tally's microphone is never recorded.
 */
import { API_BASE, ApiError } from "../lib/api";
import { CLIP_H, CLIP_SECONDS, CLIP_W, Captions, clipLayout, coverCrop, PIECE_MS, PieceRing, pickMime, wrap } from "./clip";
const FPS = 30;
function videoOf(stream) {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.srcObject = stream;
    void v.play().catch(() => { });
    return v;
}
export class ClipRecorder {
    src;
    captions = new Captions();
    tag = true;
    canvas = document.createElement("canvas");
    ctx;
    ring = new PieceRing();
    rec = null;
    pieceStart = 0;
    pieceTimer = 0;
    drawTimer = 0;
    namiVideo = null;
    namiCanvas = null;
    screenVideo = null;
    screenStream = null;
    out = null;
    mime;
    flush = null;
    running = false;
    constructor(src) {
        this.src = src;
        this.canvas.width = CLIP_W;
        this.canvas.height = CLIP_H;
        this.ctx = this.canvas.getContext("2d");
        this.mime = typeof MediaRecorder !== "undefined" ? pickMime((m) => MediaRecorder.isTypeSupported(m)) : null;
    }
    get supported() { return !!this.mime; }
    start() {
        if (this.running)
            return;
        if (!this.mime)
            throw new Error("This window can't record video");
        this.running = true;
        this.out = this.canvas.captureStream(FPS);
        this.addVoice();
        this.drawTimer = window.setInterval(() => this.draw(), 1000 / FPS);
        this.newPiece();
    }
    stop() {
        this.running = false;
        window.clearInterval(this.drawTimer);
        window.clearTimeout(this.pieceTimer);
        if (this.rec && this.rec.state !== "inactive") {
            this.rec.ondataavailable = null;
            this.rec.stop();
        }
        this.rec = null;
        this.out?.getTracks().forEach((t) => t.stop());
        this.out = null;
        this.ring.clear();
        if (this.namiVideo)
            this.namiVideo.srcObject = null;
        if (this.screenVideo)
            this.screenVideo.srcObject = null;
        this.namiVideo = this.screenVideo = null;
        this.namiCanvas = null;
        this.screenStream = null;
    }
    addVoice() {
        const voice = this.src.voice();
        for (const t of voice?.getAudioTracks() ?? [])
            this.out?.addTrack(t);
    }
    newPiece() {
        if (!this.running || !this.out || !this.mime)
            return;
        const rec = new MediaRecorder(this.out, { mimeType: this.mime, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 96_000 });
        const started = performance.now();
        rec.ondataavailable = (e) => {
            const piece = { blob: e.data, ms: performance.now() - started };
            this.ring.push(piece);
            if (this.flush) {
                const f = this.flush;
                this.flush = null;
                f(e.data);
            }
        };
        rec.start();
        this.rec = rec;
        this.pieceStart = started;
        this.pieceTimer = window.setTimeout(() => this.rotate(), PIECE_MS);
    }
    rotate() {
        const old = this.rec;
        this.newPiece(); // start the next piece first: no gap worth noticing
        if (old && old.state !== "inactive")
            old.stop();
    }
    /** Seconds recorded so far (up to ~40). */
    get buffered() {
        const done = this.ring.pieces.reduce((t, p) => t + p.ms, 0);
        return (done + (this.rec ? performance.now() - this.pieceStart : 0)) / 1000;
    }
    // -- drawing ---------------------------------------------------------------------
    syncSources() {
        const nami = this.src.nami();
        if (nami !== this.namiCanvas) {
            this.namiCanvas = nami;
            this.namiVideo = nami ? videoOf(nami.captureStream(FPS)) : null;
        }
        const screen = this.src.screen();
        if (screen !== this.screenStream) {
            this.screenStream = screen;
            this.screenVideo = screen && screen.getVideoTracks().length ? videoOf(new MediaStream(screen.getVideoTracks())) : null;
        }
    }
    drawInto(v, r, focusY) {
        if (!v || !v.videoWidth)
            return;
        const c = coverCrop(v.videoWidth, v.videoHeight, r.w, r.h, focusY);
        this.ctx.drawImage(v, c.x, c.y, c.w, c.h, r.x, r.y, r.w, r.h);
    }
    draw() {
        this.syncSources();
        const g = this.ctx;
        const live = !!this.screenVideo && !!this.screenStream?.getVideoTracks().some((t) => t.readyState === "live");
        const lay = clipLayout(live);
        g.fillStyle = "#1a0f2e";
        g.fillRect(0, 0, CLIP_W, CLIP_H);
        if (lay.screen)
            this.drawInto(this.screenVideo, lay.screen, 0.5);
        this.drawInto(this.namiVideo, lay.nami, 0.35);
        if (lay.screen) {
            g.fillStyle = "#ff4fd8";
            g.fillRect(0, lay.nami.y - 2, CLIP_W, 4);
        }
        // captions: what you both said, lower third
        const now = performance.now();
        let y = CLIP_H - 150;
        g.textAlign = "center";
        g.lineJoin = "round";
        for (const c of this.captions.current(now)) {
            const lines = wrap(`${c.who}: ${c.text}`, 28).slice(0, 3);
            for (const line of lines) {
                g.font = "bold 30px system-ui, sans-serif";
                g.strokeStyle = "rgba(0,0,0,0.85)";
                g.lineWidth = 7;
                g.strokeText(line, CLIP_W / 2, y);
                g.fillStyle = c.who === "Nami" ? "#ffd6f6" : "#ffffff";
                g.fillText(line, CLIP_W / 2, y);
                y += 36;
            }
            y += 6;
        }
        if (this.tag) {
            g.textAlign = "right";
            g.font = "bold 18px system-ui, sans-serif";
            g.fillStyle = "rgba(255,255,255,0.75)";
            g.fillText("made with NAMI ✦", CLIP_W - 14, 30);
        }
    }
    // -- saving ----------------------------------------------------------------------
    /** Finish the current piece, upload the last ~30 s, keep recording. */
    async save(seconds = CLIP_SECONDS, extra = {}) {
        if (!this.running || !this.rec)
            throw new Error("the clip buffer is off");
        const last = new Promise((resolve) => { this.flush = resolve; });
        const old = this.rec;
        window.clearTimeout(this.pieceTimer);
        this.newPiece();
        old.stop();
        await Promise.race([last, new Promise((r) => setTimeout(r, 3000))]);
        const { pieces, totalSeconds } = this.ring.take(seconds);
        if (!pieces.length)
            throw new Error("nothing recorded yet");
        const post = async (path, body, json = false) => {
            const res = await fetch(API_BASE + path, { method: "POST", body, headers: { "content-type": json ? "application/json" : "application/octet-stream" } });
            const data = await res.json().catch(() => ({}));
            if (!res.ok)
                throw new ApiError(res.status, data?.detail?.message ?? data?.detail ?? res.statusText);
            return data;
        };
        const { id } = await post("/api/clips/begin", "{}", true);
        for (let i = 0; i < pieces.length; i++)
            await post(`/api/clips/${id}/part/${i}`, pieces[i].blob);
        return post(`/api/clips/${id}/finish`, JSON.stringify({ seconds, total_seconds: totalSeconds, auto: !!extra.auto, caption: extra.caption ?? null }), true);
    }
}
