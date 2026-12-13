// Character creator (feature 19): API calls and small pure helpers for the companion form.
import { ApiError, BASE, call, post } from "./api";

export interface CompanionLicense {
  vrm_version: "1.0" | "0.x";
  title: string | null;
  author: string | null;
  avatar_permission: "author_only" | "licensed_only" | "everyone";
  commercial: string;
  allows_redistribution: boolean;
  allows_modification: boolean;
  credit_required: boolean;
  warnings: string[];
  needs_confirmation: boolean;
  license_url?: string | null;
}

export interface CompanionForm {
  name: string;
  pronouns: "she/her" | "he/him" | "they/them";
  tagline: string;
  sliders: Record<string, number>;
  interests: string[];
  speaking_style: string;
  relationship: "friend" | "partner" | "gaming_buddy" | "rival";
  archetype: string;
  voice: string;
  realtime_voice: string;
  based_on_real_person: boolean;
  real_person_consent: boolean;
}

export interface Companion extends CompanionForm {
  id: string;
  avatar: string | null;
  avatar_license: CompanionLicense | null;
  has_avatar: boolean;
  created_at: number;
  updated_at: number;
}

export interface Archetype { label: string; blurb: string; sliders: Record<string, number> }

/** Picking a personality type moves the sliders to its preset (they stay editable). */
export function applyArchetype(form: CompanionForm, key: string, types: Record<string, Archetype>): CompanionForm {
  const preset = types[key]?.sliders ?? {};
  return { ...form, archetype: key, sliders: { ...form.sliders, ...preset } };
}

export interface CompanionList {
  active: string;
  builtin: { id: string; name: string };
  companions: Companion[];
  sliders: Record<string, [string, string]>;
  relationships: Record<string, string>;
  archetypes: Record<string, Archetype>;
  realtime_voices: string[];
  pronouns: string[];
}

export const BUILTIN_ID = "nami";

export function blankCompanion(sliderKeys: string[]): CompanionForm {
  return {
    name: "", pronouns: "she/her", tagline: "", interests: [], speaking_style: "",
    sliders: Object.fromEntries(sliderKeys.map((k) => [k, 50])),
    relationship: "friend", archetype: "none", voice: "browser", realtime_voice: "marin",
    based_on_real_person: false, real_person_consent: false,
  };
}

/** Words for a slider value, matching how the backend describes it to the model. */
export function sliderWords(value: number, [lo, hi]: [string, string]): string {
  if (value <= 15) return `very ${lo}`;
  if (value <= 35) return `fairly ${lo}`;
  if (value < 65) return `between ${lo} and ${hi}`;
  if (value < 85) return `fairly ${hi}`;
  return `very ${hi}`;
}

/** "rhythm games, tea,  , Tea" -> ["rhythm games", "tea"] (max 12, 40 chars each). */
export function parseInterests(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[,\n]/)) {
    const v = raw.trim().slice(0, 40);
    if (v && !out.some((o) => o.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out.slice(0, 12);
}

export function formOf(c: Companion): CompanionForm {
  const { id: _i, avatar: _a, avatar_license: _l, has_avatar: _h, created_at: _c, updated_at: _u, ...form } = c;
  return form;
}

export const companionAvatarUrl = (id: string, stamp = 0) => `${BASE}/api/companions/${id}/avatar.vrm?v=${stamp}`;

export const companionsApi = {
  list: () => call<CompanionList>("/api/companions"),
  create: (f: CompanionForm) => post<{ companion: Companion }>("/api/companions", f),
  update: (id: string, f: CompanionForm) =>
    call<{ companion: Companion }>(`/api/companions/${id}`, { method: "PUT", body: JSON.stringify(f) }),
  remove: (id: string) => call<{ deleted: string; active: string }>(`/api/companions/${id}`, { method: "DELETE" }),
  activate: (id: string) => post<{ active: string }>("/api/companions/active", { id }),
  removeAvatar: (id: string) => call<{ companion: Companion }>(`/api/companions/${id}/avatar`, { method: "DELETE" }),
  libraryAvatar: (id: string, file: string) =>
    post<{ companion: Companion; license: CompanionLicense }>(`/api/companions/${id}/avatar/library`, { file }),
  importFile: (data: unknown) => post<{ companion: Companion }>("/api/companions/import", data),
  exportUrl: (id: string) => `${BASE}/api/companions/${id}/export`,
  /** Upload a .vrm. A licence that limits who may use it comes back as `needsConfirm`. */
  uploadAvatar: async (id: string, file: File, confirm = false):
    Promise<{ companion?: Companion; license: CompanionLicense; needsConfirm: boolean }> => {
    let res: Response;
    try {
      res = await fetch(`${BASE}/api/companions/${id}/avatar${confirm ? "?confirm=true" : ""}`, {
        method: "POST", body: file, headers: { "content-type": "application/octet-stream" },
      });
    } catch {
      throw new ApiError(0, "Can't reach the NAMI backend. Is it running?", true);
    }
    const body = await res.json().catch(() => ({}));
    if (res.status === 409 && body?.detail?.license) return { license: body.detail.license, needsConfirm: true };
    if (!res.ok) throw new ApiError(res.status, body?.detail?.message ?? res.statusText);
    return { companion: body.companion, license: body.license, needsConfirm: false };
  },
};
