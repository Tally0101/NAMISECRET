# Business backlog, experiments, decision log and sprint templates

Prepared 2026-12-14. Labels: **[V]** verified · **[A]** assumption · **[D]** decision waiting for tally's OK · **[R]** needs professional review.
Week numbers count from tally's OK (week 1 = M1 week 1). Owners: **T** = tally, **G** = parent/guardian, **C** = Claude thread.

## Scoring

Each item is scored 1–5 on four things:
- **Rev** = revenue potential
- **Cust** = customer impact
- **Risk** = risk reduction
- **Eff** = effort (5 = most work)

**Score = Rev + Cust + Risk − Eff.** Ties go to whichever unblocks more items. The first ten tasks (CORE_FACTS §8) are marked ★.

## 1. Product backlog (compliance + MVCP gaps from the audit)

| ID | Item | Rev | Cust | Risk | Eff | Score | Owner | Deadline | Success metric |
|---|---|---|---|---|---|---|---|---|---|
| P-1 ★4 | AI disclosure at start + every 3 h ("I'm an AI, not a human"), all users (CA SB 243, NY Art. 47) [R] | 1 | 3 | 5 | 2 | **7** | C | wk 2 | Test proves the notice appears at start and at 3 h |
| P-2 ★4 | Crisis protocol: detect self-harm signals, respond with care, show 988 / local line; anonymous counter; publishable protocol page [R] | 1 | 5 | 5 | 3 | **8** | C | wk 2 | Unit tests on fixed phrases; protocol page drafted |
| P-3 ★4 | 18+ neutral age gate at first launch; under-age → no data stored [R] | 1 | 2 | 5 | 1 | **7** | C | wk 2 | Gate cannot be skipped; no data written before it |
| P-4 ★4 | No-dependency tests: prompt rules + tests that she never guilt-trips leaving, claims sentience or "needs" the user (WA/OR from 2027-01-01) [R] | 1 | 3 | 5 | 2 | **7** | C | wk 2 | Tests in backend suite |
| P-5 ★3 | Windows reality check D-1..D-4 + installer on tally's PC | 3 | 5 | 5 | 2 | **11** | T+C | wk 1 | fps, install and voice cost recorded |
| P-6 ★5 | Sentry crash reporting + opt-in PostHog events (no chat content) | 2 | 3 | 4 | 2 | **7** | C | wk 2 | Events visible in test project |
| P-7 | Rename in app, installer, site (after ★1) | 2 | 2 | 5 | 3 | **6** | C | wk 4 | No "NAMI" product string left (character name per legal advice) |
| P-8 ★10 | Merge PR 9 in test mode; buy → key → plan → cancel → refund e2e | 5 | 3 | 3 | 2 | **9** | C+G | wk 4 | Full test loop passes |
| P-9 | Subscription flows for ROSCA + California ARL: unchecked consent, annual reminder email, online cancel, consent records [R] | 3 | 3 | 5 | 3 | **8** | C | wk 8 | Checklist items in LEGAL_COMPLIANCE_CHECKLIST ticked |
| P-10 | EU withdrawal waiver checkbox + email confirmation (if not using a merchant of record that handles it) [R] | 2 | 2 | 4 | 2 | **6** | C | wk 9 | — |
| P-11 | Commercial avatar: tally re-exports VRoid model with commercial settings; PR 12 checker passes | 4 | 4 | 5 | 2 | **11** | T | wk 6 | `nami.avatar_release` passes |
| P-12 | Code signing (Azure Artifact Signing if eligible, price unverified [V]) | 3 | 3 | 3 | 2 | **7** | G+C | wk 12 | No SmartScreen block on clean PC |
| P-13 | Onboarding: one-click "Nami joins my Minecraft" guide | 4 | 5 | 1 | 3 | **7** | C | wk 7 | Activation ≥40% |
| P-14 | Third-party consent: Discord bot announces itself + opt-in; Twitch co-host stores no recordings [R] | 1 | 2 | 4 | 2 | **5** | C | wk 8 | Announcement + opt-in tested |
| P-15 | "Labs" switch: hide phone page, duo, sing, watch party, mini-games, garden, workshop sharing | 1 | 2 | 3 | 2 | **4** | C | wk 6 | Default UI shows only MVCP features |
| P-16 | Machine-readable AI marking question for voice output (EU AI Act Art. 50) [R] | 0 | 1 | 3 | 2 | **2** | C+lawyer | wk 12 | Counsel answer logged |
| P-17 | "NOT AN OFFICIAL MINECRAFT PRODUCT" + naming rules on site, store and app | 0 | 1 | 4 | 1 | **4** | C | wk 4 | Disclaimer visible |
| P-18 | Steam build: plans via Steam billing (budgets $2.00/$4.50 already in TIERS) | 4 | 3 | 2 | 4 | **5** | C | M6 | Steam test purchase |

