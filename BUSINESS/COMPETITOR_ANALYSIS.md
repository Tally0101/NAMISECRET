# Competitor analysis

As of 2026-12-14. Prices are current where a 2026 source exists; third-party or affiliate
sources are flagged. Sources: [research/market.md](research/market.md) (S-numbers).
Labels: [V] verified, [A] assumption, [U] unverified/headline only.

## 1. The landscape in one picture

| | Has a persistent character | Plays games *with* you | PC desktop | One-time price |
|---|---|---|---|---|
| Character.AI, Replika, Kindroid, Nomi, Chai, Talkie | ✅ | ❌ | ❌ (web/mobile) | ❌ |
| Grok Ani, Razer AVA | ✅ | ❌ / partly (AVA watches) | AVA hardware | ❌ |
| Desktop Mate, MateEngine, ChatWaifu | ✅ (mascot) | ❌ | ✅ | ✅ |
| Player2 / Player2NPC, Mindcraft | ❌ (generic bots) | ✅ Minecraft | ✅ | free |
| Gaming Copilot, Sidekick, PUBG Ally, G-Assist | ❌ (assistant) | coaching / one game | ✅ / mobile | free |
| **Tencent Eciyuan** | ✅ 4 anime companions | ✅ watches play | ✅ PC+mobile | unknown (China only) |
| **NAMI** | ✅ | ✅ Minecraft body, screen, Discord, stream | ✅ | ✅ $9.99 + optional plans |

The only product in our exact box is Tencent's, and it is China-only for now.

## 2. Direct and indirect competitors

| Product | Type | Price / structure | Strengths | Weaknesses | Source |
|---|---|---|---|---|---|
| Character.AI | Direct (companion) | c.ai+ $9.99/mo, $94.99/yr | Huge character library, brand | Under-18 chat ended; May 2026 backlash (ads, limits, "lobotomized" models, ID checks); reported Chapter 11 sale [U] | S20–S23 |
| Replika | Direct | Pro $19.99/mo or $69.99/yr; Ultra $29.99/mo; lifetime $299.99 (third-party) | Long-running, avatar | €5M GDPR fine; memory complaints; 2023 content removal backlash | S24, S25 |
| Kindroid | Direct | ~$13.99/mo; MAX ~$98.97/mo; voice/calls cost points; free tier ended Oct 2026 (competitor-written source) | Layered memory | Points stacking, free tier gone | S26 |
| Nomi | Direct | $15.99/mo, $99.99/yr | Memory reputation | No gaming | S20 |
| Chai / Talkie | Direct (mobile) | Chai $13.99/mo; Talkie ~$9.99/mo [U] | Mobile scale | Text focus | S27 |
| Grok companions (Ani) | Direct | Inside SuperGrok $30/mo | 3D anime avatar, big platform | NSFW controversy, tied to X | S8 |
| Razer Project AVA | Direct (hardware) | $20 deposit, no final price, ~$200 estimate | Hardware hologram, Razer brand | Not shipped, price unknown | S28, S29 |
| Desktop Mate (Steam) | Direct (PC mascot) | Free + 49 DLC mostly $14.99 | Licensed characters (Miku) | "Mixed" 61% of 5,440; no LLM chat | S18 |
| MateEngine (Steam) | Direct (PC mascot) | $5.49 | 97% positive of 1,018; custom VRM; low-end friendly; open source | No game play or voice agent | S17 |
| ChatWaifu (Steam) | Direct (PC) | $3.99 | Offline LLM, TTS | 50% positive of 63 | S30 |
| Player2 / Player2NPC | Direct on Minecraft | Free + daily credits; mod 247.7k downloads | Mines, crafts, fights; dev revenue share | Needs Player2 app; generic NPCs, no one persistent character | S19, S31, S32 |
| Mindcraft | Indirect (open source) | Free, MIT, 5.9k stars | Same stack as ours (Mineflayer + LLM) | DIY, no avatar or persona | S33 |
| Microsoft Gaming Copilot | Indirect | Free beta in Game Bar, 18+ | Built into Windows | Assistant, not companion; privacy questions | S36 |
| NVIDIA ACE / PUBG Ally | Indirect | Inside PUBG | On-device, publisher-backed | One game | S37 |
| Google Play Games Sidekick | Indirect | Free (Android) | Gemini | Mobile, assistant | S39 [U] |
| Tencent Eciyuan | Direct (future) | China beta Nov 10, 2026, price unknown | Same concept, huge resources | China only today | S38 |
| Neuro-sama | Inspiration | Not a product | Proves the format (160k+ subs) | — | S42 |
| Inworld, Sesame | Suppliers/adjacent | B2B / voice | Voice tech | Not consumer gaming | S40, S41 [U] |
| VTube Studio, Hume, Overwolf AI apps | Adjacent | Not researched yet | — | — | gap |

