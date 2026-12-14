// Character creator (feature 19): make your own companion, pick who's active.
import { useEffect, useState } from "react";
import { api, type DuoState, type TtsVoice } from "../lib/api";
import {
  BUILTIN_ID, applyArchetype, blankCompanion, companionsApi, formOf, parseInterests, sliderWords,
  type Companion, type CompanionForm, type CompanionLicense, type CompanionList,
} from "../lib/companions";

const RELATIONSHIP_LABEL: Record<string, string> = {
  friend: "Close friend", partner: "Partner (romantic, adults)", gaming_buddy: "Gaming buddy", rival: "Friendly rival",
};

export function CompanionPanel(props: {
  onActivated: (c: Companion | null) => void; duo: DuoState | null; onDuo: (partnerId: string | null) => void;
}) {
  const [list, setList] = useState<CompanionList | null>(null);
  const [editing, setEditing] = useState<Companion | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = async () => {
    try { setList(await companionsApi.list()); setError(null); } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => { void reload(); }, []);

  const activate = async (id: string) => {
    try {
      await companionsApi.activate(id);
      const l = await companionsApi.list();
      setList(l);
      props.onActivated(l.companions.find((c) => c.id === l.active) ?? null);
    } catch (e) { setError((e as Error).message); }
  };

  const importFile = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      await companionsApi.importFile(data);
      await reload();
    } catch (e) { setError(e instanceof SyntaxError ? "That file isn't a NAMI companion." : (e as Error).message); }
  };

  if (!list) return <p className="hint">{error ?? "loading…"}</p>;
  if (editing) {
    return (
      <CompanionEditor
        list={list}
        companion={editing === "new" ? null : editing}
        onDone={async (saved) => {
          await reload();
          setEditing(saved ?? null);
          if (saved && saved.id === list.active) props.onActivated(saved);
        }}
        onClose={() => { setEditing(null); void reload(); }}
        onDeleted={async (wasActive) => {
          setEditing(null);
          await reload();
          if (wasActive) props.onActivated(null);
        }}
        isActive={editing !== "new" && editing.id === list.active}
      />
    );
  }

  const row = (id: string, name: string, sub: string, c: Companion | null) => (
    <li key={id} className={`companion-row ${list.active === id ? "active" : ""}`}>
      <div className="companion-face" aria-hidden>{name.slice(0, 1).toUpperCase()}</div>
      <div className="companion-text">
        <b>{name}</b>{list.active === id && <span className="tag-on">active</span>}
        <span className="hint">{sub}</span>
      </div>
      {list.active !== id && <button className="pill-btn small" onClick={() => void activate(id)}>use</button>}
      {c && <button className="pill-btn ghost small" onClick={() => setEditing(c)}>edit</button>}
    </li>
  );

  return (
    <div className="companions">
      <p className="hint">Make your own companion: name, personality, voice and look. They keep the same memories of you and the same safety rules as {list.builtin.name}.</p>
      <ul className="companion-list">
        {row(BUILTIN_ID, list.builtin.name, "built in (nami_core/)", null)}
        {list.companions.map((c) => row(c.id, c.name, c.tagline || RELATIONSHIP_LABEL[c.relationship], c))}
      </ul>
      <div>
        <button className="pill-btn" onClick={() => setEditing("new")} disabled={list.companions.length >= 20}>+ new companion</button>
        <label className="file-btn pill-btn ghost">import…
          <input type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} />
        </label>
      </div>
      <DuoPicker list={list} duo={props.duo} onDuo={props.onDuo} />
      {error && <p className="hint error">{error}</p>}
    </div>
  );
}

