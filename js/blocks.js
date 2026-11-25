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
  CC.TEXF = new Uint16Array(N * 6);      // tile per face: TEXF[id*6 + face], faces +x -x +y -y +z -z
  CC.TEX_TOP = new Uint16Array(N);
  CC.TEX_BOT = new Uint16Array(N);
  CC.TEX_SIDE = new Uint16Array(N);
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

  // ------------------------------------------------ shaped building blocks ---
  // Their shapes (lists of boxes) and how they connect live in shapes.js.
  CC.STAIRS = {};        // id -> { mat: full block id, facing 0-3 }   (the high step is on the facing side)
  CC.SLAB = {};          // id -> { mat: full block id, top: 0 | 1, base: bottom slab id }
  CC.MODEL = new Uint8Array(N);    // drawn as a little 3D model in the hand and inventory (not a flat sprite)
  const STAIR_MATS = [
    ['OAK', 'Oak', 'planks', 9, { hard: 2, tool: 'axe' }],
    ['COBBLE', 'Cobblestone', 'cobble', 4, pick(2, 0)],
    ['STONEBRICK', 'Stone Brick', 'stonebrick', 30, pick(1.5, 0)],
    ['BRICK', 'Brick', 'brick', 17, pick(2, 0)],
    ['SANDSTONE', 'Sandstone', ['sandstone_top', 'sandstone_top', 'sandstone_side'], 20, pick(0.8, 0)],
    ['NETHER_BRICK', 'Nether Brick', 'nether_bricks', 115, pick(2, 0)],
  ];
  STAIR_MATS.forEach(([key, name, tex, mat, o], m) => {
    const first = 118 + m * 4;
    for (let k = 0; k < 4; k++) {
      def(first + k, k ? null : key + '_STAIRS', name + ' Stairs', tex, Object.assign({}, o, { shape: 5, opaque: false, solid: true, atten: 15, base: first, drop: first, hidden: k > 0 }));
      CC.STAIRS[first + k] = { mat, facing: k };
      CC.MODEL[first + k] = 1;
    }
  });
  const SLAB_MATS = [STAIR_MATS[0], STAIR_MATS[1], ['STONE', 'Stone', 'stone', 3, pick(1.5, 0)], STAIR_MATS[2], STAIR_MATS[3], STAIR_MATS[4], STAIR_MATS[5]];
  SLAB_MATS.forEach(([key, name, tex, mat, o], m) => {
    const first = 142 + m * 2;
    for (let top = 0; top < 2; top++) {
      def(first + top, top ? null : key + '_SLAB', name + ' Slab', tex, Object.assign({}, o, { shape: 4, opaque: false, atten: 15, solid: true,
        box: top ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16], base: first, drop: first, hidden: !!top }));
      CC.SLAB[first + top] = { mat, top, base: first };
      CC.MODEL[first + top] = 1;
    }
  });
  // Fences, walls, panes and bars join up with their neighbours (see CONNECT in shapes.js).
  CC.CONNECT = new Uint8Array(N);  // 1 wooden fence, 2 nether brick fence, 3 wall, 4 pane or bars
  def(156, 'FENCE', 'Oak Fence', 'planks', { shape: 6, opaque: false, solid: true, hard: 2, tool: 'axe' });
  def(157, 'NETHER_FENCE', 'Nether Brick Fence', 'nether_bricks', pick(2, 0, { shape: 6, opaque: false, solid: true }));
  // Fence gates: 158 + axis*2 + open (axis 0 = the gate runs along x, 1 = along z).
  for (let k = 0; k < 4; k++) {
    def(158 + k, k ? null : 'GATE', 'Oak Fence Gate', 'planks', { shape: 5, opaque: false, solid: !(k & 1), hard: 2, tool: 'axe', base: 158, drop: 158, hidden: k > 0, interact: 'gate' });
    CC.MODEL[158 + k] = 1;
  }
  CC.gateInfo = id => ({ axis: (id - 158) >> 1, open: (id - 158) & 1 });
  def(162, 'COBBLE_WALL', 'Cobblestone Wall', 'cobble', pick(2, 0, { shape: 6, opaque: false, solid: true }));
  def(163, 'GLASS_PANE', 'Glass Pane', 'glass', { shape: 6, opaque: false, solid: true, hard: 0.3, drop: 0 });
  def(164, 'IRON_BARS', 'Iron Bars', 'iron_bars', pick(5, 0, { shape: 6, opaque: false, solid: true }));
  CC.CONNECT[156] = 1; CC.CONNECT[157] = 2; CC.CONNECT[162] = 3; CC.CONNECT[163] = CC.CONNECT[164] = 4;
  for (const id of [156, 157, 162, 163, 164]) CC.MODEL[id] = 1;

  // Cloth in the other eight colours (16 in all, like the dyes).
  [['LIGHT_GRAY', 'Light Gray'], ['GRAY', 'Gray'], ['CYAN', 'Cyan'], ['LIGHT_BLUE', 'Light Blue'], ['MAGENTA', 'Magenta'], ['PINK', 'Pink'], ['LIME', 'Lime'], ['BROWN', 'Brown']]
    .forEach(([key, name], i) => def(165 + i, 'CLOTH_' + key, name + ' Cloth', 'cloth_' + key.toLowerCase(), cloth));

  // Plants and nature
  def(173, 'FLOWER_BLUE', 'Blue Orchid', 'flower_blue', plant);
  def(174, 'FLOWER_WHITE', 'White Daisy', 'flower_white', plant);
  def(175, 'FLOWER_PINK', 'Pink Tulip', 'flower_pink', plant);
  def(176, 'SUGAR_CANE', 'Sugar Cane', 'sugar_cane', { shape: 1, hard: 0, crop: true });
  def(177, 'BOOKSHELF', 'Bookshelf', ['planks', 'planks', 'bookshelf'], { hard: 1.5, tool: 'axe', drop: 381 });
  def(178, 'COBWEB', 'Cobweb', 'cobweb', { shape: 1, hard: 4, tool: 'sword', drop: 273 });
  CC.DIRS.forEach(([dx, , dz], k) => {
    def(179 + k, k ? null : 'VINES', 'Vines', 'vines', { shape: 4, solid: false, hard: 0.2, box: edge(-dx, -dz, 1, 0, 16), support: [-dx, 0, -dz],
      base: 179, drop: 179, hidden: k > 0, icon: 'vines', leaf: false });
    CC.CLIMB[179 + k] = 1;
  });
  def(183, 'LILY_PAD', 'Lily Pad', 'lily_pad', { shape: 4, solid: true, hard: 0, box: [0, 0, 0, 16, 1, 16], icon: 'lily_pad' });
  def(184, 'DEAD_BUSH', 'Dead Bush', 'dead_bush', { shape: 1, hard: 0, drop: 256 });
  def(185, 'RED_SAND', 'Red Sand', 'red_sand', { hard: 0.5, tool: 'shovel', falls: true });
  [['TERRACOTTA', 'Terracotta', 'terracotta'], ['TERRACOTTA_ORANGE', 'Orange Terracotta', 'terracotta_orange'], ['TERRACOTTA_YELLOW', 'Yellow Terracotta', 'terracotta_yellow'],
    ['TERRACOTTA_RED', 'Red Terracotta', 'terracotta_red'], ['TERRACOTTA_BROWN', 'Brown Terracotta', 'terracotta_brown'], ['TERRACOTTA_WHITE', 'White Terracotta', 'terracotta_white'],
    ['TERRACOTTA_LIGHT_GRAY', 'Light Gray Terracotta', 'terracotta_light_gray']].forEach(([key, name, tex], i) => def(186 + i, key, name, tex, pick(1.25, 0)));
  // Two more kinds of tree: teak (jungles) and sunwood (savannas).
  def(193, 'TEAK_LOG', 'Teak Log', ['teak_log_top', 'teak_log_top', 'teak_log_side'], { hard: 2, tool: 'axe' });
  def(194, 'TEAK_LEAVES', 'Teak Leaves', 'teak_leaves', leaf);
  def(195, 'TEAK_SAPLING', 'Teak Sapling', 'sapling_teak', { shape: 1, hard: 0, crop: true });
  def(196, 'SUN_LOG', 'Sunwood Log', ['sun_log_top', 'sun_log_top', 'sun_log_side'], { hard: 2, tool: 'axe' });
  def(197, 'SUN_LEAVES', 'Sunwood Leaves', 'sun_leaves', leaf);
  def(198, 'SUN_SAPLING', 'Sunwood Sapling', 'sapling_sun', { shape: 1, hard: 0, crop: true });
  CC.CROP[195] = { kind: 'sapling', tree: 'teak', stage: 0, last: false, next: 0 };
  CC.CROP[198] = { kind: 'sapling', tree: 'sun', stage: 0, last: false, next: 0 };
  CC.CROP[176] = { kind: 'cane', stage: 0, last: false, next: 0 };
  // Nether wart: grows only on soul sand (in fortress gardens), slowly, without water.
  crop(199, 'NETHER_WART', 'Nether Wart', 'wart', 4);
  // The enchanting table (see enchant.js).
  def(203, 'ENCHANT_TABLE', 'Enchanting Table', ['enchant_top', 'obsidian', 'enchant_side'], pick(5, 0, { shape: 4, opaque: false, solid: true, box: [0, 0, 0, 16, 12, 16], interact: 'enchant', emit: 7 }));
  CC.MODEL[203] = 1;
  // Liquids: ids 11 (water) and 70 (lava) are sources. Flowing liquid has its own ids, one per
  // level: 204-210 water levels 1-7, 211 falling water; 212-218 lava levels 1-7, 219 falling lava.
  CC.FLUID = new Uint8Array(N);          // 1 water, 2 lava
  CC.FLUID_LEVEL = new Uint8Array(N);    // 0 source, 1-7 flowing (weaker), 8 falling
  CC.FLUID[11] = 1; CC.FLUID[70] = 2;
  for (let l = 1; l <= 8; l++) {
    def(203 + l, l === 1 ? 'WATER_FLOW' : null, 'Water', 'water', { shape: 2, blend: true, cullSelf: true, atten: 2, hard: Infinity, drop: 0, hidden: true });
    def(211 + l, l === 1 ? 'LAVA_FLOW' : null, 'Lava', 'lava', { shape: 2, cullSelf: true, emit: 15, hard: Infinity, drop: 0, hidden: true });
    CC.FLUID[203 + l] = 1; CC.FLUID[211 + l] = 2; CC.FLUID_LEVEL[203 + l] = CC.FLUID_LEVEL[211 + l] = l;
  }
  // An Ashbone Skull set down as a block (three on a T of soul sand summon The Blight).
  defFacing(220, 'SKULL', 'Ashbone Skull', 'ashbone_skull', 'ashbone_face', { shape: 4, opaque: false, solid: true, hard: 1, box: [4, 0, 4, 12, 8, 12], drop: 393, hidden: true, icon: 'ashbone_skull_item' });
  // ---------------------------------------------------------------- the End ---
  def(224, 'VOID_STONE', 'Void Stone', 'void_stone', pick(3, 0));
  def(225, 'VOID_BRICKS', 'Void Stone Bricks', 'void_bricks', pick(3, 0));
  def(226, 'VIOLITE', 'Violite Block', 'violite', pick(1.5, 0));
  def(227, 'VIOLITE_PILLAR', 'Violite Pillar', ['violite_pillar_top', 'violite_pillar_top', 'violite_pillar_side'], pick(1.5, 0));
  for (let k = 0; k < 4; k++) {
    def(228 + k, k ? null : 'VIOLITE_STAIRS', 'Violite Stairs', 'violite', pick(1.5, 0, { shape: 5, opaque: false, solid: true, atten: 15, base: 228, drop: 228, hidden: k > 0 }));
    CC.STAIRS[228 + k] = { mat: 226, facing: k }; CC.MODEL[228 + k] = 1;
  }
  for (let top = 0; top < 2; top++) {
    def(232 + top, top ? null : 'VIOLITE_SLAB', 'Violite Slab', 'violite', pick(1.5, 0, { shape: 4, opaque: false, atten: 15, solid: true,
      box: top ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16], base: 232, drop: 232, hidden: !!top }));
    CC.SLAB[232 + top] = { mat: 226, top, base: 232 }; CC.MODEL[232 + top] = 1;
  }
  def(234, 'GLOW_ROD', 'Glow Rod', 'glow_rod', { shape: 4, solid: false, hard: 0, emit: 14, box: [6, 0, 6, 10, 16, 10], icon: 'glow_rod' });
  // Spire plants (they grow on void stone; their fruit teleports you).
  def(235, 'SPIRE_STEM', 'Spire Stem', 'spire_stem', { shape: 6, opaque: false, solid: true, hard: 0.4, tool: 'axe', drop: 403 });
  def(236, 'SPIRE_FLOWER', 'Spire Flower', 'spire_flower', { hard: 0.4, tool: 'axe' });
  CC.CONNECT[235] = 5;
  // Void frames: the stronghold's portal ring. 237 + facing (empty), 241 + facing (with an eye).
  ['frame', 'frame_eye'].forEach((kind, e) => {
    for (let k = 0; k < 4; k++) {
      def(237 + e * 4 + k, k ? null : (e ? 'VOID_FRAME_EYE' : 'VOID_FRAME'), 'Void Frame', [e ? 'void_frame_eye' : 'void_frame_top', 'void_stone', 'void_frame_side'],
        { shape: 4, opaque: false, solid: true, hard: Infinity, emit: e ? 1 : 0, box: [0, 0, 0, 16, 13, 16], drop: 0, hidden: e > 0 || k > 0, base: 237 });
      CC.MODEL[237 + e * 4 + k] = 1;
    }
  });
  CC.frameInfo = id => ({ facing: (id - 237) & 3, eye: id >= 241 });
  def(245, 'VOID_PORTAL', 'Void Portal', 'void_portal', { shape: 4, solid: false, emit: 15, hard: Infinity, drop: 0, box: [0, 0, 0, 16, 12, 16], hidden: true, icon: 'void_portal' });
  def(246, 'GATEWAY', 'Gateway', 'gateway', { opaque: false, solid: false, emit: 15, hard: Infinity, drop: 0, hidden: true });
  CC.NOTARGET[245] = CC.NOTARGET[246] = 1;
  def(247, 'WYRM_EGG', 'Wyrm Egg', 'wyrm_egg', { shape: 4, opaque: false, solid: true, hard: 3, emit: 1, box: [2, 0, 2, 14, 15, 14], falls: true, interact: 'egg' });
  CC.MODEL[247] = 1;
  def(248, 'STONEBRICK_CRACKED', 'Cracked Stone Bricks', 'stonebrick_cracked', pick(1.5, 0));
  def(249, 'INFESTED_BRICK', 'Stone Bricks', 'stonebrick', { hard: 0.75, drop: 0, hidden: true });   // hides a Stonemite
  def(250, 'ELYTRA_STAND', 'Wing Stand', ['stand_top_elytra', 'planks', 'stand_side'], { shape: 4, opaque: false, solid: true, hard: 2, tool: 'axe', box: [1, 0, 1, 15, 12, 15], interact: 'stand', drop: 251, hidden: true });
  def(251, 'STAND', 'Wing Stand', ['stand_side', 'planks', 'stand_side'], { shape: 4, opaque: false, solid: true, hard: 2, tool: 'axe', box: [1, 0, 1, 15, 12, 15], interact: 'stand' });
  CC.MODEL[250] = CC.MODEL[251] = 1;
  def(252, 'SHELL_BOX', 'Shell Box', 'shell_box', { hard: 2, tool: 'pickaxe', interact: 'chest', drop: 0 });

  CC.LOGS = new Uint8Array(N);     // tree trunks (leaves stay alive near them)
  for (const id of [7, 22, 193, 196]) CC.LOGS[id] = 1;
  CC.SAPLING_OF = { 8: 73, 23: 74, 24: 75, 194: 195, 197: 198 };    // leaves -> the sapling they drop
  for (const id of [118, 119, 120, 121, 142, 143, 156, 158, 159, 160, 161, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 179, 180, 181, 182, 183, 184, 193, 194, 195, 196, 197, 198]) CC.FLAMMABLE[id] = 1;

  for (const id of [7, 8, 9, 22, 23, 24, 25, 26, 27, 28, 31, 32, 33, 34, 35, 36, 37, 38, 52, 56, 72, 73, 74, 75]) CC.FLAMMABLE[id] = 1;   // wood, leaves, plants, cloth, hay, TNT
  for (let id = 48; id < 52; id++) CC.FLAMMABLE[id] = 1;                                   // chests
  for (let id = 76; id < 80; id++) CC.FLAMMABLE[id] = 1;                                   // ladders
  for (let id = 84; id < 108; id++) CC.FLAMMABLE[id] = 1;                                  // doors and beds
})();
