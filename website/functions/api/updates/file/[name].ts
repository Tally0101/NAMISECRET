// GET /api/updates/file/<name> → an update installer from R2 (updates/<name>), buyers only.
// The updater sends the same X-NAMI-Key header here and checks the file's signature itself.
import type { Ctx } from "../../../_lib/env";
import { getLicense, status } from "../../../_lib/db";
import { json } from "../../../_lib/http";
import { normalizeKey } from "../../../_lib/keys";
import { FILE_RE } from "../../../_lib/updates";

export const onRequestGet = async ({ request, env, params }: Ctx) => {
  const key = normalizeKey(request.headers.get("x-nami-key"));
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked || !(await status(env, lic)).can_download) return json({ error: "Updates need a licence key that includes the app." }, 401);
  const name = String(params.name);
  if (!FILE_RE.test(name) || name.endsWith(".json")) return json({ error: "No such file." }, 404);
  const obj = await env.INSTALLERS?.get(`updates/${name}`);
  if (!obj) return json({ error: "No such file." }, 404);
  return new Response(obj.body, {
    headers: {
      "content-type": "application/octet-stream",
      "content-length": String(obj.size),
      "cache-control": "private, no-store",
    },
  });
};
