/**
 * Minecraft with Nami: she joins Tally's Java world as a real player (Mineflayer bot run by
 * the backend). This panel installs her Minecraft parts once, joins/leaves, shows her status
 * and gives quick buttons; her lines go to chat and voice through useNami's polling.
 */
import { useCallback, useEffect, useState } from "react";
import { api, type McSettings, type McView } from "../lib/api";
import { McChallenges } from "./McChallenges";
import { McSkills } from "./McSkills";

export const MC_KEY = "nami.minecraft";
export const loadMcSettings = (): McSettings => {
  const d: McSettings = { host: "127.0.0.1", port: 25565, owner: "", username: "Nami", version: null };
  try { return { ...d, ...JSON.parse(localStorage.getItem(MC_KEY) ?? "{}") }; } catch { return d; }
};

const PHASE: Record<McView["phase"], string> = {
  off: "not in a world", starting: "starting…", connecting: "joining…", playing: "in your world",
  ended: "left the world", error: "problem",
};
const QUICK: [string, string][] = [
  ["Follow me", "follow"], ["Protect me", "guard"], ["Get wood", "collect wood 6"], ["Get stone", "collect stone 8"],
  ["Build a hut", "build hut"], ["Build a heart", "build heart"], ["Dance", "emote dance"], ["Stop", "stop"],
];

export function MinecraftPanel({ view, onView, onClose, onSwitch }: {
  view: McView | null;
  onView: (v: McView) => void;
  onClose: () => void;
  onSwitch?: () => void;
}) {
  const [s, setS] = useState<McSettings>(loadMcSettings);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (f: () => Promise<McView | unknown>) => {
    setBusy(true); setErr("");
    try { const v = await f(); if (v && typeof v === "object" && "phase" in v) onView(v as McView); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }, [onView]);
  useEffect(() => { void run(() => api.mc()); }, [run]);

  const set = (k: keyof McSettings, v: string) => setS((cur) => {
    const next = { ...cur, [k]: k === "port" ? Number(v) || 25565 : k === "version" ? (v || null) : v };
    localStorage.setItem(MC_KEY, JSON.stringify(next));
    return next;
  });
  const live = view && ["starting", "connecting", "playing"].includes(view.phase);
  const st = view?.status ?? {};
  const owner = s.owner || undefined;
  const quick = (cmd: string) => run(() => api.mcDo(["follow", "guard"].includes(cmd) && owner ? `${cmd} ${owner}` : cmd));

  return (
    <div className="game-panel console-panel">
      <header>
        <span className="game-title">MINECRAFT</span>
        <span className="game-score">{view ? PHASE[view.phase] : "…"}{view?.reason ? ` · ${view.reason}` : ""}</span>
        {onSwitch && <button className="pill-btn small ghost" onClick={onSwitch} title="Console games (emulator)">🕹 console</button>}
        <button className="icon-btn small" title="Close (she stays in the world)" onClick={onClose}>✕</button>
      </header>
      <div className="console-body">
        {err && <p className="hint error">{err}</p>}
        {view && !view.node && <p className="hint error">Nami's Minecraft body needs Node.js on this PC.</p>}
        {view && view.node && !view.installed && (
          <section>
            <h4>One-time setup</h4>
            <p className="hint">Downloads her Minecraft parts (Mineflayer, about 30 seconds).</p>
            <button className="pill-btn small" disabled={busy} onClick={() => run(() => api.mcInstall())}>
              {busy ? "installing…" : "Install Minecraft parts"}</button>
          </section>
        )}

        <section>
          <h4>Your world</h4>
          <div className="row">
            <input title="Server address" placeholder="server address" value={s.host} disabled={!!live}
              onChange={(e) => set("host", e.target.value.trim())} />
            <input title="Port" style={{ maxWidth: 90 }} value={String(s.port)} disabled={!!live}
              onChange={(e) => set("port", e.target.value.trim())} />
          </div>
          <div className="row">
            <input title="Your Minecraft name" placeholder="your Minecraft name" value={s.owner} disabled={!!live}
              onChange={(e) => set("owner", e.target.value.trim())} />
            <input title="Her name in the game" placeholder="her name" value={s.username} disabled={!!live}
              onChange={(e) => set("username", e.target.value.trim())} />
          </div>
          <p className="hint">Start your world first. She joins as a player without a Microsoft account, so the
            server must let offline players in (see the Minecraft guide in the NAMI folder).</p>
          <div className="row">
            {live ? (
              <button className="pill-btn small ghost" disabled={busy} onClick={() => run(() => api.mcDisconnect())}>Leave the world</button>
            ) : (
              <button className="pill-btn small" disabled={busy || !view?.installed || !s.owner}
                title={!s.owner ? "Type your Minecraft name first" : ""}
                onClick={() => run(() => api.mcConnect(s))}>Let Nami join</button>
            )}
          </div>
        </section>

        {view?.phase === "playing" && (
          <section className="live">
            <div className="live-stats">
              ❤ <b>{st.health ?? "?"}</b>/20 · 🍗 <b>{st.food ?? "?"}</b>/20 · {st.day ? "☀ day" : "🌙 night"}
              {st.pos ? ` · at ${st.pos.join(" ")}` : ""}{st.task || st.mode ? ` · ${st.task || st.mode}` : ""}
              {st.inventory?.length ? <div>🎒 {st.inventory.slice(0, 6).join(", ")}</div> : null}
            </div>
            <div className="row wrap">
              {QUICK.map(([label, cmd]) => (
                <button key={cmd} className="pill-btn small ghost" disabled={busy} onClick={() => quick(cmd)}>{label}</button>
              ))}
            </div>
            <p className="hint">Talk to her in Minecraft chat, in NAMI chat, or out loud on a call.</p>
          </section>
        )}
        {view?.phase === "playing" && <McChallenges view={view} busy={busy} run={(f) => void run(f)} />}

        {view?.installed && <McSkills count={view.skills?.count ?? 0} />}

        {view && view.events.length > 0 && (
          <ul className="feed">
            {view.events.slice(-14).map((e) => <li key={e.id} className={e.kind}>{e.kind === "say" ? "💬 " : ""}{e.text}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}
