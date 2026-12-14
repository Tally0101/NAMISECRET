// D1 access for licences, plans and usage. Schema: website/migrations/0001_init.sql.
import type { Env } from "./env";
import { newLicenseKey } from "./keys";
import { stripe } from "./stripe";
import { day, limitsFor, LIVE_STATUSES, period, resetsOn, tiers, type Product, type Tier } from "./tiers";

export interface License {
  key: string; email: string | null; stripe_customer: string | null; owns_app: number; revoked: number;
  channel: string;   // web | steam
}
export interface Plan { tier: Tier | null; status: string | null; current_period_end: number | null }

export async function getLicense(env: Env, key: string): Promise<License | null> {
  return env.DB.prepare("SELECT key, email, stripe_customer, owns_app, revoked, channel FROM licenses WHERE key = ?")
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

export interface Spend { month: number; today: number; voice: number }

export async function spendNow(env: Env, key: string): Promise<Spend> {
  const [m, d, v] = await env.DB.batch([
    env.DB.prepare("SELECT cost_usd FROM usage WHERE license_key = ? AND period = ?").bind(key, period()),
    env.DB.prepare("SELECT cost_usd FROM usage_daily WHERE license_key = ? AND day = ?").bind(key, day()),
    env.DB.prepare("SELECT cost_usd FROM usage_purpose WHERE license_key = ? AND period = ? AND purpose = 'voice'")
      .bind(key, period()),
  ]);
  const first = (r: D1Result) => Number((r.results?.[0] as any)?.cost_usd ?? 0);
  return { month: first(m), today: first(d), voice: first(v) };
}

/** Public status for the app (/api/ai/v1/me) and the account page. No email, no Stripe ids,
 *  and no dollar amounts: players see messages, minutes and percentages. */
export async function status(env: Env, lic: License) {
  const plan = await currentPlan(env, lic.key);
  const used = await usageNow(env, lic.key);
  const t = plan.tier ? tiers(env)[plan.tier] : null;
  const base = {
    tier: plan.tier ?? "free",
    status: plan.status,
    owns_app: !!lic.owns_app,
    channel: lic.channel ?? "web",
    period: period(),
    resets_on: resetsOn(),
    messages_used: used.messages,
    renews_at: plan.current_period_end ? new Date(plan.current_period_end * 1000).toISOString() : null,
    can_download: !!lic.owns_app || plan.tier !== null,
  };
  if (!t) return { ...base, messages_cap: 0, allowance_used_pct: 0, today_used_pct: 0,
                   chat_messages_left: 0, voice_minutes_left: 0, warning: "none" as const };
  const lim = limitsFor(t, lic.channel);
  const spend = await spendNow(env, lic.key);
  const pct = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 100);
  const left = Math.max(0, lim.budget - spend.month);
  const voiceLeft = Math.max(0, Math.min(left, lim.voice_budget - spend.voice, lim.daily - spend.today));
  const used_pct = pct(spend.month, lim.budget);
  return {
    ...base,
    messages_cap: lim.approx_messages,
    allowance_used_pct: used_pct,
    today_used_pct: pct(spend.today, lim.daily),
    chat_messages_left: Math.floor(lim.approx_messages * (left / lim.budget)),
    voice_minutes_left: Math.floor(voiceLeft / lim.voice.usd_per_min),
    warning: (used_pct >= 100 ? "out" : used_pct >= 80 ? "low" : "none") as "none" | "low" | "out",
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

/**
 * A chargeback or refund. Finds the licence from the charge's customer. A dispute revokes the
 * key (the plan and the cloud brain stop; the owner can restore it by hand once it's settled);
 * a refund is only logged, since refunding one month shouldn't take the app away.
 */
export async function paymentProblem(env: Env, type: "dispute" | "refund", charge: unknown, stripeId: string, revoke: boolean) {
  const chargeId = typeof charge === "string" ? charge : (charge as any)?.id;
  let customer: string | null = typeof charge === "object" ? (charge as any)?.customer ?? null : null;
  if (!customer && chargeId) customer = (await stripe(env, "GET", `charges/${chargeId}`))?.customer ?? null;
  const lic = customer
    ? await env.DB.prepare("SELECT key FROM licenses WHERE stripe_customer = ?").bind(customer).first<{ key: string }>()
    : null;
  const stmts = [env.DB.prepare("INSERT INTO license_events (license_key, type, stripe_id) VALUES (?, ?, ?)")
    .bind(lic?.key ?? null, type, stripeId)];
  if (revoke && lic) stmts.push(env.DB.prepare("UPDATE licenses SET revoked = 1 WHERE key = ?").bind(lic.key));
  await env.DB.batch(stmts);
}
