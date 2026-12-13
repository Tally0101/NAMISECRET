import { describe, expect, it } from "vitest";
import { CHANNEL_SECONDS, TV_CHANNELS, tvChannelAt } from "./tvShows";

describe("CRT channels", () => {
  it("starts on the first channel without static", () => {
    expect(tvChannelAt(0)).toEqual({ channel: TV_CHANNELS[0], flipping: false });
  });
  it("flips through every channel with a short burst of static, then loops", () => {
    const seen = TV_CHANNELS.map((_, i) => tvChannelAt(i * CHANNEL_SECONDS + 2).channel);
    expect(seen).toEqual(TV_CHANNELS);
    expect(tvChannelAt(CHANNEL_SECONDS + 0.1).flipping).toBe(true);
    expect(tvChannelAt(CHANNEL_SECONDS + 1).flipping).toBe(false);
    expect(tvChannelAt(TV_CHANNELS.length * CHANNEL_SECONDS + 2).channel).toBe(TV_CHANNELS[0]);
  });
});
