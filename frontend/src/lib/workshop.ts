/**
 * Creator Workshop (idea 10), first version: share outfits, rooms, moves and companions as
 * .namipack files. Backend: backend/nami/workshop.py (all safety and licence checks are there).
 */
import { ApiError, BASE, call, post } from "./api";

export type PackType = "outfit" | "move" | "room_layout" | "room_model" | "companion";
export const PACK_TYPES: PackType[] = ["outfit", "move", "room_layout", "room_model", "companion"];
/** Mod kinds a pack can bring (backend/nami/mods.py); installed, not made, here. */
export type ModItemType = "game_profile" | "dialogue_pack" | "script";
export type ItemType = PackType | ModItemType;
export const TYPE_LABEL: Record<ItemType, string> = {
  game_profile: "🧩 🎮 Game", dialogue_pack: "🧩 💬 Lines", script: "🧩 ⚙ Script",
  outfit: "👗 Outfits", move: "💃 Moves", room_layout: "🛋 Room layouts", room_model: "🏠 Room models", companion: "👤 Companions",
};

export interface Shareable { ref: string; ok: boolean; why: string | null; name?: string; pieces?: number; avatar_ok?: boolean }
export interface InstalledPack { id: string; title: string; creator: string; licence: string; installed_at: number; items: { type: ItemType; name: string }[] }
export interface WorkshopStatus {
  shareable: Record<PackType, Shareable[]> & { licences: Record<string, string> };
  installed: InstalledPack[];
}
export interface ItemReport {
  type: ItemType; name: string; ok: boolean; problems: string[]; warnings?: string[];
  room?: string; pieces?: number; profile?: { name: string; tagline: string; relationship: string };
  model_licence?: { title: string | null; author: string | null; license_url: string | null };
  mod?: boolean; game?: string; lines?: number; runs_code?: boolean;
  permissions?: { events: string[]; outputs: string[]; timer_s: number };
}

/** Script mods among the picked items: installing them needs the player's OK. */
export function pickedScripts(items: ItemReport[], picked: Set<number>): ItemReport[] {
  return items.filter((it, i) => picked.has(i) && it.runs_code);
}
export interface PackReport {
  token: string; title: string; creator: string; description: string;
  licence: { id: string; label: string; note: string }; items: ItemReport[];
}
export interface InstallResult {
  installed: { index: number; type: ItemType; name: string; file?: string; mod?: string }[];
  skipped: { index: number; name?: string; why: string }[]; credit: string;
}
export interface ExportForm {
  title: string; creator: string; description: string; licence: string; made_by_me: boolean;
}

/** "type:ref" keys of ticked items (+ companions whose model goes along) -> the export body's items. */
export function exportItems(ticked: Set<string>, withModel: Set<string>) {
  return [...ticked].map((key) => {
    const i = key.indexOf(":");
    const type = key.slice(0, i) as PackType;
    const ref = key.slice(i + 1);
    return type === "companion" ? { type, ref, with_avatar: withModel.has(ref) } : { type, ref };
  });
}

/** Why the "make pack" button is off (null = ready). */
export function exportBlocker(form: ExportForm, count: number): string | null {
  if (!count) return "Tick at least one thing to share.";
  if (!form.title.trim()) return "Give the pack a title.";
  if (!form.creator.trim()) return "Add your creator name.";
  if (!form.made_by_me) return "Tick “I made this” first.";
  return null;
}

export const workshopApi = {
  status: () => call<WorkshopStatus>("/api/workshop"),
  inspect: (file: Blob) => call<PackReport>("/api/workshop/inspect", {
    method: "POST", body: file, headers: { "content-type": "application/octet-stream" },
  }),
  install: (token: string, items: number[], replace: boolean, allowScripts = false) =>
    post<InstallResult>("/api/workshop/install", { token, items, replace, allow_scripts: allowScripts }),
  remove: (id: string) => call<{ removed: string }>(`/api/workshop/installed/${id}`, { method: "DELETE" }),
  /** Builds the pack and saves it through the browser's download. */
  exportPack: async (form: ExportForm, items: ReturnType<typeof exportItems>): Promise<string> => {
    const body = { title: form.title, creator: form.creator, description: form.description,
      licence: { id: form.licence }, made_by_me: form.made_by_me, items };
    let res: Response;
    try {
      res = await fetch(BASE + "/api/workshop/export", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    } catch { throw new ApiError(0, "Can't reach the NAMI backend. Is it running?", true); }
    if (!res.ok) {
      let msg = res.statusText;
      try { const j = await res.json(); msg = j.detail?.message ?? msg; } catch { /* not JSON */ }
      throw new ApiError(res.status, msg);
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "pack.namipack";
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return name;
  },
};
