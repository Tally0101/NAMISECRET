# Launch checklist: what tally signs up for, in order

The code is ready to run in **test mode** (no real money). Everything below is an account or a
decision only the owner can make. Nobody else should ever type your passwords or keys anywhere
but the official sites and the Cloudflare/Stripe dashboards. Prices change: check each site.

## 1. Accounts (free to open)

1. **Stripe** (stripe.com → Start now). Start in test mode. Before live mode Stripe asks for your
   legal name, address, date of birth, bank account for payouts and a business description
   ("downloadable software and monthly AI subscription"). Fees are per sale (no monthly fee).
2. **Cloudflare** (dash.cloudflare.com → Sign up), free plan. Hosts the website (Pages), the
   database (D1) and the installer download (R2). R2 asks for a payment card even on its free tier.
3. **A domain**, e.g. via Cloudflare → Domain Registration (about $10–15 a year for a .com).
4. **AI provider for Plus/Gamer**: an OpenAI API account (platform.openai.com) with billing.
   Make a separate **project** just for the website, give it a **monthly budget** with an email
   alert at 80%, and make one API key in that project. The plans use it for chat, screen looks,
   Minecraft and live voice (gpt-6.2-sol, gpt-6.3-astra, gpt-realtime-2.1-mini, gpt-transcribe):
   check the project's model access allows those.
5. **Support email** on your domain: Cloudflare → Email Routing forwards it to your inbox for free.
6. *(Optional)* **Resend** (resend.com) to email licence keys after purchase and run "lost your
   key?" on the account page. Verify your domain there, make an API key, then set the
   `RESEND_API_KEY` secret and the `EMAIL_FROM` / `SUPPORT_EMAIL` vars. Until then both stay off
   and the account page shows only the support address.

## 2. Decisions

- **Prices**: the site says App $9.99 one-time, Plus $4.99/month, Gamer $9.99/month.
  The AI budgets per player are $2.50 (Plus) and $5.50 (Gamer); Steam-sold keys $2.00 / $4.50.
  At most 25% of a month in one day, and at most 60% of it on live voice (about $0.03 a minute,
  an estimate to check against your first OpenAI bill). All in `TIERS` in website/wrangler.toml.
- **Sales tax / VAT**: either turn on Stripe Tax (Stripe charges per transaction for it) and
  register where required, or sell through a "merchant of record" (Paddle, Lemon Squeezy) that
  handles tax for you for a higher fee. That would change the checkout code; ask first.
- **Minimum age**: the site and app say 18+ (`MIN_AGE` in wrangler.toml; pages, checkout and
  the legal pages read it). Checkout requires ticking "I'm 18 or older". Change it only with advice.
- **Legal pages**: `website/public/terms.html`, `privacy.html`, `refunds.html` and the public
  `safety.html` (crisis protocol, AI notices, 18+) are drafts with `{{PLACEHOLDERS}}`
  (BUSINESS_NAME, ADDRESS, SUPPORT_EMAIL, DATE, AI_PROVIDER, EMAIL_PROVIDER, REFUND_DAYS). Fill them in and have someone who knows consumer law check them.
- **Requirements** on the product page (8 GB RAM, ~1 GB disk, 16 GB for the offline brain) are
  estimates, not measured: check them on a modest PC before launch.
- **Default avatar** for the public app: commission or make a VRM that allows commercial use and
  redistribution (docs/LICENSING.md). Until then buyers see the code-drawn Nami.

## 3. Test run (still no real money)

1. In Stripe test mode create three Products: "NAMI app" (one-time $9.99), "NAMI Plus"
   (recurring monthly $4.99), "NAMI Gamer" (recurring monthly $9.99). Copy each **Price id**.
2. Follow website/README.md "Go live" with the **test** keys (`sk_test_...`).
3. Stripe → Developers → Webhooks → Add endpoint `https://<your domain>/api/stripe-webhook`
   with events `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `customer.subscription.updated`, `customer.subscription.deleted`, `charge.dispute.created`,
   `charge.refunded`. Copy its `whsec_...`
   secret into the `STRIPE_WEBHOOK_SECRET` secret.
4. Stripe → Settings → Billing → Customer portal: turn it on (cancel + update card).
5. GitHub → Actions → "Windows installer" → Run workflow; download the installer artifact and
   upload it to R2 (README command).
6. Buy each product with Stripe's test card `4242 4242 4242 4242`, install NAMI on your PC, paste
   the key in Settings → NAMI plan, chat, make a short voice call, share a window so she watches,
   then cancel from the account page.

## 4. Go live

Swap to live keys and live Price ids, make a new live webhook (new `whsec_`), and do one real
purchase yourself. Then share the site.

## Later

- **Auto-updates** (docs/UPDATES.md → Owner setup): make the updater signing key on your PC, back
  it up twice, commit the public key, add the GitHub secrets and the `NAMI_UPDATE_URL` variable.
  Then install v0.1.0 on a test PC, release v0.1.1 and check it updates with memories intact.

- **Code-signing certificate** so Windows doesn't show "Windows protected your PC"
  (packaging/README.md).
- **Steam**: Steamworks account + per-app fee; the Steam build must sell plans through Steam's
  own checkout. Separate project once the site is selling.
- **Top-up packs** (extra voice minutes for a one-time price): phase 2 of the AI-usage plan, once
  a month of real usage shows how much players actually use.
- **Email delivery of keys / lost-key recovery** (an email service such as Resend or Postmark).
