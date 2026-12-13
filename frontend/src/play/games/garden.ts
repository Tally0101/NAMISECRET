/**
 * Moonpatch Garden: a tiny original farming game you and Nami tend together. Pure logic, tested.
 *
 * Crops grow in real time (minutes), so it's something to check on between other things. Each
 * growth stage needs water; a dry crop just waits, it never wilts or dies (no punishment
 * mechanics: CLAUDE.md). Nami waters a couple of dry plots herself when you drop by, and on rainy
 * days the sky does it. Harvests give petals, which unlock new seeds and more plots.
 */

export type SeedId = "starberry" | "moontulip" | "glowmelon" | "cloudcorn";

export interface Seed { id: SeedId; name: string; icon: string; sprout: string; stageMin: number; petals: number; unlock: number }

/** stageMin = minutes per growth stage (3 stages to ripe). unlock = petals to buy the seed packet. */
export const SEEDS: Record<SeedId, Seed> = {
  starberry: { id: "starberry", name: "Star-berries", icon: "🍓", sprout: "🌱", stageMin: 1, petals: 1, unlock: 0 },
  moontulip: { id: "moontulip", name: "Moon tulips", icon: "🌷", sprout: "🌱", stageMin: 3, petals: 3, unlock: 6 },
  cloudcorn: { id: "cloudcorn", name: "Cloud corn", icon: "🌽", sprout: "🌿", stageMin: 6, petals: 6, unlock: 15 },
  glowmelon: { id: "glowmelon", name: "Glow melons", icon: "🍈", sprout: "🌿", stageMin: 12, petals: 12, unlock: 30 },
};
export const SEED_ORDER: SeedId[] = ["starberry", "moontulip", "cloudcorn", "glowmelon"];

export const STAGES = 3;            // seed -> sprout -> bud -> ripe
export const START_PLOTS = 4;
export const MAX_PLOTS = 9;
export const plotCost = (plots: number) => 4 * (plots - START_PLOTS + 1);   // 4, 8, 12...
export const SPARKLE_CHANCE = 1 / 10;   // a sparkly crop gives double petals
const MIN = 60_000;

export interface Plot {
  seed: SeedId | null;
  stage: number;          // 0..STAGES (STAGES = ripe)
  grown: number;          // ms of watered growth inside the current stage
  wet: boolean;           // watered for the current stage
  sparkle: boolean;
}

export interface Garden {
  plots: Plot[];
  petals: number;
  unlocked: SeedId[];
  harvested: number;      // all-time crops
  updated: number;        // ms epoch of the last tick
  helpedDay: string;      // the day Nami last watered for you
}

export const emptyPlot = (): Plot => ({ seed: null, stage: 0, grown: 0, wet: false, sparkle: false });

export function newGarden(now: number): Garden {
  return { plots: Array.from({ length: START_PLOTS }, emptyPlot), petals: 0, unlocked: ["starberry"], harvested: 0, updated: now, helpedDay: "" };
}

export const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Same weather all day for everyone: about one day in four is rainy. */
export function weather(now: number): "sunny" | "rainy" {
  let h = 2166136261;
  for (const ch of dayKey(now)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 4) === 0 ? "rainy" : "sunny";
}

export const ripe = (p: Plot) => p.seed !== null && p.stage >= STAGES;
export const needsWater = (p: Plot) => p.seed !== null && !ripe(p) && !p.wet;

/** Grow every planted, watered crop by the time since the last tick. Returns plots that just ripened. */
export function tick(g: Garden, now: number): number[] {
  const dt = Math.max(0, Math.min(now - g.updated, 7 * 24 * 60 * MIN));
  g.updated = Math.max(g.updated, now);
  const rainy = weather(now) === "rainy";
  const ripened: number[] = [];
  g.plots.forEach((p, i) => {
    if (!p.seed || ripe(p)) return;
    if (rainy) p.wet = true;
    let left = dt;
    const stageMs = SEEDS[p.seed].stageMin * MIN;
    while (left > 0 && p.wet && !ripe(p)) {
      const step = Math.min(left, stageMs - p.grown);
      p.grown += step;
      left -= step;
      if (p.grown >= stageMs) {
        p.stage++;
        p.grown = 0;
        p.wet = rainy;           // each new stage wants water again (rain keeps it wet)
        if (ripe(p)) ripened.push(i);
      }
    }
  });
  return ripened;
}

