// End-to-end check of the sales backend on a local Cloudflare runtime (wrangler pages dev,
// local D1), with a fake Stripe + fake AI provider on 127.0.0.1:8790. Nothing leaves this machine.
//   npm run e2e
import { spawn, execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const SITE = "http://127.0.0.1:8788";
const WHSEC = "whsec_e2e_secret";
const calls = [];
const sessions = new Map();

// ---- fake Stripe + fake AI ------------------------------------------------------------
const fake = createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  calls.push({ method: req.method, url: req.url, body, auth: req.headers.authorization, version: req.headers["stripe-version"] });
  const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  if (req.method === "POST" && req.url === "/v1/checkout/sessions") {
    const p = new URLSearchParams(body);
    const id = `cs_test_${sessions.size + 1}abcdefghijkl`;
    sessions.set(id, { id, object: "checkout.session", status: "complete", payment_status: "paid",
      mode: p.get("mode"), metadata: { product: p.get("metadata[product]") },
      client_reference_id: p.get("client_reference_id"), customer: p.get("customer") ?? `cus_${sessions.size + 1}`,
      customer_details: { email: "buyer@example.com" },
      subscription: p.get("mode") === "subscription" ? `sub_${sessions.size + 1}` : null });
    return send(200, { id, url: `https://checkout.stripe.test/${id}` });
  }
  if (req.method === "GET" && req.url.startsWith("/v1/checkout/sessions/")) {
    const s = sessions.get(req.url.split("/").pop());
    return s ? send(200, s) : send(404, { error: { message: "No such session" } });
  }
  if (req.method === "POST" && req.url === "/v1/billing_portal/sessions") return send(200, { url: "https://billing.stripe.test/p" });
  if (req.method === "POST" && req.url === "/ai/chat/completions") {
    const b = JSON.parse(body);
    return send(200, { id: "chatcmpl_1", created: 1, model: b.model,
      choices: [{ index: 0, message: { role: "assistant", content: '{"text":"gg!"}' }, finish_reason: "stop" }],
      usage: { prompt_tokens: 3000, completion_tokens: 150, prompt_tokens_details: { cached_tokens: 2500 } } });
  }
  send(404, { error: { message: "unknown fake route " + req.url } });
});
await new Promise((r) => fake.listen(8790, "127.0.0.1", r));

