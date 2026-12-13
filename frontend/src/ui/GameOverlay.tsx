/**
 * The game overlay window's contents: Nami's face (the app's own 3D view, moved here),
 * what she's doing (listening / thinking / talking), a speech bubble with her last line,
 * and a few controls that appear on hover.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Stage } from "../avatar/stage";
import type { useNami } from "./useNami";
import { bubbleMs, bubbleText, OVERLAY_FPS, OVERLAY_SIZES, saveOverlaySize, type OverlaySize } from "./overlay";

type Nami = ReturnType<typeof useNami>;

interface Props {
  win: Window;
  onTop: boolean;
  stage: Stage | null;
  nami: Nami;
  size: OverlaySize;
  onSize: (s: OverlaySize) => void;
  onClose: () => void;
}

export function GameOverlay({ win, onTop, stage, nami, size, onSize, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null);
  // a container in the overlay's own document (React renders into it through a portal)
  const root = useMemo(() => {
    const el = win.document.createElement("div");
    el.className = "ov-root";
    return el;
  }, [win]);
  useEffect(() => {
    win.document.body.appendChild(root);
    return () => root.remove();
  }, [win, root]);

  useEffect(() => {
    if (!stage || !host.current) return;
    stage.attach(host.current, win, OVERLAY_FPS);
    nami.setClockWindow(win);
    return () => { nami.setClockWindow(null); stage.detach(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, win]);

  // closing the window (its X, or "back to tab") brings her back into the app
  useEffect(() => {
    const closed = () => onClose();
    win.addEventListener("pagehide", closed);
    return () => win.removeEventListener("pagehide", closed);
  }, [win, onClose]);

  // speech bubble: the live caption while she talks, then her last line for a few seconds
  const lastLine = [...nami.lines].reverse().find((l) => l.role === "assistant");
  const [shown, setShown] = useState<{ id: number; text: string } | null>(null);
  useEffect(() => {
    if (!lastLine) return;
    setShown({ id: lastLine.id, text: lastLine.text });
  }, [lastLine?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const talking = nami.phase === "speaking";
  useEffect(() => {
    if (!shown || talking) return;
    const id = win.setTimeout(() => setShown(null), bubbleMs(shown.text));
    return () => { try { win.clearTimeout(id); } catch { /* closed */ } };
  }, [shown, talking, win]);
  const bubble = nami.caption || shown?.text || "";

  const resize = (s: OverlaySize) => {
    const [w, h] = OVERLAY_SIZES[s];
    try { win.resizeBy(w - win.innerWidth, h - win.innerHeight); } catch { /* not allowed here */ }
    saveOverlaySize(s);
    onSize(s);
  };

  const inCall = nami.status === "live" || nami.status === "connecting";
  const phase = { listening: "listening", thinking: "thinking…", speaking: "", connecting: "", idle: "" }[nami.phase] ?? "";

  return createPortal(
    <div className={`ov ov-${size}`}>
      <div className="ov-view viewport" ref={host} />
      {phase && <div className={`ov-phase phase-${nami.phase}`}>{phase}</div>}
      {nami.sharing && (
        <button className="ov-watch" onClick={() => nami.stopScreen()} title="Nami is watching your shared screen. Click to stop.">
          🖥 watching
        </button>
      )}
      {bubble && <div className={`ov-bubble ${talking ? "talking" : ""}`}>{bubbleText(bubble)}</div>}
      <div className="ov-controls">
        {inCall && (
          <button className={`ov-btn ${nami.muted ? "off" : ""}`} onClick={() => nami.setMuted(!nami.muted)}
            title={nami.muted ? "Unmute your mic" : "Mute your mic"}>{nami.muted ? "🔇" : "🎙"}</button>
        )}
        {inCall ? (
          <button className="ov-btn end" onClick={nami.endCall} title="End the voice call">✆</button>
        ) : (
          <button className="ov-btn" onClick={() => void nami.startCall()}
            disabled={!nami.config?.realtime_available && !nami.config?.free_voice_available}
            title="Talk to Nami (voice call)">✆</button>
        )}
        <button className="ov-btn" onClick={nami.interrupt} title="Stop Nami talking">✋</button>
        <span className="ov-sep" />
        {(["small", "medium", "large"] as OverlaySize[]).map((s) => (
          <button key={s} className={`ov-btn size ${s === size ? "active" : ""}`} onClick={() => resize(s)}
            title={`${s} overlay`}>{s[0].toUpperCase()}</button>
        ))}
        <button className="ov-btn" onClick={onClose} title="Put Nami back in her room (closes the overlay)">⤢</button>
      </div>
      {!onTop && <div className="ov-note">This browser can't keep windows on top: use Edge or Chrome for that.</div>}
    </div>,
    root,
  );
}
