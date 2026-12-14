import { describe, expect, it } from "vitest";
import { vrmFlip } from "./vrmAvatar";
describe("VRM 0.x poses", () => {
    it("flips X/Z bone rotations only for VRM 0.x models", () => {
        expect(vrmFlip("0")).toBe(-1);
        expect(vrmFlip("1")).toBe(1);
        expect(vrmFlip(undefined)).toBe(1);
    });
});
