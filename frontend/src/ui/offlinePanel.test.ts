import { describe, expect, it } from "vitest";
import { offlineSummary, pullPercent } from "./OfflinePanel";
import type { LocalStatus } from "../lib/api";

const base: LocalStatus = { active: false, model: "qwen3.5:4b", url: "", api: "ollama", running: true, models: [],
  has_model: false, suggested: [], pulls: {}, last: null, bench: null };

describe("offline panel", () => {
  it("says what's missing in plain words", () => {
    expect(offlineSummary(null)).toBe("checking…");
    expect(offlineSummary({ ...base, running: false })).toMatch(/isn't running/);
    expect(offlineSummary(base)).toMatch(/isn't downloaded/);
    expect(offlineSummary({ ...base, has_model: true, active: true })).toMatch(/thinking on this PC/);
  });
  it("download percent", () => {
    expect(pullPercent(undefined)).toBeNull();
    expect(pullPercent({ done: 0, total: 0 })).toBeNull();
    expect(pullPercent({ done: 50, total: 200 })).toBe(25);
  });
});
