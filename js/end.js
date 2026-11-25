'use strict';
// The End: islands of void stone floating in an endless void.
//  - The main island (around 0, 0): ten obsidian pillars topped with Void Crystals (the two
//    smallest caged in iron bars) and, in the middle, the bedrock fountain that becomes the
//    exit portal once the Void Wyrm is beaten.
//  - Nothing but void out to about 900 blocks; then the outer islands begin, with spire
//    plants and end cities (towers, bridges, loot, Shellkin, and sometimes a ship carrying an Elytra).
// Gateways (made when the Wyrm dies) are the way out to the outer islands.
(function () {
  const B = CC.B, H = CC.HEIGHT;
  CC.BIOME_NAMES[9] = 'The End';

  // ---------------------------------------------------------- pillars ---
  // Ten pillars in a ring of radius 42. Heights 76-103 shuffled by the seed; radius 2-5.
  CC.EndPillars = function (seed) {
    const r = CC.rng((seed ^ 0x5eed) | 0), hs = [];
    for (let i = 0; i < 10; i++) hs.push(76 + i * 3);
    for (let i = hs.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [hs[i], hs[j]] = [hs[j], hs[i]]; }
    return hs.map((h, i) => {
      const a = 2 * Math.PI * i / 10;
      const rad = 2 + ((h - 76) / 3 / 3 | 0);                   // taller pillars are thicker
      return { x: Math.round(42 * Math.cos(a)), z: Math.round(42 * Math.sin(a)), h, rad, caged: h <= 79, i };
    });
  };

  // One pillar: obsidian from deep below the island up to its height, a bedrock seat with a
  // fire on it for the crystal, and (on the two shortest) an iron-bar cage. put(x, y, z, id)
  // returns the chunk index it wrote (or -1); the fire's index is returned.
  CC.buildEndPillar = function (p, put) {
    for (let dz = -p.rad; dz <= p.rad; dz++) for (let dx = -p.rad; dx <= p.rad; dx++) {
      if (dx * dx + dz * dz > p.rad * p.rad + 1) continue;
      for (let y = 30; y <= p.h; y++) put(p.x + dx, y, p.z + dz, B.OBSIDIAN);
    }
    put(p.x, p.h + 1, p.z, B.BEDROCK);
    const fi = put(p.x, p.h + 2, p.z, B.FIRE);
    if (p.caged) {
      for (let dy = 0; dy <= 3; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) === 2 || Math.abs(dz) === 2 || dy === 3) put(p.x + dx, p.h + 1 + dy, p.z + dz, B.IRON_BARS);
      }
    }
    return fi;
  };

  CC.EndGenerator = class {
    constructor(seed) {
      this.seed = seed;
      this.n1 = CC.makeNoise(seed + 901);
      this.n2 = CC.makeNoise(seed + 902);
      this.n3 = CC.makeNoise(seed + 903);
      this.biome = 9;
      this.pillars = CC.EndPillars(seed);
      this.fountainY = this.island(0, 0).top + 1;
    }
    column() { this.biome = 9; return 64; }

    // How much island is here (0 = void, 1 = thick), and where its top and bottom are.
    island(x, z) {
      const d = Math.hypot(x, z);
      let v = 0;
      if (d < 120) v = Math.max(0, Math.min(1, (72 + this.n1.fbm2(x / 40, z / 40, 3) * 16 - d) / 48));     // the main island
      if (d > 880) {                                                                                      // the outer islands
        const n = this.n2.fbm2(x / 110, z / 110, 3) + this.n3.fbm2(x / 30, z / 30, 2) * 0.25;
        v = Math.max(v, Math.max(0, Math.min(1, (n - 0.05) * 2.6)) * CC.smooth(880, 1000, d));
      }
      const top = 56 + Math.round(v * 7 + this.n3.fbm2(x / 18, z / 18, 2) * 2.5);
      const bottom = top - Math.round(Math.pow(v, 0.6) * 46 + this.n1.fbm2(x / 12, z / 12, 2) * 5);
      return { v, top, bottom };
    }

    generate(chunk) {
      const b = chunk.blocks, ox = chunk.cx * 16, oz = chunk.cz * 16;
      const at = (x, y, z) => (y * 16 + z) * 16 + x;
      for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) {
        const isl = this.island(ox + x, oz + z);
        if (isl.v < 0.03) continue;
        for (let y = Math.max(1, isl.bottom); y <= isl.top; y++) b[at(x, y, z)] = B.VOID_STONE;
      }
      const put = (x, y, z, id) => {
        const lx = x - ox, lz = z - oz;
        if (lx < 0 || lx > 15 || lz < 0 || lz > 15 || y < 1 || y >= H) return -1;
        const i = at(lx, y, lz);
        b[i] = id;
        return i;
      };
      const near = Math.abs(ox) < 200 && Math.abs(oz) < 200;
      if (near) {
        // The pillars, each with a crystal's bedrock seat (and fire), the smallest two caged.
        for (const p of this.pillars) {
          if (p.x + p.rad + 3 < ox || p.x - p.rad - 3 > ox + 15 || p.z + p.rad + 3 < oz || p.z - p.rad - 3 > oz + 15) continue;
          const fi = CC.buildEndPillar(p, put);
          if (fi >= 0) (chunk.crops || (chunk.crops = [])).push(fi);
        }
        // The fountain: a bedrock bowl around a bedrock spire with four torches.
        const fy = this.fountainY;
        for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
          const d2 = dx * dx + dz * dz;
          if (d2 <= 12) put(dx, fy, dz, B.BEDROCK);
          if (d2 > 6 && d2 <= 12) put(dx, fy + 1, dz, B.BEDROCK);
          else if (d2 <= 6) put(dx, fy + 1, dz, B.AIR);
          for (let y = fy + 2; y <= fy + 5; y++) if (d2 <= 12) put(dx, y, dz, B.AIR);
        }
        for (let y = fy + 1; y <= fy + 4; y++) put(0, y, 0, B.BEDROCK);
        [[0, -1], [0, 1], [1, 0], [-1, 0]].forEach(([dx, dz], k) => put(dx, fy + 3, dz, B.WALL_TORCH + [0, 1, 2, 3][k]));
      }
      if (Math.hypot(ox + 8, oz + 8) > 860) {
        this.plants(chunk, put);
        CC.EndCities.build(this, chunk, put);
      }
    }

    // Spire plants: a stem that climbs, branches out and ends in flowers.
    plants(chunk, put) {
      const ox = chunk.cx * 16, oz = chunk.cz * 16, b = chunk.blocks;
      for (let lx = 3; lx < 13; lx++) for (let lz = 3; lz < 13; lz++) {
        const x = ox + lx, z = oz + lz;
        if (CC.hash2(x, z, this.seed + 77) > 0.012) continue;
        const isl = this.island(x, z);
        if (isl.v < 0.25 || b[(isl.top * 16 + lz) * 16 + lx] !== B.VOID_STONE) continue;
        const r = CC.rng(CC.hashString('sp' + x + ',' + z) ^ this.seed);
        const grow = (sx, sy, sz, depth) => {
          const up = 1 + ((r() * 4) | 0);
          for (let k = 0; k < up; k++) put(sx, sy + k, sz, B.SPIRE_STEM);
          const ty = sy + up;
          if (depth < 3 && r() < 0.85) {
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              if (r() < 0.45 && Math.abs(sx + dx - x) <= 2 && Math.abs(sz + dz - z) <= 2) { put(sx, ty, sz, B.SPIRE_STEM); put(sx + dx, ty, sz + dz, B.SPIRE_STEM); grow(sx + dx, ty + 1, sz + dz, depth + 1); }
            }
          }
          put(sx, ty, sz, b[((ty) * 16 + (sz - oz)) * 16 + (sx - ox)] === B.SPIRE_STEM ? B.SPIRE_STEM : B.SPIRE_FLOWER);
        };
        grow(x, isl.top + 1, z, 0);
      }
    }
  };

  // ------------------------------------------------------------ end cities ---
  // Common on the outer islands (one per 176-block region on about 80% of solid ground).
  const REGION = 176, cache = new Map();
  function cityAt(gen, rx, rz) {
    const key = gen.seed + ':' + rx + ',' + rz;
    if (cache.has(key)) return cache.get(key);
    const r = CC.rng(CC.hashString('ec' + rx + ',' + rz) ^ gen.seed);
    let c = null;
    if (r() < 0.8) {
      const x = rx * REGION + 44 + ((r() * (REGION - 88)) | 0), z = rz * REGION + 44 + ((r() * (REGION - 88)) | 0);
      const isl = gen.island(x, z);
      if (Math.hypot(x, z) > 950 && isl.v > 0.45) {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const bridge = dirs[(r() * 4) | 0];
        const others = dirs.filter(d => d !== bridge && !(d[0] === -bridge[0] && d[1] === -bridge[1]));
        c = { x, z, y: isl.top + 1, height: 16 + ((r() * 3) | 0) * 4, bridge, blen: 12 + ((r() * 8) | 0), ship: r() < 0.55 ? others[(r() * others.length) | 0] : null };
      }
    }
    cache.set(key, c);
    return c;
  }

  CC.EndCities = {
    REGION, at: cityAt,
    near(gen, x, z, dist) {
      const out = [];
      for (let rz = Math.floor((z - dist) / REGION) - 1; rz <= Math.floor((z + dist) / REGION) + 1; rz++)
        for (let rx = Math.floor((x - dist) / REGION) - 1; rx <= Math.floor((x + dist) / REGION) + 1; rx++) {
          const c = cityAt(gen, rx, rz);
          if (c && Math.hypot(c.x - x, c.z - z) <= dist) out.push(c);
        }
      return out;
    },
    build(gen, chunk, put) {
      const ox = chunk.cx * 16, oz = chunk.cz * 16;
      for (const c of this.near(gen, ox + 8, oz + 8, 100)) buildCity(c, chunk, put);
    },
  };

  function buildCity(c, chunk, put) {
    const ox = chunk.cx * 16, oz = chunk.cz * 16;
    const inChunk = (x, z) => x >= ox && x < ox + 16 && z >= oz && z < oz + 16;
    const V = B.VIOLITE, P = B.VIOLITE_PILLAR, BR = B.VOID_BRICKS;
    const spawn = (x, y, z) => { if (inChunk(x, z)) (chunk.spawns || (chunk.spawns = [])).push(['shellkin', x + 0.5, y, z + 0.5]); };
    const chest = (x, y, z, k, table) => { const i = put(x, y, z, CC.FACING[B.CHEST][k]); if (i >= 0) (chunk.loot || (chunk.loot = [])).push([i, table || 'endcity']); };
    const y0 = c.y, top = y0 + c.height;
    // --- the tower: a 7x7 shaft with a spiral stair round a centre post
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const edge = Math.abs(dx) === 3 || Math.abs(dz) === 3, corner = Math.abs(dx) === 3 && Math.abs(dz) === 3;
      put(c.x + dx, y0, c.z + dz, V);
      for (let y = y0 + 1; y < top; y++) {
        let id = B.AIR;
        if (corner) id = P;
        else if (edge) id = (y - y0) % 5 === 3 && (dx === 0 || dz === 0) ? B.GLASS_PANE : (y - y0) % 5 === 0 ? BR : V;
        put(c.x + dx, y, c.z + dz, id);
      }
    }
    for (let y = y0 + 1; y < top; y++) put(c.x, y, c.z, P);
    const RING = [[-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0]];
    const steps = (top - y0) * 2;
    for (let n = 0; n < steps; n++) {
      const [ax, az] = RING[n % 8], s = (n + 1) / 2, x = c.x + ax, z = c.z + az;
      if (s % 1) put(x, y0 + 1 + Math.floor(s), z, B.VIOLITE_SLAB);   // half steps: slab, then full block
      else put(x, y0 + s, z, V);
    }
    // doorway at the foot of the tower
    const d0 = c.bridge;
    for (let y = y0 + 1; y <= y0 + 3; y++) put(c.x + d0[0] * 3, y, c.z + d0[1] * 3, B.AIR);
    // --- the crown: an 11x11 room on top, with loot, Shellkin, and glowing rods on the roof
    const room = (cx, cy, cz, half, rodRoof) => {
      for (let dz = -half; dz <= half; dz++) for (let dx = -half; dx <= half; dx++) {
        const edge = Math.abs(dx) === half || Math.abs(dz) === half, corner = Math.abs(dx) === half && Math.abs(dz) === half;
        const inner = Math.abs(dx) <= 1 && Math.abs(dz) <= 1;
        put(cx + dx, cy, cz + dz, inner && cx === c.x && cz === c.z ? (dx || dz ? B.AIR : P) : V);
        for (let y = cy + 1; y <= cy + 4; y++) put(cx + dx, y, cz + dz, corner ? P : edge ? (y === cy + 2 && (dx % 3 === 0 && dz % 3 === 0) ? B.GLASS_PANE : y === cy + 4 ? BR : V) : B.AIR);
        put(cx + dx, cy + 5, cz + dz, Math.abs(dx) >= half - 1 || Math.abs(dz) >= half - 1 ? BR : V);
        if (corner && rodRoof) put(cx + dx, cy + 6, cz + dz, B.GLOW_ROD);
      }
    };
    room(c.x, top, c.z, 5, true);
    chest(c.x - 4, top + 1, c.z + 4, 2); chest(c.x + 4, top + 1, c.z - 4, 3);
    spawn(c.x - 3, top + 1, c.z - 3); spawn(c.x + 3, top + 1, c.z + 3); spawn(c.x, top + 6, c.z);
    put(c.x - 4, top + 1, c.z - 4, B.GLOW_ROD); put(c.x + 4, top + 1, c.z + 4, B.GLOW_ROD);
    // --- a bridge out to a smaller room
    const [bx, bz] = c.bridge, sx = c.x + bx * 5, sz = c.z + bz * 5;
    for (let y = top + 1; y <= top + 3; y++) put(sx, y, sz, B.AIR), put(sx + bz, y, sz + bx, B.AIR), put(sx - bz, y, sz - bx, B.AIR);
    for (let t = 1; t <= c.blen; t++) {
      const x = sx + bx * t, z = sz + bz * t;
      for (let w = -1; w <= 1; w++) { put(x + bz * w, top, z + bx * w, V); put(x + bz * w, top - 1, z + bx * w, w ? B.VIOLITE_SLAB + 1 : BR); }
      if (t % 4 === 0) { put(x + bz * 2, top + 1, z + bx * 2, B.GLOW_ROD); put(x - bz * 2, top + 1, z - bx * 2, B.GLOW_ROD); }
    }
    const ex = sx + bx * (c.blen + 4), ez = sz + bz * (c.blen + 4);
    room(ex, top, ez, 4, true);
    for (let y = top + 1; y <= top + 3; y++) put(ex - bx * 4, y, ez - bz * 4, B.AIR);
    for (let y = top - 1; y >= top - 7; y--) put(ex, y, ez, P);            // a stalk hanging below it
    chest(ex + bz * 3, top + 1, ez + bx * 3, bz > 0 ? 3 : bz < 0 ? 2 : bx > 0 ? 1 : 0);
    spawn(ex - bz * 2, top + 1, ez - bx * 2); spawn(ex + bx * 2, top + 1, ez + bz * 2);
    // --- a ship moored beside the city, with the Elytra in its cabin
    if (c.ship) {
      const [ax, az] = c.ship, mx = c.x + ax * 26, mz = c.z + az * 26, yb = top + 4;
      const along = (t, w, y, id) => put(mx + ax * t + az * w, y, mz + az * t + ax * w, id);
      for (let t = -11; t <= 11; t++) {
        const w = t > 7 ? Math.max(0, 11 - t) : t < -9 ? 2 : 3;
        for (let k = -w; k <= w; k++) {
          if (Math.abs(k) < w) along(t, k, yb, BR);
          along(t, k, yb + 1, Math.abs(k) === w ? V : B.AIR);
          along(t, k, yb + 2, V);                                         // the deck
          if (Math.abs(k) === w) along(t, k, yb + 3, B.VIOLITE_SLAB);       // rails
        }
      }
      along(12, 0, yb + 3, B.GLOW_ROD);
      for (let y = yb + 3; y <= yb + 12; y++) along(0, 0, y, P);            // the mast
      for (let y = yb + 6; y <= yb + 11; y++) for (let k = -3; k <= 3; k++) along(1, k, y, k === 0 ? P : (y + k) % 2 ? B.CLOTH_BLACK : B.CLOTH_PURPLE);
      // the cabin at the stern: the Elytra on its stand, two chests and a guard
      for (let t = -11; t <= -6; t++) for (let k = -3; k <= 3; k++) for (let y = yb + 3; y <= yb + 6; y++) {
        const wall = t === -11 || t === -6 || Math.abs(k) === 3 || y === yb + 6;
        along(t, k, y, wall ? (y === yb + 6 ? V : BR) : B.AIR);
      }
      for (let y = yb + 3; y <= yb + 4; y++) along(-6, 0, y, B.AIR);
      along(-10, 0, yb + 3, B.ELYTRA_STAND);
      along(-9, 2, yb + 3, B.AIR); along(-9, -2, yb + 3, B.AIR);
      chest(mx + ax * -9 + az * 2, yb + 3, mz + az * -9 + ax * 2, ax ? 0 : 2);
      chest(mx + ax * -9 - az * 2, yb + 3, mz + az * -9 - ax * 2, ax ? 1 : 3);
      spawn(mx + ax * -7, yb + 3, mz + az * -7); spawn(mx + ax * 5, yb + 3, mz + az * 5); spawn(mx + ax * -2, yb + 3, mz + az * -2);
    }
  }
})();
