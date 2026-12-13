/**
 * Nami's Minecraft body (Mineflayer). The NAMI backend starts this with Node and talks to it
 * over stdin/stdout, one JSON object per line:
 *   in : {"cmd":"connect",host,port,username,version?} | {"cmd":"act",id,action} | {"cmd":"chat",text} | {"cmd":"quit"}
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
let lastDanger = 0;
let wasDay = null;
let lastHurtBy = null;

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
    e.position.distanceTo(p) < 20 && (e.type === "hostile" || e.type === "mob" || e.type === "animal" || HOSTILE.has(e.name)))
    .map((e) => ({ name: e.name, distance: dist(e), hostile: HOSTILE.has(e.name) }))
    .sort((a, b) => a.distance - b.distance).slice(0, 6);
  send({ ev: "status", health: Math.round(bot.health), food: Math.round(bot.food),
    pos: [Math.round(p.x), Math.round(p.y), Math.round(p.z)], dimension: bot.game?.dimension,
    gamemode: bot.game?.gameMode, day: isDay(), holding: bot.heldItem?.name ?? null,
    inventory: inventorySummary(), players, mobs, task, mode: mode ? `${mode.type} ${mode.player ?? ""}`.trim() : null,
    version: bot.version, username: bot.username });
}
const isDay = () => { const t = bot.time?.timeOfDay ?? 0; return t < 12542 || t > 23460; };

function event(kind, detail, important = false) { send({ ev: "event", kind, detail, important }); }

// ---- actions -------------------------------------------------------------------------
function stopAll() {
  gen++;
  mode = null;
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
  bot.pathfinder.setGoal(new goals.GoalFollow(target, 1.5), true);
  while (target.isValid !== false && bot.entities[target.id] && Date.now() - t0 < maxMs) {
    if (target.position.distanceTo(bot.entity.position) < 3.3) {
      await bot.lookAt(target.position.offset(0, (target.height ?? 1.6) * 0.8, 0), true);
      bot.attack(target);
    }
    await sleep(450);
  }
  bot.pathfinder.setGoal(null);
  return !bot.entities[target.id] || target.isValid === false;
}

async function gotoNear(pos, range = 2) {
  await bot.pathfinder.goto(new goals.GoalNear(pos.x, pos.y, pos.z, range));
}

function findBuildItem(name) {
  const items = bot.inventory.items();
  if (name) return items.find((i) => i.name === name || i.name.includes(name)) ?? null;
  return items.filter((i) => BUILD_BLOCKS.some((b) => i.name === b || i.name.endsWith(b)))
    .sort((a, b) => b.count - a.count)[0] ?? null;
}

async function placeAt(pos, itemName) {
  const here = bot.blockAt(pos);
  if (here && here.boundingBox === "block") return true;              // already filled
  const dirs = [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]];
  for (const [dx, dy, dz] of dirs) {
    const ref = bot.blockAt(pos.offset(dx, dy, dz));
    if (!ref || ref.boundingBox !== "block") continue;
    if (bot.entity.position.distanceTo(pos.offset(0.5, 0.5, 0.5)) > 4.2) await gotoNear(pos, 3);
    const it = bot.inventory.items().find((i) => i.name === itemName);
    if (!it) return false;
    if (bot.heldItem?.name !== itemName) await bot.equip(it, "hand");
    await bot.placeBlock(ref, new Vec3(-dx, -dy, -dz));
    return true;
  }
  return false;
}

async function build(shape, blockName) {
  let item = findBuildItem(blockName);
  if (!item && bot.game?.gameMode === "creative") {
    const mcData = bot.registry;
    const want = mcData.itemsByName[blockName] ?? mcData.itemsByName.oak_planks;
    const Item = (await import("prismarine-item")).default(bot.registry);
    await bot.creative.setInventorySlot(36, new Item(want.id, 64));
    item = findBuildItem(want.name);
  }
  if (!item) return { ok: false, detail: `no blocks to build with${blockName ? ` (${blockName})` : ""}` };
  const yaw = bot.entity.yaw;
  // build in front of her: forward vector from yaw (Minecraft: yaw 0 = -z)
  const fx = Math.round(-Math.sin(yaw)), fz = Math.round(-Math.cos(yaw));
  const fwd = fx || fz ? [fx, fz] : [0, -1];
  const base = bot.entity.position.floored();
  const cells = shapeCells(shape, fwd);
  const myGen = gen;
  let placed = 0, failed = 0;
  for (const [x, y, z] of cells) {
    if (gen !== myGen) break;   // stopped or given something else
    const pos = base.offset(x, y, z);
    const left = bot.inventory.items().find((i) => i.name === item.name);
    if (!left) break;
    try { if (await placeAt(pos, item.name)) placed++; else failed++; } catch { failed++; }
  }
  const ok = placed >= Math.ceil(cells.length * 0.6);
  return { ok, detail: `${shape}: placed ${placed}/${cells.length} ${item.name}${failed ? `, ${failed} spots failed` : ""}` };
}

async function collect(block, count) {
  const names = blockAliases(block, bot.registry);
  const ids = names.map((n) => bot.registry.blocksByName[n]?.id).filter((x) => x !== undefined);
  if (!ids.length) return { ok: false, detail: `don't know a block called ${block}` };
  const before = inventorySummary().join();
  const positions = bot.findBlocks({ matching: ids, maxDistance: 48, count: Math.max(count, 1) * 2 });
  if (!positions.length) return { ok: false, detail: `no ${block} within 48 blocks` };
  const targets = positions.slice(0, count).map((p) => bot.blockAt(p)).filter(Boolean);
  await bot.collectBlock.collect(targets, { ignoreNoPath: true });
  const got = inventorySummary().join() !== before;
  return { ok: got, detail: got ? `collected ${targets.length} ${block}` : `couldn't pick up the ${block}` };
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
        : bot.nearestEntity((e) => e.name === a.target && e.position.distanceTo(bot.entity.position) < 24);
      if (!t) return { ok: false, detail: `no ${a.target || "monster"} nearby` };
      const won = await fight(t);
      return { ok: won, detail: won ? `beat the ${t.name}` : `the ${t.name} got away` };
    }
    case "build": return await build(a.shape, a.block);
    case "look": {
      const ent = playerEntity(a.player);
      if (!ent) return { ok: false, detail: "nobody to look at" };
      await bot.lookAt(ent.position.offset(0, 1.6, 0));
      return { ok: true, detail: `looking at ${ent.username}` };
    }
    case "emote": return await emote(a.kind);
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
      await bot.pathfinder.goto(new goals.GoalNearXZ(p.x + Math.cos(ang) * r, p.z + Math.sin(ang) * r, 3));
      return { ok: true, detail: "explored a bit" };
    }
    default: return { ok: false, detail: `unknown action ${a.type}` };
  }
}

async function runAction(id, a) {
  if (a.type !== "stop" && a.type !== "follow" && a.type !== "guard" && a.type !== "look") stopAll();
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
    if (!mode) task = ""; else task = `${mode.type === "guard" ? "guarding" : "following"} ${mode.player}`;
  }
  send({ ev: "done", id, ok: res.ok, detail: res.detail, action: a });
  status();
}
const describe = (a) => [a.type, a.block, a.count, a.shape, a.target, a.player, a.kind, a.item].filter((x) => x !== undefined && x !== null && x !== "").join(" ");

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
  bot.on("death", () => { stopAll(); event("death", lastHurtBy ? `killed, probably by a ${lastHurtBy}` : "died", true); });
  bot.on("chat", (from, text) => { if (from !== bot.username) send({ ev: "chat", from, text }); });
  bot.on("whisper", (from, text) => { if (from !== bot.username) send({ ev: "chat", from, text, whisper: true }); });
  bot.on("playerJoined", (p) => { if (!first && p.username !== bot.username) event("joined", `${p.username} joined`, false); });
  bot.on("playerLeft", (p) => { if (p.username !== bot.username) event("left", `${p.username} left`, false); });
  bot.on("entityHurt", (e) => {
    if (e !== bot.entity) return;
    const by = nearestHostile(bot.entity.position, 6);
    lastHurtBy = by?.name ?? null;
    event("hurt", `${by ? `a ${by.name} hit you` : "you got hurt"}, health ${Math.round(bot.health)}/20`, false);
    if (by && !busy && (!mode || mode.type === "guard")) void runAction("auto", { type: "attack", target: by.name });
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