export function plant(g: Garden, i: number, seed: SeedId, rand: () => number): boolean {
  const p = g.plots[i];
  if (!p || p.seed || !g.unlocked.includes(seed)) return false;
  g.plots[i] = { seed, stage: 0, grown: 0, wet: false, sparkle: rand() < SPARKLE_CHANCE };
  return true;
}

export function water(g: Garden, i: number): boolean {
  const p = g.plots[i];
  if (!p || !needsWater(p)) return false;
  p.wet = true;
  return true;
}

export function harvest(g: Garden, i: number): { seed: Seed; petals: number; sparkle: boolean } | null {
  const p = g.plots[i];
  if (!p || !ripe(p) || !p.seed) return null;
  const seed = SEEDS[p.seed];
  const petals = seed.petals * (p.sparkle ? 2 : 1);
  g.petals += petals;
  g.harvested++;
  g.plots[i] = emptyPlot();
  return { seed, petals, sparkle: p.sparkle };
}

export function buySeed(g: Garden, id: SeedId): boolean {
  const s = SEEDS[id];
  if (g.unlocked.includes(id) || g.petals < s.unlock) return false;
  g.petals -= s.unlock;
  g.unlocked.push(id);
  return true;
}

export function buyPlot(g: Garden): boolean {
  if (g.plots.length >= MAX_PLOTS || g.petals < plotCost(g.plots.length)) return false;
  g.petals -= plotCost(g.plots.length);
  g.plots.push(emptyPlot());
  return true;
}

/** Once a day when you drop by, Nami waters up to two dry plots for you. Returns which. */
export function namiHelps(g: Garden, now: number, max = 2): number[] {
  const day = dayKey(now);
  if (g.helpedDay === day) return [];
  const dry = g.plots.map((p, i) => (needsWater(p) ? i : -1)).filter((i) => i >= 0).slice(0, max);
  if (!dry.length) return [];
  g.helpedDay = day;
  for (const i of dry) g.plots[i].wet = true;
  return dry;
}

/** Load a saved garden, repairing anything odd (old versions, hand edits). */
export function restore(raw: unknown, now: number): Garden {
  const g = newGarden(now);
  if (!raw || typeof raw !== "object") return g;
  const r = raw as Partial<Garden>;
  const okSeed = (s: unknown): s is SeedId => typeof s === "string" && s in SEEDS;
  if (Array.isArray(r.plots) && r.plots.length >= START_PLOTS && r.plots.length <= MAX_PLOTS) {
    g.plots = r.plots.map((p) => {
      if (!p || !okSeed(p.seed)) return emptyPlot();
      const stage = Math.max(0, Math.min(STAGES, Math.floor(Number(p.stage) || 0)));
      return { seed: p.seed, stage, grown: Math.max(0, Number(p.grown) || 0), wet: !!p.wet, sparkle: !!p.sparkle };
    });
  }
  g.petals = Math.max(0, Math.floor(Number(r.petals) || 0));
  g.harvested = Math.max(0, Math.floor(Number(r.harvested) || 0));
  if (Array.isArray(r.unlocked)) g.unlocked = ["starberry", ...r.unlocked.filter((s): s is SeedId => okSeed(s) && s !== "starberry")];
  g.updated = Number.isFinite(r.updated) && (r.updated as number) <= now ? (r.updated as number) : now;
  g.helpedDay = typeof r.helpedDay === "string" ? r.helpedDay : "";
  return g;
}

/** Minutes until the crop ripens if it stays watered (null when empty or ripe). */
export function minutesLeft(p: Plot): number | null {
  if (!p.seed || ripe(p)) return null;
  const stageMs = SEEDS[p.seed].stageMin * MIN;
  return Math.ceil(((STAGES - p.stage) * stageMs - p.grown) / MIN);
}

export function plotIcon(p: Plot): string {
  if (!p.seed) return "🟫";
  if (ripe(p)) return SEEDS[p.seed].icon;
  return p.stage === 0 ? "🌰" : SEEDS[p.seed].sprout;
}
