# Room codes and friend invites (idea 6)

## For players
👗 → **Decorate** (outside edit mode):

- **Get this room's code** packs the room's decorations into a code like
  `NAMI-0426-WSBF-DR1G-3440-...`. Copy it and send it to a friend. The code holds only item
  types and where they stand: no names, chats, memories or anything about you.
- **Friend's code → visit** shows a copy of their room with your own Nami. Nothing is saved while
  you visit. Items you don't have yet are glowing gift boxes; **get this look** says how to get
  each one (an invite gift, or "comes with a newer NAMI"). **Use this layout in my room** copies
  the items you do have into your room (it replaces that room's decorations). **Go home** brings
  your own room back. If you don't have the room the code is for (a custom room), the layout is
  shown in your bedroom and items that don't fit are left out.
- **Make a short code** (`NAMI-7KQ2XM`) and **invites** need the NAMI website. Until it's live
  they say so; the long code always works without it.
- **Invite a friend**: when a friend joins with your invite, you both get the **best friends
  poster** for your rooms. That's all an invite gives: never moods, affection, levels or money.

## How the long code works (backend/nami/rooms.py)
Bytes: version (1), room name length + ASCII name, item count, then 4 bytes an item (kind
number, x and z in 5 cm steps over -6..6 m, turn in 1/256 of a circle), then a CRC-16 so a typo
or a cut-off paste gives a clear error instead of a scrambled room. Crockford base32 (no I, L, O,
U; pasting is case- and dash-insensitive), grouped by four after `NAMI-`.

Kind numbers come from `KIND_CODES`, which only ever grows: a kind's number is inside every code
already shared. A number this copy doesn't know comes back as a placeholder ("newer NAMI"), so
old apps can still open new codes. A test keeps `KIND_CODES` in step with `DecorKind`.

## Website contract (built in website/functions/api/rooms and /invites, PR 9)
The app calls `NAMI_CLOUD_URL` (https only; the `nami.example` placeholder counts as not live).
Requests carry `Authorization: Bearer <licence key>` once the app has one (PR 9); no other
personal data. The sales site (website/, Cloudflare Pages Functions + D1) should add:

| Call | Body | Answer |
|---|---|---|
| `POST /api/rooms` | `{"code": "<long code>"}` | `{"short": "7KQ2XM"}` (6 Crockford chars, random, not sequential) |
| `GET /api/rooms/<short>` | | `{"code": "<long code>"}`, 404 if unknown |
| `POST /api/invites` | `{}` (licence key required) | `{"code": "FRIEND-XXXXXX", "link": "https://.../i/XXXXXX"}` |
| `POST /api/invites/redeem` | `{"code": "..."}` (the new player's key) | `{"rewards": ["friend_poster"]}`; 404 if unknown |
| `GET /api/invites/rewards` | (licence key) | `{"rewards": ["friend_poster"]}` for the inviter once a friend joined |

Suggested D1 tables: `room_codes(short PK, code, created_at)` (rate limit per IP, max code length
600), `invites(code PK, inviter_licence, created_at)`, `invite_uses(code, invitee_licence UNIQUE,
used_at)`. A licence can redeem one invite, never its own. The app ignores any reward id that
isn't in `REWARDS`, so a server bug can't grant anything else.

As built (website/migrations/0002_rooms_invites.sql): the same long code always gets the same
short code; at most 30 new short codes per IP an hour (the IP is kept only as a SHA-256 hash);
one invite code per licence; redeeming the same invite again is harmless, a second different
invite is refused (409), and so is your own. `/i/<code>` links land on `invite.html`, which shows
the code and how to use it. Invite rewards are cosmetic only: `friend_poster`.

## Not done yet
- Deep link (`nami://room/<code>`) so a link opens the app straight into a visit.
- Paid decor packs: "get this look" would point at the shop; there's no shop (no paywalls built).
