# Launch roadmap

Owner: tally (founder). Prepared 2026-12-14. Source of truth: [research/CORE_FACTS.md](research/CORE_FACTS.md).
Labels: **[V]** verified (sources in research/), **[A]** assumption, **[D]** decision waiting for tally's OK, **[R]** needs legal/accounting review.

**Timeline basis [D]:** Month 1 (M1) starts the week tally approves this plan. Paid commercial launch is **M4**, as in the financial model. The plan assumes one founder with limited hours (school hours and other duties are unknown), so every day and week below can be moved. The order of the steps matters more than the dates.

**Hard limits for every phase:** no spending, publishing, account sign-ups, deployments or binding agreements without tally's explicit OK. While tally is under 18, a parent or guardian owns the payment, store and bank accounts ([CORE_FACTS §6](research/CORE_FACTS.md), [R]).

---

## Phase overview

| Phase | When | Goal in one line | Exit gate (all must be true) |
|---|---|---|---|
| 1. Prelaunch validation | M1 (weeks 1–4) | Show that people want *this* companion and will pay these prices | New name chosen; app runs on tally's Windows PC; compliance minimum merged; ≥200 waitlist sign-ups; 15 interviews done; price band confirmed |
| 2. Closed alpha | M2 (weeks 5–8) | 20–30 testers get real value from Free mode | Activation ≥40%, D7 ≥25%, no crash affecting >5% of sessions, voice cost per minute measured |
| 3. Public beta | M3 (weeks 9–13) | Paying users: Founder's Pack and plans, in small numbers | ≥30 paying customers, refund rate <10%, sub gross margin ≥55% measured, ≥5 testimonials |
| 4. Commercial launch | M4 | Sell on our own site (Steam page in progress) | Launch-week sales tracked, support replies within 48 h, no uncapped AI spend |
| 5. Postlaunch growth | M5–M12 | Repeatable acquisition and retention; Steam release | Phase-5 targets in the monthly plan, or the pivot rules in [RISK_REGISTER.md](RISK_REGISTER.md) apply |

---

## Phase 1: Prelaunch validation (M1)

**Goals:** confirm demand and price, clear the legal blockers, and make sure the product works on a real Windows PC.

**Entry criteria:** tally approves this plan.

| Activity (from the brief) | What we actually do | Owner | Metric |
|---|---|---|---|
| Customer interviews | 15 interviews of 20–30 min with Minecraft players, small Twitch streamers and Discord gamers. Script in [EXECUTION_PLAN.md](EXECUTION_PLAN.md), task 8 | tally | 15 notes; top 3 pains ranked |
| Landing page deployment | Landing and waitlist pages on the existing PR 9 website, in test mode. Deploy only with OK. Copy comes from [BRAND_GUIDELINES.md](BRAND_GUIDELINES.md) | Claude + tally | Page live after OK; conversion from visit to sign-up ≥15% [A] |
| Waitlist creation | Email field stored in D1 (free tier [V]), with double opt-in via Resend's free tier (3,000 emails/mo [V]) | Claude | ≥200 sign-ups by day 30 [A] |
| Market validation | Interviews, waitlist sign-ups by source, reactions to clips from 5 friends | tally | Share of interviewees saying they would "definitely" try it ≥40% [A] |
| Pricing validation | Van Westendorp's four price questions in interviews and on the waitlist form (optional) | tally | Acceptable band contains $9.99 app / $4.99 Plus [D] |
| Social account setup | Reserve handles under the **new name** only, after task 1 (sign-ups need OK) | tally | Same handle on TikTok, YouTube, X, Reddit, Discord |
| Community development | One Discord server with three channels: #clips, #feedback, #alpha-signup. Join, don't spam: answer in r/MinecraftAI-type communities only where self-promotion is allowed | tally | 50 Discord members [A] |
| Promotional content | 10 private Minecraft clips (task 6), with nothing published without OK | tally | 3 clips friends would share |
| Legal and ops | Rename, guardian decision, compliance minimum (tasks 1, 2, 4) | tally, guardian, Claude | See [LEGAL_COMPLIANCE_CHECKLIST.md](LEGAL_COMPLIANCE_CHECKLIST.md) |

**Exit criteria:** as listed in the overview table. If fewer than 100 waitlist sign-ups by day 30, run the "fix the hook" loop in [RISK_REGISTER.md](RISK_REGISTER.md) (new clips and a new headline) before moving on.

## Phase 2: Closed alpha (M2)

**Goals:** prove the first session is magical and repeatable without our paying for AI (Free mode: own key, NVIDIA free API, offline Ollama).

**Entry criteria:** Phase 1 exit gate; crash reporting live (task 5); installer tested on tally's PC (task 3).

