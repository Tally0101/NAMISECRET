import { describe, expect, it } from "vitest";
import type { BackendConfig } from "../lib/types";
import {
  brainSummary, defaultBrainChoice, keyHint, planShopUrl, looksLikeLicence, nextStep, ONBOARDED_KEY, ONBOARDING_VERSION, prevStep,
  shouldAutoOpen, STEPS, tourStops,
} from "./steps";

const cfg = (over: Partial<BackendConfig> & { profile?: boolean } = {}): BackendConfig => ({
  chat_provider: "mock", chat_model: "mock", available_providers: ["mock"], realtime_available: false,
  personality: { name: "Nami", version: "1", fingerprint: "x", user_profile_loaded: over.profile ?? false, shared_memories: 0 },
  ...over,
} as unknown as BackendConfig);
const store = (v: string | null) => ({ getItem: (k: string) => (k === ONBOARDED_KEY ? v : null) });

describe("welcome steps", () => {
  it("walks forward and back and stops at the ends", () => {
    expect(STEPS[0]).toBe("hello");
    expect(nextStep("hello")).toBe("name");
    expect(nextStep("done")).toBe("done");
    expect(prevStep("hello")).toBe("hello");
    expect(prevStep("tour")).toBe("brain");
  });

  it("opens by itself only for a new player", () => {
    expect(shouldAutoOpen(null, store(null))).toBe(false);                    // backend not answered yet
    expect(shouldAutoOpen(cfg(), store(null))).toBe(true);                    // brand new
    expect(shouldAutoOpen(cfg(), store(String(ONBOARDING_VERSION)))).toBe(false); // finished or skipped
    expect(shouldAutoOpen(cfg({ profile: true }), store(null))).toBe(false);  // already set up by hand
    expect(shouldAutoOpen(cfg(), store("0"))).toBe(true);
  });

  it("describes the brain in words", () => {
    expect(brainSummary(cfg())).toBeNull();
    expect(brainSummary(cfg({ chat_provider: "nvidia" }))).toBe("free NVIDIA brain");
    expect(brainSummary(cfg({ chat_provider: "openai", realtime_available: true }))).toBe("your OpenAI key, with live voice calls");
  });

  it("puts the plan first for new players and keeps an existing brain", () => {
    expect(defaultBrainChoice(cfg())).toBe("plan");
    expect(defaultBrainChoice(cfg({ chat_provider: "local" }))).toBeNull();
    expect(defaultBrainChoice(cfg(), false)).toBe("offline");   // demo copy: plans coming soon
    expect(brainSummary(cfg({ chat_provider: "local" }))).toBe("the free offline brain on this PC");
    expect(planShopUrl("https://nami.example/")).toBe("https://nami.example/#pricing");
    expect(planShopUrl(null)).toBeNull();
    expect(planShopUrl("javascript:alert(1)")).toBeNull();
  });

  it("hints at pasted-key typos without blocking", () => {
    expect(keyHint("nvidia", "")).toBeNull();
    expect(keyHint("nvidia", "nvapi-abc")).toBeNull();
    expect(keyHint("nvidia", "sk-abc")).toMatch(/nvapi-/);
    expect(keyHint("openai", "sk-ant-abc")).toMatch(/sk-/);
    expect(keyHint("anthropic", "sk-ant-abc")).toBeNull();
    expect(keyHint("openai", "sk-a b")).toMatch(/spaces/);
  });

  it("recognises a NAMI licence key", () => {
    expect(looksLikeLicence("NAMI-AB12-CD34-EF56-GH78")).toBe(true);
    expect(looksLikeLicence(" nami-ab12-cd34-ef56-gh78 ")).toBe(true);
    expect(looksLikeLicence("NAMI-AB12-CD34")).toBe(false);
    expect(looksLikeLicence("nvapi-123")).toBe(false);
  });
});

describe("toolbar tour", () => {
  it("uses friendly words for known buttons and the tooltip for new ones", () => {
    const stops = tourStops([
      { label: "📷", title: "Camera: coming in Sprint 5 (opt-in only)", disabled: true },
      { label: "✆", title: "Voice calls need an AI key in .env (NVIDIA_API_KEY is free)", disabled: true },
      { label: "😊", title: "Nami's life: happy, friendship level 3, diary", disabled: false },
      { label: "🎧", title: "Discord: Nami joins your voice calls with friends", disabled: false },
      { label: "🦄", title: "Brand new thing", disabled: false },
      { label: "?", title: "", disabled: false },
      { label: "⚙", title: "Settings", disabled: false },
    ]);
    expect(stops.map((s) => s.heading)).toEqual(["Call me", "My life", "Discord", "🦄", "Settings"]);
    expect(stops[3]).toMatchObject({ index: 4, text: "Brand new thing" });
    expect(stops[1].label).toBe("😊");
  });

  it("knows every button on today's toolbar", () => {
    const titles = [
      "Share a window or your screen so Nami can watch along", "Start voice call", "Stop Nami talking (Esc)",
      "Play Neon Rally with Nami", "Play together: Minecraft with Nami, or let her play a console game while you watch",
      "Put Nami on your game", "Reminders and alarms, study buddy, music", "Text chat",
      "Mini-games, clips, watch party, stream co-host and trophies", "Nami's life: mood, friendship, diary", "Memory",
      "Outfits, moves, decorating and her pet", "Companions: make your own character",
      "Phone: text your companion from your phone", "Settings",
    ];
    const stops = tourStops(titles.map((title) => ({ label: "x", title, disabled: false })));
    expect(stops.filter((s) => s.heading === "x")).toEqual([]);
    expect(new Set(stops.map((s) => s.heading)).size).toBe(titles.length);
  });
});
