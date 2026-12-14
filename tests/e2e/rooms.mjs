// Headless check of room codes + invites (👗 → Decorate) and the "Our week" recap (✨ → Clips).
// Works in offline/mock mode; the website isn't live, so short codes and invites should say so.
//   node tests/e2e/rooms.mjs [baseUrl] [outDir]
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://127.0.0.1:8765";
const out = process.argv[3] ?? ".";
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
await page.addInitScript(() => localStorage.setItem("nami.onboarded", "1"));
// 18+ gate (src/safety): answer it for this test backend so it doesn't cover the app
await fetch(`${base}/api/safety/age`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ birth_year: 1990, birth_month: 1 }) }).catch(() => {});
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && !/favicon|404|503/.test(m.text())) errors.push(m.text()); });
const results = {};

// a friend's room: a beanbag, a rug and the invite-gift poster this player doesn't have
const friend = await (await fetch(`${base}/api/decor/neon`, { method: "PUT", headers: { "content-type": "application/json" },
  body: JSON.stringify({ items: [{ id: "a", kind: "beanbag", x: 1.2, z: 0.4, rot: 0.5 }, { id: "b", kind: "rug", x: 0, z: 0.8, rot: 0 },
    { id: "c", kind: "friend_poster", x: -1.4, z: 0.2, rot: 0.6 }] }) })).json();
const code = (await (await fetch(`${base}/api/rooms/code/neon`)).json()).code;
await fetch(`${base}/api/decor/neon`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: [] }) });
results.code = code;
results.friendItems = friend.items.length;

await page.goto(base, { waitUntil: "networkidle" });
await page.waitForSelector("canvas");
await page.waitForTimeout(2500);
results.recapOffer = await page.$eval(".recap-offer", (e) => e.textContent).catch(() => null);
await page.screenshot({ path: `${out}/recap-offer.png` });

await page.click('button[title="Outfits, moves, decorating and her pet"]');
await page.click('text=🛋 Decorate');
await page.fill('.share-room input', `look at my room! ${code.toLowerCase()}`);
await page.click('.share-room button:has-text("visit")');
await page.waitForSelector(".visiting", { timeout: 10_000 });
await page.waitForTimeout(1200);
results.visiting = await page.$eval(".visiting", (e) => e.textContent);
await page.click('.get-look button:has-text("get this look")');
results.getLook = await page.$eval(".visiting > p.hint:last-child", (e) => e.textContent);
await page.screenshot({ path: `${out}/visit.png` });
await page.click('.visiting button:has-text("go home")');
await page.waitForSelector(".share-room");
results.homeDecor = (await (await fetch(`${base}/api/decor`)).json()).rooms.neon ?? [];
await page.click('.share-room button:has-text("get this room")');
await page.click('.room-code button:has-text("short code")');
await page.waitForTimeout(500);
results.shortMsg = await page.$eval(".share-room > p.hint:last-child", (e) => e.textContent);
await page.click('.invites button:has-text("make an invite")');
await page.waitForTimeout(500);
results.inviteMsg = await page.$eval(".invites > p.hint:last-child", (e) => e.textContent);

// recap: make last week's from the offer
if (results.recapOffer) {
  await page.click('.recap-offer button:has-text("make it")');
  await page.waitForSelector('.play-toast:has-text("Our week")', { timeout: 120_000 });
  results.recapToast = await page.$eval(".play-toast", (e) => e.textContent);
}
results.errors = errors;
console.log(JSON.stringify(results, null, 1));
await browser.close();
if (errors.length) process.exit(1);   // fail CI on page errors
