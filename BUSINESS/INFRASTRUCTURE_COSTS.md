# Infrastructure, technical commercialization and costs

Status: audit of the repo (main 65c1b99) and PR 9 (sales site, not merged) + recommendations [D].
Prices verified in [research/prices.md](research/prices.md) [V] unless marked [A].
Principle: **keep the stack we have.** The app runs on the player's PC (local FastAPI + SQLite,
React/Three.js in Tauri), and the only cloud is a thin Cloudflare layer (Pages + Functions + D1 +
R2) plus Stripe and OpenAI. No servers to patch, no Kubernetes, no database cluster. Personal data
(memories, profile, history) stays on the PC by design (CLAUDE.md rule) — that's both a privacy
feature and the reason hosting is cheap.

## 1. Architecture in one picture

```
Player's PC: NAMI app (Tauri) ── local FastAPI :8765 ── SQLite (memories, spend)
     │  Free mode: player's own OpenAI/Anthropic/NVIDIA key, or Ollama (no cloud of ours)
     │  Plan mode: licence key ↓
Cloudflare Pages + Functions (website, licence, AI proxy, rooms/invites) ── D1 (licences, usage) ── R2 (installer)
     │                                    │
Stripe Checkout / Managed Payments    OpenAI API (chat, realtime voice, vision)
```

## 2. Audit: every item in brief §11

| Area | Today | Gap | Recommendation | Price [V] |
|---|---|---|---|---|
| **Production hosting** | Website on Cloudflare Pages (PR 9), not deployed | No domain, no live account | Cloudflare Pages + Functions, keep | Free; Workers Paid $5/mo once traffic or CPU needs it |
| **Backend** | Local FastAPI per player; cloud logic in Pages Functions (`website/functions`) | — | Keep. No central app server | $0 |
| **Authentication** | Licence key `NAMI-XXXX-…` = login (PR 9); app stores key locally | Lost key = lost access | Add **email magic-link key recovery** (Resend); no passwords to leak | Resend free 3k emails/mo; Pro $20 |
| **Database** | D1 migrations 0001–0003 (licences, rooms/invites, plan usage); local SQLite on PC | — | Keep D1. Don't move memories to the cloud | D1 free: 5M reads/day, 100k writes/day, 5 GB |
| **Payment processing** | Stripe Checkout, no SDK, webhooks (PR 9) | Tax/VAT not decided; account owner must be an adult | **Stripe Managed Payments** (MoR, 3.5%) with guardian as owner; Paddle as fallback. Lemon Squeezy closing 2027-03-31: avoid | Cards 2.9% + $0.30; MoR 3.5%; Paddle 5% + $0.50 |
| **Subscription management** | Stripe subscriptions + Customer Portal (cancel, update card) | Annual prices; CA ARL annual reminder; consent record | Add annual Price ids; Stripe Billing emails for reminders; store consent timestamp in D1 | Billing 0.7% |
| **API cost controls** | Plan proxy with monthly budget, 25% daily share, 60% voice share (TIERS), metered realtime minutes | OpenAI project budget not set (owner task) | OpenAI project with monthly hard budget + 80% email alert (docs/LAUNCH.md step 4) | — |
| **Usage limits** | Per-key per-minute rate limit (`_lib/allowance.ts`, HTTP 429) | Vision + Minecraft wiring in progress (sales thread) | Don't duplicate; verify after merge | — |
| **Analytics** | `backend/nami/telemetry` local only; no product analytics | No activation/retention data | **PostHog** (free 1M events), opt-in, anonymous install id, no chat content. Events: install, onboarding_done, first_voice_call, first_mc_session, clip_made, plan_started | Free tier |
| **Crash reporting** | None | Can't see Windows crashes | **Sentry** (Python + JS SDKs), opt-in, scrub prompts and keys | Free 5k errors/mo; Team $29/mo |
| **Error monitoring (site)** | Cloudflare logs | No alerts | Sentry for Functions + **UptimeRobot** on `/api/session` and checkout | UptimeRobot free 50 monitors |
| **Automated backups** | None for D1; player data local | D1 is the licence ledger | Weekly `wrangler d1 export` to R2 via GitHub Action; D1 point-in-time restore [A: verify D1 Time Travel window]; in-app "Export my data" for players | R2 $0.015/GB-mo (→ $0.0185 in 2027) |
| **Security** | Keys only in `.env`/Cloudflare secrets; test ensures no endpoint returns a key; Stripe webhook signature; model output only via validated `ExpressionEvent` | Code signing; dependency scanning | GitHub Dependabot (free); secret scanning; Windows code signing before public beta; never log prompts in the cloud | Signing: Azure Artifact Signing price **unverified** (~$10/mo reported) [A]; SSL.com EV $349/yr |
| **Privacy protection** | docs/PRIVACY.md; camera/screen opt-in with indicators; memories local; memory viewer with "forget everything" | OpenAI DPA, retention settings; DPIA | Sign OpenAI DPA; set API data retention; DPIA doc [R] | $0 |
| **Account recovery** | None | — | Magic-link email → shows key; revoke + reissue key | Resend free |
| **Customer support** | None | — | Support email via Cloudflare Email Routing (free) → **Crisp** free (2 seats) widget on site; FAQ; Discord help channel | Free; Crisp Mini $45/mo later |
| **Refund management** | Webhook logs refunds, revokes on dispute (PR 9); refunds.html draft with placeholders | Policy numbers; EU withdrawal waiver | Simple rule: app refunded within 14 days if it doesn't run; plans cancel any time; MoR processes refunds | $15 per dispute |
| **Deployment pipelines** | GitHub Actions "Windows installer" (PR 9 branch); Pages deploys from git | Auto-update; signed installers | Tauri updater with signed update manifest [A: verify plugin]; release checklist `check_release.py` (licence gate) | GitHub Actions free minutes for private repos (limits apply) |
| **Scalability** | Serverless; per-player compute on the PC | OpenAI rate limits at the org level | Raise OpenAI usage tier as spend grows; model fallback list | — |
| **Disaster recovery** | — | Single points: OpenAI, Cloudflare, Stripe | See §4 | — |

