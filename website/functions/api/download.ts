// GET /api/download?key=... → the Windows installer from R2, for buyers only.
import type { Ctx } from "../_lib/env";
import { getLicense, status } from "../_lib/db";
import { json } from "../_lib/http";
import { normalizeKey } from "../_lib/keys";

export const onRequestGet = async ({ request, env }: Ctx) => {
  const key = normalizeKey(new URL(request.url).searchParams.get("key"));
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return json({ error: "That licence key wasn't found." }, 404);
  if (!(await status(env, lic)).can_download) return json({ error: "This key has no purchase that includes the app." }, 403);
  const obj = await env.INSTALLERS?.get(env.INSTALLER_OBJECT);
  if (!obj) return json({ error: "The installer isn't uploaded yet." }, 503);
  return new Response(obj.body, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${env.INSTALLER_OBJECT}"`,
      "content-length": String(obj.size),
      "cache-control": "private, no-store",
    },
  });
};
