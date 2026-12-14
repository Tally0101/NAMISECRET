import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * Settings → Privacy & help: crash reports and anonymous usage counts (both off by default),
 * "Copy diagnostics" for support, and what NAMI does when someone's in crisis.
 * ConsentChoices is also the last step of the welcome.
 */
import { useEffect, useState } from "react";
import { diagnosticsText, safetyApi } from "./safetyApi";
export function ConsentChoices(props) {
    const [s, setS] = useState(null);
    useEffect(() => { safetyApi.telemetry().then(setS).catch(() => { }); }, []);
    const change = (patch) => safetyApi.setTelemetry(patch).then(setS).catch(() => { });
    return (_jsxs("div", { className: "consent", children: [!props.compact && _jsx("p", { className: "hint", children: "Help make NAMI better? Both are off unless you tick them, and you can change this in \u2699 Settings." }), _jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: s?.crash_reports ?? false, disabled: !s, onChange: (e) => void change({ crash_reports: e.target.checked }) }), "Send crash reports (what broke, never your chats, name or files)"] }), _jsxs("label", { className: "row", children: [_jsx("input", { type: "checkbox", checked: s?.usage_counts ?? false, disabled: !s, onChange: (e) => void change({ usage_counts: e.target.checked }) }), "Send anonymous usage counts (which features get opened, no IDs)"] }), s && !s.crash_available && !s.usage_available && props.compact && (_jsx("p", { className: "hint", children: "This copy of NAMI has nowhere to send them yet, so nothing leaves your PC either way." }))] }));
}
export function PrivacySettings(props) {
    const [copied, setCopied] = useState(null);
    const copy = async () => {
        try {
            const d = await safetyApi.diagnostics();
            const text = diagnosticsText(d, { ...props, gpu: gpuName() });
            await navigator.clipboard.writeText(text);
            setCopied(`Copied ${d.log.length} log lines. Paste them into your message to support.`);
        }
        catch (e) {
            setCopied(`Couldn't copy: ${e.message}`);
        }
    };
    return (_jsxs("section", { className: "privacy-settings", children: [_jsx("h3", { children: "Privacy & help" }), _jsx(ConsentChoices, { compact: true }), _jsx("button", { className: "pill-btn ghost", onClick: () => void copy(), children: "copy diagnostics" }), copied && _jsx("p", { className: "hint", children: copied }), _jsx("p", { className: "hint", children: "Diagnostics are your NAMI version, graphics and the last log lines, with your user folder, e-mails and keys removed. Nothing is sent: you paste it where you want." }), _jsx("h3", { children: "Safety" }), _jsx("p", { className: "hint", children: "Nami is an AI, not a person. If you mention suicide or self-harm, NAMI stops the conversation and shows free helplines (988 in the US, Samaritans 116 123 in the UK). Only a monthly count is kept, never what you said. No detector is perfect: if you're in danger, call your local emergency number." })] }));
}
function gpuName() {
    try {
        const gl = document.createElement("canvas").getContext("webgl");
        const ext = gl?.getExtension("WEBGL_debug_renderer_info");
        return ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)).slice(0, 80) : null;
    }
    catch {
        return null;
    }
}
