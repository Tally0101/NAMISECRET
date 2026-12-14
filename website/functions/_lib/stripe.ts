// Minimal Stripe REST client over fetch (no SDK: smaller and runs on Workers as-is).
// API shapes checked on docs.stripe.com on 2026-12-13 (docs/RESEARCH.md).
import type { Env } from "./env";

type Params = Record<string, unknown>;

/** Stripe's form encoding: nested objects as a[b][c]=v, arrays as a[0][b]=v. */
export function formEncode(params: Params, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => {
      if (item !== null && typeof item === "object") out.push(...formEncode(item as Params, `${key}[${i}]`));
      else out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(item))}`);
    });
    else if (typeof v === "object") out.push(...formEncode(v as Params, key));
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out;
}

export class StripeError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function stripe<T = any>(env: Env, method: "GET" | "POST", path: string, params: Params = {}): Promise<T> {
  const body = formEncode(params).join("&");
  const url = `${env.STRIPE_API_BASE}/v1/${path}${method === "GET" && body ? `?${body}` : ""}`;
  const res = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "stripe-version": env.STRIPE_API_VERSION,
      ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
    body: method === "POST" ? body : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new StripeError(res.status, data?.error?.message ?? `Stripe error ${res.status}`);
  return data as T;
}

const enc = new TextEncoder();

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Verify a Stripe-Signature header (docs.stripe.com/webhooks#verify-manually): keep `t` and every
 * `v1`, ignore all other entries, HMAC-SHA256 "<t>.<raw body>" with the endpoint secret, compare
 * in constant time, and reject timestamps outside the tolerance (Stripe's default is 5 minutes).
 */
export async function verifyStripeSignature(rawBody: string, header: string | null, secret: string,
                                            nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): Promise<boolean> {
  if (!header || !secret) return false;
  let t: string | null = null;
  const v1: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === "t") t = v;
    else if (k === "v1") v1.push(v);
  }
  if (!t || !/^\d+$/.test(t) || v1.length === 0) return false;
  const expected = await hmacHex(secret, `${t}.${rawBody}`);
  if (!v1.some((s) => timingSafeEqual(s, expected))) return false;
  return Math.abs(nowSec - Number(t)) <= toleranceSec;
}
