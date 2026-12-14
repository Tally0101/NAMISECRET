import { describe, expect, it } from "vitest";
import { guessDeviceName, pairCodeFromHash } from "./client";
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
