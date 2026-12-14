/**
 * First-launch welcome: which steps there are, when it shows by itself, and the toolbar tour.
 * Pure (no React, no DOM) so it's tested; Onboarding.tsx draws it.
 *
 * The tour is built from the toolbar buttons that are really on screen, so buttons added
 * later still get a stop (with their own tooltip as the text) without touching this file.
 */
import type { BackendConfig } from "../lib/types";

export const ONBOARDED_KEY = "nami.onboarded";
/** Bump when the welcome changes enough that everyone should see it again. */
export const ONBOARDING_VERSION = 1;

export type StepId = "hello" | "name" | "voice" | "brain" | "tour" | "done";
export const STEPS: StepId[] = ["hello", "name", "voice", "brain", "tour", "done"];

export function nextStep(s: StepId): StepId {
  return STEPS[Math.min(STEPS.indexOf(s) + 1, STEPS.length - 1)];
}
export function prevStep(s: StepId): StepId {
  return STEPS[Math.max(STEPS.indexOf(s) - 1, 0)];
}

interface Storage { getItem(k: string): string | null }

/**
 * Show the welcome by itself only to new players: never finished or skipped it, and NAMI
 * doesn't already know them (an existing profile means they set NAMI up by hand).
 */
export function shouldAutoOpen(config: BackendConfig | null, storage: Storage): boolean {
  if (!config) return false;   // wait until the backend answers (no flash on an offline start)
  const done = Number(storage.getItem(ONBOARDED_KEY) ?? 0);
  if (done >= ONBOARDING_VERSION) return false;
  return !config.personality?.user_profile_loaded;
}

/**
 * The AI choices on the "brain" step. A NAMI plan comes first (no AI account, everything works,
 * spending capped by the plan); the offline brain is the free option; pasting your own key
 * (NVIDIA's free one, OpenAI, Anthropic) lives under Advanced.
 */
export type BrainChoice = "plan" | "offline" | "own" | "later";
export type OwnProvider = "nvidia" | "openai" | "anthropic";

/**
 * Pre-select the plan for new players; someone already set up keeps what they have. A copy with
 * no website yet (the demo) shows plans as "coming soon" and starts on the free offline brain.
 */
export function defaultBrainChoice(config: BackendConfig | null, plansOpen = true): BrainChoice | null {
  if (brainSummary(config)) return null;
  return plansOpen ? "plan" : "offline";
}

