// Nami on the game: the /desk page (shown in the see-through desk-overlay window) mirrors the
// app: mouth, phase, lines and expressions. Usage (backend running): node tests/e2e/desk.mjs [baseUrl] [outDir]
import { chromium } from "playwright";
const base = process.argv[2] ?? "http://127.0.0.1:8765";
const out = process.argv[3] ?? ".";
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx.addInitScript(() => localStorage.setItem("nami.onboarded", "99"));   // skip the first-launch welcome
const errors = [];
const app = await ctx.newPage();
await app.addInitScript(() => localStorage.setItem("nami.onboarded", "99"));   // skip the first-launch welcome
app.on("pageerror", (e) => errors.push("app: " + e));
await fetch(`${base}/api/safety/age`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ birth_year: 1990, birth_month: 1 }) }).catch(() => {});   // 18+ gate
await app.goto(base, { waitUntil: "networkidle" });
await app.waitForSelector("canvas");
const desk = await ctx.newPage();
desk.on("pageerror", (e) => errors.push("desk: " + e));
desk.on("console", (m) => { if (m.type() === "error") errors.push("desk console: " + m.text()); });
await desk.setViewportSize({ width: 340, height: 440 });
await desk.goto(`${base}/desk`, { waitUntil: "domcontentloaded" });
await desk.waitForSelector("canvas");
await desk.waitForTimeout(4500);   // mirror polls listeners every 3 s
const st = await (await fetch(`${base}/api/desk/status`)).json();
console.log("listeners:", st.listeners);
// she talks in the app: mouth open there must open it on the desk page
await app.evaluate(() => { window.namiStage.debug.setMouth({ open: 0.8, aa: 0.7, oh: 0.3, ee: 0 }); window.namiStage.world.dispatch({ type: "set_phase", phase: "speaking" }); });
// poll instead of a fixed wait: GPU-less CI runners draw slowly, so the mirrored mouth can take a while
await desk.waitForFunction(() => window.namiStage.lastMouth.open >= 0.3, null, { timeout: 15000 }).catch(() => {});
const open = await desk.evaluate(() => window.namiStage.lastMouth.open);
console.log("desk mouth open while app talks:", open.toFixed(2));
await app.evaluate(() => { window.namiStage.debug.setMouth(null); window.namiStage.world.dispatch({ type: "set_phase", phase: "idle" }); });
await desk.waitForFunction(() => window.namiStage.lastMouth.open < 0.05, null, { timeout: 15000 }).catch(() => {});
console.log("desk mouth after:", (await desk.evaluate(() => window.namiStage.lastMouth.open)).toFixed(2));
// a chat reply shows in the desk bubble
await app.click('button[title="Text chat"]');
await app.fill(".chat-input input", "hey nami");
await app.click(".chat-input button[type=submit]");
await app.waitForSelector(".bubble.assistant", { timeout: 15000 });
await desk.waitForTimeout(1200);
console.log("desk bubble:", await desk.locator(".dk-say").textContent(), "visible:", !(await desk.locator(".dk-say").getAttribute("class")).includes("gone"));
// expression mirrored
await app.evaluate(() => window.namiStage.director.express({ emotion: "happy", intensity: 0.9, gesture: "wave" }));
await desk.waitForTimeout(600);
// move mode styling
await desk.evaluate(() => window.namiDesk.setEdit(true));
await desk.screenshot({ path: `${out}/desk-edit.png`, omitBackground: true });
await desk.evaluate(() => window.namiDesk.setEdit(false));
await desk.waitForTimeout(300);
await desk.screenshot({ path: `${out}/desk.png`, omitBackground: true });
const bg = await desk.evaluate(() => getComputedStyle(document.body).backgroundColor);
console.log("desk body background:", bg);
console.log("errors:", errors);
if (errors.length || st.listeners < 1 || open < 0.3) process.exitCode = 1;
await browser.close();
