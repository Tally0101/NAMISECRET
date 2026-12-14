import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { KEY_RE, newLicenseKey, normalizeKey } from "../functions/_lib/keys";
import { formEncode, verifyStripeSignature } from "../functions/_lib/stripe";
import { replyCost, type TierConfig } from "../functions/_lib/tiers";

describe("licence keys", () => {
  it("are NAMI-XXXX-XXXX-XXXX-XXXX in Crockford base32 and normalise", () => {
    for (let i = 0; i < 200; i++) expect(newLicenseKey()).toMatch(KEY_RE);
    expect(normalizeKey(" nami-7k2m-q9xa-b4cd-zz10 ")).toBe("NAMI-7K2M-Q9XA-B4CD-ZZ10");
    expect(normalizeKey("NAMI-ILOU-0000-0000-0000")).toBeNull();
    expect(normalizeKey(42)).toBeNull();
  });
});

describe("Stripe form encoding", () => {
  it("nests objects and arrays the way Stripe expects", () => {
    const s = formEncode({ mode: "payment", line_items: [{ price: "price_1", quantity: 1 }],
      metadata: { product: "app" }, skip: undefined, success_url: "https://x.y/s?session_id={CHECKOUT_SESSION_ID}" });
    expect(s).toContain("line_items%5B0%5D%5Bprice%5D=price_1");
    expect(s).toContain("metadata%5Bproduct%5D=app");
    expect(s).toContain("success_url=https%3A%2F%2Fx.y%2Fs%3Fsession_id%3D%7BCHECKOUT_SESSION_ID%7D");
    expect(s.some((p) => p.startsWith("skip"))).toBe(false);
  });
});

describe("Stripe webhook signatures", () => {
  const secret = "whsec_test_123";
  const body = '{"id":"evt_1","type":"checkout.session.completed"}';
  const t = 1_800_000_000;
  const sig = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");

  it("accepts a valid v1 signature among other entries, in any order", async () => {
    const header = `v0=deadbeef,secret=whsec_****,t=${t},v1=0000,v1=${sig},destination=we_1,payload=abc`;
    expect(await verifyStripeSignature(body, header, secret, t + 10)).toBe(true);
  });
  it("rejects a changed body, a wrong secret, an old timestamp or a v0-only header", async () => {
    const header = `t=${t},v1=${sig}`;
    expect(await verifyStripeSignature(body + " ", header, secret, t)).toBe(false);
    expect(await verifyStripeSignature(body, header, "whsec_other", t)).toBe(false);
    expect(await verifyStripeSignature(body, header, secret, t + 301)).toBe(false);
    expect(await verifyStripeSignature(body, `t=${t},v0=${sig}`, secret, t)).toBe(false);
    expect(await verifyStripeSignature(body, null, secret, t)).toBe(false);
  });
});

describe("reply cost", () => {
  const tier: TierConfig = { label: "Plus", model: "m", budget_usd: 2.5, approx_messages: 600,
    price: { in: 2, cached_in: 0.1, out: 10 } };
  it("prices uncached, cached and output tokens per 1M", () => {
    const c = replyCost(tier, { prompt_tokens: 3000, completion_tokens: 150, prompt_tokens_details: { cached_tokens: 2500 } });
    expect(c).toBeCloseTo((500 * 2 + 2500 * 0.1 + 150 * 10) / 1e6, 10);
    expect(replyCost(tier, undefined)).toBe(0);
  });
});

import { isShort, normalise, randomCode, validLongCode } from "../functions/_lib/codes";

describe("room and invite codes", () => {
  it("makes 6-character Crockford codes and reads them the way the app writes them", () => {
    for (let i = 0; i < 200; i++) expect(isShort(randomCode())).toBe(true);
    expect(normalise("nami-7kq2xm", "NAMI")).toBe("7KQ2XM");
    expect(normalise("FRIEND-7KQ2XM", "FRIEND")).toBe("7KQ2XM");
    expect(normalise("FRIEND7KQ2XM", "FRIEND")).toBe("7KQ2XM");   // the app strips dashes first
    expect(isShort("7KQ2XO")).toBe(false);                          // O isn't Crockford
  });
  it("accepts long room codes by shape only and refuses junk", () => {
    expect(validLongCode("NAMI-0426-WSBF-DR1G-3440")).toBe("NAMI-0426-WSBF-DR1G-3440");
    expect(validLongCode("NAMI-7KQ2XM")).toBeNull();               // that's a short code
    expect(validLongCode("<script>")).toBeNull();
    expect(validLongCode("NAMI-" + "A".repeat(700))).toBeNull();
    expect(validLongCode(42)).toBeNull();
  });
});

import { cleanMessages, MAX_IMAGES } from "../functions/_lib/content";
import { cleanSession, minutesRun } from "../functions/_lib/voice";
import { limitsFor, resetsOn } from "../functions/_lib/tiers";

describe("plan limits", () => {
  const t = { label: "Plus", model: "m", budget_usd: 2.5, steam_budget_usd: 2.0, approx_messages: 600,
              price: { in: 1, cached_in: 0.1, out: 2 } } as TierConfig;
  it("gives Steam keys the smaller allowance and scales the message estimate", () => {
    expect(limitsFor(t, "web").budget).toBe(2.5);
    const s = limitsFor(t, "steam");
    expect(s.budget).toBe(2.0);
    expect(s.approx_messages).toBe(480);
    expect(s.daily).toBeCloseTo(0.5);
    expect(s.voice_budget).toBeCloseTo(1.2);
    expect(s.voice.model).toBe("gpt-realtime-2.1-mini");
  });
  it("resets on the first of next month", () => {
    expect(resetsOn(new Date("2026-12-14T10:00:00Z"))).toBe("2027-01-01");
  });
});

