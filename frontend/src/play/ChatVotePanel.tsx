/**
 * Chat vs Nami (in the 📡 stream tab): viewers vote on what she does next, ask with "!nami …",
 * or spend Twitch channel points. Only moves ticked here can ever run; mean asks get refused
 * (and refunded). Twitch sign-in uses the streamer's own Twitch app (device code, no secret).
 */
import { useEffect, useState } from "react";
import { voteBars } from "./chatVote";
import { playApi, type ChatVoteSettings, type ChatVoteView } from "./playApi";

export function ChatVotePanel({ open, cohostOn, toast }: { open: boolean; cohostOn: boolean; toast: (t: string) => void }) {
  const [v, setV] = useState<ChatVoteView | null>(null);
  const [cid, setCid] = useState("");
  useEffect(() => {
    if (!open) return;
    let first = true;
    const tick = () => playApi.chatVote().then((x) => { setV(x); if (first) { first = false; setCid(x.settings.twitch_client_id); } }).catch(() => {});
    void tick();
    const id = window.setInterval(tick, 1500);
    return () => window.clearInterval(id);
  }, [open]);
  if (!v) return null;
  const s = v.settings;
  const save = (patch: Partial<ChatVoteSettings>) => void playApi.chatVoteSettings(patch).then(setV).catch((e) => toast(`🗳 ${(e as Error).message}`));
  const toggle = (list: "allowed" | "points_keys", k: string) =>
    save({ [list]: s[list].includes(k) ? s[list].filter((x) => x !== k) : [...s[list], k] });
  const act = (p: Promise<ChatVoteView>) => void p.then(setV).catch((e) => toast(`🗳 ${(e as Error).message}`));
  const tw = v.twitch;
  const rewards = Object.values(s.rewards);

  return (
    <div className="chatvote">
      <h4>🗳 Chat vs Nami</h4>
      <p className="hint">Viewers pick what she does: type <code>!1</code> <code>!2</code> <code>!3</code> in a vote, or <code>!nami build a heart</code>.
        Only the moves ticked below can happen. Anything mean (hurting you or other players, griefing, insults, making her say things) gets a playful no.
        Building and gathering need her in your Minecraft world; dances work on the overlay too.</p>
      {!cohostOn && <p className="hint error">Start co-hosting above first: Chat vs Nami reads the same chat.</p>}
      <div className="row">
        {v.enabled
          ? <button className="pill-btn small" onClick={() => act(playApi.chatVoteOn(false))}>⏹ turn off</button>
          : <button className="pill-btn small" onClick={() => act(playApi.chatVoteOn(true))}>🗳 turn on</button>}
        <button className="pill-btn small ghost" disabled={!v.enabled || !!v.round} onClick={() => act(playApi.chatVoteRound())}>start a vote now</button>
      </div>
      {v.round && (
        <ul className="vote-bars">
          {v.round.options.map((o, i) => (
            <li key={o.key}><b>!{i + 1}</b> {o.label} <span className="bar" style={{ width: `${voteBars(v.round!.counts)[i]}%` }} /> {v.round!.counts[i]}</li>
          ))}
          <li className="hint">{v.round.seconds_left}s left</li>
        </ul>
      )}
      {v.last?.label && !v.round && <p className="hint">Last vote: <b>{v.last.label}</b> ({v.last.votes} votes{v.last.tie ? ", tie broken by a coin flip" : ""})</p>}
      <div className="row wrap">
        <label>vote lasts <input type="number" min={10} max={180} value={s.vote_s} onChange={(e) => save({ vote_s: Number(e.target.value) })} /> s</label>
        <label>auto vote every <input type="number" min={0} max={3600} step={60} value={s.auto_every_s} onChange={(e) => save({ auto_every_s: Number(e.target.value) })} /> s (0 = only when you press)</label>
        <label>options <input type="number" min={2} max={4} value={s.options} onChange={(e) => save({ options: Number(e.target.value) })} /></label>
        <label>wait between moves <input type="number" min={10} max={600} value={s.cooldown_s} onChange={(e) => save({ cooldown_s: Number(e.target.value) })} /> s</label>
      </div>
      <label className="row"><input type="checkbox" checked={s.free_requests} onChange={(e) => save({ free_requests: e.target.checked })} /> Let chat ask with <code>!nami …</code> (one ask per viewer every 2 minutes)</label>
      <p className="hint">Allowed moves:</p>
      <div className="row wrap allow-list">
        {Object.entries(v.catalog).map(([k, c]) => (
          <label key={k} title={c.command}><input type="checkbox" checked={s.allowed.includes(k)} onChange={() => toggle("allowed", k)} /> {c.label}{c.mc_only ? " ⛏" : ""}</label>
        ))}
      </div>

      <h4>💜 Twitch channel points</h4>
      <p className="hint">Needs an Affiliate or Partner channel. Make your own free Twitch app at dev.twitch.tv/console
        (Applications → Register, OAuth Redirect URL <code>http://localhost</code>, Category “Other”, Client Type <b>Public</b>) and paste its Client ID here.
        You never paste a secret: you sign in on twitch.tv with a code. Nami's rewards are made by your app, so she can refund points when she says no.</p>
      <div className="row">
        <input value={cid} onChange={(e) => setCid(e.target.value.trim())} placeholder="Twitch app Client ID" />
        <button className="pill-btn small ghost" onClick={() => save({ twitch_client_id: cid })}>save</button>
      </div>
      {tw.pending && (
        <p className="hint">Open <a href={tw.pending.verification_uri} target="_blank" rel="noreferrer">twitch.tv/activate</a> and type <b>{tw.pending.user_code}</b>.</p>
      )}
      <div className="row wrap">
        {tw.connected
          ? <button className="pill-btn small ghost" onClick={() => act(playApi.twitchSignOut())}>sign out ({tw.login})</button>
          : <button className="pill-btn small" disabled={!s.twitch_client_id} onClick={() => act(playApi.twitchSignIn())}>sign in to Twitch</button>}
        {tw.connected && <button className="pill-btn small ghost" onClick={() => act(playApi.twitchRewards())}>create Nami's rewards</button>}
        <label>cost <input type="number" min={1} value={s.points_cost} onChange={(e) => save({ points_cost: Number(e.target.value) })} /></label>
        <label className="row"><input type="checkbox" checked={s.points_enabled} onChange={(e) => save({ points_enabled: e.target.checked })} /> use channel points</label>
      </div>
      <div className="row wrap allow-list">
        {s.allowed.map((k) => (
          <label key={k}><input type="checkbox" checked={s.points_keys.includes(k)} onChange={() => toggle("points_keys", k)} /> {v.catalog[k]?.label}</label>
        ))}
        <label><input type="checkbox" checked={s.points_ask} onChange={(e) => save({ points_ask: e.target.checked })} /> “Ask Nami” (viewer types a request)</label>
      </div>
      <p className="hint">{tw.status || (tw.connected ? "signed in" : "not signed in")}{rewards.length ? ` · ${rewards.length} rewards made` : ""}{tw.listening ? " · listening" : ""}</p>

      {v.history.length > 0 && (
        <ul className="feed">
          {v.history.slice().reverse().map((h) => (
            <li key={h.at + h.who}>{h.via === "points" ? "💜" : h.via === "vote" ? "🗳" : "🙋"} {h.who}: {h.label ?? "—"} · {h.result}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
