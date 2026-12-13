// GET /api/session?id=cs_... → the licence key bought in that Checkout Session (success page).
// The webhook normally fulfils first; if it hasn't arrived yet we ask Stripe directly.
import type { Ctx } from "../_lib/env";
import { fulfill, getLicense, status } from "../_lib/db";
import { json } from "../_lib/http";
import { stripe } from "../_lib/stripe";

export const onRequestGet = async ({ request, env }: Ctx) => {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(id)) return json({ error: "Bad session id." }, 400);
  let row = await env.DB.prepare("SELECT license_key, product FROM checkout_sessions WHERE id = ?").bind(id)
    .first<{ license_key: string; product: string }>();
  if (!row) {
    let session: any;
    try { session = await stripe(env, "GET", `checkout/sessions/${id}`); }
    catch { return json({ error: "We couldn't find that purchase." }, 404); }
    const key = await fulfill(env, session);
    if (!key) return json({ pending: true }, 202);  // payment still processing (bank transfer etc.)
    row = { license_key: key, product: session.metadata.product };
  }
  const lic = await getLicense(env, row.license_key);
  if (!lic) return json({ error: "Licence missing." }, 500);
  return json({ key: lic.key, product: row.product, ...(await status(env, lic)) });
};
