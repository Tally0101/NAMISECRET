// Licence keys: NAMI-XXXX-XXXX-XXXX-XXXX in Crockford base32 (no I, L, O, U), 80 random bits.
// Same format as backend/nami/licensing.py.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const KEY_RE = /^NAMI(-[0-9A-HJKMNP-TV-Z]{4}){4}$/;

export function newLicenseKey(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = random(16);
  const chars = Array.from(bytes, (b) => ALPHABET[b & 31]);
  return "NAMI-" + [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join("")).join("-");
}

export function normalizeKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const k = raw.replace(/\s+/g, "").toUpperCase();
  return KEY_RE.test(k) ? k : null;
}

export function bearerKey(req: Request): string | null {
  const h = req.headers.get("authorization") ?? "";
  return h.toLowerCase().startsWith("bearer ") ? normalizeKey(h.slice(7)) : null;
}