| Activity | How | Metric |
|---|---|---|
| Recruit testers | 20–30 testers from the waitlist and Discord, chosen across GPU types (at least 5 with integrated graphics) | 25 installs |
| Feedback mechanisms | #feedback channel, a 5-question survey after day 7, and a 15-min call with 5 testers | ≥15 survey answers |
| Monitor bugs and usage cost | Sentry (free, 5k errors/mo [V]); PostHog opt-in events (free, 1M events [V]); OpenAI project budget alert for the few testers on a NAMI-paid key | Crash-free sessions ≥95% |
| Measure onboarding | Funnel: install → welcome done → first chat → first voice call or Minecraft join | Activation ≥40% |
| Validate core | Minecraft co-op, screen watching, clip button, voice | ≥60% of activated testers make a clip [A] |

**Exit criteria:** activation ≥40%, D7 ≥25%, crash-free ≥95%, measured cost per voice minute (replaces the $0.03 estimate in TIERS).

## Phase 3: Public beta (M3)

**Goals:** the first money from real customers, with honest "beta" labels.

**Entry criteria:** Phase 2 exit; payment provider decided and tested (task 10); guardian owns the live accounts [R]; legal pages filled and reviewed [R].

| Activity | How | Metric |
|---|---|---|
| Expand user base | Open the waitlist in batches of 100; post clips (with OK) | 500 installs [A] |
| Initial monetization | Founder's Pack $29.99 (beta only, end date announced in advance, no countdown timers) [D], app $9.99, Plus/Gamer | ≥30 paying customers |
| Test conversion | Waitlist → buyer; buyer → plan attach | Attach ≥5% [A] |
| Collect testimonials | Ask happy testers for a quote and clip permission (written consent) | ≥5 usable |
| Improve performance and retention | Fix the top 5 crash groups and the top onboarding drop-off | D30 ≥10% [A] |

**Exit criteria:** ≥30 payers, refunds <10%, sub gross margin ≥55% measured from Stripe and OpenAI data.

## Phase 4: Commercial launch (M4)

| Activity | How |
|---|---|
| Launch on relevant platforms | Own website first [D]. Steam page "coming soon" and wishlists (Steam Direct fee $100 [V], spend needs OK). Product Hunt only if a hunter and assets are ready |
| Creator partnerships | 3–10 small Minecraft/VTuber creators with free keys and an affiliate code. Paid deals only inside the approved budget ([EXECUTION_PLAN.md](EXECUTION_PLAN.md)) |
| Marketing campaigns | Campaigns 1–5 from [GO_TO_MARKET_STRATEGY.md](GO_TO_MARKET_STRATEGY.md) |
| Payment systems | Switch Stripe (or Paddle) to live, in the guardian's name, after one real self-purchase test |
| Monitor infrastructure | UptimeRobot (free, 50 monitors [V]), Cloudflare analytics, OpenAI budget alerts at 50/80/100% |
| Customer support | Crisp free (2 seats [V]) or email routing; reply within 48 h; refund policy as published |

## Phase 5: Postlaunch growth (M5–M12)

| Activity | How |
|---|---|
| Optimize funnels | One experiment a week from [BUSINESS_BACKLOG.md](BUSINESS_BACKLOG.md), revenue experiments section |
| Improve retention | Weekly recap video, new outfits each month (no FOMO), Minecraft challenge rotations |
| Expand partnerships | Creator affiliate program; later the Steam Workshop |
| Additional revenue streams | Cosmetic packs (M5), voice top-ups (M6, only after usage data), annual plans (M5), Streamer tier (M9+ only if data supports it) |
| Scale infrastructure | Cloudflare Workers paid plan ($5/mo, 10M requests [V]) when the free 100k requests/day nears 70% |
| Reinvest profits | 50% of net profit to marketing tests, 30% to cash reserve, 20% to tools/legal [D] |

---

## Day-by-day plan: first 30 days (adjustable)

About 1–3 hours a day assumed [A]. "OK" means tally approves before anything goes public or costs money.

