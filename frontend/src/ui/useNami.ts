/**
 * The app controller: owns the call, text chat, debug stats and wires
 * conversation events into the Animation Director.
 */
import { coachApi, recapText, type Recap } from "../coach/coachApi";
import { useCallback, useEffect, useRef, useState } from "react";
import { PERSISTENT_KEYS, type Mood } from "../state/characterStore";
import type { Stage } from "../avatar/stage";
import { savedPet } from "../avatar/pets";
import { api, ApiError, call, type ChatReply, type DuoState, type GamerEvent, type GamerStatus, type McView, type SceneAction } from "../lib/api";
import { partnerPitch } from "../avatar/duo";
import { loadMcSettings } from "../games/MinecraftPanel";
import { type BackendConfig, type CallPhase, type CharacterState, type ExpressionEvent, callVia, toExpression } from "../lib/types";
import { ReplyVoice, VOICE_KEY } from "../voice/replyVoice";
import { RealtimeCall } from "../voice/realtimeCall";
import { FreeCall } from "../voice/freeCall";
import { planWarning, warnMark, type LicenseView } from "./PlanSection";
import { ENDED_LINE, GOODBYE_NOTE, isAllowanceCode, planTickStep } from "../voice/planVoice";
import { WakeStream, onWakeAction, wakePauses } from "../voice/wake";
import { Chime } from "../everyday/chime";
import type { WakeStatus } from "../lib/api";
import { ScreenShare } from "./screenShare";
import { forgetScreenGame, savedScreenGame } from "./GamePick";
import { playBus } from "../play/bus";
import type { Reaction } from "../games/banter";
import type { GameSummary } from "../games/RallyGame";
import type { RtAction } from "../voice/realtimeEvents";

export interface ChatLine { id: number; role: "user" | "assistant" | "system"; text: string; channel: "voice" | "text"; who?: string }

/** Nami's reply voice id while a custom companion is active (App keeps it here). */
export const BUILTIN_VOICE_KEY = "nami.builtinVoice";

export interface DebugInfo {
  provider: string;
  model: string;
  latencies: number[];
  tokensIn: number;
  tokensOut: number;
  sessionCost: number;
  interruptions: number;
  expression: ExpressionEvent | null;
  memoriesUsed: string[];
  errors: { at: number; message: string }[];
  log: string[];
}

export type CallStatus = "idle" | "connecting" | "live" | "error";

const newSessionId = () => Math.random().toString(36).slice(2, 14);
let lineId = 0;

/** Expression emotions that aren't store moods map to the closest mood. */
const MOOD_FOR: Partial<Record<string, string>> = {
  laughing: "amused", thinking: "thoughtful", frustrated: "annoyed", sad: "concerned", smug: "playful",
};

