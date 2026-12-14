/** Backend calls for photo mode and the Discord status (backend/nami/play/share_routes.py). */

async function j<T>(r: Response): Promise<T> {
  if (!r.ok) {
    let msg = `${r.status}`;
    try { msg = (await r.json()).detail ?? msg; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
}
const post = <T>(url: string, body?: unknown) => fetch(url, {
  method: "POST", headers: body === undefined ? {} : { "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
}).then((r) => j<T>(r));

export interface PhotoInfo { file: string; bytes: number; at: number }
export interface PhotoList { folder: string; wallpaper: boolean; site_url: string | null; photos: PhotoInfo[] }
export interface SavedPhoto { file: string; folder: string; width: number; height: number; format: string;
  unlocked: { id: string; title: string; icon: string; reward?: string | null }[] }
export type PresenceActivity = "hangout" | "minecraft" | "rally" | "console" | "game" | "watch" | "minigame" | "study" | "music" | "call" | "photo";
export interface PresenceStatus {
  enabled: boolean; show_game: boolean; app_id_set: boolean; connected: boolean; site_url_set: boolean;
  showing: { details: string; state: string } | null; problem: string | null;
}

let siteCache: Promise<string | null> | null = null;

export const photoApi = {
  list: () => fetch("/api/photos").then((r) => j<PhotoList>(r)),
  save: (png: Blob, format: string) => fetch(`/api/photos?format=${encodeURIComponent(format)}`, {
    method: "POST", headers: { "Content-Type": "image/png" }, body: png,
  }).then((r) => j<SavedPhoto>(r)),
  fileUrl: (name: string) => `/api/photos/file/${encodeURIComponent(name)}`,
  remove: (name: string) => fetch(`/api/photos/file/${encodeURIComponent(name)}`, { method: "DELETE" }).then((r) => j<{ deleted: string }>(r)),
  wallpaper: (name: string) => post<{ ok: boolean }>(`/api/photos/file/${encodeURIComponent(name)}/wallpaper`),
  openFolder: () => post<{ opened: boolean; folder: string }>("/api/photos/open-folder"),
  /** The NAMI website for share links (NAMI_SITE_URL), fetched once. */
  site: () => (siteCache ??= photoApi.list().then((l) => l.site_url ?? null).catch(() => { siteCache = null; return null; })),
  presence: () => fetch("/api/presence").then((r) => j<PresenceStatus>(r)),
  setPresence: (activity: PresenceActivity, title?: string | null, minigame?: string | null) =>
    post<PresenceStatus>("/api/presence", { activity, title: title ?? null, minigame: minigame ?? null }),
  presenceSettings: (s: { enabled?: boolean; show_game?: boolean }) => post<PresenceStatus>("/api/presence/settings", s),
};
