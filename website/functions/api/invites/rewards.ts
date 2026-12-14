// GET /api/invites/rewards (Authorization: licence key) → {rewards}: what this player earned,
// as inviter (a friend joined with their invite) or as invitee (they joined with one).
import type { Ctx } from "../../_lib/env";
import { INVITE_REWARDS } from "../../_lib/codes";
import { getLicense } from "../../_lib/db";
import { json } from "../../_lib/http";
import { bearerKey } from "../../_lib/keys";

export const onRequestGet = async ({ request, env }: Ctx) => {
  const key = bearerKey(request);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return json({ error: "Licence key not recognised." }, 401);
  const row = await env.DB.prepare(
    `SELECT EXISTS(SELECT 1 FROM invite_uses u JOIN invites i ON i.code = u.code WHERE i.inviter = ?) AS inviter,
            EXISTS(SELECT 1 FROM invite_uses WHERE invitee = ?) AS invitee`)
    .bind(lic.key, lic.key).first<{ inviter: number; invitee: number }>();
  return json({ rewards: row?.inviter || row?.invitee ? [...INVITE_REWARDS] : [] });
};
