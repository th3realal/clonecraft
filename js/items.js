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
  const KINDS = [['pickaxe', 'Pickaxe'], ['axe', 'Axe'], ['shovel', 'Shovel'], ['sword', 'Sword']];
  // Attack damage and attack speed (swings per second) for each kind, in material order.
  // Swords are quick; axes hit hardest but swing slowly.
  const DAMAGE = { pickaxe: [2, 3, 4, 2, 5], axe: [7, 9, 9, 7, 9], shovel: [2.5, 3.5, 4.5, 2.5, 5.5], sword: [4, 5, 6, 4, 7] };
  const ASPEED = { pickaxe: [1.2, 1.2, 1.2, 1.2, 1.2], axe: [0.8, 0.8, 0.9, 1, 1], shovel: [1, 1, 1, 1, 1], sword: [1.6, 1.6, 1.6, 1.6, 1.6], hoe: [1, 2, 3, 1, 4] };
  CC.TOOLS = [];
  CC.TOOL_MATERIALS.forEach((mat, mi) => KINDS.forEach(([kind, label], ki) => {
    const id = 280 + mi * 4 + ki, m = MATS[mat];
    item(id, (mat + '_' + kind).toUpperCase(), m.name + ' ' + label, mat + '_' + kind, {
      stack: 1,
      tool: { kind, mat, tier: m.tier, speed: m.speed, dur: m.dur, damage: DAMAGE[kind][mi], aspeed: ASPEED[kind][mi] },
      fuel: mat === 'wood' ? 10 : undefined,
    });
    CC.TOOLS.push(id);
  }));
  // Hoes till dirt and grass into farmland (ids 308-312).
  CC.TOOL_MATERIALS.forEach((mat, mi) => {
    const m = MATS[mat];
    item(308 + mi, (mat + '_hoe').toUpperCase(), m.name + ' Hoe', mat + '_hoe', {
      stack: 1, tool: { kind: 'hoe', mat, tier: m.tier, speed: m.speed, dur: m.dur, damage: 1, aspeed: ASPEED.hoe[mi] }, fuel: mat === 'wood' ? 10 : undefined,
    });
  });
  item(313, 'BUCKET', 'Bucket', 'bucket', { stack: 16 });
  item(314, 'WATER_BUCKET', 'Water Bucket', 'water_bucket', { stack: 1, pours: B.WATER });
  item(315, 'LAVA_BUCKET', 'Lava Bucket', 'lava_bucket', { stack: 1, pours: B.LAVA });
  item(316, 'BONE_MEAL', 'Bone Meal', 'bone_meal');
  item(317, 'FLINT_STEEL', 'Flint and Steel', 'flint_steel', { stack: 1, tool: { kind: 'igniter', tier: -1, speed: 1, dur: 64, damage: 1 } });
  item(360, 'CINDER_ROD', 'Cinder Rod', 'cinder_rod');
  item(361, 'CINDER_ESSENCE', 'Cinder Essence', 'cinder_essence');
  item(362, 'QUARTZ', 'Nether Quartz', 'quartz');
  item(363, 'NETHER_BRICK', 'Nether Brick', 'nether_brick_item');
  // Dyes 364-379 (in CC.DYES order), then paper, books, navigation, fishing and boats.
  CC.DYES.forEach((c, i) => item(364 + i, 'DYE_' + c.toUpperCase(), CC.DYE_NAMES[i] + ' Dye', 'dye_' + c, { dye: c }));
  item(380, 'PAPER', 'Paper', 'paper');
  item(381, 'BOOK', 'Book', 'book');
  item(382, 'COMPASS', 'Compass', 'compass');
  item(383, 'CLOCK', 'Clock', 'clock');
  item(384, 'EMPTY_MAP', 'Empty Map', 'map_empty');
  item(385, 'MAP', 'Map', 'map', { stack: 1 });                 // dmg holds which map it is
  item(386, 'FISHING_ROD', 'Fishing Rod', 'fishing_rod', { stack: 1, tool: { kind: 'rod', tier: -1, speed: 1, dur: 64, damage: 1 } });
  item(387, 'RAW_FISH', 'Raw Fish', 'raw_fish', { food: [2, 0.4] });
  item(388, 'COOKED_FISH', 'Cooked Fish', 'cooked_fish', { food: [5, 6] });
  item(389, 'BOAT', 'Boat', 'boat', { stack: 1 });
  item(390, 'COCOA', 'Cocoa Beans', 'cocoa');
  item(391, 'GLOWSTONE_DUST', 'Glowstone Dust', 'glowstone_dust');
  item(392, 'NETHER_WART', 'Nether Wart', 'nether_wart_item', { plant: B.NETHER_WART });
  item(393, 'ASHBONE_SKULL', 'Ashbone Skull', 'ashbone_skull_item');
  item(394, 'WEEPER_TEAR', 'Weeper Tear', 'weeper_tear');
  item(395, 'MAGMA_CREAM', 'Magma Cream', 'magma_cream');
  item(396, 'GOLD_NUGGET', 'Gold Nugget', 'gold_nugget');
  item(397, 'FIRE_CHARGE', 'Fire Charge', 'fire_charge');
  item(398, 'BLIGHT_STAR', 'Blight Star', 'blight_star');
  // The End
  item(399, 'VOID_PEARL', 'Void Pearl', 'void_pearl', { stack: 16 });                 // throw it to teleport where it lands
  item(400, 'SEEKER_EYE', 'Seeker Eye', 'seeker_eye');                                // flies toward the nearest stronghold
  item(401, 'ELYTRA', 'Elytra', 'elytra', { stack: 1, armor: { slot: 1, points: 0, tough: 0, dur: 432, mat: 'elytra' } });
  item(402, 'FIREWORK', 'Firework Rocket', 'firework');                               // a boost while gliding
  item(403, 'SPIRE_FRUIT', 'Spire Fruit', 'spire_fruit', { food: [4, 2.4] });         // eating it teleports you a short way
  item(404, 'POPPED_FRUIT', 'Popped Spire Fruit', 'popped_fruit');
  item(405, 'SHELL', 'Shellkin Shell', 'shell');
  item(406, 'VOID_CRYSTAL', 'Void Crystal', 'void_crystal');
  item(318, 'SHIELD', 'Shield', 'shield', { stack: 1, tool: { kind: 'shield', tier: -1, speed: 1, dur: 336, damage: 1 } });
  // Armour: ids 340-355. slot 0 helmet, 1 chestplate, 2 leggings, 3 boots.
  //   points = armour icons (half each), tough = extra protection from big hits
  const ARMOR = {
    leather: { name: 'Leather', points: [1, 3, 2, 1], tough: 0, dur: 5, item: 271 },
    iron: { name: 'Iron', points: [2, 6, 5, 2], tough: 0, dur: 15, item: 258 },
    gold: { name: 'Golden', points: [2, 5, 3, 1], tough: 0, dur: 7, item: 259 },
    crystal: { name: 'Crystal', points: [3, 8, 6, 3], tough: 2, dur: 33, item: 260 },
  };
  const PIECE_DUR = [11, 16, 15, 13], PIECE_NAMES = ['Helmet', 'Chestplate', 'Leggings', 'Boots'];
  CC.ARMOR_MATERIALS.forEach((mat, mi) => CC.ARMOR_PIECES.forEach((piece, pi) => {
    const a = ARMOR[mat];
    item(340 + mi * 4 + pi, (mat + '_' + piece).toUpperCase(), a.name + ' ' + PIECE_NAMES[pi], mat + '_' + piece, {
      stack: 1, armor: { slot: pi, points: a.points[pi], tough: a.tough, dur: a.dur * PIECE_DUR[pi], mat },
    });
  }));
  // Spawn eggs (Creative): right-click a block to spawn the mob. ids 320+
  CC.EGGS = {};
  CC.EGG_TYPES.forEach((type, i) => {
    item(320 + i, ('egg_' + type).toUpperCase(), CC.EGG_NAMES[i] + ' Spawn Egg', 'egg_' + type, { egg: type });
    CC.EGGS[type] = 320 + i;
  });

  // ------------------------------------------------------------- helpers ---
  CC.itemName = id => id >= 256 ? CC.ITEMS[id].name : CC.blockNames[id];
  CC.maxStack = id => id >= 256 ? CC.ITEMS[id].stack : id === CC.B.SHELL_BOX ? 1 : 64;   // shell boxes don't stack
  CC.toolOf = id => id >= 256 ? CC.ITEMS[id].tool : null;
  CC.foodOf = id => id >= 256 ? CC.ITEMS[id].food : null;
  CC.armorOf = id => id >= 256 ? CC.ITEMS[id].armor : null;
  // How many uses an item has before it breaks (tools and armour), or 0.
  CC.durOf = id => { const it = id >= 256 && CC.ITEMS[id]; return it ? (it.tool ? it.tool.dur : it.armor ? it.armor.dur : 0) : 0; };
  // Drawn as a flat sprite (in the hand, on the ground, in slots) instead of a little cube?
  CC.isFlat = id => id >= 256 || CC.SHAPE[id] === 1 || CC.SHAPE[id] === 3 || (CC.SHAPE[id] >= 4 && !CC.MODEL[id]);
  CC.flatTile = id => id >= 256 ? CC.ITEMS[id].tile : CC.ICON[id] ? CC.TILE[CC.ICON[id]] : CC.TEX_SIDE[id];
  // Experience needed to go from `level` to the next one.
  CC.xpForLevel = level => level < 16 ? 2 * level + 7 : level < 31 ? 5 * level - 38 : 9 * level - 158;
  CC.ORE_XP = { [B.COAL_ORE]: [0, 2], [B.CRYSTAL_ORE]: [3, 7], [B.AMBER_ORE]: [3, 7], [B.QUARTZ_ORE]: [2, 5], [B.SPAWNER]: [15, 43] };
  CC.isBlock = id => id > 0 && id < 256;

  // Seconds to break block `id` holding item `held` (0 = instant).
  CC.breakTime = function (id, held, eff) {
    const hard = CC.HARD[id];
    if (hard === Infinity) return Infinity;
    if (hard === 0) return 0;
    const t = CC.toolOf(held);
    let speed = 1;
    if (t && t.kind === CC.TOOL[id]) speed = t.speed + (eff ? eff * eff + 1 : 0);   // Efficiency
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
    if (crop && crop.kind === 'wart') return [[CC.I.NETHER_WART, crop.last ? 2 + Math.floor(rnd() * 3) : 1]];
    if (id === B.TALLGRASS) return rnd() < 0.125 ? [[CC.I.SEEDS, 1]] : [];
    if (id === B.GLOWSTONE) return [[CC.I.GLOWSTONE_DUST, 2 + Math.floor(rnd() * 3)]];
    if (id === B.BOOKSHELF) return [[CC.I.BOOK, 3]];
    if (id === B.DEAD_BUSH) return rnd() < 0.5 ? [[CC.I.STICK, 1 + Math.floor(rnd() * 2)]] : [];
    if (id === B.COBWEB) { const t = CC.toolOf(held); return t && (t.kind === 'sword' || t.kind === 'shears') ? [[CC.I.STRING, 1]] : []; }
    if (CC.SLAB[id] || CC.STAIRS[id]) return [[CC.BASE[id], 1]];
    if (id === B.GRAVEL && rnd() < 0.1) return [[CC.I.FLINT, 1]];
    if (CC.LEAF[id]) {
      const out = [];
      if (rnd() < 0.05) out.push([CC.SAPLING_OF[id], 1]);
      if (id === B.TEAK_LEAVES && rnd() < 0.04) out.push([CC.I.COCOA, 1]);
      if (rnd() < 0.02) out.push([CC.I.STICK, 1 + (rnd() < 0.5 ? 1 : 0)]);
      if (id === B.LEAVES && rnd() < 0.005) out.push([CC.I.APPLE, 1]);
      return out;
    }
    return CC.DROP[id] ? [[CC.DROP[id], 1]] : [];
  };

  // ------------------------------------------------------ furnace data ---
  CC.FUEL = { 257: 80, 256: 5, [B.PLANKS]: 15, [B.LOG]: 15, [B.PALE_LOG]: 15, [B.TABLE]: 15, [B.CHEST]: 15 };
  for (let id = 280; id < 313; id++) if (CC.ITEMS[id] && CC.ITEMS[id].fuel) CC.FUEL[id] = CC.ITEMS[id].fuel;
  CC.FUEL[360] = 120;   // a cinder rod burns for 12 items
  CC.FUEL[274] = 15; CC.FUEL[315] = 1000; CC.FUEL[73] = CC.FUEL[74] = CC.FUEL[75] = 5;
  for (const id of [B.TEAK_LOG, B.SUN_LOG, B.FENCE, B.GATE, B.BOOKSHELF, B.OAK_STAIRS]) CC.FUEL[id] = 15;
  CC.FUEL[B.OAK_SLAB] = 7; CC.FUEL[B.TEAK_SAPLING] = CC.FUEL[B.SUN_SAPLING] = 5; CC.FUEL[386] = 15; CC.FUEL[389] = 60;
  CC.SMELT = {
    [B.IRON_ORE]: 258, [B.GOLD_ORE]: 259, [B.SAND]: B.GLASS, [B.COBBLE]: B.STONE, [B.CLAY]: B.BRICK,
    [B.LOG]: 257, [B.PALE_LOG]: 257, [B.TEAK_LOG]: 257, [B.SUN_LOG]: 257, [B.CACTUS]: 377, [B.RED_SAND]: B.GLASS, 387: 388,
    262: 263, 264: 265, 266: 267, 268: 269, 304: 305, [B.NETHERRACK]: 363,
  };
  CC.SMELT_TIME = 10;    // seconds per item

  // ------------------------------------------------------------- recipes ---
  // Shaped recipes use a pattern (rows of letters, '.' = empty) and a key that
  // says which item ids each letter accepts. Patterns may sit anywhere in the
  // grid and can be mirrored. Shapeless recipes list ingredients in any order.
  const LOGS = [B.LOG, B.PALE_LOG, B.TEAK_LOG, B.SUN_LOG];
  const S = [CC.I.STICK];
  // The 16 cloth colours, by dye name.
  CC.CLOTH_OF = { white: B.CLOTH_WHITE, red: B.CLOTH_RED, orange: B.CLOTH_ORANGE, yellow: B.CLOTH_YELLOW, green: B.CLOTH_GREEN, blue: B.CLOTH_BLUE, purple: B.CLOTH_PURPLE,
    black: B.CLOTH_BLACK, light_gray: B.CLOTH_LIGHT_GRAY, gray: B.CLOTH_GRAY, cyan: B.CLOTH_CYAN, light_blue: B.CLOTH_LIGHT_BLUE, magenta: B.CLOTH_MAGENTA,
    pink: B.CLOTH_PINK, lime: B.CLOTH_LIME, brown: B.CLOTH_BROWN };
  CC.CLOTHS = Object.values(CC.CLOTH_OF);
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
    { shapeless: [[B.COBBLE], [B.LEAVES, B.PALE_LEAVES, B.PINE_LEAVES, B.TEAK_LEAVES, B.SUN_LEAVES, B.VINES]], out: [B.MOSSY, 1] },
    { pattern: ['.G.', 'GTG', '.G.'], key: { G: [B.GLASS], T: [B.TORCH] }, out: [B.LAMP, 1] },
    { pattern: ['WWW'], key: { W: [CC.I.WHEAT] }, out: [CC.I.BREAD, 1] },
    { pattern: ['WWW', 'WWW', 'WWW'], key: { W: [CC.I.WHEAT] }, out: [B.HAY, 1] },
    { shapeless: [[B.HAY]], out: [CC.I.WHEAT, 9] },
    { pattern: ['.SX', 'S.X', '.SX'], key: { S, X: [CC.I.STRING] }, out: [CC.I.BOW, 1] },
    { pattern: ['F', 'S', 'E'], key: { F: [CC.I.FLINT], S, E: [CC.I.FEATHER] }, out: [CC.I.ARROW, 4] },
    { pattern: ['.I', 'I.'], key: { I: [CC.I.IRON] }, out: [CC.I.SHEARS, 1] },
    { pattern: ['HH', 'HH'], key: { H: [CC.I.RABBIT_HIDE] }, out: [CC.I.LEATHER, 1] },
    { pattern: ['I.I', '.I.'], key: { I: [CC.I.IRON] }, out: [CC.I.BUCKET, 1] },
    { shapeless: [[CC.I.BONE]], out: [CC.I.BONE_MEAL, 3] },
    { shapeless: [[CC.I.IRON], [CC.I.FLINT]], out: [CC.I.FLINT_STEEL, 1] },
    { pattern: ['PIP', 'PPP', '.P.'], key: { P: [B.PLANKS], I: [CC.I.IRON] }, out: [CC.I.SHIELD, 1] },
    { pattern: ['PP', 'PP', 'PP'], key: { P: [B.PLANKS] }, out: [B.DOOR, 3] },
    { pattern: ['WWW', 'PPP'], key: { W: CC.CLOTHS, P: [B.PLANKS] }, out: [B.BED, 1] },
    { pattern: ['S.S', 'SSS', 'S.S'], key: { S }, out: [B.LADDER, 3] },
    { shapeless: [[360]], out: [361, 2] },
    { pattern: ['BB', 'BB'], key: { B: [363] }, out: [B.NETHER_BRICKS, 1] },
    { pattern: ['QQ', 'QQ'], key: { Q: [362] }, out: [B.QUARTZ_BLOCK, 1] },
    { pattern: ['GSG', 'SGS', 'GSG'], key: { G: [CC.I.BLAST_POWDER], S: [B.SAND] }, out: [B.TNT, 1] },
  ];
  // Building shapes: stairs, slabs, fences, gates, walls, panes and bars.
  [[B.PLANKS, B.OAK_STAIRS, B.OAK_SLAB], [B.COBBLE, B.COBBLE_STAIRS, B.COBBLE_SLAB], [B.STONE, 0, B.STONE_SLAB], [B.STONEBRICK, B.STONEBRICK_STAIRS, B.STONEBRICK_SLAB],
    [B.BRICK, B.BRICK_STAIRS, B.BRICK_SLAB], [B.SANDSTONE, B.SANDSTONE_STAIRS, B.SANDSTONE_SLAB], [B.NETHER_BRICKS, B.NETHER_BRICK_STAIRS, B.NETHER_BRICK_SLAB]].forEach(([m, st, sl]) => {
    if (st) CC.RECIPES.push({ pattern: ['M..', 'MM.', 'MMM'], key: { M: [m] }, out: [st, 4] });
    CC.RECIPES.push({ pattern: ['MMM'], key: { M: [m] }, out: [sl, 6] });
  });
  CC.RECIPES.push(
    { pattern: ['PSP', 'PSP'], key: { P: [B.PLANKS], S }, out: [B.FENCE, 3] },
    { pattern: ['SPS', 'SPS'], key: { P: [B.PLANKS], S }, out: [B.GATE, 1] },
    { pattern: ['BNB', 'BNB'], key: { B: [B.NETHER_BRICKS], N: [CC.I.NETHER_BRICK] }, out: [B.NETHER_FENCE, 6] },
    { pattern: ['CCC', 'CCC'], key: { C: [B.COBBLE] }, out: [B.COBBLE_WALL, 6] },
    { pattern: ['GGG', 'GGG'], key: { G: [B.GLASS] }, out: [B.GLASS_PANE, 16] },
    { pattern: ['III', 'III'], key: { I: [CC.I.IRON] }, out: [B.IRON_BARS, 16] },
    { pattern: ['CCC'], key: { C: [B.SUGAR_CANE] }, out: [CC.I.PAPER, 3] },
    { shapeless: [[CC.I.PAPER], [CC.I.PAPER], [CC.I.PAPER], [CC.I.LEATHER]], out: [CC.I.BOOK, 1] },
    { pattern: ['PPP', 'BBB', 'PPP'], key: { P: [B.PLANKS], B: [CC.I.BOOK] }, out: [B.BOOKSHELF, 1] },
    { pattern: ['.I.', 'IPI', '.I.'], key: { I: [CC.I.IRON], P: [CC.I.BLAST_POWDER] }, out: [CC.I.COMPASS, 1] },
    { pattern: ['.G.', 'GPG', '.G.'], key: { G: [CC.I.GOLD], P: [CC.I.BLAST_POWDER] }, out: [CC.I.CLOCK, 1] },
    { pattern: ['PPP', 'PCP', 'PPP'], key: { P: [CC.I.PAPER], C: [CC.I.COMPASS] }, out: [CC.I.EMPTY_MAP, 1] },
    { pattern: ['..S', '.SX', 'S.X'], key: { S, X: [CC.I.STRING] }, out: [CC.I.FISHING_ROD, 1] },
    { pattern: ['P.P', 'PPP'], key: { P: [B.PLANKS] }, out: [CC.I.BOAT, 1] },
    { pattern: ['GG', 'GG'], key: { G: [CC.I.GLOWSTONE_DUST] }, out: [B.GLOWSTONE, 1] },
    { pattern: ['SS', 'SS'], key: { S: [B.RED_SAND] }, out: [B.SANDSTONE, 1] },
  );
  // Dyes: from flowers and other things, and by mixing two colours.
  const D = c => 364 + CC.DYES.indexOf(c);
  CC.RECIPES.push(
    { shapeless: [[B.FLOWER_RED]], out: [D('red'), 1] }, { shapeless: [[B.FLOWER_YELLOW]], out: [D('yellow'), 1] },
    { shapeless: [[B.FLOWER_BLUE]], out: [D('blue'), 1] }, { shapeless: [[B.FLOWER_WHITE]], out: [D('light_gray'), 1] },
    { shapeless: [[B.FLOWER_PINK]], out: [D('pink'), 1] }, { shapeless: [[CC.I.BONE_MEAL]], out: [D('white'), 1] },
    { shapeless: [[CC.I.COAL]], out: [D('black'), 1] }, { shapeless: [[CC.I.COCOA]], out: [D('brown'), 1] },
    { shapeless: [[D('red')], [D('yellow')]], out: [D('orange'), 2] }, { shapeless: [[D('green')], [D('white')]], out: [D('lime'), 2] },
    { shapeless: [[D('red')], [D('white')]], out: [D('pink'), 2] }, { shapeless: [[D('black')], [D('white')]], out: [D('gray'), 2] },
    { shapeless: [[D('gray')], [D('white')]], out: [D('light_gray'), 2] }, { shapeless: [[D('blue')], [D('green')]], out: [D('cyan'), 2] },
    { shapeless: [[D('blue')], [D('white')]], out: [D('light_blue'), 2] }, { shapeless: [[D('red')], [D('blue')]], out: [D('purple'), 2] },
    { shapeless: [[D('purple')], [D('pink')]], out: [D('magenta'), 2] },
  );
  // Any cloth plus a dye makes cloth of that colour; terracotta takes some of the earthy colours.
  CC.DYES.forEach((c, i) => CC.RECIPES.push({ shapeless: [[364 + i], CC.CLOTHS], out: [CC.CLOTH_OF[c], 1] }));
  for (const [c, t] of [['orange', B.TERRACOTTA_ORANGE], ['yellow', B.TERRACOTTA_YELLOW], ['red', B.TERRACOTTA_RED], ['brown', B.TERRACOTTA_BROWN], ['white', B.TERRACOTTA_WHITE], ['light_gray', B.TERRACOTTA_LIGHT_GRAY]]) {
    CC.RECIPES.push({ pattern: ['TTT', 'TDT', 'TTT'], key: { T: [B.TERRACOTTA], D: [D(c)] }, out: [t, 8] });
  }
  CC.SMELT[B.CLAY] = B.TERRACOTTA;
  CC.SMELT[403] = 404;
  CC.RECIPES.push(
    { shapeless: [[CC.I.VOID_PEARL], [CC.I.CINDER_ESSENCE]], out: [CC.I.SEEKER_EYE, 1] },
    { pattern: ['SS', 'SS'], key: { S: [B.VOID_STONE] }, out: [B.VOID_BRICKS, 4] },
    { pattern: ['PP', 'PP'], key: { P: [CC.I.POPPED_FRUIT] }, out: [B.VIOLITE, 4] },
    { pattern: ['S', 'S'], key: { S: [B.VIOLITE_SLAB] }, out: [B.VIOLITE_PILLAR, 1] },
    { pattern: ['M..', 'MM.', 'MMM'], key: { M: [B.VIOLITE] }, out: [B.VIOLITE_STAIRS, 4] },
    { pattern: ['MMM'], key: { M: [B.VIOLITE] }, out: [B.VIOLITE_SLAB, 6] },
    { pattern: ['R', 'P'], key: { R: [CC.I.CINDER_ROD], P: [CC.I.POPPED_FRUIT] }, out: [B.GLOW_ROD, 4] },
    { shapeless: [[CC.I.PAPER], [CC.I.BLAST_POWDER]], out: [CC.I.FIREWORK, 3] },
    { pattern: ['GGG', 'GEG', 'GTG'], key: { G: [B.GLASS], E: [CC.I.SEEKER_EYE], T: [CC.I.WEEPER_TEAR] }, out: [CC.I.VOID_CRYSTAL, 1] },
    { pattern: ['S', 'C', 'S'], key: { S: [CC.I.SHELL], C: [B.CHEST] }, out: [B.SHELL_BOX, 1] },
    { pattern: ['PPP', 'P.P'], key: { P: [B.PLANKS] }, out: [B.STAND, 1] },
  );
  CC.RECIPES.push(
    { pattern: ['NNN', 'NNN', 'NNN'], key: { N: [CC.I.GOLD_NUGGET] }, out: [CC.I.GOLD, 1] },
    { pattern: ['.B.', 'COC', 'OOO'], key: { B: [CC.I.BOOK], C: [CC.I.CRYSTAL], O: [B.OBSIDIAN] }, out: [B.ENCHANT_TABLE, 1] },
    { shapeless: [[CC.I.GOLD]], out: [CC.I.GOLD_NUGGET, 9] },
    { shapeless: [[CC.I.BLAST_POWDER], [CC.I.CINDER_ESSENCE], [CC.I.COAL]], out: [CC.I.FIRE_CHARGE, 3] },
  );

  CC.ARMOR_MATERIALS.forEach((mat, mi) => {
    const key = { M: [ARMOR[mat].item] }, id = 340 + mi * 4;
    CC.RECIPES.push(
      { pattern: ['MMM', 'M.M'], key, out: [id, 1] },
      { pattern: ['M.M', 'MMM', 'MMM'], key, out: [id + 1, 1] },
      { pattern: ['MMM', 'M.M', 'M.M'], key, out: [id + 2, 1] },
      { pattern: ['M.M', 'M.M'], key, out: [id + 3, 1] });
  });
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
    Building: [B.STONE, B.COBBLE, B.MOSSY, B.STONEBRICK, B.BRICK, B.PLANKS, B.LOG, B.PALE_LOG, B.TEAK_LOG, B.SUN_LOG, B.SANDSTONE, B.GLASS, B.GLASS_PANE, B.IRON_BARS,
      B.OAK_STAIRS, B.COBBLE_STAIRS, B.STONEBRICK_STAIRS, B.BRICK_STAIRS, B.SANDSTONE_STAIRS, B.NETHER_BRICK_STAIRS,
      B.OAK_SLAB, B.COBBLE_SLAB, B.STONE_SLAB, B.STONEBRICK_SLAB, B.BRICK_SLAB, B.SANDSTONE_SLAB, B.NETHER_BRICK_SLAB,
      B.FENCE, B.GATE, B.NETHER_FENCE, B.COBBLE_WALL, B.LAMP, B.TORCH, B.BOOKSHELF, ...CC.CLOTHS,
      B.TERRACOTTA, B.TERRACOTTA_WHITE, B.TERRACOTTA_LIGHT_GRAY, B.TERRACOTTA_YELLOW, B.TERRACOTTA_ORANGE, B.TERRACOTTA_RED, B.TERRACOTTA_BROWN,
      B.TABLE, B.FURNACE, B.CHEST, B.ENCHANT_TABLE, B.SHELL_BOX, B.STAND, B.VOID_STONE, B.VOID_BRICKS, B.VIOLITE, B.VIOLITE_PILLAR, B.VIOLITE_STAIRS, B.VIOLITE_SLAB, B.GLOW_ROD, B.STONEBRICK_CRACKED, B.VOID_FRAME, B.HAY, B.PATH, B.DOOR, B.BED, B.LADDER, B.OBSIDIAN, B.TNT, B.NETHER_BRICKS, B.QUARTZ_BLOCK, B.GLOWSTONE],
    Nature: [B.GRASS, B.DIRT, B.SAND, B.RED_SAND, B.GRAVEL, B.CLAY, B.SNOW, B.ICE, B.WATER, B.LEAVES, B.PALE_LEAVES, B.PINE_LEAVES, B.TEAK_LEAVES, B.SUN_LEAVES, B.CACTUS,
      B.FLOWER_RED, B.FLOWER_YELLOW, B.FLOWER_BLUE, B.FLOWER_WHITE, B.FLOWER_PINK, B.TALLGRASS, B.DEAD_BUSH, B.SUGAR_CANE, B.VINES, B.LILY_PAD, B.COBWEB,
      B.SPIRE_STEM, B.SPIRE_FLOWER, B.WYRM_EGG, B.SAPLING, B.PALE_SAPLING, B.PINE_SAPLING, B.TEAK_SAPLING, B.SUN_SAPLING, B.FARMLAND, B.LAVA, B.NETHERRACK, B.SOUL_SAND, B.QUARTZ_ORE, B.SPAWNER,
      B.COAL_ORE, B.IRON_ORE, B.GOLD_ORE, B.CRYSTAL_ORE, B.AMBER_ORE, B.BEDROCK],
    Tools: [...CC.TOOLS, 308, 309, 310, 311, 312, 274, 275, 307, 317, 397, 401, 402, 318, 313, 314, 315, 386, 382, 383, 384, 389],
    Armour: Array.from({ length: 16 }, (_, i) => 340 + i),
    Items: [399, 400, 403, 404, 405, 406, 360, 361, 362, 363, 391, 392, 393, 398, 394, 395, 396, 397, 316, 256, 257, 258, 259, 260, 279, 271, 272, 273, 276, 277, 278, 306, 380, 381, 390, 300, 301, 303, 261, 302, 262, 263, 264, 265, 266, 267, 268, 269, 304, 305, 387, 388, 270,
      ...Array.from({ length: 16 }, (_, i) => 364 + i)],
    Mobs: Object.values(CC.EGGS),
  };
})();
