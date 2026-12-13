/**
 * "Play a game": Nami plays a console game in an emulator on Tally's PC while Tally watches.
 *
 * One panel for the whole flow: pick the emulator and game (remembered by the backend in
 * data/games.json), tick the game's one-time setup list, check the buttons, then
 * Start / Pause / Stop. While she plays it shows what she sees and her moves; her spoken
 * comments go to chat and voice (useNami polls the backend).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, PS_BUTTONS, type GamerStatus, type GamerView } from "../lib/api";

const BUTTON_LABELS: Record<string, string> = {
  up: "↑", down: "↓", left: "←", right: "→", cross: "✕", circle: "○", square: "□", triangle: "△",
  l1: "L1", r1: "R1", l2: "L2", r2: "R2", start: "Start", select: "Select",
};
const STATUS_TEXT: Record<GamerStatus["status"], string> = {
  idle: "ready", launching: "starting the game…", running: "playing", paused: "paused", asking: "needs your help",
  stopped: "stopped", error: "stopped (problem)",
};

export function ConsolePanel({ status, onStatus, onClose, onSwitch }: {
  status: GamerStatus | null;
  onStatus: (s: GamerStatus) => void;
  onClose: () => void;
  onSwitch?: () => void;
}) {
  const [view, setView] = useState<GamerView | null>(null);
  const [gameId, setGameId] = useState<string>("");
  const [err, setErr] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [newEmu, setNewEmu] = useState("epsxe");
  const [emuPath, setEmuPath] = useState("");
  const [goal, setGoal] = useState("");
  const [frame, setFrame] = useState<string>("");
  const [showKeys, setShowKeys] = useState(false);
  const [lastPress, setLastPress] = useState("");

  const apply = useCallback((v: GamerView) => {
    setView(v);
    onStatus(v.agent);
    setGameId((cur) => v.added ?? (cur && v.library.games.some((g) => g.id === cur) ? cur
      : (v.library.last_game ?? v.library.games[0]?.id ?? "")));
  }, [onStatus]);

  const run = useCallback(async (f: () => Promise<GamerView | void>) => {
    setBusy(true); setErr("");
    try { const v = await f(); if (v) apply(v); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }, [apply]);

  useEffect(() => { void run(() => api.gamer()); }, [run]);

  const game = view?.library.games.find((g) => g.id === gameId) ?? null;
  const emu = view?.library.emulators.find((e) => e.kind === (game?.emulator ?? newEmu)) ?? null;
  const st = status ?? view?.agent ?? null;
  const live = st && ["launching", "running", "paused", "asking"].includes(st.status);
  useEffect(() => { setEmuPath(emu?.exe ?? view?.detected[emu?.kind ?? ""] ?? ""); }, [emu?.kind, emu?.exe, view]);

  // what she sees, refreshed while she plays
  useEffect(() => {
    if (!live) return;
    const id = window.setInterval(() => setFrame(api.gamerFrameUrl()), 2000);
    return () => window.clearInterval(id);
  }, [live]);

  const browse = async (what: "emulator" | "game") => {
    setErr("");
    try {
      const { path } = await api.gamerBrowse(what);
      if (!path) return;
      if (what === "emulator") { setEmuPath(path); return; }
      // picking the file is enough: add it and select it straight away
      await run(async () => { const v = await api.gamerAddGame(path, newEmu); setAdding(false); setNewPath(""); return v; });
    } catch (e) { setErr((e as Error).message); }
  };

  const events = useMemo(() => (st?.events ?? []).slice(-6).reverse(), [st?.events]);
  const ready = !!(game && emu?.exe);
  // why "Let Nami play" can't be pressed yet, in the order to fix things
  const blocker = !view ? "" : !view.agent.supported ? "it only works when NAMI runs on your Windows PC"
    : !game ? (newPath ? "press Add game first" : "add a game first: Browse… and pick the game file")
    : !emu?.exe ? `tell NAMI where ${emu?.label.split(" ")[0] ?? "the emulator"} is (Browse… then Save)`
    : !view.vision_ready ? "add NVIDIA_API_KEY (free) to .env and restart NAMI so she can see the game"
    : busy ? "one moment…" : "";

  return (
    <div className="game-panel console-panel">
      <header>
        <span className="game-title">PLAY A GAME</span>
        <span className="game-score">{st ? STATUS_TEXT[st.status] : "…"}{st?.reason ? ` · ${st.reason}` : ""}</span>
        {onSwitch && <button className="pill-btn small ghost" onClick={onSwitch} title="Play Minecraft together">⛏ minecraft</button>}
        <button className="icon-btn small" title="Close (she keeps playing)" onClick={onClose}>✕</button>
      </header>
      <div className="console-body">
        {view && !view.agent.supported && <p className="hint error">Nami can only play emulator games when NAMI runs on your Windows PC.</p>}
        {view && !view.vision_ready && <p className="hint error">Add NVIDIA_API_KEY (free) or OPENAI_API_KEY to .env so Nami can see the game.</p>}
        {err && <p className="hint error">{err}</p>}

        {/* 1. the game */}
        <section>
          <h4>Game</h4>
          {view && view.library.games.length > 0 && !adding ? (
            <div className="row">
              <select value={gameId} onChange={(e) => setGameId(e.target.value)} disabled={!!live}>
                {view.library.games.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
              </select>
              <button className="pill-btn small ghost" onClick={() => setAdding(true)} disabled={!!live}>+ add</button>
              {game && <button className="pill-btn small ghost" disabled={!!live}
                onClick={() => run(() => api.gamerRemoveGame(game.id))}>remove</button>}
            </div>
          ) : (
            <div className="col">
              <div className="row">
                <select value={newEmu} onChange={(e) => setNewEmu(e.target.value)}>
                  {view?.library.emulators.map((e) => <option key={e.kind} value={e.kind}>{e.label}</option>)}
                </select>
              </div>
              <div className="row">
                <input placeholder="Game file (.bin / .cue / .iso / .chd)" value={newPath} onChange={(e) => setNewPath(e.target.value)} />
                <button className="pill-btn small ghost" onClick={() => browse("game")}>Browse…</button>
              </div>
              <div className="row">
                <button className="pill-btn small" disabled={busy || !newPath}
                  onClick={() => run(async () => { const v = await api.gamerAddGame(newPath, newEmu); setAdding(false); setNewPath(""); return v; })}>Add game</button>
                {view && view.library.games.length > 0 && <button className="pill-btn small ghost" onClick={() => setAdding(false)}>cancel</button>}
              </div>
            </div>
          )}
        </section>

        {/* 2. the emulator for that game */}
        {emu && (
          <section>
            <h4>{emu.label}{emu.exe ? " ✓" : ""}</h4>
            {(!emu.exe || emuPath !== emu.exe) && (
              <div className="row">
                <input placeholder={`Where is ${emu.label.split(" ")[0]}? (the .exe)`} value={emuPath} onChange={(e) => setEmuPath(e.target.value)} />
                <button className="pill-btn small ghost" onClick={() => browse("emulator")}>Browse…</button>
                <button className="pill-btn small" disabled={busy || !emuPath} onClick={() => run(() => api.gamerEmulator(emu.kind, emuPath))}>Save</button>
              </div>
            )}
            {!emu.exe && view?.detected[emu.kind] && <p className="hint">Found it on your PC, just press Save.</p>}
            <button className="link-btn" onClick={() => setShowKeys((s) => !s)}>{showKeys ? "hide" : "check"} buttons</button>
            {showKeys && game && (
              <div className="keys">
                <p className="hint">Open the game, then press a button here: NAMI brings the game forward and presses it, so
                  you can see the emulator react. If one is wrong, change its key to match your emulator's controller settings.</p>
                <div className="key-grid">
                  {PS_BUTTONS.map((b) => (
                    <label key={b}>
                      <button className="pill-btn small ghost" disabled={busy || st?.status === "running"}
                        onClick={() => run(async () => { const r = await api.gamerPress(game.id, b); setLastPress(`${BUTTON_LABELS[b]} = key ${r.key.toUpperCase()}`); })}>
                        {BUTTON_LABELS[b]}
                      </button>
                      <input value={emu.keys[b] ?? ""} maxLength={9} onChange={(e) => {
                        const keys = { ...emu.keys, [b]: e.target.value.toLowerCase() };
                        setView((v) => v && { ...v, library: { ...v.library, emulators: v.library.emulators.map((x) => x.kind === emu.kind ? { ...x, keys } : x) } });
                      }} onBlur={() => run(() => api.gamerKeys(emu.kind, emu.keys))} />
                    </label>
                  ))}
                </div>
                {lastPress && <p className="hint">Pressed {lastPress}</p>}
              </div>
            )}
          </section>
        )}

        {/* 3. one-time setup inside the game */}
        {game && game.setup.length > 0 && (
          <section>
            <h4>Before she plays{game.setup_done ? " ✓" : ""}</h4>
            {!game.setup_done && <ol className="setup">{game.setup.map((s) => <li key={s}>{s}</li>)}</ol>}
            <label className="check">
              <input type="checkbox" checked={game.setup_done} onChange={(e) => run(() => api.gamerSetup(game.id, e.target.checked))} />
              {game.setup_done ? "done (show the list again by unticking)" : "I did these"}
            </label>
          </section>
        )}

        {/* she's stuck: answer here or in chat / voice */}
        {st?.status === "asking" && st.question && (
          <section className="ask">
            <h4>Nami needs your help</h4>
            <p className="question">{st.question}</p>
            <div className="row">
              <input placeholder="Your answer (or just type it in chat / say it)" value={goal} maxLength={200}
                onChange={(e) => setGoal(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && goal) void api.gamerAnswer(goal).then((x) => { onStatus(x); setGoal(""); }); }} />
              <button className="pill-btn small" disabled={!goal}
                onClick={() => api.gamerAnswer(goal).then((x) => { onStatus(x); setGoal(""); })}>Send</button>
            </div>
          </section>
        )}

        {/* 4. play */}
        <section>
          <div className="row">
            {!live && <button className="pill-btn" disabled={busy || !ready || !view?.vision_ready || !view?.agent.supported}
              onClick={() => run(() => api.gamerStart({ game_id: game!.id, goal: goal || undefined }))}>▶ Let Nami play</button>}
            {st?.status === "running" && <button className="pill-btn" onClick={() => api.gamerPause().then(onStatus)}>⏸ Pause</button>}
            {(st?.status === "paused" || st?.status === "asking") && <button className="pill-btn" onClick={() => api.gamerResume().then(onStatus)}>▶ {st.status === "asking" ? "Keep going without help" : "Resume"}</button>}
            {live && <button className="pill-btn danger" onClick={() => api.gamerStop().then(onStatus)}>■ Stop</button>}
          </div>
          {!live && blocker && <p className="hint error">To start: {blocker}.</p>}
          <div className="row">
            <input placeholder="Tell her what to do (optional), e.g. find the item shop" value={goal} maxLength={200}
              onChange={(e) => setGoal(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && live) void api.gamerGoal(goal).then(onStatus); }} />
            {live && <button className="pill-btn small ghost" onClick={() => api.gamerGoal(goal).then(onStatus)}>tell her</button>}
          </div>
          {!live && <p className="hint">She opens the game if it isn't open yet. Each move takes her a few seconds. Click anywhere
            outside the game (even this window) and she pauses, so she never types into anything else.</p>}
        </section>

        {/* 5. live */}
        {st && (live || st.moves > 0) && (
          <section className="live">
            <div className="live-top">
              {frame && <img src={frame} alt="what Nami sees" onError={() => setFrame("")} />}
              <div className="live-stats">
                <div>moves <b>{st.moves}</b></div>
                <div>scene <b>{st.scene ?? "…"}</b></div>
                <div>cost <b>${st.spent_usd.toFixed(3)}</b></div>
              </div>
            </div>
            <ul className="feed">
              {events.map((e) => (
                <li key={e.id} className={e.kind === "ask" ? "say" : e.kind}>
                  {e.kind === "say" ? "💬 " : e.kind === "ask" ? "❓ " : e.kind === "error" ? "⚠ " : ""}{e.text}
                  {e.buttons && e.buttons.length > 0 && <span className="presses"> {e.buttons.map((b) => BUTTON_LABELS[b] ?? b).join(" ")}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
