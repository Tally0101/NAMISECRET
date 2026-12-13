/** Backend calls for reminders, the study buddy and music (see backend/nami/everyday). */

const BASE =
  typeof window !== "undefined" && /^(tauri:|https?:\/\/tauri\.localhost)/.test(window.location.href)
    ? "http://127.0.0.1:8765"
    : "";

async function req<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = (data as { detail?: { message?: string } | string }).detail;
    throw new Error(typeof d === "string" ? d : d?.message ?? (res.status === 404 || res.status === 405
      ? "NAMI's background server is older than this screen. Close NAMI completely and open it again."
      : `error ${res.status}`));
  }
  return data as T;
}

export interface Reminder {
  id: number; text: string; kind: "reminder" | "alarm"; due_at: number; due_local: string;
  repeat: "none" | "daily"; status: "pending" | "ringing" | "done" | "cancelled"; fired_at: number | null;
}
export interface ReminderView { upcoming: Reminder[]; ringing: Reminder[]; now: number }
export interface FocusStats { days: { date: string; minutes: number }[]; today: number; week: number; sessions_today: number }

export const everydayApi = {
  reminders: () => req<ReminderView>("/api/reminders"),
  addReminder: (r: { text: string; kind: string; due_at?: number; phrase?: string; repeat: string }) =>
    req<ReminderView & { reminder: Reminder }>("/api/reminders", "POST", r),
  finish: (id: number, action: "done" | "snooze" | "cancel", snooze_min = 5) =>
    req<ReminderView>(`/api/reminders/${id}`, "POST", { action, snooze_min }),
  seen: (id: number) => req(`/api/reminders/${id}/seen`, "POST"),
  focus: () => req<{ stats: FocusStats }>("/api/focus"),
  setFocus: (f: { phase: string; ends_at?: number | null; task?: string; nudge?: boolean; round?: number;
                  rounds?: number; completed_minutes?: number }) =>
    req<{ stats: FocusStats }>("/api/focus", "POST", f),
  music: (m: { playing: boolean; title?: string; source?: string; bpm?: number; humming?: boolean; singing?: boolean }) =>
    req("/api/music", "POST", m),
};
