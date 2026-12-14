/**
 * Language picker (Settings, and the first step of the welcome). One choice sets the app's
 * words (src/i18n), the language Nami replies in and listens for (backend /api/language), and,
 * if her reply voice can't speak it, a voice that can (lib/language.ts).
 */
import { useEffect, useState } from "react";
import { detectLang, getLang, hasSavedLang, LANGS, setLang, t, useLang, type Lang } from "../i18n";
import { api } from "../lib/api";
import { languageApi, SUGGESTED_VOICE, voiceFits } from "../lib/language";

async function switchVoice(lang: Lang, onVoice: (id: string) => void): Promise<void> {
  const want = SUGGESTED_VOICE[lang];
  if (!want.startsWith("piper:")) { onVoice(want); return; }
  try {
    const r = await api.ttsVoices();
    const v = r.voices.find((x) => x.id === want);
    if (!v) { onVoice("browser"); return; }          // Piper not installed on this PC
    if (!v.installed) await api.downloadVoice(want);
    onVoice(want);
  } catch { onVoice("browser"); }
}

export function LanguagePicker(props: { voice?: string; onVoice?: (id: string) => void; compact?: boolean }) {
  const lang = useLang();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const choose = async (code: Lang) => {
    setLang(code);
    setBusy(true); setNote("");
    try {
      await languageApi.set(code);
      if (props.onVoice && !voiceFits(props.voice ?? "", code)) {
        await switchVoice(code, props.onVoice);
        setNote(t("lang.voiceNote"));
      }
    } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  };

  // First launch: start in the Windows language if we have it
  useEffect(() => {
    if (!props.compact || hasSavedLang()) return;
    const found = detectLang(typeof navigator !== "undefined" ? navigator.languages : undefined);
    if (found !== "en") void choose(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);

  const select = (
    <select value={lang === "pseudo" ? "en" : lang} disabled={busy} aria-label={t("lang.title")}
      onChange={(e) => void choose(e.target.value as Lang)}>
      {LANGS.map((l) => <option key={l.code} value={l.code}>{l.native}{!props.compact && l.code !== "en" ? ` · ${l.english}` : ""}</option>)}
    </select>
  );
  if (props.compact) return <label className="lang-pick">🌐 {select}{note && <small className="hint"> {note}</small>}</label>;
  return (
    <section>
      <h3>{t("lang.title")}</h3>
      {select}
      <p className="hint">{t("lang.hint")}</p>
      {lang !== "en" && <p className="hint">{t("lang.review")}</p>}
      {note && <p className="hint">{note}</p>}
    </section>
  );
}

/** Keep the backend's language and the app's in step when NAMI starts. */
export function useLanguageSync(online: boolean) {
  useEffect(() => {
    if (!online) return;
    languageApi.get().then((v) => {
      const ui = getLang();
      if (hasSavedLang() && ui !== "pseudo" && v.language !== ui) void languageApi.set(ui);
      else if (!hasSavedLang() && v.language !== "en") setLang(v.language);
    }).catch(() => { /* backend offline: the banner says so */ });
  }, [online]);
}
