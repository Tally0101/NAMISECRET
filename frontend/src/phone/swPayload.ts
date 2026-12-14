// Pure helper for the phone service worker (sw.ts). Kept apart so it can be unit-tested and so
// sw.ts has no exports: the built worker must stay a plain (classic) script.
export interface PushPayload { title?: string; body?: string; tag?: string; url?: string }

/** Read the push safely: anything odd still gives a plain notification. */
export function parsePush(text: string | null): Required<PushPayload> {
  let p: PushPayload = {};
  try { p = text ? JSON.parse(text) as PushPayload : {}; } catch { p = { body: text ?? "" }; }
  const str = (v: unknown, n: number, d: string) => (typeof v === "string" && v.trim() ? v.slice(0, n) : d);
  const url = str(p.url, 200, "/");
  return { title: str(p.title, 40, "NAMI"), body: str(p.body, 140, "You have a new notification."),
           tag: str(p.tag, 40, "nami"), url: url.startsWith("/") && !url.startsWith("//") ? url : "/" };
}

