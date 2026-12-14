# Execution plan

Prepared 2026-12-14. Numbers come from [research/CORE_FACTS.md](research/CORE_FACTS.md), and prices from [research/prices.md](research/prices.md).
Labels: **[V]** verified price/fact · **[A]** assumption · **[D]** decision waiting for tally's OK · **[R]** needs legal/accounting review.

**Hard limits.** Nothing in this plan is spent, published, signed up for, deployed or agreed to without tally's explicit OK. While tally is under 18, a parent or guardian owns the money accounts [R].

---

## 1. Bootstrap budgets

Rules for every budget:
1. Validation and legal safety come before ads.
2. AI spend always goes into a capped OpenAI project with budget alerts.
3. Unspent money stays in reserve.
4. Paid ads are tests with a stop rule, never always-on.

Free tools used at every level: Cloudflare Pages/Functions/D1 free, Sentry Developer, PostHog free, Resend free, Crisp free, UptimeRobot free [V]. Testers in the alpha use Free mode (their own key, the NVIDIA free API, or offline Ollama), so it costs us nothing.

### $0
| Line | $ | Notes |
|---|---|---|
| Hosting (Cloudflare `*.pages.dev`) | 0 | Free tier: 100k requests/day [V] |
| Waitlist email (Resend free) | 0 | 3,000 emails/mo [V] |
| Crash + analytics (Sentry + PostHog free) | 0 | 5k errors; 1M events [V] |
| Alpha AI | 0 | Testers use Free mode |
| Marketing | 0 | Clips by tally, Discord, Reddit where allowed |
| Payments | 0 | Stripe and Paddle charge per sale only [V]. Guardian opens the account [R] |
| **Total** | **0** | Can't do Steam ($100 fee) or code signing yet |

### $100
| Line | $ |
|---|---|
| .com domain, 1 year (Cloudflare Registrar, at cost [V]) | 11.17 |
| OpenAI capped test project: measure the real cost of voice per minute, Minecraft and vision | 40.00 |
| Reserve for beta AI starter credits ($0.50 each, ≈ 97 buyers) | 48.83 |
| **Total** | **100.00** |

### $500
| Line | $ |
|---|---|
| Domain | 11.17 |
| OpenAI capped project (alpha + beta) | 60.00 |
| Steam Direct fee, recouped after $1k revenue [V] | 100.00 |
| Azure Artifact Signing, 3 months at the reported ≈$9.99/mo (**price UNVERIFIED** [V: page shows "$-"]) | 29.97 |
| One legal/tax consult [A price] [R] | 200.00 |
| Reddit ads test, 10 days × $5/day minimum [V secondary] | 50.00 |
| Reserve | 48.86 |
| **Total** | **500.00** |

### $1,000
| Line | $ |
|---|---|
| Domain | 11.17 |
| OpenAI capped project | 100.00 |
| Steam Direct fee | 100.00 |
| Azure Artifact Signing, 12 months at ≈$9.99 (UNVERIFIED) | 119.88 |
| Legal/tax consult [A] [R] | 300.00 |
| One micro-creator Twitch stream (indicative $300–800 [V survey]) | 300.00 |
| Reddit ads test | 50.00 |
| Reserve | 18.95 |
| **Total** | **1,000.00** |

### $5,000
| Line | $ |
|---|---|
| Domain | 11.17 |
| OpenAI capped project (beta + launch buffer) | 400.00 |
| Steam Direct fee | 100.00 |
| SSL.com EV code-signing, 1 year, used only if Azure is not eligible [V] | 349.00 |
| Legal review: terms, privacy, crisis-protocol page, entity structure [A] [R] | 1,500.00 |
| Creators: 2 YouTube integrations × $500 + 2 Twitch streams × $300 (low end of indicative ranges [V survey]) | 1,600.00 |
| TikTok Spark Ads test: 7 days × $50/day campaign minimum [V] | 350.00 |
| Reddit ads, 20 days × $5 | 100.00 |
| Cloudflare Workers Paid, 12 × $5 [V] | 60.00 |
| Reserve | 529.83 |
| **Total** | **5,000.00** |

