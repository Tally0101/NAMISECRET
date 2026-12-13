-- NAMI licences, plans and usage. One licence key per customer; plans hang off it.
CREATE TABLE licenses (
  key              TEXT PRIMARY KEY,           -- NAMI-XXXX-XXXX-XXXX-XXXX
  email            TEXT,
  stripe_customer  TEXT UNIQUE,
  owns_app         INTEGER NOT NULL DEFAULT 0,
  revoked          INTEGER NOT NULL DEFAULT 0, -- set by hand for refunds/chargebacks
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE subscriptions (
  id               TEXT PRIMARY KEY,           -- Stripe subscription id (sub_...)
  license_key      TEXT NOT NULL REFERENCES licenses(key),
  tier             TEXT NOT NULL,              -- plus | gamer
  status           TEXT NOT NULL,              -- Stripe status: active, trialing, past_due, canceled, ...
  current_period_end INTEGER,                  -- unix seconds
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX subscriptions_license ON subscriptions(license_key);

CREATE TABLE checkout_sessions (
  id               TEXT PRIMARY KEY,           -- Stripe Checkout Session id (cs_...)
  license_key      TEXT NOT NULL REFERENCES licenses(key),
  product          TEXT NOT NULL,              -- app | plus | gamer
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE stripe_events (                   -- processed webhook events (duplicates are skipped)
  id               TEXT PRIMARY KEY,
  type             TEXT NOT NULL,
  received_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE usage (
  license_key      TEXT NOT NULL REFERENCES licenses(key),
  period           TEXT NOT NULL,              -- YYYY-MM (UTC)
  messages         INTEGER NOT NULL DEFAULT 0,
  cost_usd         REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (license_key, period)
);
