# Unit economics

Status: model [A] on verified prices [V]. Inputs: [research/CORE_FACTS.md](research/CORE_FACTS.md)
§4–5, [research/prices.md](research/prices.md). The live, editable version is
FINANCIAL_PROJECTIONS.xlsx ("Assumptions" sheet). When real data arrives (first OpenAI bill,
first Stripe payouts, beta attach rate), update the sheet first, then this page.

Fee assumptions (conservative): card 2.9% + $0.30 [V]; international +1.5% and currency
conversion +1% [V]; Stripe Billing 0.7% on subscriptions [V]; Stripe Managed Payments (merchant
of record) 3.5% **added on top** of card fees until Stripe confirms otherwise [V price, A stacking];
Steam 30% [V]. AI usage: average subscriber uses 50% of the budget [A].

## 1. Contribution per SKU

| SKU | Channel | Gross | Fees | AI (avg) | Infra | **Contribution** | Margin |
|---|---|---|---|---|---|---|---|
| App | Site, US card | 9.99 | 0.94 | 0.50 starter credit | 0.02 | **8.53** | 85% |
| App | Site, intl card | 9.99 | 1.19 | 0.50 | 0.02 | **8.28** | 83% |
| App | Steam | 9.99 | 3.00 | 0.50 | 0 | **6.49** | 65% |
| Plus monthly | Site, US | 4.99 | 0.65 | 1.25 | 0.05 | **3.04** | 61% |
| Plus monthly | Site, intl | 4.99 | 0.78 | 1.25 | 0.05 | **2.91** | 58% |
| Plus monthly | Steam (budget $2.00) | 4.99 | 1.50 | 1.00 | 0.05 | **2.44** | 49% |
| Gamer monthly | Site, US | 9.99 | 1.02 | 2.75 | 0.05 | **6.17** | 62% |
| Gamer monthly | Site, intl | 9.99 | 1.27 | 2.75 | 0.05 | **5.92** | 59% |
| Gamer monthly | Steam (budget $4.50) | 9.99 | 3.00 | 2.25 | 0.05 | **4.69** | 47% |
| Plus annual (per year) | Site, US | 49.99 | 3.85 | 15.00 | 0.60 | **30.54** | 61% |
| Gamer annual (per year) | Site, US | 99.99 | 7.40 | 33.00 | 0.60 | **58.99** | 59% |
| Founder's Pack | Site, US | 29.99 | 2.22 | 3.75 + 0.50 | 0.17 | **23.35** | 78% |
| Cosmetic pack $2.99 | Site, US | 2.99 | 0.49 | 0 | 0 | **2.50** | 84% |

Worst case (every subscriber at the full cap, US): Plus 1.79 (36%), Gamer 3.42 (34%); Steam Plus
1.44 (29%), Steam Gamer 2.44 (24%). **No SKU goes negative.** Steam plans are thin: sell plans on
the website first; on Steam keep budgets at $2.00/$4.50 as in TIERS.

Fee arithmetic, Plus US: 4.99 × 2.9% + 0.30 = 0.445; MoR 3.5% = 0.175; Billing 0.7% = 0.035 →
0.655. If Managed Payments' 3.5% **replaces** card fees instead of stacking, Plus fees fall to
~$0.21 and contribution rises ~$0.44/month. Confirm with Stripe (task 10 in CORE_FACTS §8).

## 2. Blended subscriber contribution per month

Mix from CORE_FACTS §5 (website, US, average usage):

| Scenario | Gamer share | Blended contribution/sub/month |
|---|---|---|
| Conservative | 25% | 0.75 × 3.04 + 0.25 × 6.17 = **$3.82** |
| Realistic | 30% | 0.70 × 3.04 + 0.30 × 6.17 = **$3.98** |
| Aggressive | 35% | 0.65 × 3.04 + 0.35 × 6.17 = **$4.14** |

## 3. LTV

Formulas (simple, no discounting):
- Subscriber LTV = blended monthly contribution ÷ monthly churn.
- Buyer LTV = app contribution + attach rate × subscriber LTV + cosmetics spend × 0.84.
- App contribution blended 50% site / 50% Steam = (8.53 + 6.49) ÷ 2 = $7.51 (from M7, when Steam opens).

| | Conservative | Realistic | Aggressive |
|---|---|---|---|
| Monthly churn [A] | 12% | 9% | 7% |
| Average sub lifetime (1/churn) | 8.3 months | 11.1 months | 14.3 months |
| **Subscriber LTV** | **$31.8** | **$44.2** | **$59.1** |
| Plan attach per buyer [A] | 4% | 8% | 12% |
| Cosmetics per buyer [A] | $0.50 | $1.00 | $2.00 |
| **Buyer LTV, website only** | 8.53 + 1.27 + 0.42 = **$10.22** | 8.53 + 3.54 + 0.84 = **$12.91** | 8.53 + 7.09 + 1.68 = **$17.30** |
| **Buyer LTV, 50% Steam** | **$9.20** | **$11.89** | **$16.28** |

