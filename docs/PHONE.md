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
- ❌ No voice, no 3D avatar and no push notifications on the phone yet. Reminders can't reach
  the phone yet.

## Security

- NAMI's main API stays on `127.0.0.1`: nothing on the network can reach it.
- The phone page runs on a **separate small server** (port 8766, `NAMI_PHONE_PORT` in `.env`
  to change it) that is **off until you tick the box**. It only serves the phone page and five
  phone endpoints (pair, me, history, chat, unpair) under `/phone-api/`.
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
4. **Push notifications** (reminders, "Nami texted you"): APNs / Firebase Cloud Messaging,
   which need a server to send them.
5. **Store rules**: in-app purchases must use Apple/Google billing (15-30%), an AI content and
   safety description, an age rating (romance mode matters), a privacy policy and a
   data-safety form, account deletion if you add accounts.
6. **Testing on real devices**, background behaviour, offline queueing and battery use.
