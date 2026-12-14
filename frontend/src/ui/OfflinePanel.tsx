// Offline mode (Settings): Nami's brain runs on this PC with Ollama. No key, no internet, no cost.
// Speed depends on the PC, so this panel measures it ("Test speed") instead of promising anything.
import { useCallback, useEffect, useState } from "react";
import { api, type LocalStatus } from "../lib/api";

export function offlineSummary(s: LocalStatus | null): string {
  if (!s) return "checking…";
  if (!s.running) return "Ollama isn't running on this PC.";
  if (!s.has_model) return `Ollama is running. ${s.model} isn't downloaded yet.`;
  return s.active ? `Nami is thinking on this PC with ${s.model}.` : `Ready: ${s.model} is downloaded.`;
}

export function pullPercent(p: { done: number; total: number } | undefined): number | null {
  return p && p.total > 0 ? Math.min(100, Math.round((p.done / p.total) * 100)) : null;
}

export function OfflinePanel(props: { onChanged: () => void }) {
  const [st, setSt] = useState<LocalStatus | null>(null);
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState<"" | "use" | "bench">("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { const s = await api.local(); setSt(s); setModel((m) => m || s.model); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const pulling = st && Object.values(st.pulls).some((p) => p.state === "downloading");
  useEffect(() => {
    if (!pulling) return;
    const id = setInterval(() => void load(), 1500);
    return () => clearInterval(id);
  }, [pulling, load]);

  const choices = st ? [...new Set([...st.suggested.map((m) => m.id), ...st.models, st.model])] : [];
  const label = (id: string) => st?.suggested.find((m) => m.id === id)?.label;
  const pull = st?.pulls[model];
  const downloaded = !!st && (st.models.includes(model) || st.models.includes(`${model}:latest`));

  const use = async () => {
    setBusy("use"); setError(null);
    try { setSt(await api.useLocal(model, true)); props.onChanged(); } catch (e) { setError((e as Error).message); }
    setBusy("");
  };
  const download = async () => {
    setError(null);
    try { await api.pullLocal(model); await load(); } catch (e) { setError((e as Error).message); }
  };
  const bench = async () => {
    setBusy("bench"); setError(null);
    try { await api.benchLocal(); await load(); } catch (e) { setError((e as Error).message); }
    setBusy("");
  };

  const b = st?.bench;
  return (
    <div className="offline">
      <p className="hint">{offlineSummary(st)} Offline mode needs no key and nothing leaves this PC. Free voice calls work offline too.</p>
      {st && !st.running && (
        <p className="hint">Install Ollama from <a href="https://ollama.com/download" target="_blank" rel="noreferrer">ollama.com/download</a>, open it once, then press <b>check again</b>.</p>
      )}
      <label>Model
        <select value={model} onChange={(e) => setModel(e.target.value)}>
          {choices.map((id) => <option key={id} value={id}>{id}{label(id) ? ` · ${label(id)}` : ""}{st?.models.includes(id) ? " ✓" : ""}</option>)}
        </select>
      </label>
      <div className="row">
        {st?.running && !downloaded && pull?.state !== "downloading" && (
          <button className="pill-btn small" onClick={() => void download()}>download</button>
        )}
        {pull?.state === "downloading" && <span className="hint">downloading… {pullPercent(pull) ?? 0}% ({pull.status})</span>}
        {pull?.state === "failed" && <span className="hint error">{pull.error}</span>}
        <button className="pill-btn small" disabled={!st?.running || !downloaded || busy !== ""} onClick={() => void use()}>
          {st?.active && st.model === model ? "in use ✓" : busy === "use" ? "switching…" : "use offline brain"}
        </button>
        <button className="pill-btn ghost small" disabled={!st?.running || !downloaded || busy !== ""} onClick={() => void bench()}>
          {busy === "bench" ? "testing… (the first reply loads the model)" : "test speed"}
        </button>
        <button className="pill-btn ghost small" onClick={() => void load()}>check again</button>
      </div>
      {b && (
        <p className={`hint ${b.advice.verdict === "slow" ? "error" : ""}`}>
          Measured on this PC with {b.model}: a reply took {(b.warm.total_ms / 1000).toFixed(1)} s
          ({b.warm.tokens_per_s} tokens/s, reading her prompt {(b.warm.prompt_ms / 1000).toFixed(1)} s).
          First reply incl. loading: {(b.first.total_ms / 1000).toFixed(1)} s. {b.advice.message}
        </p>
      )}
      {error && <p className="hint error">{error}</p>}
    </div>
  );
}
