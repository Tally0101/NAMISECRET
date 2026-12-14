# Market research

Working name: NAMI (see the name issue in [BRAND_GUIDELINES.md](BRAND_GUIDELINES.md#1-the-name-problem)).
As of 2026-12-14. Labels: **[V]** verified with a source, **[A]** our assumption, **[D]** decision
waiting for tally's OK, **[R]** needs professional review. Full sources and notes:
[research/market.md](research/market.md) (S1–S46), prices in [research/prices.md](research/prices.md),
shared numbers in [research/CORE_FACTS.md](research/CORE_FACTS.md).

## 1. The short version

- Real money spent on AI companion apps is **small and concentrated**: about **$328M gross on
  mobile in H1 2026** (romantic/NSFW $162.8M, general $164.8M) [V, S5/S6], and the **top 10% of
  apps take 89% of revenue** [V, S4]. Analyst figures like "$48B in 2026" [S1] use a far wider
  definition and are **not** consumer spending. Do not quote them as our market.
- The audience is real and young: **63–77% of companion usage is male**, ~39% of romantic/mixed
  users are 18–24 [V, S43]; **72% of US teens** have used an AI companion [V, S44].
- Our niche (a companion that **plays PC games with you**) has almost no Western product yet,
  but big players are moving in: Tencent Eciyuan (China beta, Nov 2026) is nearly the same
  idea [V, S38]; Microsoft, Google, NVIDIA ship "gaming assistants" [V, S36/S37/S39].
- The Minecraft bot itself is **not** a moat: Mindcraft (MIT, 5.9k stars) and Player2NPC
  (247.7k downloads, free) do the same thing [V, S19/S33]. Our edge must be character, memory,
  avatar, voice and the clips she creates.
- Proof the format sells attention: **Neuro-sama** (AI character who games) became Twitch's
  most-subscribed channel, 160k+ active subs in Jan 2026 [V, S42].
- PC desktop-mascot buyers reward **cheap one-time prices**: MateEngine $5.49, 97% positive of
  1,018 reviews; Desktop Mate (free + $14.99 DLC) sits at "Mixed" 61% [V, S17/S18].

## 2. Market size (TAM / SAM / SOM)

We size bottom-up from measured spending and platform counts, not from analyst headlines.

| Layer | Method | Result | Label |
|---|---|---|---|
| **TAM** – consumer AI companion spend | Appfigures H1 2026 mobile spend $328M × 2 (assume H2 = H1). PC/web spend is unmeasured and excluded | **≈ $650M / year** (mobile only, gross) | [V] inputs, [A] annualising |
| Context only | Grand View "AI companion market" $48.0B (2026); Technavio +$12.28B 2025–29; VTuber market $3.13B (2026) | Not consumer software spend | [V] figures, paywalled reports |
| **SAM** – PC gamers who would want an anime companion that plays with them | Steam ≈ 42M peak concurrent (floor for active PC gamers) [V, S10] × 40% play supported games on PC × 10% open to an anime/companion product × 20% willing to pay | **≈ 336k potential paying users ≈ $5–6M / year** at ~$10 one-time + 10% plan attach at ~$60/yr | [A] all multipliers |
| **SOM** – years 1–2, solo developer | Benchmarks: MateEngine ~1k reviews (≈30–60k units by the 30–60 sales-per-review rule of thumb [A]); Player2NPC 247.7k free downloads | **5k–30k paid units, ≈ $50k–$300k gross, + 3–5% plan attach** | [A] |

What would change these numbers: whether clips go viral (biggest swing factor), Steam
discoverability, and the first real attach/churn data from the beta (no public companion-app
conversion or churn rates exist [V: none found, S4]).

Useful platform facts for planning [V]:
- Steam: ~42M peak concurrent users (2025); last official MAU 132M (2021) [S9–S11].
- Minecraft: 425M+ copies, 300k+ first-time players per day (Sept 2026) [S13]; last official
  MAU 126M (2020) [S14]. The "204M MAU" figure online has no source [S15] — do not use it.
- Twitch: 21M+ active streamers in 2025 [S16].

## 3. Who the customers are

| Fact | Source |
|---|---|
| 63–77% of companion usage is male; ~39% of romantic/mixed users are 18–24; authors suspect many are under 18 | [V, S43] |
| 72% of US teens used an AI companion; ~1/3 for social/relationship reasons; 80% still prefer real friends | [V, S44] |
| 15% of partnered US adults aged 18–30 regularly use AI romantic companions | [V, S5] |
| Revenue per download $1.18 (2025, up from $0.52) | [V, S4] |
| 17% of companion app names contain "girlfriend" | [V, S4] |

**Implication [D]:** our natural audience skews young. Because companion laws add heavy duties for
minors (see [LEGAL_COMPLIANCE_CHECKLIST.md](LEGAL_COMPLIANCE_CHECKLIST.md)) we gate at **18+** and
aim all marketing at adult PC gamers (18–30), not kids, even though Minecraft attracts kids.

## 4. How they buy

- **Subscriptions dominate companion apps**: c.ai+ $9.99/mo, Nomi $15.99/mo, Kindroid ~$13.99/mo,
  Replika Pro $19.99/mo, SuperGrok (Ani) $30/mo [V, S8/S20/S24/S26].
- **PC buyers prefer one-time**: MateEngine $5.49, ChatWaifu $3.99, Desktop Mate free + DLC
  [V, S17/S18/S30]. Desktop Mate shows players will buy cosmetic/character DLC at $14.99.
- **Points and add-ons annoy people**: Kindroid moved voice/calls to points and ended its free
  tier (Oct 2026) [V, S26].
- Our model fits both habits: $9.99 one-time app (works free with own key / NVIDIA / offline),
  optional Plus $4.99 / Gamer $9.99 plans with **hard AI budgets**, cosmetics $1.99–$4.99
  ([PRICING_MODEL.md](PRICING_MODEL.md)).

## 5. What people complain about (and what NAMI answers)

Paraphrased themes from reviews, press and Reddit coverage. We did not directly sample
r/replika, r/MinecraftAI, r/LocalLLaMA or r/vtubers yet [V: gap noted in research].

| Complaint | Where | NAMI's answer |
|---|---|---|
| "She forgot everything" – memory loss, contradictions | Replika [S24] | Local SQLite memory + 🧠 viewer: see, edit, pin, forget |
| Model swaps / filters made characters "lobotomized" | Character.AI, May 2026 backlash [S22] | Personality lives in `nami_core/` and travels across models; offline/own-key modes mean no one can swap your brain |
| Free tier cut, ads, tighter limits | Character.AI [S22], Kindroid [S26] | Free mode stays (own key / NVIDIA / Ollama); one-time app price |
| Points stacking, surprise costs | Kindroid [S26] | Two flat plans with visible budgets; graceful downgrade, never a surprise bill |
| Invasive age checks (face/ID) | Character.AI [S21/S22] | Neutral 18+ age screen; no face scans [R] |
| Privacy: GDPR fine, chats reviewed | Replika €5M fine [S24], Kindroid policy [S26] | Memories stay on the PC; screen/camera opt-in with visible indicator (docs/PRIVACY.md) |
| "It just chats, it can't *do* anything" | Desktop Mate reviews (no LLM) [S18] | She plays Minecraft, watches your game, joins Discord, co-hosts streams |

## 6. Trends that matter (2025–2026)

1. **Regulation is hardening** around companions: CA SB 243 in force since 2026-01-01, NY law
   since 2025-11-05, Washington/Oregon from 2027-01-01, FTC 6(b) study, 42 state AGs' letter,
   EU AI Act Art. 50 since 2026-08-02 [V, research/legal.md]. Positioning as a **gaming buddy**
   (not romance) and building the safety features early is both safer and a selling point.
2. **Platforms ship AI gaming sidekicks**: Microsoft Gaming Copilot (free, 18+), Google Sidekick,
   NVIDIA/Krafton PUBG Ally, Razer AVA, Tencent Eciyuan [V, S28/S36–S39]. Most are *assistants*;
   ours is a *character*.
3. **AI-character-plays-games content draws huge audiences** (Neuro-sama [S42], Project Sid coverage
   [S34]). We found **no verified view counts for AI-plays-Minecraft clips** — our own clip tests
   (task 6 in [EXECUTION_PLAN.md](EXECUTION_PLAN.md)) are the real evidence we need.
4. **Local/own-key AI demand**: Mindcraft's stars and offline products (MateEngine, ChatWaifu)
   suggest people want no-subscription, private setups [V, S17/S30/S33; demand size A].
5. **Subscription fatigue** in companion apps (free tiers cut, points) [V, S22/S26].

## 7. Underserved audiences we can own

| Audience | Why underserved | Size signal | Our fit |
|---|---|---|---|
| Solo PC gamers who want a co-op buddy, not an assistant | Copilot/Sidekick coach; Player2/Mindcraft bots have no persona | Steam 42M peak CCU [V] | Minecraft co-op, screen reactions, voice |
| Small streamers (< 50 viewers) who want a co-host | Neuro-sama is not a product; no off-the-shelf AI co-host found [A: none found] | 21M active Twitch streamers [V] | Co-host overlay, Chat vs Nami, channel points, clips |
| Subscription-tired companion users | Free tiers cut, points [V] | $650M/yr mobile spend [V] | $9.99 one-time + free mode |
| Privacy/local-first tinkerers | Big apps are cloud-only | Mindcraft 5.9k stars [V] | Ollama offline mode, local memory |
| Low-end PC owners | 3D companions often heavy | MateEngine praised for low-end support [V] | Built for integrated GPUs |

## 8. What we still need to learn (validation backlog)

| Unknown | How we learn it cheaply | Phase |
|---|---|---|
| Will people share Nami clips? | 10 private test clips, 5 friends, then 3 public posts (with OK) | Prelaunch |
| Price acceptance for $9.99 / $4.99 / $9.99 | 15 interviews + Van Westendorp survey on the waitlist | Prelaunch |
| Activation: % who reach a first Minecraft session or voice call | Alpha analytics (opt-in) | Alpha |
| Plan attach and churn | Beta with real payments (test mode first) | Beta |
| Real $/voice-minute | First capped OpenAI bill | Week 1 |

Every [A] number above gets replaced in [research/CORE_FACTS.md](research/CORE_FACTS.md) and
FINANCIAL_PROJECTIONS.xlsx as soon as we have real data.
