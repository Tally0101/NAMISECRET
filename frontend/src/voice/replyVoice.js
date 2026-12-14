/**
 * Voice for text-chat replies. Plays speech made by the backend (Piper, free and
 * local, or ElevenLabs, paid) through WebAudio so lip sync follows the real
 * audio. Falls back to the browser's built-in voice ("browser", or when the
 * backend can't speak). Voice calls use the realtime path instead.
 */
import { AnalyserLipSync } from "../audio/lipsync";
import { api } from "../lib/api";
import { BrowserSpeech } from "./browserSpeech";
export const VOICE_KEY = "nami.ttsVoice";
export class ReplyVoice {
    browser = new BrowserSpeech();
    voice = "browser";
    /** Playback pitch/speed (1 = normal). Duo mode raises the partner's when both share a voice. */
    get pitch() { return this.browser.pitch; }
    set pitch(v) { this.browser.pitch = v; }
    onError = () => { };
    ctx = null;
    lip = null;
    source = null;
    token = 0;
    playing = false;
    get supported() { return true; }
    get speaking() { return this.playing || this.browser.speaking; }
    /** Output device for the voice (Chromium's AudioContext.setSinkId), if chosen. */
    async setOutput(deviceId) {
        const ctx = this.ctx;
        if (ctx?.setSinkId && deviceId)
            await ctx.setSinkId(deviceId).catch(() => { });
        this.outputId = deviceId;
    }
    outputId;
    audio() {
        if (!this.ctx) {
            this.ctx = new AudioContext();
            this.lip = new AnalyserLipSync(this.ctx);
            this.lip.analyser.connect(this.ctx.destination);
            void this.setOutput(this.outputId);
        }
        return this.lip;
    }
    tapNode = null;
    /** Her voice as a MediaStream (for clips). Browser-voice replies can't be captured. */
    tap() {
        try {
            const lip = this.audio();
            if (!this.tapNode) {
                this.tapNode = lip.ctx.createMediaStreamDestination();
                lip.analyser.connect(this.tapNode);
            }
            return this.tapNode.stream;
        }
        catch {
            return null;
        }
    }
    sample(dt) {
        return this.playing && this.lip ? this.lip.sample(dt) : this.browser.lipSync.sample(dt);
    }
    speak(text, onStart, onEnd, sessionId) {
        this.cancel();
        if (this.voice === "browser") {
            this.browser.speak(text, onStart, onEnd);
            return;
        }
        const token = ++this.token;
        let lip;
        try {
            lip = this.audio(); // create the context now, inside the user's send action
        }
        catch {
            this.onError("This window can't play audio itself; using the Windows voice.");
            this.browser.speak(text, onStart, onEnd);
            return;
        }
        void (async () => {
            try {
                const data = await api.tts(text, this.voice, sessionId);
                await lip.resume();
                const buf = await lip.ctx.decodeAudioData(data);
                if (token !== this.token)
                    return; // cancelled while loading
                const src = lip.ctx.createBufferSource();
                src.buffer = buf;
                src.playbackRate.value = this.pitch;
                src.connect(lip.analyser);
                src.onended = () => {
                    if (this.source !== src)
                        return;
                    this.source = null;
                    this.playing = false;
                    onEnd?.();
                };
                this.source = src;
                this.playing = true;
                src.start();
                onStart?.();
            }
            catch (e) {
                if (token !== this.token)
                    return;
                this.onError(`Voice "${this.voice}" failed (${e.message}); using the Windows voice.`);
                this.browser.speak(text, onStart, onEnd);
            }
        })();
    }
    cancel() {
        this.token++;
        this.browser.cancel();
        const src = this.source;
        this.source = null;
        this.playing = false;
        try {
            src?.stop();
        }
        catch { /* not started */ }
    }
}
