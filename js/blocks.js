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
  CC.SHAPE = new Uint8Array(N);          // 0 cube, 1 crossed plant, 2 liquid, 3 torch, 4 custom box (see BOX)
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
  CC.BOX = {};                           // shape 4: id -> [x0,y0,z0, x1,y1,z1] in 1/16ths of a block
  CC.BOXUV = {};                         // shape 4: optional fixed texture crop [u0,v0,u1,v1]
  CC.SUPPORT = {};                       // id -> [dx,dy,dz] of the block it hangs on; it pops off if that goes
  CC.ICON = {};                          // id -> tile name used for its flat inventory icon
  CC.DOOR = new Uint8Array(N);           // any door block (villagers walk through them)
  CC.CLIMB = new Uint8Array(N);          // ladders
  CC.PORTAL = new Uint8Array(N);         // nether portal blocks (standing in one takes you across)
  CC.NOTARGET = new Uint8Array(N);       // can't be clicked on (your aim passes through)
  CC.FLAMMABLE = new Uint8Array(N);      // fire spreads to it and burns it away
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
    if (o.shape === 1 || o.shape === 3) CC.SUPPORT[id] = [0, -1, 0];
    if (o.support) CC.SUPPORT[id] = o.support;
    if (o.box) CC.BOX[id] = o.box;
    if (o.uv) CC.BOXUV[id] = o.uv;
    if (o.icon) CC.ICON[id] = o.icon;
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

  // Lava, obsidian and TNT
  def(70, 'LAVA', 'Lava', 'lava', { shape: 2, cullSelf: true, emit: 15, hard: Infinity, drop: 0 });
  def(71, 'OBSIDIAN', 'Obsidian', 'obsidian', pick(50, 3));
  def(72, 'TNT', 'TNT', ['tnt_top', 'tnt_bottom', 'tnt_side'], { hard: 0 });
  // Saplings grow into trees (tracked like crops).
  [['SAPLING', 'Oak Sapling', 'oak'], ['PALE_SAPLING', 'Pale Sapling', 'pale'], ['PINE_SAPLING', 'Pine Sapling', 'pine']].forEach(([key, name, tree], i) => {
    def(73 + i, key, name, 'sapling_' + tree, { shape: 1, hard: 0, crop: true });
    CC.CROP[73 + i] = { kind: 'sapling', tree, stage: 0, last: false, next: 0 };
  });

  // Thin fixtures. Facing k: 0 = -z, 1 = +z, 2 = +x, 3 = -x.
  CC.DIRS = [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0]];
  CC.dirIndex = (dx, dz) => Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 2 : 3) : (dz > 0 ? 1 : 0);
  // A slab of thickness t against the side of the cell that faces (dx, dz).
  const edge = (dx, dz, t, y0, y1) => dz < 0 ? [0, y0, 0, 16, y1, t] : dz > 0 ? [0, y0, 16 - t, 16, y1, 16] : dx > 0 ? [16 - t, y0, 0, 16, y1, 16] : [0, y0, 0, t, y1, 16];
  CC.DIRS.forEach(([dx, , dz], k) => {
    // Ladders and wall torches hang on the block behind them (opposite the way they face).
    def(76 + k, k ? null : 'LADDER', 'Ladder', 'ladder', { shape: 4, solid: false, hard: 0.4, tool: 'axe', box: edge(-dx, -dz, 1, 0, 16),
      support: [-dx, 0, -dz], base: 76, drop: 76, hidden: k > 0, icon: 'ladder' });
    CC.CLIMB[76 + k] = 1;
    const tb = edge(-dx, -dz, 2, 3, 13);
    if (dz) { tb[0] = 7; tb[3] = 9; } else { tb[2] = 7; tb[5] = 9; }
    def(80 + k, k ? null : 'WALL_TORCH', 'Torch', 'torch', { shape: 4, solid: false, emit: 14, hard: 0, box: tb, uv: [7, 6, 9, 16],
      support: [-dx, 0, -dz], base: 53, drop: 53, hidden: true });
    // Doors: 84 + facing*4 + open*2 + top. Closed, the slab sits on the edge the door faces; open, it swings to the side.
    for (let open = 0; open < 2; open++) for (let top = 0; top < 2; top++) {
      const id = 84 + k * 4 + open * 2 + top;
      def(id, id === 84 ? 'DOOR' : null, 'Wooden Door', top ? 'door_top' : 'door_bottom', { shape: 4, solid: !open, hard: 3, tool: 'axe',
        box: open ? edge(dz, -dx, 3, 0, 16) : edge(dx, dz, 3, 0, 16), support: top ? undefined : [0, -1, 0],
        base: 84, drop: top ? 0 : 84, hidden: id !== 84, interact: 'door', icon: 'door_item' });
      CC.DOOR[id] = 1;
    }
    // Beds: 100 + facing*2 + head. The head is one block further along the facing direction.
    for (let head = 0; head < 2; head++) {
      const id = 100 + k * 2 + head;
      def(id, id === 100 ? 'BED' : null, 'Bed', [head ? 'bed_head' : 'bed_foot', 'planks', 'bed_side'], { shape: 4, solid: true, hard: 0.2,
        box: [0, 0, 0, 16, 9, 16], base: 100, drop: head ? 0 : 100, hidden: id !== 100, interact: 'bed', icon: 'bed_item' });
    }
  });
  CC.doorInfo = id => ({ facing: (id - 84) >> 2, open: ((id - 84) >> 1) & 1, top: (id - 84) & 1 });
  CC.bedInfo = id => ({ facing: (id - 100) >> 1, head: (id - 100) & 1 });

  // Fire: burns out after a while, spreads to flammable blocks, and burns forever on netherrack.
  def(108, 'FIRE', 'Fire', 'fire', { shape: 1, emit: 15, hard: 0, drop: 0, hidden: true });
  // Nether portal: a thin glowing pane, one id per orientation (along x, along z).
  def(109, 'PORTAL', 'Nether Portal', 'portal', { shape: 4, solid: false, blend: true, emit: 11, hard: Infinity, drop: 0, box: [0, 0, 6, 16, 16, 10], hidden: true, icon: 'portal' });
  def(110, 'PORTAL_Z', 'Nether Portal', 'portal', { shape: 4, solid: false, blend: true, emit: 11, hard: Infinity, drop: 0, box: [6, 0, 0, 10, 16, 16], hidden: true, icon: 'portal' });
  CC.PORTAL[109] = CC.PORTAL[110] = CC.NOTARGET[109] = CC.NOTARGET[110] = 1;
  // Nether blocks
  def(111, 'NETHERRACK', 'Netherrack', 'netherrack', pick(0.4, 0));
  def(112, 'SOUL_SAND', 'Soul Sand', 'soul_sand', { hard: 0.5, tool: 'shovel' });
  def(113, 'GLOWSTONE', 'Glowstone', 'glowstone', { hard: 0.3, emit: 15 });
  def(114, 'QUARTZ_ORE', 'Nether Quartz Ore', 'ore_quartz', pick(3, 0, { drop: 362 }));
  def(115, 'NETHER_BRICKS', 'Nether Bricks', 'nether_bricks', pick(2, 0));
  def(116, 'QUARTZ_BLOCK', 'Block of Quartz', 'quartz_block', pick(0.8, 0));
  def(117, 'SPAWNER', 'Spawner', 'spawner', pick(5, 0, { opaque: false, drop: 0 }));

  for (const id of [7, 8, 9, 22, 23, 24, 25, 26, 27, 28, 31, 32, 33, 34, 35, 36, 37, 38, 52, 56, 72, 73, 74, 75]) CC.FLAMMABLE[id] = 1;   // wood, leaves, plants, cloth, hay, TNT
  for (let id = 48; id < 52; id++) CC.FLAMMABLE[id] = 1;                                   // chests
  for (let id = 76; id < 80; id++) CC.FLAMMABLE[id] = 1;                                   // ladders
  for (let id = 84; id < 108; id++) CC.FLAMMABLE[id] = 1;                                  // doors and beds
})();
