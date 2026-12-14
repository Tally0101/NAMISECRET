/** Backend calls the welcome screen makes. Keys go in; nothing secret comes back. */
import { call, OUTDATED, post } from "../lib/api";
export const onboardingApi = {
    /** Save a pasted AI key to .env and make it Nami's brain. Answers with the usual config. */
    saveKey: (provider, key) => post("/api/keys", { provider, key: key.trim() }),
    /** What Nami calls the player (stored in nami_core/user_profile.json on this PC). */
    setName: (name) => post("/api/profile/name", { name }),
    /** NAMI Plus / Gamer licence key from the website. Older builds don't have plans yet. */
    saveLicence: async (key) => {
        try {
            await post("/api/license", { key: key.trim().toUpperCase().replace(/\s+/g, "") });
            return { ok: true };
        }
        catch (e) {
            const err = e;
            if (err.status === 404 || (err.status === 426 && err.message === OUTDATED))
                return { ok: false, error: "This copy of NAMI can't use plans yet. Update NAMI, or pick another option for now." };
            return { ok: false, error: err.message };
        }
    },
    config: () => call("/api/config"),
};
