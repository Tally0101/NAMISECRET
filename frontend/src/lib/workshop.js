/**
 * Creator Workshop (idea 10), first version: share outfits, rooms, moves and companions as
 * .namipack files. Backend: backend/nami/workshop.py (all safety and licence checks are there).
 */
import { ApiError, BASE, call, post } from "./api";
export const PACK_TYPES = ["outfit", "move", "room_layout", "room_model", "companion"];
export const TYPE_LABEL = {
    outfit: "👗 Outfits", move: "💃 Moves", room_layout: "🛋 Room layouts", room_model: "🏠 Room models", companion: "👤 Companions",
};
/** "type:ref" keys of ticked items (+ companions whose model goes along) -> the export body's items. */
export function exportItems(ticked, withModel) {
    return [...ticked].map((key) => {
        const i = key.indexOf(":");
        const type = key.slice(0, i);
        const ref = key.slice(i + 1);
        return type === "companion" ? { type, ref, with_avatar: withModel.has(ref) } : { type, ref };
    });
}
/** Why the "make pack" button is off (null = ready). */
export function exportBlocker(form, count) {
    if (!count)
        return "Tick at least one thing to share.";
    if (!form.title.trim())
        return "Give the pack a title.";
    if (!form.creator.trim())
        return "Add your creator name.";
    if (!form.made_by_me)
        return "Tick “I made this” first.";
    return null;
}
export const workshopApi = {
    status: () => call("/api/workshop"),
    inspect: (file) => call("/api/workshop/inspect", {
        method: "POST", body: file, headers: { "content-type": "application/octet-stream" },
    }),
    install: (token, items, replace) => post("/api/workshop/install", { token, items, replace }),
    remove: (id) => call(`/api/workshop/installed/${id}`, { method: "DELETE" }),
    /** Builds the pack and saves it through the browser's download. */
    exportPack: async (form, items) => {
        const body = { title: form.title, creator: form.creator, description: form.description,
            licence: { id: form.licence }, made_by_me: form.made_by_me, items };
        let res;
        try {
            res = await fetch(BASE + "/api/workshop/export", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        }
        catch {
            throw new ApiError(0, "Can't reach the NAMI backend. Is it running?", true);
        }
        if (!res.ok) {
            let msg = res.statusText;
            try {
                const j = await res.json();
                msg = j.detail?.message ?? msg;
            }
            catch { /* not JSON */ }
            throw new ApiError(res.status, msg);
        }
        const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "pack.namipack";
        const url = URL.createObjectURL(await res.blob());
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        return name;
    },
};
