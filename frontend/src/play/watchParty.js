/**
 * Watch party: what's said in the shared tab/screen reaches Nami as text, so she knows the
 * dialogue and not just the picture. The tab's sound is cut into ~8 s pieces, turned into text
 * by the local Whisper model (/api/stt, on this PC), and only the text goes to the watch session
 * (RAM only, cleared when sharing stops). Quiet pieces are skipped. Nothing is recorded or saved.
 */
import { api, post } from "../lib/api";
import { downsample, encodeWav, rms } from "../voice/freeCall";
export const PIECE_S = 8;
const SILENCE = 0.008;
/** Is a piece worth transcribing? (pure, tested via rms) */
export function hasSpeech(samples, threshold = SILENCE) {
    return samples.length > 0 && rms(samples) > threshold;
}
export class TabListener {
    onError;
    ctx = null;
    node = null;
    chunks = [];
    length = 0;
    busy = false;
    heard = 0;
    constructor(onError = () => { }) {
        this.onError = onError;
    }
    /** Returns false when the share has no sound (window shares on Windows usually don't). */
    start(stream) {
        const tracks = stream.getAudioTracks();
        if (!tracks.length)
            return false;
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(new MediaStream(tracks));
        const node = ctx.createScriptProcessor(4096, 1, 1);
        const mute = ctx.createGain();
        mute.gain.value = 0; // keep the graph running without playing the tab twice
        node.onaudioprocess = (ev) => {
            const data = new Float32Array(ev.inputBuffer.getChannelData(0));
            this.chunks.push(data);
            this.length += data.length;
            if (this.length >= ctx.sampleRate * PIECE_S)
                this.flush(ctx.sampleRate);
        };
        src.connect(node);
        node.connect(mute);
        mute.connect(ctx.destination);
        this.ctx = ctx;
        this.node = node;
        return true;
    }
    flush(rate) {
        const all = new Float32Array(this.length);
        let o = 0;
        for (const c of this.chunks) {
            all.set(c, o);
            o += c.length;
        }
        this.chunks = [];
        this.length = 0;
        if (this.busy || !hasSpeech(all))
            return; // one at a time; skip music-free silence
        this.busy = true;
        void (async () => {
            try {
                const { text } = await api.stt(encodeWav(downsample(all, rate)));
                if (text.trim()) {
                    await post("/api/play/watch/heard", { text });
                    this.heard++;
                }
            }
            catch (e) {
                this.onError(e.message);
            }
            finally {
                this.busy = false;
            }
        })();
    }
    stop() {
        if (this.node)
            this.node.onaudioprocess = null;
        this.node?.disconnect();
        void this.ctx?.close().catch(() => { });
        this.ctx = null;
        this.node = null;
        this.chunks = [];
        this.length = 0;
    }
}
