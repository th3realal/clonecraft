'use strict';
// The block registry. To add a block: paint its tile(s) in textures.js, then add
// one def(...) line here with a NEW id (never reuse ids - saved worlds store them).
(function () {
  const N = 256;
  CC.B = {};                             // KEY -> id, e.g. CC.B.STONE
  CC.blockNames = [];
  CC.OPAQUE = new Uint8Array(N);         // hides the faces behind it and stops light
  CC.SOLID = new Uint8Array(N);          // the player collides with it
  CC.ATTEN = new Uint8Array(N);          // extra light lost passing through
  CC.EMIT = new Uint8Array(N);           // light given off (0-15)
  CC.SHAPE = new Uint8Array(N);          // 0 cube, 1 crossed plant, 2 liquid
  CC.BLEND = new Uint8Array(N);          // drawn in the see-through pass
  CC.CULLSELF = new Uint8Array(N);       // hide faces between two of the same block
  CC.FALLS = new Uint8Array(N);          // drops when nothing is underneath
  CC.REPLACEABLE = new Uint8Array(N);    // can be built over (air, water, plants)
  CC.LEAF = new Uint8Array(N);           // tree foliage (drawn solid when Fancy Leaves is off)
  CC.TEX_TOP = new Uint8Array(N);
  CC.TEX_BOT = new Uint8Array(N);
  CC.TEX_SIDE = new Uint8Array(N);
  CC.HARD = new Float32Array(N);         // seconds to break in survival
  CC.DROP = new Uint8Array(N);           // item received when broken (0 = nothing)
  CC.PALETTE = [];                       // order shown in the creative inventory

  function def(id, key, name, tex, o) {
    o = o || {};
    const t = typeof tex === 'string' ? [tex, tex, tex] : tex;
    for (const n of t) if (CC.TILE[n] === undefined) throw new Error('Unknown tile: ' + n);
    CC.B[key] = id;
    CC.blockNames[id] = name;
    CC.TEX_TOP[id] = CC.TILE[t[0]];
    CC.TEX_BOT[id] = CC.TILE[t[1]];
    CC.TEX_SIDE[id] = CC.TILE[t[2]];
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
    CC.REPLACEABLE[id] = +(o.shape === 1 || o.shape === 2);
    CC.HARD[id] = o.hard !== undefined ? o.hard : 1;
    CC.DROP[id] = o.drop !== undefined ? o.drop : id;
    CC.PALETTE.push(id);
  }

  CC.B.AIR = 0;
  CC.blockNames[0] = 'Air';
  CC.REPLACEABLE[0] = 1;

  const plant = { shape: 1, hard: 0.05 };
  const leaf = { opaque: false, atten: 1, hard: 0.25, leaf: true };

  def(1, 'GRASS', 'Grass', ['grass_top', 'dirt', 'grass_side'], { hard: 0.6, drop: 2 });
  def(2, 'DIRT', 'Dirt', 'dirt', { hard: 0.5 });
  def(3, 'STONE', 'Stone', 'stone', { hard: 1.6, drop: 4 });
  def(4, 'COBBLE', 'Cobblestone', 'cobble', { hard: 1.8 });
  def(5, 'SAND', 'Sand', 'sand', { hard: 0.5, falls: true });
  def(6, 'GRAVEL', 'Gravel', 'gravel', { hard: 0.6, falls: true });
  def(7, 'LOG', 'Oak Log', ['log_top', 'log_top', 'log_side'], { hard: 1.2 });
  def(8, 'LEAVES', 'Oak Leaves', 'leaves', leaf);
  def(9, 'PLANKS', 'Planks', 'planks', { hard: 1.2 });
  def(10, 'GLASS', 'Glass', 'glass', { opaque: false, cullSelf: true, hard: 0.3 });
  def(11, 'WATER', 'Water', 'water', { shape: 2, blend: true, cullSelf: true, atten: 2, hard: Infinity, drop: 0 });
  def(12, 'BEDROCK', 'Bedrock', 'bedrock', { hard: Infinity });
  def(13, 'COAL_ORE', 'Coal Ore', 'ore_coal', { hard: 2.0 });
  def(14, 'IRON_ORE', 'Iron Ore', 'ore_iron', { hard: 2.2 });
  def(15, 'GOLD_ORE', 'Gold Ore', 'ore_gold', { hard: 2.2 });
  def(16, 'CRYSTAL_ORE', 'Crystal Ore', 'ore_crystal', { hard: 2.6, emit: 4 });
  def(17, 'BRICK', 'Bricks', 'brick', { hard: 1.8 });
  def(18, 'SNOW', 'Snow', 'snow', { hard: 0.4 });
  def(19, 'ICE', 'Ice', 'ice', { opaque: false, blend: true, cullSelf: true, atten: 1, hard: 0.5 });
  def(20, 'SANDSTONE', 'Sandstone', ['sandstone_top', 'sandstone_top', 'sandstone_side'], { hard: 1.2 });
  def(21, 'LAMP', 'Lamp', 'lamp', { emit: 15, hard: 0.4 });
  def(22, 'PALE_LOG', 'Pale Log', ['pale_log_top', 'pale_log_top', 'pale_log_side'], { hard: 1.2 });
  def(23, 'PALE_LEAVES', 'Pale Leaves', 'pale_leaves', leaf);
  def(24, 'PINE_LEAVES', 'Pine Needles', 'pine_leaves', leaf);
  def(25, 'CACTUS', 'Cactus', ['cactus_top', 'cactus_top', 'cactus_side'], { hard: 0.5 });
  def(26, 'FLOWER_RED', 'Red Flower', 'flower_red', plant);
  def(27, 'FLOWER_YELLOW', 'Yellow Flower', 'flower_yellow', plant);
  def(28, 'TALLGRASS', 'Tall Grass', 'tallgrass', { shape: 1, hard: 0.05, drop: 0 });
  def(29, 'CLAY', 'Clay', 'clay', { hard: 0.6 });
  def(30, 'STONEBRICK', 'Stone Bricks', 'stonebrick', { hard: 1.8 });
  def(31, 'CLOTH_WHITE', 'White Cloth', 'cloth_white', { hard: 0.6 });
  def(32, 'CLOTH_RED', 'Red Cloth', 'cloth_red', { hard: 0.6 });
  def(33, 'CLOTH_ORANGE', 'Orange Cloth', 'cloth_orange', { hard: 0.6 });
  def(34, 'CLOTH_YELLOW', 'Yellow Cloth', 'cloth_yellow', { hard: 0.6 });
  def(35, 'CLOTH_GREEN', 'Green Cloth', 'cloth_green', { hard: 0.6 });
  def(36, 'CLOTH_BLUE', 'Blue Cloth', 'cloth_blue', { hard: 0.6 });
  def(37, 'CLOTH_PURPLE', 'Purple Cloth', 'cloth_purple', { hard: 0.6 });
  def(38, 'CLOTH_BLACK', 'Black Cloth', 'cloth_black', { hard: 0.6 });
  def(39, 'MOSSY', 'Mossy Cobblestone', 'mossy', { hard: 1.8 });

  const B = CC.B;
  // Survival crafting: click a recipe in the inventory to turn inputs into outputs.
  CC.RECIPES = [
    { out: [B.PLANKS, 4], in: [[B.LOG, 1]] },
    { out: [B.PLANKS, 4], in: [[B.PALE_LOG, 1]] },
    { out: [B.STONE, 1], in: [[B.COBBLE, 1]] },
    { out: [B.STONEBRICK, 4], in: [[B.STONE, 4]] },
    { out: [B.MOSSY, 1], in: [[B.COBBLE, 1], [B.LEAVES, 1]] },
    { out: [B.GLASS, 1], in: [[B.SAND, 1]] },
    { out: [B.SANDSTONE, 1], in: [[B.SAND, 2]] },
    { out: [B.BRICK, 2], in: [[B.CLAY, 2]] },
    { out: [B.LAMP, 4], in: [[B.COAL_ORE, 1], [B.PLANKS, 1]] },
    { out: [B.LAMP, 2], in: [[B.CRYSTAL_ORE, 1]] },
    { out: [B.CLOTH_WHITE, 1], in: [[B.LEAVES, 2]] },
    { out: [B.CLOTH_RED, 1], in: [[B.CLOTH_WHITE, 1], [B.FLOWER_RED, 1]] },
    { out: [B.CLOTH_YELLOW, 1], in: [[B.CLOTH_WHITE, 1], [B.FLOWER_YELLOW, 1]] },
    { out: [B.CLOTH_ORANGE, 2], in: [[B.CLOTH_RED, 1], [B.CLOTH_YELLOW, 1]] },
    { out: [B.CLOTH_GREEN, 1], in: [[B.CLOTH_WHITE, 1], [B.CACTUS, 1]] },
    { out: [B.CLOTH_BLUE, 1], in: [[B.CLOTH_WHITE, 1], [B.ICE, 1]] },
    { out: [B.CLOTH_PURPLE, 2], in: [[B.CLOTH_RED, 1], [B.CLOTH_BLUE, 1]] },
    { out: [B.CLOTH_BLACK, 1], in: [[B.CLOTH_WHITE, 1], [B.COAL_ORE, 1]] },
  ];
})();
