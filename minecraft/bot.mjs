/**
 * Nami's Minecraft body (Mineflayer). The NAMI backend starts this with Node and talks to it
 * over stdin/stdout, one JSON object per line:
 *   in : {"cmd":"connect",host,port,username,version?} | {"cmd":"act",id,action} | {"cmd":"chat",text} | {"cmd":"quit"}
 *   (challenge games: actions hide / seek / stay; events found / spotted / dimension)
 *   out: {"ev":"status",...} | {"ev":"event",kind,detail,important} | {"ev":"chat",from,text}
 *        | {"ev":"done",id,ok,detail} | {"ev":"spawn"} | {"ev":"end",reason} | {"ev":"error",message}
 * Only the closed set of actions in ACTIONS runs; the backend validates them first too.
 * Nothing here talks to any AI or the internet: it only joins the Minecraft server it's given.
 */
console.log = (...a) => console.error(...a);   // stdout is the JSON channel only

const { default: mineflayer } = await import("mineflayer");
const pf = await import("mineflayer-pathfinder");
const { pathfinder, Movements, goals } = pf.default ?? pf;
const cb = await import("mineflayer-collectblock");
const collectBlock = (cb.default ?? cb).plugin;
const { Vec3 } = await import("vec3").then((m) => m.default ?? m);
const { createInterface } = await import("node:readline");
const { HOSTILE, SHAPES, blockAliases, shapeCells, isFood, BUILD_BLOCKS } = await import("./lib.mjs");

process.on("uncaughtException", (e) => {   // a bad packet must not kill her body silently
  process.stdout.write(JSON.stringify({ ev: "error", message: String(e?.message ?? e).slice(0, 300) }) + "\n");
});
process.on("unhandledRejection", (e) => {
  process.stdout.write(JSON.stringify({ ev: "error", message: String(e?.message ?? e).slice(0, 300) }) + "\n");
});
const send = (o) => process.stdout.write(JSON.stringify(o) + "\n");
let bot = null;
let task = "";          // what she's doing right now (for the status line)
let mode = null;        // {type:"follow"|"guard", player}
let busy = false;
let gen = 0;            // bumps on every stop/new action, so long jobs notice they were cancelled
let lowHealthSaid = false;
let lostSaid = false;
let lastDanger = 0;
let wasDay = null;
let lastHurtBy = null;
let game = null;        // challenge game state: {type:"hide"|"seek", player, ...} (see hide/seek below)
let lastDim = null;

const REACH = 4.4;   // blocks; vanilla survival allows a bit more
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dist = (e) => (e && bot?.entity ? Math.round(e.position.distanceTo(bot.entity.position) * 10) / 10 : null);
const playerEntity = (name) => {
  if (name && bot.players[name]?.entity) return bot.players[name].entity;
  if (name) {
    const e = bot.nearestEntity((x) => x.type === "player" && x.username?.toLowerCase() === name.toLowerCase());
    if (e) return e;
  }
  // nobody named: the nearest other player
  const others = Object.values(bot.players).filter((p) => p.username !== bot.username && p.entity);
  others.sort((a, b) => dist(a.entity) - dist(b.entity));
  return others[0]?.entity ?? null;
};
const isHostile = (e) => e && e.type !== "player" && HOSTILE.has(e.name);
const nearestHostile = (around, range = 10) => bot.nearestEntity((e) => isHostile(e) &&
  e.position.distanceTo(around) <= range && e.isValid !== false);

function inventorySummary() {
  const counts = {};
  for (const it of bot.inventory.items()) counts[it.name] = (counts[it.name] ?? 0) + it.count;
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([n, c]) => `${n} x${c}`);
}

function status() {
  if (!bot?.entity) return;
  const p = bot.entity.position;
  const players = Object.values(bot.players).filter((x) => x.username !== bot.username)
    .map((x) => ({ name: x.username, distance: x.entity ? dist(x.entity) : null }));
  const mobs = Object.values(bot.entities).filter((e) => e !== bot.entity && e.type !== "player" && e.name &&
    !["item", "experience_orb", "arrow", "falling_block"].includes(e.name) &&
    e.position.distanceTo(p) < 20 && (e.type === "hostile" || e.type === "mob" || e.type === "animal" || HOSTILE.has(e.name)))
    .map((e) => ({ name: e.name, distance: dist(e), hostile: HOSTILE.has(e.name) }))
    .sort((a, b) => a.distance - b.distance).slice(0, 6);
  send({ ev: "status", health: Math.round(bot.health), food: Math.round(bot.food),
    pos: [Math.round(p.x), Math.round(p.y), Math.round(p.z)], dimension: bot.game?.dimension,
    gamemode: bot.game?.gameMode, day: isDay(), holding: bot.heldItem?.name ?? null,
    inventory: inventorySummary(), players, mobs, task, mode: mode ? `${mode.type} ${mode.player ?? ""}`.trim() : game ? game.type : null,
    version: bot.version, username: bot.username });
}
const isDay = () => { const t = bot.time?.timeOfDay ?? 0; return t < 12542 || t > 23460; };

