/**
 * Play together (features 1-5 of the plan): the ✨ panel and everything that runs with it.
 *  - 🎬 Clip button: a rolling 9:16 buffer (opt-in), F9 / button / "Nami, clip that!" saves the last 30 s.
 *    Auto-clips: while the buffer is on she saves funny or hype moments herself (play/hype.ts).
 *  - 🎲 Mini-games: Trivia Night, Neon Beat, Neon Eights, "How well do you know me?", Moonpatch Garden.
 *  - 🍿 Watch party: screen watching in watch mode, plus the tab's speech as text.
 *  - 📡 Stream co-host: settings for the OBS overlay page (/overlay) that reads chat.
 *  - 🏆 Trophies: stats and achievements (earned only).
 */
import { CoachTab } from "../coach/CoachTab";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Stage } from "../avatar/stage";
import { api, type GamerStatus, type RecapStatus } from "../lib/api";
import { Drawer } from "../ui/Panels";
import { playBus } from "./bus";
import { isClipCommand } from "./clip";
import { ClipRecorder } from "./clipRecorder";
import { clipCaption, clipReason, HypeMeter, POST_ROLL_MS, type Sensitivity } from "./hype";
import { CardGame } from "./games/CardGame";
import { GardenGame } from "./games/GardenGame";
import { QuizGame } from "./games/QuizGame";
import { RhythmGame } from "./games/RhythmGame";
import { ChatVotePanel } from "./ChatVotePanel";
import { playApi, type AchievementView, type ClipInfo, type CoHostView, type GameName, type PlayNami, type PlayStatsView } from "./playApi";
import { TabListener } from "./watchParty";
import { photoApi } from "../photo/photoApi";
import { shareText } from "../photo/photo";

type Tab = "games" | "clips" | "watch" | "cohost" | "trophies" | "coach";
type MiniGame = "trivia" | "knowme" | "rhythm" | "cards" | "garden";

export interface PlayHost extends Omit<PlayNami, "sessionId"> {
  sessionId: string;
  sharing: false | "game" | "watch";
  startScreen: (mode?: "game" | "watch") => Promise<void>;
  stopScreen: (why?: string) => void;
  screenStream: () => MediaStream | null;
  voiceStream: () => MediaStream | null;
  gamer: GamerStatus | null;
  game: string | null;
}

const BUFFER_KEY = "nami.clipBuffer";
const AUTO_KEY = "nami.autoClips";          // on unless turned off (only works while the buffer is on)
const SENS_KEY = "nami.autoClipSensitivity";
const OVERLAY_URL = "http://127.0.0.1:8765/overlay";

interface Toast { id: number; text: string; action?: { label: string; run: () => void } }
let toastId = 0;

