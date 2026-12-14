import { CoachCard } from "../coach/CoachCard";
import { useCallback, useEffect, useRef, useState } from "react";
import { savedQuality, savedRoom, Stage, type StageStats } from "../avatar/stage";
import { api } from "../lib/api";
import { BRAIN_LABEL, callVia } from "../lib/types";
import { ChatPanel, DebugPanel, Drawer, MemoryPanel, SettingsPanel } from "./Panels";
import { WakeSettings } from "../voice/WakeSettings";
import { wakeLabel } from "../voice/wake";
import { StylePanel } from "./StylePanel";
import { BUILTIN_VOICE_KEY, useNami } from "./useNami";
import { PlayLayer } from "../play/PlayLayer";
import { RallyGame } from "../games/RallyGame";
import { ConsolePanel } from "../games/ConsolePanel";
import { useEveryday } from "../everyday/useEveryday";
import { EverydayPanel, FocusPill, LyricLine, RingingCard } from "../everyday/EverydayPanel";
import { useLife } from "../life/useLife";
import { LifePanel } from "../life/LifePanel";
import { CompanionPanel } from "./CompanionPanel";
import { PhonePanel } from "./PhonePanel";
import { DiscordPanel } from "./DiscordPanel";
import { companionAvatarUrl, companionsApi, type Companion } from "../lib/companions";
import { MinecraftPanel } from "../games/MinecraftPanel";
import { GameOverlay } from "./GameOverlay";
import { GamePick } from "./GamePick";
import { DeskButton } from "../desk/DeskButton";
import { openOverlayWindow, savedOverlaySize, type OverlayWindow } from "./overlay";
import { Onboarding } from "../onboarding/Onboarding";
import { ONBOARDED_KEY, ONBOARDING_VERSION, shouldAutoOpen } from "../onboarding/steps";
import { PhotoMode } from "../photo/PhotoMode";
import { PresenceSettings, usePresence } from "../play/PresenceSettings";
import { AgeGate } from "../safety/AgeGate";
import { CrisisCard } from "../safety/CrisisCard";
import { PrivacySettings } from "../safety/PrivacySettings";
import { AI_BADGE_TITLE, AiReminder } from "../safety/aiReminder";
import { fpsBucket, safetyApi, track, type AgeStatus } from "../safety/safetyApi";
import "../safety/safety.css";

type Panel = "chat" | "settings" | "memory" | "play" | "everyday" | "style" | "life" | "companions" | "phone" | "discord" | null;

