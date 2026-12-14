import { useEffect, useRef, useState } from "react";
import { BUILTIN_ROOMS } from "../avatar/rooms";
import { roomSpots } from "../avatar/customRoom";
import { placesOf } from "../avatar/locomotion";
import { api, type MemoryRecord, type SpendTotals, type TtsVoice, type TtsVoices, type WakeStatus } from "../lib/api";
import { BRAIN_LABEL, CLAUDE_MODEL_LABEL, callVia, type BackendConfig, type CallPhase, type CharacterState, type Turn } from "../lib/types";
import type { Stage, StageStats } from "../avatar/stage";
import { TIERS, type GraphicsChoice } from "../avatar/perfPolicy";
import { BODY_GESTURES, IDLE_CLIPS } from "../avatar/body";
import type { ChatLine, DebugInfo } from "./useNami";
import { PlanSection } from "./PlanSection";
import { OfflinePanel } from "./OfflinePanel";
import { t } from "../i18n";
import { ago, categoryLabel, KIND_LABEL, MEMORY_CATEGORIES, ORIGIN_LABEL, viewMemories } from "./memoryView";

export function Drawer(props: { title: string; onClose: () => void; children: React.ReactNode; side?: "left" | "right" }) {
  return (
    <aside className={`drawer drawer-${props.side ?? "right"}`} aria-label={props.title}>
      <header>
        <h2>{props.title}</h2>
        <button className="icon-btn small" onClick={props.onClose} aria-label={t("drawer.close")}>✕</button>
      </header>
      <div className="drawer-body">{props.children}</div>
    </aside>
  );
}

export function ChatPanel(props: { lines: ChatLine[]; onSend: (t: string) => void; live: boolean }) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [props.lines]);
  return (
    <div className="chat">
      <div className="chat-log">
        {props.lines.length === 0 && <p className="hint">{t("chat.sayHi")} {props.live ? t("chat.sayHiLive") : t("chat.sayHiText")}</p>}
        {props.lines.map((l) => (
          <div key={l.id} className={`bubble ${l.role}`}>
            {l.who && <b className="who">{l.who}: </b>}{l.text}
            {l.channel === "voice" && l.role !== "system" && <span className="tag">🎙</span>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); props.onSend(text); setText(""); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t("chat.placeholder")} maxLength={4000} />
        <button type="submit" className="pill-btn" disabled={!text.trim()}>{t("chat.send")}</button>
      </form>
    </div>
  );
}

/** Pick the voice Nami reads text-chat replies with; downloads Kokoro/Piper voices on demand. */
export function ReplyVoicePicker(props: { voice: string; onVoice: (id: string) => void; onPreview: (id: string) => void }) {
  const [info, setInfo] = useState<TtsVoices | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.ttsVoices(props.voice).then(setInfo).catch((e) => setError((e as Error).message));
  }, [props.voice]);
  const voices = info?.voices ?? [];
  const current = voices.find((v) => v.id === props.voice);
  const download = async (id: string) => {
    setBusy(id); setError(null);
    try {
      await api.downloadVoice(id);
      props.onVoice(id);
      setInfo(await api.ttsVoices(id));
    } catch (e) { setError((e as Error).message); }
    setBusy(null);
  };
  const group = (engine: TtsVoice["engine"], label: string) => {
    const vs = voices.filter((v) => v.engine === engine);
    return vs.length ? (
      <optgroup label={label}>
        {vs.map((v) => <option key={v.id} value={v.id}>{v.name}{v.installed ? "" : " (download)"}</option>)}
      </optgroup>
    ) : null;
  };
  const own = info?.own_voice;
  return (
    <>
      <h3>{t("settings.replyVoice")}</h3>
      <select value={props.voice} onChange={(e) => {
        const v = voices.find((x) => x.id === e.target.value);
        if (v && !v.installed && v.engine !== "nami") void download(v.id); else props.onVoice(e.target.value);
      }}>
        {!current && props.voice && <option value={props.voice}>{props.voice}</option>}
        {group("nami", "Her own voice")}
        {group("kokoro", "Kokoro (free, runs on this PC)")}
        {group("piper", "Piper (free, runs on this PC)")}
        {group("elevenlabs", "ElevenLabs (paid)")}
        {group("browser", "Built in")}
      </select>
      <button className="pill-btn ghost" disabled={!current?.installed || !!busy} onClick={() => props.onPreview(props.voice)}>{t("settings.testVoice")}</button>
      {busy && <p className="hint">Downloading {busy.replace(/^(piper|kokoro):/, "")} ({busy.startsWith("kokoro:") ? "about 120 MB, once for all Kokoro voices" : "about 60 MB"})…</p>}
      {error && <p className="hint error">{error}</p>}
      {info?.speaking && current?.installed && (
        <p className="hint">Speaking now: <b>{info.speaking.label}</b>{info.speaking.note ? ` (${info.speaking.note})` : ""}.</p>
      )}
      {current && <p className="hint">{current.description} <span className="muted">Licence: {current.license}.</span></p>}
      {props.voice === "nami" && !current?.installed && info && (
        <p className="hint">No free voice on this PC yet: pick a Kokoro or Piper voice once to download it.{!info.kokoro_available && " (Kokoro needs: uv sync --extra kokoro in backend.)"}</p>
      )}
      {own && (
        <p className="hint">Calls: {own.live ? `her own recorded voice` : info?.live_voice_custom ? "a custom voice set in .env" : "OpenAI's preset voice"}.
          {own.set_up && !own.licensed && <> Her recorded voice is set up but not used yet: {own.problems.join("; ")}.</>}</p>
      )}
      {!voices.some((v) => v.engine === "elevenlabs") && <p className="hint">Add <code>ELEVENLABS_API_KEY</code> to <code>.env</code> for ElevenLabs voices.</p>}
    </>
  );
}

