/** Pure helpers for bot.mjs (tested with node --test). */

export const HOSTILE = new Set(["zombie", "husk", "drowned", "zombie_villager", "skeleton", "stray", "bogged",
  "creeper", "spider", "cave_spider", "witch", "slime", "magma_cube", "phantom", "pillager", "vindicator",
  "evoker", "ravager", "silverfish", "endermite", "blaze", "ghast", "wither_skeleton", "piglin_brute",
  "hoglin", "zoglin", "guardian", "elder_guardian", "shulker", "vex", "breeze"]);

// building blocks she's happy to use (name or name suffix)
export const BUILD_BLOCKS = ["_planks", "cobblestone", "dirt", "stone", "stone_bricks", "bricks", "sandstone",
  "_wool", "_concrete", "cobbled_deepslate", "glass", "_log", "netherrack", "end_stone", "blackstone"];

const HEART = [   // bottom row first; x = block (6 tall: she can reach the top from the ground)
  "...x...",
  "..xxx..",
  ".xxxxx.",
  "xxxxxxx",
  "xxxxxxx",
  ".xx.xx.",
];

/** Each shape: cells as [right, up, forward] in placing order (every cell touches one placed before or the ground). */
export const SHAPES = {
  pillar: () => [0, 1, 2, 3, 4].map((y) => [0, y, 2]),
  wall: () => byRows([-2, -1, 0, 1, 2].flatMap((r) => [0, 1, 2].map((y) => [r, y, 2]))),
  tower: () => byRows(ring(1, 2, 4).flatMap(([r, f]) => [0, 1, 2, 3, 4].map((y) => [r, y, f]))),
  hut: () => {
    const walls = ring(2, 2, 6).flatMap(([r, f]) => [0, 1, 2].map((y) => [r, y, f]))
      .filter(([r, y, f]) => !(r === 0 && f === 2 && y < 2));          // doorway
    const roof = [];
    for (let r = -2; r <= 2; r++) for (let f = 2; f <= 6; f++) roof.push([r, 3, f]);
    roof.sort((a, b) => Math.max(Math.abs(b[0]), Math.abs(b[2] - 4)) - Math.max(Math.abs(a[0]), Math.abs(a[2] - 4)));
    // walls bottom-up, corners first, so the block over the door has neighbours
    walls.sort((a, b) => a[1] - b[1] || Math.abs(b[0]) - Math.abs(a[0]) || a[2] - b[2]);
    return [...walls, ...roof];
  },
  heart: () => byRows(HEART.flatMap((row, y) => [...row].flatMap((c, i) => (c === "x" ? [[i - 3, y, 3]] : [])))),
  bridge: () => [1, 2, 3, 4, 5, 6, 7, 8].map((f) => [0, -1, f]),
  // ---- blueprint set (challenge mode "build from a blueprint"; also plain build commands) ----
  arch: () => {
    const legs = [-2, 2].flatMap((r) => [0, 1, 2].map((y) => [r, y, 3]));
    const top = [-2, 2, -1, 1, 0].map((r) => [r, 3, 3]);             // from the legs inward
    return [...byRows(legs), ...top];
  },
  pyramid: () => byRows([0, 1, 2].flatMap((y) => {
    const out = [];
    for (let r = -2 + y; r <= 2 - y; r++) for (let f = 2 + y; f <= 6 - y; f++) out.push([r, y, f]);
    return out;
  })),
  well: () => {
    const floor = [[0, 0, 3]];                                         // a shallow well: she can't get stuck in it
    const rim = ring(1, 2, 4).flatMap(([r, f]) => [0, 1].map((y) => [r, y, f]));
    const posts = [[-1, 2], [1, 2], [-1, 4], [1, 4]].flatMap(([r, f]) => [2, 3].map((y) => [r, y, f]));
    const roof = [];
    for (let r = -1; r <= 1; r++) for (let f = 2; f <= 4; f++) roof.push([r, 4, f]);
    roof.sort((a, b) => (Math.abs(b[0]) + Math.abs(b[2] - 3)) - (Math.abs(a[0]) + Math.abs(a[2] - 3)));   // corners first
    return [...floor, ...byRows(rim), ...byRows(posts), ...roof];
  },
  lighthouse: () => {   // 6 tall like the heart, so she can reach the top from the ground; no door to get trapped in
    const body = ring(1, 2, 4).flatMap(([r, f]) => [0, 1, 2, 3, 4].map((y) => [r, y, f]));
    const cap = [];
    for (let r = -1; r <= 1; r++) for (let f = 2; f <= 4; f++) if (r || f !== 3) cap.push([r, 5, f]);
    cap.push([0, 5, 3]);
    return [...byRows(body), ...cap];
  },
};

