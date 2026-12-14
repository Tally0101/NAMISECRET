# NAMI — third-party price check (as of 2026-12-14)

Method: official pages fetched with WebFetch (many served as cached copies dated 2026-12-07 to 2026-12-14, noted where relevant). **UNVERIFIED** = could not confirm on an official page (the session's fetch budget ran out, or the page shows no number); best secondary source given. All prices USD unless stated. Ranges marked *indicative* are survey data, not quotes.

## 1. AI model APIs

**OpenAI, Standard tier, short context, per 1M tokens** — https://developers.openai.com/api/docs/pricing (copy dated 2026-12-14). Note: an older cached copy (2026-12-07) showed gpt-6.2-sol at $1/$0.05/$5. The newest copy is used here. Check the live page before setting plan prices.

| Model | Input | Cached | Output | Notes |
|---|---|---|---|---|
| gpt-6.3-astra (premium) | $8.00 | $0.40 | $40.00 | Above 272k input tokens: $16 / $0.80 / $60. Batch is 0.5x, Fast mode 2x. Accepts text, image and audio input (https://developers.openai.com/api/docs/models/gpt-6.3-astra) |
| gpt-6.2-sol (chat) | $2.00 | $0.10 | $10.00 | |
| gpt-6.1-terra | $1.00 | $0.05 | $5.00 | mid-tier fallback |
| gpt-6-luna | $0.10 | $0.01 | $0.50 | cheapest listed; no "mini"/"nano" names on the page |

**OpenAI realtime / voice** (same page)

| Model | Audio in / cached / out (per 1M) | Text in / cached / out | Image in |
|---|---|---|---|
| gpt-realtime-2.1 | $32 / $0.40 / $64 | $4 / $0.40 / $24 | $5 |
| gpt-realtime-2.1-mini | $10 / $0.30 / $20 | $0.60 / $0.06 / $2.40 | $0.80 |
| gpt-live-1.1 | **$0.05/min active, $0.02/min standby**, billed per second; backend model and tool charges are extra | | |
| gpt-live-transcribe / gpt-realtime-translate | $0.017/min / $0.034/min | | |

Per-minute math: user audio ≈ 600 tokens/min and assistant audio ≈ 1,200 tokens/min (https://developers.openai.com/api/docs/guides/realtime-costs). For realtime-2.1-mini that is about $0.006 per minute of user speech and $0.024 per minute of Nami speech. A 50/50 conversation comes to about $0.015/min before context re-billing. Plan on about **$0.02–0.04/min** (my estimate, not measured), because every turn bills the session history again as input. Full gpt-realtime-2.1 is about 3.2x that.
Vision: the pricing page gives **no per-image token formula**; it links to an image-cost calculator (UNVERIFIED per image). gpt-6.3-astra also takes audio input at $8/1M, about 1,200 tokens/min.

**Comparison**

| Provider / model | Input | Cached | Output | Source |
|---|---|---|---|---|
| Claude Haiku 5.5 (≤100k prompt) | $0.10 | $0.01 | $0.50 | https://platform.claude.com/docs/en/about-claude/pricing |
| Claude Sonnet 5.5 | $2 | $0.10 | $10 | same |
| Claude Opus 5.5 | $4 | $0.20 | $20 | same |
| Gemini 3.8 Flash (through 2026-12-31) | $0.75 | $0.075 | $3.75 | https://aistudio.google.com/docs/pricing |
| Gemini 3.8 Flash (from 2027-01-01) | **$1.50** | $0.15 | **$7.50** | same (price doubles) |
| Gemini 3.5 Flash-Lite | $0.30 | $0.03 | $2.50 | same; both Flash models have a free tier |

## 2. Stripe (US account)

| Item | Price | Source |
|---|---|---|
| Domestic card | 2.9% + $0.30 | https://stripe.com/pricing |
| International card | +1.5% | https://stripe.com/pricing/local-payment-methods |
| Currency conversion | +1% | same |
| Billing (subscriptions) | 0.7% of subscription volume | https://stripe.com/pricing |
| Tax Basic | 0.5% per transaction (Tax Complete from $90/mo) | same |
| **Managed Payments (Stripe as merchant of record)** | **3.5% per successful transaction**. The pricing page does not say whether this replaces or adds to card fees; confirm before modelling | same |
| Dispute received / countered | $15 / $15 (countered fee refunded if you win) | https://support.stripe.com/questions/june-2025-pricing-updates-for-disputes |

Managed Payments is **eligible for software, video games and "AIaaS – cloud based & downloaded – personal use" (tax code txcd_10105003)**, which fits NAMI. Seller must be in the US, CA, the EU/EEA, GB, CH, AU, HK, JP or SG. Buyers can be in 195+ countries (not CN, RU, IR, KP, CU, SY and a few others). It requires Checkout or Payment Links, not Elements. No custom domain on checkout. The card statement shows "LINK.COM*". Stripe handles disputes and can issue refunds within 60 days (https://docs.stripe.com/payments/managed-payments/eligibility.md, …/how-it-works.md).
**Age:** minimum 13. Under 18, "a legal guardian must assume the role of owner of your account before your account can accept charges" (https://support.stripe.com/questions/age-requirement-to-create-a-stripe-account).

## 3. Merchant-of-record alternatives

| MoR | Fee | Notes / age | Source |
|---|---|---|---|
| Paddle | 5% + $0.50 | Products under $10 need a custom quote. The MSA states no minimum age, only "right, power and authority" to contract | https://www.paddle.com/pricing, https://www.paddle.com/legal/terms-10-2026 |
| Lemon Squeezy | 5% + $0.50, plus 0.5–1% for some methods/international | **No new sign-ups; shuts down 2027-03-31**; points users to Stripe Managed Payments | https://www.lemonsqueezy.com/pricing |
| FastSpring | not published; per-seller quote (secondary source models about 6%+) | $20 chargeback; 3.5–5.5% FX; $100 minimum payout. UNVERIFIED official | https://checkoutpage.com/blog/fastspring-pricing |
| Polar.sh | Starter 5% + $0.50; Pro ($20/mo) 3.8% + $0.40; Growth ($100/mo) 3.6% + $0.35 | +1.5% non-US cards; payouts $2/mo + 0.25% + $0.25; $15 per dispute. Terms bar under-13s only, no explicit 18+ | https://polar.sh/resources/pricing, https://polar.sh/legal/terms |

## 4. Cloudflare

| Product | Free | Paid ($5/mo minimum) | Source |
|---|---|---|---|
| Workers / Pages Functions | 100k requests/day, 10 ms CPU per call | 10M requests/mo + 30M CPU-ms; then $0.30/M requests, $0.02/M CPU-ms | https://developers.cloudflare.com/workers/platform/pricing/ |
| D1 | 5M rows read/day, 100k written/day, 5 GB | 25B reads/mo, 50M writes/mo, 5 GB included; then $0.001/M reads, $1/M writes, $0.75/GB-mo | same |
| R2 | 10 GB-mo, 1M Class A, 10M Class B, egress free | **$0.015/GB-mo now; $0.0185 for new subscriptions from 2027-01-01** (existing ones move 2027-03-15); $4.50/M Class A, $0.36/M Class B | https://developers.cloudflare.com/r2/pricing/ |
| Pages | 500 builds/mo, 20k files, 25 MiB/file; no bandwidth limit stated | Functions requests count toward the Workers quota | https://developers.cloudflare.com/pages/platform/limits/ |

## 5. Steam

| Item | Value | Source |
|---|---|---|
| Steam Direct fee | $100 per app, recouped after $1,000 adjusted gross revenue | https://partner.steamgames.com/doc/gettingstarted/appfee |
| Revenue share | 30% up to $10M, 25% from $10M to $50M, 20% above $50M; covers DLC and in-game sales; unchanged since 2018 (secondary) | https://www.steampageanalyzer.com/blog/steam-revenue-share-explained |
| AI disclosure | Content Survey: describe pre-generated AI; for **live-generated AI, also describe guardrails** against illegal content. Live-generated AI is not allowed in Adult Only Sexual Content. Valve's FAQ lists ways to pay for ongoing AI costs: higher price, microtransactions, subscription or DLC | https://partner.steamgames.com/doc/gettingstarted/contentsurvey |
| In-game purchases | **Must use the Steam microtransaction API (Steam Wallet)** | https://partner.steamgames.com/doc/features/microtransactions |
| Subscriptions | Steam recurring billing: price can go down but never up; marked "not fully supported". Revenue share for subscriptions not stated (UNVERIFIED) | https://partner.steamgames.com/doc/store/pricing/subscriptions |

Implication: on Steam, the NAMI cloud plan must be sold through Steam's billing, not as a Stripe key inside the app.

## 6. Windows code signing

| Option | Price | Eligibility | Source |
|---|---|---|---|
| Azure Artifact Signing (renamed from Trusted Signing; now GA) | **UNVERIFIED**: the official page shows "$-" placeholders. Basic includes 5,000 signatures/mo, Premium 100,000. Widely reported earlier as about $9.99/mo Basic (secondary, unconfirmed) | Paid Azure subscription required; individual validation through Verified ID plus a government ID with an address; supported countries listed in the quickstart. No age rule stated | https://azure.microsoft.com/en-us/pricing/details/artifact-signing/, https://learn.microsoft.com/azure/artifact-signing/faq |
| Certum Open Source (SimplySign cloud) | €49 | **Only for free / open-source software**, so not a fit for commercial NAMI | https://shop.certum.eu/open-source-code-signing-on-simplysign.html |
| SSL.com EV | $349/yr (1 yr) down to $149/yr (5 yr); plus token ($249) or eSigner subscription | Organisation or sole proprietor | https://www.ssl.com/products/software-integrity/code-signing/ev/ |

## 7. Errors and analytics

| Tool | Free | Paid entry | Source |
|---|---|---|---|
| Sentry | Developer: 1 user, 5k errors, 30-day lookback | Team $29/mo ($26 billed yearly), 50k errors | https://sentry.io/pricing/ |
| PostHog | 1M events, 5k replays, 1M flag requests, 100k exceptions, 1.5k survey responses; no card needed | usage-based | https://posthog.com/pricing |
| Plausible | 30-day trial | Starter $9/mo for 10k pageviews | https://plausible.io/#pricing |
| UptimeRobot | 50 monitors at 5-min checks, commercial use OK | Solo $12/mo yearly ($13 monthly) | https://uptimerobot.com/pricing/ |
| Better Stack | UNVERIFIED (fetch budget ran out) | | https://betterstack.com/pricing |

## 8. Email, support desk, domains

| Item | Value | Source |
|---|---|---|
| Resend | Free: 3,000/mo, 100/day, 3 domains; Pro $20/mo | https://resend.com/pricing |
| Buttondown, Loops | UNVERIFIED (fetch budget ran out) | https://buttondown.com/pricing, https://loops.so/pricing |
| Crisp | Free: 2 seats with chat widget and shared inbox; Mini $45/mo | https://crisp.chat/en/pricing/ |
| Help Scout | UNVERIFIED | https://www.helpscout.com/pricing/ |
| Cloudflare Registrar (at cost) | .com $11.17 to register and renew; .app $8.20 first year, $14.20 renewal; **.gg not listed** (Cloudflare may not offer it) | secondary: https://cfdomainpricing.com/ (updated 2026-12-13) |

## 9. Text-to-speech and speech-to-text

| Service | Price | Source |
|---|---|---|
| ElevenLabs Flash/Turbo (eleven_flash_v2_5) | **$0.04 per 1K characters** (Multilingual v2 / v3: $0.08); about 20k free characters | https://elevenlabs.io/pricing/api |
| Deepgram Aura-2 TTS | $0.030 per 1K characters | https://deepgram.com/pricing |
| Deepgram Nova-3 streaming STT | $0.0048/min (multilingual $0.0058) | same |
| Deepgram Voice Agent | $0.075/min; $200 free credit | same |
| OpenAI TTS | no standalone TTS line on the pricing page (UNVERIFIED); nearest options are gpt-live-1.1 at $0.05/min or realtime-mini audio output at about $0.024/min | OpenAI pricing page |

Rough guide: about 1K characters ≈ 1 minute of speech (assumption), so ElevenLabs Flash ≈ $0.04/min, close to gpt-live.

## 10. Paid acquisition (indicative)

| Channel | Minimum / rate | Source |
|---|---|---|
| TikTok Ads Manager (Spark Ads) | Campaign daily budget above $50; ad group above $20 | https://ads.tiktok.com/help/article/budget?lang=en |
| TikTok Promote (in-app) | UNVERIFIED | |
| Reddit Ads | $5/day standard (secondary, links to Reddit); Max Campaigns $20/day or $620 lifetime; CPM about $0.50–15, CPC about $0.20–4 (*indicative*) | https://www.stackmatix.com/blog/reddit-ads-minimum-spend |
| Gaming micro-creators (10k–100k followers) | YouTube 60-s integration $500–1,500; dedicated video $1,000–3,500; Twitch 2-h stream $300–800; TikTok $400–1,200 (*indicative*, March 2026). Hootsuite: Twitch 10k–50k about $120–600 | https://www.launchpointhq.com/guides/rates/how-much-do-gaming-micro-influencers-charge |

### Flags
- Lemon Squeezy is closing (2027-03-31). Do not build on it.
- Gemini 3.8 Flash doubles in price on 2027-01-01. R2 storage goes up about 23% in 2027.
- OpenAI cached copies disagree (gpt-6.2-sol at $1 vs $2 input). Use the 2026-12-14 figures and recheck live.
- Steam requires Steam Wallet for in-app purchases, so a Steam version needs separate billing logic.
- The Certum open-source certificate does not fit a paid app.
