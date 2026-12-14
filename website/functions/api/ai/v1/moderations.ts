// POST /api/ai/v1/moderations { input } → the provider's moderation result, for plan players.
// The app's crisis check (docs/SAFETY_PROTOCOL.md) uses it so moderation works without the
// player's own OpenAI key. Free upstream, so nothing is charged; the text isn't stored or logged.
import type { Ctx } from "../../../_lib/env";
import { overRate } from "../../../_lib/allowance";
import { currentPlan, getLicense } from "../../../_lib/db";
import { aiError, json, readJson } from "../../../_lib/http";
import { bearerKey } from "../../../_lib/keys";

export const MODERATION_MODEL = "omni-moderation-latest";
const MAX_CHARS = 10_000;

export const onRequestPost = async ({ request, env }: Ctx) => {
  const key = bearerKey(request);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return aiError(401, "Licence key not recognised.", "invalid_license");
  if (!(await currentPlan(env, lic.key)).tier) return aiError(403, "No active NAMI plan on this key.", "no_active_plan");
  // own per-minute counter, so checking a message never eats into the chat limit
  if (await overRate(env, `${lic.key}:mod`)) return aiError(429, "Slow down a little: too many requests this minute.", "rate_limited");

  const body = await readJson<any>(request, 40_000);
  const input = body?.input;
  const text = typeof input === "string" ? input
    : Array.isArray(input) && input.every((x: unknown) => typeof x === "string") ? input.join("\n") : null;
  if (text === null || !text.trim() || text.length > MAX_CHARS) return aiError(400, "input must be text.", "bad_request");

  let res: Response;
  try {
    res = await fetch(`${env.AI_BASE_URL}/moderations`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.AI_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ model: MODERATION_MODEL, input: text }),
    });
  } catch {
    return aiError(502, "Moderation can't be reached right now.", "upstream_unreachable");
  }
  const data = (await res.json().catch(() => null)) as any;
  if (!res.ok || !Array.isArray(data?.results)) return aiError(502, "Moderation had a problem.", "upstream_error");
  return json({ id: data.id, model: data.model ?? MODERATION_MODEL, results: data.results });
};
