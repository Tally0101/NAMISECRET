// Licence-key emails through Resend (resend.com, POST /emails). Off until the owner sets the
// RESEND_API_KEY secret and EMAIL_FROM var: then sendEmail() returns false and nothing is sent.
import type { Env } from "./env";

export const emailOn = (env: Env) => !!(env.RESEND_API_KEY && env.EMAIL_FROM);
export const EMAIL_RE = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[A-Za-z]{2,}$/;

export async function sendEmail(env: Env, to: string, subject: string, text: string, idempotencyKey: string): Promise<boolean> {
  if (!emailOn(env) || !EMAIL_RE.test(to)) return false;
  const res = await fetch(`${env.EMAIL_API_BASE ?? "https://api.resend.com"}/emails`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json",
               "idempotency-key": idempotencyKey.slice(0, 256) },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
  });
  if (!res.ok) console.error("email failed", res.status);
  return res.ok;
}

export function keyEmailText(env: Env, keys: string[], recovery: boolean): string {
  const lines = [
    recovery ? "Someone asked for the NAMI licence key bought with this email. Here it is:" : "Thanks for buying NAMI! Your licence key:",
    "",
    ...keys.map((k) => `    ${k}`),
    "",
    "Paste it in NAMI → Settings → NAMI plan. It's also your login on the account page:",
    `${env.SITE_URL}/account.html`,
    "",
    "Keep it private: anyone with the key can use your plan.",
  ];
  if (recovery) lines.push("", "If you didn't ask for this, you can ignore this email.");
  if (env.SUPPORT_EMAIL) lines.push("", `Questions: ${env.SUPPORT_EMAIL}`);
  return lines.join("\n");
}

/** After a purchase: email the key once (the webhook may run more than once). Never throws. */
export async function emailKeyOnce(env: Env, key: string | null): Promise<void> {
  if (!key || !emailOn(env)) return;
  try {
    const row = await env.DB.prepare("SELECT email, key_emailed FROM licenses WHERE key = ?").bind(key)
      .first<{ email: string | null; key_emailed: number }>();
    if (!row?.email || row.key_emailed) return;
    if (await sendEmail(env, row.email, "Your NAMI licence key", keyEmailText(env, [key], false), `key-${key}`))
      await env.DB.prepare("UPDATE licenses SET key_emailed = 1 WHERE key = ?").bind(key).run();
  } catch (e) {
    console.error("key email failed:", (e as Error).message);
  }
}
