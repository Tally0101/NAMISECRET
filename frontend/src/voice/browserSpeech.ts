/**
 * Text-mode voice: speaks text replies with the OS's built-in voices
 * (Web Speech API; on Windows these are the Microsoft voices). Free and
 * local, used when no realtime voice session is active. Lower quality than
 * the realtime voice; an ElevenLabs/OpenAI TTS adapter is on the backlog.
 */
import { SyntheticLipSync } from "../audio/lipsync";
import { getLang, subscribe } from "../i18n";

const PREFERRED = [/aria/i, /jenny/i, /ava/i, /zira/i, /samantha/i, /female/i,
  // Windows voices for Nami's other languages (es: Helena/Laura/Elvira, pt-BR: Maria/Francisca, ja: Haruka/Ayumi/Nanami)
  /elvira/i, /helena/i, /laura/i, /francisca/i, /maria/i, /nanami/i, /haruka/i, /ayumi/i];

/** BCP-47 prefix of the voice to use: Nami's language (src/i18n). */
function wantedLang(): string {
  const l = getLang();
  return l === "pt" ? "pt" : l === "es" || l === "ja" ? l : "en";
}

export class BrowserSpeech {
  readonly lipSync = new SyntheticLipSync();
  private voice: SpeechSynthesisVoice | null = null;

  constructor() {
    subscribe(() => { this.voice = null; });   // language changed: pick a matching voice next time
  }

  get supported() { return typeof window !== "undefined" && "speechSynthesis" in window; }

  private pickVoice() {
    if (!this.supported) return null;
    const lang = wantedLang();
    const all = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang));
    // Brazilian before European Portuguese
    const voices = lang === "pt" ? [...all.filter((v) => /br/i.test(v.lang)), ...all.filter((v) => !/br/i.test(v.lang))] : all;
    for (const re of PREFERRED) {
      const v = voices.find((x) => re.test(x.name));
      if (v) return v;
    }
    return voices[0] ?? null;
  }

  /** Duo mode: the second companion's voice sits higher when both use the same voice. */
  pitch = 1;

  speak(text: string, onStart?: () => void, onEnd?: () => void) {
    if (!this.supported) { onEnd?.(); return; }
    this.cancel();
    this.voice ??= this.pickVoice();
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) u.voice = this.voice;
    else u.lang = wantedLang() === "pt" ? "pt-BR" : wantedLang();
    u.rate = 1.05;
    u.pitch = Math.min(2, 1.1 * this.pitch);
    u.onstart = () => { this.lipSync.speaking = true; onStart?.(); };
    const end = () => { this.lipSync.speaking = false; onEnd?.(); };
    u.onend = end;
    u.onerror = end;
    speechSynthesis.speak(u);
  }

  cancel() {
    if (!this.supported) return;
    this.lipSync.speaking = false;
    speechSynthesis.cancel();
  }

  get speaking() { return this.lipSync.speaking; }
}
