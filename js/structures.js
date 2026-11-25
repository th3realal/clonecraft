'use strict';
// Underground and desert structures: dungeons, desert temples and mineshafts, and the
// loot in their chests. Like villages, each structure is worked out from the seed, and
// every chunk builds just the part of it that falls inside that chunk.
//
// Chests are recorded in chunk.loot as [block index, table]; the game fills a chest from
// its table the first time it is opened (or broken).
(function () {
  const B = CC.B, I = CC.I, SEA = CC.SEA, H = CC.HEIGHT;
  const at = (x, y, z) => (y * 16 + z) * 16 + x;
  // Chest facing: FACING ids are [front toward -z, +z, +x, -x].
  const chestFacing = k => CC.FACING[B.CHEST][k];

  // ------------------------------------------------------------------ loot ---
  // Each line: [item, min, max, weight].
  const TABLES = {
    dungeon: [[I.BREAD, 1, 2, 15], [I.WHEAT, 1, 4, 15], [I.IRON, 1, 4, 10], [I.GOLD, 1, 4, 5], [I.STRING, 1, 4, 10], [I.BONE, 1, 6, 10],
      [I.BLAST_POWDER, 1, 4, 10], [I.SPOILED_MEAT, 1, 4, 10], [I.BUCKET, 1, 1, 8], [I.APPLE, 1, 3, 8], [I.CRYSTAL, 1, 1, 2], [I.BOOK, 1, 2, 4], [I.COCOA, 1, 3, 4]],
    temple: [[I.BONE, 4, 6, 25], [I.SPOILED_MEAT, 3, 7, 16], [I.GOLD, 2, 7, 15], [I.IRON, 1, 5, 15], [I.AMBER, 1, 3, 15], [I.CRYSTAL, 1, 3, 4],
      [I.BLAST_POWDER, 1, 3, 10], [I.BOOK, 1, 1, 6], [I.STRING, 1, 3, 10]],
    stronghold: [[I.VOID_PEARL, 1, 2, 10], [I.BREAD, 1, 3, 15], [I.APPLE, 1, 3, 15], [I.IRON, 1, 5, 10], [I.GOLD, 1, 3, 5], [I.CRYSTAL, 1, 3, 3],
      [344, 1, 1, 5], [345, 1, 1, 5], [291, 1, 1, 5], [288, 1, 1, 5], [I.BOOK, 1, 3, 5]],
    library: [[I.BOOK, 1, 3, 20], [I.PAPER, 2, 7, 20], [I.EMPTY_MAP, 1, 1, 5], [I.COMPASS, 1, 1, 5], [291, 1, 1, 4, true], [288, 1, 1, 4, true]],
    endcity: [[I.CRYSTAL, 2, 7, 5], [I.IRON, 4, 8, 10], [I.GOLD, 2, 7, 15], [I.AMBER, 2, 6, 2], [299, 1, 1, 3, true], [296, 1, 1, 3, true], [297, 1, 1, 3, true],
      [352, 1, 1, 3, true], [353, 1, 1, 3, true], [354, 1, 1, 3, true], [355, 1, 1, 3, true], [291, 1, 1, 3, true], [288, 1, 1, 3, true],
      [345, 1, 1, 3, true], [346, 1, 1, 3, true], [I.FIREWORK, 3, 8, 5]],
    fortress: [[I.GOLD, 1, 3, 15], [I.IRON, 1, 5, 5], [295, 1, 1, 5], [349, 1, 1, 5], [I.FLINT_STEEL, 1, 1, 5], [I.NETHER_WART, 3, 7, 5],
      [B.OBSIDIAN, 2, 4, 2], [I.CRYSTAL, 1, 3, 5], [I.GOLD_NUGGET, 2, 8, 8]],
    mineshaft: [[I.BREAD, 1, 3, 15], [I.COAL, 3, 8, 10], [I.IRON, 1, 5, 10], [I.GOLD, 1, 3, 5], [B.TORCH, 4, 12, 15], [I.SEEDS, 2, 4, 10],
      [I.CRYSTAL, 1, 2, 3], [288, 1, 1, 2], [I.CARROT, 1, 3, 8], [B.OAK_SLAB, 2, 6, 6]],
  };
  CC.Loot = {
    tables: TABLES,
    // 27 chest slots with a handful of random stacks, the same every time for the same seed.
    fill(table, seed) {
      const r = CC.rng(seed), lines = TABLES[table] || TABLES.dungeon, slots = new Array(27).fill(null);
      const total = lines.reduce((s, l) => s + l[3], 0);
      for (let n = 4 + ((r() * 5) | 0); n > 0; n--) {
        let roll = r() * total, line = lines[0];
        for (const l of lines) { roll -= l[3]; if (roll <= 0) { line = l; break; } }
        const count = line[1] + ((r() * (line[2] - line[1] + 1)) | 0);
        let slot = (r() * 27) | 0;
        while (slots[slot]) slot = (slot + 1) % 27;
        slots[slot] = { id: line[0], count, dmg: 0 };
        if (line[4] && CC.enchOffers) {                          // some loot comes enchanted
          const offers = CC.enchOffers(slots[slot], 15, (r() * 1e6) | 0);
          if (offers.length) slots[slot].ench = Object.assign({}, offers[2].ench);
        }
      }
      return slots;
    },
  };

  // --------------------------------------------------------------- dungeon ---
  // A mossy cobblestone room deep underground with a spawner and one or two chests.
  function dungeon(gen, chunk) {
    const r = CC.rng(CC.hashString('dg' + chunk.cx + ',' + chunk.cz) ^ gen.seed);
    if (r() > 0.07) return;
    const b = chunk.blocks, cx = 5 + ((r() * 6) | 0), cz = 5 + ((r() * 6) | 0), y0 = 12 + ((r() * 26) | 0);
    if (gen.column(chunk.cx * 16 + cx, chunk.cz * 16 + cz) < y0 + 10) return;    // keep it well underground
    const rx = 2 + (r() < 0.5 ? 1 : 0), rz = 2 + (r() < 0.5 ? 1 : 0);
    for (let dy = -1; dy <= 4; dy++) for (let dz = -rz - 1; dz <= rz + 1; dz++) for (let dx = -rx - 1; dx <= rx + 1; dx++) {
      const i = at(cx + dx, y0 + dy, cz + dz);
      const shell = dy === -1 || dy === 4 || Math.abs(dx) === rx + 1 || Math.abs(dz) === rz + 1;
      if (!shell) { b[i] = B.AIR; continue; }
      if (b[i] === B.BEDROCK) continue;
      if (dy === -1 || dy === 4 || b[i] !== B.AIR) b[i] = r() < 0.55 ? B.MOSSY : B.COBBLE;   // caves that cut through stay open
    }
    const sp = at(cx, y0, cz);
    b[sp] = B.SPAWNER;
    (chunk.crops || (chunk.crops = [])).push(sp);
    const spots = [[cx - rx, cz, 2], [cx + rx, cz, 3], [cx, cz - rz, 1], [cx, cz + rz, 0]];
    for (let n = 1 + (r() < 0.5 ? 1 : 0); n > 0; n--) {
      const [x, z, k] = spots.splice((r() * spots.length) | 0, 1)[0];
      const i = at(x, y0, z);
      b[i] = chestFacing(k);
      (chunk.loot || (chunk.loot = [])).push([i, 'dungeon']);
    }
  }

  // ---------------------------------------------------------- desert temple ---
  // A stepped sandstone pyramid with a patterned floor. Under the middle of the floor a
  // shaft drops to a hidden room with four chests (and a layer of TNT under its floor).
  const TEMPLE_REGION = 320;
  function templeAt(gen, rx, rz) {
    const key = rx + ',' + rz, cache = gen.temples || (gen.temples = new Map());
    if (cache.has(key)) return cache.get(key);
    let t = null;
    const r = CC.rng(CC.hashString('tp' + key) ^ gen.seed);
    if (r() < 0.7) {
      const x = rx * TEMPLE_REGION + 40 + ((r() * (TEMPLE_REGION - 80)) | 0), z = rz * TEMPLE_REGION + 40 + ((r() * (TEMPLE_REGION - 80)) | 0);
      const g = gen.column(x, z);
      if (gen.biome === 2 && g > SEA + 1 && g < 90 && !CC.Villages.inside(gen, x, z)) t = { x, z, g, door: (r() * 4) | 0 };
    }
    cache.set(key, t);
    return t;
  }
  function temple(gen, chunk) {
    const ox = chunk.cx * 16, oz = chunk.cz * 16;
    const rx = Math.floor((ox + 8) / TEMPLE_REGION), rz = Math.floor((oz + 8) / TEMPLE_REGION);
    for (let ddx = -1; ddx <= 1; ddx++) for (let ddz = -1; ddz <= 1; ddz++) {
      const t = templeAt(gen, rx + ddx, rz + ddz);
      if (t && Math.abs(t.x - (ox + 8)) <= 20 && Math.abs(t.z - (oz + 8)) <= 20) buildTemple(gen, chunk, t);
    }
  }
  function buildTemple(gen, chunk, t) {
    const b = chunk.blocks, ox = chunk.cx * 16, oz = chunk.cz * 16, g = t.g, HALF = 10;
    const put = (x, y, z, id) => {
      const lx = x - ox, lz = z - oz;
      if (lx < 0 || lx > 15 || lz < 0 || lz > 15 || y < 1 || y >= H) return -1;
      const i = at(lx, y, lz);
      b[i] = id;
      return i;
    };
    const d = CC.DIRS[t.door];
    for (let dz = -HALF; dz <= HALF; dz++) for (let dx = -HALF; dx <= HALF; dx++) {
      const x = t.x + dx, z = t.z + dz, ring = Math.max(Math.abs(dx), Math.abs(dz));
      if (x < ox || x > ox + 15 || z < oz || z > oz + 15) continue;
      // Foundation down to the ground, so it never floats.
      for (let y = g - 1; y > 1; y--) { const cur = b[at(x - ox, y, z - oz)]; if (CC.SOLID[cur] && cur !== B.LEAVES) break; put(x, y, z, B.SANDSTONE); }
      put(x, g, z, B.SANDSTONE);
      // Pyramid: each level is one block narrower; the lower levels are a hollow hall.
      for (let L = 1; L <= 10; L++) {
        const half = HALF - L + (L <= 6 ? 1 : 0);
        if (ring > half) break;
        const hollow = L <= 5 && ring < half;
        put(x, g + L, z, hollow ? B.AIR : L === 10 ? B.SANDSTONE_SLAB : B.SANDSTONE);
      }
      // Patterned floor: an orange cross with a pale centre.
      if (ring <= 2 && (dx === 0 || dz === 0)) put(x, g, z, ring === 0 ? B.TERRACOTTA_WHITE : B.TERRACOTTA_ORANGE);
      // The doorway: 3 wide, 3 tall, through the wall the door faces.
      const along = d[0] ? dx * d[0] : dz * d[2], side = d[0] ? dz : dx;
      if (along >= HALF - 3 && Math.abs(side) <= 1) for (let L = 1; L <= 3; L++) put(x, g + L, z, B.AIR);
      // Hidden room below: a 3x3 shaft under the floor's pale centre leads down 12 blocks.
      if (ring <= 1) for (let y = g - 12; y < g; y++) put(x, y, z, ring === 0 && y === g - 1 ? B.SANDSTONE : B.AIR);
      if (ring <= 4) {
        for (let y = g - 16; y <= g - 11; y++) {
          const wall = ring === 4 || y === g - 15 || y === g - 11;
          if (y === g - 16) put(x, y, z, ring <= 1 ? B.TNT : B.SANDSTONE);
          else if (y === g - 11) { if (ring > 1) put(x, y, z, B.SANDSTONE); }
          else put(x, y, z, wall ? B.SANDSTONE : B.AIR);
        }
      }
    }
    // Four chests, one against each wall of the hidden room, facing in.
    [[t.x - 3, t.z, 2], [t.x + 3, t.z, 3], [t.x, t.z - 3, 1], [t.x, t.z + 3, 0]].forEach(([x, z, k]) => {
      const i = put(x, g - 14, z, chestFacing(k));
      if (i >= 0) (chunk.loot || (chunk.loot = [])).push([i, 'temple']);
    });
  }

  // ------------------------------------------------------------- mineshaft ---
  // Long wooden-propped tunnels that wander through the rock, with cobwebs and the odd chest.
  const MINE_REGION = 256;
  function mineAt(gen, rx, rz) {
    const key = rx + ',' + rz, cache = gen.mines || (gen.mines = new Map());
    if (cache.has(key)) return cache.get(key);
    const r = CC.rng(CC.hashString('ms' + key) ^ gen.seed);
    let segs = null;
    if (r() < 0.55) {
      segs = [];
      const y = 18 + ((r() * 18) | 0);
      const open = [[rx * MINE_REGION + 64 + ((r() * 128) | 0), rz * MINE_REGION + 64 + ((r() * 128) | 0), (r() * 4) | 0]];
      while (open.length && segs.length < 14) {
        const [x, z, dir] = open.shift(), d = CC.DIRS[dir], len = 10 + ((r() * 22) | 0);
        const x2 = x + d[0] * len, z2 = z + d[2] * len;
        segs.push({ x0: Math.min(x, x2), x1: Math.max(x, x2), z0: Math.min(z, z2), z1: Math.max(z, z2), y, dir, seed: (r() * 1e9) | 0 });
        // Carry on, and sometimes branch to the side.
        if (r() < 0.85) open.push([x2, z2, r() < 0.6 ? dir : [2, 3, 0, 1][dir] ^ (r() < 0.5 ? 1 : 0)]);
        if (r() < 0.45) open.push([x + d[0] * (len >> 1), z + d[2] * (len >> 1), dir < 2 ? 2 + ((r() * 2) | 0) : (r() * 2) | 0]);
      }
    }
    cache.set(key, segs);
    return segs;
  }
  function mineshaft(gen, chunk) {
    const b = chunk.blocks, ox = chunk.cx * 16, oz = chunk.cz * 16;
    const rx = Math.floor((ox + 8) / MINE_REGION), rz = Math.floor((oz + 8) / MINE_REGION);
    const carve = id => id === B.STONE || id === B.DIRT || id === B.GRAVEL || id === B.COBBLE || id === B.SANDSTONE || id === B.CLAY ||
      id === B.COAL_ORE || id === B.IRON_ORE || id === B.GOLD_ORE || id === B.CRYSTAL_ORE || id === B.AIR || (id >= 186 && id <= 192);
    for (let ddx = -1; ddx <= 1; ddx++) for (let ddz = -1; ddz <= 1; ddz++) {
      for (const s of mineAt(gen, rx + ddx, rz + ddz) || []) {
        if (s.x1 + 1 < ox || s.x0 - 1 > ox + 15 || s.z1 + 1 < oz || s.z0 - 1 > oz + 15) continue;
        const r = CC.rng(s.seed ^ (chunk.cx * 7919 + chunk.cz * 104729));
        const alongX = s.dir >= 2;
        for (let x = s.x0 - (alongX ? 0 : 1); x <= s.x1 + (alongX ? 0 : 1); x++) for (let z = s.z0 - (alongX ? 1 : 0); z <= s.z1 + (alongX ? 1 : 0); z++) {
          const lx = x - ox, lz = z - oz;
          if (lx < 0 || lx > 15 || lz < 0 || lz > 15) continue;
          const along = alongX ? x : z, side = alongX ? z - s.z0 : x - s.x0;   // side: -1, 0 or 1 across the tunnel
          const prop = ((along % 4) + 4) % 4 === 0;
          for (let dy = 0; dy < 3; dy++) {
            const i = at(lx, s.y + dy, lz);
            if (!carve(b[i])) continue;
            let id = B.AIR;
            if (prop && side !== 0 && dy < 2) id = B.FENCE;           // posts on both sides...
            else if (prop && dy === 2) id = B.PLANKS;                 // ...holding up a beam
            else if (r() < 0.035) id = B.COBWEB;
            b[i] = id;
          }
          const floor = at(lx, s.y - 1, lz);
          if (b[floor] === B.AIR || b[floor] === B.WATER || b[floor] === B.LAVA) b[floor] = B.PLANKS;   // bridge gaps in the floor
          // Now and then a chest against the tunnel wall, or a torch on a prop.
          if (!prop && side !== 0 && r() < 0.012) {
            const i = at(lx, s.y, lz);
            b[i] = chestFacing(alongX ? (side < 0 ? 1 : 0) : (side < 0 ? 2 : 3));
            (chunk.loot || (chunk.loot = [])).push([i, 'mineshaft']);
          }
        }
      }
    }
  }

  CC.Structures = {
    build(gen, chunk) {
      dungeon(gen, chunk);
      temple(gen, chunk);
      mineshaft(gen, chunk);
    },
    templeAt, mineAt, TEMPLE_REGION, MINE_REGION,
    // Desert temples near a point (for tests and the F3 screen).
    templesNear(gen, x, z, radius) {
      const out = [], R = TEMPLE_REGION, n = Math.ceil(radius / R);
      for (let a = -n; a <= n; a++) for (let c = -n; c <= n; c++) {
        const t = templeAt(gen, Math.floor(x / R) + a, Math.floor(z / R) + c);
        if (t && Math.hypot(t.x - x, t.z - z) <= radius) out.push(t);
      }
      return out;
    },
  };
})();
