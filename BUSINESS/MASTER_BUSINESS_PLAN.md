# Master business plan

*Version 1 · 2026-12-14 · working name NAMI (rename pending, see [BRAND_GUIDELINES.md](BRAND_GUIDELINES.md)).*
This is the hub. Each section summarises a detailed document and links to it. Numbers come from
[research/CORE_FACTS.md](research/CORE_FACTS.md) (one source of truth) and
[FINANCIAL_PROJECTIONS.xlsx](FINANCIAL_PROJECTIONS.xlsx). Labels: **[V]** verified, **[A]**
assumption, **[D]** decision awaiting tally's OK, **[R]** professional review needed.

**Hard limits:** this plan spends nothing, publishes nothing, signs nothing and deploys nothing.
Every one of those steps waits for tally (and a guardian where the law needs one).

---

## 1. Product audit

**What exists.** A Windows desktop companion:
- FastAPI backend, React/Three.js UI, Tauri shell.
- 3D VRM character with expressions, walking, a room, memory with a viewer, and a character creator.
- AI providers: OpenAI, Anthropic, the free NVIDIA API, and offline Ollama.
- Realtime voice, plus a free local voice path.

The **gaming layer** is the commercial core:
- Minecraft co-op body and challenge modes.
- Screen watching with per-game reaction profiles, a see-through game overlay, and a post-game coach.
- A Discord voice bot and "Playing with Nami" status.
- A Twitch/YouTube co-host overlay with Chat vs Nami votes and channel points.

The **shareable layer**: a clip button and auto-clips (9:16 with captions), photo mode, a weekly
recap video, share links, room codes and friend invites.

Commerce (PR 9, test mode): installer, Cloudflare website, Stripe Checkout, licence keys and AI
plans. The plans have hard budgets: $2.50/$5.50 per month, at most 25% in one day, at most 60% on
voice. The sellable-avatar checker is PR 12. [V repo]

**Maturity.** Feature-rich, verification-poor.
- 348 backend and 192 frontend tests pass, and the e2e smoke test is clean.
- Not yet done: a live Windows run, a real-key voice/vision/Twitch/Discord run, an installer test,
  code signing, crash reporting and analytics.
- Open P0 items: D-1 to D-4 in ROADMAP.md.

**USP.** One persistent character who *plays with you*, remembers you and makes the clip. She runs on
modest PCs, works for free, and never sells affection.

**Strongest commercial features**, in order: Minecraft co-op with clips, screen reactions, voice,
stream co-host, Discord presence, then cosmetics.

**Cost without revenue (freeze).** No new work on these; hide them under "Labs": phone page, duo, sing,
watch party, mini-games, garden, study timer and online Workshop.

**Missing for adoption:**
- Compliance features: AI notice, crisis protocol, age gate.
- Crash reporting.
- Key recovery by email.
- A one-click Minecraft join guide.
- A commercially licensed avatar.
- A clear name.

**Minimum viable commercial product (MVCP):**
- An installer that is signed, or that explains the Windows warning.
- Onboarding.
- Chat and voice within the plan budgets.
- Minecraft co-op, screen watching, clips and stream co-host.
- Licence keys and plans.
- AI disclosure, a crisis protocol and an 18+ gate.
- Crash reporting and a refund flow.

Everything else already exists, so **don't rebuild; verify.**

## 2. Market
See [MARKET_RESEARCH.md](MARKET_RESEARCH.md). Consumer companion-app spend was about $328M in H1 2026
(mobile) [V], so about $650M/yr is the honest TAM [A].

**SAM:** about 336k PC gamers who might pay [A]. **SOM:** 5k–30k paid units in years 1–2 [A].

**Users:**
- 63–77% male; 18–24 is the biggest romance cohort [V].
- 72% of US teens have used an AI companion [V], which is why we gate at 18+.

**Complaints we answer:**
- Memory loss: we keep a local memory the user can edit.
- Model swaps and cut free tiers: Free mode and own-key mode.
- Points stacking: simple caps.
- Privacy: local-first and an offline mode.

## 3. Competition
See [COMPETITOR_ANALYSIS.md](COMPETITOR_ANALYSIS.md).

| Rival type | Examples | Their limit |
|---|---|---|
| Chat companions | $9.99–30/mo | Don't play |
| Desktop mascots | Desktop Mate, MateEngine | Don't talk deeply or play |
| Minecraft bots | Player2, Mindcraft (free) | No character |
| Platform helpers | Gaming Copilot, Sidekick | Coach rather than befriend |

