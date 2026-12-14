// Same-origin when served by the backend or proxied by Vite. In the Tauri shell
// the page is served from tauri://, so we talk to the backend's fixed address.
export const BASE = typeof window !== "undefined" && /^(tauri:|https?:\/\/tauri\.localhost)/.test(window.location.href)
    ? "http://127.0.0.1:8765"
    : "";
export class ApiError extends Error {
    status;
    retryable;
    constructor(status, message, retryable = false) {
        super(message);
        this.status = status;
        this.retryable = retryable;
    }
}
export const API_BASE = BASE;
export const OUTDATED = "NAMI's background server is older than this screen. Close NAMI completely (the console window too) and open it again.";
export async function call(path, init) {
    let res;
    try {
        res = await fetch(BASE + path, {
            ...init,
            headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
        });
    }
    catch {
        throw new ApiError(0, "Can't reach the NAMI backend. Is it running?", true);
    }
    // An old server (started before an update) doesn't know newer endpoints: its page
    // fallback answers with HTML, or 405 for a POST. Say what fixes it.
    const html = (res.headers.get("content-type") ?? "").includes("text/html");
    if (path.startsWith("/api/") && (res.status === 405 || (res.ok && html)))
        throw new ApiError(426, OUTDATED);
    if (!res.ok) {
        let msg = res.statusText;
        let retryable = res.status >= 500;
        try {
            const body = await res.json();
            const d = body.detail;
            msg = typeof d === "string" ? d : d?.message ?? JSON.stringify(d);
            retryable = d?.retryable ?? retryable;
        }
        catch { /* non-JSON error */ }
        throw new ApiError(res.status, msg, retryable);
    }
    return res.json();
}
export const post = (path, body) => call(path, { method: "POST", body: JSON.stringify(body) });
export const put = (path, body) => call(path, { method: "PUT", body: JSON.stringify(body) });
// ---- console games Nami plays in an emulator on Tally's PC ---------------------
export const PS_BUTTONS = ["up", "down", "left", "right", "cross", "circle", "square", "triangle",
    "l1", "r1", "l2", "r2", "start", "select"];
