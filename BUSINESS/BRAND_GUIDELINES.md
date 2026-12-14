# Brand guidelines

Labels: [V] verified, [A] assumption, [D] decision waiting for tally's OK, [R] needs
professional review. Positioning lives in [PRODUCT_POSITIONING.md](PRODUCT_POSITIONING.md).

## 1. The name problem

"NAMI" is a registered US trademark of the **National Alliance on Mental Illness**
(USPTO Reg. 8248915, registered 2026-05-12, including Class 9 software) [V,
[research/legal.md](research/legal.md)]. A companion app that also shows crisis messages under
the same name invites confusion with a mental-health charity. **Recommendation: rename the
product before any public launch** [D][R]. Whether the *character* can still be called Nami
is a question for a trademark lawyer [R].

Until then **NAMI stays the working name** in code and documents.

Candidate product names — **availability NOT checked** (no USPTO/EUIPO, Steam, domain or
social-handle search done yet; that is task 1 in [EXECUTION_PLAN.md](EXECUTION_PLAN.md)):

| # | Candidate | Why it might work |
|---|---|---|
| 1 | **Player Two Nami** / "P2 Nami" | Says "co-op buddy"; keeps the character name if cleared [R] |
| 2 | **Kozumi** | Short, anime-friendly, no obvious meaning clash |
| 3 | **CoopPal** | Describes the job; easy to remember |
| 4 | **Hoshi Play** | "Hoshi" = star; playful |
| 5 | **Mira: Game Buddy** | Short character-style name + category |
| 6 | **Respawn Buddy** | Gaming word; check for game-studio conflicts (Respawn Entertainment!) — likely risky |

Check each: USPTO TESS/Trademark Center (Classes 9, 41, 42), EUIPO eSearch, Steam store search,
.com/.gg domains, TikTok/YouTube/X/Discord handles. Free to search; registering costs money and
needs tally's OK.

## 2. Messaging: do and don't

| Do | Don't |
|---|---|
| "AI gaming buddy", "your player two", "she plays with you" | "AI girlfriend", "waifu who loves you", "she'll never leave you" |
| "She's an AI" — say it clearly, in the store page, onboarding and ads | Imply she's a real person, sentient, or "really feels" anything |
| Show real gameplay and real clips (unedited AI responses) | Fake or scripted clips presented as real; edited responses without saying so |
| "Pay once. Optional AI plans." | "Free" without saying what is free (Free mode needs your own key, NVIDIA or a local model) |
| "Works on most PCs" after we measure it | Performance/latency numbers we haven't measured (CLAUDE.md rule) |
| "Memory you can see, edit and delete" | Therapy, mental-health or loneliness-cure claims [R] |
| Hype wins, tease fails, celebrate together | Guilt ("she missed you", "don't leave her"), streak pressure, FOMO timers |
| "Can play Minecraft: Java Edition with you" + disclaimer | "Minecraft AI", Minecraft logo, Minecraft screenshots as the main key art |

Required lines:
- **AI disclosure** (store page, site footer, onboarding): "Nami is an AI. She is not a human."
- **Minecraft disclaimer** wherever Minecraft is mentioned: "NOT AN OFFICIAL MINECRAFT PRODUCT.
  NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT." [V]
- **Age**: "For players 18+." [D][R]

## 3. Voice and tone

- **Nami's voice (in clips and social):** short, cheeky, gamer slang in moderation, quick to
  laugh at herself. Never mean about the player's body, never sexual, never clingy.
- **Brand voice (site, store, support):** plain, friendly, honest about limits. Short sentences.
  Explain prices in dollars, not points.
- **Support voice:** calm, fast, human. Offer refunds without a fight.

Examples:
- ✅ "She stole your diamonds. She's not sorry."
- ✅ "Plus gives Nami a bigger brain for about 50 minutes of voice a month."
- ❌ "Nami has been waiting for you all day 🥺"
- ❌ "Unlock her love with Gamer!"

## 4. Visual notes

- **Character:** the official sellable avatar (PR 12) once re-exported with commercial settings;
  until then the procedural Nami. Never use the personal-licence `nami.vrm` in marketing [V].
  Adult character design; modest outfits in key art [R].
- **Colours:** use the app's existing neon/arcade palette (styles.css) so ads match the product.
  Pick 1 primary + 1 accent + dark background; keep contrast WCAG AA for text.
- **Type:** one rounded display font for headings, system UI font for body.
- **Key art formula:** Nami + a game moment + one-line caption. Vertical 9:16 first.
- **Clip frame:** the existing clip caption style + small watermark (name + URL). Paid plans may
  remove the tag later [D].
- **Don't:** Minecraft logo, other studios' characters, BOOTH/VRoid Hub assets without a
  commercial licence.

## 5. Website copy (draft) [D]

**Hero**
> # She doesn't just chat. She plays.
> Nami is an AI gaming buddy for your PC. She joins your Minecraft world, watches your game,
> talks with you by voice and turns your best moments into clips.
> **[Get Nami – $9.99]**  [Watch her play ▶]
> *Windows 10/11 · Works on most PCs · Free mode with your own AI key · 18+*

