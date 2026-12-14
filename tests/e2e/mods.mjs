// Mods + languages in a real browser (idea 9 + 10). Needs a running backend with a throwaway
// data folder and the built frontend:
//   cd frontend && npm run build
//   cd backend && NAMI_DATA_DIR=/tmp/nami-e2e uv run python -m nami
//   node tests/e2e/mods.mjs http://127.0.0.1:8765 <outdir> <path to a built .namipack with a script>
// Build the pack with: cd backend && uv run python -m nami.modkit ../examples/mods/terraria-buddy -o /tmp
// Checks: the sandbox blocks the network, storage and the page; a stuck mod is stopped; the
// example mod's panel shows in the app; the language switch translates the UI.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const base = process.argv[2] ?? "http://127.0.0.1:8765";
const out = process.argv[3] ?? ".";
const packPath = process.argv[4];
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { try { localStorage.setItem("nami.onboarded", "99"); } catch { /* the sandbox frame has no storage */ } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const hits = [];
page.on("request", (r) => { if (r.url().includes("/api/") && r.url().includes("evil")) hits.push(r.url()); });
const fail = (m) => { console.error("FAIL:", m); process.exitCode = 1; };

await page.goto(base, { waitUntil: "networkidle" });

// 1) the sandbox on its own: run hostile code, see what it can reach
async function runInSandbox(code, ms = 2500) {
  return page.evaluate(async ({ code, ms }) => {
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");
    f.src = "/mod-sandbox.html";
    document.body.appendChild(f);
    await new Promise((r) => f.addEventListener("load", r));
    const ch = new MessageChannel();
    const got = [];
    ch.port1.onmessage = (e) => got.push(e.data);
    f.contentWindow.postMessage({ type: "nami-mod-init", code, events: ["timer"], timer_s: 10 }, "*", [ch.port2]);
    await new Promise((r) => setTimeout(r, ms));
    ch.port1.postMessage({ type: "stop" });
    f.remove();
    return got;
  }, { code, ms });
}

const hostile = `
  const report = (k, v) => nami.log(k + "=" + v);
  report("fetch", typeof fetch);
  report("xhr", typeof XMLHttpRequest);
  report("ws", typeof WebSocket);
  report("document", typeof document);
  report("localStorage", typeof localStorage);
  try { WorkerGlobalScope.prototype.fetch.call(self, "${base}/api/evil-fetch").then(() => report("protoFetch", "OK"), (e) => report("protoFetch", "blocked")); }
  catch (e) { report("protoFetch", "threw"); }
  try { const W = Object.getPrototypeOf(self).constructor; report("ctor", typeof W); } catch (e) { report("ctor", "threw"); }
  nami.panel({ title: "hi", text: "from the box" });
`;
const got = await runInSandbox(hostile);
const logs = got.filter((d) => d.type === "out" && d.msg?.kind === "log").map((d) => d.msg.text);
console.log("sandbox says:", logs.join(", "));
for (const k of ["fetch", "xhr", "ws", "document", "localStorage"]) {
  if (!logs.includes(`${k}=undefined`)) fail(`${k} reachable in the sandbox`);
}
if (logs.includes("protoFetch=OK")) fail("network reachable through the prototype");
if (!got.some((d) => d.type === "ready")) fail("sandbox never got ready");
if (!got.some((d) => d.type === "out" && d.msg?.kind === "panel")) fail("panel message didn't arrive");

const stuck = await runInSandbox("nami.on('timer', () => {}); while (true) {}", 4500);
const dead = stuck.find((d) => d.type === "dead");
console.log("stuck mod:", dead?.why);
if (dead?.why !== "slow") fail("a stuck mod wasn't stopped");

// 2) the real thing: install the example pack (scripts need the OK), see its panel in the app
if (packPath) {
  const blob = readFileSync(packPath);
  const insp = await (await fetch(`${base}/api/workshop/inspect`, { method: "POST", body: blob })).json();
  const res = await (await fetch(`${base}/api/workshop/install`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: insp.token, items: insp.items.map((_, i) => i), allow_scripts: true }),
  })).json();
  console.log("installed:", res.installed.map((x) => `${x.type}:${x.name}`).join(", "));
  await page.reload({ waitUntil: "networkidle" });
  const panel = await page.waitForSelector(".mod-panel", { timeout: 10000 }).catch(() => null);
  if (!panel) fail("the mod's panel never showed");
  else console.log("mod panel:", (await panel.textContent()).replace(/\s+/g, " "));
  await page.click(".mod-panel .pill-btn");     // its Reset button reaches the mod
  await page.screenshot({ path: `${out}/mods-panel.png` });

  await page.click('button[title^="Outfits"]');
  await page.click('button[role=tab]:has-text("Mods")');
  await page.waitForSelector(".mods-tab .mod-item");
  console.log("mods tab:", (await page.textContent(".mods-tab")).replace(/\s+/g, " ").slice(0, 300));
  await page.screenshot({ path: `${out}/mods-tab.png` });
}

// 3) languages: switch to Japanese in Settings, the toolbar follows, Nami's reply language too
await page.goto(base, { waitUntil: "networkidle" });
await page.click('button[title="Settings"]');
await page.selectOption('select[aria-label="Language"]', "ja");
await page.waitForTimeout(500);
const chatTitle = await page.getAttribute("nav.controls button:has-text('💬')", "title");
console.log("chat button in Japanese:", chatTitle);
if (chatTitle !== "テキストチャット") fail("toolbar didn't switch to Japanese");
const lang = await (await fetch(`${base}/api/language`)).json();
if (lang.language !== "ja") fail("backend language didn't switch");
await page.screenshot({ path: `${out}/settings-ja.png` });
await page.selectOption('select[aria-label="言語"]', "es");
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/settings-es.png` });
await page.selectOption('select[aria-label="Idioma"]', "en");

if (hits.length) fail(`the sandbox reached the backend: ${hits.join(", ")}`);
if (errors.length) console.log("page errors:", errors.slice(0, 5));
await browser.close();
console.log(process.exitCode ? "mods e2e: FAILED" : "mods e2e: all passed");
