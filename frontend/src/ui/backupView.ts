/** Pure helpers for the backups panel (tested in backupView.test.ts). */
import type { BackupInfo } from "../lib/api";

const REASON_LABEL: Record<string, string> = {
  daily: "daily",
  manual: "made by you",
  "before-update": "before an update",
  "before-restore": "before a restore",
};

export function reasonLabel(reason: string): string {
  return REASON_LABEL[reason] ?? reason;
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function whenLabel(createdAt: number, now = Date.now() / 1000): string {
  const d = new Date(createdAt * 1000);
  const days = Math.floor((now - createdAt) / 86400);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (days <= 0 && new Date(now * 1000).toDateString() === d.toDateString()) return `today ${time}`;
  if (days <= 1) return `yesterday ${time}`;
  return d.toLocaleDateString([], { month: "short", day: "numeric" }) + ` ${time}`;
}

export function describe(b: BackupInfo, now?: number): string {
  return `${whenLabel(b.created_at, now)} · ${reasonLabel(b.reason)} · ${sizeLabel(b.size)}`;
}
