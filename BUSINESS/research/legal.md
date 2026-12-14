# NAMI: legal and compliance research (as of 2026-12-14)

**This is not legal advice.** It was written by a non-lawyer researcher. **Every item needs review by a qualified lawyer**, because the founder may be a minor and the product is a companion AI with a mental-health-adjacent name. Items marked **[V]** were checked against a source this session. Items marked **[U]** come from general knowledge and were not re-verified, so confirm them before relying on them.

---

## 1. AI companion chatbot laws

### 1a. California SB 243 (Bus. & Prof. Code §22601 et seq.) [V]
- **What it requires:** The law covers "companion chatbots": AI with a natural-language interface that gives adaptive, human-like responses, meets social needs, and sustains a relationship across sessions. It has been in effect since 2026-01-01. Requirements:
  - If a reasonable person could think they are talking to a human, show a clear and conspicuous notice that the chatbot is AI.
  - Disclose that companion chatbots may not be suitable for some minors.
  - **Known minors:** disclose that they are talking to AI, show a break reminder at least every 3 hours that also says the bot is not human, and take reasonable measures against sexually explicit visuals or sexual solicitation.
  - Maintain a suicide/self-harm protocol, refer users to crisis services, and **publish the protocol on the website**.
  - Starting **2027-07-01**, file an annual report to the CA Office of Suicide Prevention (number of crisis referrals and protocols, with no personal data).
  - **Private right of action:** the greater of actual damages or $1,000 per violation, plus attorney fees.
