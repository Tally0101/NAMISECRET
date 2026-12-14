# Monetization strategy

Status: recommendation [D], waiting for tally's OK. Numbers come from
[research/CORE_FACTS.md](research/CORE_FACTS.md); prices are verified in
[research/prices.md](research/prices.md), market data in [research/market.md](research/market.md).
Labels: **[V]** verified · **[A]** assumption · **[D]** decision to approve · **[R]** needs a professional.

## 1. The answer in one paragraph

Sell the desktop app **once ($9.99)** and sell **optional, hard-capped AI plans** (Plus $4.99/mo,
Gamer $9.99/mo) to people who don't want to bring their own key. Add **cosmetics** (outfits, rooms,
pets) as the main secondary stream, a **Founder's Pack** during beta only, and **Steam** as a second
storefront. Do not sell attention: no ads, no affection, no loot boxes. This is already the model
PR 9 builds (licence keys, Stripe Checkout, plan budgets in `website/wrangler.toml` `TIERS`), so
the work left is pricing polish and compliance, not new billing code.

## 2. Why this shape fits NAMI

1. **AI cost is real and variable; a one-time price alone can't carry it.** A voice minute on
   gpt-realtime-2.1-mini costs an estimated $0.02–0.04 [V price, A usage]. Someone talking for
   2 hours a day would cost $70–140/month. So AI must be either the user's own (Free mode: own key,
   NVIDIA free API, offline Ollama) or a **capped** subscription.
2. **PC players dislike subscriptions for a desktop toy, and reward cheap one-time prices.**
   MateEngine ($5.49 one-time) is 97% positive over 1,018 Steam reviews; Desktop Mate (free +
   $14.99 DLCs) sits at "Mixed", 61% of 5,440 [V, market.md §2]. Kindroid and Character.AI drew
   backlash for cutting free tiers and stacking points [V, market.md §3].
3. **A capped plan can't lose money.** The hard monthly budget (Plus $2.50, Gamer $5.50), the 25%
   daily share and the 60% voice share mean the worst case still leaves a positive contribution
   (see [PRICING_MODEL.md](PRICING_MODEL.md) §6, [UNIT_ECONOMICS.md](UNIT_ECONOMICS.md)).
4. **Competitors charge $9.99–$30/mo** (c.ai+ $9.99, Nomi $15.99, Kindroid ~$13.99, Replika Pro
   $19.99, SuperGrok $30) [V/partly secondary, market.md §2]. NAMI's $4.99/$9.99 plans plus a free
   own-key path undercut them while adding what none of them have: playing games with you.

## 3. All 14 models compared

Scores 1 (bad) to 5 (good). "Friction" is scored so 5 = least friction for the buyer.
"Difficulty" 5 = easiest for a solo developer. Scores are our judgement [A] grounded in the
evidence cited.

| Model | Profit | Friction | Scale | Retention | Difficulty | Total | Verdict |
|---|---|---|---|---|---|---|---|
| One-time purchase (app $9.99) | 4 | 4 | 4 | 2 | 5 (built, PR 9) | **19** | **Primary** |
| Monthly subscription (capped AI plans) | 4 | 3 | 5 | 4 | 4 (built, PR 9) | **20** | **Primary (optional add-on)** |
| Annual subscription | 4 | 3 | 4 | 5 | 4 (Stripe price + budget per month) | **20** | Secondary, add at public beta |
| Digital goods (cosmetics) | 5 (≈84% margin) | 5 | 4 | 3 | 3 (needs a shop + entitlement check) | **20** | **Secondary #1** |
| Freemium | 2 | 5 | 5 | 3 | 3 | 18 | Partly: Free mode lives *inside* the paid app; a free Steam demo later |
| Premium features (paywalled features) | 3 | 2 | 4 | 3 | 3 | 15 | Limited: only cosmetic perks (clip frames, recap templates, tag removal); never core play |
| Credits / tokens (top-ups) | 4 | 2 | 4 | 2 | 3 | 15 | Phase 2 voice packs only, after a month of real data; shown in minutes, never "gems" |
| Usage-based (metered bill) | 3 | 1 | 4 | 2 | 2 | 12 | No: surprise bills scare players; caps do the same job |
| Partnerships / integrations | 3 | 5 | 3 | 3 | 2 | 16 | Later: creator programs, hardware/peripheral bundles, MC server networks |
| Marketplace commissions (Creator Workshop) | 3 | 4 | 4 | 4 | 1 (moderation, payouts, tax) | 16 | Later (year 2), free sharing first |
| Affiliate revenue | 1 | 4 | 2 | 1 | 4 | 12 | Only honest gear links in docs/streams; trivial revenue |
| Business licensing (B2B) | 2 | 3 | 2 | 3 | 1 | 11 | No for now; distraction for a solo founder |
| White-label | 2 | 3 | 2 | 3 | 1 | 11 | No: identity is the moat |
| Advertising | 1 | 1 | 3 | 1 | 3 | 9 | **No.** Ads inside a companion break trust and invite manipulation |

