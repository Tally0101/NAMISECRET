// POST /api/license {key} → plan status for the account page (the key is the login).
import type { Ctx } from "../_lib/env";
import { getLicense, status } from "../_lib/db";
import { json, readJson } from "../_lib/http";
import { normalizeKey } from "../_lib/keys";

export const onRequestPost = async ({ request, env }: Ctx) => {
  const key = normalizeKey((await readJson<{ key?: string }>(request, 1_000))?.key);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return json({ error: "That licence key wasn't found." }, 404);
  return json(await status(env, lic));
};