**Biggest threat: Tencent Eciyuan**, a China beta of anime companions that watch your gameplay [V].
The Minecraft bot itself is a commodity, so **our moat is the character, memory, clips and trust.**

## 4. Positioning and brand
See [PRODUCT_POSITIONING.md](PRODUCT_POSITIONING.md) and [BRAND_GUIDELINES.md](BRAND_GUIDELINES.md).
- **Category:** AI gaming buddy, never "AI girlfriend".
- **Audience:** adults, 18+.
- **Brand rules:** always disclose the AI, never claim feelings or therapy, and add "NOT AN
  OFFICIAL MINECRAFT PRODUCT".

**The name must change** [R]. Six candidates are listed, availability NOT checked.

## 5. Business model and pricing
See [MONETIZATION_STRATEGY.md](MONETIZATION_STRATEGY.md) and [PRICING_MODEL.md](PRICING_MODEL.md).

**Primary model:** a one-time app at $9.99, plus optional capped plans.
- Plus: $4.99/mo or $49.99/yr.
- Gamer: $9.99/mo or $99.99/yr.

**Secondary:**
- Cosmetics at $1.99–4.99.
- A Founder's Pack at $29.99, beta only, ending at launch with no countdown timers.
- Steam (month 7).
- Voice top-ups once usage data exists.
- A Streamer tier at $19.99, only if data justifies it.

**Rejected:**
- Ads (wrong for companions, low revenue).
- Selling affection or levels, loot boxes, FOMO.
- White-label and B2B (a distraction now).

**Trials:** no plan trial. The app already has Free mode, and new buyers get a capped $0.50 AI credit [D].

## 6. Unit economics and costs
See [UNIT_ECONOMICS.md](UNIT_ECONOMICS.md) and [INFRASTRUCTURE_COSTS.md](INFRASTRUCTURE_COSTS.md).

| Item | Contribution |
|---|---|
| App, website | $8.53 |
| App, Steam | $6.49 |
| Plus | $3.04 average, $1.79 worst case |
| Gamer | $6.17 average, $3.42 worst case |

Fixed infrastructure is about $12/month at launch and about $133/month at 100k users. Keep the
existing stack (local backend, Cloudflare, Stripe) and add only free-tier Sentry, PostHog, Resend
and Crisp.

**Biggest sensitivity:** OpenAI price changes. The budgets absorb them as fewer minutes, not losses.

## 7. Financial projections
See [FINANCIAL_PROJECTIONS.xlsx](FINANCIAL_PROJECTIONS.xlsx) (formulas, blue inputs, an Actuals sheet).

| Scenario | MRR M12 | MRR M24 | ARR M24 | 24-mo revenue | 24-mo net |
|---|---|---|---|---|---|
| Conservative | $112 | $273 | $3.3k | $28.7k | $19.6k |
| Realistic | $1.1k | $5.1k | $61.7k | $221k | $157k |
| Aggressive | $8.1k | $79.6k | $955k | $2.08M | $1.51M |

**Break-even** comes in the launch month in all three scenarios, because fixed costs are tiny and
tally's time is unpaid. The cash reserve needed is about $0 beyond the one-time setup costs
($150–600, which need OK).

The **Milestones** sheet shows monthly economics at 100, 1k, 10k, 50k, 100k and 1M owners, for
example about $37.8k net/month at 50k owners in the realistic case, with support staff and
marketing included [A].

**None of this is guaranteed.** Attach, churn and launch-month buyers are guesses until the beta.

## 8. Bootstrap budgets and revenue milestones
See [EXECUTION_PLAN.md](EXECUTION_PLAN.md). It gives line-item plans for $0, $100, $500, $1k, $5k
and $10k, each summing exactly.
- **$0:** everything on free tiers, with creator keys instead of payments.
- **$100:** domain plus one month of code signing.
- **$500 and up:** a legal/tax consult first, then creators.

The milestones are worked backward from a blended plan ARPU of about $6.49. For example, $10k MRR needs
about 1,541 subscribers, or about 597 new app buyers a month plus subscribers.

## 9. Go-to-market and growth
See [GO_TO_MARKET_STRATEGY.md](GO_TO_MARKET_STRATEGY.md), [CUSTOMER_ACQUISITION.md](CUSTOMER_ACQUISITION.md),
[SOCIAL_MEDIA_STRATEGY.md](SOCIAL_MEDIA_STRATEGY.md) and [MARKETING_CALENDAR.md](MARKETING_CALENDAR.md).

**Top channels:**
1. Short-form clips (TikTok, Shorts, Reels).
2. Small Twitch/YouTube creators with free keys.
3. Discord and Reddit communities.
4. Referrals, where both friends get a cosmetic.

