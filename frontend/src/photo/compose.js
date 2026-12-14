/**
 * Photo mode drawing (2D canvas): filter overlays, frames and the "made with NAMI" tag.
 * The same drawDecor() paints the live preview (over the 3D view, photo area left clear)
 * and the saved picture (over the captured 3D image), so what you see is what you save.
 */
import { FILTERS, frameLayout, TAG_TEXT } from "./photo";
const PINK = "#ff5fb8", CYAN = "#58e6ff";
function roundRect(g, r, rad) {
    g.beginPath();
    g.roundRect(r.x, r.y, r.w, r.h, rad);
}
function star(g, x, y, r, color) {
    g.save();
    g.fillStyle = color;
    g.shadowColor = color;
    g.shadowBlur = r * 0.8;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4, rr = i % 2 ? r * 0.28 : r;
        g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
    g.restore();
}
function heart(g, x, y, s, color, alpha = 1) {
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x, y + s * 0.3);
    g.bezierCurveTo(x, y, x - s * 0.5, y, x - s * 0.5, y + s * 0.3);
    g.bezierCurveTo(x - s * 0.5, y + s * 0.6, x, y + s * 0.8, x, y + s);
    g.bezierCurveTo(x, y + s * 0.8, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3);
    g.bezierCurveTo(x + s * 0.5, y, x, y, x, y + s * 0.3);
    g.fill();
    g.restore();
}
/** Colour washes and vignettes that go with a filter (inside the photo area only). */
function filterOverlay(g, p, filter) {
    const f = FILTERS.find((x) => x.id === filter);
    if (!f?.overlay)
        return;
    g.save();
    g.beginPath();
    g.rect(p.x, p.y, p.w, p.h);
    g.clip();
    if (f.overlay === "vignette") {
        const r = Math.hypot(p.w, p.h) / 2;
        const v = g.createRadialGradient(p.x + p.w / 2, p.y + p.h / 2, r * 0.45, p.x + p.w / 2, p.y + p.h / 2, r);
        v.addColorStop(0, "rgba(0,0,0,0)");
        v.addColorStop(1, "rgba(0,0,0,0.55)");
        g.fillStyle = v;
    }
    else {
        const lin = g.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
        const c = f.overlay === "pink" ? "255,120,200" : "80,140,255";
        lin.addColorStop(0, `rgba(${c},0.22)`);
        lin.addColorStop(0.6, `rgba(${c},0.06)`);
        lin.addColorStop(1, `rgba(${c},0.18)`);
        g.fillStyle = lin;
    }
    g.fillRect(p.x, p.y, p.w, p.h);
    g.restore();
}
function drawFrame(g, W, H, o) {
    const u = Math.min(W, H);
    const { photo, caption } = frameLayout(o.frame, W, H);
    switch (o.frame) {
        case "polaroid": {
            g.save();
            g.fillStyle = "#fbf8f3";
            g.beginPath();
            g.rect(0, 0, W, H);
            g.rect(photo.x, photo.y, photo.w, photo.h);
            g.fill("evenodd");
            if (caption) {
                g.fillStyle = "#3a2b4a";
                g.font = `italic 600 ${Math.round(caption.h * 0.3)}px "Segoe Print", "Comic Sans MS", cursive`;
                g.textAlign = "left";
                g.textBaseline = "middle";
                const day = o.date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
                g.fillText(`${o.name} ♡ ${day}`, caption.x + caption.h * 0.15, caption.y + caption.h * 0.5);
            }
            g.restore();
            break;
        }
        case "film": {
            g.save();
            g.fillStyle = "#121014";
            g.fillRect(0, 0, W, photo.y);
            g.fillRect(0, photo.y + photo.h, W, H - photo.y - photo.h);
            g.fillStyle = "#f4ead8";
            const hole = photo.y * 0.42, gap = hole * 1.9;
            for (let x = gap / 2; x < W; x += gap) {
                roundRect(g, { x, y: (photo.y - hole) / 2, w: hole * 0.9, h: hole }, hole * 0.2);
                g.fill();
                roundRect(g, { x, y: photo.y + photo.h + (photo.y - hole) / 2, w: hole * 0.9, h: hole }, hole * 0.2);
                g.fill();
            }
            g.restore();
            break;
        }
        case "neon": {
            g.save();
            const inset = u * 0.035;
            g.lineWidth = u * 0.012;
            for (const [c, k] of [[PINK, 0], [CYAN, 1]]) {
                g.strokeStyle = c;
                g.shadowColor = c;
                g.shadowBlur = u * 0.03;
                roundRect(g, { x: inset + k * u * 0.018, y: inset + k * u * 0.018, w: W - 2 * inset - k * u * 0.036, h: H - 2 * inset - k * u * 0.036 }, u * 0.04);
                g.stroke();
            }
            g.restore();
            break;
        }
        case "sparkle": {
            const r = u * 0.035;
            const spots = [
                [0.07, 0.08, 1, "#fff6a8"], [0.15, 0.05, 0.55, CYAN], [0.05, 0.17, 0.5, PINK],
                [0.93, 0.92, 1, "#fff6a8"], [0.85, 0.95, 0.55, PINK], [0.95, 0.83, 0.5, CYAN],
                [0.92, 0.07, 0.6, PINK], [0.08, 0.93, 0.6, CYAN],
            ];
            for (const [fx, fy, s, c] of spots)
                star(g, W * fx, H * fy, r * s * 1.4, c);
            break;
        }
        case "hearts": {
            const s = u * 0.07;
            const spots = [
                [0.07, 0.05, 1, 0.95], [0.16, 0.03, 0.6, 0.8], [0.04, 0.14, 0.55, 0.75],
                [0.93, 0.86, 1, 0.95], [0.84, 0.9, 0.6, 0.8], [0.96, 0.78, 0.5, 0.75], [0.92, 0.04, 0.5, 0.7],
            ];
            for (const [fx, fy, k, a] of spots)
                heart(g, W * fx, H * fy, s * k, PINK, a);
            break;
        }
        case "cover": {
            g.save();
            const big = Math.round(Math.min(W * 0.26, H * 0.16));
            g.textAlign = "center";
            g.textBaseline = "top";
            g.font = `900 ${big}px "Arial Black", Impact, sans-serif`;
            g.fillStyle = "#fff";
            g.shadowColor = "rgba(255,60,170,0.9)";
            g.shadowBlur = big * 0.15;
            g.fillText("NAMI", W / 2, H * 0.025);
            g.shadowBlur = 0;
            g.textAlign = "left";
            const small = Math.round(u * 0.04);
            g.font = `800 ${small}px "Segoe UI", Arial, sans-serif`;
            const lines = ["GAMER GIRL", "OF THE MONTH", "★ room tour inside"];
            lines.forEach((t, i) => {
                g.fillStyle = i === 2 ? "#ffe45e" : "#fff";
                g.shadowColor = "rgba(0,0,0,0.6)";
                g.shadowBlur = small * 0.3;
                g.fillText(t, W * 0.05, H * 0.62 + i * small * 1.3);
            });
            g.restore();
            break;
        }
        default:
            break;
    }
}
/** The small corner tag: "made with NAMI ✦" (and the site's name when one is set). */
function drawTag(g, W, H, o) {
    const { photo } = frameLayout(o.frame, W, H);
    const u = Math.min(W, H);
    const size = Math.max(11, Math.round(u * 0.024));
    const text = o.site ? `${TAG_TEXT} · ${o.site}` : TAG_TEXT;
    g.save();
    g.font = `700 ${size}px "Segoe UI", Arial, sans-serif`;
    const tw = g.measureText(text).width;
    const padX = size * 0.6, h = size * 1.7;
    const x = photo.x + photo.w - tw - 2 * padX - size * 0.8;
    const y = photo.y + photo.h - h - size * 0.8;
    g.fillStyle = "rgba(20,10,35,0.45)";
    roundRect(g, { x, y, w: tw + 2 * padX, h }, h / 2);
    g.fill();
    g.fillStyle = "rgba(255,255,255,0.92)";
    g.textBaseline = "middle";
    g.fillText(text, x + padX, y + h / 2);
    g.restore();
}
/** Everything on top of the 3D picture, at output size W x H. */
export function drawDecor(g, W, H, o) {
    const { photo } = frameLayout(o.frame, W, H);
    filterOverlay(g, photo, o.filter);
    drawFrame(g, W, H, o);
    drawTag(g, W, H, o);
}
/** The saved picture: the captured 3D image (already photo-area sized), filtered, then decorated. */
export function composePhoto(shot, W, H, o) {
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H;
    const g = out.getContext("2d");
    if (!g)
        throw new Error("2D canvas unavailable");
    const { photo } = frameLayout(o.frame, W, H);
    g.fillStyle = "#1a0f2e";
    g.fillRect(0, 0, W, H);
    const f = FILTERS.find((x) => x.id === o.filter);
    g.save();
    if (f && f.css !== "none")
        g.filter = f.css;
    g.drawImage(shot, photo.x, photo.y, photo.w, photo.h);
    g.restore();
    drawDecor(g, W, H, o);
    return out;
}
export function toPngBlob(c) {
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("could not make the PNG"))), "image/png"));
}
