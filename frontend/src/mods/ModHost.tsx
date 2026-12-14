/**
 * Starts the enabled script mods in their sandboxes, feeds them the events they asked for, and
 * shows their panels as plain text (never HTML). Expressions go through the same path as hers
 * (already validated in protocol.ts); notes go to the backend, which fences them in her prompt.
 */
import { useEffect, useRef } from "react";
import { t, useLang } from "../i18n";
import type { ExpressionEvent } from "../lib/types";
import { playBus } from "../play/bus";
import { permsFrom, toModEvent } from "./protocol";
import { modRuntime, modsApi, useModRuntime } from "./runtime";
import { ModSandbox } from "./sandbox";

export function ModHost(props: { express: (e: ExpressionEvent) => void; online: boolean }) {
  useLang();
  const rt = useModRuntime();
  const running = useRef(new Map<string, ModSandbox>());
  const express = useRef(props.express);
  express.current = props.express;

  // (re)start the right set of mods whenever the backend says something changed
  useEffect(() => {
    if (!props.online) return;
    let cancelled = false;
    const sandboxes = running.current;
    modsApi.list().then(async (v) => {
      const want = new Set(v.safe_mode ? [] : v.mods.filter((m) => m.type === "script" && m.enabled).map((m) => m.id));
      for (const [id, sb] of sandboxes) {
        if (!want.has(id)) { sb.stop(); sandboxes.delete(id); modRuntime.clear(id); }
      }
      for (const id of want) {
        if (cancelled || sandboxes.has(id)) continue;
        const was = modRuntime.get().states[id];
        if (was?.state === "dead" && was.why !== "stopped") continue;   // stopped for misbehaving: needs "restart"
        try {
          const s = await modsApi.script(id);
          if (cancelled) return;
          const perms = permsFrom(s.permissions);
          const sb = new ModSandbox({
            id, title: s.title, code: s.code, perms,
            onState: (st) => {
              modRuntime.setState(id, st);
              if (st.state === "dead") { sandboxes.delete(id); modRuntime.setPanel(id, s.title, null); }
            },
            onAction: (a) => {
              if (a.kind === "panel") modRuntime.setPanel(id, s.title, a.panel);
              else if (a.kind === "expression") express.current(a.expression);
              else if (a.kind === "context") void modsApi.context(id, a.text).catch(() => {});
              else console.info(`[mod ${s.title}] ${a.text}`);
            },
          });
          sandboxes.set(id, sb);
          sb.start();
        } catch { /* turned off meanwhile, or safe mode */ }
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [props.online, rt.version]);

  // stop everything when NAMI closes this view
  useEffect(() => () => { for (const sb of running.current.values()) sb.stop(); running.current.clear(); }, []);

  // events: chat lines and game moments, only to mods that asked for them
  useEffect(() => playBus.on((e) => {
    const ev = toModEvent(e);
    if (!ev) return;
    for (const sb of running.current.values()) sb.send(ev.name, ev.data);
  }), []);

  const panels = Object.entries(rt.panels);
  if (!panels.length) return null;
  return (
    <div className="mod-panels">
      {panels.map(([id, { title, panel }]) => (
        <div key={id} className="mod-panel" role="status">
          <header>
            <b>{panel.title || title}</b>
            <button className="icon-btn small" aria-label={t("drawer.close")} onClick={() => modRuntime.setPanel(id, title, null)}>✕</button>
          </header>
          {panel.text && <p>{panel.text}</p>}
          {panel.buttons.length > 0 && (
            <div className="mod-buttons">
              {panel.buttons.map((b) => (
                <button key={b.id} className="pill-btn small ghost" onClick={() => running.current.get(id)?.send("ui.click", { id: b.id })}>{b.label}</button>
              ))}
            </div>
          )}
          <small className="muted">🧩 {t("mods.panelFrom", { title })}</small>
        </div>
      ))}
    </div>
  );
}
