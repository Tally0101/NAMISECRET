import type { Env } from "./env";

export type Tier = "plus" | "gamer";
export interface TierConfig {
  label: string; model: string; budget_usd: number; approx_messages: number;
  price: { in: number; cached_in: number; out: number };   // USD per 1M tokens
  steam_budget_usd?: number;   // smaller allowance for Steam-sold licences (Steam keeps 30%)
  daily_share?: number;        // most of the month one UTC day may use (default 0.25)
  voice?: { model: string; usd_per_min: number; share: number };  // live voice: model, cost, max share of the month
}

export type Purpose = "chat" | "voice" | "screen" | "minecraft" | "game";
export const PURPOSES: readonly Purpose[] = ["chat", "voice", "screen", "minecraft", "game"];

export const DEFAULT_DAILY_SHARE = 0.25;
export const DEFAULT_VOICE = { model: "gpt-realtime-2.1-mini", usd_per_min: 0.03, share: 0.6 };

/** The month's limits for one licence: Steam licences get the smaller allowance. */
export function limitsFor(t: TierConfig, channel: string | null | undefined) {
  const budget = channel === "steam" && t.steam_budget_usd != null ? t.steam_budget_usd : t.budget_usd;
  const voice = t.voice ?? DEFAULT_VOICE;
  return {
    budget,
    daily: budget * (t.daily_share ?? DEFAULT_DAILY_SHARE),
    voice_budget: budget * voice.share,
    voice,
    // messages scale with the budget so the Steam estimate stays honest
    approx_messages: Math.round(t.approx_messages * (budget / t.budget_usd)),
  };
}

export function tiers(env: Env): Record<Tier, TierConfig> {
  return JSON.parse(env.TIERS) as Record<Tier, TierConfig>;
}

export const PRODUCTS = ["app", "plus", "gamer"] as const;
export type Product = (typeof PRODUCTS)[number];

export function priceFor(env: Env, product: Product): string {
  return { app: env.STRIPE_PRICE_APP, plus: env.STRIPE_PRICE_PLUS, gamer: env.STRIPE_PRICE_GAMER }[product];
}

/** What one reply cost NAMI, from the upstream usage block (OpenAI Chat Completions shape). */
export function replyCost(t: TierConfig, usage: any): number {
  const prompt = Number(usage?.prompt_tokens ?? 0);
  const cached = Math.min(prompt, Number(usage?.prompt_tokens_details?.cached_tokens ?? 0));
  const out = Number(usage?.completion_tokens ?? 0);
  return ((prompt - cached) * t.price.in + cached * t.price.cached_in + out * t.price.out) / 1_000_000;
}

export const period = (d = new Date()) => d.toISOString().slice(0, 7);  // YYYY-MM, UTC
export const day = (d = new Date()) => d.toISOString().slice(0, 10);    // YYYY-MM-DD, UTC

/** First day of next month (UTC), when the allowance resets. */
export function resetsOn(d = new Date()): string {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

// Stripe statuses that keep the plan working. past_due = Stripe is still retrying the card:
// the plan keeps working meanwhile (graceful, no sudden loss), see docs/LICENSING.md.
export const LIVE_STATUSES = new Set(["active", "trialing", "past_due"]);

/** Minimum age to buy and use NAMI (owner's decision, docs/LAUNCH.md). Default 18. */
export const minAge = (env: Env) => Math.max(13, Math.min(21, Number(env.MIN_AGE) || 18));
