import assert from "node:assert/strict";
import { test } from "node:test";
import { SHAPES, blockAliases, shapeCells } from "./lib.mjs";

const reg = { blocksByName: Object.fromEntries(["oak_log", "birch_log", "stripped_oak_log", "stone", "diamond_ore",
  "deepslate_diamond_ore", "oak_planks", "dirt"].map((n) => [n, {}])) };

test("aliases map words to real blocks", () => {
  assert.deepEqual(blockAliases("wood", reg).sort(), ["birch_log", "oak_log"]);
  assert.deepEqual(blockAliases("diamonds", reg), ["diamond_ore", "deepslate_diamond_ore"]);
  assert.deepEqual(blockAliases("dirt", reg), ["dirt"]);  // grass_block not in this fake registry
  assert.deepEqual(blockAliases("unobtainium", reg), []);
});

test("every shape is buildable in order: each block touches the ground or an earlier block", () => {
  for (const name of Object.keys(SHAPES)) {
    const cells = shapeCells(name, [0, -1]);
    const placed = new Set();
    for (const [x, y, z] of cells) {
      const touches = y <= 0 || [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]
        .some(([a, b, c]) => placed.has(`${x + a},${y + b},${z + c}`));
      assert.ok(touches, `${name}: ${x},${y},${z} floats`);
      placed.add(`${x},${y},${z}`);
    }
    assert.ok(cells.every(([x, , z]) => !(x === 0 && z === 0)), `${name} builds where she stands`);
  }
});

test("shapes turn with her facing", () => {
  assert.deepEqual(shapeCells("pillar", [0, -1])[0], [0, 0, -2]);
  assert.deepEqual(shapeCells("pillar", [1, 0])[0], [2, 0, 0]);
});

test("every blueprint is a shape she can build", async () => {
  const { BLUEPRINTS } = await import("./lib.mjs");
  for (const name of Object.keys(BLUEPRINTS)) assert.ok(SHAPES[name], name);
});

test("nothing is taller than she can reach from the ground (6 blocks)", () => {
  for (const name of Object.keys(SHAPES)) assert.ok(shapeCells(name, [0, -1]).every(([, y]) => y <= 5), name);
});
