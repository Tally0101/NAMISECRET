# Nami in your Discord voice calls

Nami can join a Discord voice call with you and your friends, hear what people say, and talk
back in her own voice. She uses her **own bot account** (never your account), so she shows up
with a BOT tag like any other Discord bot.

## One-time setup (about 5 minutes)

1. Go to <https://discord.com/developers/applications> and press **New Application**. Call it Nami
   (you can give it her picture too).
2. Open **Bot**. Press **Reset Token** and copy the token.
   - Keep it secret: anyone with the token controls her bot. Never paste it in a chat, a screenshot
     or a message to anyone (including Claude).
   - You don't need to switch on any "Privileged Gateway Intents".
3. Open the `.env` file in the NAMI folder and add a line:
   `DISCORD_BOT_TOKEN=paste-your-token-here`
   Then restart NAMI.
4. In NAMI press 🎧, then **Install Discord parts** (one time, needs Node.js 22.12 or newer),
   then **bring her online**.
5. Press **Add her to a server** and pick your server (you need "Manage Server" there).
   The link only asks for: View Channels, Send Messages, Connect, Speak, Use Voice Activity.

## Using it

- Join a voice channel in that server, then press **join my call** in NAMI, or type `/nami join`
  in Discord. Only you (the bot's owner) can bring her in.
- She talks when someone says her name ("Nami, what do you think?"), and for a few seconds after
  she's answered someone, so a back-and-forth feels natural. Tick **Chatty** if you want her to
  jump in on her own sometimes (uses more AI).
- "Nami, shush" stops her mid-sentence. "Nami, leave" (anyone) or `/nami leave` makes her go.
- She leaves by herself when everyone else has left the call.
- Her brain is your normal chat provider (NVIDIA free tier works). Her voice is your Piper voice
  (if your reply voice is ElevenLabs or the Windows voice, she uses the default Piper voice in
  Discord). Speech-to-text is the same local Whisper model as free voice calls.

## Consent and privacy

- When she joins, she posts a notice in the voice channel's chat and says out loud that she's an
  AI and listening, and how to make her leave.
- Anyone can type `/nami ignore-me` and she stops hearing them (`/nami listen-to-me` undoes it).
  You can also tap "don't listen" next to someone in the 🎧 panel.
- Audio is never saved. Each spoken turn is turned into text on your PC; the text of the last few
  turns is kept in memory for this call only (so she can follow the conversation) and dropped when
  she leaves. Nothing goes into your chat history. Afterwards she remembers only "hung out with you
  in a Discord call for N minutes with X friends" (no names, nothing anyone said).
- The text of what people say goes to your chat provider so she can answer, like your own chats.
  Her prompt tells her not to bring up private things about you in front of friends.
- Discord calls use end-to-end encryption (DAVE); her bot supports it (@discordjs/voice + davey).
- Tell your friends before you bring her in, and respect anyone who doesn't want her there.

## "Playing with Nami" status
The same Discord app also gives you the profile status ("Playing Minecraft with Nami"). See
docs/PLAY.md → "Playing with Nami" on Discord. It needs only the Discord app open on your PC, not
the bot in a call.

## Troubleshooting

- **"Discord rejected the bot token"**: reset the token in the Developer Portal, update `.env`, restart.
- **"you aren't in a voice channel she can see"**: join a voice channel in a server she's been added to.
- **She joins but nobody hears her**: check she has Speak permission in that channel.
- **She can't post the notice**: give her Send Messages in that channel (she'll still say it out loud).
- **She doesn't react**: say her name clearly near the start ("Nami, ..."). Whisper sometimes hears
  "Naomi"; that counts too.

Not tested yet against real Discord (the build machine can't reach discord.com). The audio
pieces (Opus decode, 48 kHz playback without ffmpeg) and the whole backend flow are tested.
