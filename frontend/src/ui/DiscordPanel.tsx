// Discord voice calls: Nami's own bot joins Tally's voice channel with their friends.
// The bot token lives in .env (DISCORD_BOT_TOKEN); this panel only ever sees "token_set".
import { useCallback, useEffect, useState } from "react";
import { call, post } from "../lib/api";

export interface DiscordMember { id: string; name: string; bot: boolean; owner: boolean; ignored: boolean }
export interface DiscordView {
  phase: "off" | "starting" | "online" | "in_call" | "ended";
  reason: string;
  token_set: boolean;
  installed: boolean;
  node: boolean;
  mode: "name" | "chatty";
  bot: { tag?: string; invite?: string; guilds?: string[]; owner_channel?: string | null; owner_known?: boolean };
  call: { guild?: string; channel?: string; members?: DiscordMember[] };
  spent_usd: number;
  events: { id: number; t: number; kind: "heard" | "say" | "info" | "error"; text: string }[];
}

export const discordApi = {
  get: () => call<DiscordView>("/api/discord"),
  install: () => post<DiscordView>("/api/discord/install", {}),
  start: () => post<DiscordView>("/api/discord/start", {}),
  stop: () => post<DiscordView>("/api/discord/stop", {}),
  join: () => post<DiscordView>("/api/discord/join", {}),
  leave: () => post<DiscordView>("/api/discord/leave", {}),
  mode: (mode: DiscordView["mode"]) => post<DiscordView>("/api/discord/mode", { mode }),
  ignore: (user_id: string, on: boolean) => post<DiscordView>("/api/discord/ignore", { user_id, on }),
};

const PHASE: Record<DiscordView["phase"], string> = {
  off: "offline", starting: "logging in…", online: "online, not in a call", in_call: "in your call", ended: "stopped",
};

export function DiscordPanel() {
  const [v, setV] = useState<DiscordView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (f: () => Promise<DiscordView>) => {
    setBusy(true); setError(null);
    try { setV(await f()); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }, []);
  useEffect(() => { void run(discordApi.get); }, [run]);
  // refresh while she's logging in or in a call, so the feed and members stay current
  useEffect(() => {
    if (!v || !["starting", "online", "in_call"].includes(v.phase)) return;
    const id = setInterval(() => { discordApi.get().then(setV).catch(() => {}); }, 1500);
    return () => clearInterval(id);
  }, [v?.phase]);

  if (!v) return <p className="hint">{error ?? "loading…"}</p>;
  const live = ["starting", "online", "in_call"].includes(v.phase);
  return (
    <div className="discord-panel">
      <p className="hint">Nami joins your Discord voice calls as her own bot and chats with you and your friends.
        She answers when someone says her name (and right after she's talked to them).</p>
      <p><b>{PHASE[v.phase]}</b>{v.bot.tag ? ` · ${v.bot.tag}` : ""}{v.reason ? ` · ${v.reason}` : ""}</p>

      {!v.node && <p className="hint error">Her Discord bot needs Node.js on this PC.</p>}
      {!v.token_set && (
        <div className="setup">
          <h3>One-time setup</h3>
          <ol className="hint">
            <li>Open discord.com/developers/applications, press <b>New Application</b>, name it Nami.</li>
            <li>In <b>Bot</b>, press <b>Reset Token</b> and copy it.</li>
            <li>Paste it in the <code>.env</code> file in the NAMI folder as <code>DISCORD_BOT_TOKEN=...</code> and restart NAMI.</li>
          </ol>
          <p className="hint">Keep the token secret: anyone with it can control her bot. Never paste it in a chat.</p>
        </div>
      )}
      {v.token_set && v.node && !v.installed && (
        <button className="pill-btn" disabled={busy} onClick={() => void run(discordApi.install)}>
          {busy ? "installing…" : "Install Discord parts (about 30 s)"}</button>
      )}

      {v.token_set && v.installed && (
        <div className="row">
          {live ? <button className="pill-btn ghost small" disabled={busy} onClick={() => void run(discordApi.stop)}>log her out</button>
            : <button className="pill-btn" disabled={busy} onClick={() => void run(discordApi.start)}>bring her online</button>}
          {v.phase === "online" && (
            <button className="pill-btn" disabled={busy} onClick={() => void run(discordApi.join)}
              title="She joins the voice channel you're in right now">
              join my call{v.bot.owner_channel ? ` (${v.bot.owner_channel})` : ""}</button>
          )}
          {v.phase === "in_call" && <button className="pill-btn danger small" disabled={busy} onClick={() => void run(discordApi.leave)}>leave the call</button>}
        </div>
      )}

      {v.phase === "online" && v.bot.invite && (
        <p className="hint">{v.bot.guilds?.length ? `In: ${v.bot.guilds.join(", ")}. ` : "She isn't in any server yet. "}
          <a href={v.bot.invite} target="_blank" rel="noreferrer">Add her to a server</a> (you need Manage Server there).
          You can also type <code>/nami join</code> in Discord.</p>
      )}

      {live && (
        <label className="check">
          <input type="checkbox" checked={v.mode === "chatty"} disabled={busy}
            onChange={(e) => void run(() => discordApi.mode(e.target.checked ? "chatty" : "name"))} />
          Chatty: she sometimes joins in without being called (uses more AI)
        </label>
      )}

      {v.phase === "in_call" && (
        <>
          <h3>In {v.call.channel} · {v.call.guild}</h3>
          <ul className="turns">
            {(v.call.members ?? []).filter((m) => !m.bot).map((m) => (
              <li key={m.id}>
                <span>{m.owner ? "⭐ " : ""}{m.name}{m.ignored ? " · not listening" : ""}</span>
                {!m.owner && (
                  <button className="pill-btn ghost small" disabled={busy}
                    onClick={() => void run(() => discordApi.ignore(m.id, !m.ignored))}>{m.ignored ? "listen" : "don't listen"}</button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {v.events.length > 0 && (
        <ul className="feed">
          {v.events.slice(-14).map((e) => (
            <li key={e.id} className={e.kind}>{e.kind === "say" ? "💬 Nami: " : e.kind === "heard" ? "🎙 " : ""}{e.text}</li>
          ))}
        </ul>
      )}
      <p className="hint">When she joins she posts a notice and says she's an AI and listening. Anyone can say
        "Nami, leave", or use <code>/nami leave</code> or <code>/nami ignore-me</code>. Voices are turned into text on
        this PC and never recorded; what was said is forgotten when she leaves. Her lines use your Piper voice.</p>
      {error && <p className="hint error">{error}</p>}
    </div>
  );
}
