import { describe, expect, it } from "vitest";
import { SUGGESTED_VOICE, voiceFits } from "./language";

describe("reply voice per language", () => {
  it("keeps voices that can speak the language", () => {
    expect(voiceFits("browser", "ja")).toBe(true);
    expect(voiceFits("elevenlabs:abc", "pt")).toBe(true);
    expect(voiceFits("piper:en_US-amy-medium", "en")).toBe(true);
    expect(voiceFits("piper:es_ES-sharvard-medium", "es")).toBe(true);
  });
  it("swaps an English Piper voice when Nami speaks something else", () => {
    expect(voiceFits("piper:en_US-amy-medium", "es")).toBe(false);
    expect(voiceFits("piper:es_ES-sharvard-medium", "en")).toBe(false);
  });
  it("suggests a voice for every language that fits it", () => {
    for (const [lang, v] of Object.entries(SUGGESTED_VOICE)) expect(voiceFits(v, lang as "en")).toBe(true);
  });
});
