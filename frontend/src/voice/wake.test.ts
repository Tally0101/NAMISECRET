import { describe, expect, it } from "vitest";
import type { WakeStatus } from "../lib/api";
import { onWakeAction, parseWakeEvent, wakeLabel, wakePauses } from "./wake";

const base: WakeStatus = { enabled: true, listening: true, available: true, reason: null, error: null, paused: [],
  sensitivity: 0.5, threshold: 0.6, peak: 0, hits: 0, cpu_ms_per_s: null, model: "hey_nami.onnx" };

describe("Hey Nami in the app", () => {
  it("parses only known events", () => {
    expect(parseWakeEvent('{"type":"wake","score":0.9,"at":1}')).toEqual({ type: "wake", score: 0.9, at: 1 });
    expect(parseWakeEvent('{"type":"status","listening":false}')).toEqual({ type: "status", listening: false });
    expect(parseWakeEvent('{"type":"eval","code":"x"}')).toBeNull();
    expect(parseWakeEvent("not json")).toBeNull();
  });

  it("starts a call only when none is running", () => {
    expect(onWakeAction({ inCall: false, connecting: false })).toBe("start_call");
    expect(onWakeAction({ inCall: true, connecting: false })).toBe("ignore");
    expect(onWakeAction({ inCall: false, connecting: true })).toBe("ignore");
  });

  it("pauses while she talks and during calls", () => {
    expect(wakePauses("speaking", "idle")).toEqual({ speaking: true, call: false });
    expect(wakePauses("listening", "live")).toEqual({ speaking: false, call: true });
    expect(wakePauses("idle", "idle")).toEqual({ speaking: false, call: false });
  });

  it("shows a dot only when it's turned on", () => {
    expect(wakeLabel(null)).toBeNull();
    expect(wakeLabel({ ...base, enabled: false })).toBeNull();
    expect(wakeLabel(base)!.on).toBe(true);
    const paused = wakeLabel({ ...base, listening: false, paused: ["call"] })!;
    expect(paused.on).toBe(false);
    expect(paused.title).toContain("in a call");
  });
});
