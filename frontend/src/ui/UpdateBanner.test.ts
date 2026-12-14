import { describe, expect, it } from "vitest";
import { updateBlockers } from "./UpdateBanner";

describe("update banner", () => {
  const view = { available: { version: "0.2.0", notes: "" }, dismissed: false, install: false, busy: [] as string[] };
  it("can restart when nothing runs", () => {
    expect(updateBlockers(view, "idle")).toEqual([]);
  });
  it("waits for a call, a game session or a Minecraft run", () => {
    expect(updateBlockers(view, "listening")).toEqual(["the call"]);
    expect(updateBlockers({ ...view, busy: ["the Minecraft run"] }, "speaking")).toEqual(["the call", "the Minecraft run"]);
    expect(updateBlockers(null, "idle")).toEqual([]);
  });
});
