/**
 * 🎮 menu next to the "watching" pill: which game Tally is playing, so Nami reacts the way that
 * game deserves (backend/nami/gaming/reactions.py, config/game_reactions.json). "Auto" lets her
 * recognise it from the screen. The pick is remembered for next time.
 */
import { useEffect, useState } from "react";
import { api, type ScreenGame } from "../lib/api";

const KEY = "nami.screenGame";

export function savedScreenGame(): string {
  try { return localStorage.getItem(KEY) || "auto"; } catch { return "auto"; }
}
export function forgetScreenGame(): void {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
}

export function GamePick(props: { title: string | null; onTitle: (t: string | null) => void }) {
  const [games, setGames] = useState<ScreenGame[]>([]);
  const [pick, setPick] = useState(savedScreenGame);
  useEffect(() => { api.screenGames().then((r) => setGames(r.games)).catch(() => {}); }, []);
  if (!games.length) return null;
  const change = async (id: string) => {
    setPick(id);
    try { localStorage.setItem(KEY, id); } catch { /* private mode */ }
    try { props.onTitle((await api.screenGame(id)).game_title ?? null); } catch { /* sharing stopped */ }
  };
  return (
    <label className="indicator on game-pick" title="Which game you're playing, so Nami knows what to watch for. Auto = she recognises it.">
      🎮
      <select value={pick} onChange={(e) => void change(e.target.value)} aria-label="Game Nami is watching">
        <option value="auto">{pick === "auto" && props.title ? `auto: ${props.title}` : "auto-detect"}</option>
        {games.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
      </select>
    </label>
  );
}
