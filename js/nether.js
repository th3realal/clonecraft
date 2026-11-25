'use strict';
// The Nether: a closed world of netherrack caverns between a bedrock floor and
// ceiling, with a lava sea at y 31, glowstone hanging from the roof, soul sand
// and gravel by the shores, quartz in the rock, fires that never go out, and
// fortresses of nether brick that hold Cinder spawners.
(function () {
  const B = CC.B, H = CC.HEIGHT;
  const LAVA_LEVEL = 31;
  CC.NETHER_LAVA = LAVA_LEVEL;
  CC.BIOME_NAMES[4] = 'Nether';

  CC.NetherGenerator = class {
    constructor(seed) {
      this.seed = seed;
      this.n1 = CC.makeNoise(seed + 501);
      this.n2 = CC.makeNoise(seed + 502);
      this.n3 = CC.makeNoise(seed + 503);
      this.biome = 4;
      this.grid = new Float32Array(5 * 17 * 5);
    }
    // There are no surface columns down here; these keep shared code (spawn search, F3) happy.
    column() { this.biome = 4; return 64; }

    // Positive = rock. Two layers of 3D noise, pushed solid near the floor and ceiling.
    // The fortress nearest the world's spawn point (seen from where your first portal arrives) stands in a
    // huge open cavern, so you can spot it as soon as you come through.
    setAnchor(x, z) {
      this.anchor = [x, z];
      this.anchorF = CC.Fortresses.at(this, Math.floor(x / CC.Fortresses.REGION), Math.floor(z / CC.Fortresses.REGION));
    }

    density(x, y, z) {
      let d = this.n1.n3(x / 60, y / 34, z / 60) + this.n2.n3(x / 24, y / 16, z / 24) * 0.45;
      const f = this.anchorF;
      if (f) {
        const hd = Math.hypot(x - f.x, z - f.z);
        if (hd < 72 && y > 28 && y < 104) d -= (1 - hd / 72) * 1.6 * Math.max(0, 1 - Math.abs(y - f.y - 8) / 44);
      }
      if (y < 26) d += (26 - y) / 26 * 1.3;
      if (y > 102) d += (y - 102) / 25 * 1.4;
      return d - 0.05;
    }

    generate(chunk) {
      const b = chunk.blocks, ox = chunk.cx * 16, oz = chunk.cz * 16, seed = this.seed, g = this.grid;
      // Sample the density on a coarse 4x8x4 grid and blend between samples (fast, and smooth).
      for (let gx = 0; gx < 5; gx++) for (let gz = 0; gz < 5; gz++) for (let gy = 0; gy < 17; gy++) {
        g[(gx * 5 + gz) * 17 + gy] = this.density(ox + gx * 4, gy * 8, oz + gz * 4);
      }
      for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) {
        const gx = x >> 2, gz = z >> 2, fx = (x & 3) / 4, fz = (z & 3) / 4;
        const c00 = (gx * 5 + gz) * 17, c10 = ((gx + 1) * 5 + gz) * 17, c01 = (gx * 5 + gz + 1) * 17, c11 = ((gx + 1) * 5 + gz + 1) * 17;
        for (let y = 0; y < H; y++) {
          const gy = y >> 3, fy = (y & 7) / 8;
          const lerp = (a, c) => a + (c - a) * fy;
          const v00 = lerp(g[c00 + gy], g[c00 + gy + 1]), v10 = lerp(g[c10 + gy], g[c10 + gy + 1]);
          const v01 = lerp(g[c01 + gy], g[c01 + gy + 1]), v11 = lerp(g[c11 + gy], g[c11 + gy + 1]);
          const d = (v00 * (1 - fx) + v10 * fx) * (1 - fz) + (v01 * (1 - fx) + v11 * fx) * fz;
          const wx = ox + x, wz = oz + z;
          let id;
          if (y === 0 || y === H - 1) id = B.BEDROCK;
          else if (y < 5 && CC.hash2(wx * 7 + y, wz, seed) < (5 - y) / 5) id = B.BEDROCK;
          else if (y > H - 6 && CC.hash2(wx * 7 + y, wz, seed + 1) < (y - (H - 6)) / 5) id = B.BEDROCK;
          else if (d > 0) id = B.NETHERRACK;
          else id = y <= LAVA_LEVEL ? B.LAVA : B.AIR;
          b[(y * 16 + z) * 16 + x] = id;
        }
      }
      this.decorate(chunk);
      CC.Fortresses.build(this, chunk);
    }

    decorate(chunk) {
      const b = chunk.blocks, ox = chunk.cx * 16, oz = chunk.cz * 16;
      const r = CC.rng(CC.hashString('n' + chunk.cx + ',' + chunk.cz) ^ this.seed);
      const at = (x, y, z) => (y * 16 + z) * 16 + x;
      const track = i => (chunk.crops || (chunk.crops = [])).push(i);
      // Soul sand and gravel on the floors near the lava shore.
      for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) {
        const sand = this.n3.n3((ox + x) / 18, 0, (oz + z) / 18), grav = this.n3.n3((ox + x) / 14, 9, (oz + z) / 14);
        for (let y = 26; y < 44; y++) {
          const i = at(x, y, z);
          if (b[i] !== B.NETHERRACK || b[i + 256] !== B.AIR) continue;
          if (sand > 0.25) { b[i] = B.SOUL_SAND; if (b[i - 256] === B.NETHERRACK) b[i - 256] = B.SOUL_SAND; }
          else if (grav > 0.35 && y <= LAVA_LEVEL + 3) b[i] = B.GRAVEL;
        }
      }
      // Quartz veins
      for (let n = 0; n < 16; n++) {
        let x = r() * 16, y = 10 + r() * 108, z = r() * 16;
        for (let k = 0; k < 8; k++) {
          const xi = x | 0, yi = y | 0, zi = z | 0;
          if (xi >= 0 && xi < 16 && zi >= 0 && zi < 16 && b[at(xi, yi, zi)] === B.NETHERRACK) b[at(xi, yi, zi)] = B.QUARTZ_ORE;
          x += r() * 2 - 1; y += r() * 2 - 1; z += r() * 2 - 1;
        }
      }
      // Glowstone: branching clumps that hang from the cave roof like chandeliers. Each clump starts
      // under a netherrack ceiling and grows by trying random spots below it; a spot is filled only
      // when exactly one neighbour is already glowstone, which makes dangling, twiggy shapes.
      const glowAround = (x, y, z) => {
        let n = 0;
        if (x > 0 && b[at(x - 1, y, z)] === B.GLOWSTONE) n++;
        if (x < 15 && b[at(x + 1, y, z)] === B.GLOWSTONE) n++;
        if (z > 0 && b[at(x, y, z - 1)] === B.GLOWSTONE) n++;
        if (z < 15 && b[at(x, y, z + 1)] === B.GLOWSTONE) n++;
        if (b[at(x, y - 1, z)] === B.GLOWSTONE) n++;
        if (b[at(x, y + 1, z)] === B.GLOWSTONE) n++;
        return n;
      };
      const clumps = r() < 0.5 ? 1 : r() < 0.6 ? 2 : 0;
      for (let n = 0; n < clumps; n++) {
        const x0 = (r() * 6 + 5) | 0, z0 = (r() * 6 + 5) | 0;   // near the middle, so the clump fits in this chunk
        let y0 = -1;
        for (let y = 118; y > 50; y--) if (b[at(x0, y, z0)] === B.AIR && b[at(x0, y + 1, z0)] === B.NETHERRACK) { y0 = y; break; }
        if (y0 < 0) continue;
        b[at(x0, y0, z0)] = B.GLOWSTONE;
        for (let k = 0; k < 1500; k++) {
          const x = x0 + ((r() * 13) | 0) - 6, z = z0 + ((r() * 13) | 0) - 6, y = y0 - ((r() * 12) | 0);
          if (x < 0 || x > 15 || z < 0 || z > 15 || y <= LAVA_LEVEL + 2) continue;
          if (b[at(x, y, z)] === B.AIR && glowAround(x, y, z) === 1) b[at(x, y, z)] = B.GLOWSTONE;
        }
      }
      // Fires burning on bare netherrack
      for (let n = 0; n < 4; n++) {
        const x = (r() * 16) | 0, z = (r() * 16) | 0;
        for (let y = 100; y > LAVA_LEVEL; y--) {
          if (b[at(x, y, z)] === B.NETHERRACK && b[at(x, y + 1, z)] === B.AIR) {
            if (r() < 0.5) { b[at(x, y + 1, z)] = B.FIRE; track(at(x, y + 1, z)); }
            break;
          }
        }
      }
    }
  };

  // ------------------------------------------------------------ fortresses ---
  // One fortress may stand in each 320x320 region: two long bridges crossing at a
  // central hall, parts of them roofed over as corridors, with balconies at the
  // bridge ends. Two or more of those balconies hold Cinder spawners.
  const REGION = 224;                 // one fortress region; most regions (80%) have one
  const cache = new Map();

  function fortressAt(gen, rx, rz) {
    const anchored = gen.anchor && rx === Math.floor(gen.anchor[0] / REGION) && rz === Math.floor(gen.anchor[1] / REGION);
    const key = gen.seed + ':' + rx + ',' + rz + (anchored ? ':' + gen.anchor.join(',') : '');
    if (cache.has(key)) return cache.get(key);
    const r = CC.rng(CC.hash2(rx, rz, gen.seed + 4049) * 4294967296);
    let f = null;
    if (anchored || r() < 0.8) {
      let x = rx * REGION + 64 + Math.floor(r() * (REGION - 128)), z = rz * REGION + 64 + Math.floor(r() * (REGION - 128));
      if (anchored) {                       // the first fortress sits a short walk from where your first portal comes out
        const a = r() * Math.PI * 2;
        x = gen.anchor[0] + Math.round(Math.cos(a) * 28); z = gen.anchor[1] + Math.round(Math.sin(a) * 28);
      }
      f = { id: key, x, z, y: 48 + Math.floor(r() * 18), arms: [], boxes: [] };
      const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let spawners = 0;
      DIRS.forEach(([dx, dz], i) => {
        const len = 24 + Math.floor(r() * 26);
        const covered = [];                                         // stretches that are roofed corridors
        for (let t = 8; t + 6 < len; t += 10) if (r() < 0.55) covered.push([t, t + 5 + Math.floor(r() * 3)]);
        const spawner = r() < 0.55 || (i === 3 && spawners === 0);
        if (spawner) spawners++;
        const chest = covered.length && r() < 0.75 ? covered[0][0] + 2 : 0;      // a chest in the first corridor, usually
        f.arms.push({ dx, dz, len, covered, spawner, chest });
        // Bounding box of the arm plus its end balcony (for spawning Cinders inside).
        const ex = x + dx * len, ez = z + dz * len;
        f.boxes.push([Math.min(x, ex) - 5, Math.min(z, ez) - 5, Math.max(x, ex) + 5, Math.max(z, ez) + 5]);
      });
      f.radius = Math.max(...f.arms.map(a => a.len)) + 6;
    }
    cache.set(key, f);
    return f;
  }

  CC.Fortresses = {
    REGION,
    at: fortressAt,
    near(gen, x, z, dist) {
      const out = [];
      for (let rz = Math.floor((z - dist - 60) / REGION); rz <= Math.floor((z + dist + 60) / REGION); rz++) {
        for (let rx = Math.floor((x - dist - 60) / REGION); rx <= Math.floor((x + dist + 60) / REGION); rx++) {
          const f = fortressAt(gen, rx, rz);
          if (f && Math.abs(f.x - x) <= dist + f.radius && Math.abs(f.z - z) <= dist + f.radius) out.push(f);
        }
      }
      return out;
    },
    // The fortress whose bridges, halls or balconies contain (x, y, z), if any.
    inside(gen, x, y, z) {
      for (const f of this.near(gen, x, z, 0)) {
        if (y < f.y - 3 || y > f.y + 9) continue;
        if (f.boxes.some(b => x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3])) return f;
      }
      return null;
    },

    build(gen, chunk) {
      const ox = chunk.cx * 16, oz = chunk.cz * 16, blocks = chunk.blocks;
      const inChunk = (x, z) => x >= ox && x < ox + 16 && z >= oz && z < oz + 16;
      const idx = (x, y, z) => (y * 16 + (z - oz)) * 16 + (x - ox);
      const get = (x, y, z) => blocks[idx(x, y, z)];
      const put = (x, y, z, id) => {
        if (!inChunk(x, z) || y < 1 || y >= H - 1) return;
        blocks[idx(x, y, z)] = id;
        if (id === B.SPAWNER) (chunk.crops || (chunk.crops = [])).push(idx(x, y, z));
      };
      const NB = B.NETHER_BRICKS;
      for (const f of this.near(gen, ox + 8, oz + 8, 16)) {
        const y = f.y;
        // Pillars reach down from a deck until they meet rock or the lava sea floor.
        const pillar = (x, z) => { if (!inChunk(x, z)) return; for (let yy = y - 1; yy > 4; yy--) { const id = get(x, yy, z); if (id === B.NETHERRACK || id === B.BEDROCK || id === B.SOUL_SAND) break; put(x, yy, z, NB); } };
        // A stretch of bridge or corridor: a 5-wide deck, railings or walls, an optional roof.
        const section = (x, z, ax, az, roofed, t, arm) => {
          const px = -az, pz = ax;                     // across the bridge
          for (let s = -2; s <= 2; s++) {
            const cx = x + px * s, cz = z + pz * s;
            if (!inChunk(cx, cz)) continue;
            for (let yy = y + 1; yy <= y + 5; yy++) put(cx, yy, cz, B.AIR);
            put(cx, y, cz, NB);
            if (t % 8 === 0) { put(cx, y - 1, cz, NB); if (Math.abs(s) === 2 || s === 0) pillar(cx, cz); }
            else if (t % 8 === 1 || t % 8 === 7) put(cx, y - 1, cz, NB);     // arches between the pillars
            const edge = Math.abs(s) === 2;
            if (roofed) {
              if (edge) for (let yy = y + 1; yy <= y + 4; yy++) put(cx, yy, cz, (yy === y + 2 || yy === y + 3) && t % 3 === 1 ? B.NETHER_FENCE : NB);   // walls with fenced windows
              put(cx, y + 5, cz, NB);
              if (arm.chest === t && s === 1) {                               // a chest tucked against the wall
                put(cx, y + 1, cz, CC.FACING[B.CHEST][CC.dirIndex(-px, -pz)]);
                (chunk.loot || (chunk.loot = [])).push([idx(cx, y + 1, cz), 'fortress']);
              }
            } else if (edge) { put(cx, y + 1, cz, NB); put(cx, y + 2, cz, B.NETHER_FENCE); }   // railings topped with fences
          }
        };
        for (const arm of f.arms) {
          for (let t = 6; t <= arm.len; t++) {
            const roofed = arm.covered.some(([a, b]) => t >= a && t <= b);
            section(f.x + arm.dx * t, f.z + arm.dz * t, arm.dx, arm.dz, roofed, t, arm);
          }
          // Balcony at the end, with a spawner on a little plinth.
          const ex = f.x + arm.dx * (arm.len + 4), ez = f.z + arm.dz * (arm.len + 4);
          for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
            const x = ex + dx, z = ez + dz;
            if (!inChunk(x, z)) continue;
            for (let yy = y + 1; yy <= y + 5; yy++) put(x, yy, z, B.AIR);
            put(x, y, z, NB); put(x, y - 1, z, NB);
            if ((Math.abs(dx) === 4 || Math.abs(dz) === 4) && (Math.abs(dx) === 4 ? dx * arm.dx >= 0 || Math.abs(dz) > 1 : dz * arm.dz >= 0 || Math.abs(dx) > 1)) put(x, y + 1, z, NB);
            if ((Math.abs(dx) === 4 && Math.abs(dz) === 4)) { pillar(x, z); put(x, y + 2, z, NB); }
          }
          if (arm.spawner && inChunk(ex, ez)) { put(ex, y + 1, ez, NB); put(ex, y + 2, ez, B.SPAWNER); }
        }
        // Central hall where the bridges cross: walls, a roof, and a doorway on each side.
        for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
          const x = f.x + dx, z = f.z + dz;
          if (!inChunk(x, z)) continue;
          const edge = Math.abs(dx) === 5 || Math.abs(dz) === 5;
          const door = (Math.abs(dx) === 5 && Math.abs(dz) <= 1) || (Math.abs(dz) === 5 && Math.abs(dx) <= 1);
          put(x, y, z, NB); put(x, y - 1, z, NB);
          for (let yy = y + 1; yy <= y + 6; yy++) put(x, yy, z, edge && !(door && yy <= y + 3) ? NB : B.AIR);
          put(x, y + 7, z, NB);
          if (edge && (Math.abs(dx) === 5 && Math.abs(dz) === 5)) pillar(x, z);
          if (edge) put(x, y + 8, z, B.NETHER_FENCE);                        // a railing round the roof terrace
          // Wart gardens: soul sand beds in three corners of the hall.
          const cornerX = dx >= 2 ? 1 : dx <= -2 ? -1 : 0, cornerZ = dz >= 2 ? 1 : dz <= -2 ? -1 : 0;
          if (!edge && cornerX && cornerZ && !(cornerX === 1 && cornerZ === -1)) {
            put(x, y, z, B.SOUL_SAND);
            put(x, y + 1, z, B.NETHER_WART + ((CC.hash2(x, z, gen.seed + 31) * 4) | 0));
            (chunk.crops || (chunk.crops = [])).push(idx(x, y + 1, z));
          }
        }
        // A spiral stair round a pillar in the last corner climbs up through the roof. Each step is
        // half a block higher than the one before (slabs and full blocks), so you can walk all the way up.
        const sx = f.x + 3, sz = f.z - 3;
        const RING = [[-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0]];
        for (let yy = y + 1; yy <= y + 6; yy++) put(sx, yy, sz, NB);
        for (let n = 0; n < 14; n++) {
          const [ax, az] = RING[n % 8], x = sx + ax, z = sz + az, s = (n + 1) / 2;   // s: height of this step above the floor
          if (!inChunk(x, z)) continue;
          if (n < 8) for (let yy = y + 1; yy < y + 1 + Math.floor(s); yy++) put(x, yy, z, NB);
          if (s % 1) put(x, y + 1 + Math.floor(s), z, B.NETHER_BRICK_SLAB);
          else if (n >= 8) put(x, y + s, z, NB);
          if (n < 8 && n !== 4 && n !== 5) put(x, y + 7, z, B.AIR);         // an opening in the roof over the upper turn (4 and 5 become the way out)
        }
      }
    },
  };
})();