/** Where "Get a plan" goes: the website's pricing, or null when this copy has no website set. */
export function planShopUrl(cloudUrl: string | null | undefined): string | null {
  if (!cloudUrl || !/^https?:\/\//.test(cloudUrl)) return null;
  return `${cloudUrl.replace(/\/+$/, "")}/#pricing`;
}

/** What's already set up, in words, or null when Nami has no AI yet (offline replies only). */
export function brainSummary(config: BackendConfig | null): string | null {
  if (!config || config.chat_provider === "mock") return null;
  const names: Record<string, string> = {
    nvidia: "free NVIDIA brain", openai: "your OpenAI key", anthropic: "your Anthropic key", "nami-cloud": "your NAMI plan",
    local: "the free offline brain on this PC",
  };
  const brain = names[config.chat_provider] ?? config.chat_provider;
  return config.realtime_available && (config.call_via ?? "live") === "live" ? `${brain}, with live voice calls` : brain;
}

/** Light check before sending a pasted key, so typos get a friendly hint. Not a gate: the backend decides. */
export function keyHint(provider: "nvidia" | "openai" | "anthropic", key: string): string | null {
  const k = key.trim();
  if (!k) return null;
  if (/\s/.test(k)) return "Keys have no spaces. Copy it again with the copy button on the site.";
  if (provider === "nvidia" && !k.startsWith("nvapi-")) return "NVIDIA keys usually start with nvapi-.";
  if (provider === "anthropic" && !k.startsWith("sk-ant-")) return "Anthropic keys usually start with sk-ant-.";
  if (provider === "openai" && (!k.startsWith("sk-") || k.startsWith("sk-ant-"))) return "OpenAI keys usually start with sk-.";
  return null;
}

/** A NAMI licence key from the website: NAMI-XXXX-XXXX-XXXX-XXXX (spaces and case forgiven). */
export function looksLikeLicence(key: string): boolean {
  return /^NAMI(-[A-Z0-9]{4}){4}$/.test(key.trim().toUpperCase().replace(/\s+/g, ""));
}

/** A toolbar button as found on screen. */
export interface ToolbarButton { label: string; title: string; disabled: boolean }
export interface TourStop { index: number; label: string; heading: string; text: string }

/** Friendly words for the buttons we know, matched on their tooltip (emoji can change, e.g. the mood face). */
const KNOWN: { match: RegExp; heading: string; text: string }[] = [
  { match: /^Discord/i, heading: "Discord", text: "Bring me into a Discord voice call with your friends. I tell everyone I'm an AI when I join." },
  { match: /^Mute/i, heading: "Mute", text: "Mutes your microphone during a call. M does it too." },
  { match: /^Camera/i, heading: "Camera", text: "Off. NAMI never uses your camera in this version." },
  { match: /share a window|stop sharing/i, heading: "Watch together", text: "Share one window or your screen and I'll watch along and react. You pick what I see, and the 🖥 pill up top stops it any time." },
  { match: /voice call|end call/i, heading: "Call me", text: "Start a voice call and just talk. Talk over me if you want to cut in. It lights up once I have a brain." },
  { match: /^Stop Nami talking/i, heading: "Hush", text: "Stops me mid-sentence. Esc works too." },
  { match: /Neon Rally|games? (she|nami) watches|game menu/i, heading: "Games", text: "Games to play with me, and how I react when I watch you play." },
  { match: /^Play together/i, heading: "Play together", text: "Minecraft with me as a real player, or let me play a console game while you watch." },
  { match: /on your game/i, heading: "On your game", text: "Puts me in a see-through window on top of your game, so I can hang out while you play." },
  { match: /^Reminders/i, heading: "Helper", text: "Reminders and alarms, a study buddy timer, and music." },
  { match: /^Text chat/i, heading: "Text chat", text: "Type to me instead of talking. I can read my replies out loud." },
  { match: /^Mini-games|clips|co-host/i, heading: "Play & share", text: "Mini-games, clips of funny moments, watch parties, stream co-host and trophies." },
  { match: /^Nami's life/i, heading: "My life", text: "My mood, our friendship level and my diary. The face changes with how I feel." },
  { match: /^Memory/i, heading: "Memory", text: "What I remember about you. You can read, fix or delete any of it." },
  { match: /^Outfits/i, heading: "Style", text: "Outfits, dance moves, decorating my room, and my pet." },
  { match: /^Companions/i, heading: "Companions", text: "Make your own character with their own look, voice and personality." },
  { match: /^Phone/i, heading: "Phone", text: "Text me from your phone when you're away from the PC (home Wi-Fi only)." },
  { match: /^Settings/i, heading: "Settings", text: "My brain, my voice, your mic and speakers, my look and room. This welcome tour lives here too." },
];

/** Turn the buttons on screen into tour stops, in toolbar order. Greyed-out buttons are skipped, except the call button (it waits for a brain). */
export function tourStops(buttons: ToolbarButton[]): TourStop[] {
  const out: TourStop[] = [];
  buttons.forEach((b, index) => {
    if (!b.title.trim()) return;
    const known = KNOWN.find((k) => k.match.test(b.title));
    if (b.disabled && known?.heading !== "Call me") return;
    out.push(known
      ? { index, label: b.label, heading: known.heading, text: known.text }
      : { index, label: b.label, heading: b.label, text: b.title });
  });
  return out;
}
