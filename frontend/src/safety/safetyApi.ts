/** Safety + diagnostics endpoints (backend/nami/safety, backend/nami/telemetry). */
import { call, post } from "../lib/api";

export interface AgeStatus { required: boolean; age_ok: boolean; refused: boolean }
export interface SafetyInfo { crisis_reply: string; ai_notice: string; ai_reminder: string; moderation: boolean; age: AgeStatus }
export interface TelemetryStatus {
  crash_reports: boolean; usage_counts: boolean; asked: boolean;
  crash_available: boolean; usage_available: boolean; crash_started: boolean;
}
export interface Diagnostics { version: string; python: string; os: string; machine: string; log: string[] }

export type UsageEvent =
  | { name: "app_started"; props: { quality: "high" | "low"; fps: "<20" | "20-40" | "40-55" | "55+"; brain: "none" | "free" | "own" | "plan" | "offline" } }
  | { name: "onboarding_step"; props: { step: "hello" | "name" | "voice" | "brain" | "tour" | "done" | "skipped" } }
  | { name: "feature_opened"; props: { panel: string } }
  | { name: "call_started"; props: { kind: "free" | "own_key" | "plan" } }
  | { name: "crash_recovered"; props: { where: "app" | "avatar" | "backend" } };

export const safetyApi = {
  info: () => call<SafetyInfo>("/api/safety"),
  check: (text: string, session_id = "") => post<{ crisis: boolean; source: string; reply: string | null }>("/api/safety/check", { text, session_id }),
  age: () => call<AgeStatus>("/api/safety/age"),
  answerAge: (birth_year: number, birth_month: number) => post<AgeStatus>("/api/safety/age", { birth_year, birth_month }),
  telemetry: () => call<TelemetryStatus>("/api/telemetry"),
  setTelemetry: (v: { crash_reports?: boolean; usage_counts?: boolean }) => post<TelemetryStatus>("/api/telemetry", v),
  diagnostics: () => call<Diagnostics>("/api/diagnostics"),
};

/** Usage count (the backend drops it unless the player opted in; never chat text). */
export function track(e: UsageEvent): void {
  post("/api/telemetry/event", e).catch(() => {});
}

/** An app error, sent to the backend's log, and to crash reports only if the player opted in. */
export function reportError(kind: "react" | "window" | "promise" | "webgl", message: string, stack?: string, where?: string): void {
  post("/api/telemetry/error", {
    kind, message: (message || "error").slice(0, 2000), stack: stack?.slice(0, 8000) ?? null, where: where?.slice(0, 120) ?? null,
  }).catch(() => {});
}

export function fpsBucket(fps: number): "<20" | "20-40" | "40-55" | "55+" {
  return fps < 20 ? "<20" : fps < 40 ? "20-40" : fps < 55 ? "40-55" : "55+";
}

/** The text "Copy diagnostics" puts on the clipboard: no chat, no names, no keys (the backend scrubs its log). */
export function diagnosticsText(d: Diagnostics, app: { quality: string; fps: number | null; gpu: string | null; brain: string }): string {
  return [
    `NAMI ${d.version} | ${d.os} ${d.machine} | Python ${d.python}`,
    `graphics: ${app.quality}, ${app.fps == null ? "fps n/a" : `${Math.round(app.fps)} fps`}${app.gpu ? `, ${app.gpu}` : ""}`,
    `brain: ${app.brain}`,
    `--- last ${d.log.length} log lines ---`,
    ...d.log,
  ].join("\n");
}

let installed = false;
/** Catch errors outside React (window errors, unhandled promise rejections). Once. */
export function installGlobalErrorReporting(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  let sent = 0;
  const limit = () => ++sent <= 20;    // a broken loop mustn't flood the log
  window.addEventListener("error", (e) => {
    if (limit()) reportError("window", e.message, (e.error as Error | undefined)?.stack, e.filename ? e.filename.split("/").pop() : undefined);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as Error | string | undefined;
    if (limit()) reportError("promise", typeof r === "string" ? r : r?.message ?? "unhandled rejection", typeof r === "object" ? r?.stack : undefined);
  });
}
