// Room short codes and invite codes (docs/ROOMS.md): 6 random Crockford base32 characters.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const SHORT_LEN = 6;
export const MAX_LONG_CODE = 600;
// Cosmetic only. The app also ignores any id it doesn't know (rooms.py REWARDS).
export const INVITE_REWARDS = ["friend_poster"] as const;

export function randomCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return Array.from(random(SHORT_LEN), (b) => ALPHABET[b & 31]).join("");
}

/** Like the app's rooms.normalise(): upper case, no spaces/dashes/underscores, prefix removed. */
export function normalise(raw: unknown, prefix: "NAMI" | "FRIEND"): string {
  if (typeof raw !== "string") return "";
  const t = raw.toUpperCase().replace(/[\s\-_]/g, "");
  return t.startsWith(prefix) ? t.slice(prefix.length) : t;
}

export const isShort = (t: string) => t.length === SHORT_LEN && /^[0-9A-HJKMNP-TV-Z]+$/.test(t);

/** A long room code as the app makes it: NAMI- then Crockford groups. Only the shape is checked;
 *  the app's CRC catches typos when it opens the code. */
export function validLongCode(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > MAX_LONG_CODE) return null;
  const code = raw.trim();
  const body = normalise(code, "NAMI");
  if (body.length <= SHORT_LEN || !/^[0-9A-HJKMNP-TV-Z]+$/.test(body)) return null;
  return code;
}

export async function ipHash(req: Request, salt = "nami-rooms"): Promise<string> {
  const ip = req.headers.get("cf-connecting-ip") ?? "local";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${ip}`));
  return Array.from(new Uint8Array(d).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}
