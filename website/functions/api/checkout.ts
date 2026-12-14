// POST /api/checkout {product: "app"|"plus"|"gamer", adult: true, license_key?} → {url} of a
// Stripe-hosted checkout page. NAMI is for adults: the buyer must tick "I'm 18 or older" (MIN_AGE),
// and the confirmation is kept on the Stripe session's metadata.
import type { Ctx } from "../_lib/env";
import { getLicense } from "../_lib/db";
import { json, readJson } from "../_lib/http";
import { normalizeKey } from "../_lib/keys";
import { stripe, StripeError } from "../_lib/stripe";
import { minAge, PRODUCTS, priceFor, type Product } from "../_lib/tiers";

export const onRequestPost = async ({ request, env }: Ctx) => {
  const body = await readJson<{ product?: string; license_key?: string; adult?: boolean }>(request, 2_000);
  const product = body?.product as Product;
  if (!PRODUCTS.includes(product)) return json({ error: "Unknown product." }, 400);
  if (body?.adult !== true)
    return json({ error: `NAMI is for adults. Please confirm you're ${minAge(env)} or older.` }, 400);
  const price = priceFor(env, product);
  if (!price || price.startsWith("price_REPLACE")) return json({ error: "Sales aren't open yet." }, 503);

  const key = normalizeKey(body?.license_key);
  const lic = key ? await getLicense(env, key) : null;
  const subscription = product !== "app";
  const params: Record<string, unknown> = {
    mode: subscription ? "subscription" : "payment",
    line_items: [{ price, quantity: 1 }],
    success_url: `${env.SITE_URL}/success.html?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.SITE_URL}/#pricing`,
    allow_promotion_codes: true,
    automatic_tax: { enabled: env.STRIPE_AUTOMATIC_TAX === "true" },
    metadata: { product, age_confirmed: `${minAge(env)}+` },
    client_reference_id: lic?.key,
    customer: lic?.stripe_customer ?? undefined,
  };
  if (subscription) params.subscription_data = { metadata: { tier: product } };
  else if (!lic?.stripe_customer) params.customer_creation = "always";  // so the buyer can use the billing portal later

  try {
    const session = await stripe<{ url: string }>(env, "POST", "checkout/sessions", params);
    return json({ url: session.url });
  } catch (e) {
    const msg = e instanceof StripeError ? e.message : "Checkout is unavailable right now.";
    console.error("checkout failed:", msg);
    return json({ error: "Checkout is unavailable right now. Please try again in a minute." }, 502);
  }
};
