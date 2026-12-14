// POST /api/rooms {code} → {short}: a short code for a long room code (no licence needed).
// Same long code → same short code. At most ROOMS_PER_HOUR new codes per IP an hour.
import type { Ctx } from "../../_lib/env";
import { ipHash, randomCode, validLongCode } from "../../_lib/codes";
import { json, readJson } from "../../_lib/http";

const ROOMS_PER_HOUR = 30;

export const onRequestPost = async ({ request, env }: Ctx) => {
  const code = validLongCode((await readJson<{ code?: string }>(request, 2_000))?.code);
  if (!code) return json({ error: "That isn't a NAMI room code." }, 400);

  const known = await env.DB.prepare("SELECT short FROM room_codes WHERE code = ?").bind(code).first<{ short: string }>();
  if (known) return json({ short: known.short });

  const ip = await ipHash(request);
  const now = Math.floor(Date.now() / 1000);
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM room_codes WHERE ip_hash = ? AND created_at > ?")
    .bind(ip, now - 3600).first<{ n: number }>();
  if ((recent?.n ?? 0) >= ROOMS_PER_HOUR) return json({ error: "Too many room codes this hour. Try again later." }, 429);

  for (let i = 0; i < 5; i++) {
    const short = randomCode();
    const r = await env.DB.prepare("INSERT OR IGNORE INTO room_codes (short, code, ip_hash, created_at) VALUES (?, ?, ?, ?)")
      .bind(short, code, ip, now).run();
    if (r.meta.changes) return json({ short });
    // lost a race for the same long code? hand back the winner's short code
    const again = await env.DB.prepare("SELECT short FROM room_codes WHERE code = ?").bind(code).first<{ short: string }>();
    if (again) return json({ short: again.short });
  }
  return json({ error: "Couldn't make a short code. Try again." }, 503);
};
