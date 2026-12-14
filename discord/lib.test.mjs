import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { announcement, inviteUrl, parseCommand, rms, toSttPcm, Turn, wav, PERMISSIONS } from "./lib.mjs";

function stereo48k(seconds, amp = 8000, hz = 440) {
  const n = Math.round(seconds * 48_000);
  const b = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const v = Math.round(amp * Math.sin((2 * Math.PI * hz * i) / 48_000));
    b.writeInt16LE(v, i * 4); b.writeInt16LE(v, i * 4 + 2);
  }
  return b;
}

test("48 kHz stereo becomes 16 kHz mono with the same loudness", () => {
  const pcm = toSttPcm(stereo48k(1));
  assert.equal(pcm.length, 16_000);
  assert.ok(Math.abs(rms(pcm) - 8000 / 32768 / Math.SQRT2) < 0.01);
});

test("wav() writes a valid 16 kHz mono 16-bit header", () => {
  const w = wav(new Int16Array([1, -1, 300]));
  assert.equal(w.toString("ascii", 0, 4), "RIFF");
  assert.equal(w.readUInt16LE(22), 1);         // mono
  assert.equal(w.readUInt32LE(24), 16_000);    // rate
  assert.equal(w.readUInt16LE(34), 16);        // bits
  assert.equal(w.readUInt32LE(40), 6);         // data bytes
  assert.equal(w.length, 50);
});

test("a turn drops clicks and silence, keeps speech, and caps its length", () => {
  const click = new Turn(); click.push(stereo48k(0.1));
  assert.equal(click.finish(), null);
  const quiet = new Turn(); quiet.push(stereo48k(1, 20));
  assert.equal(quiet.finish(), null);
  const talk = new Turn(); talk.push(stereo48k(1.5));
  assert.equal(talk.finish().length, 44 + 1.5 * 16_000 * 2);
  const long = new Turn(2);
  assert.equal(long.push(stereo48k(1.5)), true);
  assert.equal(long.push(stereo48k(1.5)), false);
  assert.equal(long.seconds(), 2);
});

test("only known, well-formed commands from the backend are accepted", () => {
  assert.deepEqual(parseCommand('{"cmd":"join"}'), { cmd: "join", channel_id: null });
  assert.deepEqual(parseCommand('{"cmd":"dm","text":"Nami: your 6:00 PM reminder"}'), { cmd: "dm", text: "Nami: your 6:00 PM reminder" });
  assert.equal(parseCommand('{"cmd":"dm","text":"  "}'), null);
  assert.equal(parseCommand('{"cmd":"dm","text":"x".repeat(999)}'.replace('"x".repeat(999)', JSON.stringify("x".repeat(999))))?.text.length, 300);
  assert.deepEqual(parseCommand('{"cmd":"join","channel_id":"123456789012345678"}'), { cmd: "join", channel_id: "123456789012345678" });
  assert.equal(parseCommand('{"cmd":"join","channel_id":"../x"}'), null);
  assert.equal(parseCommand('{"cmd":"eval","code":"x"}'), null);
  assert.equal(parseCommand("not json"), null);
  assert.equal(parseCommand('{"cmd":"ignore","user_id":"abc"}'), null);
  assert.deepEqual(parseCommand('{"cmd":"ignore","user_id":"123456789012345678","on":false}'),
    { cmd: "ignore", user_id: "123456789012345678", on: false });
  assert.equal(parseCommand('{"cmd":"text","text":"   "}'), null);
  assert.equal(parseCommand('{"cmd":"text","text":"' + "a".repeat(900) + '"}').text.length, 400);
});

test("invite link asks for bot + slash commands and only the voice permissions she needs", () => {
  const u = new URL(inviteUrl("1234567890"));
  assert.equal(u.searchParams.get("scope"), "bot applications.commands");
  assert.equal(Number(u.searchParams.get("permissions")), PERMISSIONS);
  assert.equal(PERMISSIONS & 8, 0);            // never Administrator
  assert.match(announcement("Tally"), /AI companion bot, run by Tally/);
  assert.match(announcement(""), /the server owner/);
});

test("Opus decode path (same pieces bot.mjs uses) gives back 48 kHz stereo PCM", async () => {
  const prism = (await import("prism-media")).default;
  const enc = new prism.opus.Encoder({ rate: 48_000, channels: 2, frameSize: 960 });
  const dec = new prism.opus.Decoder({ rate: 48_000, channels: 2, frameSize: 960 });
  const out = [];
  const done = new Promise((res) => dec.on("end", res));
  dec.on("data", (c) => out.push(c));
  enc.pipe(dec);
  enc.end(stereo48k(0.2));
  await done;
  const pcm = Buffer.concat(out);
  assert.equal(pcm.length, 0.2 * 48_000 * 4);
  assert.ok(rms(toSttPcm(pcm)) > 0.05);
});

test("her voice (raw 48 kHz PCM) becomes a playable Opus resource without ffmpeg", async () => {
  const { createAudioResource, StreamType } = await import("@discordjs/voice");
  const r = createAudioResource(Readable.from([stereo48k(0.2)]), { inputType: StreamType.Raw });
  const packets = [];
  for await (const p of r.playStream) packets.push(p);
  assert.ok(packets.length >= 9, `got ${packets.length} opus packets`);
  assert.ok(packets.every((p) => Buffer.isBuffer(p) && p.length < 1500));
});
