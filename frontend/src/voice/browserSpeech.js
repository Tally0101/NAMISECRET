/**
 * Text-mode voice: speaks text replies with the OS's built-in voices
 * (Web Speech API; on Windows these are the Microsoft voices). Free and
 * local, used when no realtime voice session is active. Lower quality than
 * the realtime voice; an ElevenLabs/OpenAI TTS adapter is on the backlog.
 */
import { SyntheticLipSync } from "../audio/lipsync";
const PREFERRED = [/aria/i, /jenny/i, /ava/i, /zira/i, /samantha/i, /female/i];
export class BrowserSpeech {
    lipSync = new SyntheticLipSync();
    voice = null;
    get supported() { return typeof window !== "undefined" && "speechSynthesis" in window; }
    pickVoice() {
        if (!this.supported)
            return null;
        const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
        for (const re of PREFERRED) {
            const v = voices.find((x) => re.test(x.name));
            if (v)
                return v;
        }
        return voices[0] ?? null;
    }
    /** Duo mode: the second companion's voice sits higher when both use the same voice. */
    pitch = 1;
    speak(text, onStart, onEnd) {
        if (!this.supported) {
            onEnd?.();
            return;
        }
        this.cancel();
        this.voice ??= this.pickVoice();
        const u = new SpeechSynthesisUtterance(text);
        if (this.voice)
            u.voice = this.voice;
        u.rate = 1.05;
        u.pitch = Math.min(2, 1.1 * this.pitch);
        u.onstart = () => { this.lipSync.speaking = true; onStart?.(); };
        const end = () => { this.lipSync.speaking = false; onEnd?.(); };
        u.onend = end;
        u.onerror = end;
        speechSynthesis.speak(u);
    }
    cancel() {
        if (!this.supported)
            return;
        this.lipSync.speaking = false;
        speechSynthesis.cancel();
    }
    get speaking() { return this.lipSync.speaking; }
}
