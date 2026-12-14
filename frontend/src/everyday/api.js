/** Backend calls for reminders, the study buddy and music (see backend/nami/everyday). */
const BASE = typeof window !== "undefined" && /^(tauri:|https?:\/\/tauri\.localhost)/.test(window.location.href)
    ? "http://127.0.0.1:8765"
    : "";
async function req(path, method = "GET", body) {
    const res = await fetch(BASE + path, {
        method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const d = data.detail;
        throw new Error(typeof d === "string" ? d : d?.message ?? (res.status === 404 || res.status === 405
            ? "NAMI's background server is older than this screen. Close NAMI completely and open it again."
            : `error ${res.status}`));
    }
    return data;
}
export const everydayApi = {
    reminders: () => req("/api/reminders"),
    addReminder: (r) => req("/api/reminders", "POST", r),
    finish: (id, action, snooze_min = 5) => req(`/api/reminders/${id}`, "POST", { action, snooze_min }),
    seen: (id) => req(`/api/reminders/${id}/seen`, "POST"),
    focus: () => req("/api/focus"),
    setFocus: (f) => req("/api/focus", "POST", f),
    music: (m) => req("/api/music", "POST", m),
};
