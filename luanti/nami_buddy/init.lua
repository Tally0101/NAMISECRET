--[[
Nami's Luanti body. The NAMI app (backend on this PC, 127.0.0.1) is her brain; this mod is
her body in the world: one friendly character that follows you, mines, builds, crafts, fights
monsters, plays hide and seek and talks in chat.

How it talks to NAMI: every fraction of a second the mod POSTs what happened (events, chat,
status, results) to http://127.0.0.1:8765/api/luanti/link and gets back commands. It sends
a token from link.conf that NAMI wrote when it installed the mod, so nothing else on the PC
can drive her. This needs the mod listed in the setting secure.http_mods (NAMI adds it).

Only a closed set of commands runs (the same ones as her Minecraft body), and every command
is checked here again: she never digs or builds in protected areas, never hits players, and
only adds/removes the blocks her job needs. She isn't saved with the world (static_save off):
if NAMI or the game closes, she just leaves.
]]

local core = core or minetest
local MOD = core.get_current_modname()
local PATH = core.get_modpath(MOD)
local http = core.request_http_api and core.request_http_api()

-- ---------------------------------------------------------------------------------------
-- link settings (written by NAMI's installer next to this file)
local conf = { url = "http://127.0.0.1:8765", token = "" }
do
	local f = io.open(PATH .. "/link.conf", "r")
	if f then
		for line in f:lines() do
			local k, v = line:match("^%s*([%w_]+)%s*=%s*(.-)%s*$")
			if k == "url" and v:match("^http://127%.0%.0%.1:%d+$") then conf.url = v end
			if k == "url" and v:match("^http://localhost:%d+$") then conf.url = v end
			if k == "token" and v:match("^[%w%-_]+$") then conf.token = v end
		end
		f:close()
	end
end

local function log(msg) core.log("action", "[nami_buddy] " .. msg) end

-- ---------------------------------------------------------------------------------------
-- state (there is one Nami)
local S = {
	name = "Nami", owner = nil, obj = nil, active = false, first = true,
	bag = {},              -- item name -> count (her inventory)
	mode = nil,            -- {type="follow"|"guard"|"stay", player=name}
	job = nil,             -- {id=, action=, co=, cancel=false}
	game = nil,            -- hide and seek: {type="hide"|"seek", player=, at=, found=}
	task = "",
	fight = nil,           -- object she is fighting right now (guard / self defence)
	punch_t = 0,
	low_said = false, danger_t = -100, lost_said = false,
	was_day = nil, waiting_t = 0, respawn_at = nil, hurt_by = nil,
}
local outbox = {}          -- messages for NAMI
local inflight = false
local poll_t, status_t, last_ok = 0, 0, 0
local linked_said = false

local function send(m)
	if #outbox < 300 then outbox[#outbox + 1] = m end
end
local function event(kind, detail, important)
	send({ ev = "event", kind = kind, detail = detail, important = important and true or false })
end

-- ---------------------------------------------------------------------------------------
-- small helpers
local function short(name) return (name:gsub("^[^:]*:", "")) end
local function hdist(a, b) return math.sqrt((a.x - b.x) ^ 2 + (a.z - b.z) ^ 2) end
local function dist(a, b) return vector.distance(a, b) end
local function round1(x) return math.floor(x * 10 + 0.5) / 10 end
local function node_pos(p) return { x = math.floor(p.x + 0.5), y = math.floor(p.y + 0.5), z = math.floor(p.z + 0.5) } end
local function mypos() return S.obj and S.obj:get_pos() end
local function objects_near(pos, r)
	if core.objects_inside_radius then
		local out = {}
		for o in core.objects_inside_radius(pos, r) do out[#out + 1] = o end
		return out
	end
	return core.get_objects_inside_radius(pos, r)
end

local function player(name)
	if name then
		local p = core.get_player_by_name(name)
		if p then return p end
		for _, q in ipairs(core.get_connected_players()) do
			if q:get_player_name():lower() == name:lower() then return q end
		end
	end
	-- nobody named: the owner, else the nearest player
	if S.owner and name ~= S.owner then
		local o = core.get_player_by_name(S.owner)
		if o then return o end
	end
	local me, best, bd = mypos(), nil, 1e9
	for _, q in ipairs(core.get_connected_players()) do
		local d = me and dist(me, q:get_pos()) or 0
		if d < bd then best, bd = q, d end
	end
	return best
end

local function is_hostile(ent)
	if not ent then return false end
	if ent.type == "monster" or ent.is_monster or ent.hostile then return true end
	return ent.name and (ent.name:find("zombie") or ent.name:find("skeleton") or ent.name:find("spider")
		or ent.name:find("creeper") or ent.name:find("oerkki") or ent.name:find("dungeon_master")) and true or false
end
local function is_mob(o)
	local ent = o:get_luaentity()
	return ent and ent.name ~= MOD .. ":nami" and ent.name ~= "__builtin:item"
		and ent.name ~= "__builtin:falling_node" and (o:get_hp() or 0) > 0 and ent
end

local function bag_add(name, n)
	if name == "" or n <= 0 then return end
	S.bag[name] = (S.bag[name] or 0) + n
end
local function bag_take(name, n)
	local have = S.bag[name] or 0
	if have < n then return false end
	S.bag[name] = have - n
	if S.bag[name] == 0 then S.bag[name] = nil end
	return true
end
local function bag_summary()
	local list = {}
	for k, v in pairs(S.bag) do list[#list + 1] = { k, v } end
	table.sort(list, function(a, b) return a[2] > b[2] end)
	local out = {}
	for i = 1, math.min(12, #list) do out[i] = short(list[i][1]) .. " x" .. list[i][2] end
	return out
end
local function creative()
	return core.settings:get_bool("creative_mode") or false
end
local function is_day()
	local t = core.get_timeofday()
	return t > 0.2 and t < 0.805
end
local function protected(pos) return core.is_protected(pos, S.name) end

-- ---------------------------------------------------------------------------------------
-- her body (one entity)
local SPEED, GRAVITY, JUMP = 4.0, -10, 5.6
local nav = { target = nil, range = 2, path = nil, repath = 0, arrived = false, stuck = false, still = 0, last = nil,
	best = 1e9, best_t = 0 }

local function nav_set(target, range)
	nav.target, nav.range, nav.path, nav.repath = target, range or 2, nil, 0
	nav.arrived, nav.stuck, nav.still, nav.last = false, false, 0, nil
	nav.best, nav.best_t = 1e9, 0
end
local function nav_clear() nav.target, nav.path = nil, nil end
local function goal_pos()
	local t = nav.target
	if type(t) == "function" then return t() end
	return t
end

local MESH = core.get_modpath("player_api") or core.get_modpath("mcl_player")
local ANIM = { stand = { x = 0, y = 79 }, walk = { x = 168, y = 187 }, mine = { x = 189, y = 198 },
	sit = { x = 81, y = 160 }, walk_mine = { x = 200, y = 219 } }
local anim_now = nil
local function anim(name)
	if not S.obj or not MESH or anim_now == name then return end
	anim_now = name
	S.obj:set_animation(ANIM[name], name == "walk" and 30 or 30, 0)
end

local function face(pos)
	local me = mypos()
	if me and pos then S.obj:set_yaw(math.atan2(-(pos.x - me.x), pos.z - me.z)) end
end

core.register_entity(MOD .. ":nami", {
	initial_properties = {
		physical = true, collide_with_objects = true, pointable = true,
		collisionbox = { -0.3, 0.0, -0.3, 0.3, 1.7, 0.3 }, selectionbox = { -0.3, 0.0, -0.3, 0.3, 1.77, 0.3 },
		visual = MESH and "mesh" or "cube", mesh = MESH and "character.b3d" or nil,
		textures = MESH and { "character.png" } or { "default_wood.png" },
		visual_size = MESH and { x = 1, y = 1 } or { x = 0.6, y = 1.7 },
		stepheight = 0.6, hp_max = 20, makes_footstep_sound = true, static_save = false,
		nametag_color = "#ff9ad5",
	},
	on_activate = function(self, staticdata)
		if staticdata ~= "nami" or (S.obj and S.obj ~= self.object) then
			self.object:remove()   -- a stale copy (she is never saved with the world)
			return
		end
		self.object:set_armor_groups({ fleshy = 100 })
		self.object:set_acceleration({ x = 0, y = GRAVITY, z = 0 })
	end,
	get_staticdata = function() return "" end,
	on_punch = function(self, puncher, _t, _caps, _dir, damage)
		if puncher and puncher:is_player() then
			-- players can't hurt her (a tap is a hello); NAMI hears about it
			event("poked", puncher:get_player_name() .. " poked you", false)
			return true
		end
		local ent = puncher and puncher:get_luaentity()
		S.hurt_by = ent and short(ent.name or "something") or nil
		local hp = self.object:get_hp() - (damage or 0)
		event("hurt", (S.hurt_by and ("a " .. S.hurt_by .. " hit you") or "you got hurt") .. ", health " .. math.max(0, hp) .. "/20", false)
		if hp <= 8 and hp > 0 and not S.low_said then
			S.low_said = true
			event("low_health", "health " .. hp .. "/20", true)
		end
		if puncher and ent and (not S.mode or S.mode.type ~= "stay") and not S.job then S.fight = puncher end
		return false
	end,
	on_death = function(self)
		event("death", S.hurt_by and ("killed, probably by a " .. S.hurt_by) or "died", true)
		S.obj, S.fight, S.low_said = nil, nil, false
		S.respawn_at = 3
	end,
	on_rightclick = function(self, clicker)
		if clicker and clicker:is_player() then
			send({ ev = "chat", from = clicker:get_player_name(), text = "(waves at " .. S.name .. ")" })
		end
	end,
	on_step = function(self, dtime, moveresult)
		if S.obj ~= self.object then self.object:remove() return end
		local pos = self.object:get_pos()
		local vel = self.object:get_velocity()
		local goal = nav.target and goal_pos()
		if not goal or hdist(pos, goal) <= nav.range and math.abs(pos.y - goal.y) < 2.5 then
			if nav.target then nav.arrived = true end
			self.object:set_velocity({ x = 0, y = vel.y, z = 0 })
			if anim_now == "walk" then anim("stand") end
			return
		end
		-- path: recompute every 2 s (the target may move)
		nav.repath = nav.repath - dtime
		if nav.repath <= 0 then
			nav.repath = 2
			local p = core.find_path(node_pos(pos), node_pos(goal), 24, 1, 3, "A*_noprefetch")
			if p and #p > 1 then table.remove(p, 1) end
			nav.path = p
		end
		local wp = goal
		if nav.path and nav.path[1] then
			wp = nav.path[1]
			if hdist(pos, wp) < 0.45 then
				table.remove(nav.path, 1)
				wp = nav.path[1] or goal
			end
		end
		local dx, dz = wp.x - pos.x, wp.z - pos.z
		local len = math.sqrt(dx * dx + dz * dz)
		if len > 0.01 then dx, dz = dx / len * SPEED, dz / len * SPEED end
		local vy = vel.y
		local ground = moveresult and moveresult.touching_ground
		local blocked = false
		for _, c in ipairs(moveresult and moveresult.collisions or {}) do
			if c.type == "node" and c.axis ~= "y" then blocked = true end
		end
		if ground and (blocked or wp.y > pos.y + 0.6) then vy = JUMP end
		self.object:set_velocity({ x = dx, y = vy, z = dz })
		self.object:set_yaw(math.atan2(-dx, dz))
		anim("walk")
		-- stuck: barely moved for 4 s, or no closer to a fixed goal for 10 s (walking in circles)
		local d = dist(pos, goal)
		if d < nav.best - 0.5 then nav.best, nav.best_t = d, 0 else nav.best_t = nav.best_t + dtime end
		if type(nav.target) ~= "function" and nav.best_t > 10 then nav.stuck = true end
		if nav.last and dist(nav.last, pos) < 0.08 * SPEED * dtime then
			nav.still = nav.still + dtime
			if nav.still > 4 then nav.stuck = true end
		else
			nav.still = 0
		end
		nav.last = pos
	end,
})

local function spawn_near(p)
	local base = p and vector.round(p) or { x = 0, y = 10, z = 0 }
	-- a free spot beside the player (2 blocks away), else right on them
	for _, off in ipairs({ { 2, 0 }, { -2, 0 }, { 0, 2 }, { 0, -2 }, { 1, 1 }, { 0, 0 } }) do
		for dy = 1, -2, -1 do
			local q = { x = base.x + off[1], y = base.y + dy, z = base.z + off[2] }
			local below = core.get_node(vector.offset(q, 0, -1, 0)).name
			local here, head = core.get_node(q).name, core.get_node(vector.offset(q, 0, 1, 0)).name
			local def = core.registered_nodes[below]
			if def and def.walkable and here == "air" and head == "air" then
				return core.add_entity({ x = q.x, y = q.y - 0.5, z = q.z }, MOD .. ":nami", "nami")
			end
		end
	end
	return core.add_entity({ x = base.x, y = base.y + 0.5, z = base.z }, MOD .. ":nami", "nami")
end

-- for NAMI's own automated test only (a server with no players): a fixed spot, kept loaded
local TEST_SPAWN = core.settings:get("nami_buddy.test_spawn")
TEST_SPAWN = TEST_SPAWN and core.string_to_pos(TEST_SPAWN)
if TEST_SPAWN then
	core.after(0, function()
		core.emerge_area(vector.offset(TEST_SPAWN, -40, -16, -40), vector.offset(TEST_SPAWN, 40, 16, 40))
		for dx = -16, 16, 16 do
			for dz = -16, 16, 16 do
				for dy = -16, 0, 16 do core.forceload_block(vector.offset(TEST_SPAWN, dx, dy, dz), true) end
			end
		end
	end)
end

local function appear()
	local p = player(S.owner)
	if not p and not TEST_SPAWN then return false end
	S.obj = nil
	local o = spawn_near(p and p:get_pos() or TEST_SPAWN)
	if not o then return false end
	S.obj = o
	anim_now = nil
	S.obj = o
	o:set_properties({ nametag = S.name, infotext = S.name .. " (NAMI)" })
	anim("stand")
	if p then face(p:get_pos()) end
	return true
end

local function teleport_near(p)
	if not S.obj or not p then return end
	local base = vector.round(p:get_pos())
	for _, off in ipairs({ { 2, 0 }, { -2, 0 }, { 0, 2 }, { 0, -2 } }) do
		local q = { x = base.x + off[1], y = base.y, z = base.z + off[2] }
		if core.get_node(q).name == "air" and core.get_node(vector.offset(q, 0, 1, 0)).name == "air" then
			S.obj:set_pos({ x = q.x, y = q.y - 0.5, z = q.z })
			return
		end
	end
	S.obj:set_pos(p:get_pos())
end

-- ---------------------------------------------------------------------------------------
-- words -> blocks / items (Minetest Game, VoxeLibre, Mineclonia and friends)
local function group_of(name, g) return core.get_item_group(name, g) > 0 end
local ORES = { coal = true, iron = true, diamond = true, gold = true, copper = true, tin = true, mese = true,
	emerald = true, lapis = true, redstone = true }

local function block_matcher(word)
	word = (word or ""):lower():gsub("%s+", "_")
	if word == "wood" or word == "log" or word == "logs" or word == "tree" or word == "trees" then
		return function(n) return group_of(n, "tree") end
	elseif word == "stone" or word == "rock" or word == "rocks" or word == "cobble" or word == "cobblestone" then
		return function(n) return group_of(n, "stone") and not n:find("_with_") and not n:find("brick") end
	elseif word == "dirt" then
		return function(n) return group_of(n, "soil") or short(n):find("^dirt") ~= nil end
	elseif word == "sand" then
		return function(n) return group_of(n, "sand") end
	elseif word == "flowers" or word == "flower" then
		return function(n) return group_of(n, "flower") end
	elseif word == "leaves" then
		return function(n) return group_of(n, "leaves") end
	end
	local ore = word:gsub("s$", "")
	if ORES[ore] then
		return function(n)
			local s = short(n)
			return s:find(ore, 1, true) and (s:find("ore") or s:find("_with_")) and true or false
		end
	end
	return function(n) return n == word or short(n) == word end
end

-- all registered nodes a word means (cached)
local match_cache = {}
local function nodes_for(word)
	if match_cache[word] then return match_cache[word] end
	local f, out = block_matcher(word), {}
	for name, def in pairs(core.registered_nodes) do
		if f(name) and def.diggable ~= false and not group_of(name, "unbreakable") then out[#out + 1] = name end
	end
	match_cache[word] = out
	return out
end

-- an item she has that a word means
local function bag_find(word)
	if not word then return nil end
	word = word:lower()
	local f = block_matcher(word)
	for name in pairs(S.bag) do
		if f(name) or short(name):find(word, 1, true) then return name end
	end
end

-- registered item a craft word means (wooden_pickaxe -> default:pick_wood / mcl_tools:pick_wood)
local CRAFT_ALIAS = {
	wooden_pickaxe = { "pick_wood" }, stone_pickaxe = { "pick_stone" }, iron_pickaxe = { "pick_steel", "pick_iron" },
	wooden_sword = { "sword_wood" }, stone_sword = { "sword_stone" }, wooden_axe = { "axe_wood" },
	stone_axe = { "axe_stone" }, oak_planks = { "wood" }, planks = { "wood" }, stick = { "stick" }, sticks = { "stick" },
	torch = { "torch" }, torches = { "torch" }, chest = { "chest" }, furnace = { "furnace" },
	crafting_table = { "crafting_table" },
}
local function item_for(word)
	local wants = CRAFT_ALIAS[word] or { word }
	for _, w in ipairs(wants) do
		local real = core.registered_aliases[w] or w
		if real:find(":", 1, true) and core.registered_items[real] then return real end
		local best
		for name in pairs(core.registered_items) do
			if short(name) == w and (not best or core.get_all_craft_recipes(name)) then best = name end
		end
		if best then return best end
	end
end

-- ---------------------------------------------------------------------------------------
-- jobs: each action runs as a coroutine, resumed every server step
local STOP = "stopped"
local function step()
	local dt = coroutine.yield()
	if not S.job or S.job.cancel or not S.obj then error(STOP, 0) end
	return dt or 0.05
end
local function wait(s)
	local t = 0
	while t < s do t = t + step() end
end
local function walk_to(target, range, timeout)
	nav_set(target, range)
	local t = 0
	while true do
		t = t + step()
		if nav.arrived then nav_clear() return true end
		if nav.stuck then nav_clear() return false, "got stuck" end
		if t > (timeout or 30) then nav_clear() return false, "took too long" end
	end
end

local function finish_job(ok, detail)
	local j = S.job
	S.job = nil
	nav_clear()
	anim("stand")
	if j then
		send({ ev = "done", id = j.id, ok = ok, detail = detail, action = j.action })
	end
	if S.mode then
		S.task = S.mode.type == "stay" and "staying put" or ((S.mode.type == "guard" and "guarding " or "following ") .. (S.mode.player or ""))
	else
		S.task = S.game and (S.game.type == "hide" and "hiding" or "seeking") or ""
	end
end

-- dig one node into her bag
local function dig(pos)
	local node = core.get_node(pos)
	if node.name == "air" or protected(pos) then return false end
	local def = core.registered_nodes[node.name]
	if not def or def.diggable == false or group_of(node.name, "unbreakable") then return false end
	face(pos)
	anim("mine")
	local hard = (group_of(node.name, "cracky") and 1.0) or 0.5
	wait(hard)
	if core.get_node(pos).name ~= node.name then return false end   -- someone else got it
	local drops = core.get_node_drops(node, "")
	core.remove_node(pos)
	if core.check_for_falling then core.check_for_falling(pos) end
	for _, d in ipairs(drops) do
		local st = ItemStack(d)
		bag_add(st:get_name(), st:get_count())
	end
	anim("stand")
	return true
end

-- a block she can actually get at (air next to it), not one buried in the hillside
local function exposed(p)
	for _, d in ipairs({ { 1, 0, 0 }, { -1, 0, 0 }, { 0, 1, 0 }, { 0, -1, 0 }, { 0, 0, 1 }, { 0, 0, -1 } }) do
		if core.get_node({ x = p.x + d[1], y = p.y + d[2], z = p.z + d[3] }).name == "air" then return true end
	end
	return false
end

local function collect(word, count)
	local names = nodes_for(word)
	if #names == 0 then return false, "there's no " .. word .. " in this game" end
	local got, fails, tries, skip = 0, 0, 0, {}
	while got < count and fails < 6 and tries < count * 4 do
		tries = tries + 1
		local me = mypos()
		local found = core.find_nodes_in_area(vector.offset(me, -24, -8, -24), vector.offset(me, 24, 8, 24), names)
		table.sort(found, function(a, b) return dist(a, me) < dist(b, me) end)
		local target
		for _, p in ipairs(found) do
			local under_her = math.abs(p.x - me.x) < 1 and math.abs(p.z - me.z) < 1 and p.y < me.y
			if not under_her and not protected(p) and exposed(p) and not skip[core.hash_node_position(p)] then target = p break end
		end
		if not target then break end
		local ok = true
		if dist(mypos(), target) > 3.5 then ok = walk_to(target, 2.2, 25) end
		if ok and dist(mypos(), target) <= 4.5 and dig(target) then
			got = got + 1
		else
			fails = fails + 1
			skip[core.hash_node_position(target)] = true     -- don't pick the same unreachable block again
		end
	end
	if got == 0 then return false, "couldn't find or reach any " .. word .. " nearby" end
	if got < count then return true, "got " .. got .. " of " .. count .. " " .. word end
	return true, "got " .. got .. " " .. word
end

-- build blocks she is happy to use, best first
local BUILD_OK = { "wood", "planks", "cobble", "stone", "brick", "dirt", "sand", "wool", "glass", "tree", "log" }
local function build_block(word)
	if word then
		local n = bag_find(word)
		if n and core.registered_nodes[n] then return n end
		if creative() then
			local any = nodes_for(word)[1]
			if any then return any end
		end
	end
	for _, w in ipairs(BUILD_OK) do
		for name in pairs(S.bag) do
			if short(name):find(w, 1, true) and core.registered_nodes[name] and core.registered_nodes[name].walkable ~= false then
				return name
			end
		end
	end
	if creative() then
		for _, n in ipairs({ "default:wood", "mcl_core:wood", "default:cobble", "mcl_core:cobble" }) do
			if core.registered_nodes[n] then return n end
		end
	end
end

local function free(pos)
	local n = core.get_node(pos).name
	local def = core.registered_nodes[n]
	return n == "air" or (def and def.buildable_to)
end

local function build(shape, word, cells)
	if type(cells) ~= "table" or #cells == 0 or #cells > 120 then return false, "no plan for a " .. tostring(shape) end
	local block = build_block(word)
	if not block then return false, "no blocks to build with (get some wood, stone or dirt first)" end
	local me = node_pos(mypos())
	-- face the nearest of the 4 directions she is looking
	local yaw = S.obj:get_yaw()
	local fx, fz = -math.sin(yaw), math.cos(yaw)
	if math.abs(fx) > math.abs(fz) then fx, fz = fx > 0 and 1 or -1, 0 else fx, fz = 0, fz > 0 and 1 or -1 end
	local rx, rz = -fz, fx
	local placed, need = 0, #cells
	local inf = creative()
	for _, c in ipairs(cells) do
		local r, y, f = tonumber(c[1]) or 0, tonumber(c[2]) or 0, tonumber(c[3]) or 0
		local p = { x = me.x + r * rx + f * fx, y = me.y + y, z = me.z + r * rz + f * fz }
		if not protected(p) and free(p) then
			if dist(mypos(), p) > 4.5 then walk_to(p, 3, 10) end
			if y == 0 and free(vector.offset(p, 0, -1, 0)) and (inf or bag_take(block, 1)) then
				core.set_node(vector.offset(p, 0, -1, 0), { name = block })   -- prop up a dip
			end
			if not inf and not bag_take(block, 1) then
				return placed > 0, "ran out of " .. short(block) .. " after " .. placed .. "/" .. need .. " blocks"
			end
			-- never place a block inside a player or herself
			local blocked = false
			for _, o in ipairs(objects_near(p, 0.9)) do
				local op = o:get_pos()
				if math.abs(op.x - p.x) < 0.8 and math.abs(op.z - p.z) < 0.8 and op.y > p.y - 1.9 and op.y < p.y + 0.6 then blocked = true end
			end
			if blocked then
				if not inf then bag_add(block, 1) end
			else
				face(p)
				anim("mine")
				core.set_node(p, { name = block })
				placed = placed + 1
				wait(0.25)
			end
		else
			placed = placed + 1     -- already something there: counts as part of the shape
		end
	end
	anim("stand")
	return true, "built a " .. shape .. " (" .. placed .. "/" .. need .. " blocks of " .. short(block) .. ")"
end

-- crafting from her bag with the game's own recipes
local function has_ingredient(spec)
	local st = ItemStack(spec)
	local want, n = st:get_name(), st:get_count()
	if want:sub(1, 6) == "group:" then
		local groups = want:sub(7):split(",")
		for name, have in pairs(S.bag) do
			local okk = have >= n
			for _, g in ipairs(groups) do okk = okk and group_of(name, g) end
			if okk then return name, n end
		end
		return nil, n, want
	end
	if (S.bag[want] or 0) >= n then return want, n end
	return nil, n, want
end

-- items that are in a group (group:wood -> default:wood, default:junglewood, ...), cached
local group_cache = {}
local function in_group(spec)
	if group_cache[spec] then return group_cache[spec] end
	local out = {}
	for name in pairs(core.registered_items) do
		local fits = true
		for _, g in ipairs(spec:sub(7):split(",")) do fits = fits and group_of(name, g) end
		if fits then out[#out + 1] = name end
	end
	table.sort(out)
	group_cache[spec] = out
	return out
end

-- what a recipe needs: {spec -> count}
local function needs(rc)
	local need = {}
	for _, spec in pairs(rc.items) do
		if spec and spec ~= "" then
			local st = ItemStack(spec)
			need[st:get_name()] = (need[st:get_name()] or 0) + math.max(1, st:get_count())
		end
	end
	return need
end

-- craft one batch of item. depth > 0 may first craft missing ingredients (planks for sticks, ...)
local craft_once
craft_once = function(item, depth)
	local recipes = core.get_all_craft_recipes(item)
	if not recipes then return false, "no recipe for " .. short(item) end
	local usable = {}
	for _, rc in ipairs(recipes) do
		if (rc.method or rc.type or "normal") == "normal" and rc.items then usable[#usable + 1] = rc end
	end
	local missing
	-- pass 1: a recipe she can make right now; pass 2: make what's missing first
	for pass = 1, (depth > 0 and 2 or 1) do
		for _, rc in ipairs(usable) do
			local plan, ok = {}, true
			for spec, k in pairs(needs(rc)) do
				local name = has_ingredient(spec .. " " .. k)
				if not name and pass == 2 then
					local cands = spec:sub(1, 6) == "group:" and in_group(spec) or { spec }
					for _, cand in ipairs(cands) do
						if cand ~= item and core.get_all_craft_recipes(cand) then
							for _ = 1, k do
								if has_ingredient(spec .. " " .. k) then break end
								if not craft_once(cand, depth - 1) then break end
							end
							if has_ingredient(spec .. " " .. k) then break end
						end
					end
					name = has_ingredient(spec .. " " .. k)
				end
				if not name then ok = false missing = missing or short(spec:gsub("^group:", "")) break end
				plan[#plan + 1] = { name, k }
			end
			if ok then
				for _, p in ipairs(plan) do bag_take(p[1], p[2]) end
				local out = ItemStack(rc.output)
				bag_add(out:get_name(), out:get_count())
				return true
			end
		end
	end
	return false, missing and ("needs " .. missing) or ("can't craft " .. short(item) .. " by hand")
end

local function craft(word, count)
	local item = item_for(word)
	if not item then
		if word == "crafting_table" then return false, "there's no crafting table in this game: you craft in your inventory" end
		return false, "there's no " .. word .. " in this game"
	end
	local made = 0
	for _ = 1, count do
		local ok, why = craft_once(item, 3)
		if not ok then
			if made > 0 then return true, "made " .. made .. " " .. short(item) .. " (then " .. why .. ")" end
			return false, why
		end
		made = made + 1
	end
	event("crafted", "made " .. made .. " " .. short(item), false)
	return true, "made " .. made .. " " .. short(item)
end

local function fight_obj(o, max_t)
	local t, hits, cool = 0, 0, 0
	while o:get_pos() and (o:get_hp() or 0) > 0 and t < (max_t or 25) do
		local op = o:get_pos()
		local d = dist(mypos(), op)
		if d > 2.8 then
			if not nav.target then nav_set(function() return o:get_pos() end, 1.6) end
		else
			nav_clear()
		end
		cool = cool - (nav.last_dt or 0.05)
		if d <= 3.2 and cool <= 0 then
			face(op)
			anim("mine")
			o:punch(S.obj, 1.0, { full_punch_interval = 0.8, damage_groups = { fleshy = 4 } }, vector.direction(mypos(), op))
			hits, cool = hits + 1, 0.8
		end
		local dt = step()
		nav.last_dt = dt
		t = t + dt
	end
	nav_clear()
	log("fight over: hits " .. hits .. ", t " .. math.floor(t) .. ", target " .. (o:get_pos() and ("alive hp " .. tostring(o:get_hp())) or "gone"))
	return not o:get_pos() or (o:get_hp() or 0) <= 0, hits
end

local function find_mob(target, r)
	local me, best, bd = mypos(), nil, 1e9
	for _, o in ipairs(objects_near(me, r or 24)) do
		local ent = not o:is_player() and is_mob(o)
		if ent then
			local fits = (target == "nearest" or not target) and is_hostile(ent) or (target and ent.name and ent.name:find(target, 1, true))
			local d = dist(me, o:get_pos())
			if fits and d < bd then best, bd = o, d end
		end
	end
	return best
end

local FOOD = { "apple", "bread", "carrot", "potato", "melon", "berry", "berries", "cookie", "steak", "cooked", "mushroom_brown" }
local function is_food(name)
	if group_of(name, "food") or group_of(name, "eatable") then return true end
	for k in pairs((core.registered_items[name] or {}).groups or {}) do
		if k:sub(1, 5) == "food_" then return true end
	end
	for _, w in ipairs(FOOD) do if short(name):find(w, 1, true) then return true end end
	return false
end

local function random_spot(around, r0, r1)
	local ang, r = math.random() * math.pi * 2, r0 + math.random() * (r1 - r0)
	local p = { x = math.floor(around.x + math.cos(ang) * r), y = math.floor(around.y), z = math.floor(around.z + math.sin(ang) * r) }
	-- drop to the ground (or climb out of it)
	for dy = 6, -12, -1 do
		local q = { x = p.x, y = p.y + dy, z = p.z }
		local below = core.registered_nodes[core.get_node(vector.offset(q, 0, -1, 0)).name]
		if core.get_node(q).name == "air" and below and below.walkable then return q end
	end
	return p
end

-- the actions (same names and fields as her Minecraft body)
local ACT = {}
ACT.come = function(a)
	local p = player(a.player)
	if not p then return false, "can't see " .. (a.player or "anyone") .. " nearby" end
	if dist(mypos(), p:get_pos()) > 48 then teleport_near(p) return true, "next to " .. p:get_player_name() end
	local ok, why = walk_to(function() return p:get_pos() end, 2, 40)
	if not ok then teleport_near(p) end
	return true, "next to " .. p:get_player_name() .. (ok and "" or " (" .. why .. ", so she hopped over)")
end
ACT["goto"] = function(a)
	local goal = { x = a.x, y = a.y, z = a.z }
	local ok, why = walk_to(goal, 1.5, 60)
	if not ok and dist(mypos(), goal) <= 4 then return true, "as close to " .. a.x .. " " .. a.y .. " " .. a.z .. " as she could get" end
	return ok, ok and ("at " .. a.x .. " " .. a.y .. " " .. a.z) or why
end
ACT.collect = function(a) return collect(a.block or "wood", math.max(1, math.min(tonumber(a.count) or 4, 32))) end
ACT.attack = function(a)
	local o = find_mob(a.target or "nearest", 24)
	if not o then return false, "no " .. ((a.target and a.target ~= "nearest") and a.target or "monster") .. " nearby" end
	local nm = short(o:get_luaentity().name or "mob")
	local won, hits = fight_obj(o, 25)
	return won, won and ("beat the " .. nm .. " (" .. hits .. " hits)") or ("the " .. nm .. " got away after " .. hits .. " hits")
end
ACT.build = function(a) return build(a.shape, a.block, a.cells) end
ACT.craft = function(a) return craft(a.item, math.max(1, math.min(tonumber(a.count) or 1, 16))) end
ACT.emote = function(a)
	local k = a.kind or "dance"
	if k == "jump" or k == "dance" then
		for _ = 1, 3 do
			local v = S.obj:get_velocity()
			S.obj:set_velocity({ x = v.x, y = JUMP, z = v.z })
			wait(0.6)
		end
	end
	if k == "spin" or k == "dance" then
		local y0 = S.obj:get_yaw()
		for i = 1, 12 do S.obj:set_yaw(y0 + i * math.pi / 6) wait(0.07) end
	end
	if k == "crouch" or k == "dance" then
		for _ = 1, 4 do anim("sit") wait(0.2) anim("stand") wait(0.2) end
	end
	return true, k
end
ACT.eat = function()
	for name in pairs(S.bag) do
		if is_food(name) then
			bag_take(name, 1)
			S.obj:set_hp(math.min(20, S.obj:get_hp() + 4))
			S.low_said = false
			return true, "ate " .. short(name)
		end
	end
	return false, "no food"
end
ACT.give = function(a)
	local p = player(a.player)
	local name = bag_find(a.item)
	if not name then return false, "no " .. tostring(a.item) end
	if not p then return false, "nobody to give it to" end
	if dist(mypos(), p:get_pos()) > 4 then walk_to(function() return p:get_pos() end, 2, 30) end
	local n = math.min(tonumber(a.count) or S.bag[name], S.bag[name])
	local left = p:get_inventory():add_item("main", ItemStack(name .. " " .. n))
	local given = n - left:get_count()
	bag_take(name, given)
	face(p:get_pos())
	if given == 0 then return false, p:get_player_name() .. "'s inventory is full" end
	return true, "gave " .. given .. " " .. short(name)
end
ACT.sleep = function()
	if is_day() then return false, "it's daytime, no sleeping now" end
	return false, "she can't use beds in Luanti yet (she just yawns)"
end
ACT.explore = function()
	local ok = walk_to(random_spot(mypos(), 18, 32), 3, 40)
	return true, ok and "explored a bit" or "wandered around a bit"
end
ACT.hide = function(a)
	local owner = player(a.player)
	local me = mypos()
	local spot
	local leaves = core.find_nodes_in_area(vector.offset(me, -30, -6, -30), vector.offset(me, 30, 6, 30), { "group:leaves" })
	local good = {}
	for _, l in ipairs(leaves) do
		if dist(l, me) > 16 and (not owner or dist(l, owner:get_pos()) > 16) then good[#good + 1] = l end
	end
	if #good > 0 then spot = random_spot(good[math.random(#good)], 0, 2) else spot = random_spot(me, 20, 35) end
	walk_to(spot, 2, 45)
	anim("sit")
	S.game = { type = "hide", player = owner and owner:get_player_name() or a.player, at = core.get_us_time() }
	return true, "hidden"
end
ACT.seek = function(a)
	S.game = { type = "seek", player = a.player, at = core.get_us_time() }
	local home = mypos()
	for i = 0, 29 do
		if not S.game or S.game.found then break end
		local r, ang = 8 + i * 3, i * 2.4
		walk_to(random_spot({ x = home.x + math.cos(ang) * r, y = home.y, z = home.z + math.sin(ang) * r }, 0, 1), 3, 20)
		if S.game and S.game.found then break end
		S.obj:set_yaw(S.obj:get_yaw() + math.pi)
		wait(0.6)
	end
	local found = S.game and S.game.found
	S.game = nil
	if found then return true, "found " .. found end
	return false, "searched everywhere and gave up"
end

-- quick actions answered right away (no job)
local function instant(a)
	local t = a.type
	if t == "stop" then
		S.mode, S.game, S.fight = nil, nil, nil
		nav_clear()
		anim("stand")
		return true, "stopped"
	elseif t == "follow" or t == "guard" then
		local p = player(a.player)
		if not p then return false, "can't see " .. (a.player or "anyone") .. " nearby" end
		S.mode = { type = t, player = p:get_player_name() }
		S.lost_said = false
		return true, (t == "guard" and "guarding " or "following ") .. p:get_player_name()
	elseif t == "stay" then
		S.mode, S.fight = { type = "stay" }, nil
		nav_clear()
		anim("sit")
		return true, "staying right here"
	elseif t == "look" then
		local p = player(a.player)
		if not p then return false, "nobody to look at" end
		face(p:get_pos())
		return true, "looking at " .. p:get_player_name()
	end
end

local function describe(a)
	local parts = { a.type }
	for _, k in ipairs({ "block", "item", "count", "shape", "target", "player", "kind" }) do
		if a[k] ~= nil and a[k] ~= "" then parts[#parts + 1] = tostring(a[k]) end
	end
	return table.concat(parts, " ")
end

local function run_action(id, a)
	if type(a) ~= "table" or type(a.type) ~= "string" then
		send({ ev = "done", id = id, ok = false, detail = "bad command", action = a })
		return
	end
	if not S.obj then
		send({ ev = "done", id = id, ok = false, detail = "not in the world yet", action = a })
		return
	end
	-- a new job replaces the running one
	if S.job and a.type ~= "look" then
		S.job.cancel = true
		finish_job(false, STOP)
	end
	if a.type ~= "stay" and a.type ~= "look" and S.mode and S.mode.type == "stay" then S.mode = nil end
	if a.type ~= "hide" and a.type ~= "seek" and a.type ~= "look" then S.game = nil end
	local ok, detail = instant(a)
	if ok ~= nil then
		S.task = ok and detail or ""
		send({ ev = "done", id = id, ok = ok, detail = detail, action = a })
		return
	end
	local fn = ACT[a.type]
	if not fn then
		send({ ev = "done", id = id, ok = false, detail = "unknown action " .. a.type, action = a })
		return
	end
	S.fight = nil
	S.task = describe(a)
	S.job = { id = id, action = a, cancel = false, co = coroutine.create(function() return fn(a) end) }
end

local function tick_job(dtime)
	local j = S.job
	if not j then return end
	if not S.obj then j.cancel = true finish_job(false, "she got knocked out") return end
	local ok, r1, r2 = coroutine.resume(j.co, dtime)
	if S.job ~= j then return end      -- replaced while running
	if not ok then
		finish_job(false, r1 == STOP and STOP or tostring(r1):sub(1, 160))
	elseif coroutine.status(j.co) == "dead" then
		finish_job(r1 and true or false, tostring(r2 or (r1 and "done" or "failed")):sub(1, 160))
	end
end

-- ---------------------------------------------------------------------------------------
-- background behaviour: following, guarding, self defence, hide and seek, events
local function tick_mode(dtime)
	if not S.obj then return end
	local me = mypos()
	-- fighting (guard / self defence) when no job is running
	if S.fight and not S.job then
		local op = S.fight:get_pos()
		if not op or (S.fight:get_hp() or 0) <= 0 or dist(me, op) > 16 then
			S.fight = nil
			nav_clear()
		elseif dist(me, op) > 2.2 then
			if nav.target == nil then nav_set(function() return S.fight and S.fight:get_pos() end, 1.6) end
		else
			S.punch_t = S.punch_t - dtime
			if S.punch_t <= 0 then
				S.punch_t = 0.8
				face(op)
				anim("mine")
				S.fight:punch(S.obj, 1.0, { full_punch_interval = 0.8, damage_groups = { fleshy = 4 } }, vector.direction(me, op))
			end
		end
		return
	end
	if S.job or not S.mode or S.mode.type == "stay" then return end
	local p = core.get_player_by_name(S.mode.player or "")
	if not p then
		if not S.lost_said then S.lost_said = true event("lost", "can't see " .. tostring(S.mode.player) .. " anymore", true) end
		return
	end
	S.lost_said = false
	local pp = p:get_pos()
	local d = dist(me, pp)
	if d > 40 or (nav.stuck and d > 6) then
		teleport_near(p)
		nav_clear()
	elseif d > 4 and nav.target == nil then
		nav_set(function() return p:get_pos() end, 2.5)
	elseif d <= 2.6 and nav.target then
		nav_clear()
		face(pp)
	end
	if nav.arrived then nav_clear() end
	if S.mode.type == "guard" then
		local o = find_mob("nearest", 10)
		if o and dist(o:get_pos(), pp) < 10 then S.fight = o S.punch_t = 0 nav_clear() end
	end
end

local function tick_game()
	local g = S.game
	if not g or not S.obj then return end
	local p = core.get_player_by_name(g.player or S.owner or "") or player(g.player)
	if not p then return end
	local me, pp = mypos(), p:get_pos()
	if g.type == "hide" and dist(me, pp) <= 3 then
		event("found", p:get_player_name() .. " found you after " .. math.floor((core.get_us_time() - g.at) / 1e6) .. " s", true)
		S.game = nil
		anim("stand")
	elseif g.type == "seek" and not g.found and dist(me, pp) <= 12
		and core.line_of_sight(vector.offset(me, 0, 1.6, 0), vector.offset(pp, 0, 1.5, 0)) then
		g.found = p:get_player_name()
		event("spotted", "you spotted " .. g.found .. " " .. round1(dist(me, pp)) .. " blocks away", true)
	end
end

local function tick_events()
	if not S.obj then return end
	local day = is_day()
	if S.was_day ~= nil and day ~= S.was_day then
		if day then event("morning", "the sun is up", false) else event("night", "it's getting dark, monsters come out", true) end
	end
	S.was_day = day
	local now = core.get_us_time() / 1e6
	if now - S.danger_t > 20 then
		local o = find_mob("nearest", 7)
		if o then
			S.danger_t = now
			event("danger", "a " .. short(o:get_luaentity().name or "monster") .. " is " .. math.floor(dist(mypos(), o:get_pos())) .. " blocks away!", true)
		end
	end
end

local function status()
	if not S.obj then return end
	local me = mypos()
	local players, mobs = {}, {}
	for _, q in ipairs(core.get_connected_players()) do
		players[#players + 1] = { name = q:get_player_name(), distance = round1(dist(me, q:get_pos())) }
	end
	for _, o in ipairs(objects_near(me, 20)) do
		local ent = not o:is_player() and is_mob(o)
		if ent and ent.name then
			mobs[#mobs + 1] = { name = short(ent.name), distance = round1(dist(me, o:get_pos())), hostile = is_hostile(ent) }
		end
	end
	table.sort(mobs, function(a, b) return a.distance < b.distance end)
	while #mobs > 6 do table.remove(mobs) end
	send({ ev = "status", health = S.obj:get_hp(), food = 20,
		pos = { math.floor(me.x + 0.5), math.floor(me.y + 0.5), math.floor(me.z + 0.5) }, dimension = "overworld",
		gamemode = creative() and "creative" or "survival", day = is_day(), holding = nil,
		inventory = bag_summary(), players = players, mobs = mobs, task = S.task,
		mode = S.mode and (S.mode.type .. " " .. (S.mode.player or "")) or (S.game and S.game.type) or nil,
		version = "Luanti " .. ((core.get_version and core.get_version().string) or "?"), username = S.name })
end

-- ---------------------------------------------------------------------------------------
-- commands from NAMI
local function leave(reason)
	if S.job then S.job.cancel = true finish_job(false, "left the game") end
	if S.obj then S.obj:remove() end
	S.obj, S.active, S.mode, S.game, S.fight, S.respawn_at = nil, false, nil, nil, nil, nil
	if reason then send({ ev = "end", reason = reason }) end
end

local function handle(cmd)
	if type(cmd) ~= "table" then return end
	if cmd.cmd == "connect" then
		leave(nil)
		local nm = tostring(cmd.username or "Nami")
		S.name = nm:match("^[%w_%-]+$") and nm:sub(1, 20) or "Nami"
		S.owner = type(cmd.owner) == "string" and cmd.owner ~= "" and cmd.owner or nil
		S.active, S.first, S.waiting_t, S.bag = true, true, 0, {}
		S.was_day, S.low_said = nil, false
	elseif cmd.cmd == "act" then
		run_action(cmd.id, cmd.action)
	elseif cmd.cmd == "chat" and type(cmd.text) == "string" and S.active then
		core.chat_send_all(core.colorize("#ff9ad5", "<" .. S.name .. "> ") .. cmd.text:sub(1, 256))
	elseif cmd.cmd == "quit" then
		leave(nil)
		core.chat_send_all(core.colorize("#ff9ad5", "* " .. S.name .. " left (NAMI closed her)"))
	end
end

local function poll()
	if not http or conf.token == "" or inflight then return end
	inflight = true
	local batch = outbox
	outbox = {}
	http.fetch({
		url = conf.url .. "/api/luanti/link", method = "POST", timeout = 5,
		data = #batch > 0 and core.write_json({ events = batch }) or '{"events":[]}',
		extra_headers = { "Content-Type: application/json", "X-Nami-Token: " .. conf.token },
	}, function(res)
		inflight = false
		if not res.succeeded or res.code ~= 200 then
			if S.active then for i = #batch, 1, -1 do table.insert(outbox, 1, batch[i]) end end
			if S.active and core.get_us_time() / 1e6 - last_ok > 15 then
				leave(nil)
				core.chat_send_all(core.colorize("#ff9ad5", "* " .. S.name .. " lost NAMI (is the app still open?)"))
			end
			return
		end
		last_ok = core.get_us_time() / 1e6
		if not linked_said then linked_said = true log("linked with NAMI at " .. conf.url) end
		local body = core.parse_json(res.data or "")
		if type(body) == "table" and type(body.cmds) == "table" then
			for _, c in ipairs(body.cmds) do handle(c) end
		end
		if type(body) == "table" and body.session == false and S.active then leave(nil) end
	end)
end

core.register_globalstep(function(dtime)
	-- talk to NAMI: fast while she's playing, slowly while waiting to be called
	poll_t = poll_t + dtime
	if poll_t >= (S.active and 0.25 or 2.0) then poll_t = 0 poll() end
	if not S.active then return end
	-- appear next to the owner once they're in the world
	if not S.obj then
		if S.respawn_at then
			S.respawn_at = S.respawn_at - dtime
			if S.respawn_at > 0 then return end
			S.respawn_at = nil
			if appear() then event("respawn", "back after dying", true) end
			return
		end
		if appear() then
			if S.first then
				S.first = false
				send({ ev = "spawn", first = true, version = "Luanti " .. ((core.get_version and core.get_version().string) or "?") })
				core.chat_send_all(core.colorize("#ff9ad5", "* " .. S.name .. " joined the game"))
			end
		else
			S.waiting_t = S.waiting_t + dtime
			if S.waiting_t > 30 then
				leave("nobody to join: " .. (S.owner and (S.owner .. " isn't") or "no player is") .. " in the world")
			end
			return
		end
	end
	tick_job(dtime)
	tick_mode(dtime)
	tick_game()
	status_t = status_t + dtime
	if status_t >= 1 then status_t = 0 status() tick_events() end
end)

core.register_on_chat_message(function(name, message)
	if S.active and message:sub(1, 1) ~= "/" then send({ ev = "chat", from = name, text = message:sub(1, 256) }) end
	return false
end)
core.register_on_joinplayer(function(p)
	if S.active then event("joined", p:get_player_name() .. " joined", false) end
	if not http then
		core.chat_send_player(p:get_player_name(), core.colorize("#ff9ad5",
			"[Nami] I can't reach the NAMI app: add nami_buddy to secure.http_mods (see NAMI's Luanti guide)."))
	elseif conf.token == "" then
		core.chat_send_player(p:get_player_name(), core.colorize("#ff9ad5",
			"[Nami] link.conf is missing: install the mod from NAMI's Luanti panel."))
	end
end)
core.register_on_leaveplayer(function(p)
	if S.active then event("left", p:get_player_name() .. " left", false) end
end)
core.register_on_shutdown(function() leave(nil) end)

core.register_chatcommand("nami", {
	description = "Is Nami linked with the NAMI app?",
	func = function()
		if not http then return true, "Nami: no HTTP access (add nami_buddy to secure.http_mods)" end
		local linked = core.get_us_time() / 1e6 - last_ok < 5
		return true, "Nami: " .. (linked and "linked with NAMI" or "waiting for NAMI at " .. conf.url)
			.. (S.active and (" · in the world" .. (S.task ~= "" and (" · " .. S.task) or "")) or "")
	end,
})

if not http then
	log("no HTTP API: add nami_buddy to secure.http_mods so Nami can reach the NAMI app")
end
