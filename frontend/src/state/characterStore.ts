/**
 * Central Character State Manager (NAMI v3.0 spec, section "Character State").
 *
 * One store holds what Nami is doing right now. Everything changes it through
 * validated actions: `dispatch()` checks the action against closed sets and the
 * rules below, applies it, and tells subscribers. An action from a tool call,
 * the UI or the conversation goes through the same path, so the avatar, room,
 * music and pet can never disagree about what's happening.
 *
 * Persistent fields (outfit, location, conversation_mode...) are saved by the
 * backend at /api/world; transient ones (call phase, active gesture) are not.
 */

export const MOODS = ["neutral", "happy", "playful", "excited", "affectionate", "curious", "amused",
  "embarrassed", "confused", "thoughtful", "sleepy", "focused", "annoyed", "concerned", "surprised"] as const;
export const ACTIVITIES = ["chatting", "gaming", "listening_to_music", "drawing", "reading", "relaxing", "sleeping", "stretching"] as const;
export const LOCATIONS = ["desk", "bed", "beanbag", "window"] as const;
export const POSTURES = ["sitting", "standing", "lying_down", "leaning"] as const;
export const CONVERSATION_MODES = ["silent", "quiet", "casual", "interactive"] as const;
export const PET_ACTIVITIES = ["sleeping", "wandering", "playing", "eating", "sitting_on_desk", "away"] as const;
export const CALL_PHASES = ["idle", "connecting", "listening", "thinking", "speaking"] as const;

export type Mood = (typeof MOODS)[number];
export type Activity = (typeof ACTIVITIES)[number];
export type Location = (typeof LOCATIONS)[number];
export type Posture = (typeof POSTURES)[number];
export type ConversationMode = (typeof CONVERSATION_MODES)[number];
export type PetActivity = (typeof PET_ACTIVITIES)[number];
export type Phase = (typeof CALL_PHASES)[number];

export interface CharacterWorld {
  character: "Nami";
  mood: Mood;
  energy: number; // 0..1
  focus: number; // 0..1
  activity: Activity;
  location: Location;
  posture: Posture;
  outfit: string;
  expression: string;
  conversation_mode: ConversationMode;
  gaming_mode: boolean;
  music_playing: string | null; // track id/title, null when off
  pet_activity: PetActivity;
  // transient
  phase: Phase;
  gesture: string | null;
}

/** Fields the backend persists between launches. */
export const PERSISTENT_KEYS = ["mood", "energy", "activity", "location", "posture", "outfit",
  "conversation_mode", "gaming_mode", "music_playing", "pet_activity"] as const;
export type PersistentWorld = Pick<CharacterWorld, (typeof PERSISTENT_KEYS)[number]>;

export const INITIAL_WORLD: CharacterWorld = {
  character: "Nami", mood: "happy", energy: 0.6, focus: 0.5, activity: "chatting", location: "desk",
  posture: "sitting", outfit: "default", expression: "neutral", conversation_mode: "interactive",
  gaming_mode: false, music_playing: null, pet_activity: "sleeping", phase: "idle", gesture: null,
};

export type Action =
  | { type: "set_mood"; mood: Mood }
  | { type: "set_energy"; value: number }
  | { type: "set_focus"; value: number }
  | { type: "start_activity"; activity: Activity }
  | { type: "move_to"; location: Location; posture?: Posture }
  | { type: "set_posture"; posture: Posture }
  | { type: "change_outfit"; outfit: string }
  | { type: "set_expression"; expression: string }
  | { type: "set_conversation_mode"; mode: ConversationMode }
  | { type: "set_gaming_mode"; on: boolean }
  | { type: "play_music"; track: string }
  | { type: "stop_music" }
  | { type: "set_pet_activity"; activity: PetActivity }
  | { type: "set_phase"; phase: Phase }
  | { type: "gesture"; gesture: string | null }
  | { type: "load"; world: Partial<PersistentWorld> };

export type DispatchResult = { ok: true; changed: (keyof CharacterWorld)[] } | { ok: false; error: string };

