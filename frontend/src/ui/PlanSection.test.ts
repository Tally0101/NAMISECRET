import { describe, expect, it } from "vitest";
import { planSummary } from "./PlanSection";

describe("planSummary", () => {
  it("explains each state without ever needing the key", () => {
    expect(planSummary(null)).toBe("Checking…");
    expect(planSummary({ set: false, key_hint: null, cloud_url: "", active_brain: false })).toMatch(/No plan/);
    expect(planSummary({ set: true, key_hint: "NAMI-…-ZZ10", cloud_url: "", active_brain: true,
      plan: { ok: false, error: "That licence key wasn't recognised." } })).toBe("Key NAMI-…-ZZ10: That licence key wasn't recognised.");
    expect(planSummary({ set: true, key_hint: "x", cloud_url: "", active_brain: true,
      plan: { ok: true, tier: "gamer", status: "active", messages_used: 12, messages_cap: 3000 } }))
      .toBe("Gamer · 12 of 3000 messages this month");
    expect(planSummary({ set: true, key_hint: "x", cloud_url: "", active_brain: true,
      plan: { ok: true, tier: "plus", status: "past_due" } })).toBe("Plus (past_due)");
  });
});
