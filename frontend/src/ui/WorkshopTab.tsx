/**
 * 👗 → 🧰 Share: Creator Workshop, first version (idea 10). Make a .namipack of your outfits,
 * moves, room layouts, room models and companions, or open one a friend sent you. Every pack is
 * checked (file safety + each model's own licence) before anything is installed. Local only:
 * no uploads, no gallery, no payments (design for later: docs/WORKSHOP.md).
 */
import { useCallback, useEffect, useState } from "react";
import { t, useLang } from "../i18n";
import { modRuntime } from "../mods/runtime";
import { permText } from "./ModsTab";
import { permsFrom } from "../mods/protocol";
import {
  exportBlocker, exportItems, PACK_TYPES, pickedScripts, TYPE_LABEL, workshopApi,
  type ExportForm, type InstallResult, type PackReport, type WorkshopStatus,
} from "../lib/workshop";

const CREATOR_KEY = "nami.workshopCreator";

export function WorkshopTab() {
  const [status, setStatus] = useState<WorkshopStatus | null>(null);
  const [err, setErr] = useState("");
  const refresh = useCallback(() => {
    workshopApi.status().then((s) => { setStatus(s); setErr(""); }).catch((e: Error) => setErr(e.message));
  }, []);
  useEffect(refresh, [refresh]);
  return (
    <div>
      <p className="hint">Share what you made as one <code>.namipack</code> file, or open a pack a friend sent you. NAMI checks every file and every model's licence first. Models that are personal-use only (most VRoid Hub or BOOTH downloads) can never go in a pack.</p>
      {err && <p className="hint warn">{err}</p>}
      <ImportPack onDone={refresh} />
      {status && <ExportPack status={status} />}
      {status && status.installed.length > 0 && <Installed status={status} onChange={refresh} />}
    </div>
  );
}

