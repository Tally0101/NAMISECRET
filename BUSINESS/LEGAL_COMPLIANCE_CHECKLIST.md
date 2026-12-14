# Legal and compliance checklist

**This is not legal or tax advice.** It was written from research by non-lawyers
([research/legal.md](research/legal.md), checked 2026-12-14). Every row marked **[R]** needs a
qualified lawyer or accountant before launch. Because the founder may be under 18 and the
product is an AI companion, **get professional review before taking any money.**

Status key: ✅ done · 🟡 partly · ⬜ not started. Phases: P1 prelaunch · P2 closed alpha ·
P3 public beta · P4 commercial launch · P5 post-launch.
Owners: **T** tally · **G** parent/guardian · **C** Claude (code/docs) · **L** lawyer/accountant.

## 0. Three blockers before any public sale

1. **Rename the product.** The National Alliance on Mental Illness owns USPTO registration
   **No. 8248915 "NAMI"** (registered 2026-05-12, Classes 9, 35, 41, 44, 45 — Class 9 covers
   software) [V, legal.md §6]. A companion app that must show crisis messages, named after a
   mental-health charity, is a high confusion risk. Run a clearance search; keep "Nami" as the
   character name only if a lawyer agrees. [R, urgent]
2. **An adult must own the business accounts.** Stripe requires a legal guardian to become the
   account owner before an under-18 account can accept charges [V]. Contracts a minor signs are
   generally voidable [U]. [R]
3. **Companion-chatbot law features in the app**: AI disclosure + 3-hour reminder, crisis
   protocol with referral, published protocol page, 18+ age gate. None exist today (audit,
   CORE_FACTS §1). [R]

## 1. Minor founder

| Item | Status | Action | Owner | Phase | Review |
|---|---|---|---|---|---|
| Who signs contracts (Stripe, Steam, OpenAI, Cloudflare, domain, MoR) | ⬜ | Guardian is the account holder/owner until tally is 18; written family agreement on who owns the business and the code | T + G | P1 | [R] |
| Business structure | ⬜ | Options: (a) guardian sole proprietorship/DBA, (b) parent-owned LLC with tally as member or a documented future transfer. State rules on minors in LLCs vary [U] | G + L | P1 | [R] |
| EIN | ⬜ | Free from the IRS; responsible party is an adult (in practice the guardian) [U] | G | P1–P2 | [R] |
| Business bank account | ⬜ | Banks usually require an adult signer; keep business money separate from day one | G | P2 | [R] |
| Income tax on profits | ⬜ | Ask an accountant how a minor's business income is reported (and the guardian's role) | G + L | P2 | [R] accountant |
| OpenAI API account | ⬜ | Adult business owner (OpenAI requires 13+, parental permission under 18 [U, verify]) | G | P2 | [R] |

## 2. Business registration, banking, taxes

| Item | Status | Action | Owner | Phase | Review |
|---|---|---|---|---|---|
| Business registration / DBA | ⬜ | After the rename; DBA if trading under a brand name that isn't the owner's legal name [U] | G | P1–P2 | [R] |
| Sales tax (US) | ⬜ | Many states tax digital goods/SaaS; economic nexus usually $100k or 200 transactions [U]. **Use a merchant of record** so the MoR is the seller; Steam is a marketplace facilitator | G + L | P2 | [R] |
| EU VAT / UK VAT | ⬜ | VAT due from the first sale to EU/UK consumers [U]; an MoR handles it | G | P3 | [R] |
| Merchant of record choice | ⬜ | Stripe Managed Payments (3.5%, eligible for AI apps, txcd_10105003) or Paddle (5% + $0.50) [V]. Not Lemon Squeezy (closing 2027-03-31) [V] | T + G | P2 | [R] |
| Bookkeeping | ⬜ | A spreadsheet or free tool; save every receipt and payout | G | P3 | [R] accountant |

## 3. Website legal pages and consumer protection