### $10,000
| Line | $ |
|---|---|
| Domain | 11.17 |
| OpenAI capped project | 800.00 |
| Steam Direct fee | 100.00 |
| SSL.com EV (fallback) | 349.00 |
| Legal + accounting (setup, terms, tax registration review) [A] [R] | 2,500.00 |
| Creators: about 4 YouTube integrations + 4 Twitch streams (indicative $500–1,000 / $300–500) | 4,000.00 |
| TikTok Spark Ads: 2 tests × 7 days × $50 | 700.00 |
| Reddit ads | 200.00 |
| Cloudflare Workers Paid, 12 months | 60.00 |
| Sentry Team, 12 × $26 (billed yearly) [V] | 312.00 |
| Reserve | 967.83 |
| **Total** | **10,000.00** |

**Avoid until the numbers justify it:** employees, paid support desks, Sentry/PostHog paid tiers, enterprise services, always-on ads, and an LLC formed before the legal consult [R].

---

## 2. Revenue milestones (working backward, **not guaranteed**)

Inputs ([A] unless marked):
- **Blended subscription ARPU** = 0.7 × $4.99 + 0.3 × $9.99 = **$6.49/mo**. The Plus/Gamer prices are [D] and the 70/30 mix is [A].
- Plan attach = 8% of new buyers; monthly churn = 9% (realistic scenario).
- Steady-state active subs ≈ new subs per month ÷ churn. Reaching steady state takes roughly 1 ÷ churn ≈ 11 months.
- Cosmetics ≈ $1.00 per buyer.
- Visit → buyer conversion on the website = 2% [A] (no public benchmark found).

### Two ways to read "monthly revenue"

- **Pure MRR** (subscriptions only):
  - subs needed = MRR ÷ 6.49
  - new subs needed per month = subs × 0.09
  - new buyers needed per month = new subs ÷ 0.08
- **Total monthly revenue** (app + cosmetics + subs at steady state). Each monthly buyer brings $9.99 + $1.00 + (0.08 ÷ 0.09) × $6.49 = 9.99 + 1.00 + 5.77 = **$16.76**.
  - new buyers needed per month = revenue ÷ 16.76

| Milestone | Pure MRR path: active subs / new subs per mo / new buyers per mo | Total-revenue path: new buyers per mo | Site visits per mo at 2% (total path) | Rough opex per mo [A] | How we get there |
|---|---|---|---|---|---|
| First paying customer | — | 1 | — | ≈ $0 | Founder's Pack offered to the alpha testers and waitlist in beta (M3). Personal message from tally to the 20 most active testers (with OK) |
| First $100 total | — | 10 apps, or 4 Founder's Packs (4 × 29.99 = $119.96) | ≈ 500 | ≈ $0–15 | Beta batch 1 + 3 published clips |
| $1,000 / mo | 154 / 13.9 / 173 | 60 | 3,000 | ≈ $50 (domain, Workers, small AI buffer) | Weekly clips on 2 platforms; Discord; 5 free-key creators |
| $5,000 / mo | 770 / 69.3 / 867 | 298 | 14,900 | ≈ $300 | Steam release (M7); affiliate creators; annual plans |
| $10,000 / mo | 1,541 / 138.7 / 1,734 | 597 | 29,850 | ≈ $700 (incl. Sentry Team, part-time freelance editing only if justified) | Paid creator deals with proven cost per buyer ≤ $4; Steam sales/festivals |
| $25,000 / mo | 3,852 / 346.7 / 4,334 | 1,492 | 74,600 | ≈ $3,000 (incl. a part-time support contractor [A]) | Steam featuring; multiple creators; localization |
| $50,000 / mo | 7,704 / 693.4 / 8,667 | 2,983 | 149,150 | ≈ $8,000 [A] | Always-on creator program; second platform push; Streamer tier if data supports it |
| $100,000 / mo | 15,408 / 1,386.7 / 17,335 | 5,967 | 298,350 | ≈ $20,000 [A] (small team) | Only after repeatable channels and churn ≤7%; revisit the whole model |