## 3. Price positioning

| Monthly AI price | Product |
|---|---|
| $30 | SuperGrok (Ani) |
| $19.99 | Replika Pro |
| $15.99 | Nomi |
| $13.99 | Kindroid, Chai |
| $9.99 | c.ai+, **NAMI Gamer** |
| $4.99 | **NAMI Plus** |
| $0 + your own key / NVIDIA / offline | **NAMI Free mode**, Mindcraft, Player2 (credits) |

One-time PC: ChatWaifu $3.99 · MateEngine $5.49 · **NAMI $9.99** · Desktop Mate DLC $14.99.
We are the cheapest subscription among character companions and mid-priced among PC mascots,
justified by doing far more (game play, voice, clips).

## 4. How NAMI wins

1. **She does things, not just talks.** Only Tencent matches "character + plays with you", and
   not in the West. Every marketing asset should *show* her playing.
2. **Clips are the product's own advertising.** Clip button, auto-clips, recap video, photo mode
   are built in; no competitor turns sessions into ready-to-post 9:16 videos.
3. **Honest pricing.** One-time app, free mode, visible AI budgets, no points, no affection for
   sale — the opposite of the complaints driving people away from Character.AI and Kindroid.
4. **Memory you control** (🧠 viewer) and local storage answer the memory and privacy complaints.
5. **Runs on modest PCs** (iGPU target) — MateEngine's praise shows this matters.
6. **Streamer tools** (co-host, Chat vs Nami, channel points) give us a B2C-creator wedge no
   companion app has.

## 5. Threats and responses

| Threat | Likelihood | Impact | Response |
|---|---|---|---|
| **Tencent Eciyuan** goes global | Medium (12–24 months) [A] | High | Move fast on Western creators and Minecraft Java; own the "she plays *with* you" clip niche first; keep prices low |
| **Player2** adds a persistent anime persona | Medium | High | Our persona, avatar, memory and clips are built; Player2 is a platform for many NPCs. Consider integration rather than war (their dev revenue share [S32]) |
| **Mindcraft** forks with an avatar | Medium | Medium | Open source can't easily ship polish, voice, onboarding, safety, clips; compete on "works in 5 minutes" |
| **Microsoft Gaming Copilot** adds a persona | Low–medium | High (free, built into Windows) | Be the fun character, not the helper; emphasise Minecraft body, stream co-host, personality |
| **Razer AVA / Grok Ani** capture anime-companion buyers | Medium | Medium | Different price (we're $9.99 vs $30/mo or hardware), and we play games |
| **MateEngine / Desktop Mate** add LLM chat | High | Medium | They are mascots; our moat is gameplay + clips. Watch their reviews for features players ask for |
| Character.AI/Replika cut prices | Low | Low | Different job (PC gaming) |
| Regulation hits "companions" broadly | High | Medium | Be compliant first and say so (AI disclosure, crisis protocol, 18+, no romance) |

## 6. Watch list (check monthly, 30 minutes)

- Steam pages: MateEngine, Desktop Mate, ChatWaifu — price, review %, new DLC.
- Player2 blog and CurseForge downloads for Player2NPC.
- Mindcraft GitHub releases and stars.
- Tencent Eciyuan international news; Microsoft Gaming Copilot updates.
- r/CharacterAI and r/replika top posts for new complaints we can answer.

Record changes in [research/market.md](research/market.md) with date and source.
