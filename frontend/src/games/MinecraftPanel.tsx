/**
 * Block games with Nami: Minecraft (Java; she joins as a real player, a Mineflayer bot run by
 * the backend) or Luanti (free and open source; her body is the nami_buddy mod, which talks to
 * NAMI on this PC). Same brain, commands and challenges for both. This panel picks the game,
 * does the one-time setup, joins/leaves, shows her status and gives quick buttons; her lines go
 * to chat and voice through useNami's polling.
 */
import { useCallback, useEffect, useState } from "react";
import { api, type BlockGame, type McSettings, type McView } from "../lib/api";
import { McChallenges } from "./McChallenges";
import { McSkills } from "./McSkills";

export const MC_KEY = "nami.minecraft";
export const LT_FOLDER_KEY = "nami.luanti.folder";
export const loadMcSettings = (): McSettings => {
  const d: McSettings = { host: "127.0.0.1", port: 25565, owner: "", username: "Nami", version: null, game: "minecraft" };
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
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [folder, setFolder] = useState(() => localStorage.getItem(LT_FOLDER_KEY) ?? "");

  const run = useCallback(async (f: () => Promise<McView | unknown>) => {
    setBusy(true); setErr("");
    try { const v = await f(); if (v && typeof v === "object" && "phase" in v) onView(v as McView); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }, [onView]);
  useEffect(() => { void run(() => api.mc()); }, [run]);

  const setGame = (g: BlockGame) => setS((cur) => {
    const next = { ...cur, game: g };
    localStorage.setItem(MC_KEY, JSON.stringify(next));
    return next;
  });
  const set = (k: keyof McSettings, v: string) => setS((cur) => {
    const next = { ...cur, [k]: k === "port" ? Number(v) || 25565 : k === "version" ? (v || null) : v };
    localStorage.setItem(MC_KEY, JSON.stringify(next));
    return next;
  });
  const live = view && ["starting", "connecting", "playing"].includes(view.phase);
  // while she's in a world, the panel shows that world's game
  const game: BlockGame = live ? (view?.settings.game ?? s.game) : s.game;
  const lt = game === "luanti";
  const name = lt ? "Luanti" : "Minecraft";
  const lv = view?.luanti;
  const installLuanti = () => run(async () => {
    const v = await api.luantiInstall(folder.trim() || null);
    if (v.luanti?.folder) { setFolder(v.luanti.folder); localStorage.setItem(LT_FOLDER_KEY, v.luanti.folder); }
    setNote(v.install?.conf_changed ? "Installed. Restart Luanti once so it lets the mod talk to NAMI." : "Installed.");
    return v;
  });
  const st = view?.status ?? {};
  const owner = s.owner || undefined;
  const quick = (cmd: string) => run(() => api.mcDo(["follow", "guard"].includes(cmd) && owner ? `${cmd} ${owner}` : cmd));

  return (
    <div className="game-panel console-panel">
      <header>
        <span className="game-title">{name.toUpperCase()}</span>
        <span className="game-score">{view ? PHASE[view.phase] : "…"}{view?.reason ? ` · ${view.reason}` : ""}</span>
        {onSwitch && <button className="pill-btn small ghost" onClick={onSwitch} title="Console games (emulator)">🕹 console</button>}
        <button className="icon-btn small" title="Close (she stays in the world)" onClick={onClose}>✕</button>
      </header>
      <div className="console-body">
        <div className="row seg" role="radiogroup" aria-label="Which game">
          {(["minecraft", "luanti"] as BlockGame[]).map((g) => (
            <button key={g} role="radio" aria-checked={game === g} disabled={!!live || busy}
              className={`pill-btn small ${game === g ? "" : "ghost"}`} onClick={() => setGame(g)}
              title={g === "luanti" ? "Luanti: free and open source, a lot like Minecraft (luanti.org)" : "Minecraft Java Edition"}>
              {g === "minecraft" ? "⛏ Minecraft" : "🌱 Luanti (free)"}</button>
          ))}
        </div>
        {err && <p className="hint error">{err}</p>}
        {note && !err && <p className="hint">{note}</p>}
        {!lt && view && !view.node && <p className="hint error">Nami's Minecraft body needs Node.js on this PC.</p>}
        {lt && (
          <section>
            <h4>Her Luanti mod {lv?.linked ? "· 🟢 your game is talking to NAMI" : lv?.mod_installed ? "· installed" : ""}</h4>
            <p className="hint">Puts the nami_buddy mod in Luanti's folder and lets it talk to NAMI on this PC only.
              In Luanti: About tab, then "Open User Data Directory" shows the folder.</p>
            <div className="row">
              <input title="Luanti user folder" placeholder={lv?.folder ?? "Luanti folder (leave empty to find it)"}
                value={folder} disabled={busy} onChange={(e) => setFolder(e.target.value)} />
              <button className="pill-btn small" disabled={busy} onClick={installLuanti}>
                {lv?.mod_installed ? "Reinstall mod" : "Install mod"}</button>
            </div>
            {lv?.mod_installed && !lv.linked && (
              <p className="hint">Next: open your world with <b>nami_buddy</b> ticked (Select Mods on the world). Then
                press Let Nami join. The full guide is docs/LUANTI.md in the NAMI folder.</p>
            )}
          </section>
        )}
        {!lt && view && view.node && !view.installed && (
          <section>
            <h4>One-time setup</h4>
            <p className="hint">Downloads her Minecraft parts (Mineflayer, about 30 seconds).</p>
            <button className="pill-btn small" disabled={busy} onClick={() => run(() => api.mcInstall())}>
              {busy ? "installing…" : "Install Minecraft parts"}</button>
          </section>
        )}

        <section>
          <h4>Your world</h4>
          {!lt && (
            <div className="row">
              <input title="Server address" placeholder="server address" value={s.host} disabled={!!live}
                onChange={(e) => set("host", e.target.value.trim())} />
              <input title="Port" style={{ maxWidth: 90 }} value={String(s.port)} disabled={!!live}
                onChange={(e) => set("port", e.target.value.trim())} />
            </div>
          )}
          <div className="row">
            <input title={`Your ${name} name`} placeholder={`your ${name} name`} value={s.owner} disabled={!!live}
              onChange={(e) => set("owner", e.target.value.trim())} />
            <input title="Her name in the game" placeholder="her name" value={s.username} disabled={!!live}
              onChange={(e) => set("username", e.target.value.trim())} />
          </div>
          {lt ? (
            <p className="hint">Open your world in Luanti first (singleplayer is fine). She appears next to you as a
              buddy character; she isn't a real player, so she doesn't use a login or a server slot.</p>
          ) : (
            <p className="hint">Start your world first. She joins as a player without a Microsoft account, so the
              server must let offline players in (see the Minecraft guide in the NAMI folder).</p>
          )}
          <div className="row">
            {live ? (
              <button className="pill-btn small ghost" disabled={busy} onClick={() => run(() => api.mcDisconnect())}>Leave the world</button>
            ) : (
              <button className="pill-btn small" disabled={busy || (!lt && !view?.installed) || !s.owner}
                title={!s.owner ? `Type your ${name} name first` : lt && !lv?.linked ? "Open your Luanti world first" : ""}
                onClick={() => run(() => api.mcConnect({ ...s, game }))}>Let Nami join</button>
            )}
          </div>
        </section>

        {view?.phase === "playing" && (
          <section className="live">
            <div className="live-stats">
              ❤ <b>{st.health ?? "?"}</b>/20{lt ? "" : <> · 🍗 <b>{st.food ?? "?"}</b>/20</>} · {st.day ? "☀ day" : "🌙 night"}
              {st.pos ? ` · at ${st.pos.join(" ")}` : ""}{st.task || st.mode ? ` · ${st.task || st.mode}` : ""}
              {st.inventory?.length ? <div>🎒 {st.inventory.slice(0, 6).join(", ")}</div> : null}
            </div>
            <div className="row wrap">
              {QUICK.map(([label, cmd]) => (
                <button key={cmd} className="pill-btn small ghost" disabled={busy} onClick={() => quick(cmd)}>{label}</button>
              ))}
            </div>
            <p className="hint">Talk to her in {name} chat, in NAMI chat, or out loud on a call.</p>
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