**How to read this:**
- Gross revenue is before fees. Site sales lose about 9–13% to payment fees and the merchant of record; Steam takes 30% [V].
- The model assumes about half of buyers come through Steam from M7. Use FINANCIAL_PROJECTIONS.xlsx for net figures.
- The pure-MRR path is the durable one. App revenue needs new buyers every month.
- The realistic scenario (200 launch buyers, +12%/mo) reaches about 597 buyers a month only around M14–M15. That is 200 × 1.12^n = 597 → n ≈ 9.6 months after launch, and it is just one assumption.
- Opex lines are guesses until real invoices exist.

---

## 3. Agile cadence

- **Weekly sprint** (Monday to Sunday): at most 5 items picked by score from [BUSINESS_BACKLOG.md](BUSINESS_BACKLOG.md). Each has an owner, a deadline, and a done-when metric.
- **Sunday sprint review and 10-minute retro**, using the templates in the backlog. The decision log gets updated, and any real number replaces its [A] in CORE_FACTS.
- **Monthly:** actuals go into the xlsx; the risk register is reviewed; one price and competitor check is done.
- **Quarterly:** a keep, pivot or stop decision against RISK_REGISTER criteria.
- **Every initiative** needs an owner, a deadline, a success metric and a measurable objective, or it doesn't enter the sprint.

---

## 4. The first ten tasks (from CORE_FACTS §8), with how-to

| # | Task | Owner | Due (from OK) | Success metric |
|---|---|---|---|---|
| 1 | Pick a new product name: 3 candidates, free USPTO/EUIPO/Steam/domain checks, tally chooses (keep "Nami" only if a lawyer says the character name is safe) | tally + Claude | week 1 | 1 name with no live conflict in Class 9/41/42 |
| 2 | Business setup decision with a parent/guardian: who owns Stripe, Steam, OpenAI, bank; ask one free/low-cost legal + tax consult (needs OK before any spend) | tally + guardian | week 2 | written owner/structure decision |
| 3 | Windows reality check on tally's PC: D-1..D-4, installer, one real voice call and Minecraft session with a capped OpenAI key | tally + Claude | week 1 | fps on iGPU, $/voice-minute measured, install works |
| 4 | Compliance minimum in the app: AI disclosure + 3-hour reminder, crisis protocol with 988 referral, 18+ neutral age gate, no-dependency tests | Claude (PR) | week 2 | tests pass; protocol page drafted |
| 5 | Crash reporting (Sentry free) + opt-in, anonymous product analytics (PostHog free) for activation/retention events | Claude (PR) | week 2 | events visible in test |
| 6 | Record 10 Minecraft clips with Nami (clip button) and test hooks privately with 5 friends; publish nothing without OK | tally | week 2 | 3 clips friends would share |
| 7 | Landing page + waitlist on the PR 9 site (test mode, Cloudflare free); deploy only with OK | Claude + tally | week 3 | waitlist form works; ≥200 sign-ups by day 30 |
| 8 | 15 customer interviews (gamers, small streamers, MC players) + price test (Van Westendorp) | tally | weeks 2–4 | 15 notes; price band confirmed |
| 9 | Closed alpha, 20–30 testers from Discord, Free mode only (own key / NVIDIA / offline) | tally + Claude | weeks 3–6 | ≥40% activation (first MC session or voice call), D7 ≥25% |
| 10 | Payments: confirm Stripe Managed Payments fee stacking (or Paddle), merge PR 9 in test mode, test buy/cancel/refund end to end | Claude + guardian | weeks 3–4 | test purchase → key → plan → cancel works |

### How to do each one

**1. New name**
1. Claude drafts 10 short, pronounceable names that fit a gaming buddy, are not tied to mental health, and do not use "Minecraft".
2. tally shortlists 3.
3. Search each one for free:
   - USPTO trademark search (Classes 9, 41, 42)
   - EUIPO eSearch
   - Steam store search
   - domain availability for .com and .gg
   - handle availability on TikTok, YouTube and X
