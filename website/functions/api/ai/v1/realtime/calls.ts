// POST /api/ai/v1/realtime/calls?nami_call=vc_... (Content-Type: application/sdp)
// Relays the app's WebRTC offer to the provider with the call's client secret, once, and keeps
// the provider's call id (from the Location header) so the site can hang up later.
import type { Ctx } from "../../../../_lib/env";
import { getLicense } from "../../../../_lib/db";
import { aiError } from "../../../../_lib/http";
import { bearerKey } from "../../../../_lib/keys";
import { getCall } from "../../../../_lib/voice";

const MAX_SDP = 20_000;

export const onRequestPost = async ({ request, env }: Ctx) => {
  const key = bearerKey(request);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return aiError(401, "Licence key not recognised.", "invalid_license");
  const call = await getCall(env, lic.key, new URL(request.url).searchParams.get("nami_call"));
  if (!call || call.ended) return aiError(404, "That call isn't open. Start a new one.", "no_call");
  if (!call.secret) return aiError(409, "That call was already connected.", "no_call");
  const sdp = await request.text();
  if (!sdp.startsWith("v=0") || sdp.length > MAX_SDP) return aiError(400, "Expected an SDP offer.", "bad_request");

  // The secret is single use: clear it before relaying.
  const used = await env.DB.prepare("UPDATE voice_calls SET secret = NULL WHERE id = ? AND secret IS NOT NULL")
    .bind(call.id).run();
  if (!used.meta.changes) return aiError(409, "That call was already connected.", "no_call");

  let res: Response;
  try {
    res = await fetch(`${env.AI_BASE_URL}/realtime/calls`, {
      method: "POST",
      headers: { authorization: `Bearer ${call.secret}`, "content-type": "application/sdp" },
      body: sdp,
    });
  } catch {
    return aiError(502, "The voice service can't be reached right now.", "upstream_unreachable");
  }
  const answer = await res.text();
  if (!res.ok) {
    console.error("voice call error", res.status, answer.slice(0, 300));
    await env.DB.prepare("UPDATE voice_calls SET ended = 1 WHERE id = ?").bind(call.id).run();
    return aiError(502, "The voice service didn't accept the call. Try again.", "upstream_error");
  }
  const loc = res.headers.get("location") ?? "";
  const callId = loc.split("/").filter(Boolean).pop() ?? null;
  await env.DB.prepare("UPDATE voice_calls SET call_id = ? WHERE id = ?").bind(callId, call.id).run();
  return new Response(answer, { status: 201, headers: { "content-type": "application/sdp", "cache-control": "no-store" } });
};
