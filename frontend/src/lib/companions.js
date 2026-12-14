// Character creator (feature 19): API calls and small pure helpers for the companion form.
import { ApiError, BASE, call, post } from "./api";
/** Picking a personality type moves the sliders to its preset (they stay editable). */
export function applyArchetype(form, key, types) {
    const preset = types[key]?.sliders ?? {};
    return { ...form, archetype: key, sliders: { ...form.sliders, ...preset } };
}
export const BUILTIN_ID = "nami";
export function blankCompanion(sliderKeys) {
    return {
        name: "", pronouns: "she/her", tagline: "", interests: [], speaking_style: "",
        sliders: Object.fromEntries(sliderKeys.map((k) => [k, 50])),
        relationship: "friend", archetype: "none", voice: "browser", realtime_voice: "marin",
        based_on_real_person: false, real_person_consent: false,
    };
}
/** Words for a slider value, matching how the backend describes it to the model. */
export function sliderWords(value, [lo, hi]) {
    if (value <= 15)
        return `very ${lo}`;
    if (value <= 35)
        return `fairly ${lo}`;
    if (value < 65)
        return `between ${lo} and ${hi}`;
    if (value < 85)
        return `fairly ${hi}`;
    return `very ${hi}`;
}
/** "rhythm games, tea,  , Tea" -> ["rhythm games", "tea"] (max 12, 40 chars each). */
export function parseInterests(text) {
    const out = [];
    for (const raw of text.split(/[,\n]/)) {
        const v = raw.trim().slice(0, 40);
        if (v && !out.some((o) => o.toLowerCase() === v.toLowerCase()))
            out.push(v);
    }
    return out.slice(0, 12);
}
export function formOf(c) {
    const { id: _i, avatar: _a, avatar_license: _l, has_avatar: _h, created_at: _c, updated_at: _u, ...form } = c;
    return form;
}
export const companionAvatarUrl = (id, stamp = 0) => `${BASE}/api/companions/${id}/avatar.vrm?v=${stamp}`;
export const companionsApi = {
    list: () => call("/api/companions"),
    create: (f) => post("/api/companions", f),
    update: (id, f) => call(`/api/companions/${id}`, { method: "PUT", body: JSON.stringify(f) }),
    remove: (id) => call(`/api/companions/${id}`, { method: "DELETE" }),
    activate: (id) => post("/api/companions/active", { id }),
    removeAvatar: (id) => call(`/api/companions/${id}/avatar`, { method: "DELETE" }),
    libraryAvatar: (id, file) => post(`/api/companions/${id}/avatar/library`, { file }),
    importFile: (data) => post("/api/companions/import", data),
    exportUrl: (id) => `${BASE}/api/companions/${id}/export`,
    /** Upload a .vrm. A licence that limits who may use it comes back as `needsConfirm`. */
    uploadAvatar: async (id, file, confirm = false) => {
        let res;
        try {
            res = await fetch(`${BASE}/api/companions/${id}/avatar${confirm ? "?confirm=true" : ""}`, {
                method: "POST", body: file, headers: { "content-type": "application/octet-stream" },
            });
        }
        catch {
            throw new ApiError(0, "Can't reach the NAMI backend. Is it running?", true);
        }
        const body = await res.json().catch(() => ({}));
        if (res.status === 409 && body?.detail?.license)
            return { license: body.detail.license, needsConfirm: true };
        if (!res.ok)
            throw new ApiError(res.status, body?.detail?.message ?? res.statusText);
        return { companion: body.companion, license: body.license, needsConfirm: false };
    },
};
