import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import type { BackendConfig, CallPhase, CharacterState, Turn } from "../lib/types";
import type { Stage, StageStats } from "../avatar/stage";
import { BODY_GESTURES, IDLE_CLIPS } from "../avatar/body";
import type { ChatLine, DebugInfo } from "./useNami";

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
}) {
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [avatars, setAvatars] = useState<string[]>([]);
  useEffect(() => {
    navigator.mediaDevices?.enumerateDevices().then((ds) => {
      setInputs(ds.filter((d) => d.kind === "audioinput"));
      setOutputs(ds.filter((d) => d.kind === "audiooutput"));
    }).catch(() => {});
    api.avatars().then((r) => setAvatars(r.avatars)).catch(() => {});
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
        <h3>Voice call</h3>
        <p className="hint">
          {c?.realtime_available
            ? <>OpenAI Realtime · <b>{c.realtime_model}</b> · voice “{c.realtime_voice}”</>
            : <>Needs <code>OPENAI_API_KEY</code> in <code>.env</code>. Text chat still works.</>}
        </p>
      </section>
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
        <h3>Personality</h3>
        <p className="hint">{c?.personality.name} v{c?.personality.version} ({c?.personality.fingerprint}). Edit <code>config/nami_personality.md</code>; it’s separate from the AI model.</p>
      </section>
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
      <p className="hint">Sprint 1 keeps a local conversation log (SQLite, on this computer only). Structured long-term memory arrives in Sprint 3.</p>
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
        <tr><th>retrieved memories</th><td>none (Sprint 3)</td></tr>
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