function useClock(start: number | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!start) return;
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [start]);
  if (!start) return "";
  const s = Math.floor((Date.now() - start) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [showDebug, setShowDebug] = useState(false);
  const [stats, setStats] = useState<StageStats | null>(null);
  const [avatarStatus, setAvatarStatus] = useState("built-in placeholder");
  const [quality, setQuality] = useState<"high" | "low">(savedQuality());
  const [room, setRoom] = useState(savedRoom());
  const nami = useNami(stage);
  const [photo, setPhoto] = useState(false);   // 📸 photo mode (src/photo)
  // safety (src/safety): 18+ gate first, then an "AI" reminder every 3 hours of use
  const [age, setAge] = useState<AgeStatus | null>(null);
  useEffect(() => { safetyApi.age().then(setAge).catch(() => setAge(null)); }, [nami.config]);
  const ageBlocked = !!age && age.required && !age.age_ok;
  const [aiReminder, setAiReminder] = useState<string | null>(null);
  // first-launch welcome (src/onboarding): opens by itself once for a new player, again from Settings
  const [welcome, setWelcome] = useState(false);
  const welcomeChecked = useRef(false);
  useEffect(() => {
    if (welcomeChecked.current || !nami.config || !age || ageBlocked) return;
    welcomeChecked.current = true;
    if (shouldAutoOpen(nami.config, localStorage)) setWelcome(true);
  }, [nami.config, age, ageBlocked]);
  const closeWelcome = useCallback(() => {
    localStorage.setItem(ONBOARDED_KEY, String(ONBOARDING_VERSION));   // finished or skipped: don't nag
    setWelcome(false);
  }, []);
  // game overlay: Nami in a small always-on-top window while Tally plays
  const [overlay, setOverlay] = useState<OverlayWindow | null>(null);
  const [overlaySize, setOverlaySize] = useState(savedOverlaySize());
  const closeOverlay = useCallback(() => {
    setOverlay((o) => { try { o?.win.close(); } catch { /* already closed */ } return null; });
  }, []);
  const openOverlay = async () => {
    if (overlay) { closeOverlay(); return; }
    const o = await openOverlayWindow(overlaySize);   // straight from the click: browsers need the gesture
    if (o) setOverlay(o);
  };
  useEffect(() => () => { try { overlay?.win.close(); } catch { /* gone */ } }, [overlay]);
  const clock = useClock(nami.callStart);
  const everyday = useEveryday({ stage, say: nami.say, runAction: nami.runAction, sessionId: nami.sessionId,
                                 offline: nami.config?.chat_provider === "mock" });
  const live = nami.status === "live";
  const inCall = live || nami.status === "connecting";
  // her life: mood on her face, holiday decorations, and her daily routine when it's quiet
  const life = useLife(stage, inCall || photo || !!nami.game || nami.phase !== "idle"
    || everyday.focus.phase === "focus" || everyday.focus.phase === "break" || !!everyday.now,   // studying or dancing: no wandering off
    nami.lines.length);

  useEffect(() => {
    if (!host.current) return;
    let s: Stage;
    try {
      s = new Stage(host.current);
    } catch (e) {
      setAvatarStatus(`3D unavailable: ${(e as Error).message}`);
      return;
    }
    stage.current = s;
    (window as unknown as { namiStage?: Stage }).namiStage = s; // for e2e screenshots and console debugging
    // a custom companion's own look if one is active, else assets/avatars/nami.vrm (or the first .vrm)
    companionsApi.list().then((l) => l.companions.find((c) => c.id === l.active && c.has_avatar) ?? null)
      .catch(() => null)
      .then(async (c) => {
        if (c) {
          setAvatarStatus(`loading ${c.name}…`);
          try { await s.loadVrm(companionAvatarUrl(c.id, c.updated_at)); setAvatarStatus(`${c.name} (custom)`); return; }
          catch (e) { setAvatarStatus(`${c.name}'s look failed: ${(e as Error).message}`); }
        }
        const r = await api.avatars();
        if (!r.default) return;
        setAvatarStatus(`loading ${r.default}…`);
        try { await s.loadVrm(api.avatarUrl(r.default)); setAvatarStatus(r.default); }
        catch (e) { setAvatarStatus(`placeholder (${r.default} failed: ${(e as Error).message})`); }
      }).catch(() => {});
    const id = setInterval(() => setStats({ ...s.stats }), 1000);
    return () => { clearInterval(id); s.dispose(); stage.current = null; };
  }, []);

  // hotkeys: M mute, Esc interrupt, Ctrl+Shift+D debug
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;   // typing anywhere (chat, companion persona, reminders): no hotkeys
      if (t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable)) return;
      if (e.key === "Escape") nami.interrupt();
      else if (e.key.toLowerCase() === "m" && inCall) nami.setMuted(!nami.muted);
      else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "d") setShowDebug((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nami, inCall]);

  const loadVrm = async (url: string, label: string) => {
    if (!stage.current) return;
    setAvatarStatus(`loading ${label}…`);
    try { await stage.current.loadVrm(url, (p) => setAvatarStatus(`loading ${label}… ${Math.round(p * 100)}%`)); setAvatarStatus(label); }
    catch (e) { setAvatarStatus(`load failed: ${(e as Error).message}`); }
  };

  // leaving the 👗 panel ends decorating (and saves the layout)
  useEffect(() => { if (panel !== "style" && stage.current?.decorating) stage.current.stopDecorating(); }, [panel]);
  // switching companions: their look, their reply voice, their name everywhere
  const applyCompanion = async (c: Companion | null) => {
    if (c) {
      if (!localStorage.getItem(BUILTIN_VOICE_KEY) && nami.voice) localStorage.setItem(BUILTIN_VOICE_KEY, nami.voice);
      nami.setVoice(c.voice);
      if (c.has_avatar) await loadVrm(companionAvatarUrl(c.id, c.updated_at), `${c.name} (custom)`);
      else { stage.current?.useProcedural(); setAvatarStatus(`${c.name}: built-in placeholder (add a look in 👤)`); }
    } else {
      const v = localStorage.getItem(BUILTIN_VOICE_KEY);
      if (v) { nami.setVoice(v); localStorage.removeItem(BUILTIN_VOICE_KEY); }
      const r = await api.avatars().catch(() => ({ default: null }));
      if (r.default) await loadVrm(api.avatarUrl(r.default), r.default);
      else { stage.current?.useProcedural(); setAvatarStatus("built-in placeholder"); }
    }
    await nami.refreshConfig();
    await nami.refreshDuo();   // the partner can't also be the active one
  };

  // duo mode: put the second companion beside her (their own look, Nami's model, or the placeholder)
  const partner = nami.duo?.partner ?? null;
  const partnerKey = partner ? `${partner.id}:${partner.updated_at}:${partner.has_avatar}` : "";
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    if (!partner) { void s.setPartner(null); return; }
    void (async () => {
      let url = "procedural";
      if (partner.builtin) {
        const r = await api.avatars().catch(() => ({ default: null as string | null }));
        if (r.default) url = api.avatarUrl(r.default);
      } else if (partner.has_avatar) url = companionAvatarUrl(partner.id, partner.updated_at);
      try { await s.setPartner(url); }
      catch { await s.setPartner("procedural").catch(() => {}); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerKey]);

  // keep Nami visible to the right of the game panel
  useEffect(() => { stage.current?.setViewShift(nami.game && window.innerWidth > 760 ? 0.3 : 0); }, [nami.game]);

  const mcPlaying = nami.mcView?.phase === "playing";
  const wakeDot = wakeLabel(nami.wake);
  const gameView = !!nami.gamer && ["launching", "running", "paused", "asking"].includes(nami.gamer.status);
  // "Playing Minecraft with Nami" on Tally's Discord profile (off switch in Settings)
  usePresence({ photo, game: nami.game, mcPlaying, mcGame: nami.mcView?.settings.game, consoleTitle: gameView ? nami.gamer?.game?.title ?? null : null,
                sharing: nami.sharing, screenGame: nami.screenGame,
                focus: everyday.focus.phase === "focus" || everyday.focus.phase === "break", music: !!everyday.now, inCall });
  const toggle = (p: Panel) => setPanel((cur) => {
    if (cur !== p && p) track({ name: "feature_opened", props: { panel: p } });
    return cur === p ? null : p;
  });

  // "Nami is an AI" every 3 hours of continuous use (typing, clicking, or a live call counts)
  const reminder = useRef(new AiReminder(Date.now()));
  const inCallRef = useRef(false);
  inCallRef.current = inCall;
  useEffect(() => {
    const mark = () => reminder.current.activity(Date.now());
    window.addEventListener("keydown", mark);
    window.addEventListener("pointerdown", mark);
    const id = window.setInterval(() => {
      const now = Date.now();
      if (inCallRef.current) reminder.current.activity(now);
      if (reminder.current.tick(now)) {
        const h = Math.round(reminder.current.minutes(now) / 60);
        setAiReminder(`Quick reminder: Nami is an AI, not a real person. You've been here about ${h} hours, maybe take a short break?`);
        nami.inCallNote("[app] Three hours in. In one short line, remind the user you're an AI and suggest a quick stretch break. Don't make it a big deal.");
      }
    }, 60_000);
    return () => { window.removeEventListener("keydown", mark); window.removeEventListener("pointerdown", mark); window.clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // one anonymous "app started" count (only sent if the player opted in), once fps has settled
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !nami.config || !stats || stats.fps <= 0) return;
    started.current = true;
    const p = nami.config.chat_provider;
    track({ name: "app_started", props: {
      quality: quality === "low" ? "low" : "high", fps: fpsBucket(stats.fps),
      brain: p === "mock" ? "none" : p === "nvidia" ? "free" : p === "local" ? "offline" : p === "nami-cloud" ? "plan" : "own",
    } });
  }, [nami.config, stats, quality]);
  const statusText =
    nami.backendError ? "backend offline"
    : nami.status === "connecting" ? "connecting…"
    : live ? `live ${clock}`
    : nami.config?.chat_provider === "mock" && !nami.config.realtime_available ? "no AI connected"
    : "ready";
  const phaseLabel: Record<string, string> = {
    listening: "listening", thinking: "thinking…", speaking: "talking", connecting: "", idle: "",
  };

  return (
    <div className={`app ${photo ? "photo-on" : ""}`}>
      <div className="viewport" ref={host} />
      {overlay && (
        <>
          <GameOverlay win={overlay.win} onTop={overlay.onTop} stage={stage.current} nami={nami}
            size={overlaySize} onSize={setOverlaySize} onClose={closeOverlay} />
          <div className="overlay-away">
            <p>Nami is in the game overlay {overlay.onTop ? "(always on top)" : ""}.</p>
            <p className="hint">Drag it to any corner of your screen; it opens there next time. For games, use borderless or windowed mode: exclusive fullscreen hides every overlay.</p>
            <button className="pill-btn" onClick={closeOverlay}>bring her back</button>
          </div>
        </>
      )}

      <header className="topbar">
        <div className="title"><span className="logo">NAMI</span><span className="sparkle">✦</span>
          <span className="ai-badge" title={AI_BADGE_TITLE} aria-label={AI_BADGE_TITLE}>AI</span></div>
        <div className={`status ${live ? "live" : nami.backendError ? "bad" : ""}`}>
          <i className="dot" />{statusText}
        </div>
        <div className="privacy">
          <span className={`indicator ${live && !nami.muted ? "on" : ""}`} title="Microphone">🎙 {live ? (nami.muted ? "muted" : "on") : "off"}</span>
          {wakeDot && (
            <button className={`indicator ${wakeDot.on ? "on wake" : ""}`} title={wakeDot.title}
              onClick={() => void nami.setWake({ enabled: false })}>{wakeDot.text}</button>
          )}
          <span className="indicator" title="Camera is never used in this build">📷 off</span>
          {nami.sharing ? (
            <button className="indicator on watching" onClick={() => nami.stopScreen()}
              title="Nami is watching the window or screen you picked. Click to stop right away.">
              🖥 watching · stop
            </button>
          ) : (
            <span className="indicator" title="Nami can't see your screen. Press 🖥 below to share a window or your screen.">🖥 off</span>
          )}
          {nami.sharing === "game" && <GamePick title={nami.screenGame} onTitle={nami.setScreenGame} />}
          <FocusPill ev={everyday} />
          {everyday.now && <span className="indicator on" title={`Playing: ${everyday.now.title}`}>🎵 {everyday.now.title}</span>}
          {mcPlaying && (nami.mcView?.settings.game === "luanti" ? (
            <span className="indicator on" title="Nami is in your Luanti world. Leave from the Luanti panel (🕹).">
              🌱 in Luanti
            </span>
          ) : (
            <span className="indicator on" title="Nami is in your Minecraft world as a player. Leave from the Minecraft panel (🕹).">
              ⛏ in Minecraft
            </span>
          ))}
          {gameView && (
            <span className="indicator on" title="Nami is looking at the emulator window only (to play the game). Stop her in the Play panel.">
              🕹 game view {nami.gamer?.status === "paused" ? "paused" : "on"}
            </span>
          )}
        </div>
      </header>

      {nami.backendError && (
        <div className="banner">
          Can’t reach the NAMI backend ({nami.backendError}). Start it with <code>scripts\run.ps1</code> and
          <button className="pill-btn small" onClick={() => void nami.refreshConfig()}>retry</button>
        </div>
      )}

      {aiReminder && (
        <div className="ai-reminder" role="status">
          <span>{aiReminder}</span>
          <button className="pill-btn small" onClick={() => setAiReminder(null)}>got it</button>
        </div>
      )}

      {phaseLabel[nami.phase] && <div className={`phase phase-${nami.phase}`}>{phaseLabel[nami.phase]}</div>}
      {nami.caption && <div className="caption">{nami.caption}</div>}
      {nami.recap && <CoachCard recap={nami.recap} onClose={nami.closeRecap} />}
      <LyricLine ev={everyday} />
      <RingingCard ev={everyday} />
      {nami.game === "console" && (
        <ConsolePanel status={nami.gamer} onStatus={nami.setGamer} onClose={nami.closeGame} onSwitch={() => nami.setGame("minecraft")} />
      )}
      {nami.game === "minecraft" && (
        <MinecraftPanel view={nami.mcView} onView={nami.setMcView} onClose={nami.closeGame} onSwitch={() => nami.setGame("console")} />
      )}
      {nami.game === "rally" && (
        <RallyGame onReact={nami.onGameReact} onScore={nami.onGameScore} onEnd={nami.onGameEnd} onClose={nami.closeGame} />
      )}

      <nav className="controls" aria-label="Call controls">
        {inCall && (
          <button className={`round-btn ${nami.muted ? "off" : ""}`} onClick={() => nami.setMuted(!nami.muted)} title="Mute (M)">
            {nami.muted ? "🔇" : "🎙"}
          </button>
        )}
        <button className="round-btn" disabled title="Camera: coming in Sprint 5 (opt-in only)">📷</button>
        <button className={`round-btn ${nami.sharing ? "on" : ""}`}
          onClick={() => (nami.sharing ? nami.stopScreen() : void nami.startScreen())}
          title={nami.sharing ? "Stop sharing your screen" : "Share a window or your screen so Nami can watch along"}>🖥</button>
        {inCall ? (
          <button className="round-btn end" onClick={nami.endCall} title="End call">✆</button>
        ) : (
          <button
            className="round-btn call"
            onClick={() => void nami.startCall()}
            disabled={callVia(nami.config) === null}
            title={callVia(nami.config) === "live" ? "Start voice call (OpenAI live voice)"
              : callVia(nami.config) === "free" ? `Start a voice call (your speech is turned into text on this PC, ${BRAIN_LABEL[nami.config?.chat_provider ?? ""] ?? nami.config?.chat_provider} answers, your reply voice speaks)`
              : "Voice calls need an AI key in .env (NVIDIA_API_KEY is free)"}
          >✆</button>
        )}
        <button className="round-btn" onClick={nami.interrupt} title="Stop Nami talking (Esc)">✋</button>
        <button className={`round-btn ${nami.game === "rally" ? "active" : ""}`} title="Play Neon Rally with Nami"
          onClick={() => (nami.game === "rally" ? nami.closeGame() : (nami.setGame("rally"), stage.current?.setShot("face")))}>🎮</button>
        <button className={`round-btn ${nami.game === "console" || nami.game === "minecraft" ? "active" : gameView || mcPlaying ? "playing" : ""}`}
          title="Play together: Minecraft with Nami, or let her play a console game while you watch"
          onClick={() => (nami.game === "console" || nami.game === "minecraft" ? nami.closeGame()
            : nami.setGame(mcPlaying || !gameView ? "minecraft" : "console"))}>🕹</button>
        <button className={`round-btn ${photo ? "active" : ""}`} disabled={!!overlay}
          title={overlay ? "Bring Nami back from the game overlay to take photos" : "Photo mode: pose Nami, frame the shot, save a picture or wallpaper"}
          onClick={() => { if (stage.current) { setPanel(null); setPhoto(true); } }}>📸</button>
        <DeskButton stage={stage} lines={nami.lines} caption={nami.caption} pipOpen={!!overlay} onPip={() => void openOverlay()} />
        <span className="sep" />
        <button className={`round-btn ${panel === "everyday" ? "active" : everyday.ringing.length ? "playing" : ""}`}
          onClick={() => toggle("everyday")} title="Reminders and alarms, study buddy, music">⏰</button>
        <button className={`round-btn ${panel === "chat" ? "active" : ""}`} onClick={() => toggle("chat")} title="Text chat">💬</button>
        <button className={`round-btn ${panel === "play" ? "active" : ""}`} onClick={() => toggle("play")} title="Mini-games, clips, watch party, stream co-host and trophies">✨</button>
        <button className={`round-btn ${panel === "life" ? "active" : ""}`} onClick={() => toggle("life")}
          title={life.life ? `Nami's life: ${life.life.mood.label}, friendship level ${life.life.bond.level}, diary` : "Nami's life: mood, friendship, diary"}>
          {life.life?.mood.emoji ?? "📔"}{life.life?.story?.news.length ? <i className="news-dot" title="Nami has news" /> : null}</button>
        <button className={`round-btn ${panel === "memory" ? "active" : ""}`} onClick={() => toggle("memory")} title="Memory">🧠</button>
        <button className={`round-btn ${panel === "style" ? "active" : ""}`} onClick={() => toggle("style")} title="Outfits, moves, decorating and her pet">👗</button>
        <button className={`round-btn ${panel === "companions" ? "active" : ""}`} onClick={() => toggle("companions")} title="Companions: make your own character">👤</button>
        <button className={`round-btn ${panel === "phone" ? "active" : ""}`} onClick={() => toggle("phone")} title="Phone: text your companion from your phone">📱</button>
        <button className={`round-btn ${panel === "discord" ? "active" : ""}`} onClick={() => toggle("discord")} title="Discord: Nami joins your voice calls with friends">🎧</button>
        <button className={`round-btn ${panel === "settings" ? "active" : ""}`} onClick={() => toggle("settings")} title="Settings">⚙</button>
      </nav>

      {panel === "chat" && <Drawer title="chat" onClose={() => setPanel(null)}><ChatPanel lines={nami.lines} onSend={(t) => void nami.sendText(t)} live={live} /></Drawer>}
      {panel === "settings" && (
        <Drawer title="settings" onClose={() => setPanel(null)}>
          <SettingsPanel
            config={nami.config} devices={nami.devices} setDevices={nami.setDevices} inCall={inCall}
            onProvider={(p) => void nami.switchProvider(p)}
            onChoices={(c) => void nami.setChoices(c)}
            onRefresh={() => void nami.refreshConfig()}
            onVrmFile={(f) => void loadVrm(URL.createObjectURL(f), f.name)}
            onVrmName={(n) => void loadVrm(api.avatarUrl(n), n)}
            onProcedural={() => { stage.current?.useProcedural(); setAvatarStatus("built-in placeholder"); }}
            avatarStatus={avatarStatus}
            voice={nami.voice} onVoice={nami.setVoice} onPreviewVoice={nami.previewVoice}
            quality={quality} stats={stats}
            onQuality={(q) => { stage.current?.setQuality(q); setQuality(q); }}
            room={room}
            onRoom={(r) => { setRoom(r); void stage.current?.setRoom(r).then((ok) => { if (!ok) setRoom(stage.current?.currentRoom ?? "neon"); }); }}
          />
          <div className="settings"><section>
            <WakeSettings wake={nami.wake} setWake={nami.setWake} refresh={() => void nami.refreshWake()} />
          </section></div>
          <PresenceSettings />
          <PrivacySettings quality={quality} fps={stats?.fps ?? null} brain={nami.config?.chat_provider ?? "none"} />
          <button className="pill-btn ghost" onClick={() => { setPanel(null); setWelcome(true); }}>welcome tour</button>
          <button className="pill-btn ghost" onClick={() => setShowDebug((v) => !v)}>developer panel (Ctrl+Shift+D)</button>
        </Drawer>
      )}
      <PlayLayer nami={nami} stage={stage.current} open={panel === "play"} onClose={() => setPanel(null)} />
      {panel === "everyday" && <Drawer title="nami's helper" onClose={() => setPanel(null)}><EverydayPanel ev={everyday} /></Drawer>}
      {panel === "life" && <Drawer title="life" onClose={() => setPanel(null)}><LifePanel life={life.life} onLife={life.setLife} /></Drawer>}
      {panel === "companions" && <Drawer title="companions" onClose={() => setPanel(null)}><CompanionPanel onActivated={(c) => void applyCompanion(c)} duo={nami.duo} onDuo={(id) => void nami.setDuo(id)} /></Drawer>}
      {panel === "phone" && <Drawer title="phone" onClose={() => setPanel(null)}><PhonePanel /></Drawer>}
      {panel === "discord" && <Drawer title="discord calls" onClose={() => setPanel(null)}><DiscordPanel /></Drawer>}
      {panel === "memory" && <Drawer title="memory" onClose={() => setPanel(null)}><MemoryPanel /></Drawer>}
      {panel === "style" && (
        <Drawer title="style" onClose={() => { if (stage.current?.decorating) stage.current.stopDecorating(); setPanel(null); }}>
          <StylePanel stage={stage.current} notice={(k, d, f) => void nami.notice(k, d, f)} onDecorating={() => {}} />
        </Drawer>
      )}
      {photo && stage.current && (
        <PhotoMode stage={stage.current} name={nami.config?.personality?.name ?? "Nami"} onClose={() => setPhoto(false)} />
      )}
      {nami.crisis && <CrisisCard text={nami.crisis} onClose={nami.closeCrisis} />}
      {age && ageBlocked && <AgeGate status={age} onStatus={setAge} />}
      {welcome && <Onboarding nami={nami} onFace={() => stage.current?.setShot("face")} onClose={closeWelcome} />}
      {showDebug && (
        <Drawer title="debug" side="left" onClose={() => setShowDebug(false)}>
          <DebugPanel debug={nami.debug} phase={nami.phase} state={nami.charState} stats={stats} status={nami.status} stage={stage.current} wake={nami.wake} />
        </Drawer>
      )}
    </div>
  );
}
