/**
 * 🪟 in the bottom bar: put Nami on the game, either see-through right on top of it (the
 * desk-overlay window: just her, no box, clicks go through to the game) or in the small
 * picture-in-picture window. Also runs the mirror that keeps the see-through Nami in step.
 */
import { useEffect, useRef, useState } from "react";
import type { Stage } from "../avatar/stage";
import type { ChatLine } from "../ui/useNami";
import { DeskMirror, deskStart, deskStatus, deskStop } from "./mirror";

interface Props {
  stage: React.RefObject<Stage | null>;
  lines: ChatLine[];
  caption: string;
  pipOpen: boolean;
  onPip: () => void;
}

export function DeskButton({ stage, lines, caption, pipOpen, onPip }: Props) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState("stopped");
  const [note, setNote] = useState("");
  const mirror = useRef<DeskMirror | null>(null);

  // the mirror sends nothing until an overlay is listening, so it can always be there
  useEffect(() => {
    let m: DeskMirror | null = null;
    const id = window.setInterval(() => {
      if (!m && stage.current) { m = new DeskMirror(stage.current); mirror.current = m; window.clearInterval(id); }
    }, 300);
    return () => { window.clearInterval(id); m?.dispose(); mirror.current = null; };
  }, [stage]);

  const last = [...lines].reverse().find((l) => l.role === "assistant");
  useEffect(() => { if (last) mirror.current?.say(last.text.replace(/^(🖥|🎮❓|🎮)\s*/u, "")); }, [last?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!caption) return;
    const id = window.setTimeout(() => mirror.current?.say(caption), 350);   // live captions grow word by word
    return () => window.clearTimeout(id);
  }, [caption]);

  // while it starts (first time: downloads the window app), show progress
  useEffect(() => {
    if (state !== "installing" && state !== "running") return;
    const id = window.setInterval(async () => {
      try {
        const s = await deskStatus();
        setState(s.state);
        if (s.state === "failed") setNote(s.error || "the overlay window didn't start");
        else if (s.state === "running") setNote(s.listeners ? "" : "opening…");
        else if (s.state === "stopped") setNote("");
      } catch { /* backend restarting */ }
    }, 1500);
    return () => window.clearInterval(id);
  }, [state]);

  const onGame = async () => {
    setOpen(false);
    if (state === "running") { await deskStop(); setState("stopped"); setNote(""); return; }
    try {
      const s = await deskStart();
      setState(s.state);
      setNote(s.installed ? "opening…" : "first time: downloading the overlay app (about 100 MB), this takes a minute or two…");
    } catch (e) { setState("failed"); setNote((e as Error).message); }
  };

  const onTop = state === "running" || state === "installing";
  return (
    <div className="desk-btn">
      <button className={`round-btn ${pipOpen || onTop ? "active" : ""}`} onClick={() => setOpen((o) => !o)}
        title="Put Nami on your game">🪟</button>
      {open && (
        <div className="desk-menu" role="menu">
          <button className="pill-btn" onClick={() => void onGame()}>
            {state === "running" ? "Take Nami off the game" : "On the game (see-through)"}
          </button>
          <div className="hint">Just Nami on top of your game; clicks go through to the game. Ctrl+Alt+N to move her, Ctrl+Alt+H to hide. Corners and sizes: right-click the NAMI tray icon.</div>
          <button className="pill-btn ghost" onClick={() => { setOpen(false); onPip(); }}>
            {pipOpen ? "Close the little window" : "Little window (picture-in-picture)"}
          </button>
          <div className="hint">Games in exclusive fullscreen hide both: use borderless or windowed mode.</div>
        </div>
      )}
      {note && <div className="desk-note">{note}</div>}
    </div>
  );
}