## 3. Cost at 100 / 1k / 10k / 100k app owners

Assumptions [A]: realistic attach 8% (subs = owners × 8%); each sub makes ~2,000 proxy requests a
month; installer ~300 MB served from R2; errors/events scale linearly; email ≈ 3 per new buyer +
1 per sub per month. AI cost is **variable and already inside each subscription's contribution**
(see [UNIT_ECONOMICS.md](UNIT_ECONOMICS.md)); it's listed for cash planning only.

| Monthly line | 100 owners (8 subs) | 1,000 (80 subs) | 10,000 (800 subs) | 100,000 (8,000 subs) |
|---|---|---|---|---|
| Cloudflare Workers/Pages | $0 (free 100k req/day) | $0–5 | $5 | ~$7 (16M req: $5 + 6M × $0.30/M) |
| D1 | $0 | $0 | $0–5 | ~$5 |
| R2 storage + downloads | <$1 | <$1 | ~$1 | ~$3 (egress free) |
| Domain (.com, yearly ÷ 12) | $1 | $1 | $1 | $1 |
| Code signing [A] | $10 | $10 | $10 | $10 |
| Email (Resend) | $0 | $0 | $20 (Pro) | $20+ |
| Sentry | $0 | $0 | $29 (Team) | $29+ (usage) |
| PostHog | $0 | $0 | $0 | usage-based, unverified (opt-in reduces volume) |
| UptimeRobot | $0 | $0 | $0 | $13 |
| Support desk (Crisp) | $0 | $0 | $0 | $45 |
| **Fixed infra subtotal** | **~$12** | **~$12–17** | **~$66–71** | **~$133+** |
| AI spend (avg 50% of budget) | ~$13 | ~$130 | ~$1,300 | ~$13,000 |
| Payment fees (subs only) | ~$6 | ~$60 | ~$600 | ~$6,000 |
| Support time [A 0.05 tickets/owner/mo] | 5 tickets | 50 | 500 → needs help | 5,000 → part-time support hire |

At 10k owners support time, not hosting, is the first real cost. Plan for a paid part-time support
contractor around 10k–20k owners, only when revenue covers it ([KPI_DASHBOARD.md](KPI_DASHBOARD.md)).

## 4. Disaster recovery and dependency plan

| Failure | Effect | Built-in fallback | Action |
|---|---|---|---|
| OpenAI outage | Plan users can't chat/voice | Free mode (own key, NVIDIA, Ollama) still works; Anthropic provider exists | Status banner; consider fallback model list in proxy |
| OpenAI price rise | Fewer minutes per budget | Budgets in $ cap cost | Switch defaults (gpt-6.1-terra, gpt-6-luna) [V prices] |
| Cloudflare outage | No purchases, no plan proxy | App + Free mode work offline; licence cached locally | Grace period: app accepts the last valid licence for 7 days [D] |
| Stripe account frozen | No sales | — | Paddle account prepared (not opened without OK) |
| D1 data loss | Licence ledger lost | Weekly export in R2; Stripe holds customers/subscriptions | Rebuild from Stripe + export |
| GitHub lost | Code | Copies in `/mnt/project-files/NAMI`, PC, tag v0.1.0 | Keep the three copies |
| Laptop/PC dies | Dev environment | Repo + docs | Re-clone |

RTO goal: website back within 24 h; app keeps working in Free mode during any cloud outage.

## 5. What not to add (yet)

User accounts with passwords, a central chat server, cloud memories, Kubernetes/VMs, a paid
CMS, a CRM, a help-desk suite, a feature-flag service, paid analytics. Revisit only when a KPI
shows the need.

## 6. Launch-readiness checklist (technical)

- [ ] D-1..D-4 on tally's Windows PC; installer installs and starts (task 3)
- [ ] Code signing decided (or SmartScreen explained on the download page)
- [ ] Sentry + PostHog, opt-in, scrubbed (task 5)
- [ ] OpenAI project budget + alert set (owner)
- [ ] Stripe test-mode buy → key → plan → cancel → refund (task 10)
- [ ] D1 weekly export job
- [ ] Key recovery by email
- [ ] Licence grace period offline
- [ ] Compliance features: AI notice + 3-hour reminder, crisis flow, age gate (task 4, see
      [LEGAL_COMPLIANCE_CHECKLIST.md](LEGAL_COMPLIANCE_CHECKLIST.md))
