'use strict';
// Items, tools, food, fuel, smelting and crafting recipes.
// An inventory stack is { id, count, dmg }: id < 256 is a block, 256+ an item;
// dmg is how much durability a tool has used.
(function () {
  const B = CC.B;
  CC.I = {};          // KEY -> id, e.g. CC.I.STICK
  CC.ITEMS = [];      // id -> { name, tile, stack, tool, food, fuel }

  function item(id, key, name, tile, o) {
    if (CC.TILE[tile] === undefined) throw new Error('Unknown tile: ' + tile);
    CC.I[key] = id;
    CC.ITEMS[id] = Object.assign({ name, tile: CC.TILE[tile], stack: 64 }, o);
  }

  item(256, 'STICK', 'Stick', 'stick');
  item(257, 'COAL', 'Coal', 'coal');
  item(258, 'IRON', 'Iron Ingot', 'iron_ingot');
  item(259, 'GOLD', 'Gold Ingot', 'gold_ingot');
  item(260, 'CRYSTAL', 'Crystal', 'crystal');
  // Food: hunger points restored and saturation added (the hidden "fullness" buffer).
  item(261, 'APPLE', 'Apple', 'apple', { food: [4, 2.4] });
  item(262, 'RAW_PORK', 'Raw Porkchop', 'raw_pork', { food: [3, 1.8] });
  item(263, 'COOKED_PORK', 'Cooked Porkchop', 'cooked_pork', { food: [8, 12.8] });
  item(264, 'RAW_BEEF', 'Raw Beef', 'raw_beef', { food: [3, 1.8] });
  item(265, 'STEAK', 'Steak', 'steak', { food: [8, 12.8] });
  item(266, 'RAW_CHICKEN', 'Raw Chicken', 'raw_chicken', { food: [2, 1.2] });
  item(267, 'COOKED_CHICKEN', 'Cooked Chicken', 'cooked_chicken', { food: [6, 7.2] });
  item(268, 'RAW_MUTTON', 'Raw Mutton', 'raw_mutton', { food: [2, 1.2] });
  item(269, 'COOKED_MUTTON', 'Cooked Mutton', 'cooked_mutton', { food: [6, 9.6] });
  item(270, 'SPOILED_MEAT', 'Spoiled Meat', 'spoiled_meat', { food: [4, 0.8] });
  item(271, 'LEATHER', 'Leather', 'leather');
  item(272, 'FEATHER', 'Feather', 'feather');
  item(273, 'STRING', 'String', 'string');
  item(274, 'BOW', 'Bow', 'bow', { stack: 1, tool: { kind: 'bow', tier: -1, speed: 1, dur: 384, damage: 1 } });
  item(275, 'ARROW', 'Arrow', 'arrow');
  item(276, 'BONE', 'Bone', 'bone');
  item(277, 'FLINT', 'Flint', 'flint');
  item(278, 'BLAST_POWDER', 'Blast Powder', 'blast_powder');
  item(279, 'AMBER', 'Amber', 'amber');                       // what villagers trade in
  item(300, 'SEEDS', 'Wheat Seeds', 'seeds', { plant: B.WHEAT });
  item(301, 'WHEAT', 'Wheat', 'wheat_item');
  item(302, 'BREAD', 'Bread', 'bread', { food: [5, 6] });
  item(303, 'CARROT', 'Carrot', 'carrot', { food: [3, 3.6], plant: B.CARROTS });
  item(304, 'RAW_RABBIT', 'Raw Rabbit', 'raw_rabbit', { food: [3, 1.8] });
  item(305, 'COOKED_RABBIT', 'Cooked Rabbit', 'cooked_rabbit', { food: [5, 6] });
  item(306, 'RABBIT_HIDE', 'Rabbit Hide', 'rabbit_hide');
  item(307, 'SHEARS', 'Shears', 'shears', { stack: 1, tool: { kind: 'shears', tier: -1, speed: 1, dur: 238, damage: 1 } });

  // Tools: 5 materials x 4 kinds, ids 280-299.
  //   tier  = which ores a pickaxe can harvest (0 wood/gold, 1 stone, 2 iron, 3 crystal)
  //   speed = mining speed multiplier on the right kind of block
  //   dur   = uses before it breaks
  const MATS = {
    wood: { name: 'Wooden', tier: 0, speed: 2, dur: 59, bonus: 0, item: B.PLANKS },
    stone: { name: 'Stone', tier: 1, speed: 4, dur: 131, bonus: 1, item: B.COBBLE },
    iron: { name: 'Iron', tier: 2, speed: 6, dur: 250, bonus: 2, item: 258 },
    gold: { name: 'Golden', tier: 0, speed: 12, dur: 32, bonus: 0, item: 259 },
    crystal: { name: 'Crystal', tier: 3, speed: 8, dur: 1561, bonus: 3, item: 260 },
  };
  const KINDS = [['pickaxe', 'Pickaxe', 2], ['axe', 'Axe', 3], ['shovel', 'Shovel', 1], ['sword', 'Sword', 4]];
  CC.TOOLS = [];
  CC.TOOL_MATERIALS.forEach((mat, mi) => KINDS.forEach(([kind, label, base], ki) => {
    const id = 280 + mi * 4 + ki, m = MATS[mat];
    item(id, (mat + '_' + kind).toUpperCase(), m.name + ' ' + label, mat + '_' + kind, {
      stack: 1,
      tool: { kind, mat, tier: m.tier, speed: m.speed, dur: m.dur, damage: base + m.bonus + 1 },
      fuel: mat === 'wood' ? 10 : undefined,
    });
    CC.TOOLS.push(id);
  }));
  // Hoes till dirt and grass into farmland (ids 308-312).
  CC.TOOL_MATERIALS.forEach((mat, mi) => {
    const m = MATS[mat];
    item(308 + mi, (mat + '_hoe').toUpperCase(), m.name + ' Hoe', mat + '_hoe', {
      stack: 1, tool: { kind: 'hoe', mat, tier: m.tier, speed: m.speed, dur: m.dur, damage: 1 }, fuel: mat === 'wood' ? 10 : undefined,
    });
  });
  // Spawn eggs (Creative): right-click a block to spawn the mob. ids 320+
  CC.EGGS = {};
  CC.EGG_TYPES.forEach((type, i) => {
    item(320 + i, ('egg_' + type).toUpperCase(), CC.EGG_NAMES[i] + ' Spawn Egg', 'egg_' + type, { egg: type });
    CC.EGGS[type] = 320 + i;
  });

  // ------------------------------------------------------------- helpers ---
  CC.itemName = id => id >= 256 ? CC.ITEMS[id].name : CC.blockNames[id];
  CC.maxStack = id => id >= 256 ? CC.ITEMS[id].stack : 64;
  CC.toolOf = id => id >= 256 ? CC.ITEMS[id].tool : null;
  CC.foodOf = id => id >= 256 ? CC.ITEMS[id].food : null;
  CC.isBlock = id => id > 0 && id < 256;

  // Seconds to break block `id` holding item `held` (0 = instant).
  CC.breakTime = function (id, held) {
    const hard = CC.HARD[id];
    if (hard === Infinity) return Infinity;
    if (hard === 0) return 0;
    const t = CC.toolOf(held);
    let speed = 1;
    if (t && t.kind === CC.TOOL[id]) speed = t.speed;
    else if (t && t.kind === 'sword' && CC.LEAF[id]) speed = 1.5;
    return hard * (CC.canHarvest(id, held) ? 1.5 : 5) / speed;
  };
  // Does breaking `id` with `held` give a drop? Stone-type blocks need a pickaxe of high enough tier.
  CC.canHarvest = function (id, held) {
    if (CC.LEVEL[id] < 0) return true;
    const t = CC.toolOf(held);
    return !!t && t.kind === 'pickaxe' && t.tier >= CC.LEVEL[id];
  };
  // What a broken block drops: a list of [id, count].
  CC.blockDrops = function (id, held, rnd) {
    if (!CC.canHarvest(id, held)) return [];
    const crop = CC.CROP[id];
    if (crop && crop.kind === 'wheat') return crop.last ? [[CC.I.WHEAT, 1], [CC.I.SEEDS, Math.floor(rnd() * 4)]].filter(d => d[1]) : [[CC.I.SEEDS, 1]];
    if (crop && crop.kind === 'carrot') return [[CC.I.CARROT, crop.last ? 1 + Math.floor(rnd() * 4) : 1]];
    if (id === B.TALLGRASS) return rnd() < 0.125 ? [[CC.I.SEEDS, 1]] : [];
    if (id === B.GRAVEL && rnd() < 0.1) return [[CC.I.FLINT, 1]];
    if (CC.LEAF[id]) {
      const out = [];
      if (rnd() < 0.02) out.push([CC.I.STICK, 1 + (rnd() < 0.5 ? 1 : 0)]);
      if (id === B.LEAVES && rnd() < 0.005) out.push([CC.I.APPLE, 1]);
      return out;
    }
    return CC.DROP[id] ? [[CC.DROP[id], 1]] : [];
  };

  // ------------------------------------------------------ furnace data ---
  CC.FUEL = { 257: 80, 256: 5, [B.PLANKS]: 15, [B.LOG]: 15, [B.PALE_LOG]: 15, [B.TABLE]: 15, [B.CHEST]: 15 };
  for (let id = 280; id < 313; id++) if (CC.ITEMS[id] && CC.ITEMS[id].fuel) CC.FUEL[id] = CC.ITEMS[id].fuel;
  CC.FUEL[274] = 15;
  CC.SMELT = {
    [B.IRON_ORE]: 258, [B.GOLD_ORE]: 259, [B.SAND]: B.GLASS, [B.COBBLE]: B.STONE, [B.CLAY]: B.BRICK,
    [B.LOG]: 257, [B.PALE_LOG]: 257, [B.CACTUS]: B.CLOTH_GREEN,
    262: 263, 264: 265, 266: 267, 268: 269, 304: 305,
  };
  CC.SMELT_TIME = 10;    // seconds per item

  // ------------------------------------------------------------- recipes ---
  // Shaped recipes use a pattern (rows of letters, '.' = empty) and a key that
  // says which item ids each letter accepts. Patterns may sit anywhere in the
  // grid and can be mirrored. Shapeless recipes list ingredients in any order.
  const LOGS = [B.LOG, B.PALE_LOG];
  const S = [CC.I.STICK];
  CC.RECIPES = [
    { shapeless: [LOGS], out: [B.PLANKS, 4] },
    { pattern: ['P', 'P'], key: { P: [B.PLANKS] }, out: [CC.I.STICK, 4] },
    { pattern: ['PP', 'PP'], key: { P: [B.PLANKS] }, out: [B.TABLE, 1] },
    { pattern: ['C', 'S'], key: { C: [CC.I.COAL], S }, out: [B.TORCH, 4] },
    { pattern: ['CCC', 'C.C', 'CCC'], key: { C: [B.COBBLE] }, out: [B.FURNACE, 1] },
    { pattern: ['PPP', 'P.P', 'PPP'], key: { P: [B.PLANKS] }, out: [B.CHEST, 1] },
    { pattern: ['SS', 'SS'], key: { S: [B.STONE] }, out: [B.STONEBRICK, 4] },
    { pattern: ['SS', 'SS'], key: { S: [B.SAND] }, out: [B.SANDSTONE, 1] },
    { pattern: ['SS', 'SS'], key: { S: [CC.I.STRING] }, out: [B.CLOTH_WHITE, 1] },
    { shapeless: [[B.COBBLE], [B.LEAVES, B.PALE_LEAVES, B.PINE_LEAVES]], out: [B.MOSSY, 1] },
    { pattern: ['.G.', 'GTG', '.G.'], key: { G: [B.GLASS], T: [B.TORCH] }, out: [B.LAMP, 1] },
    { shapeless: [[B.CLOTH_WHITE], [B.FLOWER_RED]], out: [B.CLOTH_RED, 1] },
    { shapeless: [[B.CLOTH_WHITE], [B.FLOWER_YELLOW]], out: [B.CLOTH_YELLOW, 1] },
    { shapeless: [[B.CLOTH_RED], [B.CLOTH_YELLOW]], out: [B.CLOTH_ORANGE, 2] },
    { shapeless: [[B.CLOTH_WHITE], [B.ICE]], out: [B.CLOTH_BLUE, 1] },
    { shapeless: [[B.CLOTH_RED], [B.CLOTH_BLUE]], out: [B.CLOTH_PURPLE, 2] },
    { shapeless: [[B.CLOTH_WHITE], [CC.I.COAL]], out: [B.CLOTH_BLACK, 1] },
    { pattern: ['WWW'], key: { W: [CC.I.WHEAT] }, out: [CC.I.BREAD, 1] },
    { pattern: ['WWW', 'WWW', 'WWW'], key: { W: [CC.I.WHEAT] }, out: [B.HAY, 1] },
    { shapeless: [[B.HAY]], out: [CC.I.WHEAT, 9] },
    { pattern: ['.SX', 'S.X', '.SX'], key: { S, X: [CC.I.STRING] }, out: [CC.I.BOW, 1] },
    { pattern: ['F', 'S', 'E'], key: { F: [CC.I.FLINT], S, E: [CC.I.FEATHER] }, out: [CC.I.ARROW, 4] },
    { pattern: ['.I', 'I.'], key: { I: [CC.I.IRON] }, out: [CC.I.SHEARS, 1] },
    { pattern: ['HH', 'HH'], key: { H: [CC.I.RABBIT_HIDE] }, out: [CC.I.LEATHER, 1] },
  ];
  CC.TOOL_MATERIALS.forEach((mat, mi) => {
    const M = { M: [MATS[mat].item], S };
    if (mat === 'stone') M.M = [B.COBBLE, B.MOSSY];
    const id = k => 280 + mi * 4 + k;
    CC.RECIPES.push(
      { pattern: ['MMM', '.S.', '.S.'], key: M, out: [id(0), 1] },
      { pattern: ['MM', 'MS', '.S'], key: M, out: [id(1), 1] },
      { pattern: ['M', 'S', 'S'], key: M, out: [id(2), 1] },
      { pattern: ['M', 'M', 'S'], key: M, out: [id(3), 1] },
      { pattern: ['MM', '.S', '.S'], key: M, out: [308 + mi, 1] });
  });

  // grid: array of stacks (or null), w x w. Returns the matching recipe or null.
  CC.matchRecipe = function (grid, w) {
    const filled = [];
    let x0 = w, y0 = w, x1 = -1, y1 = -1;
    grid.forEach((s, i) => {
      if (!s) return;
      filled.push(s.id);
      const x = i % w, y = (i / w) | 0;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    });
    if (!filled.length) return null;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    for (const r of CC.RECIPES) {
      if (r.shapeless) {
        if (r.shapeless.length !== filled.length) continue;
        const left = filled.slice();
        if (r.shapeless.every(opts => { const k = left.findIndex(id => opts.includes(id)); return k >= 0 && left.splice(k, 1); })) return r;
        continue;
      }
      if (r.pattern.length !== bh || r.pattern[0].length !== bw) continue;
      for (const mirror of [false, true]) {
        let ok = true;
        for (let y = 0; y < bh && ok; y++) for (let x = 0; x < bw && ok; x++) {
          const ch = r.pattern[y][mirror ? bw - 1 - x : x], s = grid[(y0 + y) * w + x0 + x];
          ok = ch === '.' ? !s : !!s && r.key[ch].includes(s.id);
        }
        if (ok) return r;
      }
    }
    return null;
  };

  // Order of the creative inventory tabs.
  CC.CREATIVE_TABS = {
    Building: [B.STONE, B.COBBLE, B.MOSSY, B.STONEBRICK, B.BRICK, B.PLANKS, B.LOG, B.PALE_LOG, B.SANDSTONE, B.GLASS, B.LAMP, B.TORCH,
      B.CLOTH_WHITE, B.CLOTH_RED, B.CLOTH_ORANGE, B.CLOTH_YELLOW, B.CLOTH_GREEN, B.CLOTH_BLUE, B.CLOTH_PURPLE, B.CLOTH_BLACK,
      B.TABLE, B.FURNACE, B.CHEST, B.HAY, B.PATH],
    Nature: [B.GRASS, B.DIRT, B.SAND, B.GRAVEL, B.CLAY, B.SNOW, B.ICE, B.WATER, B.LEAVES, B.PALE_LEAVES, B.PINE_LEAVES, B.CACTUS,
      B.FLOWER_RED, B.FLOWER_YELLOW, B.TALLGRASS, B.FARMLAND, B.COAL_ORE, B.IRON_ORE, B.GOLD_ORE, B.CRYSTAL_ORE, B.AMBER_ORE, B.BEDROCK],
    Tools: [...CC.TOOLS, 308, 309, 310, 311, 312, 274, 275, 307],
    Items: [256, 257, 258, 259, 260, 279, 271, 272, 273, 276, 277, 278, 306, 300, 301, 303, 261, 302, 262, 263, 264, 265, 266, 267, 268, 269, 304, 305, 270],
    Mobs: Object.values(CC.EGGS),
  };
})();
