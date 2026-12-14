import { describe, expect, it } from "vitest";
import { detectLang, dictionaries, format, LANGS, pseudoize, setLang, t } from "./index";

const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const en = dictionaries.en as Record<string, string>;

describe("translations", () => {
  for (const code of ["es", "pt", "ja"] as const) {
    const d = dictionaries[code] as Record<string, string>;
    it(`${code} has exactly the English keys`, () => {
      expect(Object.keys(d).sort()).toEqual(Object.keys(en).sort());
    });
    it(`${code} keeps every {placeholder} and leaves nothing empty`, () => {
      for (const k of Object.keys(en)) {
        expect(d[k].trim(), k).not.toBe("");
        expect(vars(d[k]), k).toEqual(vars(en[k]));
      }
    });
    it(`${code} keeps emoji and code words that the UI points at`, () => {
      for (const k of Object.keys(en)) {
        for (const token of ["⚙", "💬", "✆", "🖥", "🧰", "🧩", ".env", "NVIDIA_API_KEY", "nvapi-", ".namipack"]) {
          if (en[k].includes(token)) expect(d[k], `${k} lost ${token}`).toContain(token);
        }
      }
    });
    it(`${code} is actually translated (most strings differ from English)`, () => {
      const same = Object.keys(en).filter((k) => d[k] === en[k]);
      expect(same.length / Object.keys(en).length).toBeLessThan(0.1);
    });
  }

  it("offers four languages", () => {
    expect(LANGS.map((l) => l.code)).toEqual(["en", "es", "pt", "ja"]);
  });

  it("t() switches language and fills placeholders", () => {
    setLang("es");
    expect(t("bar.chat")).toBe("Chat de texto");
    expect(t("ob.niceToMeet", { name: "Ana" })).toBe("¡Encantada de conocerte, Ana!");
    setLang("ja");
    expect(t("ob.stopOf", { n: 2, total: 9 })).toBe("2 / 9");
    setLang("en");
    expect(t("bar.chat")).toBe("Text chat");
  });

  it("pseudo-language is accented, longer and keeps placeholders", () => {
    const p = pseudoize("Hello {name}");
    expect(p).toMatch(/^\[Hé.*\{name\}.*~+\]$/);
    expect(p.length).toBeGreaterThan("Hello {name}".length * 1.3);
    setLang("pseudo");
    expect(t("bar.chat")).not.toBe("Text chat");
    setLang("en");
  });

  it("picks the Windows language when it's one we have", () => {
    expect(detectLang(["pt-BR", "en-US"])).toBe("pt");
    expect(detectLang(["fr-FR", "es-MX"])).toBe("es");
    expect(detectLang(["ja"])).toBe("ja");
    expect(detectLang(["de-DE"])).toBe("en");
    expect(detectLang(undefined)).toBe("en");
  });

  it("format leaves unknown placeholders alone", () => {
    expect(format("{a} {b}", { a: 1 })).toBe("1 {b}");
  });
});
