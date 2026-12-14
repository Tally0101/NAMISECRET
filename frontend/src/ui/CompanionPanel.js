import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
// Character creator (feature 19): make your own companion, pick who's active.
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { BUILTIN_ID, applyArchetype, blankCompanion, companionsApi, formOf, parseInterests, sliderWords, } from "../lib/companions";
const RELATIONSHIP_LABEL = {
    friend: "Close friend", partner: "Partner (romantic, adults)", gaming_buddy: "Gaming buddy", rival: "Friendly rival",
};
export function CompanionPanel(props) {
    const [list, setList] = useState(null);
    const [editing, setEditing] = useState(null);
    const [error, setError] = useState(null);
    const reload = async () => {
        try {
            setList(await companionsApi.list());
            setError(null);
        }
        catch (e) {
            setError(e.message);
        }
    };
    useEffect(() => { void reload(); }, []);
    const activate = async (id) => {
        try {
            await companionsApi.activate(id);
            const l = await companionsApi.list();
            setList(l);
            props.onActivated(l.companions.find((c) => c.id === l.active) ?? null);
        }
        catch (e) {
            setError(e.message);
        }
    };
    const importFile = async (file) => {
        try {
            const data = JSON.parse(await file.text());
            await companionsApi.importFile(data);
            await reload();
        }
        catch (e) {
            setError(e instanceof SyntaxError ? "That file isn't a NAMI companion." : e.message);
        }
    };
    if (!list)
        return _jsx("p", { className: "hint", children: error ?? "loading…" });
    if (editing) {
        return (_jsx(CompanionEditor, { list: list, companion: editing === "new" ? null : editing, onDone: async (saved) => {
                await reload();
                setEditing(saved ?? null);
                if (saved && saved.id === list.active)
                    props.onActivated(saved);
            }, onClose: () => { setEditing(null); void reload(); }, onDeleted: async (wasActive) => {
                setEditing(null);
                await reload();
                if (wasActive)
                    props.onActivated(null);
            }, isActive: editing !== "new" && editing.id === list.active }));
    }
    const row = (id, name, sub, c) => (_jsxs("li", { className: `companion-row ${list.active === id ? "active" : ""}`, children: [_jsx("div", { className: "companion-face", "aria-hidden": true, children: name.slice(0, 1).toUpperCase() }), _jsxs("div", { className: "companion-text", children: [_jsx("b", { children: name }), list.active === id && _jsx("span", { className: "tag-on", children: "active" }), _jsx("span", { className: "hint", children: sub })] }), list.active !== id && _jsx("button", { className: "pill-btn small", onClick: () => void activate(id), children: "use" }), c && _jsx("button", { className: "pill-btn ghost small", onClick: () => setEditing(c), children: "edit" })] }, id));
    return (_jsxs("div", { className: "companions", children: [_jsxs("p", { className: "hint", children: ["Make your own companion: name, personality, voice and look. They keep the same memories of you and the same safety rules as ", list.builtin.name, "."] }), _jsxs("ul", { className: "companion-list", children: [row(BUILTIN_ID, list.builtin.name, "built in (nami_core/)", null), list.companions.map((c) => row(c.id, c.name, c.tagline || RELATIONSHIP_LABEL[c.relationship], c))] }), _jsxs("div", { children: [_jsx("button", { className: "pill-btn", onClick: () => setEditing("new"), disabled: list.companions.length >= 20, children: "+ new companion" }), _jsxs("label", { className: "file-btn pill-btn ghost", children: ["import\u2026", _jsx("input", { type: "file", accept: ".json,application/json", hidden: true, onChange: (e) => e.target.files?.[0] && void importFile(e.target.files[0]) })] })] }), _jsx(DuoPicker, { list: list, duo: props.duo, onDuo: props.onDuo }), error && _jsx("p", { className: "hint error", children: error })] }));
}
/** Duo mode: a second companion in the room. Two at most, to keep frame time low on integrated graphics. */
function DuoPicker(props) {
    const { list, duo } = props;
    const others = [{ id: BUILTIN_ID, name: list.builtin.name }, ...list.companions.map((c) => ({ id: c.id, name: c.name }))]
        .filter((x) => x.id !== list.active);
    const leadName = list.active === BUILTIN_ID ? list.builtin.name : list.companions.find((c) => c.id === list.active)?.name;
    return (_jsxs("section", { className: "duo-picker", children: [_jsx("h3", { children: "Duo mode" }), _jsx("p", { className: "hint", children: "Bring a second companion into the room. You talk to both: whoever you name answers first, the other adds a line. Each uses their own voice; replies use the AI twice per message. Voice calls on OpenAI Realtime stay one-on-one." }), _jsxs("label", { children: ["With ", leadName ?? "your companion", ":", _jsxs("select", { value: duo?.on ? duo.partner_id ?? "" : "", onChange: (e) => props.onDuo(e.target.value || null), disabled: others.length === 0, children: [_jsx("option", { value: "", children: "nobody (solo)" }), others.map((o) => _jsx("option", { value: o.id, children: o.name }, o.id))] })] }), others.length === 0 && _jsx("p", { className: "hint", children: "Make a second companion first (+ new companion)." })] }));
}
function CompanionEditor(props) {
    const { list, companion } = props;
    const [form, setForm] = useState(() => companion ? formOf(companion) : blankCompanion(Object.keys(list.sliders)));
    const [interests, setInterests] = useState(form.interests.join(", "));
    const [voices, setVoices] = useState([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    useEffect(() => { api.ttsVoices().then((r) => setVoices(r.voices)).catch(() => { }); }, []);
    const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
    const save = async () => {
        setBusy(true);
        setError(null);
        const body = { ...form, interests: parseInterests(interests) };
        try {
            const r = companion ? await companionsApi.update(companion.id, body) : await companionsApi.create(body);
            props.onDone(r.companion);
        }
        catch (e) {
            setError(e.message);
        }
        setBusy(false);
    };
    const remove = async () => {
        if (!companion)
            return;
        setBusy(true);
        try {
            await companionsApi.remove(companion.id);
            props.onDeleted(props.isActive);
        }
        catch (e) {
            setError(e.message);
            setBusy(false);
        }
    };
    return (_jsxs("div", { className: "companion-editor", children: [_jsx("button", { className: "pill-btn ghost small back", onClick: props.onClose, children: "\u2190 all companions" }), _jsx("h3", { children: companion ? `Edit ${companion.name}` : "New companion" }), _jsxs("label", { children: ["Name", _jsx("input", { type: "text", value: form.name, maxLength: 32, onChange: (e) => set("name", e.target.value), placeholder: "e.g. Kiri" })] }), _jsxs("label", { children: ["Pronouns", _jsx("select", { value: form.pronouns, onChange: (e) => set("pronouns", e.target.value), children: list.pronouns.map((p) => _jsx("option", { value: p, children: p }, p)) })] }), _jsxs("label", { children: ["In one line, who are they?", _jsx("input", { type: "text", value: form.tagline, maxLength: 160, onChange: (e) => set("tagline", e.target.value), placeholder: "a sleepy witch who loves rhythm games" })] }), _jsxs("label", { children: ["Relationship", _jsx("select", { value: form.relationship, onChange: (e) => set("relationship", e.target.value), children: Object.keys(list.relationships).map((r) => _jsx("option", { value: r, children: RELATIONSHIP_LABEL[r] ?? r }, r)) })] }), _jsx("h3", { children: "Personality" }), list.archetypes && (_jsxs("label", { children: ["Personality type", _jsx("select", { value: form.archetype ?? "none", onChange: (e) => setForm((f) => applyArchetype(f, e.target.value, list.archetypes)), children: Object.entries(list.archetypes).map(([k, a]) => _jsx("option", { value: k, children: a.label }, k)) }), list.archetypes[form.archetype ?? "none"]?.blurb && _jsx("span", { className: "hint", children: list.archetypes[form.archetype ?? "none"].blurb })] })), Object.entries(list.sliders).map(([k, ends]) => (_jsxs("label", { className: "slider", children: [_jsxs("span", { className: "slider-ends", children: [_jsx("span", { children: ends[0] }), _jsx("b", { children: sliderWords(form.sliders[k] ?? 50, ends) }), _jsx("span", { children: ends[1] })] }), _jsx("input", { type: "range", min: 0, max: 100, step: 5, value: form.sliders[k] ?? 50, onChange: (e) => set("sliders", { ...form.sliders, [k]: Number(e.target.value) }) })] }, k))), _jsxs("label", { children: ["Interests (comma separated)", _jsx("input", { type: "text", value: interests, onChange: (e) => setInterests(e.target.value), placeholder: "rhythm games, horror movies, tea" })] }), _jsxs("label", { children: ["How do they talk?", _jsx("textarea", { value: form.speaking_style, maxLength: 400, rows: 3, onChange: (e) => set("speaking_style", e.target.value), placeholder: "lowercase, lots of ~, dry jokes, says 'gg' a lot" })] }), _jsx("h3", { children: "Voice" }), _jsxs("label", { children: ["Text-chat reply voice", _jsxs("select", { value: form.voice, onChange: (e) => set("voice", e.target.value), children: [!voices.some((v) => v.id === form.voice) && _jsx("option", { value: form.voice, children: form.voice }), voices.map((v) => _jsxs("option", { value: v.id, children: [v.name, " (", v.engine, v.installed ? "" : ", download in Settings", ")"] }, v.id))] })] }), _jsxs("label", { children: ["Voice-call voice (OpenAI)", _jsx("select", { value: form.realtime_voice, onChange: (e) => set("realtime_voice", e.target.value), children: list.realtime_voices.map((v) => _jsx("option", { value: v, children: v }, v)) })] }), _jsx("h3", { children: "Real people" }), _jsxs("label", { className: "check", children: [_jsx("input", { type: "checkbox", checked: form.based_on_real_person, onChange: (e) => set("based_on_real_person", e.target.checked) }), " This character is based on a real person"] }), form.based_on_real_person && (_jsxs("label", { className: "check", children: [_jsx("input", { type: "checkbox", checked: form.real_person_consent, onChange: (e) => set("real_person_consent", e.target.checked) }), " They agreed to it"] })), _jsxs("div", { className: "editor-actions", children: [_jsx("button", { className: "pill-btn", disabled: busy || !form.name.trim(), onClick: () => void save(), children: companion ? "save" : "create" }), companion && _jsx("a", { className: "pill-btn ghost", href: companionsApi.exportUrl(companion.id), download: true, children: "share (export)" }), companion && _jsx("button", { className: "pill-btn danger", disabled: busy, onClick: () => void remove(), children: "delete" })] }), error && _jsx("p", { className: "hint error", children: error }), companion ? _jsx(AvatarSection, { companion: companion, onChanged: (c) => props.onDone(c) })
                : _jsx("p", { className: "hint", children: "Create them first, then add a look (a .vrm from VRoid Studio)." })] }));
}
function LicenseBox({ lic }) {
    return (_jsxs("div", { className: "license-box", children: [_jsxs("p", { children: [_jsx("b", { children: lic.title ?? "Untitled model" }), lic.author ? ` by ${lic.author}` : "", " \u00B7 VRM ", lic.vrm_version] }), _jsx("ul", { children: lic.warnings.map((w) => _jsx("li", { children: w }, w)) }), lic.license_url && _jsxs("p", { className: "hint", children: ["Licence: ", lic.license_url] })] }));
}
function AvatarSection(props) {
    const c = props.companion;
    const [library, setLibrary] = useState([]);
    const [pending, setPending] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    useEffect(() => { api.avatars().then((r) => setLibrary(r.avatars)).catch(() => { }); }, []);
    const upload = async (file, confirm = false) => {
        setBusy(true);
        setError(null);
        try {
            const r = await companionsApi.uploadAvatar(c.id, file, confirm);
            if (r.needsConfirm)
                setPending({ file, license: r.license });
            else {
                setPending(null);
                if (r.companion)
                    props.onChanged(r.companion);
            }
        }
        catch (e) {
            setError(e.message);
        }
        setBusy(false);
    };
    const pick = async (name) => {
        setBusy(true);
        setError(null);
        try {
            props.onChanged((await companionsApi.libraryAvatar(c.id, name)).companion);
        }
        catch (e) {
            setError(e.message);
        }
        setBusy(false);
    };
    return (_jsxs("section", { children: [_jsx("h3", { children: "Look" }), _jsx("p", { className: "hint", children: "Make a character in the free VRoid Studio, export it as .vrm, and import it here. NAMI reads the model's licence and tells you what it allows. The file stays on this PC." }), c.has_avatar && c.avatar_license && _jsx(LicenseBox, { lic: c.avatar_license }), pending && (_jsxs("div", { className: "license-box warn", children: [_jsxs("p", { children: [_jsx("b", { children: "Check before importing:" }), " this model's licence limits who may use it."] }), _jsx(LicenseBox, { lic: pending.license }), _jsx("button", { className: "pill-btn small", disabled: busy, onClick: () => void upload(pending.file, true), children: "It's my own model / I have the licence" }), _jsx("button", { className: "pill-btn ghost small", onClick: () => setPending(null), children: "cancel" })] })), _jsxs("label", { className: `file-btn pill-btn ${busy ? "disabled" : ""}`, children: [busy ? "reading…" : "import .vrm…", _jsx("input", { type: "file", accept: ".vrm", hidden: true, disabled: busy, onChange: (e) => e.target.files?.[0] && void upload(e.target.files[0]) })] }), library.length > 0 && (_jsxs("label", { children: ["or use one from assets/avatars", _jsxs("select", { defaultValue: "", onChange: (e) => e.target.value && void pick(e.target.value), children: [_jsx("option", { value: "", children: "choose\u2026" }), library.map((a) => _jsx("option", { value: a, children: a }, a))] })] })), c.has_avatar && _jsx("button", { className: "pill-btn ghost small", onClick: () => void companionsApi.removeAvatar(c.id).then((r) => props.onChanged(r.companion)), children: "remove look" }), error && _jsx("p", { className: "hint error", children: error })] }));
}
