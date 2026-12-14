// Nami on the game: a see-through, always-on-top window that lets clicks through to the game.
// It shows http://127.0.0.1:8765/desk (just Nami, no room); the NAMI app keeps her voice and
// brain and mirrors what she does. Start it from 🪟 in NAMI, or: cd desk-overlay && npm start
//
//   Ctrl+Alt+N  move mode on/off (drag her anywhere; clicks go to her window while it's on)
//   Ctrl+Alt+H  hide / show her
//   Tray icon   corners, sizes, head-and-shoulders / full body, speech bubble, quit
//
// Exclusive-fullscreen games draw over every window: use borderless or windowed mode.
const { app, BrowserWindow, Menu, Tray, globalShortcut, nativeImage, screen } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { CORNERS, SIZES, boundsFor, cleanSettings, pageUrl, trayTip } = require("./layout.cjs");

const BASE = process.env.NAMI_URL || "http://127.0.0.1:8765";
const ICON = path.join(__dirname, "..", "frontend", "src-tauri", "icons", "32x32.png");

let win = null;
let tray = null;
let editing = false;
let settings = cleanSettings({});
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");

function load() {
  try { settings = cleanSettings(JSON.parse(fs.readFileSync(settingsFile(), "utf8"))); } catch { settings = cleanSettings({}); }
}
function save() {
  try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch { /* not fatal */ }
}

function area() {
  const b = win ? win.getBounds() : null;
  const display = b ? screen.getDisplayMatching(b) : screen.getPrimaryDisplay();
  return display.workArea;
}

function place() {
  if (win) win.setBounds(boundsFor(settings, area()));
}

function loadPage() {
  if (!win) return;
  win.loadURL(pageUrl(BASE, settings)).catch(() => {});
}

function setEditing(on) {
  editing = on;
  if (!win) return;
  // click-through unless moving her
  win.setIgnoreMouseEvents(!on);
  win.setFocusable(on);
  win.webContents.executeJavaScript(`window.namiDesk && window.namiDesk.setEdit(${on ? "true" : "false"})`).catch(() => {});
  if (on) win.focus();
  refreshMenu();
}

function toggleHidden() {
  if (!win) return;
  if (win.isVisible()) win.hide(); else { win.showInactive(); win.setAlwaysOnTop(true, "screen-saver"); }
  refreshMenu();
}

function update(patch, { reload = false } = {}) {
  settings = cleanSettings({ ...settings, ...patch });
  save();
  place();
  if (reload) loadPage();
  refreshMenu();
}

function refreshMenu() {
  if (!tray) return;
  const label = (s) => s[0].toUpperCase() + s.slice(1).replace("-", " ");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Move her (Ctrl+Alt+N)", type: "checkbox", checked: editing, click: () => setEditing(!editing) },
    { label: win && win.isVisible() ? "Hide (Ctrl+Alt+H)" : "Show (Ctrl+Alt+H)", click: toggleHidden },
    { type: "separator" },
    { label: "Corner", submenu: CORNERS.map((c) => ({
      label: label(c), type: "radio", checked: settings.x === null && settings.corner === c,
      click: () => update({ corner: c, x: null, y: null }),
    })) },
    { label: "Size", submenu: Object.keys(SIZES).map((s) => ({
      label: label(s), type: "radio", checked: settings.size === s, click: () => update({ size: s }),
    })) },
    { label: "Framing", submenu: [
      { label: "Head and shoulders", type: "radio", checked: settings.shot === "face", click: () => update({ shot: "face" }, { reload: true }) },
      { label: "Full body", type: "radio", checked: settings.shot === "full_body", click: () => update({ shot: "full_body" }, { reload: true }) },
    ] },
    { label: "Speech bubble", type: "checkbox", checked: settings.bubble, click: () => update({ bubble: !settings.bubble }, { reload: true }) },
    { type: "separator" },
    { label: "Quit", click: () => app.quit() },
  ]));
}

function create() {
  load();
  win = new BrowserWindow({
    ...boundsFor(settings, screen.getPrimaryDisplay().workArea),
    transparent: true,
    backgroundColor: "#00000000",
    frame: false,
    hasShadow: false,
    resizable: false,          // transparent windows can't be resized reliably; sizes come from the tray menu
    skipTaskbar: true,
    focusable: false,          // never steals focus from the game
    alwaysOnTop: true,
    show: false,
    title: "Nami",
    webPreferences: { backgroundThrottling: false, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setIgnoreMouseEvents(true);
  win.setMenu(null);
  // only the NAMI backend's own page; no new windows, no navigation elsewhere
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(BASE)) e.preventDefault(); });
  win.once("ready-to-show", () => win.showInactive());
  // NAMI not up yet (or restarting): try again
  win.webContents.on("did-fail-load", () => setTimeout(loadPage, 2000));
  win.webContents.on("did-finish-load", () => { if (editing) setEditing(true); });
  win.on("moved", () => {
    if (!editing) return;
    const b = win.getBounds();
    settings = cleanSettings({ ...settings, x: b.x, y: b.y });
    save();
    refreshMenu();
  });
  win.on("closed", () => { win = null; });
  loadPage();

  // some games make themselves topmost: stay above them
  setInterval(() => { if (win && win.isVisible() && !win.isAlwaysOnTop()) win.setAlwaysOnTop(true, "screen-saver"); }, 3000);

  const icon = nativeImage.createFromPath(ICON);
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip(trayTip(null));
  tray.on("click", () => setEditing(!editing));
  refreshMenu();
  // "Hey Nami" privacy indicator: the tooltip says when the backend is listening on the mic
  setInterval(async () => {
    try {
      const r = await fetch(new URL("/api/wake", BASE));
      if (tray && r.ok) tray.setToolTip(trayTip(await r.json()));
    } catch { /* backend not running */ }
  }, 3000);

  // self-check (tests/e2e): save what the window shows, then quit
  if (process.env.NAMI_DESK_SNAPSHOT) {
    setTimeout(async () => {
      try { fs.writeFileSync(process.env.NAMI_DESK_SNAPSHOT, (await win.capturePage()).toPNG()); } finally { app.quit(); }
    }, Number(process.env.NAMI_DESK_SNAPSHOT_MS || 9000));
  }

  globalShortcut.register("Control+Alt+N", () => setEditing(!editing));
  globalShortcut.register("Control+Alt+H", toggleHidden);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => { if (win) { win.showInactive(); refreshMenu(); } });
  app.whenReady().then(create);
  app.on("will-quit", () => globalShortcut.unregisterAll());
  app.on("window-all-closed", () => app.quit());
}
