// POST /api/ai/v1/chat/completions: the Plus/Gamer cloud brain, OpenAI-compatible.
// The app authenticates with its licence key and says what the request is for with the
// X-NAMI-Purpose header (chat, screen, minecraft, game). This function checks the plan and the
// abuse caps (allowance.ts), forces the plan's model, and calls the AI provider with AI_API_KEY
// (a server secret no player sees). Screen looks send small data: URL screenshots.
import type { Ctx } from "../../../../_lib/env";
import { charge, gate, purposeOf } from "../../../../_lib/allowance";
import { cleanMessages, MAX_BODY_BYTES } from "../../../../_lib/content";
import { aiError, json, readJson } from "../../../../_lib/http";
import { replyCost } from "../../../../_lib/tiers";

const MAX_OUTPUT_TOKENS = 1024;

export const onRequestPost = async ({ request, env }: Ctx) => {
  const purpose = purposeOf(request);
  if (purpose === "voice") return aiError(400, "Voice uses /realtime/client_secrets.", "bad_request");
  const g = await gate(env, request, purpose);
  if (g instanceof Response) return g;

  const body = await readJson<any>(request, MAX_BODY_BYTES);
  if (!body) return aiError(400, "Request too big or not JSON.", "bad_request");
  const clean = cleanMessages(body.messages);
  if ("error" in clean) return aiError(400, clean.error, "bad_request");

  // Only these fields reach the provider: the model is always the plan's own.
  const upstreamBody: Record<string, unknown> = {
    model: g.cfg.model,
    messages: clean.messages,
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
  await charge(env, g.lic.key, purpose, replyCost(g.cfg, data.usage));
  return json({ id: data.id, object: "chat.completion", created: data.created, model: data.model ?? g.cfg.model,
                choices: data.choices, usage: data.usage });
};
