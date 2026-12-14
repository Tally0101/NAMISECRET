// NAMI website: buy buttons, success page and account page. No trackers, no cookies.
const $ = (s) => document.querySelector(s);
const KEY_STORE = "nami.licenseKey";  // kept only in this browser so "Manage plan" can find it

async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 202) throw new Error(j.error || `Something went wrong (${r.status}).`);
  return { status: r.status, ...j };
}

function setupBuyButtons() {
  document.querySelectorAll("[data-buy]").forEach((btn) => btn.addEventListener("click", async () => {
    const msg = btn.parentElement.querySelector(".buy-msg");
    if (msg) msg.textContent = "";
    const adult = $("#adult");
    if (adult && !adult.checked) {
      if (msg) msg.textContent = "Please tick the age box below the plans first.";
      adult.parentElement.classList.add("need");
      return;
    }
    btn.disabled = true;
    try {
      const { url } = await api("/api/checkout", { product: btn.dataset.buy, adult: !!adult?.checked, license_key: localStorage.getItem(KEY_STORE) || undefined });
      location.href = url;
    } catch (e) {
      if (msg) msg.textContent = e.message;
      btn.disabled = false;
    }
  }));
}

const TIER = { free: "No plan (bring your own AI key or use free mode)", plus: "Plus", gamer: "Gamer" };

function describe(s) {
  const lines = [`<b>Plan:</b> ${TIER[s.tier] || s.tier}${s.status && s.status !== "active" && s.tier !== "free" ? ` (${s.status})` : ""}`,
                 `<b>App:</b> ${s.owns_app ? "owned" : s.can_download ? "included with your plan" : "not purchased"}`];
  if (s.tier !== "free") {
    lines.push(`<b>This month:</b> ${s.allowance_used_pct}% of your allowance used. About ${s.chat_messages_left} messages left this month, ` +
               `and up to ${s.voice_minutes_left} voice minutes today. Resets ${s.resets_on}.`);
    if (s.warning === "low") lines.push(`<b>Running low.</b> Your plan still works; when it runs out NAMI switches to the free brain until it resets.`);
    if (s.warning === "out") lines.push(`<b>Used up for this month.</b> NAMI uses the free brain until ${s.resets_on}.`);
  }
  if (s.renews_at) lines.push(`<b>Renews:</b> ${new Date(s.renews_at).toLocaleDateString()}`);
  return lines.join("<br>");
}

async function successPage() {
  const id = new URLSearchParams(location.search).get("session_id");
  const out = $("#result");
  if (!id) { out.innerHTML = '<p class="err">No purchase found in this link.</p>'; return; }
  for (let i = 0; i < 20; i++) {
    try {
      const s = await api(`/api/session?id=${encodeURIComponent(id)}`);
      if (s.status === 202) { out.innerHTML = "<p>Your payment is still processing. This page will update…</p>"; await new Promise((r) => setTimeout(r, 3000)); continue; }
      localStorage.setItem(KEY_STORE, s.key);
      out.innerHTML = `<p class="ok">Thank you! Here is your NAMI licence key. Keep it safe, it's your login.</p>
        <div class="key">${s.key}</div>
        <p>${describe(s)}</p>
        ${s.can_download ? `<p><a class="btn" href="/api/download?key=${encodeURIComponent(s.key)}">Download NAMI for Windows</a></p>` : ""}
        <p class="note">${s.tier !== "free" ? "In NAMI open Settings → NAMI plan and paste the key to switch on the cloud brain. " : ""}
        Stripe also emails your receipt. Manage or cancel any time on the <a href="/account.html">account page</a>.</p>`;
      return;
    } catch (e) { out.innerHTML = `<p class="err">${e.message}</p>`; return; }
  }
}

async function accountPage() {
  const input = $("#key"), out = $("#status");
  input.value = localStorage.getItem(KEY_STORE) || "";
  const show = async () => {
    out.innerHTML = "Checking…";
    try {
      const s = await api("/api/license", { key: input.value });
      localStorage.setItem(KEY_STORE, input.value.trim().toUpperCase());
      out.innerHTML = `<p>${describe(s)}</p>
        <p>${s.can_download ? `<a class="btn" href="/api/download?key=${encodeURIComponent(input.value.trim())}">Download NAMI</a>` : ""}
        <button class="btn ghost" id="portal">Manage billing</button></p>`;
      $("#portal").onclick = async () => {
        try { location.href = (await api("/api/portal", { key: input.value })).url; }
        catch (e) { out.insertAdjacentHTML("beforeend", `<p class="err">${e.message}</p>`); }
      };
    } catch (e) { out.innerHTML = `<p class="err">${e.message}</p>`; }
  };
  $("#check").onclick = show;
  if (input.value) show();
}

// Site settings the owner can change without editing pages (minimum age, whether email is on).
async function siteConfig() {
  try {
    const c = await api("/api/site-config");
    document.querySelectorAll("[data-min-age]").forEach((el) => (el.textContent = String(c.min_age)));
    if (!c.email_on && $("#recover")) $("#recover").hidden = true;
  } catch { /* keep the defaults in the page */ }
}

function recoverForm() {
  $("#rsend").onclick = async () => {
    const out = $("#rmsg");
    out.textContent = "Sending…";
    try { out.textContent = (await api("/api/recover", { email: $("#remail").value })).message; }
    catch (e) { out.textContent = e.message; }
  };
}

siteConfig();
setupBuyButtons();
if ($("#rsend")) recoverForm();
if ($("#result")) successPage();
if ($("#status")) accountPage();