Why these verdicts:
- **Profit:** cosmetics and the app have no marginal AI cost; plans carry AI cost but are capped.
- **Retention:** subscriptions and annuals keep revenue coming; one-time sales don't, which is why
  the plan is a second leg, not a replacement.
- **Difficulty:** app + monthly plans already exist in PR 9. Annual = new Stripe prices plus
  "budget per month" logic (already per-month in TIERS). Cosmetics need a catalogue + entitlement
  check against the licence key (the wardrobe/decor already exists, the shop does not).

## 4. Primary and secondary streams [D]

| Rank | Stream | When | Expected share of revenue (realistic, year 1) [A] |
|---|---|---|---|
| 1 | App one-time ($9.99 site / Steam) | from paid launch | ~65–75% |
| 2 | Plus / Gamer plans (monthly + annual) | from public beta | ~20–30% |
| 3 | Founder's Pack $29.99 | closed alpha → commercial launch only | one-off spike |
| 4 | Cosmetic packs $1.99–$4.99 | after commercial launch | ~5% |
| 5 | Voice top-up packs | phase 2, after usage data | small |
| 6 | Streamer tier $19.99/mo | only if ≥5% of subs hit the Gamer cap 2 months running | small |
| Later | Workshop commissions, partnerships | year 2 | unknown |

Revenue shares are model outputs of FINANCIAL_PROJECTIONS.xlsx under the realistic scenario,
not facts. Replace them with real data after the first month of sales.

## 5. Fairness rules (non-negotiable, also in CLAUDE.md and project memory)

1. Sell **looks and AI use only.** Never sell affection, relationship levels, moods, "she likes
   you more", or anything that changes how much Nami cares.
2. **No loot boxes**, gacha, random rewards for money, or premium currencies that hide prices.
   Prices are shown in dollars and minutes.
3. **No FOMO**: no countdown timers, "only 3 left", or rotating limited shops. The Founder's Pack
   ends at commercial launch, announced in advance, with no timer.
4. **No guilt, no streak punishment, no "she misses you" push messages.** This is also law for
   minors in Washington and Oregon from 2027-01-01 [V, legal.md §1c].
5. **Graceful downgrade**: when a plan ends, everything bought stays; the app falls back to Free
   mode (own key / NVIDIA / offline), memories stay local and intact.
6. **Clear caps**: the app shows remaining AI budget as minutes/messages, warns at 80%, never
   silently switches to a worse model without saying so.
7. Subscriptions follow ROSCA + California ARL: clear terms by the button, express consent,
   annual reminder, online one-click cancel [V, legal.md §3] [R].

## 6. What we deliberately don't do (and why)

| Rejected | Reason |
|---|---|
| Ads | Breaks trust; companion ads are a regulator focus (FTC 6(b) on monetising engagement) [V, legal.md §1d] |
| Romance / "girlfriend" upsell | WA/OR minor rules, Steam live-AI adult ban, OpenAI policy, brand risk [V, legal.md §7] |
| Unlimited plans | One heavy voice user could cost >$100/mo [A from V price] |
| Points systems | The top complaint about Kindroid [V, market.md §3] |
| B2B / white-label now | No team to support it; zero validation |

## 7. Experiments to validate the model (cheap, reversible)

| Experiment | Phase | Metric | Decision rule |
|---|---|---|---|
| Van Westendorp price questions in 15 interviews + waitlist survey | Prelaunch | acceptable price range | Keep $9.99 if it falls inside the range |
| Founder's Pack offer to alpha testers | Closed alpha | % of testers who buy | ≥10% → keep; <3% → drop the pack |
| Plan attach with Free mode visible | Public beta | new subs ÷ new buyers | ≥8% realistic; <4% → revisit plan value (more voice minutes, cheaper model) |
| Annual vs monthly default | Public beta | annual share | ≥15% → keep annual prominent |
| One cosmetic pack | Launch +1 month | buyers ÷ active owners | ≥3% → build more packs |

Owner: tally (decisions), Claude (analysis). Review monthly in the sprint review
([BUSINESS_BACKLOG.md](BUSINESS_BACKLOG.md)).