## 2. Business backlog

| ID | Item | Rev | Cust | Risk | Eff | Score | Owner | Deadline | Success metric |
|---|---|---|---|---|---|---|---|---|---|
| B-1 ★1 | New product name: 3 candidates, free USPTO/EUIPO/Steam/domain checks, tally chooses | 2 | 2 | 5 | 2 | **7** | T+C | wk 1 | One name with no live conflict in Class 9/41/42 |
| B-2 ★2 | Guardian decision: who owns Stripe/Steam/OpenAI/bank; book one free/low-cost legal + tax consult (needs OK before spend) [R] | 3 | 1 | 5 | 2 | **7** | T+G | wk 2 | Written structure decision |
| B-3 ★10 | Merchant of record choice: ask Stripe whether the 3.5% Managed Payments fee stacks on card fees; compare with Paddle 5% + $0.50 [V] | 3 | 1 | 4 | 1 | **7** | C+G | wk 4 | Choice logged with fee math |
| B-4 | Fill the legal pages ({{PLACEHOLDERS}}) and get them reviewed [R] | 2 | 2 | 5 | 3 | **6** | T+lawyer | wk 9 | Reviewed versions merged |
| B-5 | OpenAI: separate project for plans, monthly budget + alerts at 50/80/100%, DPA accepted [R] | 2 | 1 | 5 | 1 | **7** | G | wk 8 | Alerts tested |
| B-6 | Per-asset licence list kept current (ASSETS.md + LICENSING.md) | 0 | 1 | 4 | 1 | **4** | C | wk 6 | Release check passes |
| B-7 | Bookkeeping: one spreadsheet + separate account for business money [R] | 1 | 0 | 4 | 1 | **4** | T+G | wk 9 | Monthly close in under 1 h |
| B-8 | Monthly update of FINANCIAL_PROJECTIONS.xlsx with actuals | 1 | 0 | 3 | 1 | **3** | C | monthly from M3 | Variance noted |

## 3. Marketing backlog

| ID | Item | Rev | Cust | Risk | Eff | Score | Owner | Deadline | Success metric |
|---|---|---|---|---|---|---|---|---|---|
| M-1 ★6 | Record 10 Minecraft clips; test privately with 5 friends; publish nothing without OK | 4 | 2 | 3 | 2 | **7** | T | wk 2 | 3 clips friends would share |
| M-2 ★7 | Landing page + waitlist (test mode, Cloudflare free); deploy only with OK | 4 | 2 | 2 | 2 | **6** | C+T | wk 3 | ≥200 sign-ups by day 30 |
| M-3 ★8 | 15 interviews + Van Westendorp price test | 3 | 3 | 4 | 2 | **8** | T | wk 4 | 15 notes; price band |
| M-4 ★9 | Closed alpha, 20–30 testers, Free mode only | 3 | 4 | 4 | 3 | **8** | T+C | wk 6 | Activation ≥40%, D7 ≥25% |
| M-5 | Reserve social handles under the new name (needs OK) | 2 | 1 | 2 | 1 | **4** | T | wk 4 | Same handle on 5 platforms |
| M-6 | Discord server (3 channels) + rules | 2 | 3 | 1 | 1 | **5** | T | wk 3 | 50 members |
| M-7 | Creator shortlist: 30 small MC/VTuber creators (1k–50k followers) | 3 | 1 | 1 | 2 | **3** | C | wk 10 | 30 names with contact route |
| M-8 | Press kit: logo, 6 screenshots, 3 clips, fact sheet | 2 | 1 | 1 | 2 | **2** | C+T | wk 12 | Kit downloadable |
| M-9 | Steam page draft + capsule art (submit only with OK; $100 fee [V]) | 4 | 2 | 1 | 3 | **4** | T+C | wk 12 | Draft ready |

## 4. Revenue experiments

Each experiment runs for at least 2 weeks or 100 exposures, whichever comes later. **Decision rule:** keep the change only if it meets the bar **and** refunds or complaints do not rise.

