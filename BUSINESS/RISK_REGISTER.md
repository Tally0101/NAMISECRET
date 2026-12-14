# Risk register

Status: living document, reviewed every sprint review ([BUSINESS_BACKLOG.md](BUSINESS_BACKLOG.md)).
Scoring: Likelihood (L) 1 rare → 5 almost certain; Severity (S) 1 minor → 5 business-ending;
**Score = L × S** (≥15 red, 8–14 amber, ≤7 green). Scores are our judgement [A] from the evidence
in [research/](research/). Owners: T tally, G guardian, C Claude, L lawyer/accountant.

## 1. Top risks (red)

| # | Risk | Cat. | L | S | Score | Mitigation | Contingency | Owner | Trigger to act |
|---|---|---|---|---|---|---|---|---|---|
| R1 | **Trademark conflict: "NAMI" is a registered mark of the National Alliance on Mental Illness** (Reg. 8248915, Class 9) [V] | Legal | 5 | 4 | **20** | Rename before any public launch (task 1); clearance search | Character keeps name only with lawyer OK; rebrand assets | T + L | Now |
| R2 | **Nobody pays: interest in clips but low purchase intent** | Market | 4 | 5 | **20** | Waitlist + interviews + Founder's Pack test before building more; $9.99 one-time + Free mode lowers the bar | Pivot to free app + cosmetics/plans only, or creator tool (streamer co-host) | T | Waitlist <200 by day 30, or Founder's Pack <3% of alpha |
| R3 | **Companion-chatbot law non-compliance** (CA SB 243, NY Art. 47, WA/OR from 2027-01-01) — private suits $1,000/violation, NY $15k/day [V] | Legal | 4 | 5 | **20** | Build disclosure + 3-hour reminder + crisis flow + 18+ gate before any sale (task 4); lawyer review | Pause sales in affected states until fixed | C + L | Any public build without these |
| R4 | **Minor founder contracts / payments** — Stripe needs guardian owner [V]; minors' contracts voidable [U] | Legal/Ops | 5 | 4 | **20** | Guardian owns accounts; family agreement; MoR | Delay paid launch until set up | T + G | Before opening any account |
| R5 | **Windows build doesn't work well** (D-1..D-4 untested; installer untested; iGPU fps unknown) | Technical | 4 | 4 | **16** | Windows reality check first (task 3); closed alpha on varied PCs | Ship Low-quality default; system requirements on the store page; refunds | C + T | Any crash rate >5% of sessions in alpha |
| R6 | **Minecraft bot commoditised** — Mindcraft (MIT, 5.9k stars) and Player2NPC (free, 247k downloads) do the same thing [V] | Competition | 5 | 3 | **15** | Moat = persistent character, memory, avatar, clips, stream co-host; market the relationship + content, not the bot | Lean into streamer/co-host niche | T | Reviews say "same as free mod" |
| R7 | **Tencent / platform giants ship the same idea in the West** (Tencent Eciyuan beta in China; Microsoft Gaming Copilot free) [V] | Competition | 3 | 5 | **15** | Move fast on niche (Minecraft Java + streamers), privacy/offline, no subscription required | Position as indie, local-first, mod-friendly alternative | T | Western launch announcement |

## 2. Full register

