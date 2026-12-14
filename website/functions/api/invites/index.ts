// POST /api/invites (Authorization: Bearer <licence key>) → {code: "FRIEND-XXXXXX", link}.
// One invite code per licence; asking again returns the same one.
import type { Ctx } from "../../_lib/env";
import { randomCode } from "../../_lib/codes";
import { getLicense } from "../../_lib/db";
import { json } from "../../_lib/http";
import { bearerKey } from "../../_lib/keys";

export const onRequestPost = async ({ request, env }: Ctx) => {
  const key = bearerKey(request);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return json({ error: "Invites need a NAMI licence key." }, 401);
  const out = (code: string) => json({ code: `FRIEND-${code}`, link: `${env.SITE_URL}/i/${code}` });

  for (let i = 0; i < 5; i++) {
    const mine = await env.DB.prepare("SELECT code FROM invites WHERE inviter = ?").bind(lic.key).first<{ code: string }>();
    if (mine) return out(mine.code);
    await env.DB.prepare("INSERT OR IGNORE INTO invites (code, inviter) VALUES (?, ?)").bind(randomCode(), lic.key).run();
  }
  return json({ error: "Couldn't make an invite. Try again." }, 503);
};
