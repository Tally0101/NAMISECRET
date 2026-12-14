/** Categories the backend accepts (backend/nami/memory/facts.py CATEGORIES). */
export const MEMORY_CATEGORIES = [
    "general", "preference", "goal", "project", "gaming", "important_event", "current_circumstances",
    "inside_joke", "shared_fiction", "pattern", "conversation_history", "character_preference", "character_history",
];
export const KIND_LABEL = { fact: "fact", inference: "guess", joke_or_fiction: "joke" };
export const ORIGIN_LABEL = {
    core: "your core file", import: "imported", conversation: "picked up in chat", user: "you typed it", game: "a game you played",
};
export const categoryLabel = (c) => c.replace(/_/g, " ");
/**
 * Split memories into what the panel shows, after the search box and category filter.
 * Rejected ones are hidden. Newest first inside each group; pins keep their order.
 */
export function viewMemories(items, query = "", category = "all") {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const live = items.filter((m) => m.status !== "rejected");
    const match = (m) => (category === "all" || m.category === category) &&
        words.every((w) => m.text.toLowerCase().includes(w) || categoryLabel(m.category).includes(w));
    const hits = live.filter(match);
    const newest = (a, b) => b.created_at - a.created_at;
    const own = hits.filter((m) => m.origin !== "core");
    return {
        pending: own.filter((m) => m.status === "pending").sort(newest),
        pinned: own.filter((m) => m.status === "approved" && m.pinned),
        rest: own.filter((m) => m.status === "approved" && !m.pinned).sort(newest),
        core: hits.filter((m) => m.origin === "core"),
        total: live.length,
        shown: hits.length,
    };
}
/** "3 days ago" style age for a unix-seconds timestamp. */
export function ago(ts, now = Date.now() / 1000) {
    const s = Math.max(0, now - ts);
    if (s < 90)
        return "just now";
    const units = [[86400 * 365, "year"], [86400 * 30, "month"], [86400, "day"], [3600, "hour"], [60, "minute"]];
    for (const [n, name] of units) {
        if (s >= n) {
            const k = Math.floor(s / n);
            return `${k} ${name}${k === 1 ? "" : "s"} ago`;
        }
    }
    return "just now";
}
