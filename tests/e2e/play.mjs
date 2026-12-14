// Headless check of the play-together features (✨ panel): mini-games, clip buffer + save,
// trophies, co-host settings and the transparent OBS overlay page. Works in offline/mock mode.
//   node tests/e2e/play.mjs [baseUrl] [outDir]
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://127.0.0.1:8765";
const out = process.argv[3] ?? ".";
const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
await page.addInitScript(() => {
  try {
    localStorage.setItem("nami.onboarded", "99");   // skip the first-launch welcome
    // This script checks the ✨ panel, not the 3D room. CI runners have no GPU, so the room renders
    // on the CPU (SwiftShader); on "high" it starves the page and clicks time out waiting for frames.
    localStorage.setItem("nami.graphics", "low");
    localStorage.setItem("nami.maxFps", "4");   // CI drew ~2-3 fps uncapped; leave the page time for clicks
  } catch { /* sandboxed mod frames have no storage */ }
});
// 18+ gate (src/safety): answer it for this test backend so it doesn't cover the app
await fetch(`${base}/api/safety/age`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ birth_year: 1990, birth_month: 1 }) }).catch(() => {});
// GPU-less CI runners draw the page on the CPU and every step there is several times slower
// than on a PC, so allow 2 min per step instead of Playwright's 30 s.
page.setDefaultTimeout(120_000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && !/favicon|404/.test(m.text())) errors.push(m.text()); });
const results = {};

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForSelector("canvas");
await page.waitForTimeout(3000);
// The ✨ panel can stay in the page while another drawer (chat) covers or hides it, so check that its
// tabs are visible, not just present, and reopen it when they aren't.
const open = async () => {
  if (!(await page.isVisible(".play-tabs"))) await page.click('button[title^="Mini-games"]');
  await page.waitForSelector(".play-tabs", { state: "visible" });
};
const tab = async (name) => { await open(); await page.click(`.play-tab:has-text("${name}")`); await page.waitForTimeout(300); };

// Buttons inside a mini-game: wait until visible, then click without Playwright's "stable" check.
// On GPU-less CI runners (the clip recorder and the CPU-drawn room share 2 cores) that check
// can wait for minutes although nothing moves; the waits that follow each click still verify it worked.
const press = async (sel) => { const l = page.locator(sel).first(); await l.waitFor({ state: "visible" }); await l.click({ force: true }); };

// Frames per second the page manages (CI diagnosis: GPU-less runners draw on the CPU).
const fps = (label) => page.evaluate(() => new Promise((res) => {
  let n = 0; const t0 = performance.now();
  const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res(n / 2); };
  requestAnimationFrame(tick);
})).then((f) => console.log(`fps ${label}: ${f}`));
await fps("before clip buffer");
// clip buffer on early so it has something to save
await tab("clips");
await page.check('.play-list input[type="checkbox"]');
await page.waitForSelector(".clip-fab");
await fps("after clip buffer on");

// trivia (offline: built-in questions)
await tab("games");
await press('.play-card:has-text("Trivia Night")');
await press('.play-game button:has-text("start")');
await page.waitForSelector(".quiz-choice");
for (let i = 0; i < 8; i++) {
  console.log(`trivia question ${i + 1}`);
  // answer while the question is open; on a slow CI runner its timer can run out first, which
  // disables the choices and shows "⏎" straight away, so only click a choice that is still enabled
  const next = page.locator('.play-game button:has-text("⏎")');
  await page.locator('.quiz-choice:enabled >> nth=0').or(next).first().waitFor();
  if (!(await next.isVisible())) await page.locator(".quiz-choice:enabled >> nth=0").click({ force: true }).catch(() => {});
  await page.waitForSelector('.play-game button:has-text("⏎")');
  if (i === 0) await page.screenshot({ path: `${out}/play-trivia.png` });
  await press('.play-game button:has-text("⏎")');
  // let the next question (or the result) replace this one before looking again
  await page.locator('.play-game button:has-text("⏎")').waitFor({ state: "hidden" }).catch(() => {});
}
await page.waitForSelector(".game-result");
results.trivia = await page.textContent(".game-result");
await press('.play-game button[aria-label="Close game"]');

// cards
await tab("games");
await press('.play-card:has-text("Neon Eights")');
await press('.play-game button:has-text("deal")');
await page.waitForSelector(".card-table");
await page.screenshot({ path: `${out}/play-cards.png` });
await press('.play-game button[aria-label="Close game"]');

// rhythm
await tab("games");
await press('.play-card:has-text("Neon Beat")');
await press('.play-game button:has-text("start")');
for (let i = 0; i < 12; i++) { await page.keyboard.press("dfjk"[i % 4]); await page.waitForTimeout(250); }
await page.screenshot({ path: `${out}/play-rhythm.png` });
await press('.play-game button[aria-label="Close game"]');

// auto-clip: hype in the chat makes her save the moment herself (buffer has run > 12 s)
await page.waitForTimeout(3000);
await page.click('button[title="Text chat"]');
for (const t of ["HAHAHA NO WAY LETS GO!!", "OMG that was CLUTCH hahaha!!"]) {
  await page.fill(".chat-input input", t);
  await page.click(".chat-input button[type=submit]");
  await page.waitForTimeout(400);
}
await page.waitForSelector('.play-toast:has-text("clipped that herself")', { timeout: 60000 });
results.autoClip = await page.textContent('.play-toast:has-text("clipped that herself")');
await tab("clips");
await page.waitForSelector(".clip-caption");
results.autoCaption = await page.textContent(".clip-caption");
await page.screenshot({ path: `${out}/play-autoclip.png` });

// save a clip by hand
await page.waitForTimeout(4000);
await page.click(".clip-fab");
await page.waitForSelector('.play-toast:has-text("Saved")', { timeout: 60000 });
results.clip = await page.textContent('.play-toast:has-text("Saved")');

// trophies
await tab("trophies");
await page.waitForSelector(".trophy-shelf");
results.trophies = await page.locator(".trophy.won").count();
await page.screenshot({ path: `${out}/play-trophies.png` });

// co-host
await tab("stream");
await page.fill('label:has-text("Answer at most") input', "15");
await page.click('.play-list button:has-text("start co-hosting")');
await page.waitForSelector('.play-list button:has-text("stop co-hosting")');
await page.fill('.play-list .chat-input input', "go to www.spam.com");
await page.click('.play-list .chat-input button');
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/play-cohost.png` });

// watch tab renders
await tab("watch");
results.watch = await page.isVisible('button:has-text("start a watch party")');

// overlay page: transparent background. Close the app page first: two pages both rendering
// WebGL on the CPU (SwiftShader) starve each other on 2-core CI runners and the screenshot times out.
await page.close();
const ov = await browser.newPage({ viewport: { width: 600, height: 800 } });
ov.on("pageerror", (e) => errors.push(`overlay: ${e}`));
await ov.goto(`${base}/overlay`, { waitUntil: "networkidle" });
await ov.waitForTimeout(4000);
await ov.screenshot({ path: `${out}/play-overlay.png`, omitBackground: true });
results.overlayCorner = await ov.evaluate(() => {
  const c = document.querySelector("canvas");
  const g = document.createElement("canvas"); g.width = c.width; g.height = c.height;
  const x = g.getContext("2d"); x.drawImage(c, 0, 0);
  return Array.from(x.getImageData(2, 2, 1, 1).data);   // top-left pixel: should be see-through
});

console.log(JSON.stringify({ results, errors }, null, 1));
await browser.close();
if (errors.length) process.exit(1);
