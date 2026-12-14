// POST /api/invites/redeem {code} (Authorization: the NEW player's licence key) → {rewards}.
// A licence redeems one invite ever, never its own. Rewards are cosmetic (INVITE_REWARDS).
import type { Ctx } from "../../_lib/env";
import { INVITE_REWARDS, isShort, normalise } from "../../_lib/codes";
import { getLicense } from "../../_lib/db";
import { json, readJson } from "../../_lib/http";
import { bearerKey } from "../../_lib/keys";

export const onRequestPost = async ({ request, env }: Ctx) => {
  const key = bearerKey(request);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return json({ error: "Redeeming an invite needs your NAMI licence key." }, 401);
  const code = normalise((await readJson<{ code?: string }>(request, 1_000))?.code, "FRIEND");
  if (!isShort(code)) return json({ error: "No invite with that code." }, 404);

  const invite = await env.DB.prepare("SELECT inviter FROM invites WHERE code = ?").bind(code).first<{ inviter: string }>();
  if (!invite) return json({ error: "No invite with that code." }, 404);
  if (invite.inviter === lic.key) return json({ error: "That's your own invite. Send it to a friend!" }, 409);

  const used = await env.DB.prepare("SELECT code FROM invite_uses WHERE invitee = ?").bind(lic.key).first<{ code: string }>();
  if (used) {
    // asking again with the same invite is fine (the app may retry); a second, different invite isn't
    return used.code === code ? json({ rewards: [...INVITE_REWARDS] })
      : json({ error: "This licence already used a friend's invite." }, 409);
  }
  await env.DB.prepare("INSERT OR IGNORE INTO invite_uses (code, invitee) VALUES (?, ?)").bind(code, lic.key).run();
  return json({ rewards: [...INVITE_REWARDS] });
};
