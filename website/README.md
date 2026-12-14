# NAMI website (sales, licence keys, downloads, Plus/Gamer cloud brain)

Static pages in `public/`, server code in `functions/` (Cloudflare Pages Functions), data in a
Cloudflare D1 database, the installer in a private Cloudflare R2 bucket. Payments: Stripe Checkout
(Stripe-hosted page; no card data touches this site). No Stripe SDK: `functions/_lib/stripe.ts`
calls the REST API and verifies webhook signatures by hand (docs.stripe.com, checked 2026-12-13).

## How a sale works

1. Buy button → `POST /api/checkout` → Stripe Checkout page.
2. Stripe sends `checkout.session.completed` to `/api/stripe-webhook` (signature checked) and
   the buyer lands on `success.html`, which calls `/api/session`. Either one creates the licence
   key (`NAMI-XXXX-XXXX-XXXX-XXXX`) and records what was bought; doing it twice is harmless.
3. The success page shows the key and a download button (`/api/download`, buyers only).
4. Plus/Gamer: the player pastes the key in NAMI → Settings → NAMI plan. The app then sends chat
   to `/api/ai/v1/chat/completions` with the key. The server uses the plan's model (Gamer =
   stronger), the AI key from its secrets, and stops at the plan's monthly budget. Screen looks,
   game play and Minecraft use the same endpoint, tagged with `X-NAMI-Purpose`; screenshots are
   small `data:` URLs only. Live voice: `/api/ai/v1/realtime/client_secrets` starts a call (the
   provider's secret stays here), `/api/ai/v1/realtime/calls` relays the WebRTC offer, and
   `/api/ai/v1/realtime/minutes` is the app's once-a-minute tick (billing, goodbye warning,
   hang-up). `/api/ai/v1/me` shows what's left in messages and minutes. All limits live in
   `functions/_lib/allowance.ts` (daily share, voice share, requests per minute, shared-key pause).
5. `account.html`: plan status, download, Stripe billing portal (cancel, card, invoices).

6. Rooms and invites (docs/ROOMS.md): `POST /api/rooms` / `GET /api/rooms/<short>` turn a long
   room code into a short one and back; `/api/invites`, `/api/invites/redeem`,
   `/api/invites/rewards` run friend invites (licence key required, cosmetic reward only);
   `/i/<code>` links open `invite.html`.

Plans: edit `TIERS` in `wrangler.toml` (model, monthly AI budget per player in USD, the Steam
budget, the message estimate shown, model prices, daily share, voice model/cost/share).
Migrations: run `npx wrangler d1 migrations apply nami --remote` after pulling new ones.
Budgets leave room for Stripe's fee: Plus $4.99 → $2.50 AI budget,
Gamer $9.99 → $5.50.

## Run locally

```
cd website && npm install
npm test          # unit tests (keys, signatures, form encoding, costs)
npm run e2e       # full flow on a local Cloudflare runtime with fake Stripe + fake AI
```

## Go live (tally does the account steps: docs/LAUNCH.md)

```
npx wrangler login
npx wrangler d1 create nami                # paste the id into wrangler.toml
npx wrangler d1 migrations apply nami --remote
npx wrangler r2 bucket create nami-installers
npx wrangler pages project create nami
npx wrangler pages secret put STRIPE_SECRET_KEY      # sk_test_... first, sk_live_... at launch
npx wrangler pages secret put STRIPE_WEBHOOK_SECRET  # whsec_... from the Stripe webhook
npx wrangler pages secret put AI_API_KEY             # the AI provider key for Plus/Gamer
npx wrangler pages deploy
npx wrangler r2 object put nami-installers/NAMI-setup.exe --file NAMI_0.1.0_x64-setup.exe --remote
```

Then set `SITE_URL` and the three `STRIPE_PRICE_*` ids in the Pages project's variables, and
replace every `{{PLACEHOLDER}}` in `public/` (business name, support email, legal details).