function event(kind, detail, important = false) { send({ ev: "event", kind, detail, important }); }

// ---- actions -------------------------------------------------------------------------
function stopAll() {
  gen++;
  mode = null;
  if (game) { game = null; bot.setControlState("sneak", false); }
  bot.pathfinder.setGoal(null);
  try { bot.collectBlock.cancelTask(); } catch { /* none running */ }
  bot.clearControlStates();
  task = "";
}

async function equipBest(kind) {
  const order = kind === "weapon"
    ? ["netherite_sword", "diamond_sword", "iron_sword", "stone_sword", "golden_sword", "wooden_sword",
       "netherite_axe", "diamond_axe", "iron_axe", "stone_axe", "wooden_axe"]
    : [];
  for (const n of order) {
    const it = bot.inventory.items().find((i) => i.name === n);
    if (it) { await bot.equip(it, "hand"); return n; }
  }
  return null;
}

async function fight(target, maxMs = 25000) {
  await equipBest("weapon").catch(() => {});
  const t0 = Date.now();
  let hits = 0;
  const onHurt = (e) => { if (e === target) hits++; };
  bot.on("entityHurt", onHurt);
  bot.pathfinder.setGoal(new goals.GoalFollow(target, 1.5), true);
  while (target.isValid !== false && bot.entities[target.id] && Date.now() - t0 < maxMs) {
    if (target.position.distanceTo(bot.entity.position) < 3.3) {
      await bot.lookAt(target.position.offset(0, (target.height ?? 1.6) * 0.8, 0), true);
      bot.attack(target);
    }
    await sleep(450);
  }
  bot.pathfinder.setGoal(null);
  bot.removeListener("entityHurt", onHurt);
  fightHits = hits;
  return !bot.entities[target.id] || target.isValid === false;
}
let fightHits = 0;

function withTimeout(p, ms, what) {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => {
    bot.pathfinder.setGoal(null); rej(new Error(`${what} took too long`)); }, ms); })]).finally(() => clearTimeout(t));
}
async function gotoNear(pos, range = 2, ms = 40000) {
  await withTimeout(bot.pathfinder.goto(new goals.GoalNear(pos.x, pos.y, pos.z, range)), ms, "getting there");
}


async function placeAt(pos, itemName) {
  const here = bot.blockAt(pos);
  if (here && here.boundingBox === "block") return true;              // already filled
  const dirs = [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]];
  for (const [dx, dy, dz] of dirs) {
    const ref = bot.blockAt(pos.offset(dx, dy, dz));
    if (!ref || ref.boundingBox !== "block") continue;
    const reach = () => bot.entity.position.offset(0, 1.62, 0).distanceTo(pos.offset(0.5, 0.5, 0.5));
    if (reach() > REACH) {   // walk on the ground next to the spot (an XZ goal never makes her tower up)
      try { await withTimeout(bot.pathfinder.goto(new goals.GoalNearXZ(pos.x + 0.5, pos.z + 0.5, 2)), 15000, "walking over"); } catch { /* see below */ }
      if (reach() > REACH) throw new Error("out of reach");
    }
    const it = bot.inventory.items().find((i) => i.name === itemName);
    if (!it) return false;
    if (bot.heldItem?.name !== itemName) await bot.equip(it, "hand");
    await bot.placeBlock(ref, new Vec3(-dx, -dy, -dz));
    return true;
  }
  return false;
}

/** Bumpy ground: a block with nothing under it gets a short pillar from the ground up (max 4). */
async function propUp(pos, itemName) {
  let d = 1;
  while (d <= 4 && bot.blockAt(pos.offset(0, -d, 0))?.boundingBox !== "block") d++;
  if (d > 4 || d === 1) return false;
  for (let k = d - 1; k >= 1; k--) if (!(await placeAt(pos.offset(0, -k, 0), itemName))) return false;
  return true;
}

