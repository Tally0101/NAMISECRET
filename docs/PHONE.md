# Phone companion (text your companion from your phone)

NAMI's phone page lets you text your companion (Nami or a character you made) from your
phone while you're away from the PC, on the same Wi-Fi. What you text is saved on the PC
with your other chats, and the companion sees today's phone texts when you're back at the PC
(and today's PC chat when you text from the phone).

## Set it up (about a minute)

1. On the PC, open NAMI and press **📱**.
2. Tick **Let my phone connect (home network only)**. The first time, Windows asks whether
   Python may use the network: choose **Private networks** only (not Public).
3. Press **pair a phone**. A QR code and a 6-digit code appear.
4. On the phone, scan the QR code with the camera (or open the address shown and type the
   code). Press **connect**.
5. Optional: "Add to Home Screen" (Safari share menu, or Chrome's ⋮ menu) so it opens like an app.

The code works once, for 5 minutes, with 5 tries. Up to 5 phones can be paired. Remove a
phone in **📱** at any time: it's signed out at once.

## What it can and can't do (version 1)

- ✅ Text chat with the active companion, with history, mood emoji and retry.
- ✅ Shared memory: same approved memories, and a recap of the other conversation from the
  last 12 hours.
- ❌ Only while the PC is on, NAMI is open and the phone is on the same Wi-Fi (or Tailscale, below).
- ✅ Notifications (optional, needs HTTPS through Tailscale, or a Discord DM instead): see
  [Notifications](#notifications) below.
- ❌ No voice and no 3D avatar on the phone yet.

## Security

- NAMI's main API stays on `127.0.0.1`: nothing on the network can reach it.
- The phone page runs on a **separate small server** (port 8766, `NAMI_PHONE_PORT` in `.env`
  to change it) that is **off until you tick the box**. It only serves the phone page, its
  service worker (`/phone-sw.js`) and the phone endpoints under `/phone-api/` (pair, me, history,
  chat, unpair, presence, push/key, push/subscribe, push/unsubscribe), all but pair needing the
  phone's token.
- It refuses anyone outside private network ranges (home LAN, loopback, link-local and
  Tailscale's 100.64.0.0/10), so even a router port-forward doesn't expose it. **Never
  port-forward it anyway.**
- Pairing gives the phone a random 256-bit token. The PC keeps only its SHA-256 hash
  (`data/phone/devices.json`). Chat is limited to 20 messages a minute per phone, and
  pairing to 10 wrong codes per 10 minutes.
- No CORS, a strict Content-Security-Policy, no framing, and the address must be an IP, a one-word PC name, a .local or a Tailscale .ts.net name (blocks DNS-rebinding tricks), so other websites can't drive it.
- **It's plain HTTP.** Your home Wi-Fi password protects it from outsiders, but someone already
  on the same Wi-Fi could read the texts. Don't use it on public or shared Wi-Fi. For
  encryption, use Tailscale:

### Encrypted, and from anywhere: Tailscale (optional)

[Tailscale](https://tailscale.com) is a free private network (WireGuard-encrypted) between
your own devices. Install it on the PC and the phone, sign in to both with the same account,
then open `http://<pc-name>:8766/` (or the PC's 100.x address) on the phone. The phone server
already accepts Tailscale addresses. It also works on mobile data, still without opening
anything to the internet.

## Notifications

She can let your phone know about four things, and nothing else:

| Kind | When |
|---|---|
| Reminders and alarms | one you set yourself ("remind me at 6 to ...") starts ringing |
| Her answer | you texted her, then closed the page (or locked the phone) before she answered |
| Weekly recap | the "Our week" video finished rendering |
| Minecraft build | she finished a build you asked for |

Never "I miss you" or "where are you?": NAMI has no guilt or come-back-to-me messages.
Each kind has a switch in **📱 → Notifications**. At most 6 a day (you can lower it), and none in
quiet hours (22:00-08:00 by default) except reminders, because you picked that time. By default
the lock screen only says "Your 6:00 PM reminder"; tick "Show what the reminder says" for the text.
They only arrive while the PC is on and NAMI is open: a reminder due while the PC is off is shown
when NAMI starts again, not on the phone.

### Set up phone notifications (Web Push)

Phones only allow notifications from secure (https) pages, so this uses Tailscale's free HTTPS:

1. Install [Tailscale](https://tailscale.com/download) on the PC and the phone, signed in to
   the same account.
2. In the Tailscale admin console open **DNS**, turn on **MagicDNS**, then press
   **Enable HTTPS**. This publishes the PC's Tailscale name (like `desktop-1.tail1234.ts.net`)
   in the public Certificate Transparency log, so rename the PC first if its name says
   something private.
3. In NAMI, **📱 → Notifications → use HTTPS**. NAMI runs `tailscale cert` and serves the phone
   page at `https://<pc-name>.<tailnet>.ts.net:8766/`. The certificate lasts 90 days; NAMI
   renews it when fewer than 30 days are left (at start and once a day).
4. On the phone open that https address and pair (or pair again).
   **iPhone (iOS 16.4 or newer):** tap Share → **Add to Home Screen**, and open NAMI from the new
   icon; Safari only allows notifications for home-screen web apps.
5. **⋯ → Turn on notifications** and allow them. Then press **send a test** on the PC.

With HTTPS on, the plain `http://` address stops working (one server, one way in).

### Or: DM me on Discord (no setup)

If her Discord bot is set up (🎧, docs/DISCORD.md), pick **DM me on Discord instead**. The bot
sends the same short lines as a direct message, only to you (the bot's owner), and only while the
bot is online. Same switches, quiet hours and daily limit.

### How it works and what's stored

- Standard Web Push (RFC 8030, 8291, 8292) with `pywebpush` (MPL-2.0). The phone's browser
  makes a subscription with its own push service (Google, Apple, Mozilla or Microsoft); NAMI
  only accepts subscriptions that point at one of those.
- The message is end-to-end encrypted to the phone's browser; the push service only sees that a
  message went to it. The texts are kept short anyway.
- `data/phone/vapid.json`: NAMI's signing key pair, made on first use. The private key never
  leaves the PC and no endpoint returns it. `data/phone/push.json`: each phone's subscription.
  `data/phone/notify.json`: your settings and today's send times (for the daily limit).
- Removing or disconnecting a phone deletes its subscriptions at once. A subscription the push
  service says is gone (404/410) is deleted too.
- Every push shows a notification (Safari takes the permission away from pages that don't).

### Not tested yet

The encryption and signing are unit-tested against a fake push service, and the page, service
worker and buttons were checked in Chromium. Real delivery needs a real phone: test once on an
Android phone and an iPhone, on Wi-Fi and on mobile data.

## What a store-ready phone app would need

The page is a web app (PWA-style: manifest, home-screen icon). To ship real iOS/Android apps:

1. **Native shell**: Tauri 2 mobile (`tauri android init`, `tauri ios init`) can wrap the same
   React phone page. iOS needs a Mac with Xcode and an Apple Developer account ($99/year);
   Google Play needs a developer account ($25 once).
2. **Reaching the PC without the same Wi-Fi**: a relay. Either keep it peer-to-peer (Tailscale-
   style, or WebRTC data channels with a small signalling server) so texts stay end-to-end
   encrypted, or a NAMI cloud account that syncs memories (needs an opt-in and a privacy-page
   change, see the plan doc).
3. **HTTPS everywhere**: app stores and iOS App Transport Security require TLS. With a relay
   that's the relay's certificate; on the LAN, certificate pinning from pairing.
4. **Push notifications**: the web page already has Web Push (above). Native apps would use
   APNs / Firebase Cloud Messaging directly.
5. **Store rules**: in-app purchases must use Apple/Google billing (15-30%), an AI content and
   safety description, an age rating (romance mode matters), a privacy policy and a
   data-safety form, account deletion if you add accounts.
6. **Testing on real devices**, background behaviour, offline queueing and battery use.
