import { describe, expect, it } from "vitest";
import { exportBlocker, exportItems } from "./workshop";
describe("workshop helpers", () => {
    it("turns ticked keys into export items, companions say if their model goes along", () => {
        const items = exportItems(new Set(["outfit:hoodie.vrm", "companion:abc123", "room_layout:neon"]), new Set(["abc123"]));
        expect(items).toEqual([{ type: "outfit", ref: "hoodie.vrm" }, { type: "companion", ref: "abc123", with_avatar: true },
            { type: "room_layout", ref: "neon" }]);
    });
    it("keeps refs that contain colons whole", () => {
        expect(exportItems(new Set(["room_model:my:cave"]), new Set())).toEqual([{ type: "room_model", ref: "my:cave" }]);
    });
    it("explains what's missing before a pack can be made", () => {
        const f = { title: "Cosy", creator: "Tally", description: "", licence: "CC-BY-4.0", made_by_me: false };
        expect(exportBlocker(f, 0)).toMatch(/Tick at least one/);
        expect(exportBlocker(f, 2)).toMatch(/I made this/);
        expect(exportBlocker({ ...f, made_by_me: true }, 2)).toBeNull();
        expect(exportBlocker({ ...f, title: " ", made_by_me: true }, 2)).toMatch(/title/);
    });
});
