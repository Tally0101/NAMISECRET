export interface Env {
  DB: D1Database;
  INSTALLERS?: R2Bucket;
  SITE_URL: string;
  STRIPE_API_BASE: string;
  STRIPE_API_VERSION: string;
  STRIPE_AUTOMATIC_TAX: string;
  STRIPE_PRICE_APP: string;
  STRIPE_PRICE_PLUS: string;
  STRIPE_PRICE_GAMER: string;
  STRIPE_SECRET_KEY: string;      // secret
  STRIPE_WEBHOOK_SECRET: string;  // secret (whsec_...)
  AI_BASE_URL: string;
  AI_API_KEY: string;             // secret: the only AI key, never sent to players
  INSTALLER_OBJECT: string;
  TIERS: string;                  // JSON, see wrangler.toml
  RATE_PER_MINUTE?: string;       // AI requests per key per minute (default 20)
}

export type Ctx = EventContext<Env, string, Record<string, unknown>>;
