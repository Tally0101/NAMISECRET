/**
 * Free voice call: no OpenAI key needed. The mic is cut into turns by a small
 * voice detector here, each turn goes to the backend's local speech-to-text
 * (faster-whisper on the CPU), the text goes to the chat provider (NVIDIA's free
 * tier) and her reply is spoken by the reply voice (Piper). Talking over her
 * stops her (barge-in). Audio never leaves the PC except as the transcribed text.
 */
import { api } from "../lib/api";
/** Energy voice detector with an adaptive noise floor. Pure, so it can be tested. */
export class Vad {
    startMs;
    bargeMs;
    endMs;
    minMs;
    maxMs;
    floor = 0.004;
    speaking = false;
    loud = 0; // ms above threshold (before a start)
    quiet = 0; // ms below threshold (during speech)
    length = 0; // ms of the current turn
    constructor(startMs = 90, bargeMs = 260, endMs = 750, minMs = 350, maxMs = 15000) {
        this.startMs = startMs;
        this.bargeMs = bargeMs;
        this.endMs = endMs;
        this.minMs = minMs;
        this.maxMs = maxMs;
    }
    threshold(namiTalking) {
        return namiTalking ? Math.max(this.floor * 7, 0.045) : Math.max(this.floor * 3, 0.012);
    }
    push(rms, ms, namiTalking = false) {
        const th = this.threshold(namiTalking);
        if (!this.speaking) {
            if (rms > th) {
                this.loud += ms;
                if (this.loud >= (namiTalking ? this.bargeMs : this.startMs)) {
                    this.speaking = true;
                    this.quiet = 0;
                    this.length = this.loud;
                    this.loud = 0;
                    return "start";
                }
            }
            else {
                this.loud = 0;
                // learn the room's noise only while nobody talks
                if (!namiTalking)
                    this.floor = Math.min(0.05, Math.max(0.001, this.floor * 0.95 + rms * 0.05));
            }
            return null;
        }
        this.length += ms;
        this.quiet = rms < th * 0.6 ? this.quiet + ms : 0;
        if (this.quiet >= this.endMs || this.length >= this.maxMs) {
            this.speaking = false;
            const spoken = this.length - this.quiet;
            this.length = this.quiet = 0;
            return spoken >= this.minMs ? "end" : "drop";
        }
        return null;
    }
}
export function rms(buf) {
    let s = 0;
    for (let i = 0; i < buf.length; i++)
        s += buf[i] * buf[i];
    return Math.sqrt(s / Math.max(1, buf.length));
}
/** Average-downsample to 16 kHz (speech only needs that). */
export function downsample(input, rate, target = 16000) {
    if (rate === target)
        return input;
    const ratio = rate / target;
    const out = new Float32Array(Math.floor(input.length / ratio));
    for (let i = 0; i < out.length; i++) {
        const a = Math.floor(i * ratio), b = Math.min(input.length, Math.floor((i + 1) * ratio));
        let s = 0;
        for (let j = a; j < b; j++)
            s += input[j];
        out[i] = s / Math.max(1, b - a);
    }
    return out;
}
/** 16-bit mono PCM WAV. */
export function encodeWav(samples, rate = 16000) {
    const buf = new ArrayBuffer(44 + samples.length * 2);
    const v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++)
        v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF");
    v.setUint32(4, 36 + samples.length * 2, true);
    str(8, "WAVE");
    str(12, "fmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    str(36, "data");
    v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
        const x = Math.max(-1, Math.min(1, samples[i]));
        v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return buf;
}
export class FreeCall {
    o;
    model = "local speech-to-text";
    stream = null;
    ctx = null;
    node = null;
    vad = new Vad();
    pre = [];
    turn = [];
    muted = false;
    constructor(o) {
        this.o = o;
    }
    async start() {
        // load (first time: download) the speech model while the mic opens
        const warm = api.sttWarmup().catch((e) => this.o.onError(`Speech-to-text isn't ready: ${e.message}`));
        this.stream = await navigator.mediaDevices.getUserMedia({
            audio: { deviceId: this.o.inputDeviceId ? { exact: this.o.inputDeviceId } : undefined,
                echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        this.ctx = new AudioContext();
        const src = this.ctx.createMediaStreamSource(this.stream);
        this.node = this.ctx.createScriptProcessor(2048, 1, 1);
        const silent = this.ctx.createGain();
        silent.gain.value = 0;
        src.connect(this.node);
        this.node.connect(silent).connect(this.ctx.destination);
        const rate = this.ctx.sampleRate;
        const preFrames = Math.ceil((0.35 * rate) / 2048);
        this.node.onaudioprocess = (ev) => {
            if (this.muted)
                return;
            const frame = new Float32Array(ev.inputBuffer.getChannelData(0));
            const talking = this.o.isNamiTalking();
            const e = this.vad.push(rms(frame), (frame.length / rate) * 1000, talking);
            if (e === "start") {
                if (talking)
                    this.o.onBargeIn();
                this.turn = [...this.pre, frame];
                this.o.onListening(true);
            }
            else if (this.vad.speaking) {
                this.turn.push(frame);
            }
            else if (e === "end") {
                this.turn.push(frame);
                void this.finish(this.turn, rate);
                this.turn = [];
            }
            else if (e === "drop") {
                this.turn = [];
                this.o.onListening(false);
            }
            this.pre.push(frame);
            if (this.pre.length > preFrames)
                this.pre.shift();
        };
        await warm;
        this.o.onLog("free voice call live (local speech-to-text)");
    }
    async finish(frames, rate) {
        this.o.onListening(false);
        const all = new Float32Array(frames.reduce((n, f) => n + f.length, 0));
        let o = 0;
        for (const f of frames) {
            all.set(f, o);
            o += f.length;
        }
        this.o.onHeard();
        try {
            const { text } = await api.stt(encodeWav(downsample(all, rate)));
            if (text)
                this.o.onUtterance(text);
            else
                this.o.onLog("heard noise, ignored");
        }
        catch (e) {
            this.o.onError(`Couldn't understand that: ${e.message}`);
        }
    }
    setMuted(m) { this.muted = m; if (m) {
        this.turn = [];
        this.vad.speaking = false;
    } }
    stop() {
        if (this.node)
            this.node.onaudioprocess = null;
        this.node?.disconnect();
        this.stream?.getTracks().forEach((t) => t.stop());
        void this.ctx?.close().catch(() => { });
        this.node = null;
        this.stream = null;
        this.ctx = null;
    }
}
