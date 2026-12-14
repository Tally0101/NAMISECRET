// Checks what the app may send to the plan's cloud brain. Text, plus a small number of
// screenshots (screen looks, game play) as inline data: URLs. Nothing is fetched from the web.

export const MAX_MESSAGES = 80;
export const MAX_CHARS = 200_000;
export const MAX_IMAGES = 2;
export const MAX_IMAGE_CHARS = 2_100_000;          // base64 length: the app sends pictures up to 1.5 MB
export const MAX_BODY_BYTES = 4_500_000;
const IMAGE_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const DETAILS = new Set(["low", "high", "auto"]);

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string; detail?: string } };
export type CleanMessage = { role: "system" | "user" | "assistant"; content: string | Part[] };

/** Returns clean messages (only known fields) or an error message for the player. */
export function cleanMessages(msgs: unknown): { messages: CleanMessage[]; images: number } | { error: string } {
  if (!Array.isArray(msgs) || msgs.length === 0 || msgs.length > MAX_MESSAGES)
    return { error: "messages must be a non-empty list." };
  let chars = 0;
  let images = 0;
  const out: CleanMessage[] = [];
  for (const m of msgs as any[]) {
    if (!m || !["system", "user", "assistant"].includes(m.role)) return { error: "Unknown message role." };
    if (typeof m.content === "string") {
      chars += m.content.length;
      out.push({ role: m.role, content: m.content });
      continue;
    }
    if (!Array.isArray(m.content) || m.role !== "user") return { error: "Only text, or pictures in user messages." };
    const parts: Part[] = [];
    for (const p of m.content) {
      if (p?.type === "text" && typeof p.text === "string") {
        chars += p.text.length;
        parts.push({ type: "text", text: p.text });
      } else if (p?.type === "image_url" && typeof p.image_url?.url === "string") {
        const url: string = p.image_url.url;
        if (++images > MAX_IMAGES) return { error: `At most ${MAX_IMAGES} pictures per request.` };
        if (url.length > MAX_IMAGE_CHARS || !IMAGE_URL.test(url))
          return { error: "Pictures must be small PNG, JPEG or WebP data: URLs." };
        const detail = DETAILS.has(p.image_url.detail) ? p.image_url.detail : "low";
        parts.push({ type: "image_url", image_url: { url, detail } });
      } else {
        return { error: "Only text and picture parts are supported." };
      }
    }
    out.push({ role: m.role, content: parts });
  }
  if (chars > MAX_CHARS) return { error: "Conversation too long." };
  return { messages: out, images };
}
