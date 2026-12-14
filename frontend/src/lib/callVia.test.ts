import { describe, expect, it } from "vitest";
import { callVia, type BackendConfig } from "./types";

const base = { chat_provider: "anthropic", chat_model: "claude-opus-5-5", available_providers: ["mock", "anthropic"],
  realtime_model: "m", realtime_voice: "v", personality: { name: "Nami", version: "1", fingerprint: "x" } };

describe("callVia", () => {
  it("follows the backend's answer", () => {
    expect(callVia({ ...base, realtime_available: true, free_voice_available: true, call_via: "free" } as BackendConfig)).toBe("free");
    expect(callVia({ ...base, realtime_available: true, free_voice_available: true, call_via: "live" } as BackendConfig)).toBe("live");
    expect(callVia({ ...base, realtime_available: false, free_voice_available: false, call_via: null } as BackendConfig)).toBeNull();
  });
  it("falls back to the old rule for an older backend", () => {
    expect(callVia({ ...base, realtime_available: true } as BackendConfig)).toBe("live");
    expect(callVia({ ...base, realtime_available: false, free_voice_available: true } as BackendConfig)).toBe("free");
    expect(callVia(null)).toBeNull();
  });
});
