import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Offline mode (Settings): Nami's brain runs on this PC with Ollama. No key, no internet, no cost.
// Speed depends on the PC, so this panel measures it ("Test speed") instead of promising anything.
import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
export function offlineSummary(s) {
    if (!s)
        return "checking…";
    if (!s.running)
        return "Ollama isn't running on this PC.";
    if (!s.has_model)
        return `Ollama is running. ${s.model} isn't downloaded yet.`;
    return s.active ? `Nami is thinking on this PC with ${s.model}.` : `Ready: ${s.model} is downloaded.`;
}
export function pullPercent(p) {
    return p && p.total > 0 ? Math.min(100, Math.round((p.done / p.total) * 100)) : null;
}
export function OfflinePanel(props) {
    const [st, setSt] = useState(null);
    const [model, setModel] = useState("");
    const [busy, setBusy] = useState("");
    const [error, setError] = useState(null);
    const load = useCallback(async () => {
        try {
            const s = await api.local();
            setSt(s);
            setModel((m) => m || s.model);
        }
        catch (e) {
            setError(e.message);
        }
    }, []);
    useEffect(() => { void load(); }, [load]);
    const pulling = st && Object.values(st.pulls).some((p) => p.state === "downloading");
    useEffect(() => {
        if (!pulling)
            return;
        const id = setInterval(() => void load(), 1500);
        return () => clearInterval(id);
    }, [pulling, load]);
    const choices = st ? [...new Set([...st.suggested.map((m) => m.id), ...st.models, st.model])] : [];
    const label = (id) => st?.suggested.find((m) => m.id === id)?.label;
    const pull = st?.pulls[model];
    const downloaded = !!st && (st.models.includes(model) || st.models.includes(`${model}:latest`));
    const use = async () => {
        setBusy("use");
        setError(null);
        try {
            setSt(await api.useLocal(model, true));
            props.onChanged();
        }
        catch (e) {
            setError(e.message);
        }
        setBusy("");
    };
    const download = async () => {
        setError(null);
        try {
            await api.pullLocal(model);
            await load();
        }
        catch (e) {
            setError(e.message);
        }
    };
    const bench = async () => {
        setBusy("bench");
        setError(null);
        try {
            await api.benchLocal();
            await load();
        }
        catch (e) {
            setError(e.message);
        }
        setBusy("");
    };
    const b = st?.bench;
    return (_jsxs("div", { className: "offline", children: [_jsxs("p", { className: "hint", children: [offlineSummary(st), " Offline mode needs no key and nothing leaves this PC. Free voice calls work offline too."] }), st && !st.running && (_jsxs("p", { className: "hint", children: ["Install Ollama from ", _jsx("a", { href: "https://ollama.com/download", target: "_blank", rel: "noreferrer", children: "ollama.com/download" }), ", open it once, then press ", _jsx("b", { children: "check again" }), "."] })), _jsxs("label", { children: ["Model", _jsx("select", { value: model, onChange: (e) => setModel(e.target.value), children: choices.map((id) => _jsxs("option", { value: id, children: [id, label(id) ? ` · ${label(id)}` : "", st?.models.includes(id) ? " ✓" : ""] }, id)) })] }), _jsxs("div", { className: "row", children: [st?.running && !downloaded && pull?.state !== "downloading" && (_jsx("button", { className: "pill-btn small", onClick: () => void download(), children: "download" })), pull?.state === "downloading" && _jsxs("span", { className: "hint", children: ["downloading\u2026 ", pullPercent(pull) ?? 0, "% (", pull.status, ")"] }), pull?.state === "failed" && _jsx("span", { className: "hint error", children: pull.error }), _jsx("button", { className: "pill-btn small", disabled: !st?.running || !downloaded || busy !== "", onClick: () => void use(), children: st?.active && st.model === model ? "in use ✓" : busy === "use" ? "switching…" : "use offline brain" }), _jsx("button", { className: "pill-btn ghost small", disabled: !st?.running || !downloaded || busy !== "", onClick: () => void bench(), children: busy === "bench" ? "testing… (the first reply loads the model)" : "test speed" }), _jsx("button", { className: "pill-btn ghost small", onClick: () => void load(), children: "check again" })] }), b && (_jsxs("p", { className: `hint ${b.advice.verdict === "slow" ? "error" : ""}`, children: ["Measured on this PC with ", b.model, ": a reply took ", (b.warm.total_ms / 1000).toFixed(1), " s (", b.warm.tokens_per_s, " tokens/s, reading her prompt ", (b.warm.prompt_ms / 1000).toFixed(1), " s). First reply incl. loading: ", (b.first.total_ms / 1000).toFixed(1), " s. ", b.advice.message] })), error && _jsx("p", { className: "hint error", children: error })] }));
}
