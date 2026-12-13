/** Her life between conversations: /api/life (backend/nami/life). */
import { call, post } from "../lib/api";

export interface RoutineBlock { start: string; end: string; activity: string; label: string; places: string[]; seats: string[] }
export interface BondInfo {
  points: number; level: number; name: string; level_at: number; next_at: number | null; next_name: string | null;
  topics: string[]; items: string[];
  upcoming: { level: number; name: string; topics: string[]; items: string[] } | null;
  levels: { level: number; name: string; at: number }[];
}
export interface LifeEvent { id: string; name: string; decor: string; outfit_hint: string; free_item: string }
export interface LifeStatus {
  now: string;
  mood: { id: string; label: string; emoji: string };
  routine: RoutineBlock;
  asleep: boolean;
  events: LifeEvent[];
  decor: string[];
  upcoming: { id: string; name: string; date: string; in_days: number }[];
  bond: BondInfo;
  user_birthday: string | null;
  nami_birthday: string | null;
}
export interface DiaryEntry { day: string; created_at: number; text: string; doodles: string[]; source: "model" | "template"; model: string | null }

export const lifeApi = {
  status: () => call<LifeStatus>("/api/life"),
  setBirthday: (mmdd: string | null) => post<LifeStatus>("/api/life/birthday", { birthday: mmdd }),
  journal: () => call<{ entries: DiaryEntry[]; written: number }>("/api/life/journal"),
  writeToday: () => post<{ entry: DiaryEntry; entries: DiaryEntry[] }>("/api/life/journal/today", {}),
  deleteEntry: (day: string) => call<{ deleted: string }>(`/api/life/journal/${encodeURIComponent(day)}`, { method: "DELETE" }),
  scene: () => call<{ location: string; sitting: string | null; places: string[] | null; seats: string[] | null; walking: boolean; playing: string }>("/api/scene"),
};
