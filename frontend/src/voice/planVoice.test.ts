import { describe, expect, it } from "vitest";
import { isAllowanceCode, planTickStep } from "./planVoice";

describe("plan voice ticks", () => {
  it("ends when the website ended the call", () => {
    expect(planTickStep({ ended: true, minutes_left: 0, end_in_seconds: 0 }, false)).toBe("end");
  });
  it("asks for a goodbye once, a minute before the end", () => {
    const t = { ended: false, minutes_left: 1, end_in_seconds: 60 };
    expect(planTickStep(t, false)).toBe("goodbye");
    expect(planTickStep(t, true)).toBeNull();
    expect(planTickStep({ ended: false, minutes_left: 12, end_in_seconds: null }, false)).toBeNull();
  });
  it("knows which start errors the free call can take over", () => {
    expect(isAllowanceCode("allowance_voice")).toBe(true);
    expect(isAllowanceCode("rate_limited")).toBe(false);
    expect(isAllowanceCode(undefined)).toBe(false);
  });
});
