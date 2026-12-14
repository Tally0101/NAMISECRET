// Phone page: talks only to the phone server's /phone-api (never the PC's main API).
const TOKEN_KEY = "nami.phone.token";
export class PhoneError extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
/** Read "#pair=123456" from the address the QR code opened. */
export function pairCodeFromHash(hash) {
    const m = /(?:^#|&)pair=(\d{6})(?:&|$)/.exec(hash);
    return m ? m[1] : null;
}
/** A friendly default device name from the browser's user agent. */
export function guessDeviceName(ua) {
    if (/iPhone/i.test(ua))
        return "iPhone";
    if (/iPad/i.test(ua))
        return "iPad";
    if (/Pixel/i.test(ua))
        return "Pixel";
    if (/SM-|Samsung/i.test(ua))
        return "Samsung phone";
    if (/Android/i.test(ua))
        return "Android phone";
    return "phone";
}
export const EMOTION_EMOJI = {
    happy: "😊", playful: "😜", excited: "🤩", affectionate: "🥰", curious: "🤔", amused: "😂",
    embarrassed: "😳", confused: "😵‍💫", thoughtful: "💭", sleepy: "😴", focused: "🎯", annoyed: "😤",
    concerned: "🥺", surprised: "😮", neutral: "🙂",
};
export function getToken() {
    try {
        return localStorage.getItem(TOKEN_KEY);
    }
    catch {
        return null;
    }
}
export function setToken(t) {
    try {
        if (t)
            localStorage.setItem(TOKEN_KEY, t);
        else
            localStorage.removeItem(TOKEN_KEY);
    }
    catch { /* private mode */ }
}
async function req(path, init = {}) {
    const token = getToken();
    let res;
    try {
        res = await fetch(`/phone-api/${path}`, {
            ...init,
            headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        });
    }
    catch {
        throw new PhoneError(0, "Can't reach your PC. Is NAMI open there, and is this phone on the same Wi-Fi?");
    }
    if (!res.ok) {
        let msg = res.statusText;
        try {
            const b = await res.json();
            msg = typeof b.detail === "string" ? b.detail : b.detail?.message ?? msg;
        }
        catch { /* not JSON */ }
        throw new PhoneError(res.status, msg);
    }
    return res.json();
}
export const phone = {
    pair: (code, name) => req("pair", { method: "POST", body: JSON.stringify({ code, name }) }),
    me: () => req("me"),
    history: () => req("history?limit=80"),
    chat: (text) => req("chat", { method: "POST", body: JSON.stringify({ text }) }),
    unpair: () => req("unpair", { method: "POST", body: "{}" }),
};
