import { describe, expect, it } from "vitest";
import type { MemoryRecord } from "../lib/api";
import { ago, viewMemories } from "./memoryView";

const mem = (id: string, text: string, extra: Partial<MemoryRecord> = {}): MemoryRecord => ({
  id, text, category: "general", kind: "fact", origin: "user", source: "", status: "approved",
  created_at: 100, use_count: 0, pinned: false, ...extra,
});

const items = [
  mem("a", "Likes pixel art games", { category: "preference", created_at: 1 }),
  mem("b", "Is building a rhythm game", { category: "project", created_at: 3, pinned: true }),
  mem("c", "Maybe moving soon", { status: "pending", created_at: 2 }),
  mem("d", "Thought pineapple pizza is fine", { status: "rejected" }),
  mem("core_x", "A shared joke about dial-up", { origin: "core", kind: "joke_or_fiction" }),
  mem("e", "Beat the farming game", { category: "gaming", created_at: 5 }),
];

describe("viewMemories", () => {
  it("groups pending, pinned, the rest and core, hiding rejected", () => {
    const v = viewMemories(items);
    expect(v.pending.map((m) => m.id)).toEqual(["c"]);
    expect(v.pinned.map((m) => m.id)).toEqual(["b"]);
    expect(v.rest.map((m) => m.id)).toEqual(["e", "a"]); // newest first
    expect(v.core.map((m) => m.id)).toEqual(["core_x"]);
    expect(v.total).toBe(5);
  });

  it("filters by words and category", () => {
    expect(viewMemories(items, "GAME").shown).toBe(3);
    expect(viewMemories(items, "game", "gaming").rest.map((m) => m.id)).toEqual(["e"]);
    expect(viewMemories(items, "pixel games").rest.map((m) => m.id)).toEqual(["a"]);
    expect(viewMemories(items, "nothing like this").shown).toBe(0);
  });
});

describe("ago", () => {
  it("reads naturally", () => {
    expect(ago(1000, 1030)).toBe("just now");
    expect(ago(0, 3 * 86400 + 5)).toBe("3 days ago");
    expect(ago(0, 3600)).toBe("1 hour ago");
  });
});
