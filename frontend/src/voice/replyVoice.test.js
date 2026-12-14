import { describe, expect, it, vi } from "vitest";
import { ReplyVoice } from "./replyVoice";
describe("ReplyVoice", () => {
    it("uses the browser voice when chosen", () => {
        const v = new ReplyVoice();
        const spy = vi.spyOn(v.browser, "speak").mockImplementation(() => { });
        v.voice = "browser";
        v.speak("hi");
        expect(spy).toHaveBeenCalledWith("hi", undefined, undefined);
    });
    it("falls back to the browser voice when it can't play backend audio", () => {
        const v = new ReplyVoice();
        const spy = vi.spyOn(v.browser, "speak").mockImplementation(() => { });
        const errors = [];
        v.onError = (m) => errors.push(m);
        v.voice = "piper:en_US-hfc_female-medium";
        v.speak("hello there"); // the test environment has no AudioContext
        expect(spy).toHaveBeenCalledOnce();
        expect(errors.length).toBe(1);
        expect(v.speaking).toBe(false);
    });
});
