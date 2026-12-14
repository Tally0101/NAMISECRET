import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkModMessage, clean, permsFrom, RateLimit, toModEvent, type ModPerms } from "./protocol";

const ALL: ModPerms = { events: ["chat.said", "game.event", "timer", "ui.click"], outputs: ["panel", "expression", "context"], timer_s: 60 };
const NONE: ModPerms = { events: [], outputs: [], timer_s: 60 };

describe("what a script mod may send", () => {
  it("only outputs it was allowed", () => {
    const panel = { kind: "panel", panel: { title: "Deaths", text: "3" } };
    expect(checkModMessage(panel, ALL)).toEqual({ kind: "panel", panel: { title: "Deaths", text: "3", buttons: [] } });
    expect(checkModMessage(panel, NONE)).toBeNull();
    expect(checkModMessage({ kind: "context", text: "hi" }, NONE)).toBeNull();
    expect(checkModMessage({ kind: "expression", expression: { emotion: "happy" } }, NONE)).toBeNull();
  });

  it("panels are short plain text with at most 3 safe buttons", () => {
    const a = checkModMessage({ kind: "panel", panel: {
      title: "<img src=x onerror=alert(1)>" + "x".repeat(100), text: "line\u0000two\nthree",
      buttons: [{ id: "ok", label: "OK" }, { id: "bad id!", label: "x" }, { id: "b", label: "" }, { id: "c", label: "C" }, { id: "d", label: "D" }],
    } }, ALL);
    expect(a?.kind).toBe("panel");
    if (a?.kind !== "panel" || !a.panel) throw new Error("no panel");
    expect(a.panel.title.length).toBe(40);                 // text stays text; React escapes it
    expect(a.panel.text).toBe("line two three");
    expect(a.panel.buttons).toEqual([{ id: "ok", label: "OK" }]);   // only the first 3 are looked at; 2 of those are bad
    expect(checkModMessage({ kind: "panel", panel: null }, ALL)).toEqual({ kind: "panel", panel: null });
    expect(checkModMessage({ kind: "panel", panel: {} }, ALL)).toBeNull();
  });

  it("expressions use the closed lists and can't max out", () => {
    expect(checkModMessage({ kind: "expression", expression: { emotion: "evil", gesture: "nod" } }, ALL)).toBeNull();
    const a = checkModMessage({ kind: "expression", expression: { emotion: "happy", gesture: "rm -rf", intensity: 99 } }, ALL);
    expect(a).toEqual({ kind: "expression", expression: { emotion: "happy", gesture: "none", intensity: 0.8, source: "mod" } });
  });

  it("ignores junk", () => {
    for (const junk of [null, 1, "panel", { kind: "eval", code: "x" }, { kind: "context", text: { toString: () => "x" } }]) {
      expect(checkModMessage(junk, ALL)).toBeNull();
    }
    expect(clean("a\u2028b", 10)).toBe("a b");
  });

  it("rate limit trips when flooded", () => {
    const r = new RateLimit(3, 1000);
    expect([r.hit(0), r.hit(1), r.hit(2), r.hit(3)]).toEqual([true, true, true, false]);
    expect(r.hit(2000)).toBe(true);
  });

  it("permissions are read strictly", () => {
    expect(permsFrom({ events: ["timer", "keys.read"], outputs: ["panel", "network"], timer_s: 1 }))
      .toEqual({ events: ["timer"], outputs: ["panel"], timer_s: 10 });
    expect(permsFrom(null)).toEqual({ events: [], outputs: [], timer_s: 60 });
  });
});

describe("what a mod hears", () => {
  it("chat lines and game moments only", () => {
    expect(toModEvent({ type: "line", role: "user", text: "hi" })).toEqual({ name: "chat.said", data: { who: "user", text: "hi" } });
    expect(toModEvent({ type: "line", role: "system", text: "x" })).toBeNull();
    expect(toModEvent({ type: "expression", emotion: "happy", intensity: 1 })).toBeNull();
    expect(toModEvent({ type: "game", game: "rally", result: "win", seconds: 61.4 }))
      .toEqual({ name: "game.event", data: { game: "rally", kind: "win", seconds: 61 } });
  });
});

describe("the sandbox page", () => {
  it("allows only its own hashed bootstrap, blob workers and no network", () => {
    const html = readFileSync(new URL("../../public/mod-sandbox.html", import.meta.url), "utf8");
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? "";
    const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
    const hash = createHash("sha256").update(script).digest("base64");
    expect(csp).toContain(`'sha256-${hash}'`);
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("unsafe-inline");
  });
});
