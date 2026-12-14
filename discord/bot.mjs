// Nami's Discord voice body. The NAMI backend (backend/nami/voice/discord_call.py) starts this
// with DISCORD_BOT_TOKEN in its environment and talks to it over stdin/stdout, one JSON per line.
//
// It is a normal Discord *bot account* (never a user account / self-bot). It has no AI and no
// internet access of its own beyond Discord: it hands each finished spoken turn (16 kHz WAV) to
// the backend and plays back the audio the backend sends. Nothing is written to disk.
//
//   backend -> bot: {cmd: "join", channel_id?} | {cmd: "leave"} | {cmd: "play", pcm: base64 48k stereo s16le}
//                   {cmd: "hush"} | {cmd: "text", text} | {cmd: "ignore", user_id, on} | {cmd: "quit"}
//                   {cmd: "dm", text}  (a NAMI notification, sent only to the bot's owner)
//   bot -> backend: {ev: "ready", ...} | {ev: "joined", ...} | {ev: "left", reason} | {ev: "heard", user_id, name, wav}
//                   {ev: "members", members} | {ev: "played"} | {ev: "command", name, user_id, user}
//                   {ev: "error", message} | {ev: "end", reason}
import { Readable } from "node:stream";
import readline from "node:readline";
import {
  Client, Events, GatewayIntentBits, MessageFlags, SlashCommandBuilder, ChannelType,
} from "discord.js";
import {
  AudioPlayerStatus, EndBehaviorType, NoSubscriberBehavior, StreamType, VoiceConnectionStatus,
  createAudioPlayer, createAudioResource, entersState, getVoiceConnection, joinVoiceChannel,
} from "@discordjs/voice";
import prism from "prism-media";
import { announcement, inviteUrl, parseCommand, Turn } from "./lib.mjs";

const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
const fail = (e) => send({ ev: "error", message: String(e?.message ?? e).slice(0, 300) });

const token = process.env.DISCORD_BOT_TOKEN;
if (!token) {
  send({ ev: "end", reason: "DISCORD_BOT_TOKEN isn't set in .env" });
  process.exit(0);
}
const ownerOverride = process.env.NAMI_DISCORD_OWNER_ID || "";

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
const ignored = new Set();     // user ids that asked her not to listen (this run only)
const listening = new Set();   // user ids with an open receive stream
let ownerId = ownerOverride;
let ownerName = "";
let current = null;            // { guildId, channelId }

player.on(AudioPlayerStatus.Idle, () => send({ ev: "played" }));
player.on("error", fail);

const COMMANDS = [
  new SlashCommandBuilder().setName("nami").setDescription("Nami, the AI companion")
    .addSubcommand((s) => s.setName("join").setDescription("Nami joins your voice call (bot owner only)"))
    .addSubcommand((s) => s.setName("leave").setDescription("Nami leaves the voice call"))
    .addSubcommand((s) => s.setName("ignore-me").setDescription("Nami stops listening to you in this call"))
    .addSubcommand((s) => s.setName("listen-to-me").setDescription("Nami can hear you again"))
    .toJSON(),
];

function voiceChannelOf(userId) {
  for (const g of client.guilds.cache.values()) {
    const vs = g.voiceStates.cache.get(userId);
    if (vs?.channelId) return g.channels.cache.get(vs.channelId) ?? null;
  }
  return null;
}

function members(channel) {
  if (!channel) return [];
  return [...channel.members.values()]
    .filter((m) => m.id !== client.user.id)
    .map((m) => ({ id: m.id, name: m.displayName, bot: m.user.bot, owner: m.id === ownerId, ignored: ignored.has(m.id) }));
}

function currentChannel() {
  return current ? client.channels.cache.get(current.channelId) ?? null : null;
}

function listen(connection, userId, name) {
  if (listening.has(userId) || ignored.has(userId)) return;
  listening.add(userId);
  const opus = connection.receiver.subscribe(userId, { end: { behavior: EndBehaviorType.AfterSilence, duration: 900 } });
  const decoder = new prism.opus.Decoder({ rate: 48_000, channels: 2, frameSize: 960 });
  const turn = new Turn();
  const done = () => {
    listening.delete(userId);
    if (ignored.has(userId)) return;
    const audio = turn.finish();
    if (audio) send({ ev: "heard", user_id: userId, name, owner: userId === ownerId, wav: audio.toString("base64") });
  };
  opus.on("error", () => {});
  decoder.on("error", () => {});
  opus.pipe(decoder).on("data", (chunk) => { if (!turn.push(chunk)) opus.destroy(); });
  opus.once("close", done);
}

async function join(channel) {
  if (!channel || ![ChannelType.GuildVoice, ChannelType.GuildStageVoice].includes(channel.type)) {
    throw new Error("that isn't a voice channel");
  }
  const old = getVoiceConnection(channel.guild.id);
  if (old && old.joinConfig.channelId === channel.id) return;
  if (old) old.destroy();
  const connection = joinVoiceChannel({
    channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator,
    selfDeaf: false, selfMute: false,
  });
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
  } catch (e) {
    connection.destroy();
    throw new Error("couldn't connect to the voice channel (check she has Connect + Speak there)");
  }
  connection.subscribe(player);
  current = { guildId: channel.guild.id, channelId: channel.id };
  connection.receiver.speaking.on("start", (userId) => {
    const m = channel.guild.members.cache.get(userId);
    if (m?.user.bot) return;                      // never listen to other bots
    listen(connection, userId, m?.displayName ?? "someone");
  });
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {   // moved channel / brief network drop: give it a moment to reconnect
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
      ]);
    } catch {
      connection.destroy();
    }
  });
  connection.on(VoiceConnectionStatus.Destroyed, () => {
    if (current?.channelId === channel.id) {
      current = null;
      send({ ev: "left", reason: "disconnected" });
    }
  });
  send({ ev: "joined", guild: channel.guild.name, channel: channel.name, channel_id: channel.id,
         members: members(channel) });
  try {   // the consent notice, in the voice channel's own text chat
    await channel.send(announcement(ownerName));
  } catch {
    send({ ev: "error", message: "couldn't post the 'Nami is listening' notice (give her Send Messages)" });
  }
}

