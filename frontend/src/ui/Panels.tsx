import { useEffect, useRef, useState } from "react";
import { BUILTIN_ROOMS } from "../avatar/rooms";
import { roomSpots } from "../avatar/customRoom";
import { placesOf } from "../avatar/locomotion";
import { api, type MemoryRecord, type SpendTotals, type TtsVoice } from "../lib/api";
import type { BackendConfig, CallPhase, CharacterState, Turn } from "../lib/types";
import type { Stage, StageStats } from "../avatar/stage";
import { BODY_GESTURES, IDLE_CLIPS } from "../avatar/body";
import type { ChatLine, DebugInfo } from "./useNami";
import { PlanSection } from "./PlanSection";

export function Drawer(props: { title: string; onClose: () => void; children: React.ReactNode; side?: "left" | "right" }) {
  return (
    <aside className={`drawer drawer-${props.side ?? "right"}`} aria-label={props.title}>
      <header>
        <h2>{props.title}</h2>
        <button className="icon-btn small" onClick={props.onClose} aria-label="Close">✕</button>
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
        {props.lines.length === 0 && <p className="hint">Say hi! {props.live ? "Type here or just talk." : "Type a message, or start a call to talk."}</p>}
        {props.lines.map((l) => (
          <div key={l.id} className={`bubble ${l.role}`}>
            {l.text}
            {l.channel === "voice" && l.role !== "system" && <span className="tag">🎙</span>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); props.onSend(text); setText(""); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="message nami…" maxLength={4000} />
        <button type="submit" className="pill-btn" disabled={!text.trim()}>send</button>
      </form>
    </div>
  );
}

/** Pick the voice Nami reads text-chat replies with; downloads Piper voices on demand. */
function ReplyVoicePicker(props: { voice: string; onVoice: (id: string) => void; onPreview: (id: string) => void }) {
  const [voices, setVoices] = useState<TtsVoice[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.ttsVoices().then((r) => setVoices(r.voices)).catch((e) => setError((e as Error).message)); }, []);
  const current = voices.find((v) => v.id === props.voice);
  const download = async (id: string) => {
    setBusy(id); setError(null);
    try {
      const r = await api.downloadVoice(id);
      setVoices(r.voices);
      props.onVoice(id);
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
  return (
    <>
      <h3>Nami's voice (text chat)</h3>
      <select value={props.voice} onChange={(e) => {
        const v = voices.find((x) => x.id === e.target.value);
        if (v && !v.installed) void download(v.id); else props.onVoice(e.target.value);
      }}>
        {!current && props.voice && <option value={props.voice}>{props.voice}</option>}
        {group("piper", "Piper (free, runs on this PC)")}
        {group("elevenlabs", "ElevenLabs (paid)")}
        {group("browser", "Built in")}
      </select>
      <button className="pill-btn ghost" disabled={!current?.installed || !!busy} onClick={() => props.onPreview(props.voice)}>test voice</button>
      {busy && <p className="hint">Downloading {busy.replace("piper:", "")} (about 60 MB)…</p>}
      {error && <p className="hint error">{error}</p>}
      {current && <p className="hint">{current.description} <span className="muted">Licence: {current.license}.</span></p>}
      {!voices.some((v) => v.engine === "elevenlabs") && <p className="hint">Add <code>ELEVENLABS_API_KEY</code> to <code>.env</code> for ElevenLabs voices.</p>}
    </>
  );
}

export function SettingsPanel(props: {
  config: BackendConfig | null;
  devices: { input?: string; output?: string };
  setDevices: (d: { input?: string; output?: string }) => void;
  onProvider: (p: string) => void;
  onVrmFile: (f: File) => void;
  onVrmName: (name: string) => void;
  onProcedural: () => void;
  avatarStatus: string;
  inCall: boolean;
  voice: string;
  onVoice: (id: string) => void;
  onPreviewVoice: (id: string) => void;
  quality: "high" | "low";
  onQuality: (q: "high" | "low") => void;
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
        <h3>Text chat brain</h3>
        <select value={c?.chat_provider ?? ""} onChange={(e) => props.onProvider(e.target.value)}>
          {(c?.available_providers ?? []).map((p) => <option key={p} value={p}>{p === "mock" ? "offline (no key)" : p}</option>)}
        </select>
        <p className="hint">Model: {c?.chat_model}. Add keys in <code>.env</code> and restart the backend to unlock providers.</p>
        <ReplyVoicePicker voice={props.voice} onVoice={props.onVoice} onPreview={props.onPreviewVoice} />
        <h3>Voice call</h3>
        <p className="hint">
          {c?.realtime_available
            ? <>OpenAI Realtime · <b>{c.realtime_model}</b> · voice “{c.realtime_voice}”</>
            : c?.free_voice_available
              ? <>Free call: your speech is turned into text on this PC (the first call downloads a small speech model), <b>{c.chat_provider}</b> answers and your reply voice above speaks. Talk over her to interrupt.</>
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
        <h3>Audio</h3>
        <label>Microphone
          <select value={props.devices.input ?? ""} onChange={(e) => props.setDevices({ ...props.devices, input: e.target.value || undefined })}>
            <option value="">System default</option>
            {inputs.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
          </select>
        </label>
        <label>Speakers
          <select value={props.devices.output ?? ""} onChange={(e) => props.setDevices({ ...props.devices, output: e.target.value || undefined })}>
            <option value="">System default</option>
            {outputs.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Output ${i + 1}`}</option>)}
          </select>
        </label>
        {props.inCall && <p className="hint">Device changes apply to the next call.</p>}
        {inputs.length > 0 && !inputs[0].label && <p className="hint">Device names appear after you allow the microphone once.</p>}
      </section>
      <section>
        <h3>Avatar</h3>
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
        <h3>Room</h3>
        <select value={props.room} onChange={(e) => props.onRoom(e.target.value)}>
          <option value="neon">Neon bedroom (built in)</option>
          {Object.entries(BUILTIN_ROOMS).map(([id, r]) => <option key={id} value={id}>{r.label} (built in)</option>)}
          {rooms.map((r) => <option key={r} value={r}>{r.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}</option>)}
        </select>
        {placesOf(roomSpots(props.room, "neon")).length < 2 && <p className="hint">She can't walk around in this room yet; webcam face, full body and room shots work.</p>}
        <h3>Room graphics</h3>
        <select value={props.quality} onChange={(e) => props.onQuality(e.target.value as "high" | "low")}>
          <option value="high">High: soft shadows + neon glow</option>
          <option value="low">Low: fastest, for weak graphics</option>
        </select>
        <p className="hint">{props.stats ? `${props.stats.fps} fps right now.` : ""}{props.stats?.autoLowered ? " Switched to Low automatically because High was too slow." : ""}</p>
      </section>
      <section>
        <h3>Personality</h3>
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
      <LongTermMemories />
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

export function DebugPanel(props: { debug: DebugInfo; phase: CallPhase; state: CharacterState; stats: StageStats | null; status: string; stage: Stage | null }) {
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
        <tr><th>render</th><td>{props.stats ? `${props.stats.fps} fps · px ${props.stats.pixelRatio} · ${props.stats.avatar}` : "—"}</td></tr>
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

const KIND_LABEL: Record<string, string> = { fact: "fact", inference: "guess", joke_or_fiction: "joke" };

/** Long-term memories: what Nami may use. Pending ones need your OK first. */
function LongTermMemories() {
  const [items, setItems] = useState<MemoryRecord[]>([]);
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const load = () => api.memories().then((r) => setItems(r.memories.filter((m) => m.status !== "rejected"))).catch(() => {});
  useEffect(() => { void load(); }, []);
  const pending = items.filter((m) => m.status === "pending");
  const approved = items.filter((m) => m.status === "approved");
  const act = async (fn: () => Promise<unknown>) => { setErr(null); try { await fn(); } catch (e) { setErr((e as Error).message); } void load(); };
  const row = (m: MemoryRecord) => (
    <li key={m.id} className={`mem ${m.status}`}>
      <span className={`kind ${m.kind}`}>{KIND_LABEL[m.kind] ?? m.kind}</span>
      <span className="txt" title={`${m.category} · from ${m.origin}${m.source ? ` (${m.source})` : ""} · used ${m.use_count}x`}>{m.text}</span>
      {m.status === "pending" && <>
        <button className="icon-btn small" aria-label="Approve" onClick={() => act(() => api.patchMemory(m.id, { status: "approved" }))}>✓</button>
        <button className="icon-btn small" aria-label="Reject" onClick={() => act(() => api.patchMemory(m.id, { status: "rejected" }))}>✕</button>
      </>}
      {m.origin !== "core" && m.status === "approved" &&
        <button className="icon-btn small" aria-label="Forget" onClick={() => act(() => api.deleteMemory(m.id))}>🗑</button>}
    </li>
  );
  return (
    <section className="ltm">
      <h3>what nami remembers</h3>
      <p className="hint">Only approved memories reach her. Hover a memory to see where it came from. Shared memories from your core file are edited in <code>nami_core/shared_memories.json</code>.</p>
      {pending.length > 0 && <><h4>waiting for your ok ({pending.length})</h4><ul className="turns">{pending.map(row)}</ul></>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) void act(async () => { await api.addMemory(draft.trim()); setDraft(""); }); }}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="tell her something to remember…" maxLength={1000} />
        <button className="pill-btn" type="submit">add</button>
      </form>
      {err && <p className="hint error">{err}</p>}
      <ul className="turns">{approved.slice().reverse().map(row)}</ul>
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