export function PlayLayer(props: { nami: PlayHost; stage: Stage | null; open: boolean; onClose: () => void }) {
  const { nami, stage } = props;
  const host = useRef(nami);
  host.current = nami;
  const [tab, setTab] = useState<Tab>("games");
  const [game, setGame] = useState<MiniGame | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toast = useCallback((text: string, action?: Toast["action"], ms = 6000) => {
    const id = ++toastId;
    setToasts((t) => [...t.slice(-3), { id, text, action }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
  }, []);
  const celebrate = useCallback((list?: AchievementView[]) => {
    for (const a of list ?? []) toast(`🏆 Trophy unlocked: ${a.icon} ${a.title}${a.reward ? " (free reward!)" : ""}`, undefined, 8000);
  }, [toast]);

  // ---- 🎬 clips ----------------------------------------------------------------------
  const rec = useRef<ClipRecorder | null>(null);
  const [bufferOn, setBufferOn] = useState(() => localStorage.getItem(BUFFER_KEY) === "1");
  const [saving, setSaving] = useState(false);
  const [clips, setClips] = useState<{ folder: string; mp4: boolean; clips: ClipInfo[] } | null>(null);
  const [buffered, setBuffered] = useState(0);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  useEffect(() => {
    if (!bufferOn) { rec.current?.stop(); rec.current = null; return; }
    if (!stage) return;
    const r = new ClipRecorder({
      nami: () => stageRef.current?.canvas ?? null,
      screen: () => host.current.screenStream(),   // only while the "watching" pill is on
      voice: () => host.current.voiceStream(),
    });
    try { r.start(); rec.current = r; }
    catch (e) { toast(`🎬 ${(e as Error).message}`); setBufferOn(false); }
    const id = window.setInterval(() => setBuffered(r.buffered), 1000);
    return () => { window.clearInterval(id); r.stop(); if (rec.current === r) rec.current = null; };
  }, [bufferOn, stage, toast]);

  const toggleBuffer = (on: boolean) => {
    localStorage.setItem(BUFFER_KEY, on ? "1" : "0");
    setBufferOn(on);
    if (on) toast("🎬 Clip buffer on: the last 30 seconds are always ready. Press F9, 🎬, or say \"Nami, clip that!\"");
  };

  const refreshClips = useCallback(() => { playApi.clips().then(setClips).catch(() => {}); }, []);

  // auto-clips: she watches the hype level and saves the moment herself
  const [autoOn, setAutoOn] = useState(() => localStorage.getItem(AUTO_KEY) !== "0");
  const [sens, setSens] = useState<Sensitivity>(() => (["low", "normal", "high"].includes(localStorage.getItem(SENS_KEY) ?? "") ? localStorage.getItem(SENS_KEY) as Sensitivity : "normal"));
  const meter = useRef(new HypeMeter(sens));
  meter.current.sensitivity = sens;
  const autoRef = useRef(autoOn);
  autoRef.current = autoOn;
  const autoTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(autoTimer.current), []);
  const toggleAuto = (on: boolean) => { localStorage.setItem(AUTO_KEY, on ? "1" : "0"); setAutoOn(on); };
  const pickSens = (v: Sensitivity) => { localStorage.setItem(SENS_KEY, v); setSens(v); };

  const removeClip = useCallback((file: string) => {
    playApi.deleteClip(file).then(() => { toast("🗑 Clip deleted"); refreshClips(); }).catch((e) => toast(`Couldn't delete: ${(e as Error).message}`));
  }, [toast, refreshClips]);

  const saveClip = useCallback(async (auto?: { caption: string; reason: string }) => {
    if (!rec.current) {
      if (auto) return;
      toast("🎬 Turn on the clip buffer first (✨ → Clips). It can only save what it recorded.", { label: "turn on", run: () => toggleBuffer(true) });
      return;
    }
    if (saving) return;
    setSaving(true);
    if (!auto) meter.current.noteManualClip(performance.now());
    if (!auto) toast("🎬 Saving the last 30 seconds…", undefined, 2500);
    try {
      const r = await rec.current.save(undefined, auto ? { auto: true, caption: auto.caption } : {});
      if (auto) {
        toast(`🎬 Nami clipped that herself (${auto.reason}). Caption is ready in ✨ → Clips.`, { label: "delete it", run: () => removeClip(r.file) }, 12_000);
        host.current.express({ emotion: "playful", intensity: 0.6, gesture: "smirk" });
      } else {
        toast(`🎬 Saved ${r.file}${r.mp4 ? "" : " (WebM: ffmpeg not found, so no MP4)"}`, { label: "open folder", run: () => void playApi.openClips() }, 9000);
        host.current.express({ emotion: "excited", intensity: 0.7, gesture: "cheer" });
      }
      celebrate(r.new as AchievementView[] | undefined);
      refreshClips();
    } catch (e) { toast(`🎬 Couldn't save: ${(e as Error).message}`); }
    finally { setSaving(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saving, toast, celebrate, refreshClips, removeClip]);
  const saveRef = useRef(saveClip);
  saveRef.current = saveClip;

  // ---- events from the app: captions, "clip that", clip-worthy moments, game results ----
  const lastWorthy = useRef(0);
  useEffect(() => playBus.on((e) => {
    if (rec.current && autoRef.current) {
      const call = meter.current.feed(e, performance.now(), rec.current.buffered);
      if (call) {   // wait a moment so the reaction lands in the clip, then save
        window.clearTimeout(autoTimer.current);
        autoTimer.current = window.setTimeout(() => void saveRef.current({ caption: clipCaption(call), reason: clipReason(call) }), POST_ROLL_MS);
      }
    }
    if (e.type === "line") {
      if (e.role === "system") return;
      rec.current?.captions.add(e.role === "user" ? "Tally" : "Nami", e.text, performance.now());
      if (e.role === "user" && isClipCommand(e.text)) void saveRef.current();
    } else if (e.type === "moment") {
      // with auto-clips off, she only suggests a clip on big moments
      if (!e.important || autoRef.current || !rec.current || performance.now() - lastWorthy.current < 60_000) return;
      lastWorthy.current = performance.now();
      toast("🎬 Nami: \"that was clip-worthy!\"", { label: "save clip", run: () => void saveRef.current() }, 12_000);
    } else if (e.type === "game") {
      playApi.gameResult(e.game as GameName, e.result, e.seconds).then((r) => celebrate(r.new)).catch(() => {});
    }
  }), [toast, celebrate]);

  // F9 saves a clip (Ctrl+Shift+C is the browser's inspector)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "F9") { e.preventDefault(); void saveRef.current(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // console game (Nami plays in the emulator) counts as finished together when it stops
  const gamerWas = useRef<{ active: boolean; since: number }>({ active: false, since: 0 });
  useEffect(() => {
    const active = !!nami.gamer && ["launching", "running", "paused", "asking"].includes(nami.gamer.status);
    const w = gamerWas.current;
    if (active && !w.active) gamerWas.current = { active, since: Date.now() };
    else if (!active && w.active) {
      gamerWas.current = { active, since: 0 };
      const secs = (Date.now() - w.since) / 1000;
      if (secs > 60) playBus.emit({ type: "game", game: "console", result: "finished", seconds: secs });
    }
  }, [nami.gamer]);

  // ---- 🍿 watch party ---------------------------------------------------------------
  const tabAudio = useRef<TabListener | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [heard, setHeard] = useState<boolean | null>(null);
  useEffect(() => {
    if (nami.sharing !== "watch") { tabAudio.current?.stop(); tabAudio.current = null; setHeard(null); return; }
    const l = new TabListener((m) => console.warn("watch party speech-to-text:", m));
    const stream = host.current.screenStream();
    setHeard(stream ? l.start(stream) : false);
    tabAudio.current = l;
    const id = window.setInterval(() => { playApi.bump("watch_seconds", 60).then((r) => celebrate(r.new)).catch(() => {}); }, 60_000);
    return () => { window.clearInterval(id); l.stop(); };
  }, [nami.sharing, celebrate]);

  // ---- 📡 co-host --------------------------------------------------------------------
  const [cohost, setCohost] = useState<CoHostView | null>(null);
  const [form, setForm] = useState({ twitch: "", youtube: "", every: 40, mods: false, thanks: true, block: "" });
  const [testText, setTestText] = useState("");
  useEffect(() => {
    if (!props.open || tab !== "cohost") return;
    let first = true;
    const tick = () => playApi.cohost().then((v) => {
      setCohost(v);
      if (first) {
        first = false;
        const s = v.settings;
        setForm({ twitch: s.twitch_channel, youtube: s.youtube_video_id, every: s.reply_every_s, mods: s.mods_only, thanks: s.thank_events, block: s.blocklist.join(", ") });
      }
    }).catch(() => {});
    void tick();
    const id = window.setInterval(tick, 3000);
    return () => window.clearInterval(id);
  }, [props.open, tab]);
  const saveCohost = async () => {
    try {
      setCohost(await playApi.cohostSettings({ twitch_channel: form.twitch, youtube_video_id: form.youtube, reply_every_s: form.every,
        mods_only: form.mods, thank_events: form.thanks, blocklist: form.block.split(",").map((x) => x.trim()).filter(Boolean) }));
      toast("📡 Co-host settings saved");
    } catch (e) { toast(`📡 ${(e as Error).message}`); }
  };

  // ---- 🎞 "Our week" recap (idea 7): offered once a week, made on this PC, never posted ----
  const [recap, setRecap] = useState<RecapStatus | null>(null);
  const [offerShown, setOfferShown] = useState(true);
  const [making, setMaking] = useState<"" | "last" | "this">("");
  const [made, setMade] = useState<{ file: string; seconds: number; label: string } | null>(null);
  useEffect(() => { api.recap().then(setRecap).catch(() => {}); }, []);
  const makeRecap = async (week: "last" | "this") => {
    if (making) return;
    setMaking(week);
    try {
      const r = await api.recapMake(week);
      setMade(r);
      setOfferShown(false);
      toast(`🎞 "Our week" is ready (${Math.round(r.seconds)} s). It's only on your PC until you share it.`,
        { label: "watch", run: () => window.open(playApi.clipUrl(r.file), "_blank") }, 12_000);
      api.recap().then(setRecap).catch(() => {});
    } catch (e) { toast(`🎞 Couldn't make the recap: ${(e as Error).message}`); }
    finally { setMaking(""); }
  };
  const noThanks = () => {
    setOfferShown(false);
    if (recap?.offer) api.recapDismiss(recap.offer.week).catch(() => {});
  };

  // ---- 🏆 trophies ------------------------------------------------------------------
  const [stats, setStats] = useState<PlayStatsView | null>(null);
  useEffect(() => {
    if (props.open && tab === "trophies") playApi.stats().then(setStats).catch(() => {});
    if (props.open && tab === "clips") refreshClips();
  }, [props.open, tab, refreshClips]);

  const playNami: PlayNami = {
    express: (e) => host.current.express(e), sayLine: (l) => host.current.sayLine(l),
    inCallNote: (n) => host.current.inCallNote(n), sessionId: () => host.current.sessionId,
    sendText: (t) => host.current.sendText(t),
  };
  const openGame = (g: MiniGame) => {
    if (host.current.game) { /* another game panel is open in the app: it stays, ours sits on top */ }
    setGame(g);
    props.onClose();
    stageRef.current?.setShot("face");
  };

  return (
    <>
      {game === "trivia" && <QuizGame nami={playNami} mode="trivia" onClose={() => setGame(null)} />}
      {game === "knowme" && <QuizGame nami={playNami} mode="knowme" onClose={() => setGame(null)} />}
      {game === "rhythm" && <RhythmGame nami={playNami} onClose={() => setGame(null)} />}
      {game === "cards" && <CardGame nami={playNami} onClose={() => setGame(null)} />}
      {game === "garden" && <GardenGame nami={playNami} onClose={() => setGame(null)} />}

      {bufferOn && (
        <button className={`clip-fab ${saving ? "saving" : ""}`} onClick={() => void saveClip()}
          title="Save the last 30 seconds as a vertical clip (F9, or say &quot;Nami, clip that!&quot;)">
          🎬 <span>{saving ? "saving…" : `clip ${Math.min(30, Math.round(buffered))}s`}</span>
        </button>
      )}
      {recap?.offer && offerShown && !made && (
        <div className="recap-offer" role="status">
          <span>🎞 Our week ({recap.offer.label}) is ready to make: a short video of your clips and stats, narrated by Nami.</span>
          <button className="pill-btn small" disabled={!!making || !recap.mp4} onClick={() => void makeRecap("last")}>{making === "last" ? "making…" : "make it"}</button>
          <button className="pill-btn ghost small" onClick={noThanks}>no thanks</button>
        </div>
      )}
      <div className="play-toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="play-toast">
            {t.text}
            {t.action && <button className="pill-btn small" onClick={() => { t.action!.run(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>{t.action.label}</button>}
          </div>
        ))}
      </div>

      {props.open && (
        <Drawer title="play together" onClose={props.onClose}>
          <div className="play-tabs" role="tablist">
            {([["games", "🎲 games"], ["clips", "🎬 clips"], ["watch", "🍿 watch"], ["cohost", "📡 stream"], ["trophies", "🏆 trophies"], ["coach", "🎓 coach"]] as [Tab, string][]).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={`play-tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>

          {tab === "coach" && <CoachTab />}

          {tab === "games" && (
            <div className="play-list">
              <button className="play-card" onClick={() => openGame("trivia")}><b>🧠 Trivia Night</b><span>You vs Nami. Pick a topic; her AI writes the questions (saved, so replays are free).</span></button>
              <button className="play-card" onClick={() => openGame("rhythm")}><b>🎵 Neon Beat</b><span>4-lane rhythm game (D F J K). Beat her score on the same song.</span></button>
              <button className="play-card" onClick={() => openGame("cards")}><b>🃏 Neon Eights</b><span>Card game against her. Match colour or number; eights are wild.</span></button>
              <button className="play-card" onClick={() => openGame("garden")}><b>🌱 Moonpatch Garden</b><span>Grow a little garden together. Crops grow in real time; she waters when you visit.</span></button>
              <button className="play-card" onClick={() => openGame("knowme")}><b>💞 How well do you know me?</b><span>She quizzes you about what she remembers, then you quiz her back.</span></button>
              <p className="hint">Neon Rally (🎮) and her console games (🕹) are in the bottom bar. Results go to 🏆 trophies.</p>
            </div>
          )}

          {tab === "clips" && (
            <div className="play-list">
              <label className="row"><input type="checkbox" checked={bufferOn} onChange={(e) => toggleBuffer(e.target.checked)} /> Keep the last 30 seconds ready (clip buffer)</label>
              <p className="hint">Records Nami's view (and the shared window, only while 🖥 watching is on) with captions of what you both said and her voice, as a 9:16 video for TikTok/Reels. Your microphone is never recorded. Pieces stay in memory until you save; costs some GPU, so it's off by default.</p>
              <button className="pill-btn" disabled={!bufferOn || saving} onClick={() => void saveClip()}>🎬 save the last 30 s (F9)</button>
              <label className="row"><input type="checkbox" checked={autoOn} onChange={(e) => toggleAuto(e.target.checked)} /> Auto-clips: Nami saves funny or hype moments herself</label>
              {autoOn && (
                <label className="row">How often
                  <select value={sens} onChange={(e) => pickSens(e.target.value as Sensitivity)}>
                    <option value="low">only the big ones</option>
                    <option value="normal">normal</option>
                    <option value="high">lots</option>
                  </select>
                </label>
              )}
              <p className="hint">She listens for laughing, hype words, big game moments (wins, deaths, diamonds, long rallies) and her own reactions, waits a few seconds for the punchline, then saves the last 30 s with a caption and hashtags ready to post. At most one every 1–3 minutes and 8 an hour; only while the clip buffer is on. Nothing is posted for you.</p>
              <h4>🎞 Our week</h4>
              <p className="hint">A 30–60 second video of the week: your best clips, game stats, new trophies and a line from her diary, with Nami narrating (her Piper voice, if it's installed). It's made on this PC and saved with your clips; nothing is posted unless you share it.</p>
              <div className="row">
                <button className="pill-btn ghost small" disabled={!!making || recap?.mp4 === false} onClick={() => void makeRecap("last")}>{making === "last" ? "making…" : "last week"}</button>
                <button className="pill-btn ghost small" disabled={!!making || recap?.mp4 === false} onClick={() => void makeRecap("this")}>{making === "this" ? "making…" : "this week so far"}</button>
              </div>
              {recap?.mp4 === false && <p className="hint">Recaps need ffmpeg (the same one MP4 clips use).</p>}
              {made && <p className="hint">Made <a href={playApi.clipUrl(made.file)} target="_blank" rel="noreferrer">{made.file}</a> ({made.label}, {Math.round(made.seconds)} s)</p>}
              {clips && <p className="hint">Saved to <code>{clips.folder}</code>{clips.mp4 ? "" : " · ffmpeg not found: clips are saved as WebM"}</p>}
              <button className="pill-btn ghost small" onClick={() => void playApi.openClips().then((r) => { if (!r.opened) toast(`Folder: ${r.folder}`); })}>open the clips folder</button>
              <ul className="clip-list">
                {clips?.clips.map((c) => (
                  <li key={c.file}>
                    <a href={playApi.clipUrl(c.file)} target="_blank" rel="noreferrer">{c.auto ? "✨ " : ""}{c.file}</a> <small>{(c.bytes / 1e6).toFixed(1)} MB</small>
                    {c.caption && <p className="clip-caption">{c.caption}</p>}
                    <span className="clip-actions">
                      {c.caption && <button className="pill-btn ghost small" onClick={() => void navigator.clipboard?.writeText(c.caption!).then(() => toast("📋 Caption copied"))}>copy caption</button>}
                      <button className="pill-btn ghost small" title="Copy a line with a link to NAMI, to paste when you post the clip"
                        onClick={() => void photoApi.site().then((site) => navigator.clipboard?.writeText(c.caption ? `${c.caption} · ${shareText("clip", site)}` : shareText("clip", site)))
                          .then(() => toast("🔗 Share text copied"))}>copy share text</button>
                      <button className="pill-btn ghost small" onClick={() => removeClip(c.file)}>delete</button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {tab === "watch" && (
            <div className="play-list">
              <p className="hint">Share a browser tab or window with YouTube, anime or a stream and Nami watches with you: she reacts to big moments (at most every 20–40 s), laughs at jokes and asks what you think. Tick “Share tab audio” in the picker so she also hears what's said (turned into text on this PC). Nothing is recorded or kept.</p>
              {nami.sharing === "watch" ? (
                <>
                  <button className="pill-btn" onClick={() => nami.stopScreen("watch party ended")}>🍿 stop the watch party</button>
                  <p className="hint">{heard ? "Listening to the tab's sound ✓" : "No sound shared: she only sees the picture. Share a tab with “Share tab audio” on to fix."}</p>
                </>
              ) : (
                <button className="pill-btn" disabled={!!nami.sharing} onClick={() => void nami.startScreen("watch")}>🍿 start a watch party</button>
              )}
              {nami.sharing === "game" && <p className="hint">Screen watching is on in game mode; stop it (🖥) first.</p>}
              <label className="row"><input type="checkbox" checked={quiet} onChange={(e) => { setQuiet(e.target.checked); void playApi.watchQuiet(e.target.checked).catch(() => {}); }} /> Quiet during intense scenes</label>
              <p className="hint">Netflix, Disney+ and other protected services show a black picture to screen capture, so she can't see those. The app tells you if the picture is black.</p>
            </div>
          )}

          {tab === "cohost" && (
            <div className="play-list">
              <p className="hint">Add Nami to OBS: Sources → + → Browser, URL <code>{OVERLAY_URL}</code>, 600×800, tick “Control audio via OBS”. Her background is see-through. She reads chat, answers one message every so often out loud, and thanks subs and raids.</p>
              <button className="pill-btn ghost small" onClick={() => void navigator.clipboard?.writeText(OVERLAY_URL).then(() => toast("📋 Overlay URL copied"))}>copy overlay URL</button>
              <label>Twitch channel <input value={form.twitch} onChange={(e) => setForm({ ...form, twitch: e.target.value })} placeholder="yourchannel" /></label>
              <label>YouTube live video (link or ID) <input value={form.youtube} onChange={(e) => setForm({ ...form, youtube: e.target.value })} placeholder="https://youtube.com/watch?v=…" /></label>
              {!cohost?.youtube_ready && form.youtube && <p className="hint error">YouTube chat needs YOUTUBE_API_KEY in .env.</p>}
              <label>Answer at most every <input type="number" min={10} max={600} value={form.every} onChange={(e) => setForm({ ...form, every: Number(e.target.value) })} /> seconds</label>
              <label className="row"><input type="checkbox" checked={form.mods} onChange={(e) => setForm({ ...form, mods: e.target.checked })} /> Only answer mods</label>
              <label className="row"><input type="checkbox" checked={form.thanks} onChange={(e) => setForm({ ...form, thanks: e.target.checked })} /> Thank subs, gifts and raids</label>
              <label>Blocked words (comma-separated, on top of the built-in list) <input value={form.block} onChange={(e) => setForm({ ...form, block: e.target.value })} /></label>
              <div className="row">
                <button className="pill-btn small" onClick={() => void saveCohost()}>save</button>
                {cohost?.active
                  ? <button className="pill-btn small" onClick={() => void playApi.cohostStop().then(setCohost)}>⏹ stop co-hosting</button>
                  : <button className="pill-btn small" onClick={() => void saveCohost().then(() => playApi.cohostStart()).then((v) => { setCohost(v); celebrate(v.new); })}>📡 start co-hosting</button>}
              </div>
              {cohost && (
                <>
                  <p className="hint">{cohost.active ? "On air" : "Off"} · {cohost.status.slice(-1)[0] ?? ""} · filtered out: {cohost.dropped}</p>
                  {cohost.active && (
                    <form className="chat-input" onSubmit={(e) => { e.preventDefault(); if (!testText.trim()) return; void playApi.cohostTest(testText).then((v) => { setCohost(v); if (!v.kept) toast("That message was filtered out"); }); setTestText(""); }}>
                      <input value={testText} onChange={(e) => setTestText(e.target.value)} placeholder="Try a pretend chat message…" maxLength={300} />
                      <button className="pill-btn small" type="submit">send</button>
                    </form>
                  )}
                  <ul className="feed">
                    {cohost.feed.slice(-6).reverse().map((f) => <li key={f.id}><b>{f.kind === "thanks" ? "💖" : f.kind === "vote" ? "🗳" : "💬"}</b> {f.about && <i>“{f.about}” → </i>}{f.text}</li>)}
                  </ul>
                </>
              )}
              <ChatVotePanel open={props.open && tab === "cohost"} cohostOn={!!cohost?.active} toast={toast} />
              <p className="hint">Not built yet: Twitch follower alerts, a co-host plan limit.</p>
            </div>
          )}

          {tab === "trophies" && stats && (
            <div className="play-list">
              <div className="stat-grid">
                <span><b>{stats.stats.games_finished}</b> games together</span>
                <span><b>{stats.stats.wins}–{stats.stats.losses}</b> you vs Nami</span>
                <span><b>{stats.stats.hours_played}</b> h played</span>
                <span><b>{stats.stats.clips_made}</b> clips</span>
                <span><b>{stats.stats.watch_hours}</b> h watched</span>
                <span><b>{stats.achievements.filter((a) => a.unlocked).length}/{stats.achievements.length}</b> trophies</span>
              </div>
              <div className="trophy-shelf">
                {stats.achievements.map((a) => (
                  <div key={a.id} className={`trophy ${a.unlocked ? "won" : ""}`} title={`${a.description}${a.reward ? ` · reward: ${a.reward}` : ""}`}>
                    <span className="trophy-icon">{a.unlocked ? a.icon : "🔒"}</span>
                    <b>{a.title}</b>
                    <small>{a.unlocked ? new Date((a.unlocked_at ?? 0) * 1000).toLocaleDateString() : `${Math.round(a.progress * 100)}%`}</small>
                  </div>
                ))}
              </div>
              <table className="per-game"><tbody>
                {Object.entries(stats.stats.per_game).filter(([, v]) => v.played).map(([g, v]) => <tr key={g}><td>{g}</td><td>{v.played} played</td><td>{v.wins}W {v.losses}L</td></tr>)}
              </tbody></table>
            </div>
          )}
        </Drawer>
      )}
    </>
  );
}
