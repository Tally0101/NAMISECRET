/**
 * Tiny event bus between the app controller (useNami) and the play-together features, so
 * those features live in src/play/ and useNami only announces what happened.
 */
export type PlayEvent =
  | { type: "line"; role: "user" | "assistant" | "system"; text: string }
  | { type: "moment"; game: string; kind: string; detail: string; important?: boolean }
  | { type: "expression"; emotion: string; intensity: number }
  | { type: "game"; game: "rally" | "trivia" | "rhythm" | "cards" | "knowme" | "console" | "garden"; result: "win" | "loss" | "draw" | "finished"; seconds: number };

type Listener = (e: PlayEvent) => void;

export class PlayBus {
  private listeners = new Set<Listener>();
  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
  emit(e: PlayEvent): void {
    for (const fn of [...this.listeners]) {
      try { fn(e); } catch (err) { console.warn("play bus listener failed", err); }
    }
  }
}

export const playBus = new PlayBus();
