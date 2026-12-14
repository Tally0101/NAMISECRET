import { describe, expect, it } from "vitest";
import { parseFrameCap } from "./stage";

describe("parseFrameCap", () => {
  it("accepts whole numbers from 1 to 240", () => {
    expect(parseFrameCap("1")).toBe(1);
    expect(parseFrameCap("30")).toBe(30);
    expect(parseFrameCap("240")).toBe(240);
  });
  it("means no cap for anything else", () => {
    for (const bad of [null, "", "0", "-5", "2.5", "999", "fast"]) expect(parseFrameCap(bad)).toBe(0);
  });
});
