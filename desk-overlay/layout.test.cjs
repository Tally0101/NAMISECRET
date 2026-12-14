const test = require("node:test");
const assert = require("node:assert/strict");
const { boundsFor, cleanSettings, pageUrl, sizeOf, trayTip } = require("./layout.cjs");

const area = { x: 0, y: 0, width: 1920, height: 1040 };   // 1080p minus the taskbar

test("corners sit inside the work area with a margin", () => {
  const br = boundsFor(cleanSettings({}), area);
  assert.deepEqual(br, { x: 1920 - 340 - 12, y: 1040 - 440 - 12, width: 340, height: 440 });
  const tl = boundsFor(cleanSettings({ corner: "top-left", size: "small" }), area);
  assert.deepEqual(tl, { x: 12, y: 12, width: 260, height: 340 });
});

test("a dragged position wins but is kept on screen", () => {
  const b = boundsFor(cleanSettings({ x: 5000, y: -50 }), area);
  assert.equal(b.x, 1920 - 340);
  assert.equal(b.y, 0);
});

test("full body gets a taller window", () => {
  const [, face] = sizeOf(cleanSettings({}));
  const [, body] = sizeOf(cleanSettings({ shot: "full_body" }));
  assert.ok(body > face);
});

test("settings: unknown values fall back to defaults", () => {
  const s = cleanSettings({ corner: "middle", size: "huge", shot: "x", bubble: "yes", x: "1" });
  assert.deepEqual(s, { corner: "bottom-right", size: "medium", shot: "face", bubble: true, x: null, y: null });
});

test("page url is local only and carries the options", () => {
  assert.equal(pageUrl("http://127.0.0.1:8765", cleanSettings({ shot: "full_body", bubble: false })),
    "http://127.0.0.1:8765/desk?shot=full_body&bubble=0");
  assert.throws(() => pageUrl("https://example.com", cleanSettings({})));
});

test("tray tooltip shows when the wake word is listening", () => {
  assert.ok(!trayTip(null).includes("Hey Nami"));
  assert.ok(!trayTip({ enabled: false, listening: false }).includes("Hey Nami"));
  assert.ok(trayTip({ enabled: true, listening: true }).includes("● Listening for \"Hey Nami\""));
  assert.ok(trayTip({ enabled: true, listening: false }).includes("paused"));
});
