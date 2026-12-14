# Pricing model

Status: [D] recommendation. Source numbers: [research/CORE_FACTS.md](research/CORE_FACTS.md) §3–4,
prices verified in [research/prices.md](research/prices.md). The code side (licence keys, plans,
budgets, daily share, voice share) already exists in PR 9 (`website/wrangler.toml` → `TIERS`);
this document sets the prices and rules, it doesn't add billing code.

## 1. Price sheet

| Tier | Price | What you get | AI cost to us |
|---|---|---|---|
| **Free mode** (inside the app) | included with the app | All features with **your own** brain: own OpenAI/Anthropic key, NVIDIA free API key, or offline Ollama. Free call path (local Whisper + Piper opt-in) | $0 |
| **App** (one-time) | **$9.99** site and Steam | The app, all non-cosmetic features, updates for v1.x, $0.50 one-time AI starter credit [D] | ≤ $0.50 once |
| **Plus** (entry plan) | **$4.99/mo** or **$49.99/yr** (new) | gpt-6.2-sol chat, voice calls (realtime-2.1-mini), screen looks, Minecraft talk. AI budget **$2.50/mo** ≈ 600 messages or ≈50 voice minutes | ≤ $2.50/mo |
| **Gamer** (premium plan) | **$9.99/mo** or **$99.99/yr** (new) | gpt-6.3-astra (smarter), same features. AI budget **$5.50/mo** ≈ 500 messages or ≈110 voice minutes | ≤ $5.50/mo |
| **Streamer** (power, later) | $19.99/mo | budget ~$11, co-host heavy use | ≤ ~$11/mo |
| **Founder's Pack** (beta only) | **$29.99** one-time | App + 3 months Plus + founder outfit + name in credits | ≤ $7.50 + $0.50 |
| **Cosmetic packs** | $1.99–$4.99 | Outfits, rooms, pets. Looks only | $0 |
| **Voice top-up** (phase 2) | e.g. $2.99 ≈ 60 min | Only after a month of real usage data | ≈ $1.80 at $0.03/min [A] |

Message and minute counts come from TIERS (`approx_messages`) and $0.03/min voice estimate
[A, to verify on the first OpenAI bill]. Steam-sold plans use the smaller Steam budgets already in
TIERS ($2.00 Plus, $4.50 Gamer) because Valve takes 30%.

## 2. Free tier limits (Free mode)

Free mode is not a crippled demo; it's the "bring your own brain" path that keeps PC players happy
and costs us nothing.