export const api = {
    config: () => call("/api/config"),
    setProvider: (chat_provider) => post("/api/config", { chat_provider }),
    duo: () => call("/api/duo"),
    setDuo: (partner) => post("/api/duo", { partner }),
    local: () => call("/api/local"),
    useLocal: (model, use = true) => post("/api/local", { model, use }),
    pullLocal: (model) => post("/api/local/pull", { model }),
    benchLocal: () => post("/api/local/bench", {}),
    realtimeSession: (session_id) => post("/api/realtime/session", { session_id }),
    chat: (session_id, text) => post("/api/chat", { session_id, text }),
    turn: (session_id, role, text, channel) => post("/api/turns", {
        session_id, role, text, channel,
    }),
    usage: (session_id, model, usage) => post("/api/usage", {
        session_id, model, usage,
    }),
    expression: (text) => post("/api/expression", { text }),
    scene: (r) => post("/api/scene", r),
    validateAction: (a) => post("/api/scene/validate", a),
    ttsVoices: () => call("/api/tts/voices"),
    downloadVoice: (voice) => post("/api/tts/voices/download", { voice }),
    /** Synthesize speech; returns the encoded audio (wav or mp3). */
    mc: (since = 0) => call(`/api/minecraft?since=${since}`),
    mcInstall: () => post("/api/minecraft/install", {}),
    mcConnect: (s) => post("/api/minecraft/connect", s),
    mcDisconnect: () => post("/api/minecraft/disconnect", {}),
    mcTalk: (text) => post("/api/minecraft/talk", { text }),
    mcDo: (command) => post("/api/minecraft/do", { command }),
    mcChallenge: (op, opts = {}) => post("/api/minecraft/challenge", { op, ...opts }),
    screen: () => call("/api/screen"),
    screenStart: (mode = "game", game) => post("/api/screen/start", game ? { mode, game } : { mode }),
    screenGames: () => call("/api/screen/games"),
    screenGame: (game) => post("/api/screen/game", { game }),
    screenStop: () => post("/api/screen/stop", {}),
    screenLook: (image, session_id) => post("/api/screen/look", { image, session_id }),
    sttWarmup: () => call("/api/stt/warmup", { method: "POST" }),
    stt: (wav) => call("/api/stt", { method: "POST", body: wav, headers: { "content-type": "audio/wav" } }),
    tts: async (text, voice, session_id) => {
        let res;
        try {
            res = await fetch(BASE + "/api/tts", {
                method: "POST", headers: { "content-type": "application/json" },
                body: JSON.stringify({ text, voice, session_id }),
            });
        }
        catch {
            throw new ApiError(0, "Can't reach the NAMI backend. Is it running?", true);
        }
        if (!res.ok) {
            let msg = res.statusText;
            try {
                const d = (await res.json()).detail;
                msg = typeof d === "string" ? d : d?.message ?? msg;
            }
            catch { /* not json */ }
            throw new ApiError(res.status, msg);
        }
        return res.arrayBuffer();
    },
    avatars: () => call("/api/avatars"),
    decor: () => call("/api/decor"),
    saveDecor: (room, items) => put(`/api/decor/${encodeURIComponent(room)}`, { items }),
    rooms: () => call("/api/rooms"),
    // room codes + friend invites (idea 6; backend/nami/rooms.py)
    roomCode: (room) => call(`/api/rooms/code/${encodeURIComponent(room)}`),
    roomShort: (room) => post("/api/rooms/short", { room }),
    roomVisit: (code) => post("/api/rooms/visit", { code }),
    invites: () => call("/api/invites"),
    inviteCreate: () => post("/api/invites", {}),
    inviteRedeem: (code) => post("/api/invites/redeem", { code }),
    // weekly "Our week" recap (idea 7; backend/nami/play/recap.py)
    recap: () => call("/api/recap"),
    recapMake: (week) => post("/api/recap/make", { week }),
    recapDismiss: (week) => post("/api/recap/dismiss", { week }),
    /** A big moment in a game (or a failed room action): her own line, or fallback=true. */
    gameMoment: (m) => post("/api/game/moment", m),
    /** Save a finished game's result as one of her memories. */
    gameResult: (game, summary, outcome) => post("/api/game/result", { game, summary, outcome }),
    gamer: () => call("/api/gamer"),
    gamerStatus: (since) => call(`/api/gamer/status?since=${since}`),
    gamerFrameUrl: () => `${BASE}/api/gamer/frame?t=${Date.now()}`,
    gamerEmulator: (kind, exe) => post("/api/gamer/emulator", { kind, exe }),
    gamerKeys: (kind, keys) => post("/api/gamer/keys", { kind, keys }),
    gamerBrowse: (what) => post("/api/gamer/browse", { what }),
    gamerAddGame: (path, emulator, title) => post("/api/gamer/games", { path, emulator, title: title || null }),
    gamerRemoveGame: (id) => call(`/api/gamer/games/${encodeURIComponent(id)}`, { method: "DELETE" }),
    gamerSetup: (id, done) => post(`/api/gamer/games/${encodeURIComponent(id)}/setup`, { done }),
    gamerStart: (o) => post("/api/gamer/start", o),
    gamerPause: () => post("/api/gamer/pause", {}),
    gamerResume: () => post("/api/gamer/resume", {}),
    gamerStop: () => post("/api/gamer/stop", {}),
    gamerAnswer: (text) => post("/api/gamer/answer", { goal: text }),
    gamerGoal: (goal) => post("/api/gamer/goal", { goal }),
    gamerPress: (game_id, button) => post("/api/gamer/press", { game_id, button }),
    avatarUrl: (name) => BASE + "/avatars/" + encodeURIComponent(name),
    state: () => call("/api/state"),
    resetState: () => post("/api/state/reset", {}),
    world: () => call("/api/world"),
    memories: (status) => call(`/api/memories${status ? `?status=${status}` : ""}`),
    addMemory: (text, category = "general", kind = "fact") => post("/api/memories", { text, category, kind }),
    patchMemory: (id, patch) => call(`/api/memories/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
    deleteMemory: (id) => call(`/api/memories/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Wipes every memory except the core file's. The phrase is the server-side guard. */
    forgetAllMemories: (opts) => post("/api/memories/forget-all", { confirm: "forget everything", ...opts }),
    spend: () => call("/api/spend"),
    setLimits: (daily_usd, monthly_usd) => post("/api/spend/limits", { daily_usd, monthly_usd }),
    saveWorld: (w) => put("/api/world", w),
    turns: () => call("/api/memory/turns"),
    deleteTurn: (id) => call(`/api/memory/turns/${id}`, { method: "DELETE" }),
    clearTurns: () => call("/api/memory/turns", { method: "DELETE" }),
    exportUrl: () => BASE + "/api/memory/export",
};
