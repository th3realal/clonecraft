'use strict';
// World storage and terrain generation. The world is an endless grid of 16x128x16
// chunks. Terrain comes entirely from the seed, so only the player's edits are saved.
(function () {
  const B = CC.B, SEA = CC.SEA, H = CC.HEIGHT;
  const BIOME = { PLAINS: 0, FOREST: 1, DESERT: 2, SNOW: 3, JUNGLE: 5, SWAMP: 6, SAVANNA: 7, BADLANDS: 8 };   // 4 is the Nether
  CC.BIOME = BIOME;
  CC.BIOME_NAMES = ['Plains', 'Forest', 'Desert', 'Tundra', 'Nether', 'Jungle', 'Swamp', 'Savanna', 'Badlands'];
  // Badlands cliffs show stripes of coloured terracotta, the same at every height in the world.
  const BANDS = [];
  {
    const r = CC.rng(4242), pick = [B.TERRACOTTA, B.TERRACOTTA, B.TERRACOTTA_ORANGE, B.TERRACOTTA, B.TERRACOTTA_YELLOW, B.TERRACOTTA_BROWN, B.TERRACOTTA_WHITE,
      B.TERRACOTTA, B.TERRACOTTA_RED, B.TERRACOTTA_LIGHT_GRAY, B.TERRACOTTA_ORANGE, B.TERRACOTTA];
    for (let y = 0; y < H; y++) BANDS.push(pick[(r() * pick.length) | 0]);
  }

  CC.chunkKey = (cx, cz) => (cx + 32768) * 65536 + (cz + 32768);

  CC.Chunk = class {
    constructor(cx, cz) {
      this.cx = cx; this.cz = cz;
      this.blocks = new Uint8Array(16 * 16 * H);   // index = (y*16 + z)*16 + x
      this.maxY = 0;       // highest layer that may contain blocks
      this.dirty = true;   // needs its mesh (re)built
      this.mesh = null;
    }
  };

  // Build one tree (or cactus) standing on the block at (x, h, z). put(x, y, z, id, soft)
  // places a block; soft = only into air. r2 (0..1) varies the height and shape.
  // Used by world generation and by saplings growing.
  CC.buildTree = function (put, x, h, z, kind, r2) {
    // Vines hang down the side of a block, facing away from it (k: 0 -z, 1 +z, 2 +x, 3 -x).
    const vine = (vx, vy, vz, k, len) => { for (let n = 0; n < len; n++) put(vx, vy - n, vz, B.VINES + k, true); };
    if (kind === 'teak') {
      const th = 9 + ((r2 * 7) | 0), top = h + th;
      for (let dy = -2; dy <= 1; dy++) {
        const rad = dy === 1 ? 1.6 : dy === 0 ? 3.2 : dy === -1 ? 3.6 : 2.4;
        for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (dx * dx + dz * dz <= rad * rad) put(x + dx, top + dy, z + dz, B.TEAK_LEAVES, true);
      }
      for (let k = 1; k <= th; k++) put(x, h + k, z, B.TEAK_LOG);
      // Vines down the trunk and from the edge of the canopy.
      CC.DIRS.forEach(([dx, , dz], k) => {
        if ((r2 * 10 + k) % 3 < 2) vine(x + dx, top - 3, z + dz, k, 2 + ((r2 * 5 + k) | 0) % 4);
        vine(x + dx * 4, top - 2, z + dz * 4, k, 1 + ((r2 * 7 + k * 3) | 0) % 4);
      });
    } else if (kind === 'bush') {
      put(x, h + 1, z, B.TEAK_LOG);
      for (let dy = 0; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        if (dx * dx + dz * dz + dy * dy * 1.5 <= 4.2) put(x + dx, h + 1 + dy, z + dz, B.TEAK_LEAVES, true);
      }
    } else if (kind === 'swamp') {
      const th = 4 + ((r2 * 3) | 0), cy = h + th;
      for (let dy = -1; dy <= 1; dy++) for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        if (dx * dx + dz * dz <= (dy === 1 ? 3 : 10.5)) put(x + dx, cy + dy, z + dz, B.LEAVES, true);
      }
      for (let k = 1; k <= th; k++) put(x, h + k, z, B.LOG);
      CC.DIRS.forEach(([dx, , dz], k) => vine(x + dx * 4, cy, z + dz * 4, k, 2 + ((r2 * 9 + k * 5) | 0) % 4));
    } else if (kind === 'sun') {
      // A short trunk that leans one way, under a wide, flat crown.
      const lean = CC.DIRS[(r2 * 4) | 0], low = 2 + ((r2 * 2) | 0);
      let tx = x, tz = z, ty = h;
      for (let k = 1; k <= low; k++) put(tx, ++ty, tz, B.SUN_LOG);
      for (let k = 0; k < 3; k++) { tx += lean[0]; tz += lean[2]; put(tx, ++ty, tz, B.SUN_LOG); }
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        if (Math.abs(dx) + Math.abs(dz) <= 5) put(tx + dx, ty + 1, tz + dz, B.SUN_LEAVES, true);
        if (Math.abs(dx) + Math.abs(dz) <= 2) put(tx + dx, ty + 2, tz + dz, B.SUN_LEAVES, true);
      }
    } else if (kind === 'cactus') {
      for (let k = 1; k <= 1 + ((r2 * 3) | 0); k++) put(x, h + k, z, B.CACTUS);
    } else if (kind === 'pine') {
      const th = 7 + ((r2 * 3) | 0), tip = h + th + 1;
      for (let y = h + 3; y <= tip; y++) {
        const k = tip - y, rad = k === 0 ? 0 : (k % 2 ? 1 : 2);
        for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
          if (Math.abs(dx) + Math.abs(dz) <= (rad === 2 ? 3 : 1)) put(x + dx, y, z + dz, B.PINE_LEAVES, true);
        }
      }
      for (let k = 1; k <= th; k++) put(x, h + k, z, B.LOG);
    } else if (kind === 'pale') {
      const th = 6 + ((r2 * 3) | 0), cy = h + th - 1;
      for (let dy = -3; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        if (dx * dx + dz * dz + dy * dy * 0.7 <= 4.6) put(x + dx, cy + dy, z + dz, B.PALE_LEAVES, true);
      }
      for (let k = 1; k <= th; k++) put(x, h + k, z, B.PALE_LOG);
    } else {
      const th = 4 + ((r2 * 3) | 0), cy = h + th, rr = 5.5 + r2 * 2.5;
      for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        if (dx * dx + dz * dz + dy * dy * 1.6 <= rr) put(x + dx, cy + dy, z + dz, B.LEAVES, true);
      }
      for (let k = 1; k <= th; k++) put(x, h + k, z, B.LOG);
    }
  };

  // ----------------------------------------------------------- generator ---
  CC.Generator = class {
    constructor(seed) {
      this.seed = seed;
      this.nCont = CC.makeNoise(seed + 11);    // continents: land vs ocean
      this.nMount = CC.makeNoise(seed + 23);   // where mountains rise
      this.nDetail = CC.makeNoise(seed + 37);  // small hills
      this.nTemp = CC.makeNoise(seed + 41);
      this.nWet = CC.makeNoise(seed + 53);
      this.nCaveA = CC.makeNoise(seed + 67);
      this.nCaveB = CC.makeNoise(seed + 79);
      this.nMesa = CC.makeNoise(seed + 91);   // badland mesas
      this.biome = 0;                          // biome of the last column() call
      this.hs = new Int16Array(400);
      this.bs = new Uint8Array(400);
    }

    // Ground height of a world column. Also sets this.biome.
    column(wx, wz) {
      const c = this.nCont.fbm2(wx / 380, wz / 380, 4);
      const m = this.nMount.fbm2(wx / 230 + 100, wz / 230, 3);
      const d = this.nDetail.fbm2(wx / 48, wz / 48, 4);
      let h = SEA + 5 + c * 44 + d * 5;
      const mm = CC.smooth(0.06, 0.4, m) * CC.smooth(-0.04, 0.12, c);
      h += mm * mm * (50 + d * 16);
      const t = this.nTemp.fbm2(wx / 520, wz / 520, 2);
      const w = this.nWet.fbm2(wx / 420 + 300, wz / 420, 2);
      if (t < -0.18) this.biome = BIOME.SNOW;
      else if (t > 0.16) this.biome = w < -0.12 ? BIOME.BADLANDS : w < 0.06 ? BIOME.DESERT : w < 0.2 ? BIOME.SAVANNA : BIOME.JUNGLE;
      else this.biome = w > 0.2 ? BIOME.SWAMP : w > 0.04 ? BIOME.FOREST : BIOME.PLAINS;
      // Swamps lie flat at the waterline; badlands rise into stepped mesas. Both fade in at their edges.
      const swamp = CC.smooth(0.17, 0.25, w) * CC.smooth(-0.22, -0.14, t) * (1 - CC.smooth(0.12, 0.2, t));
      if (swamp > 0 && h > SEA - 8 && h < SEA + 20) h += (SEA + d * 1.6 - 0.4 - h) * swamp;
      const bad = CC.smooth(0.12, 0.2, t) * (1 - CC.smooth(-0.16, -0.08, w));
      if (bad > 0 && h > SEA + 1) {
        const mesa = CC.smooth(0.02, 0.16, this.nMesa.fbm2(wx / 90, wz / 90, 2));
        h += bad * mesa * 24;
        h += (Math.floor(h / 6) * 6 - h) * bad * mesa;
      }
      return Math.max(4, Math.min(H - 8, Math.round(h)));
    }

    isCave(wx, y, wz) {
      if (y < 3) return false;
      const a = this.nCaveA.n3(wx / 36, y / 22, wz / 36);
      const b = this.nCaveB.n3(wx / 36, y / 22, wz / 36);
      if (a * a + b * b < 0.011) return true;                                   // winding tunnels
      return y < 40 && this.nCaveA.n3(wx / 70 + 50, y / 38, wz / 70) > 0.44 + y * 0.004;  // deep caverns
    }

    generate(chunk) {
      const b = chunk.blocks, ox = chunk.cx * 16, oz = chunk.cz * 16, seed = this.seed;
      const hs = this.hs, bs = this.bs;
      // Heights for the chunk plus a 2-block border, so trees can cross chunk edges.
      for (let lz = -2; lz < 18; lz++) {
        for (let lx = -2; lx < 18; lx++) {
          const i = (lz + 2) * 20 + lx + 2;
          hs[i] = this.column(ox + lx, oz + lz);
          bs[i] = this.biome;
        }
      }

      for (let z = 0; z < 16; z++) {
        for (let x = 0; x < 16; x++) {
          const wx = ox + x, wz = oz + z;
          const h = hs[(z + 2) * 20 + x + 2], biome = bs[(z + 2) * 20 + x + 2];
          const jitter = (CC.hash2(wx, wz, seed + 3) - 0.5) * 5;
          let top, fill;
          if (h + jitter > 104) { top = B.SNOW; fill = B.STONE; }
          else if (h + jitter > 90) { top = fill = B.STONE; }
          else if (biome === BIOME.SWAMP && h >= SEA - 3) { top = h < SEA ? (CC.hash2(wx, wz, seed + 17) < 0.3 ? B.CLAY : B.DIRT) : B.GRASS; fill = B.DIRT; }   // marshy, with shallow pools
          else if (h <= SEA + 1) {
            top = fill = h < SEA - 9 ? B.GRAVEL : B.SAND;
            if (h < SEA - 2 && CC.hash2(wx >> 3, wz >> 3, seed + 4) < 0.12) top = fill = B.CLAY;
          }
          else if (biome === BIOME.DESERT) { top = fill = B.SAND; }
          else if (biome === BIOME.BADLANDS) { top = fill = B.RED_SAND; }
          else if (biome === BIOME.SNOW) { top = B.SNOW; fill = B.DIRT; }
          else { top = B.GRASS; fill = B.DIRT; }

          const protectSeabed = h <= SEA + 2;
          for (let y = 0; y <= Math.max(h, SEA); y++) {
            let id;
            if (y === 0 || (y < 3 && CC.hash2(wx * 3 + y, wz, seed) < 0.5)) id = B.BEDROCK;
            else if (y > h) id = (y === SEA && biome === BIOME.SNOW) ? B.ICE : B.WATER;
            else if (y === h) id = top;
            else if (biome === BIOME.BADLANDS && fill === B.RED_SAND) id = y > h - 2 ? B.RED_SAND : y > h - 26 ? BANDS[y] : B.STONE;
            else if (y > h - 4) id = fill;
            else if (y > h - 8 && fill === B.SAND) id = B.SANDSTONE;
            else id = B.STONE;
            if (id !== B.BEDROCK && y <= h && !(protectSeabed && y > h - 6) && this.isCave(wx, y, wz)) id = y <= 10 ? B.LAVA : B.AIR;
            b[(y * 16 + z) * 16 + x] = id;
          }
        }
      }

      this.ores(chunk);
      this.plants(chunk);
      CC.Villages.build(this, chunk);
      CC.Structures.build(this, chunk);
      CC.Strongholds.build(this, chunk);
    }

    ores(chunk) {
      const b = chunk.blocks;
      const r = CC.rng(CC.hashString(chunk.cx + ',' + chunk.cz) ^ this.seed);
      const vein = (id, count, size, maxY, minY) => {
        for (let n = 0; n < count; n++) {
          let x = r() * 16, y = (minY || 4) + r() * (maxY - (minY || 4)), z = r() * 16;
          for (let k = 0; k < size; k++) {
            const xi = x | 0, yi = y | 0, zi = z | 0;
            if (xi >= 0 && xi < 16 && zi >= 0 && zi < 16 && yi > 0 && yi < H) {
              const i = (yi * 16 + zi) * 16 + xi;
              if (b[i] === B.STONE) b[i] = id;
            }
            x += r() * 2 - 1; y += r() * 2 - 1; z += r() * 2 - 1;
          }
        }
      };
      vein(B.COAL_ORE, 14, 9, 95);
      vein(B.IRON_ORE, 10, 7, 60);
      vein(B.GOLD_ORE, 3, 6, 30);
      vein(B.CRYSTAL_ORE, 2, 5, 16);
      vein(B.AMBER_ORE, 3, 3, 120, 72);              // amber only shows up high in the mountains
    }

    plants(chunk) {
      const b = chunk.blocks, ox = chunk.cx * 16, oz = chunk.cz * 16, seed = this.seed;
      const put = (x, y, z, id, soft) => {
        if (x < 0 || x > 15 || z < 0 || z > 15 || y < 1 || y >= H) return;
        const i = (y * 16 + z) * 16 + x;
        if (b[i] === B.AIR || (!soft && !CC.OPAQUE[b[i]])) b[i] = id;
      };
      // Trees up to 6 blocks away can reach into this chunk. Columns beyond the cached 2-block border
      // are only worked out when the dice say a tree might stand there.
      for (let lz = -6; lz < 22; lz++) {
        for (let lx = -6; lx < 22; lx++) {
          let h, biome;
          if (lx >= -2 && lx < 18 && lz >= -2 && lz < 18) { h = this.hs[(lz + 2) * 20 + lx + 2]; biome = this.bs[(lz + 2) * 20 + lx + 2]; }
          else { if (CC.hash2(ox + lx, oz + lz, seed + 5) >= 0.085) continue; h = this.column(ox + lx, oz + lz); biome = this.biome; }
          const inChunk = lx >= 0 && lx < 16 && lz >= 0 && lz < 16;
          if (inChunk && h < SEA && biome === BIOME.SWAMP && CC.hash2(ox + lx, oz + lz, seed + 13) < 0.05) put(lx, SEA + 1, lz, B.LILY_PAD, true);
          // Sugar cane on the shore, beside water.
          if (inChunk && (h === SEA || h === SEA + 1) && biome !== BIOME.SNOW && CC.hash2(ox + lx, oz + lz, seed + 15) < 0.12) {
            const wet = this.hs[(lz + 2) * 20 + lx + 3] < SEA || this.hs[(lz + 2) * 20 + lx + 1] < SEA || this.hs[(lz + 3) * 20 + lx + 2] < SEA || this.hs[(lz + 1) * 20 + lx + 2] < SEA;
            if (wet && b[(h * 16 + lz) * 16 + lx] !== B.WATER) for (let k = 1; k <= 1 + ((CC.hash2(ox + lx, oz + lz, seed + 16) * 3) | 0); k++) put(lx, h + k, lz, B.SUGAR_CANE, true);
          }
          if (h <= SEA + 1 || h > 86) continue;
          if (CC.Villages.inside(this, ox + lx, oz + lz)) continue;   // villages keep their ground clear
          const wx = ox + lx, wz = oz + lz;
          const r = CC.hash2(wx, wz, seed + 5);
          const density = biome === BIOME.FOREST ? 0.034 : biome === BIOME.JUNGLE ? 0.085 : biome === BIOME.SWAMP ? 0.014 : biome === BIOME.SAVANNA ? 0.006 :
            biome === BIOME.SNOW ? 0.012 : biome === BIOME.DESERT || biome === BIOME.BADLANDS ? 0.004 : 0.003;
          const inside = lx >= 0 && lx < 16 && lz >= 0 && lz < 16;
          if (r < density) {
            if (this.isCave(wx, h, wz)) continue;            // the ground here was carved away
            const r2 = CC.hash2(wx, wz, seed + 7);
            const r6 = CC.hash2(wx, wz, seed + 6);
            const kind = biome === BIOME.DESERT || biome === BIOME.BADLANDS ? 'cactus' : biome === BIOME.SNOW ? 'pine' : biome === BIOME.JUNGLE ? (r6 < 0.4 ? 'bush' : 'teak') :
              biome === BIOME.SWAMP ? 'swamp' : biome === BIOME.SAVANNA ? (r6 < 0.75 ? 'sun' : 'oak') : biome === BIOME.FOREST && r6 < 0.25 ? 'pale' : 'oak';
            if (kind === 'cactus' && b[(h * 16 + Math.max(0, Math.min(15, lz))) * 16 + Math.max(0, Math.min(15, lx))] === B.TERRACOTTA) continue;
            CC.buildTree(put, lx, h, lz, kind, r2);
          } else if (inside && b[(h * 16 + lz) * 16 + lx] === B.GRASS) {
            const r3 = CC.hash2(wx, wz, seed + 9);
            const grassy = biome === BIOME.JUNGLE ? 0.32 : biome === BIOME.SAVANNA ? 0.28 : 0.1;
            if (r3 < grassy) put(lx, h + 1, lz, B.TALLGRASS, true);
            else if (biome === BIOME.SWAMP) { if (r3 < grassy + 0.02) put(lx, h + 1, lz, B.FLOWER_BLUE, true); }
            else if (r3 < grassy + 0.013) put(lx, h + 1, lz, B.FLOWER_RED, true);
            else if (r3 < grassy + 0.026) put(lx, h + 1, lz, B.FLOWER_YELLOW, true);
            else if (r3 < grassy + 0.032) put(lx, h + 1, lz, B.FLOWER_WHITE, true);
            else if (r3 < grassy + 0.037 && biome === BIOME.PLAINS) put(lx, h + 1, lz, B.FLOWER_PINK, true);
          } else if (inside && (b[(h * 16 + lz) * 16 + lx] === B.SAND || b[(h * 16 + lz) * 16 + lx] === B.RED_SAND) && (biome === BIOME.DESERT || biome === BIOME.BADLANDS)) {
            if (CC.hash2(wx, wz, seed + 9) < (biome === BIOME.BADLANDS ? 0.02 : 0.008)) put(lx, h + 1, lz, B.DEAD_BUSH, true);
          }
        }
      }
    }
  };

  // --------------------------------------------------------------- world ---
  CC.World = class {
    // edits: Map(chunkKey -> Map(blockIndex -> id)) - every change the player made.
    // kind: 'overworld' (default), 'nether' or 'end'
    constructor(seed, edits, kind) {
      this.seed = seed;
      this.kind = kind || 'overworld';
      this.gen = this.kind === 'nether' ? new CC.NetherGenerator(seed) : this.kind === 'end' ? new CC.EndGenerator(seed) : new CC.Generator(seed);
      this.chunks = new Map();
      this.edits = edits || new Map();
      this.crops = new Map();  // "x,y,z" -> [x, y, z] for every crop block in loaded chunks (they grow over time)
      this.fires = new Map();     // "x,y,z" -> [x, y, z] fire blocks (they burn out or spread)
      this.spawners = new Map();  // "x,y,z" -> [x, y, z] mob spawners
      this.loot = new Map();      // "x,y,z" -> loot table, for chests in dungeons, temples and mineshafts (filled when first opened)
      this.spawnerTypes = new Map();   // "x,y,z" -> the mob a structure's spawner makes (otherwise it's chosen by place)
      this.spawnQueue = [];        // [type, x, y, z, key]: mobs a structure was built with, added when their chunk loads
      this.queued = new Set();     // keys already waiting in spawnQueue (a chunk that reloads doesn't add them twice)
      this.spawned = new Set();    // keys of those that have already been added (saved, so they don't come back)
      this.dirtyEdits = new Set();   // chunk keys whose edits changed since the last save
      this.urgent = [];        // chunks to re-mesh right away after an edit
      this.changed = false;    // something needs saving
      this.offsets = [];
      this.offsetsR = -1;
      this.frame = 0;
    }

    // Blocks that do things over time (crops, fire, spawners) are kept in lists so they can be ticked.
    track(x, y, z, id) {
      const list = CC.CROP[id] ? this.crops : id === CC.B.FIRE ? this.fires : id === CC.B.SPAWNER ? this.spawners : null;
      if (list) list.set(x + ',' + y + ',' + z, [x, y, z]);
    }

    chunk(cx, cz) { return this.chunks.get(CC.chunkKey(cx, cz)); }

    get(x, y, z) {
      if (y < 0 || y >= H) return 0;
      const c = this.chunks.get(CC.chunkKey(x >> 4, z >> 4));
      return c ? c.blocks[(y * 16 + (z & 15)) * 16 + (x & 15)] : 0;
    }

    set(x, y, z, id) {
      if (y < 0 || y >= H) return;
      const cx = x >> 4, cz = z >> 4, key = CC.chunkKey(cx, cz);
      const c = this.chunks.get(key);
      if (!c) return;
      const lx = x & 15, lz = z & 15, i = (y * 16 + lz) * 16 + lx;
      if (c.blocks[i] === id) return;
      this.track(x, y, z, id);
      c.blocks[i] = id;
      if (y > c.maxY) c.maxY = y;
      let e = this.edits.get(key);
      if (!e) this.edits.set(key, e = new Map());
      e.set(i, id);
      this.dirtyEdits.add(key);
      this.changed = true;
      // Light can travel 15 blocks, so every neighbour may need a new mesh.
      // Chunks touching the edited block are redone immediately.
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const n = this.chunk(cx + dx, cz + dz);
          if (!n) continue;
          n.dirty = true;
          const nearX = dx === 0 || (dx < 0 ? lx === 0 : lx === 15);
          const nearZ = dz === 0 || (dz < 0 ? lz === 0 : lz === 15);
          if (nearX && nearZ && !this.urgent.includes(n)) this.urgent.push(n);
        }
      }
    }

    generateChunk(cx, cz) {
      const c = new CC.Chunk(cx, cz);
      this.gen.generate(c);
      const e = this.edits.get(CC.chunkKey(cx, cz));
      if (e) for (const [i, id] of e) { c.blocks[i] = id; if (CC.CROP[id] || id === CC.B.FIRE || id === CC.B.SPAWNER) (c.crops || (c.crops = [])).push(i); }
      const at = i => (cx * 16 + (i & 15)) + ',' + (i >> 8) + ',' + (cz * 16 + ((i >> 4) & 15));
      for (const [i, type] of c.spawnerTypes || []) this.spawnerTypes.set(at(i), type);
      for (const [type, x, y, z] of c.spawns || []) { const k = type + '@' + x + ',' + y + ',' + z; if (!this.spawned.has(k) && !this.queued.has(k)) { this.queued.add(k); this.spawnQueue.push([type, x, y, z, k]); } }
      for (const [i, table] of c.loot || []) this.loot.set((cx * 16 + (i & 15)) + ',' + (i >> 8) + ',' + (cz * 16 + ((i >> 4) & 15)), table);
      for (const i of c.crops || []) {
        const x = cx * 16 + (i & 15), y = i >> 8, z = cz * 16 + ((i >> 4) & 15);
        this.track(x, y, z, c.blocks[i]);
      }
      let y = H - 1;
      scan: for (; y > 0; y--) {
        for (let i = y * 256, end = i + 256; i < end; i++) if (c.blocks[i]) break scan;
      }
      c.maxY = y;
      this.chunks.set(CC.chunkKey(cx, cz), c);
      return c;
    }

    ready(c) {   // a chunk can be meshed once all 8 neighbours exist
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!this.chunk(c.cx + dx, c.cz + dz)) return false;
      }
      return true;
    }

    // Highest solid block in a column (for spawning).
    surface(x, z) {
      for (let y = H - 1; y > 0; y--) if (CC.SOLID[this.get(x, y, z)]) return y;
      return 0;
    }

    // Load, mesh and unload chunks around the player. Called every frame with a
    // time budget so the game never freezes while terrain streams in.
    update(px, pz, radius, mesher, renderer, budgetMs) {
      const t0 = performance.now();
      const pcx = Math.floor(px / 16), pcz = Math.floor(pz / 16);
      if (this.offsetsR !== radius) {
        this.offsetsR = radius;
        this.offsets = [];
        const g = radius + 2;
        for (let dz = -g; dz <= g; dz++) for (let dx = -g; dx <= g; dx++) {
          const d2 = dx * dx + dz * dz;
          if (d2 <= (radius + 2) * (radius + 2)) this.offsets.push({ dx, dz, d2 });
        }
        this.offsets.sort((a, b) => a.d2 - b.d2);
      }
      // Edited chunks are rebuilt first, nearest the player first, but only a few per frame:
      // a big explosion touches many chunks and rebuilding them all at once would freeze a frame.
      if (this.urgent.length > 1) {
        const d = c => Math.abs(c.cx - pcx) + Math.abs(c.cz - pcz);
        this.urgent.sort((a, b) => d(a) - d(b));
      }
      let rebuilt = 0;
      while (this.urgent.length && rebuilt < 3) {
        const c = this.urgent.shift();
        if (c.dirty && this.ready(c) && this.chunks.get(CC.chunkKey(c.cx, c.cz)) === c) { mesher.build(this, c, renderer); rebuilt++; }
      }

      const meshR2 = (radius + 0.5) * (radius + 0.5);
      let pending = 0;
      for (const o of this.offsets) {
        const cx = pcx + o.dx, cz = pcz + o.dz;
        let c = this.chunk(cx, cz);
        const needsMesh = c && c.dirty && o.d2 <= meshR2;
        if (c && !needsMesh) continue;
        pending++;
        if (performance.now() - t0 > budgetMs) continue;
        if (!c) this.generateChunk(cx, cz);
        else if (this.ready(c)) mesher.build(this, c, renderer);
      }
      this.pending = pending;

      if (++this.frame % 90 === 0) {
        for (const [key, c] of this.chunks) {
          if (Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz)) > radius + 3) {
            renderer.free(c);
            this.chunks.delete(key);
          }
        }
      }
    }

    dispose(renderer) {
      for (const c of this.chunks.values()) renderer.free(c);
      this.chunks.clear();
    }
  };
})();
