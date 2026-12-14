// POST /api/recover { email } → emails the licence key(s) bought with that address.
// Always the same answer, so it can't be used to find out who bought NAMI. Rate limited by
// hashed email and hashed network. Off (503) until licence emails are set up.
import type { Ctx } from "../_lib/env";
import { ipHash } from "../_lib/codes";
import { EMAIL_RE, emailOn, keyEmailText, sendEmail } from "../_lib/email";
import { json, readJson } from "../_lib/http";

const PER_EMAIL_PER_DAY = 3;
const PER_NETWORK_PER_HOUR = 5;
const SENT = { ok: true, message: "If that email bought NAMI, its licence key is on the way. Check your spam folder too." };

async function emailHash(email: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`nami-recover:${email}`));
  return Array.from(new Uint8Array(d).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const onRequestPost = async ({ request, env }: Ctx) => {
  if (!emailOn(env))
    return json({ error: "Key recovery by email isn't set up yet. Please contact support." }, 503);
  const body = await readJson<{ email?: string }>(request, 1_000);
  const email = (body?.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return json({ error: "That doesn't look like an email address." }, 400);

  const now = Math.floor(Date.now() / 1000);
  const eh = await emailHash(email);
  const ih = await ipHash(request, "nami-recover");
  const [byEmail, byIp] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS n FROM recovery_requests WHERE email_hash = ? AND at > ?").bind(eh, now - 86_400),
    env.DB.prepare("SELECT COUNT(*) AS n FROM recovery_requests WHERE ip_hash = ? AND at > ?").bind(ih, now - 3_600),
  ]);
  const n = (r: D1Result) => Number((r.results?.[0] as any)?.n ?? 0);
  if (n(byIp) >= PER_NETWORK_PER_HOUR) return json({ error: "Too many requests. Try again in an hour." }, 429);
  await env.DB.prepare("INSERT INTO recovery_requests (email_hash, ip_hash, at) VALUES (?, ?, ?)").bind(eh, ih, now).run();
  if (n(byEmail) >= PER_EMAIL_PER_DAY) return json(SENT);   // quietly stop re-sending

  const { results } = await env.DB.prepare(
    "SELECT key FROM licenses WHERE email = ? COLLATE NOCASE AND revoked = 0 ORDER BY created_at").bind(email).all<{ key: string }>();
  if (results.length) {
    const day = new Date().toISOString().slice(0, 10);
    await sendEmail(env, email, "Your NAMI licence key", keyEmailText(env, results.map((r) => r.key), true), `recover-${eh}-${day}-${n(byEmail)}`);
  }
  return json(SENT);
};