function ExportPack({ status }: { status: WorkshopStatus }) {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [withModel, setWithModel] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<ExportForm>(() => ({
    title: "", description: "", licence: "CC-BY-4.0", made_by_me: false,
    creator: (() => { try { return localStorage.getItem(CREATOR_KEY) ?? ""; } catch { return ""; } })(),
  }));
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (set: Set<string>, key: string, on: boolean) => { const n = new Set(set); if (on) n.add(key); else n.delete(key); return n; };
  const blocker = exportBlocker(form, ticked.size);
  const make = async () => {
    setBusy(true); setMsg("");
    try {
      try { localStorage.setItem(CREATOR_KEY, form.creator); } catch { /* private mode */ }
      const name = await workshopApi.exportPack(form, exportItems(ticked, withModel));
      setMsg(`Saved ${name} to your downloads. Send it to a friend; they open it here in 🧰 Share.`);
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  };
  const any = PACK_TYPES.some((t) => status.shareable[t].length);
  return (
    <section>
      <h3>Make a pack</h3>
      {!any && <p className="hint">Nothing to share yet: decorate a room, make a companion, or add outfit (.vrm) and move (.vrma) files you made.</p>}
      {PACK_TYPES.map((t) => status.shareable[t].length > 0 && (
        <div key={t} className="workshop-list">
          <b>{TYPE_LABEL[t]}</b>
          {status.shareable[t].map((s) => {
            const key = `${t}:${s.ref}`;
            return (
              <div key={key} className={`workshop-item ${s.ok ? "" : "bad"}`}>
                <label title={s.why ?? ""}>
                  <input type="checkbox" disabled={!s.ok} checked={ticked.has(key)} onChange={(e) => setTicked(toggle(ticked, key, e.target.checked))} />
                  {s.name ?? s.ref}{s.pieces != null && <small> ({s.pieces} pieces)</small>}
                  {!s.ok && <small> · can't share: {s.why}</small>}
                </label>
                {t === "companion" && ticked.has(key) && (
                  <label title={s.avatar_ok ? "" : "No model, or its licence doesn't allow sharing. The profile is shared without it."}>
                    <input type="checkbox" disabled={!s.avatar_ok} checked={withModel.has(s.ref)} onChange={(e) => setWithModel(toggle(withModel, s.ref, e.target.checked))} />
                    <small>include their model {s.avatar_ok ? "" : "(not allowed by its licence)"}</small>
                  </label>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {any && (
        <div className="workshop-form">
          <input placeholder="Pack title" maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <input placeholder="Your creator name" maxLength={60} value={form.creator} onChange={(e) => setForm({ ...form, creator: e.target.value })} />
          <textarea placeholder="What's in it (optional)" maxLength={600} rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <label>Licence for your pack{" "}
            <select value={form.licence} onChange={(e) => setForm({ ...form, licence: e.target.value })}>
              {Object.entries(status.shareable.licences).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={form.made_by_me} onChange={(e) => setForm({ ...form, made_by_me: e.target.checked })} />
            I made everything in this pack (or have the rights to share it)</label>
          <button className="pill-btn" disabled={busy || !!blocker} title={blocker ?? ""} onClick={() => void make()}>{busy ? "making…" : "make pack"}</button>
          {blocker && <p className="hint">{blocker}</p>}
        </div>
      )}
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}

function ImportPack({ onDone }: { onDone: () => void }) {
  const [report, setReport] = useState<PackReport | null>(null);
  const [pick, setPick] = useState<Set<number>>(new Set());
  const [replace, setReplace] = useState(false);
  const [allowScripts, setAllowScripts] = useState(false);
  useLang();
  const [result, setResult] = useState<InstallResult | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const open = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setMsg(""); setReport(null); setResult(null);
    try {
      const r = await workshopApi.inspect(f);
      setReport(r);
      setAllowScripts(false);
      setPick(new Set(r.items.map((it, i) => (it.ok ? i : -1)).filter((i) => i >= 0)));
    } catch (e) { setMsg(`Not installed: ${(e as Error).message}`); }
    setBusy(false);
  };
  const install = async () => {
    if (!report) return;
    setBusy(true);
    try {
      const r = await workshopApi.install(report.token, [...pick], replace, allowScripts);
      setResult(r); setReport(null); onDone();
      if (r.installed.some((x) => x.mod)) modRuntime.changed();
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  };
  const scripts = report ? pickedScripts(report.items, pick) : [];
  return (
    <section>
      <h3>Open a pack</h3>
      <input type="file" accept=".namipack,application/zip" disabled={busy} onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} />
      {msg && <p className="hint warn">{msg}</p>}
      {report && (
        <div className="workshop-list">
          <p><b>{report.title}</b> by {report.creator} · <small>{report.licence.label}</small></p>
          {report.description && <p className="hint">{report.description}</p>}
          {report.items.map((it, i) => (
            <div key={i} className={`workshop-item ${it.ok ? "" : "bad"}`}>
              <label>
                <input type="checkbox" disabled={!it.ok} checked={pick.has(i)}
                  onChange={(e) => { const n = new Set(pick); if (e.target.checked) n.add(i); else n.delete(i); setPick(n); }} />
                {TYPE_LABEL[it.type]}: {it.name}{it.game ? <small> ({it.game})</small> : null}{it.lines ? <small> ({it.lines})</small> : null}{it.room ? <small> (room {it.room}, {it.pieces} pieces)</small> : null}
              </label>
              {it.problems.map((p, j) => <p key={j} className="hint warn">✕ {p}</p>)}
              {it.warnings?.map((w, j) => <p key={j} className="hint">• {w}</p>)}
              {it.model_licence?.author && <p className="hint">Model by {it.model_licence.author}</p>}
            </div>
          ))}
          <label className="check"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            Replace moves or room layouts I already have</label>
          {scripts.length > 0 && (
            <div className="mod-consent">
              {scripts.map((it) => (
                <div key={it.name}>
                  <p><b>{it.name}</b>: {t("ws.runsCode")}</p>
                  <ul>{permText(permsFrom(it.permissions)).map((line) => <li key={line}>{line}</li>)}</ul>
                </div>
              ))}
              <p className="hint">{t("ws.sandbox")}</p>
              <label className="check"><input type="checkbox" checked={allowScripts} onChange={(e) => setAllowScripts(e.target.checked)} />
                {t("ws.allowScripts")}</label>
              {!allowScripts && <p className="hint warn">{t("ws.needsOk")}</p>}
            </div>
          )}
          <button className="pill-btn" disabled={busy || !pick.size || (scripts.length > 0 && !allowScripts)} onClick={() => void install()}>install {pick.size} item{pick.size === 1 ? "" : "s"}</button>
          <p className="hint">Nothing is installed until you press install. Remove a pack any time below.</p>
        </div>
      )}
      {result && (
        <div className="workshop-list">
          <p>Installed {result.installed.length} item{result.installed.length === 1 ? "" : "s"}. Credit: {result.credit}</p>
          {result.skipped.map((s) => <p key={s.index} className="hint warn">Skipped {s.name ?? `item ${s.index + 1}`}: {s.why}</p>)}
          <p className="hint">New moves and rooms show up after you reload NAMI (Ctrl+R). Outfits are in 👗 Outfits; companions in 👤.</p>
        </div>
      )}
    </section>
  );
}

function Installed({ status, onChange }: { status: WorkshopStatus; onChange: () => void }) {
  const [msg, setMsg] = useState("");
  const remove = async (id: string) => {
    try { await workshopApi.remove(id); onChange(); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <section>
      <h3>Installed packs</h3>
      {status.installed.map((p) => (
        <div key={p.id} className="workshop-item">
          <b>{p.title}</b> by {p.creator} <small>({p.licence}, {p.items.length} items)</small>{" "}
          <button className="pill-btn small ghost" onClick={() => void remove(p.id)} title="Deletes exactly the files and companions this pack added">remove</button>
        </div>
      ))}
      <p className="hint">Credit the creators when you show their things in public (most pack licences ask for it).</p>
      {msg && <p className="hint warn">{msg}</p>}
    </section>
  );
}
