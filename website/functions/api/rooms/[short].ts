// GET /api/rooms/<short> → {code}: the long room code behind a short code.
import type { Ctx } from "../../_lib/env";
import { isShort, normalise } from "../../_lib/codes";
import { json } from "../../_lib/http";

export const onRequestGet = async ({ params, env }: Ctx) => {
  const short = normalise(String(params.short ?? ""), "NAMI");
  if (!isShort(short)) return json({ error: "Not a short room code." }, 404);
  const row = await env.DB.prepare("SELECT code FROM room_codes WHERE short = ?").bind(short).first<{ code: string }>();
  return row ? json({ code: row.code }) : json({ error: "No room with that code." }, 404);
};
