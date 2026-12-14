import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Phone companion (feature 20), PC side: switch the home-network phone page on, pair phones, remove them.
import { useEffect, useState } from "react";
import { call, post } from "../lib/api";
const phoneApi = {
    get: () => call("/api/phone"),
    enable: (enabled) => post("/api/phone/enable", { enabled }),
    pair: () => post("/api/phone/pair", {}),
    cancel: () => call("/api/phone/pair", { method: "DELETE" }),
    remove: (id) => call(`/api/phone/devices/${id}`, { method: "DELETE" }),
};
/** The address the phone opens; the code rides in the #fragment, which is never sent to a server. */
export function pairLink(url, code) {
    return `${url}#pair=${code}`;
}
function ago(t) {
    if (!t)
        return "never";
    const s = Math.max(0, Date.now() / 1000 - t);
    if (s < 90)
        return "just now";
    if (s < 3600)
        return `${Math.round(s / 60)} min ago`;
    if (s < 86400)
        return `${Math.round(s / 3600)} h ago`;
    return new Date(t * 1000).toLocaleDateString();
}
export function PhonePanel() {
    const [v, setV] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [url, setUrl] = useState("");
    const [qr, setQr] = useState(null);
    const run = async (f) => {
        setBusy(true);
        setError(null);
        try {
            setV(await f());
        }
        catch (e) {
            setError(e.message);
        }
        setBusy(false);
    };
    useEffect(() => { void run(phoneApi.get); }, []);
    // while a code is showing, refresh so the countdown and "paired!" update
    useEffect(() => {
        if (!v?.pairing)
            return;
        const id = setInterval(() => { phoneApi.get().then(setV).catch(() => { }); }, 3000);
        return () => clearInterval(id);
    }, [v?.pairing?.code]);
    useEffect(() => { if (v?.urls.length && !v.urls.includes(url))
        setUrl(v.urls[0]); }, [v?.urls.join()]);
    useEffect(() => {
        if (!v?.pairing || !url) {
            setQr(null);
            return;
        }
        const link = pairLink(url, v.pairing.code);
        import("qrcode").then((q) => q.default.toDataURL(link, { margin: 1, width: 220 })).then(setQr).catch(() => setQr(null));
    }, [v?.pairing?.code, url]);
    if (!v)
        return _jsx("p", { className: "hint", children: error ?? "loading…" });
    return (_jsxs("div", { className: "phone-panel", children: [_jsx("p", { className: "hint", children: "Text your companion from your phone when you're away from the PC. Your phone has to be on the same Wi-Fi as this PC, and NAMI has to be open here." }), _jsxs("label", { className: "check", children: [_jsx("input", { type: "checkbox", checked: v.enabled, disabled: busy, onChange: (e) => void run(() => phoneApi.enable(e.target.checked)) }), "Let my phone connect (home network only)"] }), v.error && _jsx("p", { className: "hint error", children: v.error }), v.enabled && v.running && (_jsxs(_Fragment, { children: [_jsxs("p", { className: "hint", children: ["Phone page: ", v.urls.length ? _jsx("code", { children: url }) : "couldn't find this PC's home-network address"] }), v.urls.length > 1 && (_jsx("select", { value: url, onChange: (e) => setUrl(e.target.value), children: v.urls.map((u) => _jsx("option", { value: u, children: u }, u)) })), v.pairing ? (_jsxs("div", { className: "pair-box", children: [qr && _jsx("img", { src: qr, alt: "QR code to open the phone page and pair", width: 220, height: 220 }), _jsx("p", { children: "Scan with your phone's camera, or open the address above and type:" }), _jsx("p", { className: "pair-code", children: v.pairing.code }), _jsxs("p", { className: "hint", children: ["Works once, for ", Math.max(0, Math.ceil(v.pairing.expires_in / 60)), " more min."] }), _jsx("button", { className: "pill-btn ghost small", onClick: () => void run(phoneApi.cancel), children: "cancel" })] })) : (_jsx("button", { className: "pill-btn", disabled: busy, onClick: () => void run(phoneApi.pair), children: "pair a phone" })), _jsxs("p", { className: "hint", children: ["The first time, Windows may ask whether Python can use the network: allow ", _jsx("b", { children: "Private networks" }), " only."] })] })), _jsx("h3", { children: "Paired phones" }), v.devices.length === 0 ? _jsx("p", { className: "hint", children: "None yet." }) : (_jsx("ul", { className: "turns", children: v.devices.map((d) => (_jsxs("li", { children: [_jsxs("span", { children: ["\uD83D\uDCF1 ", d.name, " \u00B7 last seen ", ago(d.last_seen)] }), _jsx("button", { className: "pill-btn danger small", onClick: () => void run(() => phoneApi.remove(d.id)), children: "remove" })] }, d.id))) })), _jsx("p", { className: "hint", children: "Removing a phone signs it out at once. Texts are saved on this PC like your other chats (\uD83E\uDDE0 memory panel). The phone link is plain HTTP on your Wi-Fi; for encryption or use away from home, see docs/PHONE.md (Tailscale)." }), error && _jsx("p", { className: "hint error", children: error })] }));
}
