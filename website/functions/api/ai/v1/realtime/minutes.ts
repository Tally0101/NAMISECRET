// POST /api/ai/v1/realtime/minutes { nami_call, ended? }: the app's "still talking" tick
// (about once a minute) or hang-up. Minutes are billed by the site's clock. When the allowance
// runs out the site hangs up; a minute before, it tells the app so Nami can say goodbye.
import type { Ctx } from "../../../../_lib/env";
import { gate, voiceMinutesLeft, voiceRate } from "../../../../_lib/allowance";
import { getLicense } from "../../../../_lib/db";
import { aiError, json, readJson } from "../../../../_lib/http";
import { bearerKey } from "../../../../_lib/keys";
import { bill, getCall, hangup, MAX_CALL_MIN, now, WARN_MIN } from "../../../../_lib/voice";

const done = () => json({ ended: true, minutes_left: 0, end_in_seconds: 0 });

export const onRequestPost = async ({ request, env }: Ctx) => {
  const key = bearerKey(request);
  const lic = key ? await getLicense(env, key) : null;
  if (!lic || lic.revoked) return aiError(401, "Licence key not recognised.", "invalid_license");
  const body = await readJson<any>(request, 2_000);
  const call = await getCall(env, lic.key, body?.nami_call);
  if (!call) return aiError(404, "That call isn't open.", "no_call");
  if (call.ended) return done();

  const t = now();
  const rate = await voiceRate(env, lic.key);
  if (body?.ended === true) {           // the player hung up
    await bill(env, call, rate, t, true);
    return done();
  }
  const g = await gate(env, request, "voice");
  if (g instanceof Response) {
    const code = String(((await g.clone().json()) as any)?.error?.code ?? "");
    if (code === "rate_limited") return g;
    // plan gone, key paused or allowance used up: end the call now
    await hangup(env, call.call_id);
    await bill(env, call, rate, t, true);
    return done();
  }
  await env.DB.prepare("UPDATE voice_calls SET last_tick = ? WHERE id = ?").bind(t, call.id).run();
  call.last_tick = t;
  await bill(env, call, rate, t, false);
  const left = Math.min(await voiceMinutesLeft(env, g), MAX_CALL_MIN - call.billed_min);
  if (left <= 0) {
    await hangup(env, call.call_id);
    await env.DB.prepare("UPDATE voice_calls SET ended = 1 WHERE id = ?").bind(call.id).run();
    return done();
  }
  return json({ ended: false, minutes_left: left, end_in_seconds: left <= WARN_MIN ? left * 60 : null });
};