/** Is a player (her or Tally) standing in this block? */
function occupied(pos) {
  return Object.values(bot.entities).some((e) => e.type === "player" &&
    Math.floor(e.position.x) === pos.x && Math.floor(e.position.z) === pos.z &&
    pos.y >= Math.floor(e.position.y) && pos.y <= Math.floor(e.position.y) + 1);
}
async function stepOff(pos) {
  const away = bot.entity.position.minus(pos.offset(0.5, 0, 0.5));
  const dir = away.norm() > 0.1 ? away.normalize() : new Vec3(1, 0, 0);
  const to = bot.entity.position.plus(dir.scaled(2.5));
  try { await withTimeout(bot.pathfinder.goto(new goals.GoalNearXZ(to.x, to.z, 1)), 8000, "stepping aside"); } catch { /* try anyway */ }
}

async function build(shape, blockName) {
  const myGen = gen;
  // where she was asked: build in front of that spot, even if she has to go gather blocks first
  const yaw = bot.entity.yaw;   // Minecraft: yaw 0 = facing -z
  const fx = Math.round(-Math.sin(yaw)), fz = Math.round(-Math.cos(yaw));
  const fwd = fx || fz ? [fx, fz] : [0, -1];
  const base = bot.entity.position.floored();
  const cells = shapeCells(shape, fwd);
  const usable = (n) => (blockName ? n === blockName || n.includes(blockName)
    : BUILD_BLOCKS.some((b) => n === b || n.endsWith(b)));
  const have = () => countItems(usable);
  if (!have() && bot.game?.gameMode === "creative") {
    const want = bot.registry.itemsByName[blockName] ?? bot.registry.itemsByName.oak_planks;
    const Item = (await import("prismarine-item")).default(bot.registry);
    await bot.creative.setInventorySlot(36, new Item(want.id, 64));
  }
  if (!blockName && have() < cells.length && bot.game?.gameMode !== "creative") {
    // survival: top up with dirt (grass blocks drop dirt too). A hut needs 71: a few minutes.
    event("gathering", `getting ${cells.length - have()} dirt to build a ${shape}`, false);
    for (let round = 0; round < 3 && have() < cells.length && gen === myGen; round++) {
      const r = await collect("dirt", cells.length - have(), myGen);
      if (!r.ok && round === 0 && !have()) return { ok: false, detail: `no blocks to build with, and ${r.detail}` };
    }
    if (gen !== myGen) return { ok: false, detail: "stopped" };
    if (bot.entity.position.distanceTo(base) > 3) { try { await gotoNear(base, 1, 30000); } catch { /* build from here */ } }
  }
  if (!have()) return { ok: false, detail: `no blocks to build with${blockName ? ` (${blockName})` : ""}` };
  let placed = 0, failed = 0;
  const why = new Set();
  const used = new Set();
  for (const [x, y, z] of cells) {
    if (gen !== myGen) break;   // stopped or given something else
    const pos = base.offset(x, y, z);
    const pick = bot.inventory.items().filter((i) => usable(i.name)).sort((a, b) =>
      (b.name === bot.heldItem?.name) - (a.name === bot.heldItem?.name) || b.count - a.count)[0];
    if (!pick) break;
    used.add(pick.name);
    if (occupied(pos)) await stepOff(pos);
    try {
      let ok = await placeAt(pos, pick.name);
      if (!ok && await propUp(pos, pick.name)) ok = await placeAt(pos, pick.name);   // over a dip
      if (ok) placed++; else { failed++; why.add("nothing to stick it to"); }
    }
    catch (e) { failed++; why.add(String(e?.message ?? e).slice(0, 40)); }
  }
  const item = { name: [...used].join("+") || "blocks" };
  const ok = placed >= Math.ceil(cells.length * 0.6);
  const ranOut = placed + failed < cells.length && gen === myGen;
  return { ok, detail: `${shape}: placed ${placed}/${cells.length} ${item.name}${failed ? `, ${failed} spots failed (${[...why].join("; ")})` : ""}${ranOut ? ", ran out of blocks" : ""}` };
}

const countItems = (pred) => bot.inventory.items().filter((i) => pred(i.name)).reduce((n, i) => n + i.count, 0);

