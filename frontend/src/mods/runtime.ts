/**
 * Which script mods are running, their little panels, and the /api/mods calls. One shared store
 * so the 🧩 Mods tab (ModsTab.tsx) and the host that runs them (ModHost.tsx) agree.
 */
import { useSyncExternalStore } from "react";
import { call, post } from "../lib/api";
import type { ModPanel, ModPerms } from "./protocol";
import type { ModRunState } from "./sandbox";

export type ModKind = "game_profile" | "dialogue_pack" | "script";
export interface ModInfo {
  id: string; pack_id: string | null; type: ModKind; name: string; title: string; creator: string;
  enabled: boolean; installed_at: number; permissions?: ModPerms; lines?: number; game?: string | null;
}
export interface ModsView { safe_mode: boolean; forced_safe: boolean; nami_api: number; mods: ModInfo[] }

export const modsApi = {
  list: () => call<ModsView>("/api/mods"),
  toggle: (id: string, enabled: boolean) => post<ModsView>(`/api/mods/${id}`, { enabled }),
  safeMode: (on: boolean) => post<ModsView>("/api/mods/safe-mode", { on }),
  remove: (id: string) => call<ModsView>(`/api/mods/${id}`, { method: "DELETE" }),
  script: (id: string) => call<{ id: string; title: string; code: string; permissions: ModPerms }>(`/api/mods/${id}/script`),
  context: (id: string, line: string) => post<{ ok: boolean }>(`/api/mods/${id}/context`, { line }),
};

interface State { version: number; states: Record<string, ModRunState>; panels: Record<string, { title: string; panel: ModPanel }> }
let state: State = { version: 0, states: {}, panels: {} };
const subs = new Set<() => void>();
const emit = (next: Partial<State>) => { state = { ...state, ...next }; subs.forEach((f) => f()); };

export const modRuntime = {
  get: () => state,
  subscribe(fn: () => void) { subs.add(fn); return () => { subs.delete(fn); }; },
  /** Something changed on the backend (toggle, install, safe mode): the host reloads. */
  changed() { emit({ version: state.version + 1 }); },
  setState(id: string, s: ModRunState) { emit({ states: { ...state.states, [id]: s } }); },
  setPanel(id: string, title: string, panel: ModPanel | null) {
    const panels = { ...state.panels };
    if (panel) panels[id] = { title, panel }; else delete panels[id];
    emit({ panels });
  },
  clear(id: string) {
    const states = { ...state.states }; delete states[id];
    const panels = { ...state.panels }; delete panels[id];
    emit({ states, panels });
  },
};

export function useModRuntime(): State {
  return useSyncExternalStore(modRuntime.subscribe, modRuntime.get, modRuntime.get);
}
