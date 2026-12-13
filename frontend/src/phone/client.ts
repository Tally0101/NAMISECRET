// Phone page: talks only to the phone server's /phone-api (never the PC's main API).
const TOKEN_KEY = "nami.phone.token";

export interface PhoneTurn { role: "user" | "assistant"; text: string; at: number; pending?: boolean; failed?: boolean }
export interface PhoneMe { device: { id: string; name: string }; companion: { name: string; tagline: string } }

export class PhoneError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Read "#pair=123456" from the address the QR code opened. */
export function pairCodeFromHash(hash: string): string | null {
  const m = /(?:^#|&)pair=(\d{6})(?:&|$)/.exec(hash);
  return m ? m[1] : null;
}

/** A friendly default device name from the browser's user agent. */
export function guessDeviceName(ua: string): string {
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Pixel/i.test(ua)) return "Pixel";
  if (/SM-|Samsung/i.test(ua)) return "Samsung phone";
  if (/Android/i.test(ua)) return "Android phone";
  return "phone";
}

export const EMOTION_EMOJI: Record<string, string> = {
  happy: "😊", playful: "😜", excited: "🤩", affectionate: "🥰", curious: "🤔", amused: "😂",
  embarrassed: "😳", confused: "😵‍💫", thoughtful: "💭", sleepy: "😴", focused: "🎯", annoyed: "😤",
  concerned: "🥺", surprised: "😮", neutral: "🙂",
};

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(t: string | null) {
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`/phone-api/${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
  } catch {
    throw new PhoneError(0, "Can't reach your PC. Is NAMI open there, and is this phone on the same Wi-Fi?");
  }
  if (!res.ok) {
    let msg = res.statusText;
    try { const b = await res.json(); msg = typeof b.detail === "string" ? b.detail : b.detail?.message ?? msg; } catch { /* not JSON */ }
    throw new PhoneError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

export const phone = {
  pair: (code: string, name: string) =>
    req<{ token: string } & PhoneMe>("pair", { method: "POST", body: JSON.stringify({ code, name }) }),
  me: () => req<PhoneMe>("me"),
  history: () => req<{ turns: PhoneTurn[] }>("history?limit=80"),
  chat: (text: string) => req<{ reply: string; emotion: string | null; at: number }>("chat", { method: "POST", body: JSON.stringify({ text }) }),
  unpair: () => req<{ ok: boolean }>("unpair", { method: "POST", body: "{}" }),
};