/** Can she get drops from this block with what she has? (stone needs a pickaxe, iron a stone one...) */
function canHarvest(block) {
  if (!block.harvestTools) return true;
  return bot.inventory.items().some((i) => block.harvestTools[i.type]);
}

async function collect(block, count, gen0 = gen) {
  const names = blockAliases(block, bot.registry);
  const ids = names.map((n) => bot.registry.blocksByName[n]?.id).filter((x) => x !== undefined);
  if (!ids.length) return { ok: false, detail: `don't know a block called ${block}` };
  const positions = bot.findBlocks({ matching: ids, maxDistance: 64, count: Math.max(count, 1) * 3 });
  if (!positions.length) return { ok: false, detail: `no ${block} within 64 blocks` };
  const sample = bot.blockAt(positions[0]);
  if (sample && !canHarvest(sample) && bot.game?.gameMode !== "creative") {
    const ok = ["wooden_pickaxe", "stone_pickaxe"].find((n) => sample.harvestTools[bot.registry.itemsByName[n]?.id]);
    if (!ok) return { ok: false, detail: `${sample.name} needs an iron pickaxe or better; she can't make that yet` };
    const tool = await ensurePickaxe(ok, gen0);
    if (!tool.ok) return tool;
  }
  // nearest first, and skip blocks right under Tally's feet
  const me = bot.entity.position;
  const targets = positions.map((p) => bot.blockAt(p)).filter(Boolean)
    .sort((a, b) => a.position.distanceTo(me) - b.position.distanceTo(me)).slice(0, count);
  let got = 0;
  for (const t of targets) {
    if (gen !== gen0) break;
    const before = countItems(() => true);
    try { await withTimeout(bot.collectBlock.collect(t, { ignoreNoPath: true }), 30000, "that block"); } catch { continue; }
    if (countItems(() => true) > before) got++;
  }
  return { ok: got > 0, detail: got ? `collected ${got}/${targets.length} ${block}` : `couldn't get any ${block}` };
}

// ---- crafting: planks -> sticks -> table -> pickaxe, so "go mine stone" just works ----------
async function craft(name, count = 1, needTable = false) {
  const item = bot.registry.itemsByName[name];
  if (!item) return { ok: false, detail: `no item called ${name}` };
  let table = null;
  if (needTable || !bot.recipesFor(item.id, null, 1, null).length) {
    table = bot.findBlock({ matching: bot.registry.blocksByName.crafting_table.id, maxDistance: 24 });
    if (!table) {
      const have = bot.inventory.items().find((i) => i.name === "crafting_table");
      if (!have) {
        const r = await craft("crafting_table", 1);
        if (!r.ok) return { ok: false, detail: `need a crafting table (${r.detail})` };
      }
      table = await placeNear("crafting_table");
      if (!table) return { ok: false, detail: "couldn't place a crafting table" };
    }
    if (table.position.distanceTo(bot.entity.position) > 4) await gotoNear(table.position, 2);
  }
  const recipe = bot.recipesFor(item.id, null, 1, table)[0];
  if (!recipe) return { ok: false, detail: `missing materials for ${name}` };
  const times = Math.max(1, Math.ceil(count / (recipe.result?.count ?? 1)));
  await bot.craft(recipe, times, table);
  return { ok: true, detail: `crafted ${name}` };
}

/** Put a block from her inventory on the ground next to her; returns the placed block. */
async function placeNear(itemName) {
  const it = bot.inventory.items().find((i) => i.name === itemName);
  if (!it) return null;
  const base = bot.entity.position.floored();
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const ground = bot.blockAt(base.offset(dx, -1, dz));
    const spot = bot.blockAt(base.offset(dx, 0, dz));
    if (ground?.boundingBox === "block" && spot && spot.boundingBox === "empty") {
      await bot.equip(it, "hand");
      try { await bot.placeBlock(ground, new Vec3(0, 1, 0)); } catch { continue; }
      const placed = bot.blockAt(base.offset(dx, 0, dz));
      if (placed?.name === itemName) return placed;
    }
  }
  return null;
}

const LOGS = (n) => n.endsWith("_log") && !n.startsWith("stripped_");
const PLANKS = (n) => n.endsWith("_planks");

