export function presenceFor(s) {
    if (s.photo)
        return { activity: "photo", title: null };
    if (s.mcPlaying || s.game === "minecraft")
        return { activity: "minecraft", title: null };
    if (s.game === "rally")
        return { activity: "rally", title: null };
    if (s.consoleTitle)
        return { activity: "console", title: s.consoleTitle };
    if (s.sharing === "game")
        return { activity: "game", title: s.screenGame ?? null };
    if (s.sharing === "watch")
        return { activity: "watch", title: null };
    if (s.focus)
        return { activity: "study", title: null };
    if (s.music)
        return { activity: "music", title: null };
    if (s.inCall)
        return { activity: "call", title: null };
    return { activity: "hangout", title: null };
}
export const sameUpdate = (a, b) => !!a && a.activity === b.activity && a.title === b.title;
export const PRESENCE_HEARTBEAT_MS = 60_000;
/** What to tell Tally about the status in Settings. */
export function presenceProblem(p) {
    if (!p || p === "off")
        return null;
    if (p === "no_app_id")
        return "Needs a Discord app: put its Application ID in .env as NAMI_DISCORD_APP_ID (or set up the 🎧 Discord bot, which NAMI uses automatically).";
    if (p === "discord_not_running")
        return "Discord isn't open on this PC. The status appears when it is.";
    if (p.startsWith("handshake_failed"))
        return "Discord didn't accept the Application ID. Check NAMI_DISCORD_APP_ID.";
    if (p.startsWith("refused"))
        return "Discord refused the status. Try again later.";
    return "Something went wrong talking to Discord. It retries by itself.";
}
