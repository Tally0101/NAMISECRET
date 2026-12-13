/** ⏰ drawer: reminders and alarms, the study buddy timer, music. Plus the "ringing" card. */
import { useRef, useState } from "react";
import "./everyday.css";
import type { Everyday } from "./useEveryday";
import { fmt, msLeft, PRESETS, type FocusPlan } from "./focus";
import { STATIONS } from "./stations";
import type { Reminder } from "./api";

type Tab = "reminders" | "focus" | "music";

const whenText = (r: Reminder) => {
  const d = new Date(r.due_at * 1000);
  const today = new Date();
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const day = d.toDateString() === today.toDateString() ? "today"
    : d.toDateString() === tomorrow.toDateString() ? "tomorrow"
    : d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  return `${hm} ${day}${r.repeat === "daily" ? " · every day" : ""}`;
};

export function RingingCard({ ev }: { ev: Everyday }) {
  if (!ev.ringing.length) return null;
  return (
    <div className="ringing-stack" role="alert">
      {ev.ringing.map((r) => (
        <div key={r.id} className={`ringing ${r.kind}`}>
          <div className="ringing-text"><b>{r.kind === "alarm" ? "⏰ Alarm" : "🔔 Reminder"}</b> {r.text}</div>
          <div className="ringing-actions">
            <button className="pill-btn" onClick={() => void ev.finish(r.id, "done")}>{r.kind === "alarm" ? "I'm up" : "done"}</button>
            <button className="pill-btn ghost" onClick={() => void ev.finish(r.id, "snooze", 5)}>snooze 5</button>
            <button className="pill-btn ghost" onClick={() => void ev.finish(r.id, "snooze", 10)}>10</button>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Sing mode: the line she's singing, with the current syllable lit (karaoke style). */
export function LyricLine({ ev }: { ev: Everyday }) {
  const l = ev.lyric;
  if (!l) return null;
  return (
    <div className="lyric-line" aria-live="off" aria-label="Nami is singing">
      <span className="lyric-note">♪</span>
      {l.words.map((w, i) => (
        <span key={i} className={i < l.index ? "sung" : i === l.index ? "now" : ""}>
          {w.text}{w.wordEnd ? " " : ""}
        </span>
      ))}
    </div>
  );
}

export function FocusPill({ ev }: { ev: Everyday }) {
  const f = ev.focus;
  if (f.phase === "off") return null;
  return (
    <span className={`indicator on focus-pill ${f.phase}`} title="Study buddy timer (open ⏰ to pause or stop)">
      {f.phase === "focus" ? "📚 focus" : f.phase === "break" ? "☕ break" : "✓ done"}
      {f.phase !== "done" && ` ${fmt(msLeft(f, Date.now()))}${f.pausedLeft !== null ? " ⏸" : ""}`}
    </span>
  );
}

export function EverydayPanel({ ev }: { ev: Everyday }) {
  const [tab, setTab] = useState<Tab>(ev.focus.phase !== "off" ? "focus" : ev.now ? "music" : "reminders");
  return (
    <div className="everyday">
      <div className="tabs" role="tablist">
        {(["reminders", "focus", "music"] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>
            {t === "reminders" ? "⏰ reminders" : t === "focus" ? "📚 study buddy" : "🎵 music"}
          </button>
        ))}
      </div>
      {tab === "reminders" && <RemindersTab ev={ev} />}
      {tab === "focus" && <FocusTab ev={ev} />}
      {tab === "music" && <MusicTab ev={ev} />}
    </div>
  );
}

function RemindersTab({ ev }: { ev: Everyday }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"reminder" | "alarm">("reminder");
  const [mode, setMode] = useState<"in" | "at">("in");
  const [mins, setMins] = useState(20);
  const [at, setAt] = useState(() => {
    const d = new Date(Date.now() + 60 * 60000);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  });
  const [daily, setDaily] = useState(false);
  const add = async () => {
    let due: number;
    if (mode === "in") due = Date.now() / 1000 + mins * 60;
    else {
      const [h, m] = at.split(":").map(Number);
      const d = new Date(); d.setHours(h, m, 0, 0);
      if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
      due = d.getTime() / 1000;
    }
    const r = await ev.addReminder({ text: text.trim() || (kind === "alarm" ? "wake up" : "your reminder"), kind, due_at: due,
                                     repeat: mode === "at" && daily ? "daily" : "none" });
    if (r) setText("");
  };
  return (
    <>
      <p className="hint">Just tell her: <i>“remind me at 6 to take the bins out”</i>, <i>“wake me up at 7 every day”</i>,
        <i> “remind me in 20 minutes to stretch”</i>. Or set one here. She says it in her voice when it's time,
        with a pop-up, and an alarm keeps chiming until you're up.</p>
      <div className="ev-form">
        <div className="ev-row">
          <select value={kind} onChange={(e) => setKind(e.target.value as "reminder" | "alarm")}>
            <option value="reminder">🔔 reminder</option>
            <option value="alarm">⏰ alarm</option>
          </select>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={120}
            placeholder={kind === "alarm" ? "wake up" : "take the bins out"} />
        </div>
        <div className="ev-row">
          <select value={mode} onChange={(e) => setMode(e.target.value as "in" | "at")}>
            <option value="in">in</option>
            <option value="at">at</option>
          </select>
          {mode === "in" ? (
            <><input type="number" min={1} max={1440} value={mins} onChange={(e) => setMins(Math.max(1, Number(e.target.value) || 1))} /> min</>
          ) : (
            <><input type="time" value={at} onChange={(e) => setAt(e.target.value)} />
              <label className="ev-check"><input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} /> every day</label></>
          )}
          <button className="pill-btn" onClick={() => void add()}>set</button>
        </div>
      </div>
      {ev.remError && <p className="hint error">{ev.remError}</p>}
      <h3>coming up</h3>
      {ev.upcoming.length === 0 && <p className="hint">Nothing set.</p>}
      <ul className="ev-list">
        {ev.upcoming.map((r) => (
          <li key={r.id}>
            <span className="ev-when">{r.kind === "alarm" ? "⏰" : "🔔"} {whenText(r)}</span>
            <span className="ev-what">{r.text}</span>
            <button className="icon-btn small" title="Delete" onClick={() => void ev.finish(r.id, "cancel")}>✕</button>
          </li>
        ))}
      </ul>
      <p className="hint">Reminders live on this PC (in NAMI's data folder). Keep NAMI open (minimised is fine) so she can ring;
        if this window is asleep, Windows shows a notification after a minute.</p>
    </>
  );
}

function FocusTab({ ev }: { ev: Everyday }) {
  const f = ev.focus;
  const [plan, setPlan] = useState<FocusPlan>(f.plan);
  const [task, setTask] = useState(f.task);
  const [nudge, setNudge] = useState(false);
  const running = f.phase === "focus" || f.phase === "break";
  const days = ev.stats?.days ?? [];
  const max = Math.max(30, ...days.map((d) => d.minutes));
  return (
    <>
      {running ? (
        <div className={`focus-clock ${f.phase}`}>
          <div className="focus-phase">{f.phase === "focus" ? `focus · round ${f.round} of ${f.plan.rounds}` : "break"}</div>
          <div className="focus-time">{fmt(msLeft(f, Date.now()))}</div>
          {f.task && <div className="hint">{f.task}</div>}
          <div className="ev-row center">
            {f.pausedLeft !== null
              ? <button className="pill-btn" onClick={ev.resumeFocus}>resume</button>
              : <button className="pill-btn ghost" onClick={ev.pauseFocus}>pause</button>}
            <button className="pill-btn ghost" onClick={ev.skip}>{f.phase === "focus" ? "skip to break" : "skip break"}</button>
            <button className="pill-btn danger" onClick={ev.stopFocus}>stop</button>
          </div>
          {f.nudge && <p className="hint">She'll nudge you if your shared screen drifts off task (only while 🖥 sharing is on).</p>}
        </div>
      ) : (
        <>
          <p className="hint">Nami sits at her desk and studies with you, stays quiet while you focus, and cheers you on at breaks.</p>
          <div className="ev-row wrap">
            {PRESETS.map((p) => (
              <button key={p.name} className={`pill-btn ${JSON.stringify(p.plan) === JSON.stringify(plan) ? "" : "ghost"}`}
                onClick={() => setPlan(p.plan)}>{p.name}</button>
            ))}
          </div>
          <div className="ev-row">
            <label>focus <input type="number" min={1} max={180} value={plan.work} onChange={(e) => setPlan({ ...plan, work: Number(e.target.value) })} /></label>
            <label>break <input type="number" min={1} max={60} value={plan.brk} onChange={(e) => setPlan({ ...plan, brk: Number(e.target.value) })} /></label>
            <label>rounds <input type="number" min={1} max={12} value={plan.rounds} onChange={(e) => setPlan({ ...plan, rounds: Number(e.target.value) })} /></label>
          </div>
          <input value={task} onChange={(e) => setTask(e.target.value)} maxLength={80} placeholder="what are you working on? (optional)" />
          <div className="ev-row">
            <label>music while focusing{" "}
              <select value={ev.focusMusic} onChange={(e) => ev.chooseFocusMusic(e.target.value)}>
                <option value="">none</option>
                {STATIONS.filter((s) => s.focus).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </div>
          <label className="ev-check"><input type="checkbox" checked={nudge} onChange={(e) => setNudge(e.target.checked)} />
            nudge me if I drift to YouTube or games (needs 🖥 screen sharing on; off by default)</label>
          <button className="pill-btn big" onClick={() => ev.start(plan, task, nudge)}>start focusing</button>
          {f.phase === "done" && <p className="hint">Last session finished. Nice work.</p>}
        </>
      )}
      <h3>focus time</h3>
      <p className="hint">today {Math.round(ev.stats?.today ?? 0)} min · this week {Math.round(ev.stats?.week ?? 0)} min</p>
      <div className="focus-bars" aria-label="Focus minutes per day, last 7 days">
        {days.map((d) => (
          <div key={d.date} className="focus-bar" title={`${d.date}: ${Math.round(d.minutes)} min`}>
            <i style={{ height: `${Math.round((d.minutes / max) * 100)}%` }} />
            <span>{new Date(d.date + "T12:00").toLocaleDateString([], { weekday: "narrow" })}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function MusicTab({ ev }: { ev: Everyday }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      {ev.now ? (
        <div className="now-playing">
          <div><b>{ev.now.source === "station" ? "📻" : "🎵"} {ev.now.title}</b></div>
          <div className="hint">{ev.now.bpm ? `${ev.now.bpm} BPM · ` : "finding the beat… · "}Nami's dancing{ev.now.source === "station" && ev.vocal !== "off" ? (ev.vocal === "sing" ? " and singing along" : " and humming along") : ""}</div>
          <button className="pill-btn danger" onClick={ev.stopMusic}>stop</button>
        </div>
      ) : <p className="hint">Put some music on in her room and she'll dance to the beat.</p>}
      <h3>Nami's radio</h3>
      <p className="hint">Original music made live on this PC, so it's free to use anywhere, streams included.</p>
      <ul className="ev-list stations">
        {STATIONS.map((s) => (
          <li key={s.id}>
            <button className={`pill-btn ${ev.now?.stationId === s.id ? "" : "ghost"}`} onClick={() => ev.playStation(s)}>▶</button>
            <span className="ev-what"><b>{s.name}</b> <span className="hint">{s.mood} · {s.bpm} BPM</span></span>
          </li>
        ))}
      </ul>
      <div className="ev-row vocal-mode" role="radiogroup" aria-label="Nami's voice on the radio">
        <span>on the radio she</span>
        {(["off", "hum", "sing"] as const).map((v) => (
          <button key={v} role="radio" aria-checked={ev.vocal === v}
                  className={`pill-btn ${ev.vocal === v ? "" : "ghost"}`} onClick={() => ev.setVocal(v)}>
            {v === "off" ? "just dances" : v === "hum" ? "hums" : "🎤 sings"}
          </button>
        ))}
      </div>
      {ev.vocal === "sing" && <p className="hint">She sings her own lyrics in every other part of the song, with a little synth voice. Song files from your PC stay instrumental (no real songs' words).</p>}
      <h3>your own music</h3>
      <p className="hint">Play a song file from your PC. It stays on your PC; only the song's title is mentioned to Nami so she can talk about it.</p>
      <input ref={file} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void ev.playFile(f); e.target.value = ""; }} />
      <button className="pill-btn ghost" onClick={() => file.current?.click()}>choose a song…</button>
      <label className="ev-row">volume <input type="range" min={0} max={1} step={0.05} value={ev.volume} onChange={(e) => ev.setVolume(Number(e.target.value))} /></label>
      {ev.musicError && <p className="hint error">{ev.musicError}</p>}
    </>
  );
}
