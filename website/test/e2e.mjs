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
let chargeCustomer = null;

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
  if (req.method === "GET" && req.url.startsWith("/v1/charges/"))
    return send(200, { id: req.url.split("/").pop(), object: "charge", customer: chargeCustomer });
  if (req.method === "POST" && req.url === "/ai/realtime/client_secrets")
    return send(200, { value: `ek_fake_${calls.length}`, expires_at: Math.floor(Date.now() / 1000) + 120, session: JSON.parse(body).session });
  if (req.method === "POST" && req.url === "/ai/realtime/calls") {
    res.writeHead(201, { "content-type": "application/sdp", location: "/v1/realtime/calls/rtc_e2e1" });
    return res.end("v=0\r\no=answer");
  }
  if (req.method === "POST" && /^\/ai\/realtime\/calls\/[^/]+\/hangup$/.test(req.url)) return send(200, {});
  if (req.method === "POST" && req.url === "/emails") return send(200, { id: `em_${calls.length}` });
  if (req.method === "POST" && req.url === "/ai/moderations")
    return send(200, { id: "modr_1", model: "omni-moderation-latest",
      results: [{ flagged: false, categories: { "self-harm": false }, category_scores: { "self-harm": 0.01 } }] });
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
    gamer: { label: "Gamer", model: "gpt-6.3-astra", budget_usd: 0.015, approx_messages: 500, daily_share: 1, price: { in: 8, cached_in: 0.4, out: 40 } } })}`,
  "RATE_PER_MINUTE=30",
  "RESEND_API_KEY=re_test_secret", "EMAIL_FROM=NAMI <keys@nami.test>", "EMAIL_API_BASE=http://127.0.0.1:8790",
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
    const r = await post("/api/checkout", { product: "app", adult: true });
    assert.equal(r.status, 200);
    assert.match((await r.json()).url, /checkout\.stripe\.test/);
    const c = calls.at(-1);
    const p = new URLSearchParams(c.body);
    assert.equal(p.get("mode"), "payment"); assert.equal(p.get("line_items[0][price]"), "price_app");
    assert.equal(p.get("success_url"), `${SITE}/success.html?session_id={CHECKOUT_SESSION_ID}`);
    assert.equal(p.get("customer_creation"), "always");
    assert.equal(c.auth, "Bearer sk_test_fake"); assert.equal(c.version, "2026-11-18.endive");
    appSession = [...sessions.keys()].at(-1);
    assert.equal(p.get("metadata[age_confirmed]"), "18+");
    const noAge = await post("/api/checkout", { product: "app" });
    assert.equal(noAge.status, 400); assert.match((await noAge.json()).error, /18 or older/);
    assert.equal((await post("/api/checkout", { product: "free-stuff", adult: true })).status, 400);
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
    const mails = calls.filter((c) => c.url === "/emails");
    assert.equal(mails.length, 1, "the key is emailed once");
    const m = JSON.parse(mails[0].body);
    assert.deepEqual(m.to, ["buyer@example.com"]); assert.match(m.text, /NAMI(-[0-9A-HJKMNP-TV-Z]{4}){4}/);
    assert.equal(mails[0].auth, "Bearer re_test_secret");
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
    const r = await post("/api/checkout", { product: "gamer", license_key: key, adult: true });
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

  await check("app updates: buyers only, 204 until a newer version is uploaded, then the Tauri JSON and the file", async () => {
    const u = (v) => `${SITE}/api/updates/windows/x86_64/${v}`;
    const k = { "x-nami-key": key, "x-nami-install": "e2e-install" };
    assert.equal((await fetch(u("0.1.0"))).status, 401);
    assert.equal((await fetch(u("0.1.0"), { headers: { "x-nami-key": "NAMI-0000-0000-0000-0000" } })).status, 401);
    assert.equal((await fetch(u("0.1.0"), { headers: k })).status, 204);   // nothing uploaded yet
    const dir = mkdtempSync(join(tmpdir(), "nami-upd-"));
    writeFileSync(join(dir, "latest.json"), JSON.stringify({ version: "0.2.0", notes: "e2e", pub_date: "2027-01-10T12:00:00Z",
      platforms: { "windows-x86_64": { file: "NAMI_0.2.0_x64-setup.exe", signature: "c2ln" } } }));
    writeFileSync(join(dir, "setup.exe"), "fake installer bytes");
    for (const [obj, file] of [["updates/latest.json", "latest.json"], ["updates/NAMI_0.2.0_x64-setup.exe", "setup.exe"]]) {
      execFileSync("node_modules/.bin/wrangler", ["r2", "object", "put", `nami-installers/${obj}`, "--local", "--persist-to", state,
        "--file", join(dir, file)], { stdio: "ignore", env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" } });
    }
    rmSync(dir, { recursive: true, force: true });
    const r = await fetch(u("0.1.0"), { headers: k });
    assert.equal(r.status, 200);
    const offer = await r.json();
    assert.equal(offer.version, "0.2.0"); assert.equal(offer.signature, "c2ln");
    assert.equal(offer.url, `${SITE}/api/updates/file/NAMI_0.2.0_x64-setup.exe`);
    assert.equal((await fetch(u("0.2.0"), { headers: k })).status, 204);
    assert.equal((await fetch(offer.url)).status, 401);
    const f = await fetch(offer.url, { headers: k });
    assert.equal(f.status, 200); assert.equal(await f.text(), "fake installer bytes");
    assert.equal((await fetch(`${SITE}/api/updates/file/latest.json`, { headers: k })).status, 404);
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
    await post("/api/checkout", { product: "app", adult: true });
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

  let friendKey, friendCustomer;
  await check("plan screen looks: a screenshot reaches the plan's model, web links refused, usage by feature", async () => {
    await post("/api/checkout", { product: "app", adult: true });
    const s = [...sessions.keys()].at(-1);
    friendKey = (await (await fetch(`${SITE}/api/session?id=${s}`)).json()).key;
    friendCustomer = sessions.get(s).customer;
    await post("/api/checkout", { product: "plus", license_key: friendKey, adult: true });
    assert.equal((await (await fetch(`${SITE}/api/session?id=${[...sessions.keys()].at(-1)}`)).json()).tier, "plus");
    const auth = { authorization: `Bearer ${friendKey}`, "x-nami-purpose": "screen" };
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const r = await post("/api/ai/v1/chat/completions", { messages: [{ role: "user", content: [
      { type: "text", text: "what's happening?" }, { type: "image_url", image_url: { url: png, detail: "low" } }] }] }, auth);
    assert.equal(r.status, 200);
    const sent = JSON.parse(calls.at(-1).body);
    assert.equal(sent.model, "gpt-6.2-sol");
    assert.equal(sent.messages[0].content[1].image_url.url, png);
    const bad = await post("/api/ai/v1/chat/completions", { messages: [{ role: "user", content: [
      { type: "image_url", image_url: { url: "https://example.com/x.png" } }] }] }, auth);
    assert.equal(bad.status, 400);
    const me = await (await fetch(`${SITE}/api/ai/v1/me`, { headers: { authorization: `Bearer ${friendKey}` } })).json();
    assert.equal(me.tier, "plus"); assert.equal(me.messages_used, 1); assert.equal(me.warning, "none");
    assert.equal(me.voice_minutes_left, 20);   // $0.625 today ÷ $0.03/min
    assert.ok(me.chat_messages_left > 590 && me.chat_messages_left < 600);
    assert.match(me.resets_on, /^\d{4}-\d{2}-01$/);
    assert.equal(me.budget_usd, undefined);    // no dollar amounts to players
  });

  await check("plan voice: the site keeps the client secret, relays the call, bills minutes, hangs up old calls", async () => {
    const auth = { authorization: `Bearer ${friendKey}` };
    const start = await post("/api/ai/v1/realtime/client_secrets", { session: { type: "realtime", model: "gpt-realtime-2.1",
      instructions: "be Nami", audio: { output: { voice: "marin" } }, tools: [] } }, auth);
    assert.equal(start.status, 200);
    const s = await start.json();
    assert.match(s.nami_call, /^vc_[0-9a-f]{32}$/);
    assert.equal(s.model, "gpt-realtime-2.1-mini"); assert.equal(s.minutes_left, 19);
    assert.ok(!JSON.stringify(s).includes("ek_fake"), "client secret must stay on the site");
    const minted = calls.at(-1);
    assert.equal(minted.auth, "Bearer sk-ai-server-secret");
    assert.equal(JSON.parse(minted.body).session.model, "gpt-realtime-2.1-mini");
    const relay = () => fetch(`${SITE}/api/ai/v1/realtime/calls?nami_call=${s.nami_call}`,
      { method: "POST", headers: { ...auth, "content-type": "application/sdp" }, body: "v=0\r\no=offer" });
    const ans = await relay();
    assert.equal(ans.status, 201); assert.match(await ans.text(), /^v=0/);
    assert.match(calls.at(-1).auth, /^Bearer ek_fake_/);
    assert.equal((await relay()).status, 409);   // the secret is single use
    const tick = await (await post("/api/ai/v1/realtime/minutes", { nami_call: s.nami_call }, auth)).json();
    assert.equal(tick.ended, false); assert.equal(tick.minutes_left, 19);
    // a second call hangs up the first one (one call at a time)
    const s2 = await (await post("/api/ai/v1/realtime/client_secrets", { session: { instructions: "be Nami" } }, auth)).json();
    assert.ok(calls.some((c) => c.url === "/ai/realtime/calls/rtc_e2e1/hangup"));
    assert.deepEqual(await (await post("/api/ai/v1/realtime/minutes", { nami_call: s.nami_call }, auth)).json(),
      { ended: true, minutes_left: 0, end_in_seconds: 0 });
    const end = await (await post("/api/ai/v1/realtime/minutes", { nami_call: s2.nami_call, ended: true }, auth)).json();
    assert.equal(end.ended, true);
    const me = await (await fetch(`${SITE}/api/ai/v1/me`, { headers: auth })).json();
    assert.equal(me.voice_minutes_left, 18);   // two one-minute calls
    assert.equal(me.messages_used, 1);         // voice isn't counted as messages
    // the chat endpoint isn't a way around voice billing
    assert.equal((await post("/api/ai/v1/chat/completions", { messages: [{ role: "user", content: "x" }] },
      { ...auth, "x-nami-purpose": "voice" })).status, 400);
  });

  await check("abuse caps: requests per minute are limited per key", async () => {
    const auth = { authorization: `Bearer ${friendKey}`, "x-nami-purpose": "minecraft" };
    const rs = await Promise.all(Array.from({ length: 61 }, () =>
      post("/api/ai/v1/chat/completions", { messages: [{ role: "user", content: "mine" }] }, auth)));
    const limited = rs.filter((r) => r.status === 429);
    assert.ok(limited.length >= 1, "at least one request over 30/min is refused");
    assert.equal((await limited[0].json()).error.code, "rate_limited");
  });

  await check("safety: plan moderation, lost-key email (same answer for unknown emails), site config", async () => {
    const mod = await post("/api/ai/v1/moderations", { input: "this boss is killing me" }, { authorization: `Bearer ${friendKey}` });
    assert.equal(mod.status, 200);
    assert.equal((await mod.json()).results[0].flagged, false);
    const up = JSON.parse(calls.at(-1).body);
    assert.equal(up.model, "omni-moderation-latest"); assert.equal(calls.at(-1).auth, "Bearer sk-ai-server-secret");
    assert.equal((await post("/api/ai/v1/moderations", { input: "x" }, { authorization: `Bearer ${key}` })).status, 403); // no plan
    const cfg = await (await fetch(`${SITE}/api/site-config`)).json();
    assert.deepEqual(cfg, { min_age: 18, email_on: true });
    const before = calls.filter((c) => c.url === "/emails").length;
    const a = await (await post("/api/recover", { email: "BUYER@example.com" })).json();
    const b = await (await post("/api/recover", { email: "nobody@example.com" })).json();
    assert.deepEqual(a, b);   // can't be used to find buyers
    const sent = calls.filter((c) => c.url === "/emails").slice(before);
    assert.equal(sent.length, 1);
    assert.match(JSON.parse(sent[0].body).text, new RegExp(key));
    assert.equal((await post("/api/recover", { email: "not-an-email" })).status, 400);
  });

  await check("a chargeback revokes the key", async () => {
    chargeCustomer = friendCustomer;
    const ev = JSON.stringify({ id: "evt_dp", type: "charge.dispute.created", data: { object: { id: "dp_1", charge: "ch_1" } } });
    assert.equal((await post("/api/stripe-webhook", ev, signed(ev))).status, 200);
    assert.equal((await fetch(`${SITE}/api/ai/v1/me`, { headers: { authorization: `Bearer ${friendKey}` } })).status, 401);
    assert.equal((await post("/api/ai/v1/realtime/client_secrets", { session: { instructions: "x" } },
      { authorization: `Bearer ${friendKey}` })).status, 401);
  });

  await check("no response anywhere contains a secret", async () => {
    for (const path of ["/", "/api/ai/v1/me", "/api/site-config", "/safety.html"]) {
      const t = await (await fetch(SITE + path, { headers: { authorization: `Bearer ${key}` } })).text();
      for (const s of ["sk_test_fake", "sk-ai-server-secret", WHSEC, "re_test_secret"]) assert.ok(!t.includes(s), `${path} leaks ${s}`);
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
