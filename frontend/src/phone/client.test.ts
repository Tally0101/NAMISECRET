import { describe, expect, it } from "vitest";
import { guessDeviceName, keyBytes, pairCodeFromHash, pushSupport } from "./client";
import { parsePush } from "./swPayload";
import { pairLink } from "../ui/PhonePanel";

describe("phone client helpers", () => {
  it("reads the pairing code from the QR link fragment", () => {
    expect(pairCodeFromHash("#pair=012345")).toBe("012345");
    expect(pairCodeFromHash("#x=1&pair=999999")).toBe("999999");
    expect(pairCodeFromHash("#pair=12345")).toBeNull();
    expect(pairCodeFromHash("#pair=1234567")).toBeNull();
    expect(pairCodeFromHash("")).toBeNull();
    expect(pairCodeFromHash(new URL(pairLink("http://192.168.1.5:8766/", "424242")).hash)).toBe("424242");
  });
  it("guesses a friendly device name", () => {
    expect(guessDeviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("iPhone");
    expect(guessDeviceName("Mozilla/5.0 (Linux; Android 15; Pixel 9)")).toBe("Pixel");
    expect(guessDeviceName("Mozilla/5.0 (Linux; Android 14; SM-S921B)")).toBe("Samsung phone");
    expect(guessDeviceName("curl")).toBe("phone");
  });
});

const env = { secure: true, serviceWorker: true, pushManager: true, notification: true, standalone: false,
  ua: "Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140" };
const iphone = (v: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${v} like Mac OS X) Safari/605`;

describe("phone notifications", () => {
  it("only works on HTTPS", () => {
    expect(pushSupport({ ...env, secure: false }).state).toBe("needs-https");
    expect(pushSupport(env).state).toBe("ok");
  });
  it("explains the iPhone home-screen step and the iOS version", () => {
    const home = pushSupport({ ...env, ua: iphone("18_1") });
    expect(home.state).toBe("ios-home-screen");
    expect(home.state !== "ok" && home.message).toMatch(/Add to Home Screen/);
    expect(pushSupport({ ...env, ua: iphone("18_1"), standalone: true }).state).toBe("ok");
    expect(pushSupport({ ...env, ua: iphone("16_3"), standalone: true }).state).toBe("ios-too-old");
    expect(pushSupport({ ...env, ua: iphone("16_4"), standalone: true }).state).toBe("ok");
  });
  it("says so when the browser has no push", () => {
    expect(pushSupport({ ...env, pushManager: false }).state).toBe("unsupported");
  });
  it("decodes the VAPID key", () => {
    expect(Array.from(keyBytes("BAEC_w"))).toEqual([4, 1, 2, 255]);
  });
  it("always has something to show, and never opens another site", () => {
    expect(parsePush('{"title":"Nami","body":"Your 6:00 PM reminder","tag":"reminder"}'))
      .toEqual({ title: "Nami", body: "Your 6:00 PM reminder", tag: "reminder", url: "/" });
    expect(parsePush(null).body).toBeTruthy();
    expect(parsePush("not json").body).toBe("not json");
    expect(parsePush('{"url":"https://evil.example"}').url).toBe("/");
    expect(parsePush('{"url":"//evil.example"}').url).toBe("/");
  });
});
