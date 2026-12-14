/** Her life between conversations: /api/life (backend/nami/life). */
import { call, post } from "../lib/api";
export const lifeApi = {
    status: () => call("/api/life"),
    setBirthday: (mmdd) => post("/api/life/birthday", { birthday: mmdd }),
    storySeen: () => post("/api/life/story/seen", {}),
    storyProp: (prop, hidden) => post("/api/life/story/prop", { prop, hidden }),
    journal: () => call("/api/life/journal"),
    writeToday: () => post("/api/life/journal/today", {}),
    deleteEntry: (day) => call(`/api/life/journal/${encodeURIComponent(day)}`, { method: "DELETE" }),
    scene: () => call("/api/scene"),
};
