/**
 * Room codes (idea 6), the pure bits: pull a code out of whatever was pasted, and word
 * the "get this look" hint for items a visitor doesn't have. The codes themselves are
 * packed and checked by the backend (backend/nami/rooms.py).
 */
import { GIFT_ITEMS } from "../avatar/decor";

/** A code from pasted text: "NAMI-04A6-...", a short "NAMI-7KQ2XM", or a message with one in it. */
export function extractCode(text: string): string | null {
  const m = (text || "").toUpperCase().match(/NAMI-?((?:[0-9A-Z]+-?)+)/);
  const data = m ? m[1].replace(/-/g, "") : "";
  return data.length >= 6 ? `NAMI-${data}` : null;
}

/** What "get this look" says for an item the visitor lacks. */
export function getThisLook(it: { name: string; how: "invite" | "update" }): string {
  return it.how === "invite"
    ? `The ${it.name.toLowerCase()} is an invite gift: invite a friend (or join with their invite) and you both get it.`
    : "That one comes with a newer NAMI. Update the app to get it.";
}

/** Items in the Decorate catalogue you can place: free ones, plus gifts you've earned. */
export const canPlace = (kind: string, earned: string[]) => !GIFT_ITEMS.has(kind) || earned.includes(kind);
