import { useEffect, useState } from "react";
import { api, type BackupList } from "../lib/api";
import { describe } from "./backupView";

/** Backups of everything she knows about you: made daily and before updates, kept on this computer.
 *  Download one to export your data; restore one to roll back (applied when NAMI starts again). */
export function BackupsPanel() {
  const [list, setList] = useState<BackupList | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api.backups().then(setList).catch((e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, []);
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true); setErr(null); setNote(null);
    try { await fn(); if (done) setNote(done); } catch (e) { setErr((e as Error).message); }
    setBusy(false); setConfirm(null); void load();
  };
  if (!list) return err ? <section className="backups"><h3>backups</h3><p className="hint error">{err}</p></section> : null;
  return (
    <section className="backups">
      <h3>backups</h3>
      <p className="hint">
        NAMI backs up her memories, your chats and your settings once a day and before every update, and keeps the
        newest {list.keep}. They stay on this computer. Download one to keep a copy of your data.
      </p>
      {list.restored_at_start && <p className="hint">Restored from a backup when NAMI started.</p>}
      {list.pending_restore && (
        <p className="hint">
          A restore is waiting: close NAMI and open it again to finish.{" "}
          <button className="pill-btn ghost" disabled={busy} onClick={() => act(() => api.cancelRestore(), "Restore cancelled.")}>cancel restore</button>
        </p>
      )}
      <button className="pill-btn" disabled={busy} onClick={() => act(() => api.makeBackup(), "Backup made.")}>back up now</button>
      {err && <p className="hint error">{err}</p>}
      {note && <p className="hint">{note}</p>}
      <ul className="turns">
        {list.backups.map((b) => (
          <li key={b.name} className="mem">
            <span className="txt">{describe(b)}</span>
            <a className="icon-btn small" href={api.backupFileUrl(b.name)} download={b.name} aria-label="Download" title="Download (export my data)">⬇</a>
            <button className="icon-btn small" aria-label="Restore" title="Roll back to this backup" disabled={busy}
              onClick={() => setConfirm(b.name)}>↺</button>
          </li>
        ))}
        {list.backups.length === 0 && <li className="hint">No backups yet. The first one is made a minute or two after NAMI starts.</li>}
      </ul>
      {confirm && (
        <div className="forget-confirm" role="alertdialog" aria-label="Restore backup">
          <p><b>Roll back to this backup?</b> Memories, chats and settings go back to how they were then. NAMI backs up
            what you have now first, so you can undo this. It finishes the next time NAMI starts.</p>
          <div className="row">
            <button className="pill-btn danger" disabled={busy}
              onClick={() => act(() => api.restoreBackup(confirm), "Close NAMI and open it again to finish the restore.")}>yes, restore</button>
            <button className="pill-btn ghost" onClick={() => setConfirm(null)} autoFocus>cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
