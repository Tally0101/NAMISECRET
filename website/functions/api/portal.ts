// POST /api/portal {key} → {url} of Stripe's billing portal (cancel, change card, invoices).
import type { Ctx } from "../_lib/env";
import { getLicense } from "../_lib/db";
import { json, readJson } from "../_lib/http";
import { normalizeKey } from "../_lib/keys";
import { stripe } from "../_lib/stripe";

export const onRequestPost = async ({ request, env }: Ctx) => {
  const key = normalizeKey((await readJson<{ key?: string }>(request, 1_000))?.key);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic?.stripe_customer) return json({ error: "No purchases found for that key." }, 404);
  try {
    const s = await stripe<{ url: string }>(env, "POST", "billing_portal/sessions",
      { customer: lic.stripe_customer, return_url: `${env.SITE_URL}/account.html` });
    return json({ url: s.url });
  } catch {
    return json({ error: "Billing portal is unavailable right now." }, 502);
  }
};