- **Applies to NAMI because:** NAMI is a persistent, memory-bearing social companion. The video-game exclusion covers only bots limited to discussing the game, and NAMI is not limited that way.
- **Action:** Add an always-visible "AI, not a human" label and onboarding notice. Add a minors-suitability notice. Add a self-harm detection and 988 referral flow, and log referral counts as anonymous counters. Publish a protocol page. Calendar the July 2027 report.
- **Professional review:** Y
- Sources: [LegiScan text](https://legiscan.com/CA/text/SB243/2025), [Skadden](https://www.skadden.com/insights/publications/2025/10/new-california-companion-chatbot-law)

### 1b. New York AI Companion Models law (GBL Art. 47) [V]
- **What it requires:** In effect since **2025-11-05**. Disclose that the user is talking to AI at the start of an interaction and at least every 3 hours during continued use. Make reasonable efforts to detect suicidal ideation or self-harm and refer users to crisis resources. Enforced by the Attorney General: up to **$15,000/day**, with no private right of action.
- **Applies to NAMI because:** Same reasons as SB 243. New York users are reachable from launch.
- **Action:** Implement a 3-hour re-disclosure timer for all users, not only minors.
- **Professional review:** Y
- Sources: [NY GBL Art. 47](https://www.nysenate.gov/legislation/laws/GBS/A47), [Governor's letter](https://www.governor.ny.gov/news/governor-hochul-pens-letter-ai-companion-companies-notifying-them-safeguard-requirements-are), [Fenwick](https://www.fenwick.com/insights/publications/new-yorks-ai-companion-safeguard-law-takes-effect)

### 1c. Washington (HB 2225) and Oregon (SB 1546), effective **2027-01-01** [V]
- **What they require:**
  - AI disclosure. Washington: at the start of every interaction and every 3 hours, or **every hour for minors**.
  - For minors: no false claims of being human or sentient, **no simulating emotional dependence**, and no romantic or sexual innuendo.
  - Oregon: no "simulated emotional distress" when a minor tries to leave the conversation.
  - Washington: no manipulative engagement, such as encouraging a minor to keep secrets from trusted adults.
  - Both: crisis protocols, published protocols, and annual reports.
  - Private actions in both states. Oregon: $1,000 per violation. Washington: through the Consumer Protection Act, with trebled damages.
- **Applies to NAMI because:** NAMI's "emotional state" and "misses you" style features are exactly what these laws target. Washington's trigger is knowing the user is a minor. Oregon's also includes "reason to believe" they are.
- **Action:** Make sure NAMI never guilt-trips the user when they leave, never claims to be sentient, and never claims dependence. This matches the CLAUDE.md rule against punishment, abandonment, guilt or dependency mechanics. Write that rule into the system prompt and tests.
- **Professional review:** Y
- Sources: [Morgan Lewis](https://www.morganlewis.com/pubs/2026/04/washington-and-oregon-regulate-ai-companions-key-compliance-changes), [FPF comparison chart](https://fpf.org/wp-content/uploads/2026/04/Comparison-Chart_-Chatbot-Laws-Oregons-SB-1546-Washingtons-HB-2225-and-Californias-SB-243.pdf)
- [U] Other states (for example Utah's mental-health chatbot law, HB 452 of 2025) and further 2026 bills may apply. A lawyer should run a 50-state check before launch.

### 1d. FTC 6(b) inquiry into AI companions (opened 2025-09-11) [V]
- **What it requires:** Nothing directly. It is a study: orders went to 7 firms, including Meta, OpenAI, Character.AI and Snap. As of Sept 2026 **no final report had been published** and no enforcement action had resulted from it. I found no later report, but this is not confirmed as of December 2026. The FTC can still act under **FTC Act §5** (deceptive or unfair practices) and COPPA.
- **Applies to NAMI because:** The FTC's stated concerns are monetizing engagement, testing for harm to minors, and disclosure. A small app is not exempt.
- **Action:** Avoid claims that NAMI has "real feelings" or offers therapy. Write down the harm testing you do.
- **Professional review:** Y
- Sources: [FTC press release](https://www.ftc.gov/news-events/news/press-releases/2025/09/ftc-launches-inquiry-ai-chatbots-acting-companions), [CLIC one-year update](https://www.cliclaw.com/one-year-later-what-the-ftcs-ai-companion-chatbot-inquiry-still-means-for-your-business/)

### 1e. EU AI Act, Article 50, and the Digital Omnibus [V]
- **What it requires:**
  - Art. 50 has applied since **2026-08-02** and was **not delayed** by the Omnibus (Reg. (EU) 2026/1744, now in force).
  - Systems that interact with people must tell users they are dealing with AI, unless that is obvious.
  - Generative systems must mark synthetic audio and text as AI-generated in a **machine-readable** way. Systems already on the market before 2026-08-02 have until **2026-12-02**, which has now passed.
  - Deployers of emotion-recognition systems must inform the people exposed to them.
  - Art. 5 prohibitions (manipulation, exploiting vulnerabilities such as age) have applied since 2025.
- **Applies to NAMI because:** NAMI is a conversational system that generates speech.
- **Action:**
  - Show an AI disclosure.
  - Consider machine-readable marking of NAMI's generated voice, especially Twitch or Discord output heard by third parties. Lawyers should confirm whether a provider using an upstream API (OpenAI) meets this through the upstream provider.
  - If NAMI infers the user's emotion from voice or camera, check the emotion-recognition rules.
- **Professional review:** Y
- Sources: [Goodwin](https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force), [Orrick](https://www.orrick.com/en/Insights/2026/05/EUs-Digital-Omnibus-on-AI-7-Key-Changes-You-Need-to-Know)

### 1f. UK Online Safety Act (OSA) [V]
- **What it requires:** Under Ofcom's guidance, a one-to-one chatbot is currently **out of scope** if it only lets users interact with the bot, does not search multiple websites, and cannot generate pornography.
  - **However:** DSIT consultation CP 1706 (issued 2026-12-08, responses due 2027-01-26) proposes bringing companion and character chatbots under illegal-content duties.
  - The government has also announced a ban on chatbots engaging sexually with children and a requirement for regular breaks for under-18s.
  - Ofcom is already investigating a companion service (Novi Ltd, January 2026) over its age checks for pornographic content.
- **Applies to NAMI because:** NAMI is a companion chatbot. It also posts into Discord and Twitch, which are user-to-user services, but those platforms carry the OSA duties there.
- **Action:** Allow no sexual or pornographic output, which keeps NAMI out of scope today. Watch CP 1706.
- **Professional review:** Y
- Sources: [Ofcom explainer](https://www.ofcom.org.uk/online-safety/illegal-and-harmful-content/ai-chatbots-and-online-regulation-what-you-need-to-know), [CP 1706](https://assets.publishing.service.gov.uk/media/6b16e8984a06f5749bebde33/E03725333_CP_1706_AI_Chatbots_Accessible.pdf), [Ofcom Novi investigation](https://www.ofcom.org.uk/online-safety/illegal-and-harmful-content/ofcom-investigates-ai-companion-chatbot-service)

---

## 2. Children and age
- **COPPA (amended rule, 16 CFR 312)** [V for dates]
  - **What it requires:** The amended rule was published 2025-04-22 and has had a **compliance date of 2026-04-22** since then. It applies to services directed to children under 13, or with actual knowledge of under-13 users. Requirements include verifiable parental consent, separate consent for disclosure to third parties, a written data-retention policy, and a security program. [U for details]
  - **Applies to NAMI because:** An anime avatar and Minecraft play are factors that can make a service look "child-directed". A voice recording is personal information under COPPA.
  - **Action:** **Do not serve under-13s.** Add a neutral age gate (no hint of the "right" answer). If a user is under 13, block them and do not store the data. Keep marketing aimed at adults.
  - **Professional review:** Y
  - Sources: [Federal Register](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule), [Davis Polk](https://www.davispolk.com/insights/client-update/ftc-prioritizes-coppa-enforcement-new-compliance-obligations-take-effect)
- **Recommended minimum age:** **18+** (opinion, not law).
  - The companion laws above add duties for known minors: hourly or 3-hourly reminders, no simulated attachment, no romance.
  - Under GDPR, the age of digital consent is 13–16 depending on the country.
  - Many companion apps are rated 17+ or 18+. A 13–17 tier means building and maintaining a separate "minor mode". [U]
- **Store ratings:**
  - **Steam:** uses its content survey and has no IARC rating. Mature content must be disclosed.
  - **Microsoft Store:** IARC questionnaire. [U]
  - **Apple and Google:** only relevant if you ship mobile apps later. Their new age-rating questionnaires ask specifically about AI chatbots and companions. [U]
  - **Action:** Answer the questionnaires honestly (unmoderated user-AI chat), and expect an 17+ or 18+ rating.
  - **Professional review:** Y

---

## 3. Subscriptions
- **FTC Negative Option (click-to-cancel) rule** [V]
  - **What it requires:** The 2024 rule was **vacated by the 8th Circuit in July 2025**. The FTC published an **ANPRM on 2026-03-13** (comments closed 2026-04-13). I found no proposed rule (NPRM) yet. **ROSCA still applies**: clear disclosure of material terms before billing, express informed consent, and a simple cancellation method. The FTC enforces it actively (for example, Amazon's $2.5B settlement).
  - **Applies to NAMI because:** NAMI has monthly AI subscriptions.
  - **Action:** Show price, renewal frequency and cancellation terms next to the button. Use an unchecked consent box. Offer one-click cancel in the account page or Stripe Customer Portal. Store consent records.
  - **Professional review:** Y
  - Sources: [Federal Register ANPRM](https://www.govinfo.gov/content/pkg/FR-2026-03-13/html/2026-04952.htm), [Jones Day](https://www.jonesday.com/de/insights/2026/05/ftc-revives-clicktocancel-rule-new-risks-for-subscription-businesses)
- **California Automatic Renewal Law (as amended by AB 2863, effective 2025-07-01)** [V]
  - **What it requires:**
    - Express affirmative consent to the renewal terms, with records kept for 3 years or 1 year after termination, whichever is longer.
    - Online click-to-cancel. Save offers are allowed only alongside a prominent cancel button.
    - An **annual reminder** describing the service, charge and how to cancel.
    - Notice of price changes 7–30 days ahead.
    - Notice 3–21 days before a trial longer than 31 days converts to paid.
  - **Action:** Build all of these into Stripe Billing emails and the account flow. This works as the strictest US baseline.
  - **Professional review:** Y
  - Sources: [CA AG alert](https://oag.ca.gov/news/press-releases/attorney-general-bonta-issues-consumer-alert-california’s-automatic-renewal-law), [Cooley](https://www.cooley.com/news/insight/2025/2025-06-04-california-automatic-renewal-law-amendments-take-effect-on-july-1-2025)
- **EU 14-day withdrawal right (Consumer Rights Directive 2011/83/EU as amended by 2019/2161)** [U]
  - **What it requires:** Consumers have 14 days to withdraw. For **digital content** (the one-time app purchase), they lose the right only if all of these hold:
    1. they gave prior express consent to immediate supply,
    2. they acknowledged they lose the right,
    3. you confirm both on a durable medium (e.g. email).
  - The AI subscription is likely a **digital service**. A consumer who cancels within 14 days may owe a proportionate amount if they expressly asked for immediate start.
  - **Action:** At EU checkout add an unchecked box: "I want access now and understand I lose my right of withdrawal [content] / will pay pro rata [service]". Send email confirmation. Using a merchant of record (MoR) usually handles this.
  - **Professional review:** Y
- **UK DMCC Act subscription regime** [V]
  - **What it requires:** Expected to commence in **January 2027**, according to the latest reports; the earlier expectation was spring 2027. Secondary legislation was still pending as of October 2026. Requirements:
    - key pre-contract information,
    - renewal reminders,
    - a 14-day cooling-off period, including after a free trial converts and at each annual renewal,
    - easy online exit.
  - **Action:** Design for it now and re-check the commencement regulations before launching in the UK.
  - **Professional review:** Y
  - Sources: [DWF, October 2026](https://dwfgroup.com/es-es/news-and-insights/insights/2026/10/dmcca-subscription-contracts-regime-preparing-for-the-new-restrictions), [Lewis Silkin](https://www.lewissilkin.com/en/insights/2026/04/02/consumer-law-update-subscriptions-regime-delayed-again-to-spring-2027-102mops)

---

## 4. Privacy [U, general knowledge; not re-verified]
- **GDPR and UK GDPR**
  - **What it requires:**
    - A lawful basis for each processing purpose. For the core features this is most likely performance of contract; screen and camera use need opt-in consent.
    - Data minimisation and a privacy notice.
    - Data subject rights: access, deletion, export.
    - A data processing agreement (DPA) with each processor.
    - International transfer safeguards for the US (EU-US Data Privacy Framework or standard contractual clauses).
    - A data protection impact assessment (DPIA) is likely needed because of the innovative technology, systematic screen monitoring and possibly vulnerable users.
    - Art. 9 special-category data comes in if users talk about their health or sexuality, which companion chats do. That needs explicit consent.
    - Art. 27: an EU representative and a UK representative if you have no establishment there.
  - **Applies to NAMI because:** NAMI processes voice audio, screen frames, memories and personal disclosures.
  - **Action:**
    - Keep memory local, as it already is.
    - Sign OpenAI's DPA (available through their business terms).
    - Check API data-retention settings and zero-data-retention eligibility.
    - Document a DPIA.
    - Add delete/export controls.
    - Keep screen capture off by default, with a visible indicator, as docs/PRIVACY.md already says.
  - **Professional review:** Y
- **CCPA/CPRA** [U]
  - **What it requires:** It applies only if you have more than about $26.6M revenue (inflation-adjusted figure), or buy/sell/share personal data of 100k+ consumers, or get 50%+ of revenue from selling or sharing it.
  - **Applies to NAMI because:** Most likely it does **not** apply at launch. California's general consumer-protection law and SB 243 still apply.
  - **Action:** Monitor the thresholds.
  - **Professional review:** Y
- **Illinois BIPA**
  - **What it requires:** Written consent, a retention policy, and no sale of data, but only if you create **voiceprints** or face geometry (speaker identification).
  - **Applies to NAMI because:** Transcription only does not trigger it. It **would** apply if you add "recognise the user's voice" or face ID. BIPA has a private right of action with $1k–$5k per violation.
  - **Action:** Do not add speaker or face identification without a lawyer.
  - **Professional review:** Y
- **Recording third parties:** Discord calls and Twitch streams capture other people's voices. Several US states require all parties to consent to recording, for example CA Penal Code §632. Treat this as high risk; see §6.

---

## 5. Minor founder [U; varies by state]
- **Contracts:**
  - **What the law says:** Contracts signed by a minor are generally **voidable** by the minor. Counterparties know this, so many refuse to contract with minors.
  - **Applies to NAMI because:** Stripe, Steam, OpenAI, Apple, domain registrars and customer EULAs all involve contracts.
  - **Action:** Have a parent or guardian be the contracting party, or the business owner, until the founder turns 18.
  - **Professional review:** Y
- **Stripe** [V]: You must be at least 13 to sign up. **If you are under 18, a legal guardian must become the account owner** before the account can accept charges or receive payouts. Source: [Stripe support](https://support.stripe.com/questions/age-requirement-to-create-a-stripe-account).
- **OpenAI API:** OpenAI's terms require users to be at least 13, with a parent's permission if under 18. Whoever owns the business account should be an adult. [U, verify]
- **Steamworks:** The distribution agreement and tax interview need an adult or company signatory. [U]
- **LLC:** Some states let minors be LLC members or organizers and others are unclear. Banks usually require an adult signer. A common pattern is a **parent-owned LLC**, or a parent as co-member and manager, with documented ownership or a promise of transfer to the founder. [U]
- **Tax and registration** [U]:
  - A sole proprietorship needs no filing, but offers no liability shield.
  - You need a DBA if you trade as "NAMI" (but see the trademark issue in §6).
  - An EIN is free from the IRS. The responsible party must be an individual, and in practice the parent.
  - **US sales tax:** Many states tax SaaS and digital goods. Since the *Wayfair* decision, economic nexus usually starts at $100k in sales or, in some states, 200 transactions. Steam is a **marketplace facilitator** and collects tax on Steam sales.
  - **EU VAT:** Digital services to EU consumers carry VAT from the first euro, at the customer's country rate. A non-EU seller registers for the non-Union OSS. **The UK requires VAT registration from the first sale** for non-UK sellers of digital services.
- **Merchant of record (MoR):** Paddle, Lemon Squeezy (owned by Stripe) or FastSpring become the **seller**. They collect and remit sales tax and VAT worldwide, handle invoices and refunds, and often handle EU withdrawal and checkout compliance. You then receive payouts, so there are fewer contracts and tax registrations for a minor founder. They charge higher fees (about 5% plus a fixed fee) and still need an adult account holder.
  - **Action:** Use an MoR for the website, and use Steam (itself a marketplace) as a channel.
  - **Professional review:** Y (and an accountant)

---

## 6. IP and licensing
- **Piper TTS (GPL-3.0)** [U for interpretation]
  - **What it requires:** If you distribute Piper (piper1-gpl, which also uses espeak-ng under GPL-3.0) **with** NAMI, you must provide the source code and the GPL text. If NAMI is a "combined work" (linked in the same process), **all of NAMI could have to be GPL**. Running Piper as a separate executable through a CLI or IPC is generally treated as "aggregation", but this is a legal grey area. An optional download that the user triggers lowers the risk but does not remove it if you host the download.
  - **Action:**
    - Keep Piper as an optional, separately downloaded, separate process that communicates through a pipe.
    - Do not link or import it into the main process.
    - Ship its licence and a source link.
    - Check each voice model's own licence, because some voices are non-commercial.
    - Consider a permissively licensed TTS instead.
  - **Professional review:** Y
- **VRoid Studio** [V]
  - **What it requires:** Meshes, textures and presets made in VRoid Studio can be used commercially unless a specific item has a special clause. Pixiv keeps copyright on the presets. Purchased assets (for example from BOOTH) follow their sellers' terms. You need a **separate licence from pixiv** if NAMI generates or outputs models from VRoid meshes.
  - **Applies to NAMI because:** The avatar's VRM metadata licence is currently set to **personal / non-profit**. You must change it to allow commercial use if you are the author, or obtain rights from whoever is.
  - **Action:** Audit every texture, hair and outfit asset. Re-export the VRM with commercial use allowed and the credit fields filled. Keep the asset receipts.
  - **Professional review:** Y
  - Sources: [VRoid guidelines](https://vroid.com/en/studio/guidelines), [VRM Public License](https://vrm.dev/en/licenses/1.0/)
- **Minecraft (EULA and Usage Guidelines)** [V]
  - **What it requires:**
    - "Minecraft" may appear only as a secondary, descriptive term, never dominant. The guidelines' own disallowed example is "Minecraft – the ultimate help app".
    - No logo, and no implied endorsement.
    - The required disclaimer: "NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT", plus a responsible party and contact method.
    - Monetising videos and streams is allowed if they are free to view and add original content such as commentary.
  - **Applies to NAMI because:** NAMI uses a Mineflayer bot and markets "plays Minecraft". Bots on third-party servers must also follow each server's rules.
  - **Action:**
    - Use only descriptive wording such as "can play Minecraft: Java Edition with you".
    - Add the disclaimer.
    - Require the user's own licensed account or server.
    - Do not use Minecraft screenshots as the main key art.
  - **Professional review:** Y
  - Source: [Minecraft Usage Guidelines](https://www.minecraft.net/en-us/usage-guidelines)
- **Discord** [U, verify the current Developer Terms and Policy]
  - **What it requires:** The Developer Policy requires a privacy policy, data use limited to what is needed, no training AI models on message content without permission, and no recording or transcribing voice without consent.
  - **Applies to NAMI because:** The NAMI bot listens in voice channels and sends other users' speech to OpenAI.
  - **Action:**
    - Announce the bot when it joins, for example "NAMI (AI) is listening".
    - Only process audio after the server owner and the participants opt in.
    - Keep no recordings.
    - Write a privacy policy that covers third parties.
  - **Professional review:** Y
- **Twitch** [U]
  - **What it requires:** The Developer Agreement and Community Guidelines apply. The streamer is responsible for NAMI's output. Twitch's rules on sexual content and harassment apply to AI output too.
  - **Action:** Add a moderation layer for chat-triggered speech, because chat can be used to bait the bot into saying harmful things.
  - **Professional review:** Y
- **Trademark: "NAMI"** [V]
  - **What the record shows:** **NAMI National (National Alliance on Mental Illness)** owns live USPTO registration **No. 8248915**, for "NAMI", registered 2026-05-12 in **Classes 9 (software), 35, 41, 44 and 45**, plus many NAMI-prefixed marks.
  - **Applies to NAMI because:** A companion app named NAMI that handles emotional topics and **must show crisis messaging** creates a high risk of confusion with a leading mental-health charity. It could also mislead vulnerable users into thinking NAMI is affiliated with them.
  - **Action:** **Rename the product before launch.** The character could keep a name inside the story with a distinct product brand, but only if a lawyer agrees. Run a clearance search (USPTO, EUIPO, UKIPO, Steam, domains).
  - **Professional review:** Y (urgent)
  - Sources: [Markinton record](https://markinton.com/trademark/nami-97178425), [Justia list of NAMI marks](https://trademark.justia.com/owners/nami-national-d-b-a-national-alliance-on-mental-illness-5051730)

---

## 7. Content moderation and safety
- **Self-harm**
  - **What it requires:** SB 243, the NY law, the WA and OR laws, and OpenAI's usage policies (no promoting or facilitating suicide or self-harm, and no graphic self-harm content for minors) [V].
  - **Action:**
    - Use a classifier or moderation endpoint on user turns.
    - Hand off to a fixed, non-generated crisis message: 988 in the US, Samaritans 116 123 in the UK, local lines elsewhere.
    - Do not let the avatar "roleplay through" a crisis.
    - Count referrals.
  - **Professional review:** Y
- **Sexual content and anime styling**
  - **What it requires:** OpenAI forbids sexualising anyone under 18 and underage sexual roleplay [V]. Steam forbids live-generated adult-only sexual AI content [V]. The UK plans a ban on chatbots engaging sexually with children [V]. All the companion laws restrict sexual content with minors.
  - **Applies to NAMI because:** An anime girl with a youthful look attracts scrutiny for apparent sexualisation of minors.
  - **Action:**
    - State that the character is an adult, and give her an adult design.
    - Do not offer romantic or sexual modes. A "girlfriend" mode would trigger the WA and OR minor rules and the store rules.
    - Add a blocklist and moderation on outputs.
  - **Professional review:** Y
- **OpenAI policies** [V, October 2025 revision]
  - **What they require:** No manipulating people or exploiting their vulnerabilities, no impersonation, no exposing minors to age-inappropriate content. The policies contain no companion-specific clause. **[U]** OpenAI's Services Agreement may require you to have your own terms, moderation and age limits.
  - **Action:** Use the moderation API and keep logs of safety decisions.
  - **Professional review:** Y
  - Source: [OpenAI usage policies, 2025-10-29](https://openai.com/policies/usage-policies/revisions/2025-10-29/)
- **Steam content survey** [V]
  - **What it requires:** Disclose pre-generated and **live-generated** AI content and describe your guardrails against illegal output. You must disclose all adult content. Live-generated AI adult-only sexual content is not allowed.
  - **Action:** Describe the moderation pipeline and the crisis protocol in the survey. The AI disclosure is shown on the store page.
  - **Professional review:** Y
  - Source: [Steamworks content survey](https://partner.steamgames.com/doc/gettingstarted/contentsurvey)