4. Record the results in the decision log.
5. tally picks one. Registering a trademark costs money and needs OK and legal advice [R].
6. Ask the lawyer (task 2) whether the character can still be called "Nami".

**2. Guardian and structure**
1. Show this plan to a parent or guardian.
2. Decide who owns Stripe (Stripe requires a guardian as owner for under-18s [V]), Steam, OpenAI billing and the bank account.
3. List the questions for the consult:
   - sole proprietor vs a parent-owned LLC
   - who signs contracts
   - taxes
   - merchant of record
4. Find a free or cheap consult, for example a law-school clinic or a small-business center (availability [A]).
5. Write the decision into the decision log.

**3. Windows reality check**
1. Run `NAMI.bat` / `scripts\run.ps1` on the PC.
2. Walk the docs/TESTING.md checklist.
3. Note fps in the debug panel on integrated graphics.
4. Run `npx tauri dev` to check the mic permission prompt.
5. Install the installer artifact on the PC.
6. With OK, make an OpenAI project with a $10 hard budget. Do one 5-minute voice call and one 15-minute Minecraft session.
7. Read the usage page, compute $ per minute, and put it in CORE_FACTS (replacing the $0.03 estimate).

**4. Compliance minimum (Claude PR)**
1. Add an "AI, not a human" notice at the start of every session, and a reminder every 3 hours (timer in the frontend, text from `nami_core/`).
2. Add a crisis protocol: a small keyword and pattern detector in the backend that answers with care, shows 988 (US) or a local-line link, and increments an anonymous counter. Draft the protocol page for the website.
3. Add a neutral 18+ age gate before any data is stored.
4. Add prompt rules plus tests: no guilt about leaving, no claims of sentience, no "I need you".
5. All of it is reviewed by a lawyer before launch [R].

**5. Crash reporting + analytics (Claude PR)**
1. Add the Sentry SDK in the frontend and backend, with no PII and no chat text.
2. Add PostHog events with an opt-in toggle in the welcome screen: `install`, `welcome_done`, `first_chat`, `first_voice`, `mc_join`, `clip_made`, `plan_view`, `purchase`.
3. Test against free projects that tally creates (sign-up needs OK).

**6. Clips**
1. Play Minecraft with Nami for 30-minute sessions, using the challenge modes.
2. Press F9 or say "clip that" whenever something funny happens.
3. Keep the 10 best.
4. Show them privately to 5 friends and note which ones they rewatch or want to send to someone.
5. Publish nothing yet.

**7. Landing page + waitlist**
1. Claude adds a waitlist form and a D1 table to the PR 9 site, using the new name and the BRAND_GUIDELINES copy, with one clip embedded.
2. Run it in test mode locally (`npm run e2e`).
3. With OK, deploy to Cloudflare Pages (free) and connect the domain if one was bought.

**8. Interviews + price test**
1. Recruit from Discord servers you're already in, and from friends of friends.
2. Talk to people aged 18+ only, matching the product's age gate.
3. Each interview runs 20–30 minutes. Ask about:
   - the last time they played with someone
   - what they use now (AI or not)
   - which clip they reacted to
4. Then ask the 4 Van Westendorp questions: too cheap / a bargain / getting expensive / too expensive.
5. Claude synthesizes the notes.

**9. Closed alpha**
1. Pick 20–30 testers from the waitlist, including at least 5 with integrated graphics.
2. Send the installer and a Free mode guide (NVIDIA key or Ollama).
3. Open the #feedback channel and send a day-7 survey.
4. Watch activation and D7 in PostHog. Fix the top crash groups weekly.

**10. Payments**
1. Ask Stripe support whether the 3.5% Managed Payments fee is charged on top of card fees.
2. Compare with Paddle at 5% + $0.50 [V]. Do not use Lemon Squeezy, which closes on 2027-03-31 [V].
3. The guardian opens the chosen account (OK needed).
4. Merge PR 9 in test mode.
5. Run test card 4242… through: buy → licence key → paste in app → plan chat → cancel in portal → refund.
