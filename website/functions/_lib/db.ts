// D1 access for licences, plans and usage. Schema: website/migrations/0001_init.sql.
import type { Env } from "./env";
import { newLicenseKey } from "./keys";
import { LIVE_STATUSES, period, tiers, type Product, type Tier } from "./tiers";

export interface License { key: string; email: string | null; stripe_customer: string | null; owns_app: number; revoked: number }
export interface Plan { tier: Tier | null; status: string | null; current_period_end: number | null }

export async function getLicense(env: Env, key: string): Promise<License | null> {
  return env.DB.prepare("SELECT key, email, stripe_customer, owns_app, revoked FROM licenses WHERE key = ?")
    .bind(key).first<License>();
}

/** The best live plan on a licence (gamer beats plus), else the latest one for its status. */
export async function currentPlan(env: Env, key: string): Promise<Plan> {
  const { results } = await env.DB.prepare(
    "SELECT tier, status, current_period_end FROM subscriptions WHERE license_key = ? ORDER BY updated_at DESC")
    .bind(key).all<Plan>();
  const live = results.filter((r) => LIVE_STATUSES.has(r.status ?? ""));
  const best = live.find((r) => r.tier === "gamer") ?? live[0];
  if (best) return best;
  return results[0] ? { ...results[0], tier: null } : { tier: null, status: null, current_period_end: null };
}

export async function usageNow(env: Env, key: string): Promise<{ messages: number; cost_usd: number }> {
  const row = await env.DB.prepare("SELECT messages, cost_usd FROM usage WHERE license_key = ? AND period = ?")
    .bind(key, period()).first<{ messages: number; cost_usd: number }>();
  return row ?? { messages: 0, cost_usd: 0 };
}

export async function addUsage(env: Env, key: string, cost: number): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO usage (license_key, period, messages, cost_usd) VALUES (?, ?, 1, ?)
     ON CONFLICT (license_key, period) DO UPDATE SET messages = messages + 1, cost_usd = cost_usd + excluded.cost_usd`)
    .bind(key, period(), cost).run();
}

/** Public status for the app (/api/ai/v1/me) and the account page. No email, no Stripe ids. */
export async function status(env: Env, lic: License) {
  const plan = await currentPlan(env, lic.key);
  const used = await usageNow(env, lic.key);
  const t = plan.tier ? tiers(env)[plan.tier] : null;
  return {
    tier: plan.tier ?? "free",
    status: plan.status,
    owns_app: !!lic.owns_app,
    period: period(),
    messages_used: used.messages,
    messages_cap: t?.approx_messages ?? 0,
    allowance_used_pct: t ? Math.min(100, Math.round((used.cost_usd / t.budget_usd) * 100)) : 0,
    renews_at: plan.current_period_end ? new Date(plan.current_period_end * 1000).toISOString() : null,
    can_download: !!lic.owns_app || plan.tier !== null,
  };
}

/** Subscription period end: on newer API versions it lives on the subscription items. */
export function periodEnd(sub: any): number | null {
  return sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end ?? null;
}

/**
 * Give the buyer what a completed Checkout Session paid for. Idempotent: the webhook and the
 * success page may both call it for the same session.
 */
export async function fulfill(env: Env, session: any): Promise<string | null> {
  const paid = session?.status === "complete" && ["paid", "no_payment_required"].includes(session?.payment_status);
  const product = session?.metadata?.product as Product | undefined;
  if (!paid || !product || !["app", "plus", "gamer"].includes(product)) return null;

  const done = await env.DB.prepare("SELECT license_key FROM checkout_sessions WHERE id = ?").bind(session.id)
    .first<{ license_key: string }>();
  if (done) return done.license_key;

  const customer: string | null = typeof session.customer === "string" ? session.customer : session.customer?.id ?? null;
  const email: string | null = session.customer_details?.email ?? session.customer_email ?? null;

  // Which licence: the one the buyer was signed in with, else the customer's, else a new one.
  let key: string | null = null;
  const ref = typeof session.client_reference_id === "string" ? session.client_reference_id : null;
  if (ref && (await getLicense(env, ref))) key = ref;
  if (!key && customer) {
    key = (await env.DB.prepare("SELECT key FROM licenses WHERE stripe_customer = ?").bind(customer)
      .first<{ key: string }>())?.key ?? null;
  }
  const stmts: D1PreparedStatement[] = [];
  if (!key) {
    key = newLicenseKey();
    stmts.push(env.DB.prepare("INSERT INTO licenses (key, email, stripe_customer) VALUES (?, ?, ?)").bind(key, email, customer));
  } else {
    stmts.push(env.DB.prepare(
      "UPDATE licenses SET email = COALESCE(email, ?), stripe_customer = COALESCE(stripe_customer, ?) WHERE key = ?")
      .bind(email, customer, key));
  }
  if (product === "app") {
    stmts.push(env.DB.prepare("UPDATE licenses SET owns_app = 1 WHERE key = ?").bind(key));
  } else {
    const subId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
    if (subId) stmts.push(env.DB.prepare(
      `INSERT INTO subscriptions (id, license_key, tier, status) VALUES (?, ?, ?, 'active')
       ON CONFLICT (id) DO UPDATE SET license_key = excluded.license_key, tier = excluded.tier`)
      .bind(subId, key, product));
  }
  stmts.push(env.DB.prepare("INSERT OR IGNORE INTO checkout_sessions (id, license_key, product) VALUES (?, ?, ?)")
    .bind(session.id, key, product));
  await env.DB.batch(stmts);
  return key;
}

export async function updateSubscription(env: Env, sub: any): Promise<void> {
  const tier = sub?.metadata?.tier;
  await env.DB.prepare(
    `UPDATE subscriptions SET status = ?, current_period_end = ?, tier = COALESCE(?, tier), updated_at = datetime('now')
     WHERE id = ?`)
    .bind(sub.status, periodEnd(sub), tier === "plus" || tier === "gamer" ? tier : null, sub.id).run();
}