The docs include 24 campaign concepts.

**Growth loop:** a clip is seen, then the app is bought, then the first Minecraft session or call
(activation), then weekly play, then the "Our week" recap and invites, then a plan.

**Paid ads** are used only where a test shows CAC under $4.

## 10. Launch roadmap
See [LAUNCH_ROADMAP.md](LAUNCH_ROADMAP.md).

| Phase | When | What happens |
|---|---|---|
| Prelaunch validation | M1–M2 | Rename, Windows check, compliance, interviews, waitlist |
| Closed alpha | M2–M3 | 20–30 testers |
| Public beta | M3 | Founder's Pack |
| Commercial launch | M4 | Website |
| Growth | M5+ | Steam in M7 |

The roadmap doc has day-by-day (30 days), weekly (13 weeks) and monthly (12 months) plans.

## 11. Technical commercialization
See [INFRASTRUCTURE_COSTS.md](INFRASTRUCTURE_COSTS.md). It audits all 19 areas, including hosting,
auth (licence key plus email recovery), payments (merchant of record), cost caps (already built),
analytics, crash reporting, backups (D1 export, R2), security (Dependabot, code signing), refunds and
disaster recovery. **No new servers, no accounts system, no Kubernetes.**

## 12. Legal and operations
See [LEGAL_COMPLIANCE_CHECKLIST.md](LEGAL_COMPLIANCE_CHECKLIST.md). Every item is [R].

**Blockers:**
- The trademark.
- A guardian owning Stripe and the other accounts (or a parent-owned LLC).
- Companion-chatbot law features (CA SB 243, NY Art. 47, WA/OR from 2027-01-01).

**Also on the checklist:**
- Merchant of record for sales tax and VAT.
- ROSCA and California auto-renewal flows.
- EU withdrawal waiver; GDPR DPIA and the OpenAI DPA.
- Discord/Twitch voice consent.
- Minecraft naming rules.
- Piper kept as an opt-in download.
- VRM re-licence.
- EU AI Act Art. 50 disclosure (in force since 2026-08-02).

## 13. AI agent organization
See [AGENT_ORGANIZATION.md](AGENT_ORGANIZATION.md). The 15 roles map onto this Claude project: the
coordinator plus one thread per initiative, project memory, and BUSINESS/ as the shared source of
truth. There is no standing fleet. tally approves all spending, publishing, deploys and agreements.

## 14. KPIs
See [KPI_DASHBOARD.md](KPI_DASHBOARD.md). Every metric from the brief has a formula, a source
(PostHog, Stripe, Steam, OpenAI usage, Cloudflare), target and warning thresholds, and a corrective
action. It is reviewed weekly and fed into the xlsx **Actuals** sheet.

## 15. Risks
See [RISK_REGISTER.md](RISK_REGISTER.md): 33 scored risks, 7 of them red. The top risks:
- Nobody pays.
- Low activation, because setup is hard.
- The name.
- Companion laws.
- The minor founder.
- Big-platform entry.
- OpenAI pricing.

**Gates:**

| Stage | Continue if | Pivot | Abandon or pause |
|---|---|---|---|
| Alpha | Activation ≥40% | — | — |
| Beta | D30 ≥15% and attach ≥4% | Narrow to Minecraft or stream co-host | Under 8% D30, or nobody pays after two offer tests |

## 16. Execution
See [BUSINESS_BACKLOG.md](BUSINESS_BACKLOG.md) and [EXECUTION_PLAN.md](EXECUTION_PLAN.md). Work runs in
weekly sprints with a review and retro. Backlogs are scored (revenue + customer + risk − effort).
There are revenue experiments with decision rules and a decision log. **The first ten tasks** are in
[EXECUTIVE_SUMMARY.md](EXECUTIVE_SUMMARY.md#first-ten-tasks) and CORE_FACTS §8.

## 17. Investor deck
https://claude.ai/artifact/JaLQRkpEMj8wXNm4UhEBAG (15 slides, private to tally until shared; source
in [pitch-deck/](pitch-deck/)). We bootstrap first. The deck exists so we are ready if outside money
ever makes sense, and only after the beta proves retention and willingness to pay.

## Research and sources
- [research/market.md](research/market.md): 46 sources.
- [research/prices.md](research/prices.md): official price pages, 2026-12-14.
- [research/legal.md](research/legal.md): laws, with [V]/[U] marks.

Gaps flagged UNVERIFIED in those files include the Azure signing price, Steam's revenue share on
subscriptions, Stripe Managed Payments fee stacking, and public conversion/churn data.
