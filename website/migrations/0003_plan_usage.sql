-- Plan allowances for every AI feature (chat, voice, screen looks, Minecraft) and abuse caps.
-- See docs/DECISIONS.md ADR-058 and the AI-usage plan.

-- Where the licence was sold: 'web' (this site, full allowance) or 'steam' (smaller allowance,
-- Steam keeps 30%). Steam licences aren't created yet; the column is ready for them.
ALTER TABLE licenses ADD COLUMN channel TEXT NOT NULL DEFAULT 'web';

-- Monthly cost per feature (the total stays in usage.cost_usd).
CREATE TABLE usage_purpose (
  license_key  TEXT NOT NULL REFERENCES licenses(key),
  period       TEXT NOT NULL,                 -- YYYY-MM (UTC)
  purpose      TEXT NOT NULL,                 -- chat | voice | screen | minecraft | game
  uses         INTEGER NOT NULL DEFAULT 0,
  cost_usd     REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (license_key, period, purpose)
);

-- Daily spend, so one day can't burn the whole month (daily cap).
CREATE TABLE usage_daily (
  license_key  TEXT NOT NULL REFERENCES licenses(key),
  day          TEXT NOT NULL,                 -- YYYY-MM-DD (UTC)
  cost_usd     REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (license_key, day)
);

-- Requests per minute per key (rate limit). Old rows are pruned as new minutes start.
CREATE TABLE request_minutes (
  license_key  TEXT NOT NULL,
  minute       INTEGER NOT NULL,              -- unix seconds / 60
  n            INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (license_key, minute)
);

-- Distinct networks (hashed IPs) per key per day: a shared key gets paused for the day.
CREATE TABLE key_networks (
  license_key  TEXT NOT NULL,
  day          TEXT NOT NULL,
  ip_hash      TEXT NOT NULL,
  PRIMARY KEY (license_key, day, ip_hash)
);

-- Live voice calls. The site relays the call setup, so it knows each call's id and can hang
-- up; minutes are billed by the site's own clock (the app's ticks just keep the call alive).
-- One open call per licence.
CREATE TABLE voice_calls (
  id           TEXT PRIMARY KEY,              -- our id (vc_...), given to the app
  license_key  TEXT NOT NULL REFERENCES licenses(key),
  secret       TEXT,                          -- provider's short-lived client secret; cleared once used
  call_id      TEXT,                          -- provider call id, from the call setup we relayed
  started_at   INTEGER NOT NULL,              -- unix seconds
  last_tick    INTEGER NOT NULL,              -- unix seconds of the app's last "still talking"
  billed_min   INTEGER NOT NULL DEFAULT 0,
  ended        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX voice_calls_open ON voice_calls(ended, last_tick);
CREATE INDEX voice_calls_license ON voice_calls(license_key, ended);

-- Payment problems seen by the webhook (disputes revoke the key; refunds are logged for review).
CREATE TABLE license_events (
  license_key  TEXT,
  type         TEXT NOT NULL,
  stripe_id    TEXT,
  at           TEXT NOT NULL DEFAULT (datetime('now'))
);
