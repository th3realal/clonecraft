'use strict';
// Villages: where they generate, how they're laid out, and what their settlers trade.
//
// The world is split into 384x384 regions. Each region may hold one village,
// placed on flat plains. A village is a central well with dirt paths running
// out in four directions, houses, a smithy and farms along the paths, and lamp
// posts at the path ends. Everything is worked out from the seed, so any chunk
// can build its share of a village without the rest of the world existing.
(function () {
  const B = CC.B, SEA = CC.SEA;
  const REGION = 384;
  const cache = new Map();

  // ------------------------------------------------------------- trades ---
  // Each profession has a pool of offers per level. A settler starts with two
  // offers and unlocks two more each time it levels up from trading.
  //   [cost, optional second cost, result, max uses before restock, xp]
  const A = 279;                                   // amber, the currency
  const I = CC.I;
  CC.TRADES = {
    farmer: [
      [[[I.WHEAT, 20]], [A, 1], 16, 2], [[[I.CARROT, 22]], [A, 1], 16, 2], [[[A, 1]], [I.BREAD, 6], 16, 1],
      [[[A, 1]], [I.APPLE, 4], 16, 5], [[[A, 1]], [B.HAY, 2], 12, 5], [[[I.SEEDS, 24]], [A, 1], 16, 5],
      [[[A, 3]], [I.COOKED_CHICKEN, 8], 12, 10], [[[A, 2]], [I.COOKED_RABBIT, 5], 12, 10],
    ],
    butcher: [
      [[[I.RAW_CHICKEN, 14]], [A, 1], 16, 2], [[[I.RAW_PORK, 7]], [A, 1], 16, 2], [[[I.RAW_RABBIT, 4]], [A, 1], 16, 2],
      [[[I.COAL, 15]], [A, 1], 16, 5], [[[A, 1]], [I.COOKED_PORK, 5], 16, 5], [[[I.RAW_MUTTON, 7]], [A, 1], 16, 5],
      [[[A, 1]], [I.STEAK, 3], 12, 10], [[[I.RAW_BEEF, 10]], [A, 1], 16, 10],
    ],
    smith: [
      [[[I.COAL, 15]], [A, 1], 12, 2], [[[A, 1]], [284, 1], 12, 1], [[[A, 1]], [287, 1], 12, 1], [[[A, 1]], [285, 1], 12, 1],
      [[[I.IRON, 4]], [A, 1], 12, 10], [[[A, 3]], [288, 1], 3, 10], [[[A, 2]], [291, 1], 3, 10],
      [[[I.CRYSTAL, 1]], [A, 1], 12, 20], [[[A, 12], [I.CRYSTAL, 1]], [296, 1], 3, 20], [[[A, 10], [I.CRYSTAL, 1]], [299, 1], 3, 20],
    ],
    mason: [
      [[[B.CLAY, 10]], [A, 1], 16, 2], [[[A, 1]], [B.BRICK, 10], 16, 1],
      [[[B.STONE, 20]], [A, 1], 16, 10], [[[A, 1]], [B.STONEBRICK, 4], 16, 5],
      [[[A, 1]], [B.LAMP, 2], 12, 10], [[[B.SANDSTONE, 16]], [A, 1], 16, 10],
    ],
    fletcher: [
      [[[I.STICK, 32]], [A, 1], 16, 2], [[[A, 1]], [I.ARROW, 16], 12, 1], [[[B.GRAVEL, 10], [A, 1]], [I.FLINT, 10], 12, 1],
      [[[I.FLINT, 26]], [A, 1], 12, 10], [[[A, 2]], [I.BOW, 1], 12, 5],
      [[[I.STRING, 14]], [A, 1], 16, 20], [[[I.FEATHER, 24]], [A, 1], 16, 20],
    ],
  };
  // Pools per level: the first 3 offers are level 1, the next 3 level 2, the rest level 3.
  CC.TRADE_LEVELS = ['Novice', 'Apprentice', 'Journeyman', 'Expert', 'Master'];
  CC.TRADE_XP = [10, 70, 150, 250];
  CC.PROFESSIONS = Object.keys(CC.TRADES);
  CC.offersFor = function (prof, level, rnd) {
    const pool = CC.TRADES[prof].slice(level * 3, level * 3 + 3);
    const picks = [];
    while (pool.length && picks.length < 2) picks.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
    return picks.map(([cost, out, max, xp]) => ({ cost: cost.map(c => c.slice()), out: out.slice(), max, xp, uses: 0 }));
  };

  // ------------------------------------------------------------- layout ---
  // Village for region (rx, rz), or null. gen is the world generator.
  function villageAt(gen, rx, rz) {
    const key = gen.seed + ':' + rx + ',' + rz;
    if (cache.has(key)) return cache.get(key);
    let v = null;
    const r = CC.rng(CC.hash2(rx, rz, gen.seed + 911) * 4294967296);
    if (r() < 0.6) {
      const cx = rx * REGION + 64 + Math.floor(r() * (REGION - 128)), cz = rz * REGION + 64 + Math.floor(r() * (REGION - 128));
      const h0 = gen.column(cx, cz);
      let ok = (gen.biome === 0 || gen.biome === 2 || gen.biome === 3) && h0 > SEA + 2 && h0 < 80;
      for (let k = 0; k < 12 && ok; k++) {                  // needs fairly flat ground
        const a = k / 12 * Math.PI * 2, h = gen.column(cx + Math.round(Math.cos(a) * 22), cz + Math.round(Math.sin(a) * 24));
        ok = Math.abs(h - h0) <= 6 && h > SEA + 1;
      }
      if (ok) v = layout(gen, key, cx, cz, h0, r);
    }
    cache.set(key, v);
    return v;
  }

  function layout(gen, id, cx, cz, cy, r) {
    const v = { id, x: cx, y: cy, z: cz, buildings: [], roads: [], lamps: [], radius: 0 };
    const boxes = [[cx - 3, cz - 3, cx + 2, cz + 2]];           // the well
    const overlaps = b => boxes.some(o => b[0] <= o[2] + 1 && b[2] >= o[0] - 1 && b[1] <= o[3] + 1 && b[3] >= o[1] - 1);
    const kinds = ['house', 'farm', 'house', 'big', 'smithy', 'house', 'farm', 'house', 'big', 'house', 'farm', 'house'];
    let kindIndex = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const len = 22 + Math.floor(r() * 12);
      v.roads.push({ x: cx, z: cz, dx, dz, len });
      v.radius = Math.max(v.radius, len + 12);
      for (let t = 7; t + 3 <= len; t += 8 + Math.floor(r() * 2)) {
        for (const side of [1, -1]) {
          if (r() < 0.1) continue;
          const kind = kinds[kindIndex % kinds.length];
          const [W, D] = { house: [5, 5], big: [7, 6], smithy: [7, 7], farm: [9, 7] }[kind];
          const px = -dz * side, pz = dx * side;                     // "away from the road"
          const ox = cx + dx * t + px * 2 - dx * Math.floor(W / 2), oz = cz + dz * t + pz * 2 - dz * Math.floor(W / 2);
          const b = { kind, ox, oz, ux: dx, uz: dz, vx: px, vz: pz, W, D };
          const corners = [[0, 0], [W - 1, 0], [0, D - 1], [W - 1, D - 1]].map(([u, w]) => world(b, u, w));
          b.box = [Math.min(...corners.map(c => c[0])), Math.min(...corners.map(c => c[1])), Math.max(...corners.map(c => c[0])), Math.max(...corners.map(c => c[1]))];
          if (overlaps(b.box)) continue;
          boxes.push(b.box);
          kindIndex++;
          const mid = world(b, Math.floor(W / 2), Math.floor(D / 2));
          b.y = Math.max(SEA + 1, gen.column(mid[0], mid[1]));
          b.seed = Math.floor(r() * 1e9);
          b.home = { x: mid[0] + 0.5, y: b.y + 1, z: mid[1] + 0.5 };
          const out = world(b, Math.floor(W / 2), -2), inside = world(b, Math.floor(W / 2), 1);
          b.doorOut = { x: out[0] + 0.5, z: out[1] + 0.5 };
          b.doorIn = { x: inside[0] + 0.5, z: inside[1] + 0.5 };
          v.buildings.push(b);
        }
      }
      const lx = cx + dx * len - dz * 2, lz = cz + dz * len + dx * 2;
      v.lamps.push([lx, lz]);
    }
    // Who lives here: one settler per house (two in big houses), with jobs to match the workplaces.
    v.settlers = [];
    const jobs = CC.PROFESSIONS;
    for (const b of v.buildings) {
      if (b.kind === 'farm' || b.kind === 'smithy') continue;
      for (let k = 0; k < (b.kind === 'big' ? 2 : 1); k++) {
        const hasFarm = v.buildings.some(x => x.kind === 'farm'), hasSmithy = v.buildings.some(x => x.kind === 'smithy');
        let prof = jobs[Math.floor(r() * jobs.length)];
        if (v.settlers.length === 0 && hasFarm) prof = 'farmer';
        if (v.settlers.length === 1 && hasSmithy) prof = 'smith';
        v.settlers.push({ prof, home: b.home, doorOut: b.doorOut, doorIn: b.doorIn, box: b.box, seed: Math.floor(r() * 1e9) });
      }
    }
    v.guard = v.settlers.length >= 3;
    return v;
  }

  // Building-local (u along the road, w away from it) to world x, z.
  function world(b, u, w) { return [b.ox + u * b.ux + w * b.vx, b.oz + u * b.uz + w * b.vz]; }

  CC.Villages = {
    REGION,
    at: villageAt,
    // Villages whose area touches the square around (x, z).
    near(gen, x, z, dist) {
      const out = [];
      for (let rz = Math.floor((z - dist - 64) / REGION); rz <= Math.floor((z + dist + 64) / REGION); rz++) {
        for (let rx = Math.floor((x - dist - 64) / REGION); rx <= Math.floor((x + dist + 64) / REGION); rx++) {
          const v = villageAt(gen, rx, rz);
          if (v && Math.abs(v.x - x) <= dist + v.radius && Math.abs(v.z - z) <= dist + v.radius) out.push(v);
        }
      }
      return out;
    },
    // Is (x, z) inside a village (no trees or flowers grow there)?
    inside(gen, x, z) {
      const v = villageAt(gen, Math.floor(x / REGION), Math.floor(z / REGION));
      return !!v && Math.abs(x - v.x) < v.radius && Math.abs(z - v.z) < v.radius;
    },

    // Write the parts of nearby villages that fall inside this chunk.
    build(gen, chunk) {
      const ox = chunk.cx * 16, oz = chunk.cz * 16, blocks = chunk.blocks;
      const inChunk = (x, z) => x >= ox && x < ox + 16 && z >= oz && z < oz + 16;
      const idx = (x, y, z) => (y * 16 + (z - oz)) * 16 + (x - ox);
      const get = (x, y, z) => blocks[idx(x, y, z)];
      const put = (x, y, z, id) => {
        if (!inChunk(x, z) || y < 1 || y >= CC.HEIGHT) return;
        blocks[idx(x, y, z)] = id;
        if (CC.CROP[id]) (chunk.crops || (chunk.crops = [])).push(idx(x, y, z));
      };
      for (const v of this.near(gen, ox + 8, oz + 8, 16)) {
        // Paths: replace the ground along each road with dirt path.
        for (const rd of v.roads) {
          for (let t = 0; t <= rd.len; t++) for (let s = -1; s <= 1; s++) {
            const x = rd.x + rd.dx * t - rd.dz * s, z = rd.z + rd.dz * t + rd.dx * s;
            if (!inChunk(x, z) || Math.abs(x - v.x) <= 2 && Math.abs(z - v.z) <= 2) continue;
            const h = gen.column(x, z);
            if (h <= SEA) continue;
            const top = get(x, h, z);
            if (top === B.GRASS || top === B.DIRT || top === B.SAND || top === B.SNOW) put(x, h, z, B.PATH);
            for (let y = h + 1; y < h + 5; y++) if (!CC.OPAQUE[get(x, y, z)] || CC.LEAF[get(x, y, z)]) put(x, y, z, B.AIR);
          }
        }
        well(v, put, get);
        for (const b of v.buildings) {
          if (b.box[2] < ox - 1 || b.box[0] > ox + 16 || b.box[3] < oz - 1 || b.box[1] > oz + 16) continue;
          building(b, put, get, inChunk);
        }
        for (const [x, z] of v.lamps) {
          if (!inChunk(x, z)) continue;
          const h = gen.column(x, z);
          for (let y = h + 1; y <= h + 3; y++) put(x, y, z, B.LOG);
          put(x, h + 4, z, B.LAMP);
        }
      }
    },
  };

  function well(v, put, get) {
    const y = v.y;
    for (let dz = -3; dz <= 2; dz++) for (let dx = -3; dx <= 2; dx++) {
      const x = v.x + dx, z = v.z + dz, edge = dx === -3 || dx === 2 || dz === -3 || dz === 2;
      for (let yy = y + 1; yy < y + 6; yy++) put(x, yy, z, B.AIR);
      if (edge) { put(x, y, z, B.PATH); continue; }
      const inner = dx >= -1 && dx <= 0 && dz >= -1 && dz <= 0;
      if (inner) { for (let yy = y - 3; yy <= y; yy++) put(x, yy, z, B.WATER); put(x, y - 4, z, B.COBBLE); }
      else {
        for (let yy = y - 4; yy <= y; yy++) put(x, yy, z, B.COBBLE);
        put(x, y + 1, z, B.COBBLE);
        const corner = (dx === -2 || dx === 1) && (dz === -2 || dz === 1);
        if (corner) { put(x, y + 2, z, B.LOG); put(x, y + 3, z, B.LOG); }
      }
      put(x, y + 4, z, B.COBBLE);
    }
  }

  function building(b, put, get) {
    const { W, D, y } = b, r = CC.rng(b.seed);
    const P = (u, yy, w, id) => { const [x, z] = world(b, u, w); put(x, yy, z, id); };
    const G = (u, yy, w) => { const [x, z] = world(b, u, w); return get(x, yy, z); };
    const facing = id => {                          // furnace/chest variant facing the front (toward the road)
      const fx = -b.vx, fz = -b.vz;
      return CC.FACING[id][fz < 0 ? 0 : fz > 0 ? 1 : fx > 0 ? 2 : 3];
    };
    // Level the site: foundation below, clear air above.
    for (let w = 0; w < D; w++) for (let u = 0; u < W; u++) {
      const [x, z] = world(b, u, w);
      for (let yy = y + 1; yy < y + 9; yy++) put(x, yy, z, B.AIR);
      const edge = u === 0 || w === 0 || u === W - 1 || w === D - 1;
      for (let yy = y - 1; yy > y - 9 && yy > 0; yy--) {
        const id = get(x, yy, z);
        if (CC.SOLID[id] && !CC.LEAF[id]) break;
        put(x, yy, z, edge ? B.COBBLE : B.DIRT);
      }
    }

    if (b.kind === 'farm') {
      const crop = r() < 0.65 ? B.WHEAT : B.CARROTS, stages = crop === B.WHEAT ? 8 : 4;
      const mid = Math.floor(D / 2);
      for (let w = 0; w < D; w++) for (let u = 0; u < W; u++) {
        const edge = u === 0 || w === 0 || u === W - 1 || w === D - 1;
        if (edge) { P(u, y, w, B.LOG); continue; }
        if (w === mid) { P(u, y, w, B.WATER); P(u, y - 1, w, B.DIRT); continue; }
        P(u, y, w, B.FARMLAND);
        P(u, y + 1, w, crop + Math.floor(r() * stages));
      }
      return;
    }

    const stoneHouse = b.kind === 'smithy';
    const wall = stoneHouse ? B.COBBLE : B.PLANKS, post = stoneHouse ? B.STONEBRICK : B.LOG;
    const door = Math.floor(W / 2);
    for (let w = 0; w < D; w++) for (let u = 0; u < W; u++) {
      const edgeU = u === 0 || u === W - 1, edgeW = w === 0 || w === D - 1, edge = edgeU || edgeW;
      P(u, y, w, edge ? B.COBBLE : stoneHouse ? B.STONEBRICK : B.PLANKS);
      // Walls, with corner posts, windows and a doorway
      if (edge) {
        for (let k = 1; k <= 3; k++) {
          let id = edgeU && edgeW ? post : wall;
          const window = k === 2 && !(edgeU && edgeW) && (
            (edgeU && w === Math.floor(D / 2)) || (w === D - 1 && u === door) || (w === 0 && W >= 7 && (u === 1 || u === W - 2)));
          if (window) id = stoneHouse ? B.AIR : B.GLASS;
          if (w === 0 && u === door && k <= 2) id = stoneHouse ? B.AIR : B.DOOR + CC.dirIndex(-b.vx, -b.vz) * 4 + (k - 1);   // a door facing the road
          if (stoneHouse && w === 0 && !(edgeU) && k <= 2) id = B.AIR;   // the smithy is open at the front
          P(u, y + k, w, id);
        }
      }
      // Roof: a beam ring with a raised centre.
      P(u, y + 4, w, edge ? post : wall);
      if (!edge) P(u, y + 5, w, stoneHouse ? B.STONEBRICK : B.PLANKS);
    }
    // Furniture
    P(1, y + 1, D - 2, B.TORCH);
    if (b.kind === 'smithy') {
      P(1, y + 1, D - 2, facing(B.FURNACE)); P(2, y + 1, D - 2, facing(B.FURNACE));
      P(W - 2, y + 1, D - 2, B.TABLE); P(W - 3, y + 1, D - 2, facing(B.CHEST));
      P(W - 2, y + 1, 1, B.TORCH);
    } else {
      P(W - 2, y + 1, D - 2, b.kind === 'big' ? facing(B.CHEST) : B.TABLE);
      const bed = B.BED + CC.dirIndex(b.vx, b.vz) * 2;              // beds run back from the front wall, pillow end inward
      P(W - 2, y + 1, 1, bed); P(W - 2, y + 1, 2, bed + 1);
      if (b.kind === 'big') { P(1, y + 1, 1, B.HAY); P(1, y + 1, 2, B.TABLE); P(W - 3, y + 1, 1, bed); P(W - 3, y + 1, 2, bed + 1); }
    }
  }
})();