/** Makes sure she has this pickaxe (wooden_pickaxe or stone_pickaxe), gathering and crafting what's missing. */
async function ensurePickaxe(target, gen0) {
  if (countItems((n) => n === target || (target === "wooden_pickaxe" && n.endsWith("_pickaxe")))) return { ok: true, detail: `has a ${target}` };
  // wooden: 3 planks + 2 sticks at a table (+4 planks for the table) -> 3 logs is plenty
  const needsStone = target === "stone_pickaxe";
  if (countItems(PLANKS) < 9 && countItems(LOGS) < 3) {
    const r = await collect("wood", 3, gen0);
    if (!r.ok) return { ok: false, detail: `needed wood for a pickaxe: ${r.detail}` };
  }
  const logs = bot.inventory.items().find((i) => LOGS(i.name));
  if (countItems(PLANKS) < 9 && logs) {
    const plank = bot.registry.itemsByName[logs.name.replace("_log", "_planks")] ?? bot.registry.itemsByName.oak_planks;
    const r = bot.recipesFor(plank.id, null, 1, null)[0];
    if (r) await bot.craft(r, Math.min(countItems(LOGS), 3), null);
  }
  if (countItems((n) => n === "stick") < 2) { const r = await craft("stick", 4); if (!r.ok) return r; }
  if (needsStone && countItems((n) => n === "cobblestone") < 3) {
    if (!bot.inventory.items().some((i) => i.name.endsWith("_pickaxe"))) {
      const r = await craft("wooden_pickaxe", 1, true); if (!r.ok) return r;
    }
    const c = await collect("stone", 3, gen0);
    if (!c.ok) return { ok: false, detail: `needed cobblestone: ${c.detail}` };
  }
  const r = await craft(target, 1, true);
  if (!r.ok) return r;
  event("crafted", `made a ${target.replace("_", " ")}`, false);
  return { ok: true, detail: `made a ${target}` };
}

async function emote(kind) {
  if (kind === "jump" || kind === "dance") {
    for (let i = 0; i < 3; i++) { bot.setControlState("jump", true); await sleep(350); bot.setControlState("jump", false); await sleep(250); }
  }
  if (kind === "spin" || kind === "dance") {
    const y0 = bot.entity.yaw;
    for (let i = 1; i <= 12; i++) { await bot.look(y0 + (i * Math.PI) / 6, 0, true); await sleep(70); }
  }
  if (kind === "crouch" || kind === "dance") {
    for (let i = 0; i < 4; i++) { bot.setControlState("sneak", true); await sleep(180); bot.setControlState("sneak", false); await sleep(180); }
  }
  return { ok: true, detail: kind };
}

// ---- challenge games ---------------------------------------------------------------------------
/** Can she actually see this player (not just know where they are)? Close, and no solid block between. */
function canSee(ent, range = 12) {
  if (!ent) return false;
  const eye = bot.entity.position.offset(0, 1.62, 0);
  const head = ent.position.offset(0, 1.5, 0);
  const d = eye.distanceTo(head);
  if (d > range) return false;
  try {
    const hit = bot.world.raycast(eye, head.minus(eye).normalize(), d);
    return !hit || hit.position.offset(0.5, 0.5, 0.5).distanceTo(eye) >= d - 0.5;
  } catch { return d <= 6; }
}

/** Hide and seek, Nami hides: run 20-35 blocks off, ideally behind leaves or into a dip, then crouch. */
async function hide(playerName) {
  const myGen = gen;
  const owner = playerEntity(playerName);
  const p = bot.entity.position;
  const leafIds = Object.values(bot.registry.blocksByName).filter((b) => b.name.endsWith("_leaves")).map((b) => b.id);
  const leaves = bot.findBlocks({ matching: leafIds, maxDistance: 40, count: 60 })
    .filter((v) => v.distanceTo(p) > 16 && (!owner || v.distanceTo(owner.position) > 16));
  let spot = leaves.length ? leaves[Math.floor(Math.random() * leaves.length)] : null;
  if (!spot) { const ang = Math.random() * Math.PI * 2, r = 20 + Math.random() * 15; spot = p.offset(Math.cos(ang) * r, 0, Math.sin(ang) * r); }
  try { await withTimeout(bot.pathfinder.goto(new goals.GoalNearXZ(spot.x, spot.z, 2)), 45000, "finding a spot"); } catch { /* hide wherever she got to */ }
  if (gen !== myGen) return { ok: false, detail: "stopped" };
  bot.setControlState("sneak", true);
  game = { type: "hide", player: owner?.username ?? playerName ?? null, at: Date.now() };
  return { ok: true, detail: "hidden" };
}

