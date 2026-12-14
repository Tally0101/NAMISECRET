/**
 * 👗 → 🧩 Mods: the mods that came in .namipack files. Turn each on or off, remove it, or flip
 * safe mode to turn them all off at once (nothing is deleted). Script mods show exactly what
 * they're allowed to do and whether they're running. Backend: backend/nami/mods.py.
 */
import { useCallback, useEffect, useState } from "react";
import { t, useLang, type Key } from "../i18n";
import { modRuntime, modsApi, useModRuntime, type ModInfo, type ModsView } from "../mods/runtime";
import type { ModRunState } from "../mods/sandbox";

export function permText(p: ModInfo["permissions"]): string[] {
  if (!p) return [];
  return [...p.events.map((e) => t(`perm.${e}` as Key)), ...p.outputs.map((o) => t(`perm.${o}` as Key))];
}

function runText(s: ModRunState | undefined): string | null {
  if (!s) return null;
  if (s.state === "running") return t("mods.running");
  if (s.state !== "dead" || s.why === "stopped") return null;
  const why = s.why === "slow" ? t("mods.killedSlow") : s.why === "spam" ? t("mods.killedSpam") : t("mods.killedError");
  return t("mods.stopped", { why });
}

export function ModsTab() {
  useLang();
  const rt = useModRuntime();
  const [view, setView] = useState<ModsView | null>(null);
  const [err, setErr] = useState("");
  const refresh = useCallback(() => {
    modsApi.list().then((v) => { setView(v); setErr(""); }).catch((e: Error) => setErr(e.message));
  }, []);
  useEffect(refresh, [refresh, rt.version]);

  const act = async (p: Promise<ModsView>) => {
    try { setView(await p); modRuntime.changed(); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <div className="mods-tab">
      <p className="hint">{t("mods.intro")}</p>
      {err && <p className="hint warn">{err}</p>}
      {view && (
        <>
          <label className="check">
            <input type="checkbox" checked={view.safe_mode} disabled={view.forced_safe}
              onChange={(e) => void act(modsApi.safeMode(e.target.checked))} />
            {t("mods.safeMode")}
          </label>
          <p className="hint">{view.forced_safe ? t("mods.forced") : t("mods.safeHint")}</p>
          {view.mods.length === 0 && <p className="hint">{t("mods.none")}</p>}
          {view.mods.map((m) => {
            const run = m.type === "script" && m.enabled && !view.safe_mode ? runText(rt.states[m.id]) : null;
            const dead = rt.states[m.id]?.state === "dead" && rt.states[m.id]?.why !== "stopped";
            return (
              <div key={m.id} className={`workshop-item mod-item ${m.enabled && !view.safe_mode ? "" : "off"}`}>
                <label>
                  <input type="checkbox" checked={m.enabled} disabled={view.safe_mode}
                    onChange={(e) => void act(modsApi.toggle(m.id, e.target.checked))} />
                  <b>{m.name}</b> <small>{t("mods.by", { creator: m.creator })} · {m.title}</small>
                </label>
                <p className="hint">
                  {m.type === "game_profile" ? t("mods.kind.game_profile", { game: m.game ?? m.name })
                    : m.type === "dialogue_pack" ? t("mods.kind.dialogue_pack", { n: m.lines ?? 0 })
                    : t("mods.kind.script")}
                  {run ? ` · ${run}` : ""}
                  {dead && <> <button className="pill-btn small ghost" onClick={() => { modRuntime.clear(m.id); modRuntime.changed(); }}>{t("mods.restart")}</button></>}
                </p>
                {m.type === "script" && <p className="hint">{t("mods.can", { list: permText(m.permissions).join("; ") })}</p>}
                <button className="pill-btn small ghost" onClick={() => void act(modsApi.remove(m.id))}>{t("mods.remove")}</button>
              </div>
            );
          })}
          <p className="hint">{t("mods.make")}</p>
        </>
      )}
    </div>
  );
}
