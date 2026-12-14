-- Licence-key emails and lost-key recovery (both off until RESEND_API_KEY is set).
ALTER TABLE licenses ADD COLUMN key_emailed INTEGER NOT NULL DEFAULT 0;
CREATE INDEX licenses_email ON licenses(email COLLATE NOCASE);

-- Recovery requests, for rate limiting only: hashed email and hashed network, no plain text.
CREATE TABLE recovery_requests (
  email_hash  TEXT NOT NULL,
  ip_hash     TEXT NOT NULL,
  at          INTEGER NOT NULL               -- unix seconds
);
CREATE INDEX recovery_email ON recovery_requests(email_hash, at);
CREATE INDEX recovery_ip ON recovery_requests(ip_hash, at);