/** Hide and seek, Nami seeks: walk a widening spiral of spots and only "find" someone she can really see. */
async function seek(playerName) {
  const myGen = gen;
  game = { type: "seek", player: playerName ?? null, at: Date.now() };
  const home = bot.entity.position.clone();
  for (let i = 0; i < 30 && gen === myGen && game?.type === "seek"; i++) {
    const r = 8 + i * 3, ang = i * 2.4;
    try { await withTimeout(bot.pathfinder.goto(new goals.GoalNearXZ(home.x + Math.cos(ang) * r, home.z + Math.sin(ang) * r, 3)), 20000, "searching"); }
    catch { /* try the next spot */ }
    if (game?.found) break;
    await bot.look(bot.entity.yaw + Math.PI, 0, false).catch(() => {});   // peek behind her
    await sleep(600);
  }
  const found = game?.found;
  if (gen === myGen) game = null;
  return found ? { ok: true, detail: `found ${found}` } : { ok: false, detail: "searched everywhere and gave up" };
}

function gameTick() {
  if (!game) return;
  const ent = playerEntity(game.player);
  if (game.type === "hide" && ent && dist(ent) <= 3) {
    event("found", `${ent.username} found you after ${Math.round((Date.now() - game.at) / 1000)} s`, true);
    game = null; bot.setControlState("sneak", false);
  } else if (game.type === "seek" && !game.found && ent && canSee(ent)) {
    game.found = ent.username;
    event("spotted", `you spotted ${ent.username} ${dist(ent)} blocks away`, true);
    bot.pathfinder.setGoal(new goals.GoalFollow(ent, 1.5), true);
  }
}

async function act(a) {
  switch (a.type) {
    case "stop": stopAll(); return { ok: true, detail: "stopped" };
    case "follow": case "guard": {
      const ent = playerEntity(a.player);
      if (!ent) return { ok: false, detail: `can't see ${a.player || "anyone"} nearby` };
      bot.pathfinder.setGoal(new goals.GoalFollow(ent, 2), true);
      mode = { type: a.type, player: ent.username };
      return { ok: true, detail: `${a.type === "guard" ? "guarding" : "following"} ${ent.username}` };
    }
    case "come": {
      const ent = playerEntity(a.player);
      if (!ent) return { ok: false, detail: `can't see ${a.player || "anyone"} nearby` };
      await gotoNear(ent.position, 2);
      return { ok: true, detail: `next to ${ent.username}` };
    }
    case "goto": await gotoNear(new Vec3(a.x, a.y, a.z), 1); return { ok: true, detail: `at ${a.x} ${a.y} ${a.z}` };
    case "collect": return await collect(a.block, a.count ?? 4);
    case "attack": {
      const t = a.target === "nearest" || !a.target ? nearestHostile(bot.entity.position, 24)
        : bot.nearestEntity((e) => e.type !== "player" && e.name === a.target && e.position.distanceTo(bot.entity.position) < 24);
      if (!t) return { ok: false, detail: `no ${a.target || "monster"} nearby` };
      const won = await fight(t);
      return { ok: won, detail: won ? `beat the ${t.name} (${fightHits} hits)` : `the ${t.name} got away after ${fightHits} hits` };
    }
    case "build": return await build(a.shape, a.block);
    case "craft": {
      if (a.item === "wooden_pickaxe" || a.item === "stone_pickaxe") return await ensurePickaxe(a.item, gen);
      return await craft(a.item, a.count ?? 1);
    }
    case "look": {
      const ent = playerEntity(a.player);
      if (!ent) return { ok: false, detail: "nobody to look at" };
      await bot.lookAt(ent.position.offset(0, 1.6, 0));
      return { ok: true, detail: `looking at ${ent.username}` };
    }
    case "emote": return await emote(a.kind);
    case "hide": return await hide(a.player);
    case "seek": return await seek(a.player);
    case "stay": {   // protect-Nami challenge: she stays put and doesn't fight; Tally defends her
      mode = { type: "stay" };
      bot.setControlState("sneak", true);
      return { ok: true, detail: "staying right here" };
    }
    case "eat": {
      const food = bot.inventory.items().find((i) => isFood(i.name, bot.registry));
      if (!food) return { ok: false, detail: "no food" };
      await bot.equip(food, "hand");
      await bot.consume();
      return { ok: true, detail: `ate ${food.name}` };
    }
    case "give": {
      const ent = playerEntity(a.player);
      const it = bot.inventory.items().find((i) => i.name === a.item || i.name.includes(a.item));
      if (!it) return { ok: false, detail: `no ${a.item}` };
      if (ent) { await gotoNear(ent.position, 2).catch(() => {}); await bot.lookAt(ent.position.offset(0, 1.4, 0)); }
      await bot.toss(it.type, null, Math.min(a.count ?? it.count, it.count));
      return { ok: true, detail: `gave ${it.name}` };
    }
    case "sleep": {
      const bed = bot.findBlock({ matching: (b) => b.name.endsWith("_bed"), maxDistance: 24 });
      if (!bed) return { ok: false, detail: "no bed nearby" };
      await gotoNear(bed.position, 2);
      await bot.sleep(bed);
      return { ok: true, detail: "in bed" };
    }
    case "explore": {
      const r = 18 + Math.random() * 14, ang = Math.random() * Math.PI * 2;
      const p = bot.entity.position;
      await withTimeout(bot.pathfinder.goto(new goals.GoalNearXZ(p.x + Math.cos(ang) * r, p.z + Math.sin(ang) * r, 3)), 40000, "exploring");
      return { ok: true, detail: "explored a bit" };
    }
    default: return { ok: false, detail: `unknown action ${a.type}` };
  }
}