**Features (6 cards)**
1. **Plays with you** — She joins Minecraft: Java Edition as her own player. Build, mine, fail together.
2. **Watches your game** — Share a window and she reacts to what happens. Off by default, with a clear indicator.
3. **Talks out loud** — Real-time voice calls. Interrupt her any time.
4. **Clip that** — Press F9 or say "clip that" for a ready-to-post vertical clip with captions.
5. **Joins your Discord & stream** — Hangs out in voice calls (everyone opts in) and co-hosts your stream with chat votes.
6. **Remembers you — your way** — See, edit, pin or delete every memory. Stored on your PC.

**How it works:** 1 Download → 2 Pick a voice and an AI (free mode or a plan) → 3 Play.

**Pricing**
| Free mode | Plus | Gamer |
|---|---|---|
| Included with the $9.99 app | $4.99/mo or $49.99/yr | $9.99/mo or $99.99/yr |
| Use your own AI key, NVIDIA's free API or a local model | Nami's cloud brain, ~50 voice minutes a month | Smarter brain, ~110 voice minutes a month |
| | AI budget $2.50/mo — never a surprise bill | AI budget $5.50/mo — never a surprise bill |
Footnote: "Voice minutes are estimates. When your monthly AI budget runs out, Nami keeps working
in free mode until it resets. Cancel any time in your account."

**FAQ**
- *Is Nami a real person?* No. Nami is an AI. She can make mistakes.
- *Does it work on my PC?* Windows 10/11; built for integrated graphics. (Publish minimum specs after task 3.)
- *Is it free?* The app costs $9.99 once. Free mode works with your own AI key, NVIDIA's free API or an offline model. Plans are optional.
- *What happens to my data?* Memories stay on your PC. Screen watching and camera are off until you turn them on.
- *Can I cancel?* Yes, online, in two clicks. Refunds: see the refund policy.
- *Is this an official Minecraft product?* No — see disclaimer.
- *Is this an AI girlfriend?* No. Nami is a gaming buddy. No romance mode.
- *Age?* 18+.

## 6. Landing page structure

1. Hero (headline, 1-line sub, buy + watch buttons, 9:16 clip autoplay muted)
2. Social proof strip (beta tester quotes — only real ones, with permission)
3. 6 feature cards, each with a 5-second looping clip
4. "How it works" in 3 steps
5. Pricing table + "never a surprise bill" explanation
6. Safety & honesty block (AI disclosure, crisis protocol link, privacy, 18+)
7. FAQ
8. Waitlist / newsletter form (prelaunch) → buy button (launch)
9. Footer: terms, privacy, refunds, crisis protocol page, Minecraft disclaimer, contact

## 7. Store description (Steam / Microsoft Store) [D]

**Short (≤300 chars):**
> An AI gaming buddy who actually plays with you. Nami joins your Minecraft world, watches your
> game, talks by voice, hangs out in Discord and co-hosts your stream — then clips your best
> moments. Pay once; optional AI plans. Nami is an AI, not a human.

**Long:**
> **She doesn't just chat. She plays.**
> Nami is a 3D anime AI companion who lives on your desktop and joins your games.
> - **Co-op in Minecraft: Java Edition** — she joins as her own player: mining, building, challenge modes.
> - **Screen reactions** — share a game window and she cheers, teases and gives (spoiler-free) tips.
> - **Real-time voice** — talk naturally; interrupt any time.
> - **Clips & recap** — F9 or "clip that" makes a vertical clip with captions; a weekly recap of your best moments.
> - **Discord & streaming** — joins voice calls (everyone opts in), co-hosts your stream with Chat vs Nami votes.
> - **Make her yours** — outfits, rooms, pets, a character creator.
> - **Memory you control** — see, edit, pin or delete what she remembers; stored on your PC.
> - **Runs on normal PCs** — designed for integrated graphics.
> **AI options:** use your own AI key, NVIDIA's free API or an offline model at no extra cost, or
> pick an optional plan (purchased through Steam).
> **Honest by design:** Nami is an AI and says so. No romance mode, no loot boxes, no paying for affection.
> *AI content disclosure: Nami's speech and text are generated live by AI models with safety
> filters and a crisis-referral protocol.*
> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

## 8. Promotional messages (ready to adapt)

1. "She doesn't just chat. She plays. 🎮"
2. "POV: your AI buddy stole your diamonds and blamed the creeper."
3. "Pay once. She plays forever. (Optional AI plans, never a surprise bill.)"
4. "Your stream's new co-host argues with chat so you don't have to."
5. "Press F9. Clip that."
6. "Memory you can actually see and edit."
7. "Works offline with a local model. No account needed for free mode." *(verify before use)*
8. "Built for laptops, not just RTX rigs." *(only after fps measured)*

All promotional messages need tally's approval before anything is posted or paid for.
