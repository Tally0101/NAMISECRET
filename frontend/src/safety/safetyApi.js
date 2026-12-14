/** Safety + diagnostics endpoints (backend/nami/safety, backend/nami/telemetry). */
import { call, post } from "../lib/api";
export const safetyApi = {
    info: () => call("/api/safety"),
    check: (text, session_id = "") => post("/api/safety/check", { text, session_id }),
    age: () => call("/api/safety/age"),
    answerAge: (birth_year, birth_month) => post("/api/safety/age", { birth_year, birth_month }),
    telemetry: () => call("/api/telemetry"),
    setTelemetry: (v) => post("/api/telemetry", v),
    diagnostics: () => call("/api/diagnostics"),
};
/** Usage count (the backend drops it unless the player opted in; never chat text). */
export function track(e) {
    post("/api/telemetry/event", e).catch(() => { });
}
/** An app error, sent to the backend's log, and to crash reports only if the player opted in. */
export function reportError(kind, message, stack, where) {
    post("/api/telemetry/error", {
        kind, message: (message || "error").slice(0, 2000), stack: stack?.slice(0, 8000) ?? null, where: where?.slice(0, 120) ?? null,
    }).catch(() => { });
}
export function fpsBucket(fps) {
    return fps < 20 ? "<20" : fps < 40 ? "20-40" : fps < 55 ? "40-55" : "55+";
}
/** The text "Copy diagnostics" puts on the clipboard: no chat, no names, no keys (the backend scrubs its log). */
export function diagnosticsText(d, app) {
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
export function installGlobalErrorReporting() {
    if (installed || typeof window === "undefined")
        return;
    installed = true;
    let sent = 0;
    const limit = () => ++sent <= 20; // a broken loop mustn't flood the log
    window.addEventListener("error", (e) => {
        if (limit())
            reportError("window", e.message, e.error?.stack, e.filename ? e.filename.split("/").pop() : undefined);
    });
    window.addEventListener("unhandledrejection", (e) => {
        const r = e.reason;
        if (limit())
            reportError("promise", typeof r === "string" ? r : r?.message ?? "unhandled rejection", typeof r === "object" ? r?.stack : undefined);
    });
}
