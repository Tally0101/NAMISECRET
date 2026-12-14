/**
 * "Playing with Nami" Discord status (idea 5): which activity the app is in right now.
 * Pure and tested; usePresence() in PresenceSettings.tsx sends it to /api/presence when it
 * changes and once a minute (the backend clears the status if the app goes quiet).
 */
import type { PresenceActivity } from "../photo/photoApi";

export interface PresenceInput {
  photo?: boolean;
  game?: string | null;            // the app's game panel: "rally" | "console" | "minecraft"
  mcPlaying?: boolean;             // Nami is in a Minecraft or Luanti world
  mcGame?: "minecraft" | "luanti"; // which of the two
  consoleTitle?: string | null;    // the emulator game she plays (only while it runs)
  sharing?: false | "game" | "watch";
  screenGame?: string | null;      // the game Tally picked for screen watching
  focus?: boolean;                 // study buddy focus/break
  music?: boolean;
  inCall?: boolean;
}

export interface PresenceUpdate { activity: PresenceActivity; title: string | null }

export function presenceFor(s: PresenceInput): PresenceUpdate {
  if (s.photo) return { activity: "photo", title: null };
  if (s.mcPlaying || s.game === "minecraft") return { activity: "minecraft", title: s.mcGame === "luanti" ? "Luanti" : null };
  if (s.game === "rally") return { activity: "rally", title: null };
  if (s.consoleTitle) return { activity: "console", title: s.consoleTitle };
  if (s.sharing === "game") return { activity: "game", title: s.screenGame ?? null };
  if (s.sharing === "watch") return { activity: "watch", title: null };
  if (s.focus) return { activity: "study", title: null };
  if (s.music) return { activity: "music", title: null };
  if (s.inCall) return { activity: "call", title: null };
  return { activity: "hangout", title: null };
}

export const sameUpdate = (a: PresenceUpdate | null, b: PresenceUpdate) => !!a && a.activity === b.activity && a.title === b.title;
export const PRESENCE_HEARTBEAT_MS = 60_000;

/** What to tell Tally about the status in Settings. */
export function presenceProblem(p: string | null): string | null {
  if (!p || p === "off") return null;
  if (p === "no_app_id") return "Needs a Discord app: put its Application ID in .env as NAMI_DISCORD_APP_ID (or set up the 🎧 Discord bot, which NAMI uses automatically).";
  if (p === "discord_not_running") return "Discord isn't open on this PC. The status appears when it is.";
  if (p.startsWith("handshake_failed")) return "Discord didn't accept the Application ID. Check NAMI_DISCORD_APP_ID.";
  if (p.startsWith("refused")) return "Discord refused the status. Try again later.";
  return "Something went wrong talking to Discord. It retries by itself.";
}
