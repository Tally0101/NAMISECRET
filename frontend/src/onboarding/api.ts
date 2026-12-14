/** Backend calls the welcome screen makes. Keys go in; nothing secret comes back. */
import { api, ApiError, call, OUTDATED, post } from "../lib/api";
import type { BackendConfig } from "../lib/types";
import type { OwnProvider } from "./steps";

export const onboardingApi = {
  /** Save a pasted AI key to .env and make it Nami's brain. Answers with the usual config. */
  saveKey: (provider: OwnProvider, key: string) =>
    post<BackendConfig>("/api/keys", { provider, key: key.trim() }),
  /** What Nami calls the player (stored in nami_core/user_profile.json on this PC). */
  setName: (name: string) => post<{ ok: boolean; user_profile_loaded: boolean }>("/api/profile/name", { name }),
  /** NAMI Plus / Gamer licence key from the website. Older builds don't have plans yet. */
  saveLicence: async (key: string): Promise<{ ok: true } | { ok: false; error: string }> => {
    try {
      await post<unknown>("/api/license", { key: key.trim().toUpperCase().replace(/\s+/g, "") });
      return { ok: true };
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 404 || (err.status === 426 && err.message === OUTDATED))
        return { ok: false, error: "This copy of NAMI can't use plans yet. Update NAMI, or pick another option for now." };
      return { ok: false, error: err.message };
    }
  },
  config: () => call<BackendConfig>("/api/config"),
  /** The website address this copy of NAMI sells plans on (no key comes back). */
  shop: () => call<{ cloud_url: string | null }>("/api/license").then((v) => v.cloud_url).catch(() => null),
  /** The offline brain: is the free local AI app running with a model? Use it if so. */
  tryOffline: async (): Promise<{ ok: boolean; running: boolean }> => {
    const st = await api.local();
    if (!st.running || !st.has_model) return { ok: false, running: st.running };
    await api.useLocal(st.model, true);
    return { ok: true, running: true };
  },
};
