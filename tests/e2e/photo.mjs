// Headless check of photo mode (📸) and the Discord status settings. Works in offline/mock mode.
//   node tests/e2e/photo.mjs [baseUrl] [outDir]
// Saves screenshots of the viewfinder and of the saved pictures into outDir.
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const base = process.argv[2] ?? "http://127.0.0.1:8765";
const out = process.argv[3] ?? ".";
const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && !/favicon|404/.test(m.text())) errors.push(m.text()); });
const results = {};

await page.addInitScript(() => { try { localStorage.setItem("nami.onboarded", "99"); } catch { /* sandboxed mod frames have no storage */ } });   // skip the first-launch welcome
// 18+ gate (src/safety): answer it for this test backend so it doesn't cover the app
await fetch(`${base}/api/safety/age`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ birth_year: 1990, birth_month: 1 }) }).catch(() => {});
await page.goto(base, { waitUntil: "networkidle" });
await page.waitForSelector("canvas");
await page.waitForTimeout(2500);

await page.click('button[title^="Photo mode"]');
await page.waitForSelector(".photo-mode");
results.toolbarHidden = !(await page.isVisible("nav.controls"));
await page.click('.photo-chip:has-text("idol pose")');
await page.click('.photo-tabs button:has-text("face")');
await page.click('.photo-chip:has-text("smile")');
await page.click('.photo-tabs button:has-text("filter")');
await page.click('.photo-chip:has-text("dreamy")');
await page.click('.photo-chip:has-text("instant photo")');
await page.click('.photo-top button:has-text("pause")');
// drag to turn around her a little, then zoom in
const vf = await page.$(".photo-drag");
const bb = await vf.boundingBox();
await page.mouse.move(bb.x + bb.width / 2, bb.y + 200);
await page.mouse.down();
await page.mouse.move(bb.x + bb.width / 2 - 120, bb.y + 190, { steps: 6 });
await page.mouse.up();
await page.mouse.wheel(0, -200);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/photo-viewfinder.png` });

const save = async (fmt, name) => {
  await page.click('.photo-tabs button:has-text("size")');
  await page.click(`.photo-chip:has-text("${fmt}")`);
  await page.waitForTimeout(500);
  await page.click(".photo-shoot");
  await page.waitForSelector(".photo-saved img", { timeout: 20000 });
  const file = await page.textContent(".photo-saved code");
  const r = await page.request.get(`${base}/api/photos/file/${encodeURIComponent(file)}`);
  writeFileSync(`${out}/${name}`, await r.body());
  await page.screenshot({ path: `${out}/photo-saved-${name}` });
  await page.click('.photo-saved button:has-text("take another")');
  return file;
};
results.phone = await save("phone wallpaper", "phone.png");
await page.click('.photo-tabs button:has-text("filter")');
await page.click('.photo-chip:has-text("sparkles")');
await page.click('.photo-chip:has-text("no filter")');
await page.click('.photo-tabs button:has-text("camera")');
await page.click('.photo-chip:has-text("full body")');
await page.click('.photo-tabs button:has-text("pose")');
await page.click('.photo-chip:has-text("cheer")');
await page.waitForTimeout(1200);
results.desktop = await save("PC wallpaper", "desktop.png");
results.list = (await (await page.request.get(`${base}/api/photos`)).json()).photos.length;

await page.click('.photo-top button:has-text("done")');
results.toolbarBack = await page.isVisible("nav.controls");

// Settings: Discord status
await page.click('button[title="Settings"]');
await page.waitForSelector(".presence-settings");
await page.waitForTimeout(1200);
results.presenceText = await page.textContent(".presence-settings .hint");
await page.locator(".presence-settings").screenshot({ path: `${out}/presence-settings.png` });
results.presence = await (await page.request.get(`${base}/api/presence`)).json();

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
if (errors.length) process.exit(1);   // fail CI on page errors
