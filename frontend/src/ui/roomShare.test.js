import { describe, expect, it } from "vitest";
import { canPlace, extractCode, getThisLook } from "./roomShare";
describe("room codes", () => {
    it("finds a code in whatever was pasted", () => {
        expect(extractCode("NAMI-0426-WSBF-DR0G")).toBe("NAMI-0426WSBFDR0G");
        expect(extractCode("visit my room!! nami-7kq2xm")).toBe("NAMI-7KQ2XM");
        expect(extractCode("NAMI7KQ2XM")).toBe("NAMI-7KQ2XM");
        expect(extractCode("hello")).toBeNull();
        expect(extractCode("NAMI-12")).toBeNull();
    });
    it("says how to get a missing item, and gifts need earning", () => {
        expect(getThisLook({ name: "Best friends poster", how: "invite" })).toMatch(/invite a friend/);
        expect(getThisLook({ name: "space couch", how: "update" })).toMatch(/newer NAMI/);
        expect(canPlace("beanbag", [])).toBe(true);
        expect(canPlace("friend_poster", [])).toBe(false);
        expect(canPlace("friend_poster", ["friend_poster"])).toBe(true);
    });
});
