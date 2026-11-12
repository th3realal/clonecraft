'use strict';
// The block registry. To add a block: paint its tile(s) in textures.js, then add
// one def(...) line here with a NEW id (never reuse ids - saved worlds store them).
// Block ids are 1-255; ids 256 and up are items (see items.js).
(function () {
  const N = 256;
  CC.B = {};                             // KEY -> id, e.g. CC.B.STONE
  CC.blockNames = [];
  CC.OPAQUE = new Uint8Array(N);         // hides the faces behind it and stops light
  CC.SOLID = new Uint8Array(N);          // the player collides with it
  CC.ATTEN = new Uint8Array(N);          // extra light lost passing through
  CC.EMIT = new Uint8Array(N);           // light given off (0-15)
  CC.SHAPE = new Uint8Array(N);          // 0 cube, 1 crossed plant, 2 liquid, 3 torch
  CC.BLEND = new Uint8Array(N);          // drawn in the see-through pass
  CC.CULLSELF = new Uint8Array(N);       // hide faces between two of the same block
  CC.FALLS = new Uint8Array(N);          // drops when nothing is underneath
  CC.REPLACEABLE = new Uint8Array(N);    // can be built over (air, water, plants)
  CC.LEAF = new Uint8Array(N);           // tree foliage (drawn solid when Fancy Leaves is off)
  CC.NEEDS_FLOOR = new Uint8Array(N);    // pops off when the block below goes (plants, torches)
  CC.TEXF = new Uint8Array(N * 6);       // tile per face: TEXF[id*6 + face], faces +x -x +y -y +z -z
  CC.TEX_TOP = new Uint8Array(N);
  CC.TEX_BOT = new Uint8Array(N);
  CC.TEX_SIDE = new Uint8Array(N);
  CC.HARD = new Float32Array(N);         // hardness: break time is based on this (Infinity = unbreakable)
  CC.TOOL = [];                          // best tool: 'pickaxe' | 'axe' | 'shovel' | undefined
  CC.LEVEL = new Int8Array(N).fill(-1);  // pickaxe tier needed to get a drop (-1 = anything works)
  CC.DROP = new Uint16Array(N);          // item received when broken (0 = nothing)
  CC.BASE = new Uint8Array(N);           // facing variants -> the block's main id
  CC.FACING = {};                        // main id -> [ids facing -z, +z, +x, -x]
  CC.INTERACT = {};                      // id -> 'table' | 'furnace' | 'chest' (right-click opens it)
  CC.PALETTE = [];                       // order shown in the creative inventory

  function def(id, key, name, tex, o) {
    o = o || {};
    const t = typeof tex === 'string' ? [tex, tex, tex] : tex;
    for (const n of t) if (CC.TILE[n] === undefined) throw new Error('Unknown tile: ' + n);
    if (key) CC.B[key] = id;
    CC.blockNames[id] = name;
    CC.TEX_TOP[id] = CC.TILE[t[0]];
    CC.TEX_BOT[id] = CC.TILE[t[1]];
    CC.TEX_SIDE[id] = CC.TILE[t[2]];
    for (let f = 0; f < 6; f++) CC.TEXF[id * 6 + f] = f === 2 ? CC.TEX_TOP[id] : f === 3 ? CC.TEX_BOT[id] : CC.TEX_SIDE[id];
    if (o.front) CC.TEXF[id * 6 + o.front[0]] = CC.TILE[o.front[1]];
    CC.SHAPE[id] = o.shape || 0;
    const cube = !o.shape;
    CC.OPAQUE[id] = o.opaque !== undefined ? +o.opaque : +cube;
    CC.SOLID[id] = o.solid !== undefined ? +o.solid : +cube;
    CC.ATTEN[id] = o.atten || 0;
    CC.EMIT[id] = o.emit || 0;
    CC.BLEND[id] = +!!o.blend;
    CC.CULLSELF[id] = +!!o.cullSelf;
    CC.FALLS[id] = +!!o.falls;
    CC.LEAF[id] = +!!o.leaf;
    CC.NEEDS_FLOOR[id] = +(o.shape === 1 || o.shape === 3);
    CC.REPLACEABLE[id] = +((o.shape === 1 || o.shape === 2) && !o.crop);
    CC.HARD[id] = o.hard !== undefined ? o.hard : 1;
    CC.TOOL[id] = o.tool;
    if (o.level !== undefined) CC.LEVEL[id] = o.level;
    CC.DROP[id] = o.drop !== undefined ? o.drop : id;
    CC.BASE[id] = o.base !== undefined ? o.base : id;
    if (o.interact) CC.INTERACT[id] = o.interact;
    if (!o.hidden) CC.PALETTE.push(id);
  }

  // A block whose front faces the player when placed: 4 ids, one per direction.
  const FRONT_FACES = [5, 4, 0, 1];
  function defFacing(id, key, name, tex, front, o) {
    CC.FACING[id] = [];
    for (let k = 0; k < 4; k++) {
      def(id + k, k ? null : key, name, tex, Object.assign({}, o, { front: [FRONT_FACES[k], front], base: o.base !== undefined ? o.base : id, drop: o.drop !== undefined ? o.drop : id, hidden: k > 0 || o.hidden }));
      CC.FACING[id].push(id + k);
    }
  }

  CC.B.AIR = 0;
  CC.blockNames[0] = 'Air';
  CC.REPLACEABLE[0] = 1;

  const plant = { shape: 1, hard: 0 };
  const leaf = { opaque: false, atten: 1, hard: 0.2, leaf: true, drop: 0 };
  const pick = (hard, level, extra) => Object.assign({ hard, tool: 'pickaxe', level }, extra);

  def(1, 'GRASS', 'Grass Block', ['grass_top', 'dirt', 'grass_side'], { hard: 0.6, tool: 'shovel', drop: 2 });
  def(2, 'DIRT', 'Dirt', 'dirt', { hard: 0.5, tool: 'shovel' });
  def(3, 'STONE', 'Stone', 'stone', pick(1.5, 0, { drop: 4 }));
  def(4, 'COBBLE', 'Cobblestone', 'cobble', pick(2, 0));
  def(5, 'SAND', 'Sand', 'sand', { hard: 0.5, tool: 'shovel', falls: true });
  def(6, 'GRAVEL', 'Gravel', 'gravel', { hard: 0.6, tool: 'shovel', falls: true });
  def(7, 'LOG', 'Oak Log', ['log_top', 'log_top', 'log_side'], { hard: 2, tool: 'axe' });
  def(8, 'LEAVES', 'Oak Leaves', 'leaves', leaf);
  def(9, 'PLANKS', 'Planks', 'planks', { hard: 2, tool: 'axe' });
  def(10, 'GLASS', 'Glass', 'glass', { opaque: false, cullSelf: true, hard: 0.3, drop: 0 });
  def(11, 'WATER', 'Water', 'water', { shape: 2, blend: true, cullSelf: true, atten: 2, hard: Infinity, drop: 0 });
  def(12, 'BEDROCK', 'Bedrock', 'bedrock', { hard: Infinity });
  def(13, 'COAL_ORE', 'Coal Ore', 'ore_coal', pick(3, 0, { drop: 257 }));
  def(14, 'IRON_ORE', 'Iron Ore', 'ore_iron', pick(3, 1));
  def(15, 'GOLD_ORE', 'Gold Ore', 'ore_gold', pick(3, 2));
  def(16, 'CRYSTAL_ORE', 'Crystal Ore', 'ore_crystal', pick(3, 2, { emit: 4, drop: 260 }));
  def(17, 'BRICK', 'Bricks', 'brick', pick(2, 0));
  def(18, 'SNOW', 'Snow', 'snow', { hard: 0.2, tool: 'shovel' });
  def(19, 'ICE', 'Ice', 'ice', { opaque: false, blend: true, cullSelf: true, atten: 1, hard: 0.5, tool: 'pickaxe', drop: 0 });
  def(20, 'SANDSTONE', 'Sandstone', ['sandstone_top', 'sandstone_top', 'sandstone_side'], pick(0.8, 0));
  def(21, 'LAMP', 'Lamp', 'lamp', { emit: 15, hard: 0.3 });
  def(22, 'PALE_LOG', 'Pale Log', ['pale_log_top', 'pale_log_top', 'pale_log_side'], { hard: 2, tool: 'axe' });
  def(23, 'PALE_LEAVES', 'Pale Leaves', 'pale_leaves', leaf);
  def(24, 'PINE_LEAVES', 'Pine Needles', 'pine_leaves', leaf);
  def(25, 'CACTUS', 'Cactus', ['cactus_top', 'cactus_top', 'cactus_side'], { hard: 0.4 });
  def(26, 'FLOWER_RED', 'Red Flower', 'flower_red', plant);
  def(27, 'FLOWER_YELLOW', 'Yellow Flower', 'flower_yellow', plant);
  def(28, 'TALLGRASS', 'Tall Grass', 'tallgrass', { shape: 1, hard: 0, drop: 0 });
  def(29, 'CLAY', 'Clay', 'clay', { hard: 0.6, tool: 'shovel' });
  def(30, 'STONEBRICK', 'Stone Bricks', 'stonebrick', pick(1.5, 0));
  const cloth = { hard: 0.8 };
  def(31, 'CLOTH_WHITE', 'White Cloth', 'cloth_white', cloth);
  def(32, 'CLOTH_RED', 'Red Cloth', 'cloth_red', cloth);
  def(33, 'CLOTH_ORANGE', 'Orange Cloth', 'cloth_orange', cloth);
  def(34, 'CLOTH_YELLOW', 'Yellow Cloth', 'cloth_yellow', cloth);
  def(35, 'CLOTH_GREEN', 'Green Cloth', 'cloth_green', cloth);
  def(36, 'CLOTH_BLUE', 'Blue Cloth', 'cloth_blue', cloth);
  def(37, 'CLOTH_PURPLE', 'Purple Cloth', 'cloth_purple', cloth);
  def(38, 'CLOTH_BLACK', 'Black Cloth', 'cloth_black', cloth);
  def(39, 'MOSSY', 'Mossy Cobblestone', 'mossy', pick(2, 0));

  // Workstations. Furnaces and chests face the player when placed.
  defFacing(40, 'FURNACE', 'Furnace', ['furnace_top', 'furnace_top', 'furnace_side'], 'furnace_front', pick(3.5, 0, { interact: 'furnace' }));
  defFacing(44, 'FURNACE_LIT', 'Furnace', ['furnace_top', 'furnace_top', 'furnace_side'], 'furnace_front_lit', pick(3.5, 0, { interact: 'furnace', emit: 13, base: 40, drop: 40, hidden: true }));
  defFacing(48, 'CHEST', 'Chest', ['chest_top', 'chest_top', 'chest_side'], 'chest_front', { hard: 2.5, tool: 'axe', interact: 'chest' });
  def(52, 'TABLE', 'Crafting Table', ['table_top', 'planks', 'table_side'], { hard: 2.5, tool: 'axe', interact: 'table', front: [5, 'table_front'] });
  CC.TEXF[52 * 6 + 0] = CC.TILE.table_front;
  def(53, 'TORCH', 'Torch', 'torch', { shape: 3, emit: 14, hard: 0 });

  // Farming and villages
  def(54, 'FARMLAND', 'Farmland', ['farmland', 'dirt', 'dirt'], { hard: 0.6, tool: 'shovel', drop: 2 });
  def(55, 'PATH', 'Dirt Path', ['path_top', 'dirt', 'path_side'], { hard: 0.65, tool: 'shovel', drop: 2 });
  def(56, 'HAY', 'Hay Bale', ['hay_top', 'hay_top', 'hay_side'], { hard: 0.5 });
  def(57, 'AMBER_ORE', 'Amber Ore', 'ore_amber', pick(3, 2, { drop: 279 }));
  // Crops: one block id per growth stage. CROP[id] = { kind, stage, last, next }
  CC.CROP = {};
  const crop = (first, key, name, kind, stages) => {
    for (let s = 0; s < stages; s++) {
      def(first + s, s ? null : key, name, kind + s, { shape: 1, hard: 0, crop: true, drop: 0, hidden: true });
      CC.CROP[first + s] = { kind, stage: s, last: s === stages - 1, next: s < stages - 1 ? first + s + 1 : 0 };
    }
  };
  crop(58, 'WHEAT', 'Wheat Crops', 'wheat', 8);
  crop(66, 'CARROTS', 'Carrots', 'carrot', 4);
})();
