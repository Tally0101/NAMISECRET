/** Life panel: her mood and routine, your friendship level, birthdays and holidays, her diary. */
import { useEffect, useState } from "react";
import { lifeApi, type DiaryEntry, type LifeStatus, type StoryView } from "./lifeApi";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const prettyDate = (mmdd: string) => `${Number(mmdd.slice(3))} ${MONTHS[Number(mmdd.slice(0, 2)) - 1]}`;
const ACTIVITY_ICON: Record<string, string> = {
  stretching: "🙆", gaming: "🎮", chatting: "💬", reading: "📖", relaxing: "🛋", drawing: "✏️",
  listening_to_music: "🎵", sleeping: "💤",
};

function Birthday(props: { life: LifeStatus; onLife: (s: LifeStatus) => void }) {
  const cur = props.life.user_birthday;
  const [m, setM] = useState(cur ? Number(cur.slice(0, 2)) : 1);
  const [d, setD] = useState(cur ? Number(cur.slice(3)) : 1);
  const [err, setErr] = useState<string | null>(null);
  const save = async (v: string | null) => {
    setErr(null);
    try { props.onLife(await lifeApi.setBirthday(v)); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="life-birthday">
      <p className="hint">Your birthday (optional). Nami decorates her room and celebrates with you. It stays on this PC.</p>
      {cur ? (
        <p>🎂 {prettyDate(cur)} <button className="pill-btn ghost small" onClick={() => void save(null)}>forget it</button></p>
      ) : (
        <div className="row">
          <select value={m} onChange={(e) => setM(Number(e.target.value))} aria-label="month">
            {MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}
          </select>
          <select value={d} onChange={(e) => setD(Number(e.target.value))} aria-label="day">
            {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
          <button className="pill-btn small" onClick={() => void save(`${pad(m)}-${pad(d)}`)}>save</button>
        </div>
      )}
      {err && <p className="error">{err}</p>}
    </div>
  );
}

function Diary() {
  const [entries, setEntries] = useState<DiaryEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  useEffect(() => {
    lifeApi.journal().then((r) => setEntries(r.entries)).catch((e) => setMsg((e as Error).message));
  }, []);
  const writeToday = async () => {
    setBusy(true); setMsg(null);
    try { setEntries((await lifeApi.writeToday()).entries); } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  };
  const remove = async (day: string) => {
    if (confirm !== day) { setConfirm(day); return; }
    setConfirm(null);
    try { await lifeApi.deleteEntry(day); setEntries((es) => (es ?? []).filter((x) => x.day !== day)); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="diary">
      <p className="hint">Each day you talk, Nami writes a short entry here (the day after, or now with the button). Only on this PC; delete any you like.</p>
      <button className="pill-btn small" disabled={busy} onClick={() => void writeToday()}>{busy ? "writing…" : "✏️ write today's entry now"}</button>
      {msg && <p className="error">{msg}</p>}
      {entries?.length === 0 && <p className="hint">No entries yet.</p>}
      {entries?.map((e) => (
        <article key={e.day} className="diary-entry">
          <header>
            <b>{new Date(e.day + "T12:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</b>
            <span className="doodles">{e.doodles.join(" ")}</span>
            <button className="icon-btn small" title={confirm === e.day ? "click again to delete for good" : "delete this entry"}
              onClick={() => void remove(e.day)}>{confirm === e.day ? "delete?" : "🗑"}</button>
          </header>
          <p>{e.text}</p>
        </article>
      ))}
    </div>
  );
}

const PROP_NAMES: Record<string, string> = {
  guitar: "guitar", easel: "easel", telescope: "telescope", succulents: "succulents", cranes: "paper cranes",
  poster: "retro poster", yarn: "yarn basket", snow_globe: "snow globe", lanterns: "paper lanterns",
};
const KIND_ICON: Record<string, string> = { hobby: "🎨", redecorate: "🛋", seasonal: "✨" };

/** Nami's news: story events. Nothing here expires or can be missed; it's just her life moving on. */
function News(props: { story: StoryView; onLife: (s: LifeStatus) => void }) {
  const st = props.story;
  const fresh = new Set(st.news.map((n) => n.id + n.day));
  // opening the panel counts as seeing it (no "unread" pressure beyond the little dot)
  useEffect(() => {
    if (st.news.length) lifeApi.storySeen().then(props.onLife).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggle = async (prop: string, hidden: boolean) => {
    try { props.onLife(await lifeApi.storyProp(prop, hidden)); } catch { /* older backend */ }
  };
  return (
    <section>
      <h3>Nami's news</h3>
      {st.history.length === 0 && <p className="hint">Nothing yet. Every few days something small happens in her life.</p>}
      {st.history.slice(0, 6).map((n) => (
        <p key={n.id + n.day} className={fresh.has(n.id + n.day) ? "life-news new" : "life-news"}>
          {KIND_ICON[n.kind] ?? "✨"} {n.news} <span className="hint">{new Date(n.day + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
        </p>
      ))}
      {st.hobby && <p className="hint">Current hobby: {st.hobby.name} (it shows up in her routine).</p>}
      {st.all_props.length > 0 && (
        <p className="hint">Her things in the room:{" "}
          {st.all_props.map((p) => {
            const hidden = st.hidden.includes(p);
            return (
              <button key={p} className={`pill-btn small ${hidden ? "ghost" : ""}`} title={hidden ? "Put it back in her room" : "Put it away"}
                onClick={() => void toggle(p, !hidden)}>{hidden ? "＋" : "✓"} {PROP_NAMES[p] ?? p}</button>
            );
          })}
        </p>
      )}
    </section>
  );
}

export function LifePanel(props: { life: LifeStatus | null; onLife: (s: LifeStatus) => void }) {
  const l = props.life;
  if (!l) return <p className="hint">Loading… (if this stays, restart NAMI so the background server is up to date)</p>;
  const b = l.bond;
  const span = b.next_at ? b.next_at - b.level_at : 1;
  const pct = b.next_at ? Math.round(((b.points - b.level_at) / span) * 100) : 100;
  return (
    <div className="life">
      <section>
        <h3>Right now</h3>
        <p className="life-mood"><span className="big">{l.mood.emoji}</span> Nami is feeling <b>{l.mood.label}</b></p>
        <p>{ACTIVITY_ICON[l.routine.activity] ?? "•"} {l.asleep ? "asleep (talk to her to wake her up)" : l.routine.label}
          <span className="hint"> · {l.routine.start}–{l.routine.end}</span></p>
        {l.events.map((e) => <p key={e.id} className="life-event">🎉 {e.name}! {e.free_item && <span className="hint">free item: {e.free_item}</span>}</p>)}
      </section>
      {l.story && <News story={l.story} onLife={props.onLife} />}
      <section>
        <h3>Friendship</h3>
        <p>Level {b.level}: <b>{b.name}</b> <span className="hint">({b.points} pts)</span></p>
        <div className="bond-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
        <p className="hint">{b.next_at ? `${b.next_at - b.points} to “${b.next_name}”` : "max level!"} · grows as you hang out and play; never goes down, no streaks, can't be bought.</p>
        {b.upcoming && <p className="hint">Next unlocks: {[...b.upcoming.topics, ...b.upcoming.items].join(", ")}</p>}
        {b.items.length > 0 && <p className="hint">Earned: {b.items.join(", ")}</p>}
      </section>
      <section>
        <h3>Birthdays and holidays</h3>
        <Birthday life={l} onLife={props.onLife} />
        {l.nami_birthday && <p className="hint">Nami's birthday: {prettyDate(l.nami_birthday)}</p>}
        {l.upcoming.length > 0 && <p className="hint">Coming up: {l.upcoming.slice(0, 3).map((u) => `${u.name} (in ${u.in_days} d)`).join(", ")}</p>}
      </section>
      <section>
        <h3>Nami's diary</h3>
        <Diary />
      </section>
    </div>
  );
}
