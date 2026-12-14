/**
 * The app's words in English, Spanish, Brazilian Portuguese and Japanese (idea 9).
 *
 *   t("bar.chat")                      -> "Text chat" / "Chat de texto" / …
 *   t("ob.niceToMeet", { name: "Ana" }) fills {name}
 *   useLang()                          re-renders a component when the language changes
 *
 * The language is saved in localStorage ("nami.lang") so the UI starts in it right away; the
 * backend keeps its own copy (/api/language) because it decides which language Nami *replies*
 * in and which speech model listens. "pseudo" (localStorage nami.lang = "pseudo") is a
 * developer check: every string becomes accented and ~35% longer, so untranslated text and
 * buttons that overflow stand out.
 *
 * Not every panel is translated yet: keys that don't exist fall back to the English text the
 * component passes in. The first pass covers the top bar, toolbar, welcome, chat, settings,
 * language and mods; the rest is listed in ROADMAP.md.
 */
import { useSyncExternalStore } from "react";
import { en, type Dict, type Key } from "./en";
import { es } from "./es";
import { ja } from "./ja";
import { pt } from "./pt";

export type Lang = "en" | "es" | "pt" | "ja";
type AnyLang = Lang | "pseudo";

export const LANGS: { code: Lang; native: string; english: string }[] = [
  { code: "en", native: "English", english: "English" },
  { code: "es", native: "Español", english: "Spanish" },
  { code: "pt", native: "Português (Brasil)", english: "Brazilian Portuguese" },
  { code: "ja", native: "日本語", english: "Japanese" },
];

export const LANG_KEY = "nami.lang";

const ACCENTS: Record<string, string> = {
  a: "á", e: "é", i: "î", o: "ö", u: "û", c: "ç", n: "ñ", s: "š", y: "ý", A: "Å", E: "É", I: "Î", O: "Ö", U: "Û",
};

/** "Text chat" -> "[Ţéxţ çĥáţ ~~~~]": accents, +35% length, brackets show clipped ends. Keeps {vars}. */
export function pseudoize(s: string): string {
  let out = "";
  let inVar = false;
  for (const ch of s) {
    if (ch === "{") inVar = true;
    out += inVar ? ch : (ACCENTS[ch] ?? ch);
    if (ch === "}") inVar = false;
  }
  const pad = "~".repeat(Math.ceil(s.length * 0.35));
  return `[${out}${pad ? " " + pad : ""}]`;
}

const pseudo = Object.fromEntries(Object.entries(en).map(([k, v]) => [k, pseudoize(v)])) as Dict;
const DICTS: Record<AnyLang, Dict> = { en, es, pt, ja, pseudo };

/** First supported language in the browser's (= Windows') list, else English. */
export function detectLang(prefs: readonly string[] | undefined): Lang {
  for (const p of prefs ?? []) {
    const base = p.toLowerCase().split("-")[0];
    if (base === "es" || base === "pt" || base === "ja" || base === "en") return base;
  }
  return "en";
}

function readSaved(): AnyLang | null {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v && v in DICTS ? (v as AnyLang) : null;
  } catch { return null; }
}

let current: AnyLang = readSaved() ?? "en";
const listeners = new Set<() => void>();

function applyDocLang() {
  if (typeof document !== "undefined") document.documentElement.lang = current === "pseudo" ? "en" : current;
}
applyDocLang();

export function getLang(): AnyLang { return current; }

/** True once the player (or the welcome) picked a language on this PC. */
export function hasSavedLang(): boolean { return readSaved() !== null; }

export function setLang(lang: AnyLang) {
  if (!(lang in DICTS)) return;
  current = lang;
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode */ }
  applyDocLang();
  listeners.forEach((l) => l());
}

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Re-render on language change; returns the current language. */
export function useLang(): AnyLang {
  return useSyncExternalStore(subscribe, getLang, getLang);
}

export function format(s: string, vars?: Record<string, string | number>): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function t(key: Key, vars?: Record<string, string | number>): string {
  return format(DICTS[current][key] ?? en[key] ?? key, vars);
}

/** For tests: the raw dictionaries. */
export const dictionaries = { en, es, pt, ja } as const;
export type { Key };
