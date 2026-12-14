// Pure window layout for the desk overlay (tested with node --test, no Electron needed).
const SIZES = { small: [260, 340], medium: [340, 440], large: [460, 600] };
const CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"];
const MARGIN = 12;
const DEFAULTS = { corner: "bottom-right", size: "medium", shot: "face", bubble: true, x: null, y: null };

/** Window size: full-body framing gets a taller window. */
function sizeOf(settings) {
  const [w, h] = SIZES[settings.size] || SIZES.medium;
  return settings.shot === "full_body" ? [w, Math.round(h * 1.35)] : [w, h];
}

/** Where the window goes: where Tally dragged it (if still on screen), else the chosen corner. */
function boundsFor(settings, area) {
  const [w, h] = sizeOf(settings);
  const width = Math.min(w, area.width), height = Math.min(h, area.height);
  if (Number.isFinite(settings.x) && Number.isFinite(settings.y)) {
    const x = Math.min(Math.max(settings.x, area.x), area.x + area.width - width);
    const y = Math.min(Math.max(settings.y, area.y), area.y + area.height - height);
    return { x, y, width, height };
  }
  const c = CORNERS.includes(settings.corner) ? settings.corner : "bottom-right";
  const x = c.endsWith("left") ? area.x + MARGIN : area.x + area.width - width - MARGIN;
  const y = c.startsWith("top") ? area.y + MARGIN : area.y + area.height - height - MARGIN;
  return { x, y, width, height };
}

/** Settings file contents -> known keys only, with defaults. */
function cleanSettings(raw) {
  const s = { ...DEFAULTS };
  if (raw && typeof raw === "object") {
    if (CORNERS.includes(raw.corner)) s.corner = raw.corner;
    if (raw.size in SIZES) s.size = raw.size;
    if (raw.shot === "full_body" || raw.shot === "face") s.shot = raw.shot;
    if (typeof raw.bubble === "boolean") s.bubble = raw.bubble;
    if (Number.isFinite(raw.x) && Number.isFinite(raw.y)) { s.x = Math.round(raw.x); s.y = Math.round(raw.y); }
  }
  return s;
}

/** The page URL on the NAMI backend (only http://127.0.0.1 / localhost is allowed). */
function pageUrl(base, settings) {
  const u = new URL("/desk", base);
  if (!["127.0.0.1", "localhost"].includes(u.hostname) || u.protocol !== "http:") throw new Error("NAMI_URL must be a local http address");
  u.searchParams.set("shot", settings.shot);
  if (!settings.bubble) u.searchParams.set("bubble", "0");
  return u.toString();
}

/** Tray tooltip: says when "Hey Nami" is listening on the microphone (privacy indicator). */
function trayTip(wake) {
  const base = "Nami on your game (right-click for options)";
  if (!wake || !wake.enabled) return base;
  return wake.listening ? `${base}\n● Listening for "Hey Nami"` : `${base}\n○ "Hey Nami" paused`;
}

module.exports = { SIZES, CORNERS, DEFAULTS, sizeOf, boundsFor, cleanSettings, pageUrl, trayTip };
