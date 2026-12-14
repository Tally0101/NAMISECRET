// POST /api/stripe-webhook: Stripe snapshot events, signature-checked against STRIPE_WEBHOOK_SECRET.
// Subscribe the endpoint to: checkout.session.completed, checkout.session.async_payment_succeeded,
// customer.subscription.updated, customer.subscription.deleted, charge.dispute.created,
// charge.refunded. A dispute (chargeback) revokes the key; a refund is logged for the owner.
import type { Ctx } from "../_lib/env";
import { fulfill, paymentProblem, updateSubscription } from "../_lib/db";
import { emailKeyOnce } from "../_lib/email";
import { json } from "../_lib/http";
import { verifyStripeSignature } from "../_lib/stripe";

export const onRequestPost = async ({ request, env }: Ctx) => {
  const raw = await request.text();  // the exact bytes Stripe signed
  if (!(await verifyStripeSignature(raw, request.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET)))
    return json({ error: "bad signature" }, 400);
  let event: any;
  try { event = JSON.parse(raw); } catch { return json({ error: "bad json" }, 400); }

  const seen = await env.DB.prepare("INSERT OR IGNORE INTO stripe_events (id, type) VALUES (?, ?)")
    .bind(event.id, event.type).run();
  if (!seen.meta.changes) return json({ received: true, duplicate: true });

  try {
    const obj = event.data?.object;
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await emailKeyOnce(env, await fulfill(env, obj));
        break;
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await updateSubscription(env, obj);
        break;
      case "charge.dispute.created":
        await paymentProblem(env, "dispute", obj.charge, obj.id, true);
        break;
      case "charge.refunded":
        await paymentProblem(env, "refund", obj, obj.id, false);
        break;
    }
  } catch (e) {
    // let Stripe retry: forget the event so the retry isn't skipped as a duplicate
    await env.DB.prepare("DELETE FROM stripe_events WHERE id = ?").bind(event.id).run();
    console.error("webhook failed:", (e as Error).message);
    return json({ error: "processing failed" }, 500);
  }
  return json({ received: true });
};
