/**
 * Game overlay: Nami in a small always-on-top window in a corner of the screen while
 * Tally plays. Chrome and Edge give web pages exactly one kind of always-on-top window,
 * Document Picture-in-Picture; elsewhere a normal popup is the fallback (not on top).
 * The browser opens it in a screen corner and remembers where Tally dragged it and its size.
 */

export type OverlaySize = "small" | "medium" | "large";
export const OVERLAY_SIZES: Record<OverlaySize, [number, number]> = {
  small: [220, 280],
  medium: [300, 380],
  large: [400, 500],
};
const SIZE_KEY = "nami.overlaySize";
/** Frames per second in the overlay: enough for talking and blinking, light on a GPU running a game. */
export const OVERLAY_FPS = 30;

export function savedOverlaySize(): OverlaySize {
  try {
    const v = localStorage.getItem(SIZE_KEY);
    return v === "small" || v === "large" ? v : "medium";
  } catch { return "medium"; }
}
export function saveOverlaySize(s: OverlaySize) {
  try { localStorage.setItem(SIZE_KEY, s); } catch { /* private mode */ }
}

/** How long a speech bubble stays up after she finishes a line (longer lines stay longer). */
export function bubbleMs(text: string): number {
  return Math.max(4000, Math.min(12000, 3000 + text.length * 55));
}

/** Shorten a line for the little bubble: whole words, at most `max` characters. */
export function bubbleText(text: string, max = 160): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, "") + "…";
}

export interface OverlayWindow { win: Window; onTop: boolean }

interface DocPip { requestWindow(o?: { width?: number; height?: number }): Promise<Window> }
export function overlaySupported(): boolean {
  return typeof window !== "undefined" && "documentPictureInPicture" in window;
}

/** Copy the app's styles into the overlay document so the same classes work there. */
export function copyStyles(from: Document, to: Document) {
  for (const sheet of Array.from(from.styleSheets)) {
    try {
      const css = Array.from(sheet.cssRules).map((r) => r.cssText).join("\n");
      const style = to.createElement("style");
      style.textContent = css;
      to.head.appendChild(style);
    } catch {
      // cross-origin sheet: link it instead
      if (sheet.href) {
        const link = to.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        to.head.appendChild(link);
      }
    }
  }
}

/**
 * Open the overlay window. Must be called straight from a click (browsers need a fresh
 * user gesture). Resolves null if the browser blocked it.
 */
export async function openOverlayWindow(size: OverlaySize): Promise<OverlayWindow | null> {
  const [width, height] = OVERLAY_SIZES[size];
  let win: Window | null = null;
  let onTop = false;
  const pip = (window as unknown as { documentPictureInPicture?: DocPip }).documentPictureInPicture;
  if (pip) {
    try { win = await pip.requestWindow({ width, height }); onTop = true; } catch { win = null; }
  }
  if (!win) {
    const left = Math.max(0, screen.availWidth - width - 24), top = Math.max(0, screen.availHeight - height - 60);
    win = window.open("", "nami-overlay", `popup,width=${width},height=${height},left=${left},top=${top}`);
    if (!win) return null;
    win.document.body.innerHTML = "";
  }
  win.document.title = "Nami";
  copyStyles(document, win.document);
  win.document.documentElement.classList.add("ov-doc");
  return { win, onTop };
}
