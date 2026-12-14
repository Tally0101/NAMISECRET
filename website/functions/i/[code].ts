// /i/<code>: an invite link. Sends the friend to the invite page, which explains what to do.
import type { Ctx } from "../_lib/env";
import { isShort, normalise } from "../_lib/codes";

export const onRequestGet = async ({ params, env }: Ctx) => {
  const code = normalise(String(params.code ?? ""), "FRIEND");
  const target = isShort(code) ? `/invite.html?code=${code}` : "/";
  return Response.redirect(`${env.SITE_URL}${target}`, 302);
};