const isIn = <T extends readonly string[]>(set: T, v: unknown): v is T[number] =>
  typeof v === "string" && (set as readonly string[]).includes(v);
const isUnit = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
const OUTFIT_RE = /^[a-z0-9_-]{1,40}$/;
const TRACK_MAX = 120;

/** Where each posture is possible. Keeps the scene physically consistent. */
const POSTURES_AT: Record<Location, Posture[]> = {
  desk: ["sitting", "standing", "leaning"],
  bed: ["sitting", "lying_down"],
  beanbag: ["sitting", "lying_down"],
  window: ["standing", "leaning"],
};
const DEFAULT_POSTURE: Record<Location, Posture> = { desk: "sitting", bed: "sitting", beanbag: "sitting", window: "standing" };
/** Where an activity happens (moving there is part of starting it). */
const ACTIVITY_AT: Partial<Record<Activity, Location>> = { gaming: "desk", drawing: "desk", sleeping: "bed" };

/**
 * Validate an action against the current world and return the patch it makes,
 * or an error. Pure: no side effects, so tool calls can be dry-run.
 */
export function reduce(w: CharacterWorld, a: Action): Partial<CharacterWorld> | string {
  switch (a.type) {
    case "set_mood": return isIn(MOODS, a.mood) ? { mood: a.mood } : `unknown mood '${String(a.mood)}'`;
    case "set_energy": return isUnit(a.value) ? { energy: a.value } : "energy must be 0..1";
    case "set_focus": return isUnit(a.value) ? { focus: a.value } : "focus must be 0..1";
    case "set_expression": return typeof a.expression === "string" && a.expression.length <= 40
      ? { expression: a.expression } : "bad expression";
    case "start_activity": {
      if (!isIn(ACTIVITIES, a.activity)) return `unknown activity '${String(a.activity)}'`;
      if (w.phase === "speaking" && a.activity === "sleeping") return "can't fall asleep mid-sentence";
      const patch: Partial<CharacterWorld> = { activity: a.activity };
      const at = ACTIVITY_AT[a.activity];
      if (at && at !== w.location) { patch.location = at; patch.posture = DEFAULT_POSTURE[at]; }
      if (a.activity === "sleeping") { patch.posture = "lying_down"; patch.music_playing = null; patch.gaming_mode = false; }
      if (a.activity === "gaming") patch.gaming_mode = true;
      else if (w.gaming_mode) patch.gaming_mode = false;
      if (a.activity === "listening_to_music" && !w.music_playing) return "start a track first (play_music)";
      return patch;
    }
    case "move_to": {
      if (!isIn(LOCATIONS, a.location)) return `unknown location '${String(a.location)}'`;
      const posture = a.posture ?? DEFAULT_POSTURE[a.location];
      if (!POSTURES_AT[a.location].includes(posture)) return `can't be ${posture} at the ${a.location}`;
      if (w.gaming_mode && a.location !== "desk") return "gaming happens at the desk: stop gaming first";
      return { location: a.location, posture };
    }
    case "set_posture":
      if (!isIn(POSTURES, a.posture)) return `unknown posture '${String(a.posture)}'`;
      return POSTURES_AT[w.location].includes(a.posture) ? { posture: a.posture } : `can't be ${a.posture} at the ${w.location}`;
    case "change_outfit":
      if (typeof a.outfit !== "string" || !OUTFIT_RE.test(a.outfit)) return "outfit id must be lowercase letters, digits, - or _";
      if (w.phase === "speaking") return "wait until she finishes talking to change outfits";
      return { outfit: a.outfit };
    case "set_conversation_mode":
      return isIn(CONVERSATION_MODES, a.mode) ? { conversation_mode: a.mode } : `unknown mode '${String(a.mode)}'`;
    case "set_gaming_mode":
      if (typeof a.on !== "boolean") return "on must be true/false";
      if (a.on && w.activity === "sleeping") return "she's asleep";
      return a.on ? { gaming_mode: true, activity: "gaming", location: "desk", posture: "sitting" }
        : { gaming_mode: false, activity: w.activity === "gaming" ? "chatting" : w.activity };
    case "play_music":
      if (typeof a.track !== "string" || !a.track.trim() || a.track.length > TRACK_MAX) return "bad track";
      if (w.activity === "sleeping") return "she's asleep";
      return { music_playing: a.track.trim() };
    case "stop_music":
      return { music_playing: null, ...(w.activity === "listening_to_music" ? { activity: "chatting" as Activity } : {}) };
    case "set_pet_activity":
      return isIn(PET_ACTIVITIES, a.activity) ? { pet_activity: a.activity } : `unknown pet activity '${String(a.activity)}'`;
    case "set_phase":
      return isIn(CALL_PHASES, a.phase) ? { phase: a.phase } : `unknown phase '${String(a.phase)}'`;
    case "gesture":
      return a.gesture === null || (typeof a.gesture === "string" && a.gesture.length <= 40) ? { gesture: a.gesture } : "bad gesture";
    case "load": {
      // Restore saved fields one by one; anything invalid keeps its current value.
      const patch: Partial<CharacterWorld> = {};
      const s = a.world ?? {};
      if (isIn(MOODS, s.mood)) patch.mood = s.mood;
      if (isUnit(s.energy)) patch.energy = s.energy;
      if (isIn(ACTIVITIES, s.activity)) patch.activity = s.activity;
      if (isIn(LOCATIONS, s.location)) patch.location = s.location;
      const loc = patch.location ?? w.location;
      if (isIn(POSTURES, s.posture) && POSTURES_AT[loc].includes(s.posture)) patch.posture = s.posture;
      else if (patch.location) patch.posture = DEFAULT_POSTURE[loc];
      if (typeof s.outfit === "string" && OUTFIT_RE.test(s.outfit)) patch.outfit = s.outfit;
      if (isIn(CONVERSATION_MODES, s.conversation_mode)) patch.conversation_mode = s.conversation_mode;
      if (typeof s.gaming_mode === "boolean") patch.gaming_mode = s.gaming_mode;
      if (s.music_playing === null || (typeof s.music_playing === "string" && s.music_playing.length <= TRACK_MAX)) patch.music_playing = s.music_playing ?? null;
      if (isIn(PET_ACTIVITIES, s.pet_activity)) patch.pet_activity = s.pet_activity;
      return patch;
    }
    default:
      return `unknown action '${(a as { type?: unknown }).type}'`;
  }
}

