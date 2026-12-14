# Business performance dashboard (specification)

Prepared 2026-12-14. This document describes the dashboard. Nothing has been built or deployed.
Labels: **[V]** verified · **[A]** assumption (each threshold below is our starting guess; replace it after the beta) · **[D]** decision · **[R]** review.

Important: public benchmarks for companion-app conversion, churn or retention **were not found** (research/market.md, §3). Every target here is an **[A]**, to be re-set from our own beta data in M3.

## Data sources

| Source | What it gives | Cost |
|---|---|---|
| **PostHog** (opt-in, anonymous install ID; no chat content ever) | Installs, activation events, DAU/MAU, retention cohorts, feature use, funnel | Free up to 1M events/mo [V] |
| **Stripe** (or Paddle) dashboard / CSV export | Orders, subscriptions, MRR, churn, refunds, disputes, fees | Included in fees |
| **Steamworks** (from M7) | Units, wishlists, refunds, regional sales, reviews | Included in the 30% share |
| **OpenAI project usage** (the plan key's project) | AI cost per day / model | — |
| **Website D1** (`spend` per licence key, already in PR 9) | AI spend per subscriber vs budget cap | Free tier [V] |
| **Cloudflare analytics** | Site visits, requests, Worker errors | Free |
| **Sentry** | Crash-free sessions, error groups | Free, 5k errors/mo [V] |
| **Campaign sheet** (manual) | Spend, views, clicks per campaign / UTM | — |
| **Support inbox / survey** | Tickets, CSAT, NPS-style "would you recommend" | Free (Crisp, 2 seats [V]) |

## Metrics

Reference values used below come from CORE_FACTS. The blended subscription ARPU is 0.7 × $4.99 + 0.3 × $9.99 = **$6.49/mo**. The blended subscription contribution, from average usage, is 0.7 × $3.04 + 0.3 × $6.17 = **$3.98/mo**.

| Metric | Definition / formula | Source | Target (success) | Warning | Corrective action |
|---|---|---|---|---|---|
| DAU | Unique installs with ≥1 session that day | PostHog | Rising week over week | 2 weeks flat or down | Check the latest release for crashes; ship a content drop (outfit / MC challenge) |
| MAU | Unique installs with ≥1 session in 30 days | PostHog | DAU/MAU ≥20% [A] | <10% | Improve reasons to return: recap video, new challenges (no streaks or guilt) |
| New registrations | New licence keys (paid) + new Free-mode installs | Stripe/D1 + PostHog | Per scenario in xlsx | <70% of the scenario for 2 weeks | Re-run the best clip campaign; review landing conversion |
| Activation rate | Installs that, within 24 h, finish the welcome **and** do a voice call or Minecraft join, ÷ installs | PostHog | ≥40% [A] | <25% | Watch 5 session recordings (opt-in only); simplify onboarding; add a "join my Minecraft" one-click guide |
| Paying customers | Unique buyers (app, Founder's Pack, plans, cosmetics) to date | Stripe + Steam | Scenario | — | — |
| Subscription conversion | New subs in month ÷ new app buyers in month (attach) | Stripe | 8% realistic [A] | <4% | Test the plan offer at the moment Free mode hits a limit; show what Gamer adds (voice minutes) honestly |
| MRR | Σ active monthly subs × price + Σ annual subs × price/12 | Stripe (+ Steam subs later) | Scenario | <80% of scenario for 2 months | See the milestone plays in EXECUTION_PLAN |
| Churn rate | Subs cancelled in month ÷ subs at start of month | Stripe | ≤9% [A] | >12% | Exit survey; check whether churners hit their cap or never used voice; consider annual-plan offer |
| D1 / D7 / D30 retention | % of an install cohort with a session on day 1 / 7 / 30 | PostHog | ≥40% / ≥25% / ≥10% [A] | <25% / <12% / <5% | D1: onboarding. D7: content variety. D30: memory and recap features |
| CAC | Paid marketing + creator spend in month ÷ new buyers that month (blended); also per channel with UTM | Campaign sheet + Stripe | ≤ $4 per buyer (LTV ÷ 3) [A] | > $6 | Stop the channel; shift to organic clips |
| LTV (buyer) | App contribution + attach × sub LTV + cosmetics. ≈ $7.51 (50/50 site/Steam) + 0.08 × ($3.98 ÷ 0.09 = $44.2) + ~$0.85 ≈ **$11.9** [A] | xlsx | ≥ 3 × CAC | < 2 × CAC | Raise attach or reduce churn before spending |
| Infrastructure costs | Cloudflare + domain + tools per month | Invoices | ≤ $0.10 per active user [A] | > $0.25 | Check request volume; cache; drop unused tools |
| API (AI) costs | OpenAI cost for plan keys ÷ active subs; % of subs hitting the cap | OpenAI usage + D1 spend | Avg ≤ 50% of budget; ≤15% at cap [A] | Avg >70%, or >25% at cap | Use a cheaper model for routine lines (gpt-6-luna $0.10/$0.50 [V]); prompt caching; review the voice share |
| Gross margin | (Revenue − payment/MoR fees − store fees − AI − infra) ÷ revenue | xlsx | Subs ≥60%; total ≥55% [A] | <45% | Same as AI costs; review pricing |
| Net profit | Gross profit − opex (tools, legal, marketing) | xlsx | Positive from the first month after launch (realistic) [A] | 3 months negative after M6 | Cut paid marketing; keep only free channels |
| Customer satisfaction | Avg of 1–5 in-app rating after day 7; Steam review % | Survey / Steam | ≥4.2/5; Steam ≥85% positive [A] | <3.8; <70% | Read every 1–2 star answer; fix the top theme within a sprint |
| Campaign performance | Per campaign: views, clicks, sign-ups/buyers, cost per buyer | Campaign sheet + UTM | Cost per buyer ≤ $4 | > $6, or <1% click→sign-up | Kill or rework the creative after 2 tests |
| Support load | Tickets ÷ 100 active users; first reply time | Inbox | ≤3 per 100; ≤48 h | >6; >72 h | Write a FAQ / macro for the top 3 questions |
| Refund + dispute rate | Refunds ÷ orders; disputes ÷ orders | Stripe | <5%; <0.5% | >10%; >0.75% | Check the store description is honest; fix install failures |
| Crash-free sessions | Sessions without a crash ÷ sessions | Sentry | ≥98% after launch | <95% | Hotfix the top crash group before any marketing |

## Review cadence

- **Daily (2 minutes, from launch):** OpenAI spend vs budget alert, Stripe sales, Sentry new issues.
- **Weekly (Sunday review):** all the tiles below, against last week.
- **Monthly:** full table, actuals copied into FINANCIAL_PROJECTIONS.xlsx ("Actuals" columns), scenario comparison.
- **Quarterly:** keep, pivot or stop check (RISK_REGISTER criteria).

## Layout (one page)

1. **Row 1, money:** MRR, new buyers (week), attach %, churn %, net profit (month to date).
2. **Row 2, users:** DAU, MAU, DAU/MAU, activation %, D1/D7/D30 cohort mini-table.
3. **Row 3, costs:** AI $/sub, % subs at cap, infra $, gross margin %.
4. **Row 4, growth:** top 5 campaigns (cost per buyer), CAC, LTV:CAC.
5. **Row 5, health:** crash-free %, support first-reply time, CSAT, refund %.

Each tile shows the value, the target, and a colour (green: target met; amber: between target and warning; red: past warning), plus a link to its corrective action above.

## Building it cheaply (when tally approves)

- **Phase 1–3:** a tab in FINANCIAL_PROJECTIONS.xlsx (or a Google Sheet) filled in by hand on Sundays from the Stripe, PostHog and OpenAI dashboards. Cost $0.
- **From launch:** a private Claude artifact page that tally pastes weekly CSV exports into. It shows the five rows above with thresholds. Cost $0. It is not connected to live keys, so no secret ever leaves the dashboards.
- **Later (only if >1k payers):** PostHog dashboards plus a small read-only Worker that summarises D1 spend. Revisit then.
