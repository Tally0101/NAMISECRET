// GET /api/ai/v1/me (Authorization: Bearer <licence key>) → the plan the app shows in Settings.
import type { Ctx } from "../../../_lib/env";
import { getLicense, status } from "../../../_lib/db";
import { aiError, json } from "../../../_lib/http";
import { bearerKey } from "../../../_lib/keys";

export const onRequestGet = async ({ request, env }: Ctx) => {
  const key = bearerKey(request);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return aiError(401, "Licence key not recognised.", "invalid_license");
  return json(await status(env, lic));
};
