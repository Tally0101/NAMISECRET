// Game overlay check: opens 🪟, checks Nami's canvas moved into the always-on-top window,
// a chat reply shows in its bubble, and ⤢ brings her back. Usage (backend running):
//   node tests/e2e/overlay.mjs [baseUrl] [outDir]
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://127.0.0.1:8765";
const out = process.argv[3] ?? ".";
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
await page.addInitScript(() => { try { localStorage.setItem("nami.onboarded", "99"); } catch { /* sandboxed mod frames have no storage */ } });   // skip the first-launch welcome
// 18+ gate (src/safety): answer it for this test backend so it doesn't cover the app
await fetch(`${base}/api/safety/age`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ birth_year: 1990, birth_month: 1 }) }).catch(() => {});
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
await page.goto(base, { waitUntil: "networkidle" });
await page.waitForSelector("canvas");
await page.waitForTimeout(3000);
console.log("pip supported:", await page.evaluate(() => "documentPictureInPicture" in window));
const popupP = ctx.waitForEvent("page", { timeout: 5000 }).catch(() => null);
await page.click('button[title="Put Nami on your game"]');
await page.click('text=Little window (picture-in-picture)');
const popup = await popupP;
await page.waitForTimeout(1500);
const pipInfo = await page.evaluate(() => {
  const w = window.documentPictureInPicture?.window;
  return w ? { pip: true, html: w.document.body.innerHTML.slice(0, 300), canvases: w.document.querySelectorAll("canvas").length } : { pip: false };
});
console.log("pip window:", JSON.stringify(pipInfo), "popup:", !!popup);
const win = popup;
if (win) {
  await win.setViewportSize({ width: 300, height: 380 });
  await win.waitForTimeout(4000);
  console.log("canvas in popup:", await win.locator("canvas").count(), "main canvases:", await page.locator("canvas").count());
  // say something in text chat to see the bubble
  await page.click('button[title="Text chat"]');
  await page.fill(".chat-input input", "hey nami");
  await page.click(".chat-input button[type=submit]");
  await page.waitForSelector(".bubble.assistant", { timeout: 15000 });
  await win.waitForTimeout(1500);
  console.log("bubble:", await win.locator(".ov-bubble").textContent().catch(() => null));
  const fps = await page.evaluate(() => window.namiStage.stats.fps);
  console.log("fps in overlay:", fps);
  await win.hover(".ov-view");
  await win.waitForTimeout(400);
  await win.screenshot({ path: `${out}/overlay.png` });
  await page.screenshot({ path: `${out}/main.png` });
  await win.click('button[title^="Put Nami back"]');
  await page.waitForTimeout(1500);
  console.log("after close main canvases:", await page.locator("canvas").count(), "popup closed:", win.isClosed());
  await page.click('button[title="Text chat"]');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/back.png` });
}
console.log("errors:", errors);
if (!win || errors.length) process.exitCode = 1;
await browser.close();
