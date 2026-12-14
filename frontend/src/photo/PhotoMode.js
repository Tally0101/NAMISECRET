import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 📸 Photo mode (idea 3): pause Nami, pick a pose and a face, move the camera, add a filter
 * or a frame, then save a picture or a wallpaper to Pictures/NAMI. A small "made with NAMI"
 * tag sits in the corner. Drag the picture to turn around her, scroll to zoom.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MOVE_LABELS, MOVE_NAMES, PHOTO_POSE_NAMES, PHOTO_POSES } from "../avatar/moves";
import { composePhoto, drawDecor, toPngBlob } from "./compose";
import { dragOrbit, FILTERS, FORMATS, FRAMES, frameLayout, guideRect, outputSize, PHOTO_FACES, SHOT_PRESETS, shareText, siteHost, toView, zoomOrbit, } from "./photo";
import { photoApi } from "./photoApi";
import "./photo.css";
const TOP = 52; // the photo mode title bar
export function PhotoMode(props) {
    const { stage } = props;
    const [tab, setTab] = useState("pose");
    const [orbit, setOrbitState] = useState(() => stage.enterPhoto());
    const [frozen, setFrozen] = useState(false);
    const [pose, setPose] = useState(null);
    const [face, setFace] = useState(null);
    const [filter, setFilter] = useState("none");
    const [frame, setFrame] = useState("none");
    const [format, setFormat] = useState("picture");
    const [site, setSite] = useState(null);
    const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight, panel: 200 });
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState(null);
    const [note, setNote] = useState(null);
    const panel = useRef(null);
    const preview = useRef(null);
    const drag = useRef(null);
    const setOrbit = useCallback((o) => { stage.setPhotoOrbit(o); setOrbitState(o); }, [stage]);
    const close = useCallback(() => { stage.canvas.style.filter = ""; stage.exitPhoto(); props.onClose(); }, [stage, props]);
    useEffect(() => { photoApi.site().then(setSite).catch(() => { }); }, []);
    useEffect(() => () => { stage.canvas.style.filter = ""; if (stage.photoActive)
        stage.exitPhoto(); }, [stage]);
    useEffect(() => { stage.setPhotoFrozen(frozen); }, [stage, frozen]);
    useEffect(() => { stage.setPhotoPose(pose); }, [stage, pose]);
    useEffect(() => { stage.setPhotoFace(face); }, [stage, face]);
    useEffect(() => { stage.canvas.style.filter = FILTERS.find((f) => f.id === filter)?.css.replace("none", "") ?? ""; }, [stage, filter]);
    // the part of the window above the panel is the viewfinder
    useLayoutEffect(() => {
        const measure = () => setView({ w: window.innerWidth, h: window.innerHeight, panel: panel.current?.offsetHeight ?? 200 });
        measure();
        const ro = new ResizeObserver(measure);
        if (panel.current)
            ro.observe(panel.current);
        window.addEventListener("resize", measure);
        return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
    }, []);
    const area = { x: 0, y: TOP, w: view.w, h: Math.max(80, view.h - TOP - view.panel) };
    const out = format === "picture" ? outputSize("picture", area.w, area.h) : outputSize(format, view.w, view.h);
    const g = guideRect(area.w, area.h, out.w, out.h, 12);
    const box = { x: area.x + g.x, y: area.y + g.y, w: g.w, h: g.h };
    useEffect(() => { stage.setPhotoArea(area.y + area.h / 2); }, [stage, area.y, area.h]);
    // live preview of the frame, filter wash and tag, drawn exactly like the saved picture
    useEffect(() => {
        const c = preview.current;
        if (!c)
            return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        c.width = Math.round(box.w * dpr);
        c.height = Math.round(box.h * dpr);
        const ctx = c.getContext("2d");
        if (!ctx)
            return;
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.save();
        ctx.scale(c.width / out.w, c.height / out.h);
        drawDecor(ctx, out.w, out.h, { filter, frame, date: new Date(), site: siteHost(site), name: props.name });
        ctx.restore();
    }, [box.w, box.h, out.w, out.h, filter, frame, site, props.name]);
    const take = async () => {
        if (busy)
            return;
        setBusy(true);
        setNote(null);
        try {
            const layout = frameLayout(frame, out.w, out.h);
            const crop = toView(layout.photo, box, out.w);
            const shot = stage.capturePhoto(Math.round(layout.photo.w), Math.round(layout.photo.h), crop);
            const pic = composePhoto(shot, out.w, out.h, { filter, frame, date: new Date(), site: siteHost(site), name: props.name });
            const blob = await toPngBlob(pic);
            const res = await photoApi.save(blob, format === "picture" ? "photo" : format);
            if (saved)
                URL.revokeObjectURL(saved.url);
            const list = await photoApi.list().catch(() => null);
            setSaved({ photo: res, url: URL.createObjectURL(blob), blob, wallpaper: !!list?.wallpaper });
            if (res.unlocked?.length)
                setNote(res.unlocked.map((a) => `🏆 Trophy unlocked: ${a.icon} ${a.title}`).join(" · "));
        }
        catch (e) {
            setNote(`Couldn't save: ${e.message}`);
        }
        finally {
            setBusy(false);
        }
    };
    const copyPicture = async () => {
        if (!saved)
            return;
        try {
            await navigator.clipboard.write([new ClipboardItem({ "image/png": saved.blob })]);
            setNote("📋 Picture copied: paste it into Discord or anywhere.");
        }
        catch {
            setNote("This browser can't copy pictures. Use “open folder” instead.");
        }
    };
    const copyShare = () => navigator.clipboard?.writeText(shareText("photo", site))
        .then(() => setNote("📋 Share text copied")).catch(() => setNote(shareText("photo", site)));
    const setWallpaper = () => saved && photoApi.wallpaper(saved.photo.file)
        .then((r) => setNote(r.ok ? "🖥 It's your PC wallpaper now." : "Windows didn't accept it."))
        .catch((e) => setNote(`Couldn't set it: ${e.message}`));
    // keys: Space pauses, Enter saves, Esc leaves (typing in a field never triggers them)
    useEffect(() => {
        const onKey = (e) => {
            const t = e.target;
            if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) && t.type !== "range")
                return;
            if (e.key === "Escape") {
                e.stopImmediatePropagation();
                if (saved)
                    setSaved(null);
                else
                    close();
            }
            else if (e.key === " ") {
                e.preventDefault();
                setFrozen((f) => !f);
            }
            else if (e.key === "Enter") {
                e.preventDefault();
                void take();
            }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    });
    const onPointerDown = (e) => {
        if (e.button !== 0)
            return;
        e.target.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, o: orbit };
    };
    const onPointerMove = (e) => {
        const d = drag.current;
        if (d)
            setOrbit(dragOrbit(d.o, e.clientX - d.x, e.clientY - d.y, view.h));
    };
    const onWheel = (e) => setOrbit(zoomOrbit(orbit, e.deltaY));
    const slider = (label, key, min, max, step = 0.01, invert = false) => (_jsxs("label", { className: "photo-slider", children: [_jsx("span", { children: label }), _jsx("input", { type: "range", min: min, max: max, step: step, value: invert ? -orbit[key] : orbit[key], onChange: (e) => setOrbit({ ...orbit, [key]: invert ? -Number(e.target.value) : Number(e.target.value) }) })] }));
    const chip = (on, label, onClick, title) => (_jsx("button", { className: `photo-chip ${on ? "on" : ""}`, onClick: onClick, title: title, children: label }, label));
    return (_jsxs("div", { className: "photo-mode", "aria-label": "Photo mode", children: [_jsx("div", { className: "photo-drag", onPointerDown: onPointerDown, onPointerMove: onPointerMove, onPointerUp: () => { drag.current = null; }, onPointerCancel: () => { drag.current = null; }, onWheel: onWheel }), _jsx("div", { className: "photo-guide", style: { left: box.x, top: box.y, width: box.w, height: box.h }, children: _jsx("canvas", { ref: preview, className: "photo-preview" }) }), _jsxs("header", { className: "photo-top", children: [_jsx("b", { children: "\uD83D\uDCF8 Photo mode" }), _jsx("span", { className: "hint", children: "drag to turn around her \u00B7 scroll to zoom \u00B7 Space pauses \u00B7 Enter saves" }), _jsx("button", { className: `pill-btn ${frozen ? "" : "ghost"}`, onClick: () => setFrozen((f) => !f), children: frozen ? "▶ resume" : "⏸ pause" }), _jsx("button", { className: "pill-btn ghost", onClick: close, children: "\u2715 done" })] }), _jsxs("div", { className: "photo-panel", ref: panel, children: [_jsx("nav", { className: "photo-tabs", children: ["pose", "face", "camera", "look", "save"].map((t) => _jsx("button", { className: tab === t ? "on" : "", onClick: () => setTab(t), children: { pose: "🤸 pose", face: "😊 face", camera: "🎥 camera", look: "🎨 filter & frame", save: "💾 size" }[t] }, t)) }), _jsxs("div", { className: "photo-row", children: [tab === "pose" && _jsxs(_Fragment, { children: [chip(pose === null, "🧍 as she is", () => setPose(null)), PHOTO_POSE_NAMES.map((n) => chip(pose === n, PHOTO_POSES[n].label, () => setPose(n))), _jsx("span", { className: "photo-sep" }), MOVE_NAMES.filter((n) => n !== "pet").map((n) => chip(false, MOVE_LABELS[n] ?? n, () => {
                                        setPose(null);
                                        setFrozen(false);
                                        stage.director.playMove(n);
                                    }, "Play this move, then press ⏸ pause at the moment you like"))] }), tab === "face" && _jsxs(_Fragment, { children: [chip(face === null, "🙂 natural", () => setFace(null)), PHOTO_FACES.map((f) => chip(face === f.id, f.label, () => setFace(f.id)))] }), tab === "camera" && _jsxs(_Fragment, { children: [chip(false, "👤 face", () => setOrbit({ ...SHOT_PRESETS.face })), chip(false, "🧍 half body", () => setOrbit({ ...SHOT_PRESETS.half })), chip(false, "🚶 full body", () => setOrbit({ ...SHOT_PRESETS.full })), slider("turn", "yaw", -3.14, 3.14), slider("angle", "pitch", -0.35, 0.9), slider("zoom", "dist", -4.2, -0.55, 0.01, true), slider("aim", "height", -1.3, 0.25), slider("tilt", "roll", -0.35, 0.35)] }), tab === "look" && _jsxs(_Fragment, { children: [FILTERS.map((f) => chip(filter === f.id, f.id === "none" ? "no filter" : f.label, () => setFilter(f.id), `${f.pack} pack`)), _jsx("span", { className: "photo-sep" }), FRAMES.map((f) => chip(frame === f.id, f.id === "none" ? "no frame" : f.label, () => setFrame(f.id), `${f.pack} pack`))] }), tab === "save" && FORMATS.map((f) => chip(format === f.id, f.label, () => setFormat(f.id), f.hint))] }), _jsxs("div", { className: "photo-actions", children: [_jsxs("span", { className: "hint", children: [out.w, " \u00D7 ", out.h, " \u00B7 saved to Pictures/NAMI"] }), note && _jsx("span", { className: "photo-note", children: note }), _jsx("button", { className: "pill-btn photo-shoot", disabled: busy, onClick: () => void take(), children: busy ? "saving…" : "📸 save picture" })] })] }), saved && (_jsxs("div", { className: "photo-saved", role: "dialog", "aria-label": "Picture saved", children: [_jsx("img", { src: saved.url, alt: "The picture you just saved" }), _jsxs("p", { children: ["Saved ", _jsx("code", { children: saved.photo.file })] }), _jsxs("div", { className: "photo-saved-actions", children: [_jsx("button", { className: "pill-btn", onClick: () => void copyPicture(), children: "\uD83D\uDCCB copy picture" }), _jsx("button", { className: "pill-btn ghost", onClick: () => void copyShare(), children: "\uD83D\uDD17 copy share text" }), _jsx("button", { className: "pill-btn ghost", onClick: () => void photoApi.openFolder().then((r) => { if (!r.opened)
                                    setNote(`Folder: ${r.folder}`); }), children: "\uD83D\uDCC2 open folder" }), saved.wallpaper && saved.photo.format === "desktop" &&
                                _jsx("button", { className: "pill-btn ghost", onClick: () => void setWallpaper(), children: "\uD83D\uDDA5 set as PC wallpaper" }), _jsx("button", { className: "pill-btn ghost", onClick: () => setSaved(null), children: "take another" })] }), saved.photo.format === "phone" && _jsx("p", { className: "hint", children: "Phone wallpaper: send it to your phone (or open the folder) and set it from your phone's gallery." })] }))] }));
}
