# Customer acquisition and the organic growth engine

Labels: [V] verified, [A] assumption, [D] decision waiting for tally's OK. Channels and
campaigns: [GO_TO_MARKET_STRATEGY.md](GO_TO_MARKET_STRATEGY.md). Metric definitions:
[KPI_DASHBOARD.md](KPI_DASHBOARD.md).

## 1. The idea

Every session with Nami can produce something worth sharing. We already built the sharing
tools; the job now is to make sharing **easy, honest and rewarding** — and to measure it.

## 2. Existing features that drive organic growth

| Feature (already built) | What gets shared | Where | What to add (small) |
|---|---|---|---|
| **Clip button** (F9 / "clip that", 9:16 MP4 + captions) | Funny/epic moments | TikTok, Shorts, Reels | Small watermark (name + URL); "copy caption" button; one-click save to a folder the user picks [D] |
| **Auto-clips** (hype meter) | Moments the player missed | same | Weekly "best 3 auto-clips" card |
| **"Our week" recap video** | 30–60 s weekly story | TikTok, Discord | Hashtag suggestion #MyNamiWeek; music templates (licensed) |
| **Photo mode** 📸 | Posed screenshots | X, Reels, Discord | Frame templates |
| **Discord "Playing with Nami" status** | Passive visibility to friends | Discord | Link to site in status (if Discord allows) [R] |
| **Room codes + visits** | "Look at my room" | Discord, Reddit | Website side of codes (PR 9 site) |
| **Friend invites + best-friends poster** | Direct invites | Discord, DMs | Website endpoint + `nami://` deep link (on roadmap) |
| **Chat vs Nami / channel points** | Live viewers see her | Twitch | "Get Nami" panel image for streamers |
| **Stream co-host overlay** | Nami on stream | Twitch, YouTube | Overlay credit line (optional, streamer's choice) |
| **Creator Workshop `.namipack`** | Outfits, rooms, characters | Discord, Reddit | Gallery page later |
| **Achievements / trophy shelf** | Bragging | Discord | Shareable trophy card |

## 3. Growth loop

```
Acquisition → Activation → Engagement → Retention → Referral → Revenue
     ↑                                                    │
     └──────── clips, recaps, invites, streams ←──────────┘
```

| Stage | Definition | Target (first 90 days) [A] | Main levers |
|---|---|---|---|
| **Acquisition** | Visitor → download (or waitlist sign-up prelaunch) | Site visit→purchase 2–4%; waitlist conversion 10% at launch | Clips, streamers, Steam page |
| **Activation** | First "aha" within 24 h: a voice call **or** first Minecraft session **or** first clip | ≥40% of new users | Onboarding (built), "try a clip" step, setup checker for Minecraft |
| **Engagement** | ≥3 sessions in week 1 | ≥30% | Challenge modes, recap, mini-games |
| **Retention** | D1 / D7 / D30 active | 40% / 25% / 12% | Weekly recap, new challenge each week, memory that pays off |
| **Referral** | Users who share a clip or send an invite | ≥15% share ≥1 clip in month 1 | Watermark, invites, recap |
| **Revenue** | App purchase; plan attach; cosmetics | Plan attach 8% (realistic case) [A] | Visible value of Plus/Gamer (voice minutes), honest upgrade prompts |

All targets are starting guesses; replace them with alpha data ([KPI_DASHBOARD.md](KPI_DASHBOARD.md)
lists thresholds and corrective actions).

## 4. Referral design (fair, not manipulative)

**Give a friend, both get a look.** [D]
- Each buyer gets a personal invite link (existing friend-invite system).
- When a friend **buys** the app through it, **both** get an exclusive cosmetic (e.g. "Best
  Friends" poster + matching outfit colourway). Cosmetics only — never AI credit that could be
  farmed, never affection, never levels.
- Cap: 10 rewarded referrals per person (prevents spam farming). No leaderboards for invites.
- Clear text: "Your friend gets the same reward. No points, no tricks."
- Self-referral and refunded purchases don't count.
- Optional later: Plus subscribers can gift one free month of Plus to a friend per quarter
  (cost ≤ $2.50 AI budget each) — test only after margins are proven.

What we **won't** do: contact-list scraping, auto-posting, "invite 5 friends to unlock",
streak rewards, fake scarcity, rewarding public reviews (Steam forbids incentivised reviews).

## 5. Creator program [D]

| Tier | Who | They get | We ask | Cost to us |
|---|---|---|---|---|
| **Early Access** | Streamers 5–50 avg viewers, MC YouTubers <20k subs | Free key + 2 months Gamer | Try her on stream; honest feedback; disclose free access | ≤$11 AI per creator (budget cap) [V cap] |
| **Partner** | Creators who stream with Nami ≥4 times/month | Creator code, affiliate % (e.g. 20% of app sales via code) [A] | Keep disclosing; share clips | % of sales only |
| **Featured** | Best clips / Workshop makers | Featured on our channels, cosmetic credit | Permission to repost | $0 |

Rules: written disclosure (#ad / "got it free"), no scripts forcing positive reviews, no
sexualised content, 18+ creators only, creator agreements reviewed before signing [R].

## 6. Acquisition budget by channel

Matches the budget tiers in [EXECUTION_PLAN.md](EXECUTION_PLAN.md). Spend only with tally's OK.

| Total budget | Content tools | Creators (keys/AI cost) | Paid tests | Community prizes | Notes |
|---|---|---|---|---|---|
| **$0** | Free editors (CapCut free, OBS) | Free keys (AI cost covered by budget caps from revenue) | — | — | Organic only |
| **$100** | $0 | $55 AI for 5 early-access creators | — | $0 (in-app cosmetic prizes) | Rest goes to the domain first ([INFRASTRUCTURE_COSTS.md](INFRASTRUCTURE_COSTS.md)) |
| **$500** | $0 | $200 AI for ~18 creators | $200 one TikTok Spark test (4 days at $50/day min [V]) | $100 | Only after organic hooks proven |
| **$1,000** | $100 (music licence/editing) | $300 | $400 | $200 | |
| **$5,000** | $300 | $1,200 (incl. 2 paid micro-integrations ~$500 each [V indicative]) | $2,500 | $1,000 | Needs CAC < 1/3 LTV |
| **$10,000** | $500 | $3,500 | $5,000 | $1,000 | Only from profits |

## 7. CAC rules

- **Blended CAC** = paid spend ÷ new buyers. **Paid CAC** = channel spend ÷ buyers attributed to it.
- First-year value per app buyer (realistic case): $8.53 app contribution + plan contribution
  × attach ([UNIT_ECONOMICS.md](UNIT_ECONOMICS.md)). Keep paid CAC **≤ 1/3** of that.
- Stop any paid channel whose CAC is above the threshold for 2 consecutive weeks.
- Attribution: UTM tags on all links, creator codes at checkout, "How did you hear about us?"
  (optional) in onboarding.
