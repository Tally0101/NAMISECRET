# Executive summary

*2026-12-14 · working name NAMI · plan only: nothing here has been spent, published, signed or deployed.*
Labels: **[V]** verified with a source · **[A]** our assumption · **[D]** decision awaiting tally's OK · **[R]** needs a lawyer/accountant.
Shared numbers live in [research/CORE_FACTS.md](research/CORE_FACTS.md); the model is [FINANCIAL_PROJECTIONS.xlsx](FINANCIAL_PROJECTIONS.xlsx); the investor deck is at https://claude.ai/artifact/JaLQRkpEMj8wXNm4UhEBAG (source in [pitch-deck/](pitch-deck/)).

## The business in one paragraph
NAMI is a Windows app with a 3D anime companion who **plays games with you**. She joins your
Minecraft world as her own player, watches your screen, talks by voice, joins Discord calls and
co-hosts streams. She also turns your sessions into short clips. Customers pay **$9.99 once** for
the app, which includes a Free mode (your own key, NVIDIA's free API, or offline). An optional
**Plus ($4.99/mo)** or **Gamer ($9.99/mo)** plan covers the AI, with hard cost caps. Cosmetics
($1.99–4.99) add a little. Growth comes from the clips the product makes, from small streamers and
from referrals, not from paid ads [D].

## What the audit found
- **Feature-rich, verification-poor.** 20+ features are built and tested headless (348 backend and 192
  frontend tests). Nothing has run live on Windows with real keys yet, and the installer is untested.
  The website and plans exist in PR 9 (test mode) [V repo].
- **Unique selling point:** one persistent character who plays with you, remembers you and makes
  the clip. Chat companions don't play. Minecraft bots (Player2, Mindcraft) have no character.
  Gaming Copilot and Sidekick are assistants. Tencent's Eciyuan is the closest copy, and it is
  China-only for now [V market.md].
- **Freeze** the phone page, duo, sing, watch party, mini-games, garden and the online Workshop.
  Market five things: Minecraft co-op, screen reactions, voice, clips and stream co-host.
- **Four launch blockers:**
  - **The name.** "NAMI" is a registered USPTO mark of the National Alliance on Mental
    Illness (Reg. 8248915, covers software) [V][R].
  - **Companion-chatbot law features.** The app needs an AI-disclosure notice repeated every 3
    hours, a crisis protocol with 988 referral, an 18+ gate and no dependency mechanics. CA and NY
    laws are in force; WA and OR follow from 2027-01-01 [V][R].
  - **A guardian must own the Stripe account** while tally is under 18 [V][R].
  - **The avatar licence.** The current VRM is licensed personal non-profit only [V].

## Market (bottom-up)
- **TAM:** about $650M/yr in consumer companion-app spend. Appfigures measured H1 2026 [V]; doubling it
  for a full year is our assumption [A].
- **SAM:** about 336k potential payers, roughly $5–6M/yr [A].
- **SOM:** 5k–30k paid units, roughly $50k–300k gross in years 1–2 [A].
- We do not use Grand View's $48B figure, which counts more than consumer spend.
- **Competitor prices:** c.ai+ $9.99, Nomi $15.99, Kindroid about $13.99 (its free tier ended in
  Oct 2026), Grok companions $30, MateEngine $5.49 one-time with 97% positive reviews [V].

## Money
| | Price | Contribution per unit (avg / worst case at the AI cap) |
|---|---|---|
| App (website) | $9.99 | $8.53 |
| App (Steam) | $9.99 | $6.49 |
| Plus | $4.99/mo | $3.04 / $1.79 |
| Gamer | $9.99/mo | $6.17 / $3.42 |

The hard AI budgets (already in the PR 9 code) mean a heavy user can never cost more than they pay.
A buyer is worth about **$10–17 over their lifetime**, so paid acquisition must stay **under about $4
a buyer** [A]. Prices were verified on 2026-12-14 [V prices.md]. OpenAI's cached pages disagreed on
the gpt-6.2-sol price, so recheck it live.

## 24-month model (assumptions, not forecasts)
| Scenario | MRR M12 | MRR M24 | 24-month revenue | App owners M24 |
|---|---|---|---|---|
| Conservative | $112 | $273 | $28.7k | 2.4k |
| Realistic | $1.1k | $5.1k | $221k | 16.4k |
| Aggressive | $8.1k | $79.6k | $2.08M | 135k |

- Fixed costs are about $12–70 a month and tally's time is unpaid. That is why every scenario is
  profitable from the launch month.
- **The swing factor is how many people buy the app in the first month.** The plans contribute
  much less.
- No public conversion or churn data exists for companion apps. The beta replaces these guesses.

## Recommendation
1. Bootstrap. Spend $0–100 until the beta shows people pay.
2. Sell on the website first, through a merchant of record (Stripe Managed Payments or Paddle). Steam
   follows in month 7.
3. Launch publicly in month 4, after a 2-month validation and a closed alpha.
4. Gates (from [RISK_REGISTER.md](RISK_REGISTER.md)): continue if the alpha reaches **at least 40%
   activation**, the beta keeps **15% or more of users at day 30**, and **at least 4% of buyers take a
   plan**. Otherwise narrow to Minecraft or stream co-host, or stop.

## First ten tasks
| # | Task | Owner | When |
|---|---|---|---|
| 1 | Pick a new product name: three candidates, free trademark and domain checks | tally + Claude | week 1 |
| 2 | Decide the business setup with a parent or guardian: who owns Stripe, Steam, OpenAI and the bank account; one low-cost legal and tax consult (needs OK to spend) | tally + guardian | week 2 |
| 3 | Windows reality check on tally's PC: open items D-1 to D-4, the installer, one real voice call and one Minecraft session with a capped key | tally + Claude | week 1 |
| 4 | Compliance minimum in the app: AI notice every 3 hours, crisis protocol with 988, 18+ gate, no-dependency tests | Claude (PR) | week 2 |
| 5 | Crash reporting (Sentry, free) and opt-in anonymous analytics (PostHog, free) | Claude (PR) | week 2 |
| 6 | Record 10 Minecraft clips and test them privately with 5 friends | tally | week 2 |
| 7 | Landing page and waitlist on the PR 9 site; deploy only with OK | Claude + tally | week 3 |
| 8 | 15 customer interviews and a price test | tally | weeks 2–4 |
| 9 | Closed alpha with 20–30 testers, Free mode only | tally + Claude | weeks 3–6 |
| 10 | Confirm whether the payment fees stack, merge PR 9 in test mode, run buy, cancel and refund end to end | Claude + guardian | weeks 3–4 |

Step-by-step instructions for each task are in [EXECUTION_PLAN.md](EXECUTION_PLAN.md). Full reasoning is in [MASTER_BUSINESS_PLAN.md](MASTER_BUSINESS_PLAN.md).