type Listener = (w: CharacterWorld, changed: (keyof CharacterWorld)[], action: Action) => void;

export class CharacterStore {
  private world: CharacterWorld;
  private listeners = new Set<Listener>();
  /** Last few actions, newest last (debug panel). */
  readonly log: { action: Action; ok: boolean; error?: string }[] = [];

  constructor(initial: Partial<CharacterWorld> = {}) {
    this.world = { ...INITIAL_WORLD, ...initial };
  }

  get state(): Readonly<CharacterWorld> { return this.world; }

  persistent(): PersistentWorld {
    const out = {} as Record<string, unknown>;
    for (const k of PERSISTENT_KEYS) out[k] = this.world[k];
    return out as unknown as PersistentWorld;
  }

  dispatch(action: Action): DispatchResult {
    if (!action || typeof action !== "object" || typeof action.type !== "string") {
      return this.record(action, "action must be an object with a type");
    }
    const r = reduce(this.world, action);
    if (typeof r === "string") return this.record(action, r);
    const changed = (Object.keys(r) as (keyof CharacterWorld)[]).filter((k) => r[k] !== this.world[k]);
    if (changed.length) this.world = { ...this.world, ...r };
    this.record(action);
    if (changed.length) for (const l of this.listeners) l(this.world, changed, action);
    return { ok: true, changed };
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private record(action: Action, error?: string): DispatchResult {
    this.log.push({ action, ok: !error, error });
    if (this.log.length > 30) this.log.shift();
    return error ? { ok: false, error } : { ok: true, changed: [] };
  }
}