/** Duo mode: a second companion in the room. Two at most, to keep frame time low on integrated graphics. */
function DuoPicker(props: { list: CompanionList; duo: DuoState | null; onDuo: (id: string | null) => void }) {
  const { list, duo } = props;
  const others = [{ id: BUILTIN_ID, name: list.builtin.name }, ...list.companions.map((c) => ({ id: c.id, name: c.name }))]
    .filter((x) => x.id !== list.active);
  const leadName = list.active === BUILTIN_ID ? list.builtin.name : list.companions.find((c) => c.id === list.active)?.name;
  return (
    <section className="duo-picker">
      <h3>Duo mode</h3>
      <p className="hint">Bring a second companion into the room. You talk to both: whoever you name answers first, the other adds a line. Each uses their own voice; replies use the AI twice per message. Voice calls on OpenAI Realtime stay one-on-one.</p>
      <label>With {leadName ?? "your companion"}:
        <select value={duo?.on ? duo.partner_id ?? "" : ""} onChange={(e) => props.onDuo(e.target.value || null)} disabled={others.length === 0}>
          <option value="">nobody (solo)</option>
          {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      {others.length === 0 && <p className="hint">Make a second companion first (+ new companion).</p>}
    </section>
  );
}

function CompanionEditor(props: {
  list: CompanionList; companion: Companion | null; isActive: boolean;
  onDone: (saved: Companion | null) => void; onClose: () => void; onDeleted: (wasActive: boolean) => void;
}) {
  const { list, companion } = props;
  const [form, setForm] = useState<CompanionForm>(() => companion ? formOf(companion) : blankCompanion(Object.keys(list.sliders)));
  const [interests, setInterests] = useState(form.interests.join(", "));
  const [voices, setVoices] = useState<TtsVoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.ttsVoices().then((r) => setVoices(r.voices.filter((v) => v.engine !== "nami"))).catch(() => {}); }, []);
  const set = <K extends keyof CompanionForm>(k: K, v: CompanionForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    setBusy(true); setError(null);
    const body = { ...form, interests: parseInterests(interests) };
    try {
      const r = companion ? await companionsApi.update(companion.id, body) : await companionsApi.create(body);
      props.onDone(r.companion);
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const remove = async () => {
    if (!companion) return;
    setBusy(true);
    try { await companionsApi.remove(companion.id); props.onDeleted(props.isActive); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <div className="companion-editor">
      <button className="pill-btn ghost small back" onClick={props.onClose}>← all companions</button>
      <h3>{companion ? `Edit ${companion.name}` : "New companion"}</h3>
      <label>Name<input type="text" value={form.name} maxLength={32} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Kiri" /></label>
      <label>Pronouns
        <select value={form.pronouns} onChange={(e) => set("pronouns", e.target.value as CompanionForm["pronouns"])}>
          {list.pronouns.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </label>
      <label>In one line, who are they?
        <input type="text" value={form.tagline} maxLength={160} onChange={(e) => set("tagline", e.target.value)} placeholder="a sleepy witch who loves rhythm games" />
      </label>
      <label>Relationship
        <select value={form.relationship} onChange={(e) => set("relationship", e.target.value as CompanionForm["relationship"])}>
          {Object.keys(list.relationships).map((r) => <option key={r} value={r}>{RELATIONSHIP_LABEL[r] ?? r}</option>)}
        </select>
      </label>

      <h3>Personality</h3>
      {list.archetypes && (
        <label>Personality type
          <select value={form.archetype ?? "none"} onChange={(e) => setForm((f) => applyArchetype(f, e.target.value, list.archetypes))}>
            {Object.entries(list.archetypes).map(([k, a]) => <option key={k} value={k}>{a.label}</option>)}
          </select>
          {list.archetypes[form.archetype ?? "none"]?.blurb && <span className="hint">{list.archetypes[form.archetype ?? "none"].blurb}</span>}
        </label>
      )}
      {Object.entries(list.sliders).map(([k, ends]) => (
        <label key={k} className="slider">
          <span className="slider-ends"><span>{ends[0]}</span><b>{sliderWords(form.sliders[k] ?? 50, ends)}</b><span>{ends[1]}</span></span>
          <input type="range" min={0} max={100} step={5} value={form.sliders[k] ?? 50}
            onChange={(e) => set("sliders", { ...form.sliders, [k]: Number(e.target.value) })} />
        </label>
      ))}
      <label>Interests (comma separated)
        <input type="text" value={interests} onChange={(e) => setInterests(e.target.value)} placeholder="rhythm games, horror movies, tea" />
      </label>
      <label>How do they talk?
        <textarea value={form.speaking_style} maxLength={400} rows={3} onChange={(e) => set("speaking_style", e.target.value)}
          placeholder="lowercase, lots of ~, dry jokes, says 'gg' a lot" />
      </label>

      <h3>Voice</h3>
      <label>Text-chat reply voice
        <select value={form.voice} onChange={(e) => set("voice", e.target.value)}>
          {!voices.some((v) => v.id === form.voice) && <option value={form.voice}>{form.voice}</option>}
          {voices.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.engine}{v.installed ? "" : ", download in Settings"})</option>)}
        </select>
      </label>
      <label>Voice-call voice (OpenAI)
        <select value={form.realtime_voice} onChange={(e) => set("realtime_voice", e.target.value)}>
          {list.realtime_voices.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </label>

      <h3>Real people</h3>
      <label className="check"><input type="checkbox" checked={form.based_on_real_person}
        onChange={(e) => set("based_on_real_person", e.target.checked)} /> This character is based on a real person</label>
      {form.based_on_real_person && (
        <label className="check"><input type="checkbox" checked={form.real_person_consent}
          onChange={(e) => set("real_person_consent", e.target.checked)} /> They agreed to it</label>
      )}

      <div className="editor-actions">
        <button className="pill-btn" disabled={busy || !form.name.trim()} onClick={() => void save()}>{companion ? "save" : "create"}</button>
        {companion && <a className="pill-btn ghost" href={companionsApi.exportUrl(companion.id)} download>share (export)</a>}
        {companion && <button className="pill-btn danger" disabled={busy} onClick={() => void remove()}>delete</button>}
      </div>
      {error && <p className="hint error">{error}</p>}
      {companion ? <AvatarSection companion={companion} onChanged={(c) => props.onDone(c)} />
        : <p className="hint">Create them first, then add a look (a .vrm from VRoid Studio).</p>}
    </div>
  );
}

function LicenseBox({ lic }: { lic: CompanionLicense }) {
  return (
    <div className="license-box">
      <p><b>{lic.title ?? "Untitled model"}</b>{lic.author ? ` by ${lic.author}` : ""} · VRM {lic.vrm_version}</p>
      <ul>{lic.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      {lic.license_url && <p className="hint">Licence: {lic.license_url}</p>}
    </div>
  );
}

function AvatarSection(props: { companion: Companion; onChanged: (c: Companion) => void }) {
  const c = props.companion;
  const [library, setLibrary] = useState<string[]>([]);
  const [pending, setPending] = useState<{ file: File; license: CompanionLicense } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.avatars().then((r) => setLibrary(r.avatars)).catch(() => {}); }, []);

  const upload = async (file: File, confirm = false) => {
    setBusy(true); setError(null);
    try {
      const r = await companionsApi.uploadAvatar(c.id, file, confirm);
      if (r.needsConfirm) setPending({ file, license: r.license });
      else { setPending(null); if (r.companion) props.onChanged(r.companion); }
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const pick = async (name: string) => {
    setBusy(true); setError(null);
    try { props.onChanged((await companionsApi.libraryAvatar(c.id, name)).companion); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  return (
    <section>
      <h3>Look</h3>
      <p className="hint">Make a character in the free VRoid Studio, export it as .vrm, and import it here. NAMI reads the model's licence and tells you what it allows. The file stays on this PC.</p>
      {c.has_avatar && c.avatar_license && <LicenseBox lic={c.avatar_license} />}
      {pending && (
        <div className="license-box warn">
          <p><b>Check before importing:</b> this model's licence limits who may use it.</p>
          <LicenseBox lic={pending.license} />
          <button className="pill-btn small" disabled={busy} onClick={() => void upload(pending.file, true)}>It's my own model / I have the licence</button>
          <button className="pill-btn ghost small" onClick={() => setPending(null)}>cancel</button>
        </div>
      )}
      <label className={`file-btn pill-btn ${busy ? "disabled" : ""}`}>{busy ? "reading…" : "import .vrm…"}
        <input type="file" accept=".vrm" hidden disabled={busy} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      </label>
      {library.length > 0 && (
        <label>or use one from assets/avatars
          <select defaultValue="" onChange={(e) => e.target.value && void pick(e.target.value)}>
            <option value="">choose…</option>
            {library.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
      )}
      {c.has_avatar && <button className="pill-btn ghost small" onClick={() => void companionsApi.removeAvatar(c.id).then((r) => props.onChanged(r.companion))}>remove look</button>}
      {error && <p className="hint error">{error}</p>}
    </section>
  );
}
