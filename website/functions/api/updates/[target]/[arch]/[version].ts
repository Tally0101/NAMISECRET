// GET /api/updates/<target>/<arch>/<current_version> → the desktop updater's question
// "is there something newer for me?". Buyers only (X-NAMI-Key, like the installer download).
// 200 + {version, notes, pub_date, url, signature} or 204 when there's nothing new.
import type { Ctx } from "../../../../_lib/env";
import { getLicense, status } from "../../../../_lib/db";
import { json } from "../../../../_lib/http";
import { normalizeKey } from "../../../../_lib/keys";
import { offerFor, type ReleaseManifest } from "../../../../_lib/updates";

export const MANIFEST_OBJECT = "updates/latest.json";

export const onRequestGet = async ({ request, env, params }: Ctx) => {
  const key = normalizeKey(request.headers.get("x-nami-key"));
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked || !(await status(env, lic)).can_download) return json({ error: "Updates need a licence key that includes the app." }, 401);
  const obj = await env.INSTALLERS?.get(MANIFEST_OBJECT);
  let manifest: ReleaseManifest | null = null;
  try { manifest = obj ? (await obj.json()) as ReleaseManifest : null; } catch { manifest = null; }
  const offer = offerFor(manifest, String(params.target), String(params.arch), String(params.version),
                         request.headers.get("x-nami-install"), env.SITE_URL);
  if (!offer) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  return json(offer, 200, { "cache-control": "no-store" });
};