- Unlimited use with the player's own key or local model. The player pays their provider directly.
- NVIDIA free API: the player's own key and NVIDIA's own limits (we don't proxy it). Risk: NVIDIA
  can change that tier at any time — see [RISK_REGISTER.md](RISK_REGISTER.md).
- Offline Ollama: quality depends on the PC; the built-in speed test warns when it's too slow.
- What Free mode doesn't include: our cloud plan budget. That's the only "limit".
- A **free Steam demo** (later, phase 4–5, e.g. for Steam Next Fest): the room, chat in Free mode,
  one Minecraft session. Decide after launch data.

## 3. Trials, early-adopter offers and the Founder's Pack

| Offer | Rule | Why |
|---|---|---|
| No free trial of paid plans [D] | The app already has Free mode; a plan trial is an abuse magnet (fresh keys = free AI) | Protects margin |
| $0.50 AI starter credit per app purchase [D] | One-time, per licence key, expires never, can't be transferred | Lets buyers feel the plan quality without a trial; worst cost $0.50 |
| Founder's Pack $29.99 [D] | Sold only from closed alpha until commercial launch. End date announced in advance; no timer, no "only X left" | Rewards early believers; funds launch costs |
| Waitlist launch discount | e.g. app $7.99 for waitlist sign-ups in launch week [D, optional] | Converts the waitlist; one honest, announced window |
| Founder price lock | Founders keep $4.99/$9.99 plan prices even if list prices rise later | Trust, no cost today |

California ARL: any trial longer than 31 days needs a reminder 3–21 days before conversion; we
avoid trials, so this mostly doesn't apply [V, legal.md §3] [R].

## 4. Annual discount

Annual = **2 months free** (~17% off): Plus $49.99, Gamer $99.99. The AI budget stays **per
month** (not 12× up front), so an annual subscriber can't burn a year of budget in a week. Stripe
fee per annual sale is lower as a share (the $0.30 fixed fee is paid once).

## 5. Upgrade incentives (honest ones only)

1. At 80% of the month's budget, the app shows: "You've used 80% of this month's AI. It resets
   on <date>. Gamer has about 2× the budget." No nagging beyond that one notice per month.
2. Annual offered at checkout and once in the account page.
3. Founders and Plus users see a side-by-side sample of Gamer replies in the plan page (static).
4. Graceful downgrade the other way: when a plan ends, the app falls back to Free mode and keeps
   memories, outfits, rooms, clips and achievements.
5. Never: "Nami is sad you downgraded", streak loss, timers, or locking memories.

## 6. Heavy-user protection (already built in PR 9; values are [D])

| Control | Plus | Gamer | Where |
|---|---|---|---|
| Monthly AI budget (hard stop) | $2.50 | $5.50 | TIERS `budget_usd` |
| Max share in one day | 25% ($0.63) | 25% ($1.38) | TIERS `daily_share` |
| Max share on live voice | 60% ($1.50 ≈ 50 min) | 60% ($3.30 ≈ 110 min) | TIERS `voice.share` |
| Price table used to meter | sol $2/$0.10/$10 | astra $8/$0.40/$40 | TIERS `price` (matches [V] 2026-12-14 page) |
| What happens at the cap | Plan pauses until reset; the app offers Free mode (own key/offline) | same | app + proxy |

PR 9 also has a per-minute request rate limit (`website/functions/_lib/allowance.ts`, HTTP 429) and
metered realtime minutes (`api/ai/v1/realtime/minutes.ts`). The sales thread is wiring the same
budgets into vision and Minecraft now; nothing here duplicates that.

**Worked worst case (Plus, website, international card, MoR fees stacked):**

| Line | $ |
|---|---|
| Price | 4.99 |
| Card 2.9% + $0.30 | −0.45 |
| International + currency conversion 2.5% | −0.12 |
| Stripe Managed Payments 3.5% (assumed additive) | −0.17 |
| Stripe Billing 0.7% | −0.03 |
| AI at the full cap | −2.50 |
| Infra (Workers, D1, email) | −0.05 |
| Support (0.05 tickets × ~10 min, founder time) | ~0 cash |
| **Contribution** | **+1.67 (33%)** |

Gamer same case: 9.99 − 0.59 − 0.25 − 0.35 − 0.07 − 5.50 − 0.05 = **+3.18 (32%)**.
Even if every subscriber maxes out, each still covers its own cost. If OpenAI doubles prices, the
budgets (in dollars) stay the same; players just get fewer minutes — a value risk, not a cash risk.

## 7. Per-user cost to serve (monthly, realistic usage = 50% of budget [A])

| Cost line | Free-mode owner | Plus | Gamer | Source |
|---|---|---|---|---|
| AI API | $0 | $1.25 | $2.75 | [A] usage, [V] prices |
| Payments (domestic, MoR stacked) | $0 after purchase | $0.65 | $1.02 | [V] Stripe |
| Cloudflare Workers / D1 (proxy, licence checks) | ~$0.001 | ~$0.01 | ~$0.01 | [V] $0.30/M requests after 10M |
| Storage (licence rows; memories stay on the PC) | ~$0 | ~$0 | ~$0 | [V] D1 free 5 GB |
| Bandwidth (installer + updates from R2) | $0 egress | $0 | $0 | [V] R2 egress free |
| Email (keys, receipts, reminders) | ~$0 (Resend free 3k/mo) | ~$0 | ~$0 | [V] |
| Crash reporting / analytics | ~$0 (free tiers) | ~$0 | ~$0 | [V] Sentry, PostHog free |
| Support | founder time | founder time | founder time | [A] 0.05 tickets/user/mo |
| **Total cash cost** | **≈$0** | **≈$1.92** | **≈$3.79** | |

One-time app purchase costs us $0.94 in fees (site) or $3.00 (Steam 30%), plus the $0.50 starter
credit. Fixed costs (domain, Workers $5 plan, code signing) are in
[INFRASTRUCTURE_COSTS.md](INFRASTRUCTURE_COSTS.md).

## 8. Website vs Steam

| | Website (PR 9) | Steam |
|---|---|---|
| App net | $9.05 (domestic, MoR) | $6.99 (30% share) [V] |
| Plans | Stripe subscriptions, full budgets | Must use Steam billing/Wallet for in-game purchases; Steam subscriptions "not fully supported" and price can't rise [V]; smaller budgets ($2.00/$4.50) |
| Cosmetics | Stripe | Steam microtransactions/DLC (30%) |
| Discovery | Ours to drive | Wishlists, Next Fest, algorithm |
| Tax | MoR handles | Valve handles |
Plan: website first (higher margin, faster), Steam page + wishlists from public beta, Steam sales
from commercial launch. Never put a Stripe link inside the Steam build.

## 9. Regional pricing

- **App:** use Valve's recommended regional prices on Steam. On the website, start USD-only, add
  Stripe's local-currency pricing later (each extra currency conversion costs +1% [V]).
- **Plans:** AI cost is in USD, so regional discounts must shrink the budget with the price
  (e.g. a $2.99 Plus in a lower-income region gets a $1.50 budget). Don't launch regional plan
  prices until there's demand data.
- EU/UK: show VAT-inclusive prices (the MoR handles VAT) [R].

## 10. Price review rule

Review prices monthly in the sprint review. Change list prices only with 30 days' notice to
subscribers (CA ARL needs 7–30 days' notice of price changes [V, legal.md §3]); founders keep
locked prices.
