/**
 * 📸 Photo mode (idea 3): pause Nami, pick a pose and a face, move the camera, add a filter
 * or a frame, then save a picture or a wallpaper to Pictures/NAMI. A small "made with NAMI"
 * tag sits in the corner. Drag the picture to turn around her, scroll to zoom.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Stage } from "../avatar/stage";
import { MOVE_LABELS, MOVE_NAMES, PHOTO_POSE_NAMES, PHOTO_POSES } from "../avatar/moves";
import type { Emotion } from "../lib/types";
import { composePhoto, drawDecor, toPngBlob } from "./compose";
import {
  dragOrbit, FILTERS, FORMATS, FRAMES, frameLayout, guideRect, outputSize, PHOTO_FACES, SHOT_PRESETS, shareText, siteHost,
  toView, zoomOrbit, type FilterId, type FormatId, type FrameId, type Orbit, type Rect,
} from "./photo";
import { photoApi, type SavedPhoto } from "./photoApi";
import "./photo.css";

type Tab = "pose" | "face" | "camera" | "look" | "save";
const TOP = 52;   // the photo mode title bar

export function PhotoMode(props: { stage: Stage; name: string; onClose: () => void }) {
  const { stage } = props;
  const [tab, setTab] = useState<Tab>("pose");
  const [orbit, setOrbitState] = useState<Orbit>(() => stage.enterPhoto());
  const [frozen, setFrozen] = useState(false);
  const [pose, setPose] = useState<string | null>(null);
  const [face, setFace] = useState<Emotion | null>(null);
  const [filter, setFilter] = useState<FilterId>("none");
  const [frame, setFrame] = useState<FrameId>("none");
  const [format, setFormat] = useState<FormatId>("picture");
  const [site, setSite] = useState<string | null>(null);
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight, panel: 200 });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ photo: SavedPhoto; url: string; blob: Blob; wallpaper: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; o: Orbit } | null>(null);

  const setOrbit = useCallback((o: Orbit) => { stage.setPhotoOrbit(o); setOrbitState(o); }, [stage]);
  const close = useCallback(() => { stage.canvas.style.filter = ""; stage.exitPhoto(); props.onClose(); }, [stage, props]);

  useEffect(() => { photoApi.site().then(setSite).catch(() => {}); }, []);
  useEffect(() => () => { stage.canvas.style.filter = ""; if (stage.photoActive) stage.exitPhoto(); }, [stage]);
  useEffect(() => { stage.setPhotoFrozen(frozen); }, [stage, frozen]);
  useEffect(() => { stage.setPhotoPose(pose); }, [stage, pose]);
  useEffect(() => { stage.setPhotoFace(face); }, [stage, face]);
  useEffect(() => { stage.canvas.style.filter = FILTERS.find((f) => f.id === filter)?.css.replace("none", "") ?? ""; }, [stage, filter]);

  // the part of the window above the panel is the viewfinder
  useLayoutEffect(() => {
    const measure = () => setView({ w: window.innerWidth, h: window.innerHeight, panel: panel.current?.offsetHeight ?? 200 });
    measure();
    const ro = new ResizeObserver(measure);
    if (panel.current) ro.observe(panel.current);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, []);
  const area: Rect = { x: 0, y: TOP, w: view.w, h: Math.max(80, view.h - TOP - view.panel) };
  const out = format === "picture" ? outputSize("picture", area.w, area.h) : outputSize(format, view.w, view.h);
  const g = guideRect(area.w, area.h, out.w, out.h, 12);
  const box: Rect = { x: area.x + g.x, y: area.y + g.y, w: g.w, h: g.h };
  useEffect(() => { stage.setPhotoArea(area.y + area.h / 2); }, [stage, area.y, area.h]);

  // live preview of the frame, filter wash and tag, drawn exactly like the saved picture
  useEffect(() => {
    const c = preview.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(box.w * dpr);
    c.height = Math.round(box.h * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.save();
    ctx.scale(c.width / out.w, c.height / out.h);
    drawDecor(ctx, out.w, out.h, { filter, frame, date: new Date(), site: siteHost(site), name: props.name });
    ctx.restore();
  }, [box.w, box.h, out.w, out.h, filter, frame, site, props.name]);

  const take = async () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const layout = frameLayout(frame, out.w, out.h);
      const crop = toView(layout.photo, box, out.w);
      const shot = stage.capturePhoto(Math.round(layout.photo.w), Math.round(layout.photo.h), crop);
      const pic = composePhoto(shot, out.w, out.h, { filter, frame, date: new Date(), site: siteHost(site), name: props.name });
      const blob = await toPngBlob(pic);
      const res = await photoApi.save(blob, format === "picture" ? "photo" : format);
      if (saved) URL.revokeObjectURL(saved.url);
      const list = await photoApi.list().catch(() => null);
      setSaved({ photo: res, url: URL.createObjectURL(blob), blob, wallpaper: !!list?.wallpaper });
      if (res.unlocked?.length) setNote(res.unlocked.map((a) => `🏆 Trophy unlocked: ${a.icon} ${a.title}`).join(" · "));
    } catch (e) {
      setNote(`Couldn't save: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const copyPicture = async () => {
    if (!saved) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": saved.blob })]);
      setNote("📋 Picture copied: paste it into Discord or anywhere.");
    } catch { setNote("This browser can't copy pictures. Use “open folder” instead."); }
  };
  const copyShare = () => navigator.clipboard?.writeText(shareText("photo", site))
    .then(() => setNote("📋 Share text copied")).catch(() => setNote(shareText("photo", site)));
  const setWallpaper = () => saved && photoApi.wallpaper(saved.photo.file)
    .then((r) => setNote(r.ok ? "🖥 It's your PC wallpaper now." : "Windows didn't accept it."))
    .catch((e) => setNote(`Couldn't set it: ${(e as Error).message}`));

  // keys: Space pauses, Enter saves, Esc leaves (typing in a field never triggers them)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) && (t as HTMLInputElement).type !== "range") return;
      if (e.key === "Escape") { e.stopImmediatePropagation(); if (saved) setSaved(null); else close(); }
      else if (e.key === " ") { e.preventDefault(); setFrozen((f) => !f); }
      else if (e.key === "Enter") { e.preventDefault(); void take(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, o: orbit };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d) setOrbit(dragOrbit(d.o, e.clientX - d.x, e.clientY - d.y, view.h));
  };
  const onWheel = (e: React.WheelEvent) => setOrbit(zoomOrbit(orbit, e.deltaY));

  const slider = (label: string, key: keyof Orbit, min: number, max: number, step = 0.01, invert = false) => (
    <label className="photo-slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={invert ? -orbit[key] : orbit[key]}
        onChange={(e) => setOrbit({ ...orbit, [key]: invert ? -Number(e.target.value) : Number(e.target.value) })} />
    </label>
  );
  const chip = (on: boolean, label: string, onClick: () => void, title?: string) => (
    <button key={label} className={`photo-chip ${on ? "on" : ""}`} onClick={onClick} title={title}>{label}</button>
  );

  return (
    <div className="photo-mode" aria-label="Photo mode">
      <div className="photo-drag" onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onWheel={onWheel} />
      <div className="photo-guide" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
        <canvas ref={preview} className="photo-preview" />
      </div>
      <header className="photo-top">
        <b>📸 Photo mode</b>
        <span className="hint">drag to turn around her · scroll to zoom · Space pauses · Enter saves</span>
        <button className={`pill-btn ${frozen ? "" : "ghost"}`} onClick={() => setFrozen((f) => !f)}>{frozen ? "▶ resume" : "⏸ pause"}</button>
        <button className="pill-btn ghost" onClick={close}>✕ done</button>
      </header>

      <div className="photo-panel" ref={panel}>
        <nav className="photo-tabs">
          {(["pose", "face", "camera", "look", "save"] as Tab[]).map((t) =>
            <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {{ pose: "🤸 pose", face: "😊 face", camera: "🎥 camera", look: "🎨 filter & frame", save: "💾 size" }[t]}
            </button>)}
        </nav>
        <div className="photo-row">
          {tab === "pose" && <>
            {chip(pose === null, "🧍 as she is", () => setPose(null))}
            {PHOTO_POSE_NAMES.map((n) => chip(pose === n, PHOTO_POSES[n].label, () => setPose(n)))}
            <span className="photo-sep" />
            {MOVE_NAMES.filter((n) => n !== "pet").map((n) => chip(false, MOVE_LABELS[n] ?? n, () => {
              setPose(null); setFrozen(false); stage.director.playMove(n);
            }, "Play this move, then press ⏸ pause at the moment you like"))}
          </>}
          {tab === "face" && <>
            {chip(face === null, "🙂 natural", () => setFace(null))}
            {PHOTO_FACES.map((f) => chip(face === f.id, f.label, () => setFace(f.id)))}
          </>}
          {tab === "camera" && <>
            {chip(false, "👤 face", () => setOrbit({ ...SHOT_PRESETS.face }))}
            {chip(false, "🧍 half body", () => setOrbit({ ...SHOT_PRESETS.half }))}
            {chip(false, "🚶 full body", () => setOrbit({ ...SHOT_PRESETS.full }))}
            {slider("turn", "yaw", -3.14, 3.14)}
            {slider("angle", "pitch", -0.35, 0.9)}
            {slider("zoom", "dist", -4.2, -0.55, 0.01, true)}
            {slider("aim", "height", -1.3, 0.25)}
            {slider("tilt", "roll", -0.35, 0.35)}
          </>}
          {tab === "look" && <>
            {FILTERS.map((f) => chip(filter === f.id, f.id === "none" ? "no filter" : f.label, () => setFilter(f.id), `${f.pack} pack`))}
            <span className="photo-sep" />
            {FRAMES.map((f) => chip(frame === f.id, f.id === "none" ? "no frame" : f.label, () => setFrame(f.id), `${f.pack} pack`))}
          </>}
          {tab === "save" && FORMATS.map((f) => chip(format === f.id, f.label, () => setFormat(f.id), f.hint))}
        </div>
        <div className="photo-actions">
          <span className="hint">{out.w} × {out.h} · saved to Pictures/NAMI</span>
          {note && <span className="photo-note">{note}</span>}
          <button className="pill-btn photo-shoot" disabled={busy} onClick={() => void take()}>{busy ? "saving…" : "📸 save picture"}</button>
        </div>
      </div>

      {saved && (
        <div className="photo-saved" role="dialog" aria-label="Picture saved">
          <img src={saved.url} alt="The picture you just saved" />
          <p>Saved <code>{saved.photo.file}</code></p>
          <div className="photo-saved-actions">
            <button className="pill-btn" onClick={() => void copyPicture()}>📋 copy picture</button>
            <button className="pill-btn ghost" onClick={() => void copyShare()}>🔗 copy share text</button>
            <button className="pill-btn ghost" onClick={() => void photoApi.openFolder().then((r) => { if (!r.opened) setNote(`Folder: ${r.folder}`); })}>📂 open folder</button>
            {saved.wallpaper && saved.photo.format === "desktop" &&
              <button className="pill-btn ghost" onClick={() => void setWallpaper()}>🖥 set as PC wallpaper</button>}
            <button className="pill-btn ghost" onClick={() => setSaved(null)}>take another</button>
          </div>
          {saved.photo.format === "phone" && <p className="hint">Phone wallpaper: send it to your phone (or open the folder) and set it from your phone's gallery.</p>}
        </div>
      )}
    </div>
  );
}

