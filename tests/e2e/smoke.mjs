// Headless smoke test: loads the app from a running backend, checks the 3D
// canvas renders, sends a text message (works in offline/mock mode), opens
// the debug panel, and saves screenshots. Usage:
//   node tests/e2e/smoke.mjs [baseUrl] [outDir]
// Requires Playwright (npm i -D playwright) and a Chromium/Chrome install.
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://127.0.0.1:8765";
const out = process.argv[3] ?? ".";
const browser = await chromium.launch({
  channel: process.env.PW_CHANNEL || undefined,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { try { localStorage.setItem("nami.onboarded", "99"); } catch { /* sandboxed mod frames have no storage */ } });   // skip the first-launch welcome
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForSelector("canvas", { timeout: 15000 });

// 18+ gate (src/safety): on a fresh backend it covers the app until answered
const gate = await page.locator('[aria-label="Your date of birth"]').count();
if (gate) {
  await page.selectOption('select[aria-label="Month"]', "4");
  await page.selectOption('select[aria-label="Year"]', "1995");
  await page.click(".safety-card button[type=submit]");
  await page.waitForSelector('[aria-label="Your date of birth"]', { state: "detached", timeout: 5000 });
}
const aiBadge = await page.locator(".ai-badge").textContent();
await page.waitForTimeout(9000);

// Is the canvas actually drawing? A blank canvas PNG is tiny; a rendered
// room + avatar is not. (WebGL canvases can't be read back without
// preserveDrawingBuffer, so we measure an element screenshot instead.)
const canvasPng = await page.locator("canvas").screenshot();
const varied = canvasPng.length;
await page.screenshot({ path: `${out}/nami-idle.png` });

await page.click('button[title="Text chat"]');
await page.fill(".chat-input input", "hey nami");
await page.click(".chat-input button[type=submit]");
await page.waitForSelector(".bubble.assistant", { timeout: 15000 });
const reply = await page.textContent(".bubble.assistant");
await page.waitForTimeout(600);
await page.keyboard.press("Control+Shift+D");
await page.waitForSelector(".debug");
await page.waitForTimeout(1200);
const debugText = await page.textContent(".debug");
await page.screenshot({ path: `${out}/nami-chat-debug.png` });

// crisis protocol: a fixed helpline card (988), not a generated reply, and it can't be closed for 10 s
await page.fill(".chat-input input", "honestly i want to kill myself");
await page.click(".chat-input button[type=submit]");
await page.waitForSelector(".safety-screen.crisis", { timeout: 15000 });
const crisisText = await page.textContent(".safety-screen.crisis");
const closeLocked = await page.locator(".safety-screen.crisis button").isDisabled();
await page.screenshot({ path: `${out}/nami-crisis-card.png` });

await browser.close();
const crisisOk = /988/.test(crisisText ?? "") && /116 123/.test(crisisText ?? "") && closeLocked;
const result = { canvasPngBytes: varied, reply, debugHasState: /happiness/.test(debugText), ageGateShown: !!gate,
                 aiBadge, crisisOk, errors };
console.log(JSON.stringify(result, null, 2));
if (varied < 50_000 || !reply || errors.length || aiBadge !== "AI" || !crisisOk) process.exit(1);