describe("cloud brain messages", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  it("accepts text and small screenshots, drops unknown fields", () => {
    const r = cleanMessages([{ role: "system", content: "hi", name: "x" },
      { role: "user", content: [{ type: "text", text: "what's on screen?" }, { type: "image_url", image_url: { url: png, detail: "weird" } }] }]);
    expect("error" in r).toBe(false);
    if ("error" in r) return;
    expect(r.images).toBe(1);
    expect(r.messages[0]).toEqual({ role: "system", content: "hi" });
    expect((r.messages[1].content as any)[1].image_url.detail).toBe("low");
  });
  it("refuses web image links, too many pictures and pictures from the assistant", () => {
    const img = (url: string) => ({ type: "image_url", image_url: { url } });
    expect("error" in cleanMessages([{ role: "user", content: [img("https://evil.example/x.png")] }])).toBe(true);
    expect("error" in cleanMessages([{ role: "user", content: Array(MAX_IMAGES + 1).fill(img(png)) }])).toBe(true);
    expect("error" in cleanMessages([{ role: "assistant", content: [img(png)] }])).toBe(true);
    expect("error" in cleanMessages([{ role: "tool", content: "x" }])).toBe(true);
  });
});

describe("plan voice", () => {
  it("forces the plan's voice model and keeps only known session fields", () => {
    const s = cleanSession({ type: "realtime", model: "gpt-realtime-2.1", instructions: "be Nami", extra: 1,
      audio: { output: { voice: "marin" }, input: { turn_detection: { type: "server_vad", silence_duration_ms: 50 } } },
      tools: [{ type: "function", name: "walk_to", description: "walk", parameters: { type: "object" } }] }, "gpt-realtime-2.1-mini") as any;
    expect(s.model).toBe("gpt-realtime-2.1-mini");
    expect(s.extra).toBeUndefined();
    expect(s.max_output_tokens).toBe(1024);
    expect(s.audio.input.turn_detection.silence_duration_ms).toBe(200);
    expect(s.tools[0].name).toBe("walk_to");
  });
  it("refuses odd voices and non-function tools", () => {
    expect("error" in cleanSession({ instructions: "x", audio: { output: { voice: "../x" } } }, "m")).toBe(true);
    expect("error" in cleanSession({ instructions: "x", tools: [{ type: "mcp", name: "x" }] }, "m")).toBe(true);
  });
  it("bills whole minutes by the site's clock, at least one, at most the session limit", () => {
    expect(minutesRun(1000, 1000)).toBe(1);
    expect(minutesRun(1000, 1061)).toBe(2);
    expect(minutesRun(0, 99_999)).toBe(60);
  });
});

import { compareVersions, offerFor, rolloutBucket, type ReleaseManifest } from "../functions/_lib/updates";

describe("app update manifest", () => {
  const m: ReleaseManifest = {
    version: "0.2.0", notes: "Faster on laptops", pub_date: "2027-01-10T12:00:00Z",
    platforms: { "windows-x86_64": { file: "NAMI_0.2.0_x64-setup.exe", signature: "dW50cnVzdGVk" } },
  };
  const site = "https://nami.example/";

  it("compares versions, pre-releases before releases", () => {
    expect(compareVersions("0.2.0", "0.1.9")).toBe(1);
    expect(compareVersions("0.10.0", "0.9.0")).toBe(1);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("0.2.0-beta.1", "0.2.0")).toBe(-1);
    expect(compareVersions("latest", "0.1.0")).toBeNull();
  });

  it("gives an older install the right JSON", () => {
    expect(offerFor(m, "windows", "x86_64", "0.1.0", "abc", site)).toEqual({
      version: "0.2.0", notes: "Faster on laptops", pub_date: "2027-01-10T12:00:00Z",
      url: "https://nami.example/api/updates/file/NAMI_0.2.0_x64-setup.exe", signature: "dW50cnVzdGVk",
    });
  });

  it("nothing (204) for the current or a newer version, another platform, or a bad file name", () => {
    expect(offerFor(m, "windows", "x86_64", "0.2.0", null, site)).toBeNull();
    expect(offerFor(m, "windows", "x86_64", "0.3.0", null, site)).toBeNull();
    expect(offerFor(m, "darwin", "aarch64", "0.1.0", null, site)).toBeNull();
    expect(offerFor(m, "windows", "x86_64", "junk", null, site)).toBeNull();
    expect(offerFor(null, "windows", "x86_64", "0.1.0", null, site)).toBeNull();
    const bad = { ...m, platforms: { "windows-x86_64": { file: "../secret.json", signature: "x" } } };
    expect(offerFor(bad, "windows", "x86_64", "0.1.0", null, site)).toBeNull();
  });

  it("staged rollout: a stable share of installs, none without an id", () => {
    const staged = { ...m, rollout: 10 };
    let offered = 0;
    for (let i = 0; i < 2000; i++) if (offerFor(staged, "windows", "x86_64", "0.1.0", `install-${i}`, site)) offered++;
    expect(offered / 2000).toBeGreaterThan(0.05);
    expect(offered / 2000).toBeLessThan(0.15);
    expect(rolloutBucket("same")).toBe(rolloutBucket("same"));
    expect(offerFor(staged, "windows", "x86_64", "0.1.0", null, site)).toBeNull();
    expect(offerFor({ ...m, rollout: 0 }, "windows", "x86_64", "0.1.0", "x", site)).toBeNull();
  });
});
