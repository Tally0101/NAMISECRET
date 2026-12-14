import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 👗 → 🧰 Share: Creator Workshop, first version (idea 10). Make a .namipack of your outfits,
 * moves, room layouts, room models and companions, or open one a friend sent you. Every pack is
 * checked (file safety + each model's own licence) before anything is installed. Local only:
 * no uploads, no gallery, no payments (design for later: docs/WORKSHOP.md).
 */
import { useCallback, useEffect, useState } from "react";
import { exportBlocker, exportItems, PACK_TYPES, TYPE_LABEL, workshopApi, } from "../lib/workshop";
const CREATOR_KEY = "nami.workshopCreator";
export function WorkshopTab() {
    const [status, setStatus] = useState(null);
    const [err, setErr] = useState("");
    const refresh = useCallback(() => {
        workshopApi.status().then((s) => { setStatus(s); setErr(""); }).catch((e) => setErr(e.message));
    }, []);
    useEffect(refresh, [refresh]);
    return (_jsxs("div", { children: [_jsxs("p", { className: "hint", children: ["Share what you made as one ", _jsx("code", { children: ".namipack" }), " file, or open a pack a friend sent you. NAMI checks every file and every model's licence first. Models that are personal-use only (most VRoid Hub or BOOTH downloads) can never go in a pack."] }), err && _jsx("p", { className: "hint warn", children: err }), _jsx(ImportPack, { onDone: refresh }), status && _jsx(ExportPack, { status: status }), status && status.installed.length > 0 && _jsx(Installed, { status: status, onChange: refresh })] }));
}
function ExportPack({ status }) {
    const [ticked, setTicked] = useState(new Set());
    const [withModel, setWithModel] = useState(new Set());
    const [form, setForm] = useState(() => ({
        title: "", description: "", licence: "CC-BY-4.0", made_by_me: false,
        creator: (() => { try {
            return localStorage.getItem(CREATOR_KEY) ?? "";
        }
        catch {
            return "";
        } })(),
    }));
    const [msg, setMsg] = useState("");
    const [busy, setBusy] = useState(false);
    const toggle = (set, key, on) => { const n = new Set(set); if (on)
        n.add(key);
    else
        n.delete(key); return n; };
    const blocker = exportBlocker(form, ticked.size);
    const make = async () => {
        setBusy(true);
        setMsg("");
        try {
            try {
                localStorage.setItem(CREATOR_KEY, form.creator);
            }
            catch { /* private mode */ }
            const name = await workshopApi.exportPack(form, exportItems(ticked, withModel));
            setMsg(`Saved ${name} to your downloads. Send it to a friend; they open it here in 🧰 Share.`);
        }
        catch (e) {
            setMsg(e.message);
        }
        setBusy(false);
    };
    const any = PACK_TYPES.some((t) => status.shareable[t].length);
    return (_jsxs("section", { children: [_jsx("h3", { children: "Make a pack" }), !any && _jsx("p", { className: "hint", children: "Nothing to share yet: decorate a room, make a companion, or add outfit (.vrm) and move (.vrma) files you made." }), PACK_TYPES.map((t) => status.shareable[t].length > 0 && (_jsxs("div", { className: "workshop-list", children: [_jsx("b", { children: TYPE_LABEL[t] }), status.shareable[t].map((s) => {
                        const key = `${t}:${s.ref}`;
                        return (_jsxs("div", { className: `workshop-item ${s.ok ? "" : "bad"}`, children: [_jsxs("label", { title: s.why ?? "", children: [_jsx("input", { type: "checkbox", disabled: !s.ok, checked: ticked.has(key), onChange: (e) => setTicked(toggle(ticked, key, e.target.checked)) }), s.name ?? s.ref, s.pieces != null && _jsxs("small", { children: [" (", s.pieces, " pieces)"] }), !s.ok && _jsxs("small", { children: [" \u00B7 can't share: ", s.why] })] }), t === "companion" && ticked.has(key) && (_jsxs("label", { title: s.avatar_ok ? "" : "No model, or its licence doesn't allow sharing. The profile is shared without it.", children: [_jsx("input", { type: "checkbox", disabled: !s.avatar_ok, checked: withModel.has(s.ref), onChange: (e) => setWithModel(toggle(withModel, s.ref, e.target.checked)) }), _jsxs("small", { children: ["include their model ", s.avatar_ok ? "" : "(not allowed by its licence)"] })] }))] }, key));
                    })] }, t))), any && (_jsxs("div", { className: "workshop-form", children: [_jsx("input", { placeholder: "Pack title", maxLength: 80, value: form.title, onChange: (e) => setForm({ ...form, title: e.target.value }) }), _jsx("input", { placeholder: "Your creator name", maxLength: 60, value: form.creator, onChange: (e) => setForm({ ...form, creator: e.target.value }) }), _jsx("textarea", { placeholder: "What's in it (optional)", maxLength: 600, rows: 2, value: form.description, onChange: (e) => setForm({ ...form, description: e.target.value }) }), _jsxs("label", { children: ["Licence for your pack", " ", _jsx("select", { value: form.licence, onChange: (e) => setForm({ ...form, licence: e.target.value }), children: Object.entries(status.shareable.licences).map(([id, label]) => _jsx("option", { value: id, children: label }, id)) })] }), _jsxs("label", { className: "check", children: [_jsx("input", { type: "checkbox", checked: form.made_by_me, onChange: (e) => setForm({ ...form, made_by_me: e.target.checked }) }), "I made everything in this pack (or have the rights to share it)"] }), _jsx("button", { className: "pill-btn", disabled: busy || !!blocker, title: blocker ?? "", onClick: () => void make(), children: busy ? "making…" : "make pack" }), blocker && _jsx("p", { className: "hint", children: blocker })] })), msg && _jsx("p", { className: "hint", children: msg })] }));
}
function ImportPack({ onDone }) {
    const [report, setReport] = useState(null);
    const [pick, setPick] = useState(new Set());
    const [replace, setReplace] = useState(false);
    const [result, setResult] = useState(null);
    const [msg, setMsg] = useState("");
    const [busy, setBusy] = useState(false);
    const open = async (f) => {
        if (!f)
            return;
        setBusy(true);
        setMsg("");
        setReport(null);
        setResult(null);
        try {
            const r = await workshopApi.inspect(f);
            setReport(r);
            setPick(new Set(r.items.map((it, i) => (it.ok ? i : -1)).filter((i) => i >= 0)));
        }
        catch (e) {
            setMsg(`Not installed: ${e.message}`);
        }
        setBusy(false);
    };
    const install = async () => {
        if (!report)
            return;
        setBusy(true);
        try {
            const r = await workshopApi.install(report.token, [...pick], replace);
            setResult(r);
            setReport(null);
            onDone();
        }
        catch (e) {
            setMsg(e.message);
        }
        setBusy(false);
    };
    return (_jsxs("section", { children: [_jsx("h3", { children: "Open a pack" }), _jsx("input", { type: "file", accept: ".namipack,application/zip", disabled: busy, onChange: (e) => { void open(e.target.files?.[0]); e.target.value = ""; } }), msg && _jsx("p", { className: "hint warn", children: msg }), report && (_jsxs("div", { className: "workshop-list", children: [_jsxs("p", { children: [_jsx("b", { children: report.title }), " by ", report.creator, " \u00B7 ", _jsx("small", { children: report.licence.label })] }), report.description && _jsx("p", { className: "hint", children: report.description }), report.items.map((it, i) => (_jsxs("div", { className: `workshop-item ${it.ok ? "" : "bad"}`, children: [_jsxs("label", { children: [_jsx("input", { type: "checkbox", disabled: !it.ok, checked: pick.has(i), onChange: (e) => { const n = new Set(pick); if (e.target.checked)
                                            n.add(i);
                                        else
                                            n.delete(i); setPick(n); } }), TYPE_LABEL[it.type], ": ", it.name, it.room ? _jsxs("small", { children: [" (room ", it.room, ", ", it.pieces, " pieces)"] }) : null] }), it.problems.map((p, j) => _jsxs("p", { className: "hint warn", children: ["\u2715 ", p] }, j)), it.warnings?.map((w, j) => _jsxs("p", { className: "hint", children: ["\u2022 ", w] }, j)), it.model_licence?.author && _jsxs("p", { className: "hint", children: ["Model by ", it.model_licence.author] })] }, i))), _jsxs("label", { className: "check", children: [_jsx("input", { type: "checkbox", checked: replace, onChange: (e) => setReplace(e.target.checked) }), "Replace moves or room layouts I already have"] }), _jsxs("button", { className: "pill-btn", disabled: busy || !pick.size, onClick: () => void install(), children: ["install ", pick.size, " item", pick.size === 1 ? "" : "s"] }), _jsx("p", { className: "hint", children: "Nothing is installed until you press install. Remove a pack any time below." })] })), result && (_jsxs("div", { className: "workshop-list", children: [_jsxs("p", { children: ["Installed ", result.installed.length, " item", result.installed.length === 1 ? "" : "s", ". Credit: ", result.credit] }), result.skipped.map((s) => _jsxs("p", { className: "hint warn", children: ["Skipped ", s.name ?? `item ${s.index + 1}`, ": ", s.why] }, s.index)), _jsx("p", { className: "hint", children: "New moves and rooms show up after you reload NAMI (Ctrl+R). Outfits are in \uD83D\uDC57 Outfits; companions in \uD83D\uDC64." })] }))] }));
}
function Installed({ status, onChange }) {
    const [msg, setMsg] = useState("");
    const remove = async (id) => {
        try {
            await workshopApi.remove(id);
            onChange();
        }
        catch (e) {
            setMsg(e.message);
        }
    };
    return (_jsxs("section", { children: [_jsx("h3", { children: "Installed packs" }), status.installed.map((p) => (_jsxs("div", { className: "workshop-item", children: [_jsx("b", { children: p.title }), " by ", p.creator, " ", _jsxs("small", { children: ["(", p.licence, ", ", p.items.length, " items)"] }), " ", _jsx("button", { className: "pill-btn small ghost", onClick: () => void remove(p.id), title: "Deletes exactly the files and companions this pack added", children: "remove" })] }, p.id))), _jsx("p", { className: "hint", children: "Credit the creators when you show their things in public (most pack licences ask for it)." }), msg && _jsx("p", { className: "hint warn", children: msg })] }));
}
