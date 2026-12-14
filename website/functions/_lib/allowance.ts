// One gate for every paid AI feature (chat, voice, screen looks, Minecraft, game talk):
// licence → plan → abuse caps → monthly, daily and voice allowances. Then charge() books the cost.
import type { Env } from "./env";
import { ipHash } from "./codes";
import { currentPlan, getLicense, spendNow, type License, type Spend } from "./db";
import { aiError } from "./http";
import { bearerKey } from "./keys";
import { day, DEFAULT_VOICE, limitsFor, period, PURPOSES, tiers, type Purpose, type Tier, type TierConfig } from "./tiers";

export const RATE_PER_MINUTE = 20;   // requests per key per minute (a chatty player sends ~4)
export const NETWORKS_PER_DAY = 4;   // distinct networks per key per day before it pauses

export interface Granted {
  lic: License; tier: Tier; cfg: TierConfig; limits: ReturnType<typeof limitsFor>; spend: Spend;
}

export function purposeOf(req: Request): Purpose {
  const p = (req.headers.get("x-nami-purpose") ?? "chat").toLowerCase() as Purpose;
  return PURPOSES.includes(p) ? p : "chat";
}

/** Rate limit: count this request in the current minute. True when over the limit. */
export async function overRate(env: Env, key: string): Promise<boolean> {
  const minute = Math.floor(Date.now() / 60_000);
  const [, row] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO request_minutes (license_key, minute, n) VALUES (?, ?, 1)
                    ON CONFLICT (license_key, minute) DO UPDATE SET n = n + 1`).bind(key, minute),
    env.DB.prepare("SELECT n FROM request_minutes WHERE license_key = ? AND minute = ?").bind(key, minute),
  ]);
  if (Math.random() < 0.02)  // light housekeeping
    await env.DB.prepare("DELETE FROM request_minutes WHERE minute < ?").bind(minute - 10).run();
  return Number((row.results?.[0] as any)?.n ?? 0) > (Number(env.RATE_PER_MINUTE) || RATE_PER_MINUTE);
}

/** A key used from too many networks in one day is probably shared: pause it until tomorrow. */
async function tooManyNetworks(env: Env, req: Request, key: string): Promise<boolean> {
  const h = await ipHash(req, "nami-key-net");
  const today = day();
  const [, row] = await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO key_networks (license_key, day, ip_hash) VALUES (?, ?, ?)").bind(key, today, h),
    env.DB.prepare("SELECT COUNT(*) AS n FROM key_networks WHERE license_key = ? AND day = ?").bind(key, today),
  ]);
  return Number((row.results?.[0] as any)?.n ?? 0) > NETWORKS_PER_DAY;
}

/**
 * Everything a paid AI request must pass. Returns the plan details, or an OpenAI-style error
 * Response with a code the app understands (it falls back to the free brain on allowance_*).
 */
export async function gate(env: Env, req: Request, purpose: Purpose): Promise<Granted | Response> {
  const key = bearerKey(req);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return aiError(401, "Licence key not recognised.", "invalid_license");
  const plan = await currentPlan(env, lic.key);
  if (!plan.tier) return aiError(403, "No active NAMI plan on this key.", "no_active_plan");
  if (await overRate(env, lic.key)) return aiError(429, "Slow down a little: too many requests this minute.", "rate_limited");
  if (await tooManyNetworks(env, req, lic.key))
    return aiError(403, "This key was used from too many places today, so it's paused until tomorrow (UTC). " +
      "Keys are for one player. Contact support if this is a mistake.", "key_paused");

  const cfg = tiers(env)[plan.tier];
  const limits = limitsFor(cfg, lic.channel);
  const spend = await spendNow(env, lic.key);
  if (spend.month >= limits.budget)
    return aiError(429, "This month's NAMI plan allowance is used up. It resets next month.", "allowance_used");
  if (spend.today >= limits.daily)
    return aiError(429, "Today's share of your NAMI plan is used up. It comes back tomorrow (UTC).", "allowance_daily");
  if (purpose === "voice" && spend.voice >= limits.voice_budget)
    return aiError(429, "This month's live voice time is used up. Text chat still works.", "allowance_voice");
  return { lic, tier: plan.tier, cfg, limits, spend };
}

/** Book what a request cost, by feature. Voice minutes don't count as messages; a voice call
 *  counts one use when it starts, not on every billed minute (countUse false). */
export async function charge(env: Env, key: string, purpose: Purpose, cost: number, countUse = true): Promise<void> {
  const msg = purpose === "voice" ? 0 : 1;
  const use = countUse ? 1 : 0;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO usage (license_key, period, messages, cost_usd) VALUES (?, ?, ?, ?)
       ON CONFLICT (license_key, period) DO UPDATE SET messages = messages + excluded.messages,
       cost_usd = cost_usd + excluded.cost_usd`).bind(key, period(), msg, cost),
    env.DB.prepare(`INSERT INTO usage_purpose (license_key, period, purpose, uses, cost_usd) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (license_key, period, purpose) DO UPDATE SET uses = uses + excluded.uses, cost_usd = cost_usd + excluded.cost_usd`)
      .bind(key, period(), purpose, use, cost),
    env.DB.prepare(`INSERT INTO usage_daily (license_key, day, cost_usd) VALUES (?, ?, ?)
       ON CONFLICT (license_key, day) DO UPDATE SET cost_usd = cost_usd + excluded.cost_usd`).bind(key, day(), cost),
  ]);
}

/** Voice price per minute for a licence's current plan (default voice price if none). */
export async function voiceRate(env: Env, key: string): Promise<number> {
  const plan = await currentPlan(env, key);
  const lic = await getLicense(env, key);
  return plan.tier ? limitsFor(tiers(env)[plan.tier], lic?.channel).voice.usd_per_min : DEFAULT_VOICE.usd_per_min;
}

/** What's left for voice right now, in whole minutes (month, voice share and today all count). */
export async function voiceMinutesLeft(env: Env, g: Granted): Promise<number> {
  const s = await spendNow(env, g.lic.key);
  const usd = Math.min(g.limits.budget - s.month, g.limits.voice_budget - s.voice, g.limits.daily - s.today);
  return Math.max(0, Math.floor(usd / g.limits.voice.usd_per_min));
}