export function useNami(stage: React.RefObject<Stage | null>) {
  const [config, setConfig] = useState<BackendConfig | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [status, setStatus] = useState<CallStatus>("idle");
  const [phase, setPhaseState] = useState<CallPhase>("idle");
  const [muted, setMutedState] = useState(false);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [caption, setCaption] = useState("");
  const [charState, setCharState] = useState<CharacterState>({});
  const [callStart, setCallStart] = useState<number | null>(null);
  const [devices, setDevices] = useState<{ input?: string; output?: string }>({});
  const [game, setGame] = useState<string | null>(null);
  /** Console game Nami plays in the emulator (status polled from the backend). */
  const [gamer, setGamer] = useState<GamerStatus | null>(null);
  const gamerSince = useRef(0);
  const gamerPrimed = useRef(false);
  const roomReported = useRef(false);
  const gamerRef = useRef<GamerStatus | null>(null);
  gamerRef.current = gamer;
  const [debug, setDebug] = useState<DebugInfo>({
    provider: "", model: "", memoriesUsed: [], latencies: [], tokensIn: 0, tokensOut: 0, sessionCost: 0,
    interruptions: 0, expression: null, errors: [], log: [],
  });

  const callRef = useRef<RealtimeCall | null>(null);
  const endCallRef = useRef<() => void>(() => {});
  const freeRef = useRef<FreeCall | null>(null);   // free call: local speech-to-text + chat provider + Piper
  const sendTextRef = useRef<(t: string, channel?: "text" | "voice") => Promise<void>>(async () => {});
  const speechRef = useRef(new ReplyVoice());
  /** Duo mode: the second companion's own voice (and mouth). */
  const partnerSpeechRef = useRef(new ReplyVoice());
  const [duo, setDuoState] = useState<DuoState | null>(null);
  const duoRef = useRef<DuoState | null>(null);
  duoRef.current = duo;
  const [voice, setVoiceState] = useState<string>(() => localStorage.getItem(VOICE_KEY) ?? "");
  const sessionRef = useRef(newSessionId());
  const [mcView, setMcViewState] = useState<McView | null>(null);
  const mcRef = useRef<McView | null>(null);
  mcRef.current = mcView;
  const mcSince = useRef(0);
  const mcPrimed = useRef(false);
  const screenRef = useRef<ScreenShare | null>(null);   // Tally's shared screen (opt-in, RAM only)
  const [sharing, setSharing] = useState<false | "game" | "watch">(false);
  const sharingRef = useRef<false | "game" | "watch">(false);
  // post-game coach (src/coach): a recap card after a game session
  const [recap, setRecap] = useState<Recap | null>(null);
  const [recapAsk, setRecapAsk] = useState(0);
  // which game she thinks Tally is playing while watching (reaction profiles, config/game_reactions.json)
  const [screenGame, setScreenGame] = useState<string | null>(null);
  const screenGameRef = useRef<string | null>(null);
  /** Game overlay window while it's open: its timers keep watching/polling going while
   *  the app window sits hidden behind a game (browsers slow hidden windows' timers). */
  const [clockWin, setClockWinState] = useState<Window | null>(null);
  const clockWinRef = useRef<Window | null>(null);
  const setClockWindow = useCallback((w: Window | null) => {
    clockWinRef.current = w;
    setClockWinState(w);
    screenRef.current?.useClock(w);
  }, []);
  const expressedThisTurn = useRef(false);
  const captionRef = useRef("");
  // safety (src/safety): the fixed helpline card after something that sounded like a crisis
  const [crisis, setCrisis] = useState<string | null>(null);
  const crisisRef = useRef<(text: string) => void>(() => {});

  const addLine = (role: ChatLine["role"], text: string, channel: ChatLine["channel"], who?: string) => {
    setLines((l) => [...l.slice(-199), { id: ++lineId, role, text, channel, who }]);
    playBus.emit({ type: "line", role, text });   // clip captions, "Nami, clip that!"
  };
  const logDebug = (msg: string) =>
    setDebug((d) => ({ ...d, log: [...d.log.slice(-49), `${new Date().toLocaleTimeString()} ${msg}`] }));
  const pushError = (message: string) =>
    setDebug((d) => ({ ...d, errors: [...d.errors.slice(-19), { at: Date.now(), message }] }));

  const setPhase = useCallback((p: CallPhase) => {
    setPhaseState(p);
    stage.current?.world.dispatch({ type: "set_phase", phase: p });
  }, [stage]);

  const express = useCallback((e: ExpressionEvent) => {
    const safe = toExpression(e);
    stage.current?.director.express(safe);
    const w = stage.current?.world;
    w?.dispatch({ type: "set_expression", expression: safe.emotion });
    const mood = MOOD_FOR[safe.emotion] ?? safe.emotion;
    if (safe.intensity >= 0.4) w?.dispatch({ type: "set_mood", mood: mood as Mood });
    setDebug((d) => ({ ...d, expression: safe }));
    playBus.emit({ type: "expression", emotion: safe.emotion, intensity: safe.intensity });   // auto-clips
  }, [stage]);

  // restore the saved world (outfit, location, mode...) and save it when it changes.
  // Runs on renders until the stage exists (it's created by App after this hook).
  const worldBound = useRef(false);
  useEffect(() => {
    const w = stage.current?.world;
    if (!w || worldBound.current) return;
    worldBound.current = true;
    api.world().then((saved) => w.dispatch({ type: "load", world: saved })).catch(() => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    w.subscribe((_s, changed) => {
      if (!changed.some((k) => (PERSISTENT_KEYS as readonly string[]).includes(k))) return;
      clearTimeout(timer);
      timer = setTimeout(() => { api.saveWorld(w.persistent()).catch(() => {}); }, 800);
    });
  });

  // initial config + state
  const refreshConfig = useCallback(async () => {
    try {
      const c = await api.config();
      setConfig(c);
      setBackendError(null);
      setDebug((d) => ({ ...d, provider: c.chat_provider, model: c.chat_model }));
      const s = await api.state();
      setCharState(s.state);
    } catch (e) {
      setBackendError((e as Error).message);
    }
  }, []);
  useEffect(() => { void refreshConfig(); }, [refreshConfig]);

  // NAMI plan running low / used up: say so once in the chat (per month and level)
  useEffect(() => {
    const check = () => call<LicenseView>("/api/license").then((v) => {
      const mark = warnMark(v.plan, localStorage.getItem("nami.planWarned"));
      if (!mark) return;
      localStorage.setItem("nami.planWarned", mark);
      addLine("system", planWarning(v.plan)!, "text");
    }).catch(() => { /* no plan or offline */ });
    void check();
    const t = setInterval(check, 30 * 60_000);
    return () => clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // mouth source: realtime audio if in a call, otherwise browser TTS
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    s.mouthSource = (dt) => callRef.current?.lipSync?.sample(dt) ?? speechRef.current.sample(dt);
    s.partnerMouthSource = (dt) => partnerSpeechRef.current.sample(dt);
  });

  // her spot / webcam / walking changes go to the backend so the prompt says what's true
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    s.onScene = (u) => { api.scene(u).catch(() => {}); };
    if (!roomReported.current) {
      roomReported.current = true;
      // her pet and this room's decorations come back from last time
      s.setPet(savedPet());
      s.onDecorSave = (room, items) => { api.saveDecor(room, items).catch((e) => pushError(`couldn't save decorations: ${(e as Error).message}`)); };
      api.decor().then((r) => s.setDecorLayouts(r.rooms)).catch(() => {});
      s.reportRoom();
    }
  });

  /** Perform a validated room action, then report the real result (Nami only learns it from there). */
  const runAction = useCallback(async (a: SceneAction, hint?: string) => {
    const s = stage.current;
    if (!s || a.type === "none") return { ok: false, detail: "nothing to do" };
    if (a.type === "play" && a.target === "console") { // emulator game: Nami at the controller
      setGame("console");
      let res: { ok: boolean; detail: string };
      try {
        const v = await api.gamerStart({ text: hint });
        setGamer(v.agent);
        res = { ok: true, detail: `starting ${v.agent.game?.title ?? "the game"} in the emulator; you're at the controller` };
      } catch (e) {
        res = { ok: false, detail: `couldn't start: ${(e as Error).message}. The Play panel is open for Tally to set it up` };
      }
      api.scene({ event: { type: "play", target: a.target, ok: res.ok, detail: res.detail } }).catch(() => {});
      return res;
    }
    if (a.type === "play" && a.target === "minecraft") { // she joins Tally's Minecraft world
      setGame("minecraft");
      let res: { ok: boolean; detail: string };
      const saved = loadMcSettings();
      try {
        const cur = await api.mc();
        const lt = saved.game === "luanti";
        const gameName = lt ? "Luanti" : "Minecraft";
        if (cur.phase === "playing") res = { ok: true, detail: `you're already in Tally's ${cur.settings.game === "luanti" ? "Luanti" : "Minecraft"} world` };
        else if ((!lt && !cur.installed) || (lt && !cur.luanti?.linked) || !saved.owner) res = { ok: false, detail: `the ${gameName} panel is open; Tally needs to finish setup${lt ? ", open their Luanti world" : ""} and press 'Let Nami join'` };
        else { await api.mcConnect(saved); res = { ok: true, detail: lt ? `joining Tally's Luanti world as ${saved.username}; you'll say hi in game when you're in` : `joining ${saved.host}:${saved.port} as ${saved.username}; you'll say hi in game when you're in` }; }
      } catch (e) {
        res = { ok: false, detail: `couldn't join: ${(e as Error).message}. The Minecraft panel is open for Tally` };
      }
      api.scene({ event: { type: "play", target: a.target, ok: res.ok, detail: res.detail } }).catch(() => {});
      return res;
    }
    if (a.type === "play") { // games open in the UI; she plays through the game's own AI
      setGame(a.target);
      s.setShot("face");
      const res = { ok: true, detail: "Neon Rally is open on screen; waiting for Tally to press start" };
      api.scene({ event: { type: "play", target: a.target, ok: true, detail: res.detail } }).catch(() => {});
      return res;
    }
    logDebug(`action ${a.type} ${a.target}`);
    const res = await s.perform(a).catch((e) => ({ ok: false, detail: String(e) }));
    api.scene({ event: { type: a.type, target: a.target, ok: res.ok, detail: res.detail } }).catch(() => {});
    logDebug(`action ${a.type} ${a.target}: ${res.ok ? "done" : "failed"} ${res.detail}`);
    return res;
  }, [stage]);

  /** Voice-call tool call -> validated action -> result back to the model. */
  const onToolCall = useCallback(async (callId: string, name: string, args: Record<string, unknown>) => {
    const call = callRef.current;
    if (name === "minecraft") {   // her in-game self picks the move and types her line in game chat
      try {
        const r = await api.mcTalk(String(args.request ?? "").slice(0, 500));
        call?.sendToolResult(callId, { ok: true, in_game_line: r.line, started: r.action ?? "nothing",
          note: "the result of the move arrives later; don't claim it's done yet" });
      } catch (e) { call?.sendToolResult(callId, { ok: false, detail: (e as Error).message }); }
      return;
    }
    const raw: SceneAction = name === "walk_to" ? { type: "walk_to", target: String(args.place ?? "") }
      : name === "camera" ? { type: "camera", target: String(args.target ?? "") }
      : name === "tour" ? { type: "tour", target: "none" }
      : name === "play_game" ? { type: "play", target: String(args.game ?? "") }
      : name === "sit" ? { type: "sit", target: String(args.seat ?? "") }
      : name === "stand_up" ? { type: "stand", target: "none" }
      : name === "move" ? { type: "move", target: String(args.move ?? "") }
      : name === "pet_pet" ? { type: "pet", target: "none" } : { type: "none", target: "none" };
    const { action } = await api.validateAction(raw).catch(() => ({ action: null }));
    if (!action) { call?.sendToolResult(callId, { ok: false, detail: `can't ${name} ${JSON.stringify(args)}` }); return; }
    if (action.type === "tour") {
      // long: confirm the start now, report the end as a note
      call?.sendToolResult(callId, { ok: true, status: "tour started; you'll be told when it's finished" });
      const res = await runAction(action);
      callRef.current?.sendSystemNote(`[app] tour ${res.ok ? "finished" : "stopped"}: ${res.detail}`);
      return;
    }
    const res = await runAction(action);
    callRef.current?.sendToolResult(callId, res);
  }, [runAction]);

  const onAction = useCallback((a: RtAction) => {
    switch (a.kind) {
      case "connected":
        setStatus("live");
        setCallStart(Date.now());
        logDebug("realtime session live");
        addLine("system", "Voice call with Nami. She's an AI, not a real person.", "voice");
        break;
      case "phase":
        setPhase(a.phase);
        if (a.phase === "thinking" || a.phase === "listening") {
          if (a.phase === "thinking") { expressedThisTurn.current = false; captionRef.current = ""; }
        }
        break;
      case "interrupted":
        setDebug((d) => ({ ...d, interruptions: d.interruptions + 1 }));
        captionRef.current = "";
        setCaption("");
        logDebug("user interrupted Nami");
        break;
      case "latency":
        setDebug((d) => ({ ...d, latencies: [...d.latencies.slice(-29), a.ms] }));
        break;
      case "userTranscript":
        addLine("user", a.text, "voice");
        if (gamerRef.current?.status === "asking") void api.gamerAnswer(a.text).then(setGamer).catch(() => {});
        api.turn(sessionRef.current, "user", a.text, "voice").then((r) => {
          if (r.crisis && r.reply) { crisisRef.current(r.reply); return; }
          // "remind me at 6 to ..." said out loud: the app set it; let her confirm it
          if (r.reminder) callRef.current?.sendSystemNote(`[app] Reminder set for Tally: "${r.reminder.text}" at ${r.reminder.due_local}${r.reminder.repeat === "daily" ? " (every day)" : ""}. Confirm it briefly.`);
        }).catch(() => {});
        break;
      case "assistantDelta": {
        captionRef.current += a.delta;
        setCaption(captionRef.current);
        // React to the first sentence instead of waiting for the full reply.
        if (!expressedThisTurn.current && /[.!?…]\s*$/.test(captionRef.current)) {
          expressedThisTurn.current = true;
          api.expression(captionRef.current).then((r) => express(r.expression)).catch(() => {});
        }
        break;
      }
      case "assistantDone":
        addLine("assistant", a.text, "voice");
        captionRef.current = "";
        setTimeout(() => setCaption(""), 1500);
        api.turn(sessionRef.current, "assistant", a.text, "voice").then((r) => {
          if (!expressedThisTurn.current) express(r.expression);
          expressedThisTurn.current = true;
          setCharState(r.state);
        }).catch(() => {});
        break;
      case "toolCall":
        void onToolCall(a.callId, a.name, a.args);
        break;
      case "usage": {
        const u = a.usage as { input_tokens?: number; output_tokens?: number };
        setDebug((d) => ({ ...d, tokensIn: d.tokensIn + (u.input_tokens ?? 0), tokensOut: d.tokensOut + (u.output_tokens ?? 0) }));
        const model = callRef.current?.model ?? "";
        api.usage(sessionRef.current, model, a.usage).then((r) => {
          if (r.session_cost_usd != null) setDebug((d) => ({ ...d, sessionCost: r.session_cost_usd! }));
        }).catch(() => {});
        break;
      }
      case "error":
        pushError(a.message);
        logDebug(`error: ${a.message}`);
        if (/Connection (failed|disconnected)/.test(a.message)) {
          addLine("system", "Call dropped. Hit call to reconnect.", "voice");
          endCall();
        }
        break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [express, setPhase, onToolCall]);

  const startFreeCall = useCallback(async () => {
    sessionRef.current = newSessionId();
    setStatus("connecting");
    setPhase("connecting");
    setDebug((d) => ({ ...d, latencies: [], tokensIn: 0, tokensOut: 0, sessionCost: 0, interruptions: 0 }));
    const call = new FreeCall({
      inputDeviceId: devices.input,
      isNamiTalking: () => speechRef.current.speaking || partnerSpeechRef.current.speaking,
      onBargeIn: () => {
        speechRef.current.cancel();
        partnerSpeechRef.current.cancel();
        setDebug((d) => ({ ...d, interruptions: d.interruptions + 1 }));
        logDebug("user interrupted Nami");
      },
      onListening: (on) => { if (on) setPhase("listening"); },
      onHeard: () => setPhase("thinking"),
      onUtterance: (t) => { void sendTextRef.current(t, "voice"); },
      onLog: logDebug,
      onError: (m) => { pushError(m); logDebug(m); setPhase("listening"); },
    });
    freeRef.current = call;
    try {
      await call.start();
      call.setMuted(muted);
      setStatus("live");
      setCallStart(Date.now());
      setPhase("listening");
      addLine("system", "Voice call with Nami. She's an AI, not a real person.", "voice");
    } catch (e) {
      call.stop();
      freeRef.current = null;
      const msg = e instanceof DOMException && e.name === "NotAllowedError"
        ? "Microphone permission was denied." : (e as Error).message;
      pushError(msg);
      addLine("system", `Couldn't start the call: ${msg}`, "voice");
      setStatus("error");
      setPhase("idle");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices, muted, setPhase]);

  const startCall = useCallback(async () => {
    if (callRef.current || freeRef.current) return;
    speechRef.current.cancel();
    if (callVia(config) === "free") return startFreeCall();
    sessionRef.current = newSessionId();
    setStatus("connecting");
    setPhase("connecting");
    setDebug((d) => ({ ...d, provider: "openai-realtime", latencies: [], tokensIn: 0, tokensOut: 0, sessionCost: 0, interruptions: 0 }));
    let warned = false;
    const call = new RealtimeCall({
      sessionId: sessionRef.current,
      inputDeviceId: devices.input,
      outputDeviceId: devices.output,
      onAction,
      onLog: logDebug,
      onPlanTick: (t) => {
        const step = planTickStep(t, warned);
        if (step === "goodbye") {
          warned = true;
          call.sendSystemNote(GOODBYE_NOTE);
          addLine("system", "About a minute of plan voice time left.", "voice");
        } else if (step === "end") {
          addLine("system", ENDED_LINE, "voice");
          endCallRef.current();
        }
      },
    });
    callRef.current = call;
    try {
      await call.start();
      setDebug((d) => ({ ...d, model: call.model }));
      call.setMuted(muted);
    } catch (e) {
      call.stop();
      callRef.current = null;
      if (e instanceof ApiError && isAllowanceCode(e.code) && config?.free_voice_available) {
        // the plan's voice time is used up: the free call (local speech + text brain) takes over
        addLine("system", `${e.message.replace(/^nami-cloud: /, "")}. Switching to the free voice call.`, "voice");
        return startFreeCall();
      }
      const msg = e instanceof DOMException && e.name === "NotAllowedError"
        ? "Microphone permission was denied."
        : e instanceof ApiError ? e.message : (e as Error).message;
      pushError(msg);
      addLine("system", `Couldn't start the call: ${msg}`, "voice");
      setStatus("error");
      setPhase("idle");
    }
  }, [devices, muted, onAction, setPhase, config, startFreeCall]);

  const endCall = useCallback(() => {
    callRef.current?.stop();
    callRef.current = null;
    freeRef.current?.stop();
    freeRef.current = null;
    speechRef.current.cancel();
    setStatus("idle");
    setCallStart(null);
    setCaption("");
    setPhase("idle");
    stage.current?.director.express({ emotion: "happy", intensity: 0.5, gesture: "wave" });
  }, [setPhase, stage]);
  endCallRef.current = endCall;

  useEffect(() => () => { callRef.current?.stop(); freeRef.current?.stop(); speechRef.current.cancel(); }, []);

  /** Something sounded like a crisis: stop the call and any game, calm face, show the helplines. */
  crisisRef.current = (text: string) => {
    if (callRef.current || freeRef.current) {
      callRef.current?.stop(); callRef.current = null;
      freeRef.current?.stop(); freeRef.current = null;
      setStatus("idle"); setCallStart(null);
    }
    speechRef.current.cancel();
    partnerSpeechRef.current.cancel();
    setCaption("");
    setPhase("idle");
    setGame((g) => (g === "rally" ? null : g));
    addLine("system", text, "text");
    stage.current?.director.express({ emotion: "concerned", intensity: 0.35, gesture: "none" });
    setCrisis(text);
  };

  const interrupt = useCallback(() => {
    callRef.current?.interrupt();
    if (speechRef.current.speaking || partnerSpeechRef.current.speaking) {
      speechRef.current.cancel(); partnerSpeechRef.current.cancel(); setPhase("idle");
    }
  }, [setPhase]);

  const setMuted = useCallback((m: boolean) => {
    setMutedState(m);
    callRef.current?.setMuted(m);
    freeRef.current?.setMuted(m);
  }, []);

  /** An action she said she'd do didn't happen: let her say so herself (canned line offline). */
  const ownIt = useCallback(async (what: string, why: string) => {
    let line = "ah wait, I can't actually do that here. my bad";
    try {
      const m = await api.gameMoment({ game: "room", kind: "couldn't do it", detail: `${what.replace("_", " ")} didn't happen: ${why}`, important: true, session_id: sessionRef.current });
      if (m.line) line = m.line;
    } catch { /* offline */ }
    addLine("assistant", line, "text");
    speechRef.current.speak(line, () => setPhase("speaking"), () => setPhase("idle"), sessionRef.current);
  }, [addLine]);

  /** Something changed around her (new outfit, new furniture, new pet): she comments in her own words. */
  const notice = useCallback(async (kind: string, detail: string, fallback: string) => {
    if (callRef.current) { callRef.current.sendSystemNote(`[app] ${kind}: ${detail}. Comment briefly, in character.`); return; }
    let line = fallback;
    try {
      const m = await api.gameMoment({ game: "notice", kind, detail, important: true, session_id: sessionRef.current });
      if (m.line) { line = m.line; if (m.expression) express(m.expression); }
    } catch { /* offline: her canned line */ }
    addLine("assistant", line, "text");
    speechRef.current.speak(line, () => setPhase("speaking"), () => setPhase("idle"), sessionRef.current);
  }, [addLine, express, setPhase]);

  // ---- duo mode: two companions in the room, taking turns --------------------------
  /** Load who's on stage (lead + partner) and their voices; App loads the partner's look. */
  const refreshDuo = useCallback(async () => {
    try { setDuoState(await api.duo()); } catch { setDuoState(null); }
  }, []);
  useEffect(() => { void refreshDuo(); }, [refreshDuo]);
  const setDuo = useCallback(async (partner: string | null) => {
    try { setDuoState(await api.setDuo(partner)); } catch (e) { pushError((e as Error).message); }
  }, []);
  // the partner's voice: their own reply voice (Nami's saved one if she's the partner); higher if it's the same as the lead's
  useEffect(() => {
    const p = duo?.partner;
    if (!p) return;
    const v = partnerSpeechRef.current;
    v.voice = p.voice ?? localStorage.getItem(BUILTIN_VOICE_KEY) ?? speechRef.current.voice;
    v.pitch = partnerPitch(speechRef.current.voice, v.voice);
    v.onError = (m) => { pushError(m); logDebug(m); };
  }, [duo, voice]);
  useEffect(() => { void partnerSpeechRef.current.setOutput(devices.output); }, [devices.output]);

  /** Show both lines, then speak them one after the other, each with their own face, voice and mouth. */
  const playDuo = (r: ChatReply, channel: ChatLine["channel"], rest: () => void) => {
    const d = r.duo!;
    const s = stage.current;
    const turns = d.order.map((role) => ({ role, line: d[role]! })).filter((x) => x.line);
    for (const x of turns) addLine("assistant", x.line.reply, channel, x.line.name);
    if (d.lead) express(d.lead.expression);
    const next = (i: number) => {
      if (i >= turns.length) { if (s) { s.talker = null; s.setPartnerPhase("idle"); } rest(); return; }
      const { role, line } = turns[i];
      const voice = role === "lead" ? speechRef.current : partnerSpeechRef.current;
      if (role === "partner") s?.partnerExpress(toExpression(line.expression));
      voice.speak(line.reply, () => {
        if (s) s.talker = role;
        if (role === "lead") setPhase("speaking"); else { s?.setPartnerPhase("speaking"); setPhase("idle"); }
      }, () => {
        if (role === "partner") s?.setPartnerPhase("idle");
        next(i + 1);
      }, sessionRef.current);
    };
    next(0);
  };

  const sendText = useCallback(async (text: string, channel: "text" | "voice" = "text") => {
    const t = text.trim();
    if (!t) return;
    const rest = () => setPhase(freeRef.current ? "listening" : "idle");
    addLine("user", t, channel);
    if (gamerRef.current?.status === "asking") {   // answering her question while she plays
      try { setGamer(await api.gamerAnswer(t)); rest(); return; } catch { /* fall through to normal chat */ }
    }
    if (mcRef.current?.phase === "playing" && !(callRef.current && status === "live")) {
      // she's in Minecraft: her in-game self answers (the line arrives through the game feed)
      setPhase("thinking");
      try {
        const r = await api.mcTalk(t);
        if (r.crisis && r.reply) crisisRef.current(r.reply);
      } catch (e) { pushError((e as Error).message); }
      rest();
      return;
    }
    if (callRef.current && status === "live") {
      callRef.current.sendText(t);
      setPhase("thinking");
      expressedThisTurn.current = false;
      api.turn(sessionRef.current, "user", t, "text")
        .then((r) => { if (r.crisis && r.reply) crisisRef.current(r.reply); }).catch(() => {});
      return;
    }
    // Text mode: provider chat + browser voice.
    speechRef.current.cancel();
    partnerSpeechRef.current.cancel();
    setPhase("thinking");
    const started = performance.now();
    try {
      const r = await api.chat(sessionRef.current, t);
      if (r.crisis) {   // fixed helpline text, not her words: no voice, no action, the card stays up
        crisisRef.current(r.reply);
        rest();
        return;
      }
      if (r.duo) playDuo(r, channel, rest);
      else addLine("assistant", r.reply, channel);
      if (r.plan_notice) addLine("system", r.plan_notice, channel);
      if (!r.duo) express(r.expression);
      setCharState(r.state);
      if (r.action && r.action.type !== "none") {
        void runAction(r.action, t).then((res) => {
          if (!res.ok && r.action && r.action.type !== "play") void ownIt(`${r.action.type} ${r.action.target}`, res.detail);
        });
      }
      if (r.refused_action) void ownIt(`${r.refused_action.type} ${r.refused_action.target}`, "this room doesn't have that, or she can't walk here yet");
      setDebug((d) => ({
        ...d, provider: r.provider, model: r.model,
        latencies: [...d.latencies.slice(-29), Math.round(performance.now() - started)],
        tokensIn: d.tokensIn + r.usage.input_tokens, tokensOut: d.tokensOut + r.usage.output_tokens,
        sessionCost: r.session_cost_usd ?? d.sessionCost,
        memoriesUsed: (r.memories_used ?? []).map((m) => m.text),
      }));
      if (!r.duo) {
        speechRef.current.speak(r.reply, () => setPhase("speaking"), rest, sessionRef.current);
        if (!speechRef.current.supported) rest();
      }
    } catch (e) {
      const msg = (e as Error).message;
      pushError(msg);
      addLine("system", `Nami couldn't answer: ${msg}`, "text");
      express({ emotion: "confused", intensity: 0.5, gesture: "head_tilt" });
      rest();
    }
  }, [express, setPhase, status, runAction]);
  sendTextRef.current = sendText;

  // reply voice: saved choice, else the backend's default (Piper), else the browser voice
  useEffect(() => {
    const v = speechRef.current;
    v.onError = (m) => { pushError(m); logDebug(m); };
    if (voice) { v.voice = voice; return; }
    api.ttsVoices().then((r) => {
      const def = r.voices.find((x) => x.id === r.default && x.installed);
      v.voice = def ? def.id : "browser";
    }).catch(() => { v.voice = "browser"; });
  }, [voice]);
  useEffect(() => { void speechRef.current.setOutput(devices.output); }, [devices.output]);

  const setVoice = useCallback((id: string) => {
    localStorage.setItem(VOICE_KEY, id);
    setVoiceState(id);
    speechRef.current.voice = id;
  }, []);

  const previewVoice = useCallback((id: string) => {
    const v = speechRef.current;
    const prev = v.voice;
    v.voice = id;
    v.speak("Hey! It's me, Nami. Is this voice better?", () => setPhase("speaking"), () => setPhase("idle"));
    v.voice = prev;
  }, [setPhase]);

  const switchProvider = useCallback(async (name: string) => {
    try {
      const c = await api.setProvider(name);
      setConfig(c);
      setDebug((d) => ({ ...d, provider: c.chat_provider, model: c.chat_model }));
    } catch (e) { pushError((e as Error).message); }
  }, []);

  /** Claude model or call mode picked in Settings. */
  const setChoices = useCallback(async (body: { anthropic_model?: string; call_mode?: string }) => {
    try {
      const c = await api.setChoices(body);
      setConfig(c);
      setDebug((d) => ({ ...d, provider: c.chat_provider, model: c.chat_model }));
    } catch (e) { pushError((e as Error).message); }
  }, []);

  // ---- games: Nami reacts to what happens; the backend keeps the live score for her prompt
  const onGameReact = useCallback(async (r: Reaction): Promise<string | null> => {
    express({ emotion: r.emotion, intensity: r.intensity, gesture: r.gesture, source: "game" });
    if (!r.moment) return null;              // ordinary point: just her face
    playBus.emit({ type: "moment", game: "rally", kind: r.moment.kind, detail: r.moment.detail, important: r.moment.important });
    if (callRef.current) {                   // in a call she reacts herself, out loud
      callRef.current.sendSystemNote(`[game moment] ${r.moment.kind.replace("_", " ")}: ${r.moment.detail}. React briefly.`);
      return null;
    }
    let line = r.line ?? null;
    try {   // her real brain, with her personality and memories of past matches
      const m = await api.gameMoment({ game: "rally", ...r.moment, session_id: sessionRef.current });
      if (m.line) { line = m.line; if (m.expression) express(m.expression); }
    } catch { /* offline: canned line */ }
    if (line) speechRef.current.speak(line, () => setPhase("speaking"), () => setPhase("idle"), sessionRef.current);
    return line;
  }, [express, setPhase]);
  const onGameScore = useCallback((score: [number, number], difficulty: string) => {
    const playing = `Neon Rally, first to 7: Tally ${score[0]}, you ${score[1]} (you're on ${difficulty})`;
    api.scene({ playing }).catch(() => {});
    callRef.current?.sendSystemNote(`[app] game score: ${playing}`);
  }, []);
  const onGameEnd = useCallback((g: GameSummary) => {
    playBus.emit({ type: "game", game: "rally", result: g.quit ? "finished" : g.winner === "Tally" ? "win" : "loss", seconds: g.seconds ?? 0 });
    const detail = g.quit ? `Tally closed the game at Tally ${g.score[0]} - you ${g.score[1]}`
      : `game over: ${g.winner === "Tally" ? "Tally won" : "you won"} ${Math.max(...g.score)}-${Math.min(...g.score)} (${g.difficulty})`;
    api.scene({ playing: "", event: { type: "play", target: "rally", ok: true, detail } }).catch(() => {});
    callRef.current?.sendSystemNote(`[app] ${detail}`);
    if (!g.quit) {   // she remembers it next time (rematches, rivalry)
      const summary = `Neon Rally, first to 7 on ${g.difficulty}: ${g.winner === "Tally" ? `Tally beat you ${g.score[0]}-${g.score[1]}` : `you beat Tally ${g.score[1]}-${g.score[0]}`}`;
      // outcome (from her side) feeds her mood and your friendship points
      api.gameResult("rally", summary, g.winner === "Tally" ? "nami_lost" : "nami_won")
        .then((r) => { if (r.state) setCharState(r.state); }).catch(() => {});
    }
    addLine("system", g.quit ? "(game closed)" : `🎮 ${g.winner === "Tally" ? "you won" : "Nami won"} ${g.score[0]}–${g.score[1]} on ${g.difficulty}`, "text");
  }, [addLine]);
  // ---- console game: poll what Nami is doing; speak her commentary, show it in chat
  const onGamerEvents = useCallback((events: GamerEvent[]) => {
    for (const e of events) {
      if (e.kind === "say") {
        addLine("assistant", `🎮 ${e.text}`, "text");
        if (callRef.current) callRef.current.sendSystemNote(`[game] you (at the controller) just said: ${e.text}`);
        else speechRef.current.speak(e.text, () => setPhase("speaking"), () => setPhase("idle"), sessionRef.current);
        void api.expression(e.text).then((r) => express(r.expression)).catch(() => {});
      } else if (e.kind === "ask") {   // she's stuck and wants Tally's help
        addLine("assistant", `🎮❓ ${e.text}`, "text");
        express({ emotion: "confused", intensity: 0.6, gesture: "head_tilt" });
        if (callRef.current) callRef.current.sendSystemNote(`[game] you're stuck and paused the game. Ask Tally out loud: ${e.text}`);
        else speechRef.current.speak(e.text, () => setPhase("speaking"), () => setPhase("idle"), sessionRef.current);
      } else if (e.kind === "error") {
        addLine("system", `🎮 ${e.text}`, "text");
        express({ emotion: "confused", intensity: 0.5, gesture: "head_tilt" });
      }
    }
  }, [addLine, express]);
  const active = gamer && ["launching", "running", "paused", "asking"].includes(gamer.status);
  useEffect(() => {
    if (game !== "console" && !active) return;
    let stop = false;
    const tick = async () => {
      try {
        const st = await api.gamerStatus(gamerSince.current);
        if (stop) return;
        // first poll after opening: don't replay old commentary
        if (st.events.length) {
          if (gamerPrimed.current) onGamerEvents(st.events);
          gamerSince.current = st.events[st.events.length - 1].id;
        }
        gamerPrimed.current = true;
        setGamer(st);
      } catch { /* backend restarting; try again */ }
    };
    void tick();
    const clock = clockWin ?? window;
    const id = clock.setInterval(tick, 1000);
    return () => { stop = true; try { clock.clearInterval(id); } catch { /* overlay closed */ } };
  }, [game, active, onGamerEvents, clockWin]);

  // ---- Minecraft: keep her feed, speak her lines, show her face
  const setMcView = useCallback((v: McView) => {
    setMcViewState((prev) => {
      const seen = new Set((prev?.events ?? []).map((e) => e.id));
      const events = [...(prev?.events ?? []), ...v.events.filter((e) => !seen.has(e.id))].slice(-80);
      return { ...v, events };
    });
    const fresh = v.events.filter((e) => e.id > mcSince.current);
    if (fresh.length) mcSince.current = fresh[fresh.length - 1].id;
    if (!mcPrimed.current) { mcPrimed.current = true; return; }   // don't replay old lines on open
    for (const e of fresh) {
      if (e.kind === "info") {               // "death: killed by a zombie", "found: picked up diamond!"
        const m = /^(\w+): (.+)$/.exec(e.text);
        if (m) playBus.emit({ type: "moment", game: "minecraft", kind: m[1], detail: m[2] });
      }
      if (e.kind !== "say") continue;
      addLine("assistant", `⛏ ${e.text}`, "text");
      if (e.expression) express(e.expression);
      if (callRef.current) callRef.current.sendSystemNote(`[minecraft] you just said in game chat: ${e.text}. Say it out loud, briefly.`);
      else speechRef.current.speak(e.text, () => setPhase("speaking"), () => setPhase(freeRef.current ? "listening" : "idle"), sessionRef.current);
    }
  }, [express, setPhase]);
  const mcLive = mcView && ["starting", "connecting", "playing"].includes(mcView.phase);
  useEffect(() => {
    if (game !== "minecraft" && !mcLive) return;
    let stop = false;
    const tick = async () => {
      try { const v = await api.mc(mcSince.current); if (!stop) setMcView(v); } catch { /* backend restarting */ }
    };
    void tick();
    const clock = clockWin ?? window;   // the game overlay's timers keep running behind a game
    const id = clock.setInterval(tick, 800);
    return () => { stop = true; try { clock.clearInterval(id); } catch { /* overlay closed */ } };
  }, [game, mcLive, setMcView, clockWin]);

  // ---- screen watching: Tally shares a window/screen; Nami watches along and reacts
  const stopScreen = useCallback((why?: string) => {
    const wasGame = sharingRef.current === "game";
    screenRef.current?.stop();          // stops the capture at once: no more frames go out
    screenRef.current = null;
    setSharing(false); sharingRef.current = false;
    setScreenGame(null); screenGameRef.current = null;
    // post-game coach: once the backend has stopped, ask for the recap (it says "too short" etc. if none)
    api.screenStop().then(() => { if (wasGame) setRecapAsk((n) => n + 1); }).catch(() => {});
    if (why) addLine("system", `🖥 ${why}`, "text");
    callRef.current?.sendSystemNote("[app] Tally stopped sharing their screen.");
  }, []);
  const onScreenFrame = useCallback(async (image: string) => {
    try {
      const r = await api.screenLook(image, sessionRef.current);
      const title = r.game_title ?? null;
      if (title !== screenGameRef.current && screenRef.current?.active) {
        screenGameRef.current = title;
        setScreenGame(title);
        if (title && r.game === "auto") addLine("system", `🎮 Nami thinks you're playing ${title}. Change it with the 🎮 menu at the top.`, "text");
      }
      if (r.skipped || !r.speak || !r.line || !screenRef.current?.active) return;
      if (callRef.current) {
        callRef.current.sendSystemNote(`[screen] On Tally's shared screen now: ${r.seen ?? "?"}. React briefly out loud, e.g. "${r.line}"`);
        return;
      }
      addLine("assistant", `🖥 ${r.line}`, "text");
      if (r.expression) express(r.expression);
      speechRef.current.speak(r.line, () => setPhase("speaking"), () => setPhase("idle"), sessionRef.current);
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 409 || err.status === 429 || err.status === 426) stopScreen(err.message);
      else { pushError(err.message); logDebug(`screen: ${err.message}`); }
    }
  }, [express, setPhase, stopScreen]);
  const startScreen = useCallback(async (mode: "game" | "watch" = "game") => {
    if (screenRef.current) return;
    // the picker must open straight from the click (browsers need a fresh user gesture);
    // no frame is sent until the backend has said yes below
    const share = new ScreenShare(onScreenFrame, () => stopScreen("screen sharing ended"), {
      mode, onBlack: () => addLine("system", "🖥 The shared picture is black. Netflix, Disney+ and other protected services block screen capture, so Nami can't see them. YouTube and most sites work.", "text"),
    });
    try {
      await share.start();
    } catch { return; }                 // Tally closed the picker: nothing was shared
    try {
      // needs a vision key (NVIDIA or OpenAI); a remembered game that no longer exists falls back to auto
      const st = await api.screenStart(mode, mode === "game" ? savedScreenGame() : undefined)
        .catch((e: Error) => { if (!/unknown game/.test(e.message)) throw e; forgetScreenGame(); return api.screenStart(mode, "auto"); });
      screenGameRef.current = st.game_title ?? null;
      setScreenGame(st.game_title ?? null);
    } catch (e) { share.stop(); addLine("system", `🖥 ${(e as Error).message}`, "text"); return; }
    screenRef.current = share;
    share.useClock(clockWinRef.current);
    share.begin();
    setSharing(mode); sharingRef.current = mode;
    addLine("system", mode === "watch" ? "🍿 Watch party on: Nami watches and listens along. Press 🖥 (or Stop sharing) to stop."
      : "🖥 Nami is watching your screen. Press 🖥 again (or Stop sharing) to stop.", "text");
    callRef.current?.sendSystemNote("[app] Tally started sharing their screen with you; you'll get notes about what's on it.");
  }, [onScreenFrame, stopScreen]);
  useEffect(() => () => { screenRef.current?.stop(); }, []);

  /** Nami says something herself (reminders, study buddy): chat line, face, and her reply voice. */
  const say = useCallback((text: string, e?: ExpressionEvent) => {
    addLine("assistant", text, "text");
    if (e) express(e);
    if (callRef.current && status === "live") {   // in a realtime call she says it in her own words
      callRef.current.sendSystemNote(`[app] Say this to Tally now, briefly, in your own words: "${text}"`);
      return;
    }
    speechRef.current.speak(text, () => setPhase("speaking"), () => setPhase(freeRef.current ? "listening" : "idle"), sessionRef.current);
  }, [express, setPhase, status]);

  useEffect(() => {
    if (!recapAsk) return;
    let gone = false;
    coachApi.recap(sessionRef.current).then((r) => {
      if (gone || !r.recap) return;
      setRecap(r.recap);
      addLine("system", recapText(r.recap), "text");
      say(r.recap.line, r.expression);
    }).catch((e: Error) => logDebug(`coach: ${e.message}`));
    return () => { gone = true; };
  }, [recapAsk]);   // eslint-disable-line react-hooks/exhaustive-deps

  const closeGame = useCallback(() => {
    // the console game keeps going with the panel closed (stop it from the panel)
    setGame((g) => { if (g === "rally") api.scene({ playing: "" }).catch(() => {}); return null; });
  }, []);

  // ---- "Hey Nami" wake word (opt-in; the backend listens, see voice/wake.ts) ----
  const [wake, setWakeState] = useState<WakeStatus | null>(null);
  const wakeChime = useRef<Chime | null>(null);
  const onWakeRef = useRef<() => void>(() => {});
  onWakeRef.current = () => {
    if (onWakeAction({ inCall: !!(callRef.current || freeRef.current), connecting: status === "connecting" }) === "ignore") return;
    logDebug("wake word heard: starting a call");
    try { (wakeChime.current ??= new Chime()).ding([784, 1175], 0.12, 0.18); } catch { /* no audio */ }
    stage.current?.director.lookAtYou(2);
    stage.current?.director.express({ emotion: "happy", intensity: 0.5, gesture: "none" });
    void startCall();
  };
  useEffect(() => {
    api.wake().then(setWakeState).catch(() => {});
    const ws = new WakeStream((e) => {
      if (e.type === "wake") onWakeRef.current();
      else {
        const { type: _t, ...rest } = e;   // first event is the full status, later ones only "listening"
        setWakeState((w) => ("enabled" in rest ? { ...(w ?? {}), ...rest } as WakeStatus : w ? { ...w, ...rest } : w));
      }
    });
    ws.open();
    return () => ws.close();
  }, []);
  const setWake = useCallback(async (s: { enabled?: boolean; sensitivity?: number }) => {
    const r = await api.setWake(s);
    setWakeState(r);
    return r;
  }, []);
  // pause the listener while she talks and during calls, so she never wakes herself up
  const pauses = wakePauses(phase, status);
  useEffect(() => {
    if (wake?.enabled) api.wakePause("speaking", pauses.speaking).catch(() => {});
  }, [pauses.speaking, wake?.enabled]);
  useEffect(() => {
    if (wake?.enabled) api.wakePause("call", pauses.call).catch(() => {});
  }, [pauses.call, wake?.enabled]);
  // watching the shared screen: her eyes go to the game (avatar/gaze.ts)
  useEffect(() => { if (stage.current) stage.current.director.watching = !!sharing; }, [sharing, stage]);

  return {
    wake, setWake, refreshWake: () => api.wake().then(setWakeState).catch(() => {}),
    game, setGame, onGameReact, onGameScore, onGameEnd, closeGame, gamer, setGamer,
    config, backendError, refreshConfig, status, phase, muted, lines, caption, charState, setCharState,
    callStart, debug, devices, setDevices, startCall, endCall, interrupt, setMuted, sendText, switchProvider, setChoices,
    voice: voice || speechRef.current.voice, setVoice, previewVoice,
    sharing, startScreen, stopScreen, screenGame, recap, closeRecap: () => setRecap(null), setScreenGame, setClockWindow, mcView, setMcView, notice,

    duo, setDuo, refreshDuo,
    crisis, closeCrisis: () => setCrisis(null),
    say, runAction, sessionId: sessionRef.current,
    // play-together features (src/play): speak a line in her voice, her face, the shared screen, her voice audio
    express, sayLine: (line: string) => speechRef.current.speak(line, () => setPhase("speaking"), () => setPhase(freeRef.current ? "listening" : "idle"), sessionRef.current),
    screenStream: () => screenRef.current?.mediaStream ?? null, voiceStream: () => speechRef.current.tap(),
    inCallNote: (note: string) => { if (!callRef.current) return false; callRef.current.sendSystemNote(note); return true; },
  };
}