// ---- local site --------------------------------------------------------------------------
const state = mkdtempSync(join(tmpdir(), "nami-site-"));
writeFileSync(".dev.vars", [
  "STRIPE_SECRET_KEY=sk_test_fake", `STRIPE_WEBHOOK_SECRET=${WHSEC}`, "AI_API_KEY=sk-ai-server-secret",
  "STRIPE_API_BASE=http://127.0.0.1:8790", "AI_BASE_URL=http://127.0.0.1:8790/ai", `SITE_URL=${SITE}`,
  // tiny Gamer budget so the monthly allowance check is reachable: one reply costs ~$0.0108
  `TIERS=${JSON.stringify({ plus: { label: "Plus", model: "gpt-6.2-sol", budget_usd: 2.5, approx_messages: 600, price: { in: 2, cached_in: 0.1, out: 10 } },
    gamer: { label: "Gamer", model: "gpt-6.3-astra", budget_usd: 0.015, approx_messages: 500, price: { in: 8, cached_in: 0.4, out: 40 } } })}`,
  "STRIPE_PRICE_APP=price_app", "STRIPE_PRICE_PLUS=price_plus", "STRIPE_PRICE_GAMER=price_gamer",
].join("\n"));
execFileSync("node_modules/.bin/wrangler", ["d1", "migrations", "apply", "nami", "--local", "--persist-to", state], { stdio: "ignore", env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" } });
const site = spawn("node_modules/.bin/wrangler", ["pages", "dev", "--port", "8788", "--ip", "127.0.0.1", "--persist-to", state],
  { stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" } });
let log = "";
site.stdout.on("data", (d) => (log += d)); site.stderr.on("data", (d) => (log += d));

async function up() {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(SITE + "/")).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("site didn't start:\n" + log);
}
const post = (path, body, headers = {}) => fetch(SITE + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const signed = (payload, secret = WHSEC, t = Math.floor(Date.now() / 1000)) =>
  ({ "stripe-signature": `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}` });

let ok = 0;
const check = async (name, fn) => { await fn(); ok++; console.log("  ✓", name); };

try {
  await up();
  console.log("site up; running checks");

  let appSession, key;
  await check("checkout creates a Stripe session with the right price and success URL", async () => {
    const r = await post("/api/checkout", { product: "app" });
    assert.equal(r.status, 200);
    assert.match((await r.json()).url, /checkout\.stripe\.test/);
    const c = calls.at(-1);
    const p = new URLSearchParams(c.body);
    assert.equal(p.get("mode"), "payment"); assert.equal(p.get("line_items[0][price]"), "price_app");
    assert.equal(p.get("success_url"), `${SITE}/success.html?session_id={CHECKOUT_SESSION_ID}`);
    assert.equal(p.get("customer_creation"), "always");
    assert.equal(c.auth, "Bearer sk_test_fake"); assert.equal(c.version, "2026-11-18.endive");
    appSession = [...sessions.keys()].at(-1);
    assert.equal((await post("/api/checkout", { product: "free-stuff" })).status, 400);
  });

  await check("webhook rejects a bad signature", async () => {
    const ev = JSON.stringify({ id: "evt_bad", type: "checkout.session.completed", data: { object: sessions.get(appSession) } });
    assert.equal((await post("/api/stripe-webhook", ev, signed(ev, "whsec_wrong"))).status, 400);
    assert.equal((await post("/api/stripe-webhook", ev)).status, 400);
  });

  await check("signed checkout.session.completed creates a licence that owns the app (once)", async () => {
    const ev = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", data: { object: sessions.get(appSession) } });
    assert.equal((await post("/api/stripe-webhook", ev, signed(ev))).status, 200);
    const dup = await post("/api/stripe-webhook", ev, signed(ev));
    assert.equal((await dup.json()).duplicate, true);
    const s = await (await fetch(`${SITE}/api/session?id=${appSession}`)).json();
    assert.match(s.key, /^NAMI(-[0-9A-HJKMNP-TV-Z]{4}){4}$/);
    assert.equal(s.owns_app, true); assert.equal(s.tier, "free"); assert.equal(s.can_download, true);
    assert.equal(s.email, undefined);
    key = s.key;
  });

  await check("no plan yet: the cloud brain refuses with 403", async () => {
    const r = await post("/api/ai/v1/chat/completions", { messages: [{ role: "user", content: "hi" }] }, { authorization: `Bearer ${key}` });
    assert.equal(r.status, 403);
    assert.equal((await post("/api/ai/v1/chat/completions", {}, { authorization: "Bearer NAMI-0000-0000-0000-0000" })).status, 401);
  });

  let gamerSession;
  await check("buying Gamer while signed in adds the plan to the same key (success page fulfils without the webhook)", async () => {
    const r = await post("/api/checkout", { product: "gamer", license_key: key });
    assert.equal(r.status, 200);
    const p = new URLSearchParams(calls.at(-1).body);
    assert.equal(p.get("mode"), "subscription"); assert.equal(p.get("client_reference_id"), key);
    assert.equal(p.get("subscription_data[metadata][tier]"), "gamer"); assert.ok(p.get("customer"));
    gamerSession = [...sessions.keys()].at(-1);
    const s = await (await fetch(`${SITE}/api/session?id=${gamerSession}`)).json();
    assert.equal(s.key, key); assert.equal(s.tier, "gamer");
  });

  await check("cloud brain uses the plan's model and the server key, counts usage", async () => {
    const r = await post("/api/ai/v1/chat/completions", {
      model: "gpt-ultra-expensive", max_tokens: 99999,
      messages: [{ role: "system", content: "be Nami" }, { role: "user", content: "hi" }],
      response_format: { type: "json_schema", json_schema: { name: "nami_reply", schema: {}, strict: true } },
    }, { authorization: `Bearer ${key}` });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.choices[0].message.content, '{"text":"gg!"}');
    const up = calls.at(-1);
    const sent = JSON.parse(up.body);
    assert.equal(up.auth, "Bearer sk-ai-server-secret");
    assert.equal(sent.model, "gpt-6.3-astra"); assert.equal(sent.max_completion_tokens, 1024);
    assert.equal(sent.response_format.type, "json_schema");
    const me = await (await fetch(`${SITE}/api/ai/v1/me`, { headers: { authorization: `Bearer ${key}` } })).json();
    assert.equal(me.tier, "gamer"); assert.equal(me.messages_used, 1); assert.equal(me.messages_cap, 500);
  });

  await check("the monthly AI allowance is enforced (429 once the plan's budget is spent)", async () => {
    const send = () => post("/api/ai/v1/chat/completions", { messages: [{ role: "user", content: "again" }] }, { authorization: `Bearer ${key}` });
    assert.equal((await send()).status, 200);   // $0.0216 spent now, over the $0.015 test budget
    const r = await send();
    assert.equal(r.status, 429); assert.equal((await r.json()).error.code, "allowance_used");
  });

  await check("cancelling the subscription drops the plan; the app purchase stays", async () => {
    const sub = sessions.get(gamerSession).subscription;
    const ev = JSON.stringify({ id: "evt_2", type: "customer.subscription.deleted",
      data: { object: { id: sub, status: "canceled", metadata: { tier: "gamer" }, items: { data: [{ current_period_end: 1900000000 }] } } } });
    assert.equal((await post("/api/stripe-webhook", ev, signed(ev))).status, 200);
    const st = await (await post("/api/license", { key })).json();
    assert.equal(st.tier, "free"); assert.equal(st.owns_app, true);
    const r = await post("/api/ai/v1/chat/completions", { messages: [{ role: "user", content: "hi" }] }, { authorization: `Bearer ${key}` });
    assert.equal(r.status, 403);
  });

  await check("billing portal and download are gated by the key", async () => {
    assert.equal((await (await post("/api/portal", { key })).json()).url, "https://billing.stripe.test/p");
    assert.equal((await fetch(`${SITE}/api/download?key=NAMI-0000-0000-0000-0000`)).status, 404);
    assert.equal((await fetch(`${SITE}/api/download?key=${key}`)).status, 503); // no installer uploaded locally
  });

  await check("room short codes: same code → same short, round trip, junk refused", async () => {
    const long = "NAMI-0426-WSBF-DR1G-3440-ABCD-EF12";
    const a = await (await post("/api/rooms", { code: long })).json();
    assert.match(a.short, /^[0-9A-HJKMNP-TV-Z]{6}$/);
    assert.equal((await (await post("/api/rooms", { code: long })).json()).short, a.short);
    assert.equal((await (await fetch(`${SITE}/api/rooms/${a.short}`)).json()).code, long);
    assert.equal((await (await fetch(`${SITE}/api/rooms/nami-${a.short.toLowerCase()}`)).json()).code, long);
    assert.equal((await fetch(`${SITE}/api/rooms/ZZZZZZ`)).status, 404);
    assert.equal((await post("/api/rooms", { code: "<script>" })).status, 400);
  });

  await check("invites: one code per licence, friend redeems once, both get the cosmetic poster", async () => {
    assert.equal((await post("/api/invites", {})).status, 401);
    const inv = await (await post("/api/invites", {}, { authorization: `Bearer ${key}` })).json();
    assert.match(inv.code, /^FRIEND-[0-9A-HJKMNP-TV-Z]{6}$/);
    assert.equal(inv.link, `${SITE}/i/${inv.code.slice(7)}`);
    assert.equal((await (await post("/api/invites", {}, { authorization: `Bearer ${key}` })).json()).code, inv.code);
    // own invite refused
    assert.equal((await post("/api/invites/redeem", { code: inv.code }, { authorization: `Bearer ${key}` })).status, 409);
    // the inviter has nothing yet
    let r = await (await fetch(`${SITE}/api/invites/rewards`, { headers: { authorization: `Bearer ${key}` } })).json();
    assert.deepEqual(r.rewards, []);
    // a friend buys the app, then redeems (the app sends the code without dashes)
    await post("/api/checkout", { product: "app" });
    const friend = (await (await fetch(`${SITE}/api/session?id=${[...sessions.keys()].at(-1)}`)).json()).key;
    assert.notEqual(friend, key);
    const red = await post("/api/invites/redeem", { code: inv.code.replace("-", "") }, { authorization: `Bearer ${friend}` });
    assert.deepEqual((await red.json()).rewards, ["friend_poster"]);
    assert.equal((await post("/api/invites/redeem", { code: inv.code }, { authorization: `Bearer ${friend}` })).status, 200); // retry ok
    r = await (await fetch(`${SITE}/api/invites/rewards`, { headers: { authorization: `Bearer ${key}` } })).json();
    assert.deepEqual(r.rewards, ["friend_poster"]);
    assert.equal((await post("/api/invites/redeem", { code: "FRIEND-ZZZZZZ" }, { authorization: `Bearer ${friend}` })).status, 404);
    // the invite link goes to the invite page
    const link = await fetch(inv.link, { redirect: "manual" });
    assert.equal(link.status, 302);
    assert.match(link.headers.get("location"), new RegExp(`/invite\\.html\\?code=${inv.code.slice(7)}$`));
  });

  await check("no response anywhere contains a secret", async () => {
    for (const path of ["/", "/api/ai/v1/me"]) {
      const t = await (await fetch(SITE + path, { headers: { authorization: `Bearer ${key}` } })).text();
      for (const s of ["sk_test_fake", "sk-ai-server-secret", WHSEC]) assert.ok(!t.includes(s), `${path} leaks ${s}`);
    }
  });

  console.log(`\ne2e: ${ok} checks passed`);
} catch (e) {
  console.error("\ne2e FAILED:", e, "\n--- wrangler log ---\n", log.slice(-3000));
  process.exitCode = 1;
} finally {
  try { process.kill(-site.pid, "SIGTERM"); } catch {}
  fake.close(); rmSync(state, { recursive: true, force: true }); rmSync(".dev.vars", { force: true });
  setTimeout(() => process.exit(process.exitCode ?? 0), 200);
}
