import type { Env } from "./env";

export type Tier = "plus" | "gamer";
export interface TierConfig {
  label: string; model: string; budget_usd: number; approx_messages: number;
  price: { in: number; cached_in: number; out: number };   // USD per 1M tokens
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

// Stripe statuses that keep the plan working. past_due = Stripe is still retrying the card:
// the plan keeps working meanwhile (graceful, no sudden loss), see docs/LICENSING.md.
export const LIVE_STATUSES = new Set(["active", "trialing", "past_due"]);