| Item | Status | Action | Owner | Phase | Review |
|---|---|---|---|---|---|
| Terms of service | 🟡 draft with `{{PLACEHOLDERS}}` (PR 9 `website/public/terms.html`) | Fill: business name, age 18+, AI disclaimer, acceptable use, Minecraft disclaimer, liability limits | C drafts, L reviews | P3 | [R] |
| Privacy policy | 🟡 draft (PR 9 `privacy.html`) + docs/PRIVACY.md | Cover voice, screen, memories (local), OpenAI as processor, Discord/Twitch third parties, analytics opt-in, deletion/export | C + L | P3 | [R] |
| Refund policy | 🟡 draft (`refunds.html`) | Set refund window (e.g. 14 days if it doesn't run); plans cancel any time | T + L | P3 | [R] |
| Truth in advertising (FTC Act §5) | ⬜ | No "she has real feelings", no therapy claims, no fake reviews; label paid creator posts (#ad) | T + C | P1 onward | [R] |
| Price display | ⬜ | Show total price, renewal period, cancellation next to the button | C | P3 | [R] |

## 4. Subscriptions and cancellation

| Item | Status | Action | Owner | Phase | Review |
|---|---|---|---|---|---|
| ROSCA (US federal) | 🟡 Stripe Checkout + portal exist | Clear material terms before billing; express informed consent; simple cancel [V] | C | P3 | [R] |
| FTC click-to-cancel rule | n/a now | Vacated July 2025; ANPRM 2026-03-13; watch for a new rule [V] | C monitors | P5 | [R] |
| California Automatic Renewal Law (AB 2863, since 2025-07-01) | ⬜ | Express consent (store record 3 yrs), online click-to-cancel, **annual reminder**, price-change notice 7–30 days ahead [V] | C | P3 | [R] |
| EU 14-day withdrawal | ⬜ | Unchecked box at EU checkout: immediate access + loss of withdrawal right (content) / pro-rata (service); confirm by email. MoR often handles it [U] | C + MoR | P3 | [R] |
| UK DMCC subscription regime | ⬜ | Expected January 2027: reminders, cooling-off after trials/renewals, easy exit [V]; re-check before UK launch | C monitors | P4 | [R] |

## 5. AI companion chatbot laws (the biggest compliance area)

| Law | In force | NAMI must | Status | Owner | Phase | Review |
|---|---|---|---|---|---|---|
| California SB 243 | 2026-01-01 [V] | Clear "AI, not human" notice; minors-suitability notice; for known minors a reminder every 3 h + no sexual content; **suicide/self-harm protocol with crisis referral, published on the website**; annual report from **2027-07-01**; $1,000/violation private suits | ⬜ | C builds, L reviews | P2 | [R] |
| New York GBL Art. 47 | 2025-11-05 [V] | AI disclosure at start and **every 3 hours for everyone**; detect self-harm and refer; AG fines up to $15,000/day | ⬜ | C | P2 | [R] |
| Washington HB 2225 / Oregon SB 1546 | **2027-01-01** [V] | For minors: no claims of being human/sentient, **no simulated emotional dependence**, no romance, no distress when they leave (OR), no secrets from trusted adults (WA); crisis protocol; private suits | 🟡 CLAUDE.md already forbids guilt/abandonment/dependency mechanics | C: add prompt rules + tests | P2 | [R] |
| Other states (e.g. Utah HB 452) | varies [U] | 50-state check | ⬜ | L | P3 | [R] |
| FTC 6(b) companion inquiry | study, no report found [V] | Avoid engagement-monetizing dark patterns; document harm testing | 🟡 fairness rules | T + C | P2 | [R] |
| EU AI Act Art. 50 | 2026-08-02 [V] | Tell users they're talking to AI; machine-readable marking of synthetic audio/text (grace ended 2026-12-02); emotion-recognition notice if inferring emotions from voice/camera | ⬜ | C + L | P4 (EU) | [R] |
| UK Online Safety Act | 1:1 chatbots mostly out of scope today; CP 1706 consultation to 2027-01-26 [V] | No sexual output; watch the consultation | 🟡 | C monitors | P4 | [R] |

**Build list for the app (task 4):** visible "AI" label in the UI and in voice intros; reminder
every 3 h of continuous use for everyone (simplest way to satisfy NY + CA + WA); self-harm
detection (OpenAI moderation endpoint on user turns) → fixed, non-generated crisis message
(988 in the US, Samaritans 116 123 UK, local lines) → avatar stops role-play; anonymous referral
counter for the CA report; published "Safety protocol" page; prompt + tests: never claims to be
human/sentient, never guilt-trips, never asks to keep secrets, no romance.

## 6. Age restrictions and child safety

| Item | Status | Action | Owner | Phase | Review |
|---|---|---|---|---|---|
| Minimum age | ⬜ | **18+** recommended [D]; avoids minor-mode duties in CA/NY/WA/OR and COPPA exposure | T decides | P1 | [R] |
| Neutral age gate | ⬜ | Date-of-birth screen that doesn't hint at the "right" answer; under-13 → block, store nothing | C | P2 | [R] |
| COPPA (amended rule, compliance 2026-04-22) | n/a if no under-13s | Anime + Minecraft can look child-directed: keep marketing adult, no kid channels | T | all | [R] |
| Adult character design | ⬜ | Nami is stated to be an adult; adult proportions; no sexualised poses/outfits | T + C | P2 | [R] |
| Store ratings | ⬜ | Steam content survey (live-generated AI + guardrails); IARC for Microsoft Store later | T | P4 | [R] |

## 7. Data protection

| Item | Status | Action | Owner | Phase | Review |
|---|---|---|---|---|---|
| Data minimisation | ✅ memories/profile/history local, git-ignored, never sent except to the model prompt (CLAUDE.md) | Keep | C | — | — |
| Camera/screen opt-in with indicators | ✅ docs/PRIVACY.md | Keep; re-check before launch | C | P3 | — |
| Forget-everything / delete | ✅ memory viewer (PR #20) | Add "export my data" | C | P3 | — |
| OpenAI DPA + retention | ⬜ | Sign OpenAI's DPA; check zero-data-retention eligibility | G | P3 | [R] |
| GDPR basis, DPIA, EU/UK representative (Art. 27) | ⬜ | Contract basis for core; consent for screen/camera; explicit consent for sensitive chats; DPIA | L | P4 (EU) | [R] |
| CCPA/CPRA | likely n/a at launch (thresholds) [U] | Monitor | C | P5 | [R] |
| BIPA | n/a unless voiceprints/face ID | **Don't add speaker or face recognition** without a lawyer | C | — | [R] |
| Analytics consent | ⬜ | Opt-in, anonymous, no chat content | C | P2 | [R] |

## 8. Intellectual property, licences and open source

| Item | Status | Action | Owner | Phase | Review |
|---|---|---|---|---|---|
| Product name / trademark | ⬜ **conflict found** | See §0. Clearance search for the new name (USPTO, EUIPO, UKIPO, Steam, domains); file only with OK and budget | T + L | P1 | [R] |
| Ownership of NAMI's code | 🟡 | Written note that tally owns the code (family agreement); if the dev friend contributes, get a signed contribution/assignment note; ask about copyright in AI-assisted code | T + G + L | P1 | [R] |
| Licence for NAMI's own code | ⬜ ROADMAP R-1 | Keep proprietary (private repo) unless open-sourcing is a deliberate choice | T | P2 | [R] |
| Third-party asset licences | 🟡 docs/ASSETS.md, docs/LICENSING.md (PR 9), `check_release.py` + `notices.py` gate builds | Keep a per-asset licence list; release gate must pass | C | P3 | [R] |
| Avatar VRM | ⬜ current nami.vrm is personal non-profit (PR 12 checker) | Re-export with commercial settings + parts list, or commission a commercially licensed model; procedural Nami is the fallback | T | P2 | [R] |
| Piper TTS (GPL-3.0) | 🟡 opt-in extra (PR 9) | Separate process, separate optional download, ship licence + source link, check each voice model's licence; consider a permissive TTS [U interpretation] | C | P3 | [R] |
| PyAV / FFmpeg GPL | ✅ replaced by a stub (PR 9) | Keep | C | — | — |
| Minecraft EULA / Usage Guidelines | ⬜ | "Minecraft" only as a secondary descriptive word; no logo; disclaimer "NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT"; player's own licensed account; obey server rules [V] | C + T | P2 | [R] |
| Discord developer terms | 🟡 bot built (PR #18) with consent design | Announce on join, opt-in by server owner + participants, no recordings, privacy policy covering third parties [U, verify current terms] | C | P3 | [R] |
| Twitch developer agreement | 🟡 co-host has a blocklist + rate limit | Moderate chat-triggered speech; streamer responsible for output [U] | C | P3 | [R] |
| Recording consent (all-party states, e.g. CA Penal Code §632) | ⬜ | Clips/recaps of calls with other people need their consent; default clips to the player's own audio [U] | C | P3 | [R] |

## 9. App store / Steam compliance

| Item | Status | Action | Owner | Phase | Review |
|---|---|---|---|---|---|
| Steam Direct fee $100 [V] | ⬜ | Only with OK and an adult signatory | G | P3 | — |
| Steam content survey | ⬜ | Disclose live-generated AI + guardrails; no adult sexual AI content [V] | T | P3 | [R] |
| Steam in-app purchases | ⬜ | Plans/cosmetics in the Steam build must use Steam microtransactions; no Stripe links inside [V] | C | P4 | — |
| Microsoft SmartScreen / code signing | ⬜ | Sign installers or explain the warning | G (cert purchase) | P3 | — |

## 10. Content moderation

| Item | Status | Action | Owner | Phase | Review |
|---|---|---|---|---|---|
| Self-harm handling | ⬜ | See §5 build list | C | P2 | [R] |
| Sexual content | 🟡 persona rules | No romantic/sexual mode; output moderation; blocklist | C | P2 | [R] |
| Stream chat baiting | 🟡 co-host blocklist, rate limit | Run model moderation on chat-triggered lines before speaking | C | P3 | — |
| OpenAI usage policies | ⬜ | Moderation API; keep safety-decision logs without chat content | C | P2 | [R] |
| Creator Workshop uploads | ⬜ | Keep sharing offline/file-based until there's moderation; no public gallery yet | C | P5 | [R] |

## 11. Ask the lawyer/accountant (one session, prepared list)

1. Rename: is "Nami" safe as a character name inside a differently named product?
2. Best structure for a minor founder in our state; who owns IP; guardian roles.
3. MoR choice and what tax registrations remain (if any).
4. SB 243 / NY / WA / OR: is our disclosure + crisis design enough? Annual CA report.
5. Terms, privacy, refund pages review; EU withdrawal wording.
6. Piper GPL distribution approach; Minecraft wording on the store page.
7. Discord/Twitch third-party audio: consent wording.

Spend on legal help needs tally's and the guardian's OK first (hard limit: no spending).
