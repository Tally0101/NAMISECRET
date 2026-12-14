/** Backend calls for the play-together features (backend/nami/play/routes.py). */
import { API_BASE, api, call, post, put } from "../lib/api";
export const playApi = {
    stats: () => call("/api/play/stats"),
    gameResult: (game, result, seconds) => post("/api/play/stats/game", { game, result, seconds: Math.max(0, Math.min(seconds, 86_400)) }),
    bump: (key, n = 1) => post("/api/play/stats/bump", { key, n }),
    clips: () => call("/api/clips"),
    clipUrl: (name) => `${API_BASE}/api/clips/file/${encodeURIComponent(name)}`,
    deleteClip: (name) => call(`/api/clips/file/${encodeURIComponent(name)}`, { method: "DELETE" }),
    openClips: () => post("/api/clips/open-folder", {}),
    trivia: (topic, fresh = false) => post("/api/play/trivia", { topic, fresh }),
    knowme: () => post("/api/play/knowme", {}),
    cohost: (since = 0) => call(`/api/cohost?since=${since}`),
    cohostSettings: (s) => put("/api/cohost/settings", s),
    cohostStart: () => post("/api/cohost/start", {}),
    cohostStop: () => post("/api/cohost/stop", {}),
    cohostTest: (text, user = "test_viewer", kind = "message") => post("/api/cohost/test", { text, user, kind }),
    chatVote: () => call("/api/chatvote"),
    chatVoteSettings: (s) => put("/api/chatvote/settings", s),
    chatVoteOn: (on) => post(on ? "/api/chatvote/start" : "/api/chatvote/stop", {}),
    chatVoteRound: () => post("/api/chatvote/round", {}),
    twitchSignIn: () => post("/api/twitch/signin", {}),
    twitchSignOut: () => post("/api/twitch/signout", {}),
    twitchRewards: () => post("/api/twitch/rewards", {}),
    watchQuiet: (quiet) => post("/api/play/watch/quiet", { quiet }),
};
/**
 * Nami reacts to a mini-game moment: her face at once, then her own line (her chat brain, with
 * her personality and game memories) or the canned fallback when offline / too soon.
 */
export async function react(nami, game, kind, detail, fallback, face, opts = {}) {
    nami.express(face);
    if (nami.inCallNote(`[game moment] ${game} ${kind}: ${detail}. React briefly out loud.`))
        return fallback;
    let line = fallback;
    if (opts.important) {
        try {
            const m = await api.gameMoment({ game, kind, detail, important: true, session_id: nami.sessionId() });
            if (m.line) {
                line = m.line;
                if (m.expression)
                    nami.express(m.expression);
            }
        }
        catch { /* offline: canned line */ }
    }
    if (opts.speak !== false)
        nami.sayLine(line);
    return line;
}