async function runAction(id, a) {
  // a job pauses following/guarding; she goes back to it afterwards (unless told to stop)
  const resume = ["follow", "guard", "stop"].includes(a.type) || !["follow", "guard"].includes(mode?.type) ? null : mode;
  if (a.type !== "stop" && a.type !== "follow" && a.type !== "guard" && a.type !== "look") stopAll();
  if (a.type !== "stay") bot.setControlState("sneak", false);
  else if (a.type === "follow" || a.type === "guard") { try { bot.collectBlock.cancelTask(); } catch { /* */ } }
  busy = true;
  task = describe(a);
  let res;
  try {
    res = await act(a);
  } catch (e) {
    res = { ok: false, detail: String(e?.message ?? e).slice(0, 160) };
  } finally {
    busy = false;
    if (resume && !mode && a.type !== "goto" && a.type !== "sleep") {
      const ent = playerEntity(resume.player);
      if (ent) { mode = resume; bot.pathfinder.setGoal(new goals.GoalFollow(ent, 2), true); }
    }
    if (!mode) task = game ? (game.type === "hide" ? "hiding" : "seeking") : "";
    else task = mode.type === "stay" ? "staying put" : `${mode.type === "guard" ? "guarding" : "following"} ${mode.player}`;
  }
  send({ ev: "done", id, ok: res.ok, detail: res.detail, action: a });
  status();
}
const describe = (a) => [a.type, a.block, a.item, a.count, a.shape, a.target, a.player, a.kind].filter((x) => x !== undefined && x !== null && x !== "").join(" ");