/** The challenge blueprints: what each one is, so Tally can build the same thing in a build-off. */
export const BLUEPRINTS = {
  hut: "a 5x5 hut with a doorway and a flat roof (71 blocks)",
  tower: "a hollow 3x3 tower, 5 tall",
  heart: "a heart, 7 wide and 6 tall",
  arch: "an arch: two 3-tall legs 4 apart and a 5-wide top",
  pyramid: "a 3-step pyramid: 5x5, then 3x3, then 1 on top (35 blocks)",
  well: "a well: a 3x3 ring 2 tall around a 1-deep middle, four corner posts and a 3x3 roof",
  lighthouse: "a hollow 3x3 lighthouse, 5 tall with a closed top (6 tall in all)",
};

function ring(half, f0, f1) {
  const out = [];
  for (let r = -half; r <= half; r++) for (let f = f0; f <= f1; f++)
    if (Math.abs(r) === half || f === f0 || f === f1) out.push([r, f]);
  return out;
}
// bottom-up, and from the middle outward inside a row
function byRows(cells) {
  return [...cells].sort((a, b) => a[1] - b[1] || Math.abs(a[0]) - Math.abs(b[0]) || a[2] - b[2]);
}

/** World offsets [x, y, z] for a shape built in front of her. fwd = [fx, fz] unit vector. */
export function shapeCells(shape, fwd) {
  const make = SHAPES[shape];
  if (!make) throw new Error(`unknown shape ${shape}`);
  const [fx, fz] = fwd;
  const [rx, rz] = [-fz, fx];
  return make().map(([r, y, f]) => [r * rx + f * fx, y, r * rz + f * fz]);
}

const ALIASES = {
  dirt: ["dirt", "grass_block", "grass"], wood: "_log", log: "_log", logs: "_log", tree: "_log", trees: "_log",
  planks: "_planks", plank: "_planks", cobble: "cobblestone", rocks: "stone", rock: "stone",
  diamond: ["diamond_ore", "deepslate_diamond_ore"], diamonds: ["diamond_ore", "deepslate_diamond_ore"],
  iron: ["iron_ore", "deepslate_iron_ore"], coal: ["coal_ore", "deepslate_coal_ore"],
  gold: ["gold_ore", "deepslate_gold_ore"], copper: ["copper_ore", "deepslate_copper_ore"],
  flowers: ["poppy", "dandelion", "cornflower", "oxeye_daisy", "azure_bluet", "allium", "blue_orchid"],
  flower: ["poppy", "dandelion", "cornflower", "oxeye_daisy", "azure_bluet", "allium", "blue_orchid"],
};

/** Block names a request like "wood" or "oak_log" means, limited to blocks this version has. */
export function blockAliases(word, registry) {
  const w = String(word || "").toLowerCase().trim().replace(/\s+/g, "_");
  const all = Object.keys(registry.blocksByName);
  const a = ALIASES[w];
  let names;
  if (Array.isArray(a)) names = a;
  else if (typeof a === "string") names = a.startsWith("_") ? all.filter((n) => n.endsWith(a) && !n.startsWith("stripped_")) : [a];
  else if (registry.blocksByName[w]) names = [w];
  else names = all.filter((n) => n.includes(w)).slice(0, 8);
  return names.filter((n) => registry.blocksByName[n]);
}

export function isFood(name, registry) {
  return Boolean(registry.foodsByName?.[name]) && !/rotten_flesh|spider_eye|poisonous|pufferfish|suspicious/.test(name);
}