| Day | Focus | Concrete output |
|---|---|---|
| 1 | Kick-off | Read EXECUTIVE_SUMMARY; approve or edit the 10 tasks; tell a parent or guardian about task 2 |
| 2 | Task 3 | Run NAMI from Documents\NAMI on the PC; note fps in the debug panel (D-4) |
| 3 | Task 1 | Claude drafts 10 name ideas; tally shortlists 3 |
| 4 | Task 1 | Free searches: USPTO, EUIPO, Steam store, domain availability; record in the decision log |
| 5 | Task 3 | One capped OpenAI key (project budget $10, needs OK): one 5-min voice call, one Minecraft session; note cost |
| 6 | Task 2 | Conversation with guardian: who owns Stripe/Steam/bank; list questions for a legal/tax consult |
| 7 | Review | First weekly review (template in BUSINESS_BACKLOG); pick the final name or keep searching |
| 8 | Task 4 | Claude opens the compliance PR (AI disclosure, 3-hour reminder, crisis protocol, age gate) |
| 9 | Task 6 | Record 3 Minecraft clips with the clip button |
| 10 | Task 8 | Write the interview script; book 5 interviews (Discord friends) |
| 11 | Task 5 | Claude opens the Sentry + PostHog PR (opt-in, anonymous) |
| 12 | Task 8 | Interviews 1–3 |
| 13 | Task 6 | 4 more clips; show all to 5 friends privately; note which get rewatched |
| 14 | Review | Weekly review; merge compliance PR if tests pass and tally OKs |
| 15 | Task 7 | Claude prepares landing page and waitlist (test mode) using the new name |
| 16 | Task 8 | Interviews 4–6 |
| 17 | Task 7 | tally reviews landing copy; decide domain (≈$11.17/yr .com [V], needs OK) |
| 18 | Task 6 | 3 more clips (10 total); pick the best 3 |
| 19 | Task 8 | Interviews 7–9 |
| 20 | Task 7 | With OK: deploy landing page + waitlist; reserve social handles |
| 21 | Review | Weekly review; first waitlist numbers |
| 22 | Task 10 | Ask Stripe whether the Managed Payments 3.5% stacks on card fees; compare Paddle 5% + $0.50 [V] |
| 23 | Task 8 | Interviews 10–12 |
| 24 | Task 9 | Alpha sign-up form; pick 20–30 testers (5+ on integrated graphics) |
| 25 | Content | With OK: first public clip post (one platform) |
| 26 | Task 8 | Interviews 13–15; Van Westendorp results |
| 27 | Task 10 | Merge PR 9 in test mode; test buy → key → plan → cancel → refund |
| 28 | Review | Weekly review; Phase 1 exit check |
| 29 | Task 9 | Send alpha invites with installer and Free mode guide |
| 30 | Retro | Month-1 retro; update CORE_FACTS with real numbers (voice $/min, fps, waitlist conversion) |

## Weekly plan: weeks 1–13

| Week | Phase | Main deliverables | Gate metric |
|---|---|---|---|
| 1 | P1 | Name shortlist; Windows check; first real cost measurement | App runs on the PC |
| 2 | P1 | Compliance PR; guardian decision; clips 1–7; interviews 1–3 | Compliance tests pass |
| 3 | P1 | Sentry/PostHog; landing page ready; interviews 4–9 | Landing approved |
| 4 | P1 | Landing live (OK); waitlist; interviews 10–15; payments test | ≥200 sign-ups target; exit gate |
| 5 | P2 | Alpha invites (25); onboarding funnel live | ≥20 installs |
| 6 | P2 | Fix top crash groups; first survey | Crash-free ≥95% |
| 7 | P2 | Tester calls; clip contest inside Discord (no prizes needing money) | ≥60% of activated testers clip |
| 8 | P2 | Alpha retro; set real voice $/min in TIERS | Activation ≥40%, D7 ≥25% |
| 9 | P3 | Legal pages reviewed [R]; live payments in guardian's name (OK) | Live test purchase OK |
| 10 | P3 | Open beta batch 1 (100); Founder's Pack on sale | First paying customer |
| 11 | P3 | Batch 2 (100–200); testimonials | ≥10 payers |
| 12 | P3 | Fix top drop-off; Steam page drafted (submit only with OK) | ≥30 payers |
| 13 | P3→P4 | Launch prep: creator list, press kit, support macros | Exit gate met |

## Monthly plan: months 1–12

| Month | Focus | Targets (realistic scenario, [A]) |
|---|---|---|
| M1 | Validation, compliance, rename | 200 waitlist, 15 interviews |
| M2 | Closed alpha | 25 testers, activation ≥40% |
| M3 | Public beta + Founder's Pack | ≥30 payers |
| M4 | **Commercial launch** on own site | 200 app buyers (model input), attach 8% |
| M5 | Annual plans; first cosmetic pack; creator affiliates | +12% new buyers MoM |
| M6 | Voice top-ups (only if data shows demand); Steam page live and collecting wishlists | Churn ≤9% |
| M7 | Steam release (needs OK; Steam billing for plans) | Steam ≈50% of buyers (model) |
| M8 | Retention: recap videos, challenge rotation | D30 ≥10% |
| M9 | Streamer tier decision (only if ≥10% of subs hit the cap) | Decision logged |
| M10 | Localization test (one language) if analytics show non-English demand | — |
| M11 | Seasonal campaign without FOMO (announced end dates) | — |
| M12 | Year review: keep, pivot or stop rules from RISK_REGISTER | Compare actuals vs the three scenarios |