| # | Risk | Cat. | L | S | Score | Mitigation | Contingency | Owner | Trigger |
|---|---|---|---|---|---|---|---|---|---|
| R8 | Users refuse to pay because Free mode is "enough" | Revenue | 3 | 3 | 9 | Plans sold on convenience (no key setup) + better model + voice; app itself is paid | Make plans the default in onboarding; adjust budgets | T | Attach <4% after 2 months |
| R9 | Users refuse to pay because AI companions feel "creepy"/stigmatised | Market | 3 | 3 | 9 | "Gaming buddy" positioning, no romance, clips show fun not dependency | Lead with streamer co-host | T | Interview objections |
| R10 | Subscription churn higher than 12%/month | Retention | 3 | 4 | 12 | New content (games/profiles), annual plans, memory makes her better over time, monthly recap | Sell more as one-time (cosmetics, packs) | T + C | Churn >15% two months running |
| R11 | Low activation: setup (keys, Minecraft, Discord) too hard | Product | 4 | 4 | **16** | Onboarding exists (PR #21); plan users need no key; one-click Minecraft join guide; measure each step | Concierge setup calls for alpha users | C | Activation <40% |
| R12 | OpenAI price rise or model removal | Platform | 3 | 3 | 9 | Dollar budgets cap cost; multiple providers (Anthropic, NVIDIA, Ollama); verify models before use | Switch default models; update TIERS | C | Pricing page change |
| R13 | OpenAI policy/ToS action against a companion app | Platform | 2 | 5 | 10 | Follow usage policies, moderation, no sexual content, adult audience | Switch provider | C | Warning email |
| R14 | NVIDIA ends free API tier (Free mode relies on it for no-key users) | Platform | 3 | 2 | 6 | Free mode also supports own key + offline Ollama | Promote Ollama/own key | C | NVIDIA notice |
| R15 | Steam rejects or restricts the app (live AI content, Minecraft wording) | Platform | 2 | 4 | 8 | Honest content survey, guardrails, Minecraft disclaimer; website sales first | Website-only | T | Review feedback |
| R16 | Discord / Twitch / Mojang policy changes block bots or AI voice | Platform | 2 | 4 | 8 | Opt-in consent, follow developer terms, don't depend on one platform | Disable that integration, keep the rest | C | Policy update |
| R17 | Payment provider freezes account (new seller, chargebacks, AI category) | Financial | 2 | 4 | 8 | MoR, clear refunds, low dispute rate, accurate business description | Paddle as backup (no account opened without OK) | G | Reserve/hold notice |
| R18 | AI cost spike from abuse (shared/leaked licence keys) | Financial | 3 | 3 | 9 | Per-key budget, daily share, rate limit (PR 9); revoke on dispute | Key rotation; device limits | C | One key used from many IPs |
| R19 | Cash runs out before revenue (domain, signing, Steam fee, legal) | Financial | 2 | 3 | 6 | $0–100 launch path; spend only after revenue; see EXECUTION_PLAN budgets | Pause paid items | T + G | Cash < 2 months fixed costs |
| R20 | Tax mistake (US sales tax, EU/UK VAT) | Legal/Fin. | 3 | 4 | 12 | Merchant of record; accountant check | Voluntary disclosure with an accountant | G + L | Any non-MoR sale abroad |
| R21 | Avatar licence: shipping a non-commercial VRM | Legal | 3 | 4 | 12 | PR 12 checker + release gate; procedural Nami fallback | Pull build, re-release | T + C | Checker fails |
| R22 | GPL contamination (Piper, FFmpeg) | Legal | 2 | 4 | 8 | Piper opt-in separate process; PyAV stubbed (PR 9) | Replace with permissive TTS | C | Lawyer advice |
| R23 | Harmful output on stream / to a vulnerable user (self-harm, slurs, sexual) | Safety/Legal | 3 | 5 | **15** | Moderation on input + output, crisis flow, blocklist, adult audience | Kill-switch for co-host; incident note; fix + disclose | C | Any report |
| R24 | Privacy incident (screen captures or voice of third parties leaked/mishandled) | Security | 2 | 5 | 10 | Local-first data, opt-in indicators, no cloud logs of prompts, consent for others in calls | Incident response; notify users | C | Report or bug |
| R25 | Secret leakage (API keys in builds/logs) | Security | 2 | 4 | 8 | Keys only in config.py/.env/Cloudflare secrets; test blocks endpoints returning keys; secret scanning | Rotate keys immediately | C | Scanner alert |
| R26 | Proxy endpoint attacked (DDoS, fake requests) | Security/Infra | 2 | 3 | 6 | Cloudflare edge, licence check, rate limit | Temporarily disable plans; Free mode keeps working | C | Spike in 4xx/429 |
| R27 | Infrastructure bottleneck: OpenAI org rate limits during a viral spike | Infra | 3 | 3 | 9 | Raise usage tier early; graceful "busy" message; budgets | Temporary waitlist for plans | C | 429s from OpenAI |
| R28 | Support overload after a viral clip (one person) | Ops | 3 | 3 | 9 | FAQ, Discord community helpers, canned answers, crash reporting | Pause new plan sign-ups; hire part-time help from revenue | T | >20 tickets/day |
| R29 | Founder burnout / school conflicts | Ops | 4 | 4 | **16** | Weekly sprints with a fixed small scope; no daily posting obligations; automate | Slow the roadmap, not the quality | T | Missed 2 sprints |
| R30 | Viral clip backlash (brand framed as "AI girlfriend for kids") | Reputation | 3 | 4 | 12 | Adult positioning, no romance, clear safety page | Public statement + changes | T | Negative press/threads |
| R31 | Bus factor: single developer + AI agents; knowledge in chats | Ops | 3 | 3 | 9 | Docs in repo (this folder, DECISIONS.md), project memory | Dev friend onboarding | T | — |
| R32 | Regulation expands (UK CP 1706, more US states, FTC rule) | Legal | 4 | 3 | 12 | Build to the strictest common rules (3-hour reminders for all, crisis flow, 18+) | Geo-limit sales | L + C | New law passed |
| R33 | Assumptions wrong (attach, churn, CAC are guesses) | Financial | 4 | 3 | 12 | Replace with beta data; decision gates below | Re-plan | T + C | Each gate |

## 3. Continue / pivot / abandon criteria

Measured on closed alpha (20–30 testers) and public beta. All thresholds are [A] starting points;
revise once — not repeatedly — after the first data.

| Gate | When | Continue if… | Pivot if… | Abandon (or pause) if… |
|---|---|---|---|---|
| G1 Demand | Day 30 of prelaunch | Waitlist ≥200 and ≥10 of 15 interviewees say they'd pay ≥$9.99 | Waitlist 50–199 or price band below $9.99 → test free app + plans/cosmetics, or streamer niche | Waitlist <50 after 3 content experiments |
| G2 Activation | Closed alpha, 4 weeks | ≥40% of testers reach a first Minecraft session or voice call; ≥25% D7 | 20–40% → fix onboarding before more marketing | <20% after two onboarding fixes |
| G3 Retention | Public beta, 8 weeks | D30 ≥15% of owners still use her weekly | 8–15% → narrow to strongest use (MC or stream co-host) | <8% |
| G4 Willingness to pay | Public beta | Founder's Pack or app conversion ≥10% of active alpha/beta users; plan attach ≥4% | Attach <4% → rework plan value (more minutes, cheaper model) | Nobody pays after 2 price/offer tests |
| G5 Unit economics | 2 months after plans go live | Contribution per sub ≥ $2 and AI ≤ 60% of plan revenue; blended CAC ≤ $4 (LTV:CAC ≥ 3) | CAC $4–8 → organic-only, stop paid tests | Contribution negative after budget changes |
| G6 Business viability | Month 12 | MRR (plans) + monthly app revenue covers fixed costs and growing ≥10%/month for 3 months | Flat → keep as a side project with minimal costs | Revenue < fixed costs for 6 months straight |

Rule: a pivot or abandon decision is made by tally in a sprint review with these numbers on the
table, written in the decision log. Never continue just because of sunk effort; never abandon
on one bad week.
