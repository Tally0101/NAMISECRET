/** Backend calls for photo mode and the Discord status (backend/nami/play/share_routes.py). */
async function j(r) {
    if (!r.ok) {
        let msg = `${r.status}`;
        try {
            msg = (await r.json()).detail ?? msg;
        }
        catch { /* not JSON */ }
        throw new Error(msg);
    }
    return r.json();
}
const post = (url, body) => fetch(url, {
    method: "POST", headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
}).then((r) => j(r));
let siteCache = null;
export const photoApi = {
    list: () => fetch("/api/photos").then((r) => j(r)),
    save: (png, format) => fetch(`/api/photos?format=${encodeURIComponent(format)}`, {
        method: "POST", headers: { "Content-Type": "image/png" }, body: png,
    }).then((r) => j(r)),
    fileUrl: (name) => `/api/photos/file/${encodeURIComponent(name)}`,
    remove: (name) => fetch(`/api/photos/file/${encodeURIComponent(name)}`, { method: "DELETE" }).then((r) => j(r)),
    wallpaper: (name) => post(`/api/photos/file/${encodeURIComponent(name)}/wallpaper`),
    openFolder: () => post("/api/photos/open-folder"),
    /** The NAMI website for share links (NAMI_SITE_URL), fetched once. */
    site: () => (siteCache ??= photoApi.list().then((l) => l.site_url ?? null).catch(() => { siteCache = null; return null; })),
    presence: () => fetch("/api/presence").then((r) => j(r)),
    setPresence: (activity, title, minigame) => post("/api/presence", { activity, title: title ?? null, minigame: minigame ?? null }),
    presenceSettings: (s) => post("/api/presence/settings", s),
};
