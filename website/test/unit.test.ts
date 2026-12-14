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
