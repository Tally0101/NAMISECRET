// POST /api/ai/v1/chat/completions: the Plus/Gamer cloud brain, OpenAI-compatible.
// The app authenticates with its licence key; this function picks the plan's model, enforces the
// monthly AI budget, and calls the AI provider with AI_API_KEY (a server secret no player sees).
import type { Ctx } from "../../../../_lib/env";
import { addUsage, currentPlan, getLicense, usageNow } from "../../../../_lib/db";
import { aiError, json, readJson } from "../../../../_lib/http";
import { bearerKey } from "../../../../_lib/keys";
import { replyCost, tiers } from "../../../../_lib/tiers";

const MAX_MESSAGES = 80;
const MAX_CHARS = 200_000;
const MAX_OUTPUT_TOKENS = 1024;

export const onRequestPost = async ({ request, env }: Ctx) => {
  const key = bearerKey(request);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return aiError(401, "Licence key not recognised.", "invalid_license");
  const plan = await currentPlan(env, lic.key);
  if (!plan.tier) return aiError(403, "No active NAMI plan on this key.", "no_active_plan");
  const tier = tiers(env)[plan.tier];
  const used = await usageNow(env, lic.key);
  if (used.cost_usd >= tier.budget_usd)
    return aiError(429, "This month's NAMI plan allowance is used up. It resets next month.", "allowance_used");

  const body = await readJson<any>(request, 600_000);
  const msgs = body?.messages;
  if (!Array.isArray(msgs) || msgs.length === 0 || msgs.length > MAX_MESSAGES)
    return aiError(400, "messages must be a non-empty list.", "bad_request");
  let chars = 0;
  for (const m of msgs) {
    if (!m || !["system", "user", "assistant"].includes(m.role) || typeof m.content !== "string")
      return aiError(400, "Only text messages are supported.", "bad_request");
    chars += m.content.length;
  }
  if (chars > MAX_CHARS) return aiError(400, "Conversation too long.", "bad_request");

  // Only these fields reach the provider: the model is always the plan's own.
  const upstreamBody: Record<string, unknown> = {
    model: tier.model,
    messages: msgs.map((m: any) => ({ role: m.role, content: m.content })),
    max_completion_tokens: Math.min(Number(body.max_tokens ?? body.max_completion_tokens ?? MAX_OUTPUT_TOKENS) || MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS),
    stream: false,
  };
  if (body.response_format && typeof body.response_format === "object") upstreamBody.response_format = body.response_format;

  let res: Response;
  try {
    res = await fetch(`${env.AI_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.AI_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify(upstreamBody),
    });
  } catch {
    return aiError(502, "The AI provider can't be reached right now.", "upstream_unreachable");
  }
  const data = (await res.json().catch(() => null)) as any;
  if (!res.ok || !data) {
    console.error("upstream error", res.status, JSON.stringify(data?.error ?? {}).slice(0, 300));
    return aiError(res.status === 429 ? 503 : 502, "The AI provider had a problem. Try again in a moment.", "upstream_error");
  }
  await addUsage(env, lic.key, replyCost(tier, data.usage));
  return json({ id: data.id, object: "chat.completion", created: data.created, model: data.model ?? tier.model,
                choices: data.choices, usage: data.usage });
};
