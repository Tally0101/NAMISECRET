// Pure helpers for Nami's Discord body (tested in lib.test.mjs without Discord).

export const DISCORD_RATE = 48_000;     // Discord voice: 48 kHz, stereo, 16-bit
export const STT_RATE = 16_000;         // NAMI's speech-to-text wants 16 kHz mono
export const MAX_TURN_S = 25;           // never send more than this per spoken turn
export const MIN_TURN_S = 0.4;          // shorter than this is a cough or a click

// View Channel + Send Messages + Connect + Speak + Use Voice Activity
export const PERMISSIONS = 1024 + 2048 + 1048576 + 2097152 + 33554432;

export function inviteUrl(clientId) {
  return `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(clientId)}` +
    `&scope=bot%20applications.commands&permissions=${PERMISSIONS}`;
}

/** 48 kHz stereo s16le PCM -> 16 kHz mono Int16Array (average L+R, average each 3 samples). */
export function toSttPcm(buf) {
  const frames = Math.floor(buf.length / 4);
  const out = new Int16Array(Math.floor(frames / 3));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let k = 0; k < 3; k++) {
      const o = (i * 3 + k) * 4;
      sum += buf.readInt16LE(o) + buf.readInt16LE(o + 2);
    }
    out[i] = Math.max(-32768, Math.min(32767, Math.round(sum / 6)));
  }
  return out;
}

/** Int16Array mono samples -> a 16-bit PCM WAV file Buffer. */
export function wav(samples, rate = STT_RATE) {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Loudness 0..1 (RMS) of 16-bit samples: lets us drop near-silent turns before Whisper sees them. */
export function rms(samples) {
  if (!samples.length) return 0;
  let s = 0;
  for (const v of samples) s += v * v;
  return Math.sqrt(s / samples.length) / 32768;
}

/** Collects one speaker's decoded PCM until they stop talking. */
export class Turn {
  constructor(maxSeconds = MAX_TURN_S) {
    this.max = maxSeconds * DISCORD_RATE * 4;
    this.parts = [];
    this.bytes = 0;
  }
  push(chunk) {
    if (this.bytes >= this.max) return false;
    const take = chunk.subarray(0, this.max - this.bytes);
    this.parts.push(take);
    this.bytes += take.length;
    return this.bytes < this.max;
  }
  seconds() { return this.bytes / (DISCORD_RATE * 4); }
  /** null when too short or too quiet to be speech; else a 16 kHz mono WAV Buffer. */
  finish(minSeconds = MIN_TURN_S, minRms = 0.004) {
    if (this.seconds() < minSeconds) return null;
    const pcm = toSttPcm(Buffer.concat(this.parts));
    if (rms(pcm) < minRms) return null;
    return wav(pcm);
  }
}

export const ANNOUNCE = "🎧 **Nami** (an AI companion bot, run by {owner}) joined this voice call and is " +
  "listening so she can talk with you. Nothing is recorded or saved: speech is turned into text on {owner}'s " +
  "PC and forgotten after the call. Don't want her to hear you? Use `/nami ignore-me`. " +
  "Anyone can say \"Nami, leave\" or use `/nami leave` to make her go.";

export function announcement(ownerName) {
  return ANNOUNCE.replaceAll("{owner}", ownerName || "the server owner");
}

/** Validated command from the backend, or null. Only these exist. */
export function parseCommand(line) {
  let m;
  try { m = JSON.parse(line); } catch { return null; }
  if (!m || typeof m !== "object" || typeof m.cmd !== "string") return null;
  const id = (v) => typeof v === "string" && /^[0-9]{5,25}$/.test(v);
  switch (m.cmd) {
    case "join":
      if (m.channel_id != null && !id(m.channel_id)) return null;
      return { cmd: "join", channel_id: m.channel_id ?? null };
    case "leave": case "quit": case "hush":
      return { cmd: m.cmd };
    case "play":
      if (typeof m.pcm !== "string" || m.pcm.length > 16_000_000) return null;
      return { cmd: "play", pcm: m.pcm };
    case "text":
      if (typeof m.text !== "string" || !m.text.trim()) return null;
      return { cmd: "text", text: m.text.slice(0, 400) };
    case "dm":   // a NAMI notification; bot.mjs only ever sends it to the bot's owner
      if (typeof m.text !== "string" || !m.text.trim()) return null;
      return { cmd: "dm", text: m.text.slice(0, 300) };
    case "ignore":
      if (!id(m.user_id)) return null;
      return { cmd: "ignore", user_id: m.user_id, on: m.on !== false };
    default:
      return null;
  }
}