There are no public conversion or churn benchmarks for companion apps [V: none found,
market.md §3]; the only public yardstick is ~$1.18 revenue per download for mobile companion apps
[V], which is a free-to-download benchmark and not comparable with a $9.99 paid app. Treat attach
and churn as the most uncertain inputs in the whole plan.

## 4. CAC by channel (ranges, mostly assumptions)

| Channel | Cost basis | Buyers per $ (assumption) | CAC range |
|---|---|---|---|
| Own short-form clips (TikTok/Shorts/Reels), Reddit, Discord | founder time | — | **~$0 cash** |
| Gifted keys to small streamers / YouTubers | $0 cash (keys) | 0–20 buyers per creator [A] | **~$0 cash** + lost sale |
| Paid micro-creator integration | $500–1,500 per YouTube 60-s spot; $300–800 per Twitch 2-h stream [V indicative] | 10–60 buyers [A] | **$8–150** |
| TikTok Spark Ads | min $50/day per campaign [V] | unknown [A] | **$5–40** (guess; test before trusting) |
| Reddit Ads | ~$5/day minimum [V secondary]; CPC $0.20–4 [V indicative] | 1–3% click→buy [A] | **$7–400** |
| Affiliate / referral (15–20% of $9.99) | $1.50–2.00 per sale | pay per sale | **$1.50–2.00** |

**LTV:CAC rule.** Target LTV:CAC ≥ 3. With realistic buyer LTV ≈ $12, **max sustainable paid CAC ≈
$4.** Almost every paid channel above costs more than that. So: growth must be organic (clips,
creators with free keys, referrals); paid spend only on channels that **prove** CAC ≤ $4 in a
small test (≤$100). This is the single most important number in the plan.

**Payback.** The app is paid up front, so a buyer acquired for CAC ≤ $7.51 (blended) or ≤ $8.53
(site) pays back on day one. A subscriber acquired directly at CAC X pays back in X ÷ $3.98 months
(realistic): $4 → 1 month, $20 → 5 months.

## 5. Sensitivity

| Shock | Effect on cash | Effect on value | Response |
|---|---|---|---|
| OpenAI doubles prices | None up to the cap (budgets are in $); worst case unchanged | Players get ~½ the messages/minutes → churn ↑ | Switch Plus default to gpt-6.1-terra ($1/$5) or gpt-6-luna ($0.10/$0.50) [V]; Anthropic/Gemini fallbacks; update TIERS `price` |
| Average usage rises from 50% to 100% of budget | Plus → $1.79, Gamer → $3.42 (US) | — | Still positive; review budgets |
| OpenAI halves prices (older cached page showed sol at $1/$5 [V]) | — | ~2× minutes per budget | Keep price, market "more minutes" |
| MoR 3.5% is not stacked | +$0.44/Plus/month, +$0.59 per app sale | — | Good news; recompute |
| Switch MoR to Paddle (5% + $0.50) [V] | Plus fees $0.75 (+$0.10); app $1.00 (+$0.06) | — | Acceptable fallback |
| Steam share of sales goes to 80% | Blended app contribution $6.90 | — | Push website for plans |
| 1.5% chargeback rate at $15 each [A] | −$0.22 per app sale | — | Clear refunds; MoR handles disputes |
| Voice really costs $0.04/min (top of estimate) | none (budget capped) | Plus ≈37 min instead of 50 | Update TIERS `usd_per_min` after first bill |

## 6. Break-even

Fixed monthly costs by budget level (see [INFRASTRUCTURE_COSTS.md](INFRASTRUCTURE_COSTS.md); code
signing price is unverified [A ~$10/mo]):

| Level | Fixed $/month | Contains | Break-even subs (realistic $3.98) | or app sales/month (site $8.53) |
|---|---|---|---|---|
| Lean ($0–100 launch) | $6 | domain ($11/yr) + Workers paid $5 | **2** | 1 |
| Standard ($500–1,000 launch) | $45 | + code signing ~$10 [A] + ~$25 OpenAI dev testing [A] + misc | **12** | 6 |
| Growth ($5,000 launch) | $150 | + Sentry Team $29, UptimeRobot $13, Resend Pro $20, more testing | **38** | 18 |
| Scale ($10,000 launch) | $500 | + ~$350/month proven marketing | **126** | 59 |

One-off launch budgets paid back by site app sales at $8.53: $100 → 12 sales, $500 → 59,
$1,000 → 118, $5,000 → 587, $10,000 → 1,173.

These exclude any pay for tally's time and any taxes on profit [R accountant]. The xlsx shows the
month in each scenario where cumulative cash turns positive.

## 7. What to measure to replace the assumptions

| Assumption | Replace with | When |
|---|---|---|
| $0.03/voice-minute | first OpenAI usage export ÷ voice minutes logged | Windows reality check (task 3) |
| 50% budget use | proxy spend per key per month (D1 spend table) | first month of public beta |
| Attach 4/8/12% | new subs ÷ new app buyers | public beta |
| Churn 12/9/7% | cancellations ÷ subs at start of month | 2 full months after plans go live |
| MoR stacking | Stripe answer + first payout statement | task 10 |
| CAC | spend ÷ attributed buyers (UTM/referral code) | each experiment |
