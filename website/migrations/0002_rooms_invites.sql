-- Room short codes and friend invites (docs/ROOMS.md). Rewards are cosmetic only.
CREATE TABLE room_codes (
  short       TEXT PRIMARY KEY,               -- 6 Crockford base32 chars, random
  code        TEXT NOT NULL UNIQUE,           -- the app's long room code (layout only, no personal data)
  ip_hash     TEXT,                           -- SHA-256 of the caller's IP, for rate limiting only
  created_at  INTEGER NOT NULL                -- unix seconds
);
CREATE INDEX room_codes_ip ON room_codes(ip_hash, created_at);

CREATE TABLE invites (
  code        TEXT PRIMARY KEY,               -- 6 Crockford chars, shown as FRIEND-XXXXXX
  inviter     TEXT NOT NULL UNIQUE REFERENCES licenses(key),  -- one invite code per licence
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE invite_uses (
  code        TEXT NOT NULL REFERENCES invites(code),
  invitee     TEXT NOT NULL UNIQUE REFERENCES licenses(key),  -- a licence redeems one invite, ever
  used_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX invite_uses_code ON invite_uses(code);
