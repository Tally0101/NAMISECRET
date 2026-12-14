import { describe, expect, it } from "vitest";
import { planSummary, planWarning, warnMark } from "./PlanSection";

describe("planSummary", () => {
  it("explains each state without ever needing the key", () => {
    expect(planSummary(null)).toBe("Checking…");
    expect(planSummary({ set: false, key_hint: null, cloud_url: "https://nami.example", active_brain: false })).toMatch(/No plan/);
    expect(planSummary({ set: false, key_hint: null, cloud_url: "", active_brain: false })).toMatch(/coming soon/);
    expect(planSummary({ set: true, key_hint: "NAMI-…-ZZ10", cloud_url: "", active_brain: true,
      plan: { ok: false, error: "That licence key wasn't recognised." } })).toBe("Key NAMI-…-ZZ10: That licence key wasn't recognised.");
    expect(planSummary({ set: true, key_hint: "x", cloud_url: "", active_brain: true,
      plan: { ok: true, tier: "gamer", status: "active", messages_used: 12, messages_cap: 3000 } }))
      .toBe("Gamer · 12 of 3000 messages this month");
    expect(planSummary({ set: true, key_hint: "x", cloud_url: "", active_brain: true,
      plan: { ok: true, tier: "plus", status: "past_due" } })).toBe("Plus (past_due)");
  });
});

describe("plan balance and warnings", () => {
  const base = { ok: true, tier: "plus", status: "active", period: "2026-12", resets_on: "2027-01-01",
    chat_messages_left: 540, voice_minutes_left: 18, allowance_used_pct: 10, warning: "none" as const };
  it("shows what's left in messages and minutes, never dollars", () => {
    const s = planSummary({ set: true, key_hint: "x", cloud_url: "", active_brain: true, plan: base });
    expect(s).toBe("Plus · about 540 messages left this month · up to 18 voice minutes today · resets 2027-01-01");
    expect(s).not.toMatch(/\$/);
  });
  it("warns at 80% and when used up, once per month and level", () => {
    expect(planWarning(base)).toBeNull();
    const low = { ...base, warning: "low" as const, allowance_used_pct: 82 };
    expect(planWarning(low)).toMatch(/running low \(82% used/);
    expect(warnMark(low, null)).toBe("2026-12:low");
    expect(warnMark(low, "2026-12:low")).toBeNull();
    const out = { ...base, warning: "out" as const };
    expect(planWarning(out)).toMatch(/free brain until 2027-01-01/);
    expect(warnMark(out, "2026-12:low")).toBe("2026-12:out");
    expect(warnMark({ ...base, tier: "free", warning: "out" as const }, null)).toBeNull();
  });
});