const PROVIDER_LABEL = BRAIN_LABEL;
/** Every brain the picker lists; ones without a key show as "add a key". */
const ALL_BRAINS = ["anthropic", "openai", "nvidia", "local"];

export function SettingsPanel(props: {
  config: BackendConfig | null;
  devices: { input?: string; output?: string };
  setDevices: (d: { input?: string; output?: string }) => void;
  onProvider: (p: string) => void;
  /** Claude model / call mode picked (saved by the backend). */
  onChoices: (c: { anthropic_model?: string; call_mode?: string }) => void;
  /** Offline mode changed the brain: reload the config. */
  onRefresh: () => void;
  onVrmFile: (f: File) => void;
  onVrmName: (name: string) => void;
  onProcedural: () => void;
  avatarStatus: string;
  inCall: boolean;
  voice: string;
  onVoice: (id: string) => void;
  onPreviewVoice: (id: string) => void;
  graphics: GraphicsChoice;
  onGraphics: (g: GraphicsChoice) => void;
  stats: StageStats | null;
  room: string;
  onRoom: (name: string) => void;
}) {
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [avatars, setAvatars] = useState<string[]>([]);
  const [rooms, setRooms] = useState<string[]>([]);
  useEffect(() => {
    navigator.mediaDevices?.enumerateDevices().then((ds) => {
      setInputs(ds.filter((d) => d.kind === "audioinput"));
      setOutputs(ds.filter((d) => d.kind === "audiooutput"));
    }).catch(() => {});
    api.avatars().then((r) => setAvatars(r.avatars)).catch(() => {});
    api.rooms().then((r) => setRooms(r.rooms)).catch(() => {});
  }, []);
  const c = props.config;
  return (
    <div className="settings">
      <section>
        <h3>{t("settings.brain")}</h3>
        <select value={c?.chat_provider ?? ""} onChange={(e) => props.onProvider(e.target.value)}>
          {[...ALL_BRAINS, ...(c?.available_providers ?? []).filter((p) => !ALL_BRAINS.includes(p))].map((p) => {
            const ok = (c?.available_providers ?? []).includes(p);
            return <option key={p} value={p} disabled={!ok}>{(PROVIDER_LABEL[p] ?? p) + (ok ? "" : " (add a key first)")}</option>;
          })}
        </select>
        {c?.chat_provider === "anthropic" && (
          <label>Claude model
            <select value={c.anthropic_model ?? c.chat_model} onChange={(e) => props.onChoices({ anthropic_model: e.target.value })}>
              {(c.anthropic_models ?? [c.chat_model]).map((m) => <option key={m} value={m}>{CLAUDE_MODEL_LABEL[m] ?? m}</option>)}
            </select>
          </label>
        )}
        <p className="hint">
          Model: {c?.chat_model}. This brain answers chat, game talk, Minecraft, Discord, the coach and duo mode,
          and looks at your screen and games when it can see (Claude, OpenAI, NVIDIA). Your pick is remembered.
          Paste keys on the welcome screen or in <code>.env</code>.
        </p>
        <h3>{t("settings.offline")}</h3>
        <OfflinePanel onChanged={props.onRefresh} />
        <ReplyVoicePicker voice={props.voice} onVoice={props.onVoice} onPreview={props.onPreviewVoice} />
        <h3>{t("settings.voiceCall")}</h3>
        {c?.realtime_available && c.free_voice_available && (
          <select value={c.call_mode ?? "auto"} onChange={(e) => props.onChoices({ call_mode: e.target.value })}>
            <option value="auto">Auto (live voice if brain is OpenAI)</option>
            <option value="free">Always her brain + reply voice</option>
            <option value="live">OpenAI live voice (costs more)</option>
          </select>
        )}
        <p className="hint">
          {callVia(c) === "live"
            ? <>OpenAI Realtime · <b>{c?.realtime_model}</b> · voice “{c?.realtime_voice}”</>
            : callVia(c) === "free"
              ? <>Your speech is turned into text on this PC (the first call downloads a small speech model), <b>{PROVIDER_LABEL[c?.chat_provider ?? ""] ?? c?.chat_provider}</b> answers and your reply voice above speaks. Talk over her to interrupt.</>
              : <>Needs an AI key in <code>.env</code> (<code>NVIDIA_API_KEY</code> is free). Text chat still works offline.</>}
        </p>
        <p className="hint">
          Keys found in <code>.env</code>: {c?.keys_set
            ? (Object.entries(c.keys_set).filter(([, v]) => v).map(([k]) => k).join(", ") || "none")
            : "restart NAMI to check"}
        </p>
      </section>
      <PlanSection />
      <section>
        <h3>{t("settings.audio")}</h3>
        <label>{t("settings.microphone")}
          <select value={props.devices.input ?? ""} onChange={(e) => props.setDevices({ ...props.devices, input: e.target.value || undefined })}>
            <option value="">{t("settings.systemDefault")}</option>
            {inputs.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
          </select>
        </label>
        <label>{t("settings.speakers")}
          <select value={props.devices.output ?? ""} onChange={(e) => props.setDevices({ ...props.devices, output: e.target.value || undefined })}>
            <option value="">{t("settings.systemDefault")}</option>
            {outputs.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Output ${i + 1}`}</option>)}
          </select>
        </label>
        {props.inCall && <p className="hint">Device changes apply to the next call.</p>}
        {inputs.length > 0 && !inputs[0].label && <p className="hint">Device names appear after you allow the microphone once.</p>}
      </section>
      <section>
        <h3>{t("settings.avatar")}</h3>
        <p className="hint">Current: {props.avatarStatus}</p>
        {avatars.length > 0 && (
          <label>From assets/avatars
            <select defaultValue="" onChange={(e) => e.target.value && props.onVrmName(e.target.value)}>
              <option value="">choose…</option>
              {avatars.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        )}
        <label className="file-btn pill-btn">Load .vrm file…
          <input type="file" accept=".vrm" hidden onChange={(e) => e.target.files?.[0] && props.onVrmFile(e.target.files[0])} />
        </label>
        <button className="pill-btn ghost" onClick={props.onProcedural}>Use built-in placeholder</button>
      </section>
      <section>
        <h3>{t("settings.room")}</h3>
        <select value={props.room} onChange={(e) => props.onRoom(e.target.value)}>
          <option value="neon">Neon bedroom (built in)</option>
          {Object.entries(BUILTIN_ROOMS).map(([id, r]) => <option key={id} value={id}>{r.label} (built in)</option>)}
          {rooms.map((r) => <option key={r} value={r}>{r.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}</option>)}
        </select>
        {placesOf(roomSpots(props.room, "neon")).length < 2 && <p className="hint">She can't walk around in this room yet; webcam face, full body and room shots work.</p>}
        <h3>{t("settings.roomGraphics")}</h3>
        <select value={props.graphics} onChange={(e) => props.onGraphics(e.target.value as GraphicsChoice)}>
          <option value="auto">Auto: picks for your PC and adjusts while you play</option>
          <option value="high">High: soft shadows + neon glow, 60 fps</option>
          <option value="balanced">Balanced: shadows, no glow, 45 fps</option>
          <option value="low">Low: fastest, for weak graphics, 30 fps</option>
          <option value="battery">Battery: lowest, 15 fps when idle</option>
        </select>
        <p className="hint">{props.stats ? `${TIERS[props.stats.tier].label} · ${props.stats.fps} fps right now. ` : ""}{props.stats?.tierReason ? `Why: ${props.stats.tierReason}.` : ""}</p>
      </section>
      <section>
        <h3>{t("settings.personality")}</h3>
        <p className="hint">{c?.personality.name} v{c?.personality.version} ({c?.personality.fingerprint}). Edit the files in <code>nami_core/</code>; she’s separate from the AI model.{c?.routes ? ` Models: chat ${c.routes.chat?.model}, voice ${c.routes.voice?.model}.` : ""}</p>
      </section>
      <SpendPanel />
    </div>
  );
}

export function MemoryPanel(props: { onChange?: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [armed, setArmed] = useState(false);
  const load = () => api.turns().then((r) => setTurns(r.turns)).catch(() => {});
  useEffect(() => { void load(); }, []);
  return (
    <div className="memory">
      <LongTermMemories onForgot={() => { void load(); props.onChange?.(); }} />
      <h3>conversation log</h3>
      <p className="hint">Everything said, stored on this computer only (SQLite).</p>
      <div className="row">
        <a className="pill-btn" href={api.exportUrl()} download="nami-memory.json">export</a>
        <button className={`pill-btn ${armed ? "danger" : "ghost"}`} onClick={async () => {
          if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 3000); return; }
          await api.clearTurns(); setArmed(false); void load(); props.onChange?.();
        }}>{armed ? "tap again to delete all" : "delete all"}</button>
        <button className="pill-btn ghost" onClick={() => void load()}>refresh</button>
      </div>
      <ul className="turns">
        {turns.slice().reverse().map((t) => (
          <li key={t.id}>
            <span className={`who ${t.role}`}>{t.role === "user" ? "you" : "nami"}</span>
            <span className="txt">{t.text}</span>
            <button className="icon-btn small" aria-label="Delete" onClick={async () => { await api.deleteTurn(t.id); void load(); }}>🗑</button>
          </li>
        ))}
        {turns.length === 0 && <li className="hint">Nothing stored.</li>}
      </ul>
    </div>
  );
}

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="bar"><span>{label}</span><div><i style={{ width: `${Math.round(value * 100)}%` }} /></div><b>{value.toFixed(2)}</b></div>
  );
}

export function DebugPanel(props: { debug: DebugInfo; phase: CallPhase; state: CharacterState; stats: StageStats | null; status: string; stage: Stage | null; wake?: WakeStatus | null }) {
  const d = props.debug;
  const avg = d.latencies.length ? Math.round(d.latencies.reduce((a, b) => a + b, 0) / d.latencies.length) : null;
  const last = d.latencies.at(-1);
  return (
    <div className="debug">
      <table><tbody>
        <tr><th>provider</th><td>{d.provider} · {d.model}</td></tr>
        <tr><th>status</th><td>{props.status}</td></tr>
        <tr><th>response latency</th><td>{last != null ? `${last} ms (avg ${avg} ms, n=${d.latencies.length})` : "—"}</td></tr>
        <tr><th>tokens</th><td>{d.tokensIn} in · {d.tokensOut} out</td></tr>
        <tr><th>est. cost</th><td>${d.sessionCost.toFixed(4)} this session</td></tr>
        <tr><th>animation</th><td>{props.phase} · {d.expression ? `${d.expression.emotion} ${d.expression.intensity.toFixed(2)} ${d.expression.gesture} (${d.expression.source})` : "—"}</td></tr>
        <tr><th>interruptions</th><td>{d.interruptions}</td></tr>
        <tr><th>render</th><td>{props.stats ? `${props.stats.fps} fps (cap ${props.stats.cap || "none"}) · px ${props.stats.pixelRatio} · ${props.stats.avatar}` : "—"}</td></tr>
        <tr><th>graphics</th><td>{props.stats ? `${TIERS[props.stats.tier].label} (${props.stats.graphics === "auto" ? "auto" : "manual"}) · ${props.stats.tierReason || "—"} · GPU ${props.stats.gpu || "hidden"}` : "—"}</td></tr>
        <tr><th>wake word</th><td>{!props.wake?.enabled ? "off" : `${props.wake.listening ? "listening" : "paused"} · CPU ${props.wake.cpu_ms_per_s != null ? `${props.wake.cpu_ms_per_s.toFixed(1)} ms per s of audio (measured)` : "not measured yet"} · peak ${props.wake.peak.toFixed(2)} / ${props.wake.threshold.toFixed(2)} · ${props.wake.hits} heard`}</td></tr>
        <tr><th>retrieved memories</th><td>{d.memoriesUsed.length ? d.memoriesUsed.join(" · ") : "none for the last reply"}</td></tr>
      </tbody></table>
      <WorldDebug stage={props.stage} />
      <h3>character state (simulated)</h3>
      {Object.entries(props.state).map(([k, v]) => <Bar key={k} label={k} value={v} />)}
      <h3>errors</h3>
      <ul className="log">{d.errors.length ? d.errors.slice().reverse().map((e, i) => <li key={i}>{new Date(e.at).toLocaleTimeString()} {e.message}</li>) : <li>none</li>}</ul>
      <h3>log</h3>
      <ul className="log">{d.log.slice().reverse().map((l, i) => <li key={i}>{l}</li>)}</ul>
    </div>
  );
}

/** Central state manager view + gesture test buttons (refreshes ~4x a second). */
function WorldDebug({ stage }: { stage: Stage | null }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, []);
  if (!stage) return null;
  const w = stage.world.state;
  const body = stage.director.body;
  const last = stage.world.log.at(-1);
  return (
    <>
      <h3>world state (central manager)</h3>
      <table><tbody>
        <tr><th>doing</th><td>{w.activity} · {w.location} · {w.posture} · outfit {w.outfit}</td></tr>
        <tr><th>mood</th><td>{w.mood} · expression {w.expression} · energy {w.energy.toFixed(2)}</td></tr>
        <tr><th>modes</th><td>{w.conversation_mode} · gaming {w.gaming_mode ? "on" : "off"} · music {w.music_playing ?? "off"} · cat {w.pet_activity}</td></tr>
        <tr><th>layers</th><td>phase {w.phase} · gesture {body.activeGesture ?? "—"} · idle {body.activeIdle ?? "—"} · mouth {stage.debug.mouth ? "3D" : "built-in"}</td></tr>
        <tr><th>last action</th><td>{last ? `${last.action.type} ${last.ok ? "ok" : `rejected: ${last.error}`}` : "—"}</td></tr>
      </tbody></table>
      <div className="gesture-buttons">
        {BODY_GESTURES.map((g) => (
          <button key={g} type="button" onClick={() => stage.world.dispatch({ type: "gesture", gesture: g })}>{g.replace("_", " ")}</button>
        ))}
        {(["nod", "head_tilt", "head_shake", "laugh"] as const).map((g) => (
          <button key={g} type="button" onClick={() => stage.director.playGesture(g)}>{g.replace("_", " ")}</button>
        ))}
        {IDLE_CLIPS.map((g) => (
          <button key={g} type="button" className="idle" onClick={() => stage.director.body.playIdle(g)}>{g.replace("_", " ")}</button>
        ))}
      </div>
    </>
  );
}

/** Long-term memories: see what Nami remembers about you, fix it, pin it, or make her forget. */
function LongTermMemories(props: { onForgot?: () => void }) {
  const [items, setItems] = useState<MemoryRecord[]>([]);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [editing, setEditing] = useState<{ id: string; text: string; category: string; kind: MemoryRecord["kind"] } | null>(null);
  const [forget, setForget] = useState<{ keepPinned: boolean; log: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = () => api.memories().then((r) => setItems(r.memories)).catch(() => {});
  useEffect(() => { void load(); }, []);
  const v = viewMemories(items, query, category);
  const act = async (fn: () => Promise<unknown>) => {
    setErr(null); setNote(null);
    try { await fn(); } catch (e) { setErr((e as Error).message); }
    void load();
  };
  const saveEdit = () => {
    if (!editing || !editing.text.trim()) return;
    const e = editing;
    void act(async () => { await api.patchMemory(e.id, { text: e.text.trim(), category: e.category, kind: e.kind }); setEditing(null); });
  };
  const forgetAll = () => {
    if (!forget) return;
    const f = forget;
    void act(async () => {
      const r = await api.forgetAllMemories({ keep_pinned: f.keepPinned, conversation_log: f.log });
      setForget(null);
      setNote(`She forgot ${r.deleted} ${r.deleted === 1 ? "memory" : "memories"}${f.log ? ` and ${r.turns_deleted} chat lines` : ""}.`);
      props.onForgot?.();
    });
  };

  const row = (m: MemoryRecord) => {
    const locked = m.origin === "core";
    const where = `${categoryLabel(m.category)} · ${ORIGIN_LABEL[m.origin] ?? m.origin}${m.source && m.origin !== "user" ? ` (${m.source})` : ""} · ${ago(m.created_at)}`
      + (m.use_count ? ` · used ${m.use_count}x` : "");
    if (editing?.id === m.id) {
      return (
        <li key={m.id} className="mem editing">
          <form className="mem-edit" onSubmit={(e) => { e.preventDefault(); saveEdit(); }}>
            <textarea value={editing.text} maxLength={1000} rows={2} autoFocus aria-label="Memory text"
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); saveEdit(); } }} />
            <div className="row">
              <select value={editing.category} aria-label="Category" onChange={(e) => setEditing({ ...editing, category: e.target.value })}>
                {MEMORY_CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
              </select>
              <select value={editing.kind} aria-label="Kind" onChange={(e) => setEditing({ ...editing, kind: e.target.value as MemoryRecord["kind"] })}>
                <option value="fact">fact</option><option value="inference">guess</option><option value="joke_or_fiction">joke</option>
              </select>
              <button className="pill-btn" type="submit">save</button>
              <button className="pill-btn ghost" type="button" onClick={() => setEditing(null)}>cancel</button>
            </div>
          </form>
        </li>
      );
    }
    return (
      <li key={m.id} className={`mem ${m.status}${m.pinned ? " pinned" : ""}`}>
        <span className={`kind ${m.kind}`}>{KIND_LABEL[m.kind] ?? m.kind}</span>
        <span className="txt">{m.text}<small className="where">{where}</small></span>
        {m.status === "pending" && <>
          <button className="icon-btn small" aria-label="Approve" title="Yes, she can remember this" onClick={() => act(() => api.patchMemory(m.id, { status: "approved" }))}>✓</button>
          <button className="icon-btn small" aria-label="Reject" title="No, don't remember this" onClick={() => act(() => api.patchMemory(m.id, { status: "rejected" }))}>✕</button>
        </>}
        {locked ? <span className="lock" title="From nami_core/shared_memories.json: edit it there">🔒</span> : <>
          {m.status === "approved" &&
            <button className={`icon-btn small pin${m.pinned ? " on" : ""}`} aria-label={m.pinned ? "Unpin" : "Pin"} aria-pressed={m.pinned}
              title={m.pinned ? "Pinned: she always keeps this in mind. Click to unpin." : "Pin: she always keeps this in mind"}
              onClick={() => act(() => api.patchMemory(m.id, { pinned: !m.pinned }))}>📌</button>}
          <button className="icon-btn small" aria-label="Edit" title="Edit"
            onClick={() => setEditing({ id: m.id, text: m.text, category: m.category, kind: m.kind })}>✎</button>
          <button className="icon-btn small" aria-label="Forget" title="Forget this"
            onClick={() => act(() => api.deleteMemory(m.id))}>🗑</button>
        </>}
      </li>
    );
  };
  const filtering = query.trim() !== "" || category !== "all";
  return (
    <section className="ltm">
      <h3>what nami remembers</h3>
      <p className="hint">Everything here stays on this computer. Only approved memories reach her, and pinned ones are always on her mind. Fix anything she got wrong with ✎.</p>
      {v.pending.length > 0 && <><h4>waiting for your ok ({v.pending.length})</h4><ul className="turns">{v.pending.map(row)}</ul></>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) void act(async () => { await api.addMemory(draft.trim()); setDraft(""); }); }}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="tell her something to remember…" maxLength={1000} />
        <button className="pill-btn" type="submit">add</button>
      </form>
      <div className="row mem-filter">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="search memories…" aria-label="Search memories" />
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter by category">
          <option value="all">all kinds</option>
          {MEMORY_CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
        </select>
      </div>
      {filtering && <p className="hint">{v.shown} of {v.total} shown</p>}
      {err && <p className="hint error">{err}</p>}
      {note && <p className="hint">{note}</p>}
      {v.pinned.length > 0 && <><h4>📌 pinned ({v.pinned.length})</h4><ul className="turns">{v.pinned.map(row)}</ul></>}
      <ul className="turns">
        {v.rest.map(row)}
        {v.rest.length === 0 && v.pinned.length === 0 && <li className="hint">{filtering ? "Nothing matches." : "She hasn't saved anything about you yet."}</li>}
      </ul>
      {v.core.length > 0 && <details className="core-mems"><summary>from your core file ({v.core.length})</summary><ul className="turns">{v.core.map(row)}</ul></details>}
      {!forget ? (
        <button className="pill-btn ghost danger-text" onClick={() => setForget({ keepPinned: false, log: false })}>forget everything…</button>
      ) : (
        <div className="forget-confirm" role="alertdialog" aria-label="Forget everything">
          <p><b>Make Nami forget everything she remembers about you?</b> This can’t be undone. Memories from your core file stay (edit <code>nami_core/shared_memories.json</code> for those).</p>
          <label><input type="checkbox" checked={forget.keepPinned} onChange={(e) => setForget({ ...forget, keepPinned: e.target.checked })} /> keep pinned memories</label>
          <label><input type="checkbox" checked={forget.log} onChange={(e) => setForget({ ...forget, log: e.target.checked })} /> also delete the conversation log</label>
          <div className="row">
            <button className="pill-btn danger" onClick={forgetAll}>yes, forget</button>
            <button className="pill-btn ghost" onClick={() => setForget(null)} autoFocus>cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Estimated spend vs limits; editing a limit saves it on this computer. */
export function SpendPanel() {
  const [t, setT] = useState<SpendTotals | null>(null);
  const [daily, setDaily] = useState("");
  const [monthly, setMonthly] = useState("");
  useEffect(() => {
    api.spend().then((r) => { setT(r); setDaily(r.daily_limit_usd?.toString() ?? ""); setMonthly(r.monthly_limit_usd?.toString() ?? ""); }).catch(() => {});
  }, []);
  if (!t) return null;
  const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Number(v)));
  return (
    <section className="spend">
      <h3>spending (estimated)</h3>
      <p>today <b>${t.today_usd.toFixed(2)}</b> <span className={`st ${t.daily_status}`}>{t.daily_status}</span> · this month <b>${t.month_usd.toFixed(2)}</b> <span className={`st ${t.monthly_status}`}>{t.monthly_status}</span></p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); api.setLimits(num(daily), num(monthly)).then(setT).catch(() => {}); }}>
        <label>daily $<input value={daily} onChange={(e) => setDaily(e.target.value)} inputMode="decimal" size={5} placeholder="none" /></label>
        <label>monthly $<input value={monthly} onChange={(e) => setMonthly(e.target.value)} inputMode="decimal" size={5} placeholder="none" /></label>
        <button className="pill-btn" type="submit">save limits</button>
      </form>
      <p className="hint">When a limit is reached, new calls and paid chat replies are refused until the next day or month. Check your provider's billing page for exact numbers.</p>
    </section>
  );
}
