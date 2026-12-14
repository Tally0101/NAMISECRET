import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// The phone page (feature 20): pair once, then text your companion. Served only by the
// home-network phone server; it never sees the PC's main API.
import { useEffect, useRef, useState } from "react";
import { EMOTION_EMOJI, getToken, guessDeviceName, pairCodeFromHash, phone, PhoneError, setToken, } from "./client";
export function PhoneApp() {
    const [me, setMe] = useState(null);
    const [checking, setChecking] = useState(true);
    const [error, setError] = useState(null);
    useEffect(() => {
        if (!getToken()) {
            setChecking(false);
            return;
        }
        phone.me().then(setMe).catch((e) => {
            if (e.status === 401)
                setToken(null);
            else
                setError(e.message);
        }).finally(() => setChecking(false));
    }, []);
    if (checking)
        return _jsx("div", { className: "ph-center", children: _jsx("div", { className: "ph-spinner", "aria-label": "loading" }) });
    if (!me)
        return _jsx(Pair, { onPaired: setMe, startError: error });
    return _jsx(Chat, { me: me, onSignedOut: () => { setToken(null); setMe(null); } });
}
function Pair(props) {
    const fromLink = pairCodeFromHash(window.location.hash);
    const [code, setCode] = useState(fromLink ?? "");
    const [name, setName] = useState(guessDeviceName(navigator.userAgent));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(props.startError);
    const pair = async () => {
        setBusy(true);
        setError(null);
        try {
            const r = await phone.pair(code, name);
            setToken(r.token);
            history.replaceState(null, "", "/"); // drop the used code from the address bar
            props.onPaired({ device: r.device, companion: r.companion });
        }
        catch (e) {
            setError(e.message);
        }
        setBusy(false);
    };
    return (_jsxs("main", { className: "ph-pair", children: [_jsxs("div", { className: "ph-logo", children: ["NAMI ", _jsx("span", { children: "\u2726" })] }), _jsx("h1", { children: "Connect this phone" }), _jsxs("p", { children: ["On your PC, open NAMI, press ", _jsx("b", { children: "\uD83D\uDCF1" }), " and then ", _jsx("b", { children: "pair a phone" }), ". ", fromLink ? "The code from the QR code is filled in." : "Type the 6-digit code it shows."] }), _jsxs("form", { onSubmit: (e) => { e.preventDefault(); void pair(); }, children: [_jsxs("label", { children: ["Code", _jsx("input", { inputMode: "numeric", autoComplete: "one-time-code", pattern: "\\d{6}", maxLength: 6, value: code, onChange: (e) => setCode(e.target.value.replace(/\D/g, "")), placeholder: "123456" })] }), _jsxs("label", { children: ["This phone's name", _jsx("input", { value: name, maxLength: 40, onChange: (e) => setName(e.target.value) })] }), _jsx("button", { type: "submit", disabled: busy || code.length !== 6, children: busy ? "connecting…" : "connect" })] }), error && _jsx("p", { className: "ph-error", children: error }), _jsx("p", { className: "ph-small", children: "Only phones on your home Wi-Fi can open this page. You can remove this phone from the PC at any time." })] }));
}
function Chat(props) {
    const { companion } = props.me;
    const [turns, setTurns] = useState([]);
    const [text, setText] = useState("");
    const [typing, setTyping] = useState(false);
    const [mood, setMood] = useState(null);
    const [error, setError] = useState(null);
    const [menu, setMenu] = useState(false);
    const end = useRef(null);
    const handle = (e) => {
        if (e instanceof PhoneError && e.status === 401) {
            props.onSignedOut();
            return;
        }
        setError(e.message);
    };
    useEffect(() => { phone.history().then((r) => setTurns(r.turns)).catch(handle); }, []);
    useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [turns, typing]);
    const send = async (t) => {
        const msg = t.trim();
        if (!msg || typing)
            return;
        setText("");
        setError(null);
        const mine = { role: "user", text: msg, at: Date.now() / 1000, pending: true };
        setTurns((ts) => [...ts, mine]);
        setTyping(true);
        try {
            const r = await phone.chat(msg);
            setMood(r.emotion);
            setTurns((ts) => [...ts.map((x) => (x === mine ? { ...x, pending: false } : x)),
                { role: "assistant", text: r.reply, at: r.at }]);
        }
        catch (e) {
            setTurns((ts) => ts.map((x) => (x === mine ? { ...x, pending: false, failed: true } : x)));
            handle(e);
        }
        setTyping(false);
    };
    const signOut = async () => {
        try {
            await phone.unpair();
        }
        catch { /* removed already */ }
        props.onSignedOut();
    };
    return (_jsxs("div", { className: "ph-chat", children: [_jsxs("header", { className: "ph-top", children: [_jsxs("div", { className: "ph-avatar", "aria-hidden": true, children: [companion.name.slice(0, 1).toUpperCase(), _jsx("span", { className: "ph-mood", children: mood ? EMOTION_EMOJI[mood] ?? "" : "" })] }), _jsxs("div", { className: "ph-who", children: [_jsx("b", { children: companion.name }), _jsx("span", { children: typing ? "typing…" : companion.tagline || "on your PC" })] }), _jsx("button", { className: "ph-menu-btn", "aria-label": "Menu", onClick: () => setMenu((m) => !m), children: "\u22EF" }), menu && (_jsxs("div", { className: "ph-menu", children: [_jsxs("p", { children: ["Paired as ", props.me.device.name] }), _jsx("button", { onClick: () => void signOut(), children: "Disconnect this phone" })] }))] }), _jsxs("div", { className: "ph-log", children: [turns.length === 0 && _jsxs("p", { className: "ph-empty", children: ["Say hi to ", companion.name, "! They'll remember this when you're back at the PC."] }), turns.map((t, i) => (_jsxs("div", { className: `ph-bubble ${t.role} ${t.pending ? "pending" : ""} ${t.failed ? "failed" : ""}`, children: [t.text, t.failed && _jsx("button", { className: "ph-retry", onClick: () => void send(t.text), children: "not sent \u00B7 retry" })] }, i))), typing && _jsxs("div", { className: "ph-bubble assistant ph-dots", children: [_jsx("i", {}), _jsx("i", {}), _jsx("i", {})] }), _jsx("div", { ref: end })] }), error && _jsx("p", { className: "ph-error ph-error-bar", onClick: () => setError(null), children: error }), _jsxs("form", { className: "ph-input", onSubmit: (e) => { e.preventDefault(); void send(text); }, children: [_jsx("input", { value: text, onChange: (e) => setText(e.target.value), placeholder: `text ${companion.name}…`, maxLength: 2000, enterKeyHint: "send", autoComplete: "off" }), _jsx("button", { type: "submit", disabled: !text.trim() || typing, "aria-label": "Send", children: "\u27A4" })] })] }));
}
