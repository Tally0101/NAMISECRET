// GET /api/site-config → settings the pages show (no secrets): minimum age, whether key emails are on.
import type { Ctx } from "../_lib/env";
import { emailOn } from "../_lib/email";
import { json } from "../_lib/http";
import { minAge } from "../_lib/tiers";

export const onRequestGet = async ({ env }: Ctx) => json({ min_age: minAge(env), email_on: emailOn(env) });
