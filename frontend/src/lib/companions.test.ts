import { describe, expect, it } from "vitest";
import { blankCompanion, formOf, parseInterests, sliderWords, type Companion } from "./companions";

describe("companion helpers", () => {
  it("describes slider values like the backend", () => {
    expect(sliderWords(10, ["shy", "bold"])).toBe("very shy");
    expect(sliderWords(30, ["shy", "bold"])).toBe("fairly shy");
    expect(sliderWords(50, ["shy", "bold"])).toBe("between shy and bold");
    expect(sliderWords(70, ["shy", "bold"])).toBe("fairly bold");
    expect(sliderWords(95, ["shy", "bold"])).toBe("very bold");
  });
  it("parses interests: trims, dedupes, caps", () => {
    expect(parseInterests("rhythm games, tea,  , Tea\nhorror")).toEqual(["rhythm games", "tea", "horror"]);
    expect(parseInterests(Array.from({ length: 20 }, (_, i) => `i${i}`).join(","))).toHaveLength(12);
    expect(parseInterests("x".repeat(60))[0]).toHaveLength(40);
  });
  it("starts every slider in the middle and strips server fields", () => {
    const f = blankCompanion(["energy", "sass"]);
    expect(f.sliders).toEqual({ energy: 50, sass: 50 });
    const c: Companion = { ...f, name: "Kiri", id: "abc123", avatar: null, avatar_license: null, has_avatar: false, created_at: 1, updated_at: 2 };
    expect(formOf(c)).toEqual({ ...f, name: "Kiri" });
  });
});