| ID | Hypothesis | Test | Metric | Cost | Decision rule |
|---|---|---|---|---|---|
| X-1 | Founder's Pack ($29.99) sells to ≥15% of beta buyers | Offer it next to the $9.99 app during beta | Share of buyers choosing it | $0 (AI credit is capped) | ≥15% keep; <5% drop it before launch |
| X-2 | Showing "≈50 voice min/mo" (Plus) vs "≈110" (Gamer) lifts Gamer share | Two plan cards, A/B by week | Gamer share of new subs | $0 | +5 pts → keep |
| X-3 | Plan offer shown when Free mode's NVIDIA call fails or is slow converts better than the settings page | Contextual, dismissible card (shown once, no nagging) | Attach % | $0 | +2 pts → keep |
| X-4 | Annual plans ($49.99/$99.99) cut churn | Offer annual at checkout from M5 | Annual share; 90-day churn | $0 | ≥15% annual share → keep |
| X-5 | A $0.50 starter AI credit raises attach | Credit vs no credit for alternating weeks | Attach %; credit cost | ≤$0.50/buyer | Attach +2 pts and cost < added contribution → keep |
| X-6 | A first cosmetic pack ($2.99) sells to ≥5% of active users | One outfit pack in M5 | Buyers ÷ MAU | $0 | ≥5% → monthly drops; <2% → stop |
| X-7 | Creator affiliate (free key + code) beats paid ads | 10 creators vs $50 Reddit test ($5/day minimum [V]) | Cost per buyer | ≤$100 | Lower cost per buyer wins next month's budget |
| X-8 | Steam regional pricing grows units without lowering revenue | Valve's recommended regional prices at the Steam launch | Revenue per wishlist | $0 | Keep unless net per unit falls >30% with no unit gain |
| X-9 | Voice top-up ($2.99 ≈ 60 min) is wanted by capped users | Offer only to users who hit the cap | Top-up buyers ÷ capped users | $0 | ≥10% → keep |

## 5. Decision log (seeded 2026-12-14; all **[D]** = waiting for tally's OK)

| # | Date | Decision | Why | Status |
|---|---|---|---|---|
| D-1 | 2026-12-14 | Position as a "gaming buddy", never an "AI girlfriend"; audience 18+ | Regulation targets romance and minors (legal.md) | Proposed |
| D-2 | 2026-12-14 | Rename the product before any public launch | USPTO mark of the National Alliance on Mental Illness, Class 9 [V] | Proposed |
| D-3 | 2026-12-14 | Keep App $9.99, Plus $4.99, Gamer $9.99; add annual $49.99/$99.99, Founder's Pack $29.99 (beta only) | CORE_FACTS §3 | Proposed |
| D-4 | 2026-12-14 | No free trial of paid plans; Free mode + $0.50 starter credit instead | Free mode already costs us $0 | Proposed |
| D-5 | 2026-12-14 | Merchant of record for tax (Stripe Managed Payments or Paddle); no Lemon Squeezy (closing 2027-03-31) [V] | Minor founder; less tax work | Proposed |
| D-6 | 2026-12-14 | Own website first, Steam at M7 | Higher margin; Steam needs separate billing | Proposed |
| D-7 | 2026-12-14 | Freeze non-core features behind "Labs" | Cost without revenue | Proposed |
| D-8 | 2026-12-14 | Guardian owns money accounts while tally is under 18 [R] | Stripe rule [V] | Proposed |
| D-9 | 2026-12-14 | Profit split once profitable: 50% marketing tests / 30% reserve / 20% tools + legal | Bootstrap discipline | Proposed |

Add new rows; never edit old ones (write a new row that supersedes them).

## 6. Risk register

See [RISK_REGISTER.md](RISK_REGISTER.md). Review it monthly and whenever a [R] item changes.

## 7. Templates

### Sprint plan (Monday)
```
Sprint N — dates
Goal (one sentence):
Items (≤5, by score): ID · owner · done-when
Capacity this week (hours, honest):
Needs tally's OK this week (spend/publish/deploy):
```

### Sprint review (Sunday)
```
Shipped: ID · result vs metric
Not shipped: ID · why · carry over? (y/n)
Numbers: new buyers · MRR · activation · D7 · AI $/sub · crash-free
Decisions needed (→ decision log):
```

### Retro (Sunday, 10 min)
```
Keep doing:
Stop doing:
Try next week (one thing):
Anything that cost money or tokens without a result?
```
