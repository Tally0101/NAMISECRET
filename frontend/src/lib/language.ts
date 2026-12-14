/**
 * Nami's language on the backend (/api/language: her replies, speech-to-text, live calls) and
 * which reply voice fits it. The UI's own words are in src/i18n.
 */
import { call, post } from "./api";
import type { Lang } from "../i18n";

export interface LanguageView {
  language: Lang;
  languages: { code: Lang; name: string; native: string; piper_voice: string | null; piper_speaker: number | null; browser_lang: string }[];
}

export const languageApi = {
  get: () => call<LanguageView>("/api/language"),
  set: (language: Lang) => post<LanguageView>("/api/language", { language }),
};

/** The free voice we suggest per language (Spanish has a Piper voice; Portuguese and Japanese use Windows'). */
export const SUGGESTED_VOICE: Record<Lang, string> = {
  en: "piper:en_US-hfc_female-medium",
  es: "piper:es_ES-sharvard-medium",
  pt: "browser",
  ja: "browser",
};

/**
 * Can this reply voice speak that language? The Windows voice follows the language (it picks a
 * matching system voice) and ElevenLabs' flash model is multilingual; a Piper voice speaks only
 * the language in its name (en_US-…, es_ES-…).
 */
export function voiceFits(voiceId: string, lang: Lang): boolean {
  if (!voiceId || voiceId === "browser" || voiceId.startsWith("elevenlabs:")) return true;
  const m = /^piper:([a-z]{2})_/.exec(voiceId);
  return !!m && m[1] === lang;
}

/** BCP-47 prefix for picking a Windows voice. */
export const BROWSER_LANG: Record<Lang, string> = { en: "en", es: "es", pt: "pt", ja: "ja" };
