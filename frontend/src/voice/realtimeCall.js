/**
 * Live voice call over WebRTC to the OpenAI Realtime API.
 *
 * Flow: backend mints an ephemeral client secret with Nami's instructions ->
 * browser sends its SDP offer to /v1/realtime/calls with that secret -> audio
 * flows both ways over WebRTC, events over the "oai-events" data channel.
 * The real API key never reaches the client.
 */
import { api } from "../lib/api";
import { StreamLipSync } from "../audio/lipsync";
import { RealtimeEventTracker } from "./realtimeEvents";
export class RealtimeCall {
    opts;
    pc = null;
    dc = null;
    mic = null;
    audioEl;
    tracker = new RealtimeEventTracker();
    lipSync = null;
    model = "";
    closed = false;
    constructor(opts) {
        this.opts = opts;
        this.audioEl = document.createElement("audio");
        this.audioEl.autoplay = true;
    }
    async start() {
        const log = this.opts.onLog ?? (() => { });
        // 1) microphone (echo cancellation matters: laptops play Nami through speakers)
        this.mic = await navigator.mediaDevices.getUserMedia({
            audio: {
                deviceId: this.opts.inputDeviceId ? { exact: this.opts.inputDeviceId } : undefined,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
            },
        });
        if (this.closed)
            return this.stop();
        // 2) ephemeral session from our backend
        const session = await api.realtimeSession(this.opts.sessionId);
        this.model = session.model;
        log(`session minted for ${session.model} (${session.voice})`);
        if (this.closed)
            return this.stop();
        // 3) peer connection
        const pc = new RTCPeerConnection();
        this.pc = pc;
        pc.ontrack = (e) => {
            const stream = e.streams[0] ?? new MediaStream([e.track]);
            this.audioEl.srcObject = stream;
            if (this.opts.outputDeviceId && this.audioEl.setSinkId) {
                this.audioEl.setSinkId(this.opts.outputDeviceId).catch(() => log("output device not supported"));
            }
            this.lipSync?.close();
            this.lipSync = new StreamLipSync(stream);
            void this.lipSync.resume();
        };
        pc.onconnectionstatechange = () => {
            log(`connection: ${pc.connectionState}`);
            if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
                this.opts.onAction({ kind: "error", message: `Connection ${pc.connectionState}` });
            }
        };
        for (const track of this.mic.getAudioTracks())
            pc.addTrack(track, this.mic);
        const dc = pc.createDataChannel("oai-events");
        this.dc = dc;
        dc.onmessage = (m) => {
            let evt;
            try {
                evt = JSON.parse(m.data);
            }
            catch {
                return;
            }
            for (const a of this.tracker.handle(evt, performance.now()))
                this.opts.onAction(a);
        };
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const res = await fetch(session.calls_url, {
            method: "POST",
            body: offer.sdp,
            headers: { Authorization: `Bearer ${session.client_secret}`, "Content-Type": "application/sdp" },
        });
        if (!res.ok) {
            const detail = await res.text().catch(() => "");
            throw new Error(`Realtime connect failed (${res.status}) ${detail.slice(0, 200)}`);
        }
        const answer = await res.text();
        if (this.closed)
            return this.stop();
        await pc.setRemoteDescription({ type: "answer", sdp: answer });
    }
    send(evt) {
        if (this.dc?.readyState !== "open")
            return false;
        this.dc.send(JSON.stringify(evt));
        return true;
    }
    /** Stop Nami mid-sentence (button or hotkey). Voice barge-in is handled by server VAD. */
    interrupt() {
        if (this.tracker.responding)
            this.send({ type: "response.cancel" });
        this.send({ type: "output_audio_buffer.clear" });
    }
    sendText(text) {
        this.interrupt();
        const ok = this.send({
            type: "conversation.item.create",
            item: { type: "message", role: "user", content: [{ type: "input_text", text }] },
        });
        if (ok) {
            this.tracker.markUserTurnEnd(performance.now());
            this.send({ type: "response.create" });
        }
        return ok;
    }
    /** Return a tool result to the model and let it carry on talking. */
    sendToolResult(callId, output, respond = true) {
        const ok = this.send({
            type: "conversation.item.create",
            item: { type: "function_call_output", call_id: callId, output: JSON.stringify(output) },
        });
        if (ok && respond)
            this.send({ type: "response.create" });
        return ok;
    }
    /** Tell the model something the app observed (no reply requested). */
    sendSystemNote(text) {
        return this.send({
            type: "conversation.item.create",
            item: { type: "message", role: "system", content: [{ type: "input_text", text }] },
        });
    }
    setMuted(muted) {
        this.mic?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    }
    stop() {
        this.closed = true;
        try {
            this.dc?.close();
        }
        catch { /* ignore */ }
        try {
            this.pc?.close();
        }
        catch { /* ignore */ }
        this.mic?.getTracks().forEach((t) => t.stop());
        this.lipSync?.close();
        this.lipSync = null;
        this.audioEl.srcObject = null;
        this.pc = null;
        this.dc = null;
        this.mic = null;
    }
}
