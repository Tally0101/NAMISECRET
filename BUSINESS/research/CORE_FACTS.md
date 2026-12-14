# Core facts and decisions (shared source of truth for every BUSINESS/ document)

Written 2026-12-14. Every other document in BUSINESS/ must use these numbers and
decisions. If a number changes, change it here first, then in FINANCIAL_PROJECTIONS.xlsx
(sheet "Assumptions"), then in the documents that quote it.

Labels used everywhere: **[V]** verified against a cited source (see research/*.md),
**[A]** assumption (ours, to be replaced by real data), **[D]** decision (recommendation
waiting for tally's OK), **[R]** needs professional (legal/accounting) review.

## 1. Product audit (from the repo at main 65c1b99 + PR 9 + PR 12)

What exists (built and unit/headless-tested; most NOT yet run live on Windows with real keys):
- Companion core: 3D VRM avatar (procedural fallback), expressions, gestures, walking room,
  memory (SQLite) with viewer (edit/pin/forget), personality in `nami_core/`, character creator,
  onboarding (name, voice, paste key, tour).
- Brains: OpenAI (chat gpt-6.2-sol, premium gpt-6.3-astra, realtime voice gpt-realtime-2.1-mini),
  Anthropic, NVIDIA free API ("free mode"), offline Ollama with speed test.
- Voice: realtime WebRTC calls, free call path (local Whisper STT + Piper TTS, Piper opt-in GPL),
  ElevenLabs optional.
- Gaming (the commercial core): Minecraft co-op body (Mineflayer bot) + challenge modes;
  screen watching with game reaction profiles; see-through game overlay (Electron);
  post-game coach (no spoilers); Discord voice-call bot + "Playing with Nami" status;
  Twitch/YouTube stream co-host overlay, Chat vs Nami votes, channel points.
- Shareable content: clip button (9:16 MP4 + captions, F9 / "clip that"), auto-clips,
  photo mode, weekly "Our week" recap video, share links, room codes, friend invites.
- Lifestyle: outfits, decorating, rooms (beach/café/arcade), pets, music/sing, mini-games,
  watch party, achievements, reminders/study timer, phone page, duo mode, Creator Workshop
  (.namipack sharing).
- Commerce (PR 9, not merged): Windows installer (PyInstaller + Tauri, untested on Windows),
  Cloudflare Pages/Functions/D1/R2 website, Stripe Checkout, licence keys, plans with hard AI
  budgets (Plus $2.50, Gamer $5.50 per month; 25% max per day; 60% max on voice at an
  estimated $0.03/min). Sales thread is wiring plan budgets into voice/vision/Minecraft now.
- Sellable avatar (PR 12, not merged): release checker; tally must re-export the VRoid model
  with commercial settings. Today's nami.vrm is personal non-profit: cannot ship.

Technical maturity / launch readiness: **feature-rich, verification-poor.** Open P0s:
Windows run (D-1), Tauri on Windows (D-2), real VRM (D-3), iGPU fps (D-4), Windows installer
test, live API runs (voice, vision, Twitch, Discord), website not deployed, no code signing,
no crash reporting, no analytics. One possibly flaky backend test.

Compliance gaps found in the audit (must fix before any public sale) [R]:
- No recurring "I'm an AI, not a human" notice (CA SB 243, NY GBL Art. 47: start + every 3 h).
- No self-harm / crisis protocol or 988 referral (only a co-host chat blocklist).
- No age gate (recommend 18+). No published crisis-protocol page.
- Product name "NAMI" collides with a registered USPTO mark of the National Alliance on
  Mental Illness (Reg. 8248915, Class 9 incl. software) [V, research/legal.md]. Rename before launch.

Unique selling proposition: **one persistent anime companion who actually plays with you**
(joins your Minecraft world as her own player, watches your screen, talks by voice, joins your
Discord call and co-hosts your stream) and turns your sessions into shareable clips. Runs on
modest PCs, works free (own key / NVIDIA / offline) and never sells affection.

Strongest commercial features (ranked): 1 Minecraft co-op + clips, 2 screen-watching reactions,
3 voice calls, 4 stream co-host, 5 Discord presence, 6 cosmetics (outfits/rooms).
Features that add cost without selling (freeze, hide behind "Labs", no new work): phone page,
duo mode, sing mode, watch party, mini-games, study timer/reminders, Moonpatch Garden, room
codes website side, Creator Workshop online sharing.

Minimum viable commercial product (MVCP): signed-or-explained Windows installer; onboarding;
chat + voice with plan budgets; Minecraft co-op; screen watching; clip button; stream co-host;
licence keys + plans; AI disclosure + crisis protocol + 18+ gate; crash reporting; refund flow.

## 2. Positioning [D]
"Gaming buddy", never "AI girlfriend". Adult audience (18+). Fairness rules: sell looks and AI
use only; no affection/levels for money, no loot boxes, no FOMO timers, no guilt, no streak
punishment, graceful downgrade when a plan ends.

## 3. Prices [D] (current PR 9 prices kept; additions marked new)
| Item | Price | Notes |
|---|---|---|
| App (one-time) | $9.99 | includes Free mode: own key, NVIDIA free API, offline Ollama |
| Plus | $4.99/mo · new $49.99/yr | gpt-6.2-sol, AI budget $2.50/mo (≈50 voice min at est. $0.03/min) |
| Gamer | $9.99/mo · new $99.99/yr | gpt-6.3-astra, AI budget $5.50/mo (≈110 voice min) |
| Founder's Pack (new, beta only) | $29.99 one-time | app + 3 months Plus + founder outfit + name in credits; ends at commercial launch, announced in advance, no countdown timers |
| Cosmetic packs (new) | $1.99–$4.99 | outfits, rooms, pets; never gameplay or affection |
| Top-up voice packs (phase 2) | e.g. $2.99 for ~60 voice min | only after 1 month of real usage data |
| Streamer tier (later, only if data justifies) | $19.99/mo | budget ~$11, co-host heavy use |
Steam: app $9.99 with Valve regional pricing; plans through Steam billing only (Steam budgets
$2.00/$4.50 already in TIERS). No free trial of paid plans: the app already has Free mode;
new buyers get a one-time $0.50 AI starter credit [D, A cost].

## 4. Unit costs [V prices, A usage]
- OpenAI per 1M tokens: gpt-6.2-sol $2 in / $0.10 cached / $10 out; gpt-6.3-astra $8/$0.40/$40;
  gpt-6-luna $0.10/$0.50 (cheap fallback); realtime-2.1-mini audio $10 in / $20 out
  → est. $0.02–0.04/min (we use $0.03). Cached pages disagreed (sol $1 vs $2): recheck live. [V]
- Stripe card 2.9% + $0.30; +1.5% international; Billing 0.7%; Tax 0.5%; Managed Payments
  (merchant of record) 3.5% — modelled as ADDITIONAL to card fees (conservative) until Stripe
  confirms. Dispute $15. [V]
- Paddle 5% + $0.50 (alternative MoR). Lemon Squeezy is closing 2027-03-31: do not use. [V]
- Cloudflare Workers $5/mo plan covers 10M requests; D1/R2 free tiers cover launch. [V]
- Steam: $100 app fee (recouped after $1k), 30% share. [V]
- Domain .com ~$11/yr. Code signing: Azure Artifact Signing price unverified (reported ~$10/mo);
  SSL.com EV $349/yr. Sentry/PostHog/UptimeRobot/Resend/Crisp free tiers cover launch. [V]
- AI usage assumption: average subscriber uses 50% of their AI budget; 15% hit the cap. [A]

Per-unit contribution (site sale, US card, MoR on, conservative):
| | Gross | Payment+MoR+Billing | AI (avg / at cap) | Infra | Contribution avg / worst |
|---|---|---|---|---|---|
| App $9.99 | 9.99 | 0.94 | 0.50 starter credit | 0.02 | 8.53 |
| Plus $4.99/mo | 4.99 | 0.65 | 1.25 / 2.50 | 0.05 | 3.04 (61%) / 1.79 (36%) |
| Gamer $9.99/mo | 9.99 | 1.02 | 2.75 / 5.50 | 0.05 | 6.17 (62%) / 3.42 (34%) |
| App on Steam | 9.99 | 3.00 (30%) | 0.50 | 0 | 6.49 |
Heavy users cannot make a subscriber unprofitable: the hard budget caps AI cost below price
minus fees (already in PR 9 code). Remaining exposure: Free mode costs us nothing (user's own
key/NVIDIA/local); starter credit is capped at $0.50.

## 5. Scenario drivers (FINANCIAL_PROJECTIONS.xlsx) [A]
| Driver | Conservative | Realistic | Aggressive |
|---|---|---|---|
| Paid launch month (after beta) | M4 | M4 | M4 |
| New app buyers in launch month | 60 | 200 | 600 |
| Monthly growth in new buyers (M5–M24) | 6% | 12% | 20% |
| Share of buyers on Steam (from M7) | 50% | 50% | 50% |
| Plan attach (new subs per new buyer) | 4% | 8% | 12% |
| Monthly sub churn | 12% | 9% | 7% |
| Gamer share of subs | 25% | 30% | 35% |
| Annual-plan share | 10% | 15% | 20% |
| Cosmetics spend per buyer (lifetime, spread) | $0.50 | $1.00 | $2.00 |
| Paid marketing per month | $0–100 | $100–500 | $500–2,000 |
| Blended CAC (paid spend / new buyers) | computed | computed | computed |
Benchmarks behind them: companion-app revenue per download $1.18 [V]; MateEngine ~1k Steam
reviews at $5.49 [V]; no public companion conversion/churn data exists [V: none found], so
attach and churn are pure assumptions to be replaced after beta.

## 6. Legal must-dos [R]
Guardian owns Stripe/Steam/OpenAI/bank accounts while tally is under 18 (Stripe requires it [V]);
consider a parent-owned LLC. Merchant of record (Stripe Managed Payments or Paddle) for tax.
AI disclosure + 3-hourly reminder, crisis protocol + 988 + published page, 18+ neutral age gate,
no romance/sexual mode, no dependency/guilt (WA/OR from 2027-01-01), ROSCA + California ARL
subscription flows (consent, annual reminder, online cancel), EU withdrawal waiver checkbox,
GDPR DPIA + OpenAI DPA, Discord/Twitch third-party voice consent, Minecraft naming rules
("NOT AN OFFICIAL MINECRAFT PRODUCT"), Piper stays opt-in separate download, VRM re-licence,
trademark search + rename.

## 7. Hard limits
No spending, publishing, account sign-ups, deployments or binding agreements without tally's
OK. Everything in BUSINESS/ is a plan.

## 8. First ten tasks [D] (same list in EXECUTIVE_SUMMARY, EXECUTION_PLAN, BUSINESS_BACKLOG)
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