// ---- connection ---------------------------------------------------------------------------
function connect(o) {
  bot = mineflayer.createBot({ host: o.host || "127.0.0.1", port: o.port || 25565, username: o.username || "Nami",
    auth: "offline", version: o.version || false, hideErrors: true, checkTimeoutInterval: 60_000 });
  bot.loadPlugin(pathfinder);
  bot.loadPlugin(collectBlock);
  let first = true;
  bot.once("spawn", () => {
    const m = new Movements(bot);
    m.allowParkour = true;
    m.canDig = true;
    bot.pathfinder.setMovements(m);
    wasDay = isDay();
  });
  bot.on("spawn", () => { send({ ev: "spawn", first, version: bot.version }); if (!first) event("respawn", "back after dying", true); first = false; status(); });
  bot.on("death", () => { const m = mode; stopAll(); mode = m; event("death", lastHurtBy ? `killed, probably by a ${lastHurtBy}` : "died", true); });
  bot.on("chat", (from, text) => { if (from !== bot.username) send({ ev: "chat", from, text }); });
  bot.on("whisper", (from, text) => { if (from !== bot.username) send({ ev: "chat", from, text, whisper: true }); });
  bot.on("playerJoined", (p) => { if (!first && p.username !== bot.username) event("joined", `${p.username} joined`, false); });
  bot.on("playerLeft", (p) => { if (p.username !== bot.username) event("left", `${p.username} left`, false); });
  bot.on("entityHurt", (e) => {
    if (e !== bot.entity) return;
    const by = nearestHostile(bot.entity.position, 6);
    lastHurtBy = by?.name ?? null;
    event("hurt", `${by ? `a ${by.name} hit you` : "you got hurt"}, health ${Math.round(bot.health)}/20`, false);
    if (by && !busy && !game && (!mode || mode.type === "guard")) void runAction("auto", { type: "attack", target: by.name });
  });
  bot.on("health", () => {
    if (bot.health <= 6 && !lowHealthSaid) { lowHealthSaid = true; event("low_health", `health ${Math.round(bot.health)}/20`, true); }
    if (bot.health >= 12) lowHealthSaid = false;
  });
  bot.on("playerCollect", (collector, item) => {
    if (collector !== bot.entity) return;
    const drop = item.getDroppedItem?.();
    if (drop && /diamond|emerald|ancient_debris|netherite/.test(drop.name)) event("found", `picked up ${drop.name}!`, true);
  });
  bot.on("kicked", (r) => send({ ev: "end", reason: `kicked: ${typeof r === "string" ? r : JSON.stringify(r)}`.slice(0, 300) }));
  bot.on("end", (r) => { send({ ev: "end", reason: String(r ?? "disconnected") }); });
  bot.on("error", (e) => send({ ev: "error", message: String(e?.message ?? e).slice(0, 300) }));

  let tick = 0;
  bot.on("physicsTick", () => {
    if (++tick % 20 !== 0 || !bot.entity) return;      // once a second
    const now = Date.now();
    const creeper = bot.nearestEntity((e) => e.name === "creeper" && e.position.distanceTo(bot.entity.position) < 7);
    if (creeper && now - lastDanger > 20000) { lastDanger = now; event("danger", `a creeper is ${dist(creeper)} blocks away!`, true); }
    const day = isDay();
    if (wasDay !== null && day !== wasDay) event(day ? "morning" : "night", day ? "the sun came up" : "it's getting dark, monsters will spawn", !day);
    wasDay = day;
    gameTick();
    const dim = bot.game?.dimension;
    if (lastDim && dim && dim !== lastDim) event("dimension", `you went to ${String(dim).replace("minecraft:", "")}`, true);
    lastDim = dim ?? lastDim;
    if (mode && mode.type !== "stay" && !busy && tick % 40 === 0) {   // re-aim at Tally (new entity after respawn or teleport)
      const ent = playerEntity(mode.player);
      const goal = bot.pathfinder.goal;
      if (ent && (!goal || goal.entity !== ent)) bot.pathfinder.setGoal(new goals.GoalFollow(ent, 2), true);
      if (!ent && !lostSaid) { lostSaid = true; event("lost", `can't see ${mode.player} anymore`, true); }
      if (ent) lostSaid = false;
    }
    if (mode?.type === "guard" && !busy) {
      const owner = bot.players[mode.player]?.entity;
      const threat = owner && nearestHostile(owner.position, 8);
      if (threat) void runAction("auto", { type: "attack", target: threat.name }).then(() => {
        if (mode?.type === "guard") { const o = bot.players[mode.player]?.entity; if (o) bot.pathfinder.setGoal(new goals.GoalFollow(o, 2), true); }
      });
    }
    if (!busy && bot.food <= 14 && bot.game?.gameMode !== "creative" && tick % 100 === 0) {
      const food = bot.inventory.items().find((i) => isFood(i.name, bot.registry));
      if (food) void bot.equip(food, "hand").then(() => bot.consume()).catch(() => {});
    }
    if (tick % 40 === 0) status();
  });
}

// ---- stdin commands --------------------------------------------------------------------------
const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.cmd === "connect" && !bot) connect(m);
  else if (m.cmd === "act" && bot?.entity) void runAction(m.id, m.action);
  else if (m.cmd === "act") send({ ev: "done", id: m.id, ok: false, detail: "not in the world yet" });
  else if (m.cmd === "chat" && bot?.entity) bot.chat(String(m.text).slice(0, 250));
  else if (m.cmd === "status") status();
  else if (m.cmd === "quit") { try { bot?.quit("bye!"); } catch { /* */ } setTimeout(() => process.exit(0), 300); }
});
rl.on("close", () => { try { bot?.quit(); } catch { /* */ } process.exit(0); });
send({ ev: "hello", shapes: Object.keys(SHAPES) });