function leave(reason = "asked to leave") {
  if (!current) return;
  const c = getVoiceConnection(current.guildId);
  current = null;
  player.stop(true);
  c?.destroy();
  send({ ev: "left", reason });
}

client.once(Events.ClientReady, async () => {
  try {
    const app = await client.application.fetch();
    if (!ownerId) ownerId = app.owner?.ownerId ?? app.owner?.id ?? "";   // Team or User
  } catch (e) { fail(e); }
  try {
    const owner = ownerId ? await client.users.fetch(ownerId) : null;
    ownerName = owner?.displayName ?? owner?.username ?? "";
  } catch { /* fine: announcement says "the server owner" */ }
  for (const g of client.guilds.cache.values()) {
    try { await g.commands.set(COMMANDS); } catch (e) { fail(new Error(`couldn't add /nami in ${g.name}: ${e.message}`)); }
  }
  send({ ev: "ready", tag: client.user.tag, owner_id: ownerId, owner_name: ownerName,
         invite: inviteUrl(client.user.id), guilds: client.guilds.cache.map((g) => ({ id: g.id, name: g.name })),
         owner_channel: voiceChannelOf(ownerId)?.name ?? null });
});

client.on(Events.GuildCreate, async (g) => {
  try { await g.commands.set(COMMANDS); } catch (e) { fail(e); }
  send({ ev: "guilds", guilds: client.guilds.cache.map((x) => ({ id: x.id, name: x.name })) });
});

client.on(Events.VoiceStateUpdate, (before, after) => {
  if (after.id === client.user.id) return;
  if (after.id === ownerId) send({ ev: "owner_channel", channel: after.channel?.name ?? null });
  if (!current) return;
  const touched = before.channelId === current.channelId || after.channelId === current.channelId;
  if (!touched) return;
  const ch = currentChannel();
  const people = members(ch).filter((m) => !m.bot);
  send({ ev: "members", members: members(ch),
         joined: after.channelId === current.channelId && before.channelId !== current.channelId ? after.member?.displayName : null,
         left: before.channelId === current.channelId && after.channelId !== current.channelId ? before.member?.displayName : null });
  if (people.length === 0) leave("everyone left the call");
});

client.on(Events.InteractionCreate, async (i) => {
  if (!i.isChatInputCommand() || i.commandName !== "nami") return;
  const sub = i.options.getSubcommand();
  const reply = (content) => i.reply({ content, flags: MessageFlags.Ephemeral }).catch(fail);
  try {
    if (sub === "join") {
      if (i.user.id !== ownerId) return void reply("Only the person who runs Nami can bring her into a call.");
      const ch = voiceChannelOf(i.user.id);
      if (!ch) return void reply("Join a voice channel first, then use /nami join.");
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      await join(ch);
      await i.editReply("Joining! 🎧");
    } else if (sub === "leave") {
      leave(`${i.member?.displayName ?? i.user.username} used /nami leave`);
      await reply("Okay, she left the call.");
    } else if (sub === "ignore-me") {
      ignored.add(i.user.id);
      await reply("Got it: Nami won't listen to you until you use /nami listen-to-me (or she restarts).");
    } else if (sub === "listen-to-me") {
      ignored.delete(i.user.id);
      await reply("Nami can hear you again.");
    }
    send({ ev: "command", name: sub, user_id: i.user.id, user: i.member?.displayName ?? i.user.username });
    if (current) send({ ev: "members", members: members(currentChannel()) });
  } catch (e) {
    fail(e);
    if (i.deferred) await i.editReply(`Couldn't do that: ${e.message}`).catch(() => {});
  }
});

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  const m = parseCommand(line);
  if (!m) return;
  try {
    if (m.cmd === "join") {
      const ch = m.channel_id ? await client.channels.fetch(m.channel_id) : voiceChannelOf(ownerId);
      if (!ch) throw new Error("you aren't in a voice channel she can see: join one first (in a server she's in)");
      await join(ch);
    } else if (m.cmd === "leave") {
      leave("left from NAMI");
    } else if (m.cmd === "play") {
      if (!current) return;
      const pcm = Buffer.from(m.pcm, "base64");
      player.play(createAudioResource(Readable.from([pcm]), { inputType: StreamType.Raw }));
    } else if (m.cmd === "hush") {
      player.stop(true);
    } else if (m.cmd === "text") {
      await currentChannel()?.send(m.text);
    } else if (m.cmd === "dm") {
      if (!ownerId) throw new Error("don't know who owns the bot, so no DM was sent");
      const owner = await client.users.fetch(ownerId);
      await owner.send(String(m.text ?? "").slice(0, 300));
    } else if (m.cmd === "ignore") {
      if (m.on) ignored.add(m.user_id); else ignored.delete(m.user_id);
      if (current) send({ ev: "members", members: members(currentChannel()) });
    } else if (m.cmd === "quit") {
      leave("NAMI closed");
      await client.destroy();
      process.exit(0);
    }
  } catch (e) {
    fail(e);
  }
});
rl.on("close", async () => { leave("NAMI closed"); await client.destroy(); process.exit(0); });

client.login(token).catch((e) => {
  send({ ev: "end", reason: /token/i.test(e.message) ? "Discord rejected the bot token (check DISCORD_BOT_TOKEN in .env)" : e.message });
  process.exit(0);
});
