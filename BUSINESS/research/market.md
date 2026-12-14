# NAMI market research (as of 2026-12-14)

Rules used: every figure has a source in the list at the end ([S#]). **UNVERIFIED** = seen only in a headline/snippet or a low-quality/affiliate blog. **ASSUMPTION** = my modelling input. Research note: the web-fetch budget ran out near the end, so a few late items (the Character.AI sale, Player2 user counts, VTuber reports) are headline-level only.

## 1. Market size

**Analyst "AI companion" TAM figures. These vary widely, so treat them as directional only:**
| Source | Figure | Notes |
|---|---|---|
| Grand View Research [S1] | $36.8B (2025) → $48.0B (2026) → $318B (2033), CAGR 31.0% | Paywalled full report. A broad definition (text/voice/multimodal, plus healthcare, education and B2B). Not consumer app spend. |
| Technavio [S2] | AI companion *app* market +$12.28B over 2025–2029, CAGR 17.1% (base 2024) | Paywalled estimate. |
| Mordor Intelligence, VTuber market [S3] | $3.13B (2026) → $5.49B (2032), CAGR 9.85% | Paywalled estimate. Covers VTuber creators/agencies, not companion software. |

**Measured consumer spending (much smaller, and the most decision-relevant):**
- Appfigures via TechCrunch [S4]: companion apps had $82M in H1 2025 and were on track for $120M+ in 2025. Cumulative spend was $221M through July 2025, across 220M lifetime downloads and 337 revenue-earning apps. Revenue per download rose from $0.52 (2024) to $1.18 (2025). **The top 10% of apps take 89% of revenue.** 17% of app names contain "girlfriend".
- Appfigures via Decrypt and DigitalToday [S5][S6]: in **H1 2026, romantic/NSFW companion apps made $162.8M and PG/general companion apps made $164.8M**, so about $328M for the half year. These are gross mobile figures (before the store fee). Top H1 2026 earner: Zeta, $33M. Web-only services such as Candy AI and SpicyChat are excluded.
- Sensor Tower via OfficeChai [S7]: companion apps had about 705M hours in Q1 2026, against about 280M for dating apps.
- Grok companions launched at the $30/mo SuperGrok tier in July 2025 [S8]. This shows that big platforms now bundle anime companions.

**Platform and audience sizes:**
- Steam peak concurrent users: 41.67M (Oct 12, 2025) [S9]. Valve's 2025 Year in Review cites about 42M [S10]. The last official Steam MAU was **132M in 2021** [S11]. **No newer official MAU was found.**
- Minecraft: 350M+ copies (Nov 2025, Mojang via Minecraft Annual 2026) [S12]. 425M+ copies and 300k+ first-time players per day (Xbox CEO, Sept 2026) [S13]. The last official MAU found is **126M (May 2020)** [S14]. A "204M monthly players" claim is **UNVERIFIED**; even the site repeating it says it has no source [S15].
- Twitch: 21M+ active streamers in 2025 (Twitch's 2025 recap) [S16].
- Comparable desktop-mascot products are covered in Section 2.

**Proposed TAM/SAM/SOM method (bottom-up). All multipliers are ASSUMPTIONS:**
1. **TAM (consumer AI companion spending):** annualise Appfigures H1 2026 mobile spending, $328M × 2 ≈ **$650M/yr gross on mobile** (ASSUMPTION: H2 is flat with H1). Add an unknown web/PC share, which nobody measures. Use this instead of Grand View's $48B, which is not consumer spend.
2. **SAM (Windows PC gamers who would want an anime companion that plays with them):** start from Steam's ~42M peak concurrent users [S10] as a floor for active PC gamers, and from Minecraft's 300k new players/day [S13]. Apply ASSUMPTIONS: 40% play Minecraft Java or other supported games on PC × 10% open to an anime/companion product × 20% willing to pay ≈ 42M × 0.4 × 0.1 × 0.2 ≈ **336k potential paying users**. At about $10 one-time plus 10% subscription attach at about $60/yr, that is roughly **$5–6M/yr**.
3. **SOM, years 1–2:** benchmark against observed indie comparables. MateEngine has 1,018 Steam reviews at $5.49 [S17]. Using the common 30–60 sales-per-review rule of thumb (ASSUMPTION), that is about 30–60k units. Desktop Mate has 5,440 reviews but is free with $14.99 DLC [S18]. The Player2NPC Minecraft mod has 247.7k downloads, free [S19]. A realistic SOM for a solo developer is **5k–30k paid units (~$50k–$300k gross) plus 3–5% subscription attach (ASSUMPTION)**. The main swing factor is clip virality.

## 2. Competitors (current pricing and structure)

Prices are from sources dated 2026 where possible. Affiliate and comparison blogs are flagged.

| Product | Price / structure | Strengths | Weaknesses / notes |
|---|---|---|---|
| **Character.AI** | c.ai+ $9.99/mo, $94.99/yr (Sept 2026) [S20] | Huge character library | Under-18 open-ended chat phased out by Nov 25, 2025, with age checks via Persona, facial recognition or ID [S21]. A May 2026 backlash covered ads, tighter free limits, removed models ("Pipsqueak 2" called "lobotomized"), invasive age verification, and r/CharacterAI "quitting" threads plus splinter subreddits [S22]. Headlines report a **Chapter 11 sale / auction (~$24.7M winning bid)** in 2026 (**UNVERIFIED** details) [S23]. |
| **Replika** | Pro $19.99/mo or $69.99/yr; Ultra $29.99/mo; lifetime $299.99 [S24] (third-party review, **UNVERIFIED** against the app store) | Long-running brand with an avatar | Fined €5M by Italy's Garante (April 2025, GDPR, age verification) [S24]. Memory complaints, and adult content removed in 2023 [S24][S25]. |
| **Kindroid** | Standard ~$13.99/mo; MAX ~$98.97/mo; voice and calls cost points. **Free Lite tier ended Oct 1, 2026**, replaced by a ~50-message trial [S26] (competitor-written source) | Layered memory | Free tier gone, points-based add-ons, 18+ only. |
| **Nomi** | $15.99/mo, $99.99/yr (Sept 2026) [S20] | Known for memory | No gaming integration. |
| **Chai** | $13.99/mo, $134.99/yr [S27] (affiliate guide, Mar 2026) | Mobile scale | Text-only focus. |
| **Talkie** | ~$9.99/mo [S27] (**UNVERIFIED**) | Large app scale | — |
| **Grok companions (Ani)** | Included with SuperGrok at $30/mo [S8] | 3D anime avatar with an affection system | NSFW controversy; tied to X/xAI. |
| **Razer Project AVA** | $20 reservation deposit. **No final price**; ship window H2 2026, "subject to change" [S28]. Engadget estimated about $200 [S29] | Hardware hologram, camera, Razer brand. Earlier marketing named Grok as the model | Price and subscription unknown; avatars "not final" as of Oct 2026 [S28]. |
| **Desktop Mate** (Steam) | Free base; 49 DLC, mostly $14.99 [S18] | IP characters (Hatsune Miku etc.) | "Mixed" reviews (61% of 5,440); no LLM conversation [S18]. |
| **MateEngine** (Steam) | $5.49 [S17] | 97% positive of 1,018 reviews; open source; custom VRM; small local AI chat; tuned for low-end PCs | No game-playing or voice agent. |
| **ChatWaifu** (Steam) | $3.99 [S30] | Offline local LLM, TTS, voice cloning | Only 50% positive of 63 reviews. |
| **VTube Studio** | Not researched (fetch budget ran out) | — | Avatar tool for streamers, not an AI. |
| **Player2 (Elefant AI)** | Free models plus daily credits for frontier models; no API key needed [S31] | **Closest Minecraft rival.** The Player2NPC mod (247.7k downloads; mines, crafts, fights, optional mic) [S19]. Runs a developer revenue-share program [S32] | Needs the Player2 desktop app; companions are generic NPCs, not one persistent character. |
| **Mindcraft** (open source) | Free, MIT licence; 5.9k GitHub stars; supports Ollama and many APIs [S33] | Same stack as NAMI (Mineflayer + LLM) | DIY setup; no avatar or persona. Anyone can copy the core Minecraft feature. |
| **Altera / Project Sid** | Ran a 1,000-agent Minecraft society experiment (2024) [S34]. Reportedly became Fundamental Research Labs with $30M from Prosus (Aug 2025) [S35] (**UNVERIFIED**, fetch failed) | — | Has moved away from consumer gaming companions. |
| **Microsoft Gaming Copilot** | Free beta in the Game Bar since Sept 19, 2025; 18+; screen analysis and push-to-talk [S36] | Built into Windows | Assistant persona, not a companion; privacy and anti-cheat questions [S36]. |
| **NVIDIA ACE (PUBG Ally)** | AI teammate in PUBG; public testing from early 2026 [S37] | On-device, publisher-backed | Works only in specific games. |
| **Tencent Eciyuan** | China beta opened Nov 10, 2026; PC + mobile; price unknown [S38] | **Very close concept:** 4 anime companions watch your gameplay, voice chat, desktop pets, matching outfits | China only for now. A strong signal of where big players are heading. |
| **Google Play Games Sidekick** | Gemini-powered in-game helper on Android (Sept 2025) [S39] | — | Mobile, assistant-style. |
| **Inworld** | Now B2B infrastructure; cut prices in June 2026 [S40] | — | Not a consumer competitor. Possible supplier. |
| **Sesame** | Raised $250M (Oct 2025) [S41]; iOS voice agents in 2026 (**UNVERIFIED**, headline only) | Best-in-class voice | Not gaming. |
| **Hume, Overwolf AI apps** | Not verified (fetch budget ran out) | — | — |
| **Neuro-sama** (inspiration) | Hype Train level 126 and 160k+ active subs on Jan 5, 2026, the most subscribed channel on Twitch; ~1M followers [S42] | Proves demand for an AI character who games and streams | Not a product. |

## 3. Customer behaviour and demographics

- **Gender and age:** an arXiv study of 110 platforms (SimilarWeb data, 2025) found **63–77% of companion usage is male**, and about 39% of mixed-use and romantic-companion users are 18–24. Among 18–24 romantic-companion users the ratio is about 8:2 male. The authors suspect many of these users are actually underage [S43].
- **Teens:** 72% of US teens have used an AI companion, and over half use one a few times a month. About a third use them for social or relationship purposes; 80% still prioritise real friends (Common Sense Media, July 2025) [S44].
- **Young adults:** 15% of partnered US adults aged 18–30 regularly use AI romantic companions (BYU / Wheatley / IFS, May 2026) [S5].
- **Spending concentration:** 89% of revenue goes to the top 10% of apps; revenue per download is $1.18 [S4]. **No public conversion or churn rates were found (UNVERIFIED).**
- **Complaint themes (paraphrased):**
  - Memory loss and contradictions (Replika [S24]).
  - Filters or model swaps that make characters "generic" (Character.AI [S22]).
  - Free tiers being cut and paywalls added (Kindroid [S26], Character.AI ads and limits [S22]).
  - Invasive age verification [S22].
  - Privacy: Replika's GDPR fine [S24], and Kindroid's 2025 privacy-policy change allowing chat review [S26].
  - Points and add-on stacking that inflates the real price [S26].
- **Reddit:** r/CharacterAI is dominated by quitting and "it's dead" threads, plus migration subreddits [S22]. r/replika, r/MinecraftAI, r/LocalLLaMA and r/vtubers were **not directly sampled (UNVERIFIED)**. The large star count for Mindcraft [S33] and the offline LLM positioning of ChatWaifu and MateEngine [S17][S30] suggest real demand for local, own-key setups.

## 4. Trends 2025–2026

- **Regulation (headlines):**
  - California SB 243 (companion chatbots) signed Oct 2025, in force Jan 1, 2026.
  - FTC 6(b) orders sent to Character.AI, Meta, OpenAI, Google and Snap (Sept 2025).
  - 42 state attorneys general sent a warning letter.
  - Bills in Florida, Massachusetts, Missouri, New Jersey, Pennsylvania, Washington and Tennessee.
  - A California ballot initiative backed by Common Sense Media and OpenAI may go to voters in Nov 2026 [S45].
  - Character.AI ended teen open-ended chat [S21]. Italy fined Replika [S24].
- **AI in gaming:** platform owners now ship gaming sidekicks: Microsoft Gaming Copilot [S36], Google Sidekick [S39], NVIDIA/Krafton PUBG Ally [S37], Tencent Eciyuan [S38] and Razer AVA [S28]. Most are helpers; Tencent's is the first to frame the sidekick as anime companions.
- **Virality:** Neuro-sama's records [S42]. Project Sid drew mainstream coverage [S34]. An AI-girlfriend-in-Minecraft/Discord trend piece appeared (IBTimes, Nov 2026), though its "Minecraft Mommy" example (1.1M views) is **not confirmed** to be AI [S46]. **No verified view counts were found for AI-plays-Minecraft clips.**

## 5. Underserved audiences and gaps NAMI could own

1. **A persistent character who plays with you, not an assistant.** Copilot, Sidekick and G-Assist coach you; Player2 and Mindcraft offer generic bots. Nobody in the West ships "one 3D anime companion who joins your Minecraft world, watches your screen and remembers you". Tencent is building this for China [S38].
2. **PC and desktop companion buyers who dislike subscriptions.** MateEngine ($5.49, 97% positive) [S17] shows one-time pricing wins goodwill. Rising subscription and points fatigue [S26][S22] supports NAMI's $9.99 + bring-your-own-key / offline plan.
3. **Privacy- and local-first users.** Ollama-capable, no cloud required. This answers the privacy complaints [S24][S26] and matches what LocalLLaMA-style users likely want (UNVERIFIED theme).
4. **Small streamers.** 21M active Twitch streamers [S16] could use an AI co-host. Neuro-sama proves the format [S42], but there is no off-the-shelf "AI co-host who plays with you" product (UNVERIFIED that none exist).
5. **Duo and Discord play for lonely gamers, done safely.** Regulators are targeting romance, dependency and minors [S45]. A "gaming buddy" positioning with no dependency mechanics is more defensible than "AI girlfriend". Note: since 72% of teens have used companions [S44], a teen-ish audience requires age-gating that complies with SB 243.
6. **Risk:** the Minecraft-bot core is commoditised (Mindcraft is MIT-licensed, Player2 is free). The moat must come from character, memory, avatar and clips, not the bot.

## Sources
- S1 https://grandviewresearch.com/industry-analysis/ai-companion-market-report: $36.8B 2025, 31% CAGR
- S2 https://www.technavio.com/report/ai-companion-app-market-industry-analysis: +$12.28B 2025–29, 17.1%
- S3 https://mordorintelligence.com/industry-reports/vtuber-market: VTuber $3.13B 2026
- S4 https://techcrunch.com/2025/08/12/ai-companion-apps-on-track-to-pull-in-120m-in-2025: Appfigures 2025 spending and concentration
- S5 https://decrypt.co/373395/how-your-boyfriend-spending-ai-girlfriends: H1 2026 spending; BYU study
- S6 https://www.digitaltoday.co.kr/en/view/81239/ai-dating-app-spending-tops-400-million-as-emotional-companion-market-grows: confirms S5
- S7 https://officechai.com/ai/twice-as-many-americans-are-now-using-ai-companions-than-dating-apps-sensortower-data/: Sensor Tower hours
- S8 https://getcoai.com/news/grok-ai-launches-flirty-companions-ani-and-rudi-for-30-monthly-subscribers: Grok $30/mo
- S9 https://www.tweaktown.com/news/108287/steam-just-broke-its-concurrent-user-record-with-41-6-million-gamers/in: Steam concurrent users record
- S10 https://outof.games/news/8822-steam-posts-their-2025-year-in-review: ~42M peak concurrent
- S11 https://www.pcgamesinsider.biz/news/72901/steam-hits-132m-monthly-active-players-during-2021: 132M MAU (2021)
- S12 https://twistedvoxel.com/minecraft-surpasses-350-million-copies-sold-worldwide/: 350M copies
- S13 https://insider-gaming.com/minecraft-300000-new-players-first-time-daily/: 425M+ copies, 300k new players/day
- S14 https://www.neowin.net/news/minecraft-reaches-200-million-copies-sold-monthly-active-players-at-126-million: 126M MAU (2020)
- S15 https://minecraft.how/blog/post/minecraft-2025-year-in-review-204-million-players: the unsourced 204M claim
- S16 https://respawn.outlookindia.com/pop-culture/pop-culture-news/twitch-hits-21-million-streamers-as-uk-engagement-climbs-in-2025: 21M streamers
- S17 https://store.steampowered.com/app/3625270: MateEngine price and reviews
- S18 https://store.steampowered.com/app/3301060/Desktop_Mate/: Desktop Mate reviews and DLC
- S19 https://www.curseforge.com/minecraft/mc-mods/player2npc: Player2NPC downloads and features
- S20 https://hollywoodlife.com/2026/09/24/how-much-ai-girlfriend-cost-2026/: Nomi and c.ai+ prices
- S21 https://techcrunch.com/2025/10/29/character-ai-is-killing-the-chatbot-experience-for-minors/: Character.AI teen ban
- S22 https://www.404media.co/lobotomized-character-ai-is-showing-what-ai-enshittification-looks-like/: Character.AI backlash, Reddit
- S23 https://news.bgov.com/us-law-week/character-ai-auction-winner-boosts-cash-bid-to-24-7-million: Character.AI sale (headline only)
- S24 https://clank.pages.dev/blog/replika-review-2026/: Replika pricing, fine, complaints
- S25 https://www.pcgamer.com/a-chatbot-with-roots-in-a-dead-artists-memorial-became-an-erotic-roleplay-phenomenon-now-the-sex-is-gone-and-users-are-rioting: Replika 2023 ERP removal
- S26 https://weavai.app/blog/en/2026/10/29/kindroid-2026-review-memory-price-free-tier-changes/: Kindroid tiers and free-tier end
- S27 https://aicompanionguides.com/blog/ai-companion-pricing-guide-2026/: Chai and Talkie prices (affiliate)
- S28 https://www.roborhythms.com/razer-ava-release-date/: AVA deposit, ship window, status
- S29 https://www.engadget.com/gaming/pc/razer-put-a-waifu-in-a-bottle-at-ces-2026-205315908.html: AVA ~$200 estimate, Grok
- S30 https://store.steampowered.com/app/2331610/ChatWaifu/: ChatWaifu
- S31 https://player2.game/: Player2 model
- S32 https://blog.player2.game/p/introducing-the-player2-ai-mod-bounty: mod bounty / revenue share
- S33 https://github.com/kolbytn/mindcraft: Mindcraft stars and licence
- S34 https://www.tomsguide.com/ai/a-company-gave-1000-ai-agents-access-to-minecraft-and-they-built-a-society: Project Sid
- S35 https://techcrunch.com/2025/08/01/fundamental-research-labs-nabs-30-million-from-prosus-to-build-ai-agents-for-multiple-verticals: Altera → FRL (headline)
- S36 https://www.tomshardware.com/software/windows/gaming-copilot-hits-windows-in-public-beta: Gaming Copilot
- S37 https://www.windowscentral.com/hardware/nvidia/pubg-adds-ai-squadmates-that-listen-loot-and-fight-like-real-players-powered-by-nvidias-ace-tech: PUBG Ally
- S38 https://www.dexerto.com/gaming/tencent-launches-ai-gaming-companion-that-watches-your-screen-and-gives-advice-3427298/: Tencent Eciyuan
- S39 https://9to5google.com/2025/09/23/play-games-sidekick-gemini-live/: Google Sidekick (headline)
- S40 https://www.businesswire.com/news/home/20260610968386/en/: Inworld price cut (headline)
- S41 https://siliconangle.com/2025/10/22/sesame-raises-250m-advance-lifelike-voice-companions-wearable-devices/: Sesame $250M (headline)
- S42 https://tubefilter.com/2026/01/05/neuro-sama-vedal987-most-subscribed-hype-train-record: Neuro-sama records
- S43 https://arxiv.org/html/2507.14226v2: demographics, gender split
- S44 https://about.commonsensemedia.org/press-room/press-releases/nearly-3-in-4-teens-have-used-ai-companions-new-national-survey-finds: teen use
- S45 https://www.kelleydrye.com/viewpoints/blogs/ad-law-access/ai-chatbots-face-rising-legal-and-legislative-scrutiny: SB 243, FTC, AGs, state bills
- S46 https://www.ibtimes.co.uk/ai-companionship-gaming-loneliness-concerns-1833812: AI girlfriends in Minecraft/Discord trend piece
