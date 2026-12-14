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

// -- notifications (phone_push.py on the PC) ---------------------------------------------

export interface PushEnv {
  secure: boolean;            // window.isSecureContext: push only works on HTTPS
  serviceWorker: boolean;     // "serviceWorker" in navigator
  pushManager: boolean;       // "PushManager" in window
  notification: boolean;      // "Notification" in window
  ua: string;
  standalone: boolean;        // opened from the home screen (iPhone needs this, iOS 16.4+)
}

export type PushSupport =
  | { state: "ok" }
  | { state: "needs-https" | "ios-home-screen" | "ios-too-old" | "unsupported"; message: string };

const IOS = /iPhone|iPad|iPod/i;

/** Can this phone get notifications from NAMI, and if not, what should the player do? */
export function pushSupport(env: PushEnv): PushSupport {
  if (!env.secure) {
    return { state: "needs-https", message: "Notifications need the secure (https://…ts.net) address. On the PC, open 📱 and turn on HTTPS with Tailscale, then open the new address here." };
  }
  if (IOS.test(env.ua)) {
    const v = /OS (\d+)_(\d+)/.exec(env.ua);
    const major = v ? Number(v[1]) : 0, minor = v ? Number(v[2]) : 0;
    if (v && (major < 16 || (major === 16 && minor < 4))) {
      return { state: "ios-too-old", message: "iPhone notifications need iOS 16.4 or newer." };
    }
    if (!env.standalone) {
      return { state: "ios-home-screen", message: "On iPhone: tap Share, then “Add to Home Screen”, and open NAMI from the new icon. Then you can turn notifications on." };
    }
  }
  if (!env.serviceWorker || !env.pushManager || !env.notification) {
    return { state: "unsupported", message: "This browser can't show notifications from web pages. Try Chrome or Firefox (Android) or Safari (iPhone)." };
  }
  return { state: "ok" };
}

export function currentPushEnv(): PushEnv {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    secure: window.isSecureContext, serviceWorker: "serviceWorker" in navigator,
    pushManager: "PushManager" in window, notification: "Notification" in window, ua: navigator.userAgent,
    standalone: nav.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches === true,
  };
}

/** VAPID public key (base64url) -> the bytes PushManager.subscribe wants. */
export function keyBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export const pushApi = {
  key: () => req<{ key: string; channel: string; subscribed: boolean }>("push/key"),
  subscribe: (sub: PushSubscriptionJSON) =>
    req<{ ok: boolean }>("push/subscribe", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint, keys: sub.keys }) }),
  unsubscribe: (endpoint?: string) =>
    req<{ removed: number }>("push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint: endpoint ?? null }) }),
};

/** Must run inside a tap (browsers only ask for permission from a user gesture). */
export async function turnOnNotifications(): Promise<void> {
  const reg = await navigator.serviceWorker.register("/phone-sw.js", { scope: "/" });
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked for this page. Allow them in the browser's site settings.");
  const { key } = await pushApi.key();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) as BufferSource });
  await pushApi.subscribe(sub.toJSON());
}

export async function turnOffNotifications(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  await pushApi.unsubscribe(sub?.endpoint);
  await sub?.unsubscribe();
}

/** Tell the PC whether this page is on screen, so it only sends "new message" when it isn't. */
export function reportPresence(visible: boolean) {
  const token = getToken();
  if (!token) return;
  void fetch("/phone-api/presence", {
    method: "POST", keepalive: true, body: JSON.stringify({ visible }),
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
  }).catch(() => {});
}
