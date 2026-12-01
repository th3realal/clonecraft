'use strict';
// Strongholds: buried stone-brick mazes, in rings around the middle of the world: four
// 350-600 blocks out, eight at 1000-1500, twelve at 2000-3000, sixteen at 4000-5500. Each has a portal room (a ring of twelve Void
// Frames over a lava pool, a Stonemite spawner on the steps), corridors, a crossing, a
// library and storerooms. Walls are stone bricks, some mossy, cracked or infested.
// Seeker Eyes fly toward the nearest one's portal room.
(function () {
  const B = CC.B, H = CC.HEIGHT;
  const cache = new Map();

  function list(gen) {
    if (cache.has(gen.seed)) return cache.get(gen.seed);
    const r = CC.rng((gen.seed ^ 0x57a0) | 0), out = [];
    const ring = (n, r0, r1) => {
      const a0 = r() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const a = a0 + i * Math.PI * 2 / n + (r() - 0.5) * 0.5, d = r0 + r() * (r1 - r0);
        out.push(layout(Math.round(Math.cos(a) * d), 18 + ((r() * 10) | 0), Math.round(Math.sin(a) * d), (r() * 1e9) | 0));
      }
    };
    ring(4, 350, 600);         // plenty of them, and the first few close to home
    ring(8, 1000, 1500);
    ring(12, 2000, 3000);
    ring(16, 4000, 5500);
    cache.set(gen.seed, out);
    return out;
  }

  // Boxes are [x0, y0, z0, x1, y1, z1] including their walls.
  function layout(x, y, z, seed) {
    const r = CC.rng(seed), s = { x, y, z, seed, boxes: [] };
    const box = (kind, x0, y0, z0, x1, y1, z1) => { const b = { kind, b: [x0, y0, z0, x1, y1, z1] }; s.boxes.push(b); return b; };
    // The portal room: 13 x 17 x 9 (walls included), portal frame centred 2 blocks north of the middle.
    s.room = box('portal', x - 6, y - 1, z - 8, x + 6, y + 7, z + 8);
    s.portal = [x, y + 3, z - 2];
    // North: a corridor to a crossing, with branches east to a library and west to a storeroom.
    const nlen = 10 + ((r() * 8) | 0);
    box('corridor', x - 2, y - 1, z - 8 - nlen, x + 2, y + 3, z - 7);
    const cz = z - 8 - nlen - 3;
    box('crossing', x - 4, y - 1, cz - 4, x + 4, y + 5, cz + 4);
    const elen = 8 + ((r() * 8) | 0), wlen = 8 + ((r() * 8) | 0);
    box('corridor', x + 4, y - 1, cz - 2, x + 5 + elen, y + 3, cz + 2);
    box('library', x + 5 + elen, y - 1, cz - 7, x + 5 + elen + 16, y + 7, cz + 7);
    box('corridor', x - 5 - wlen, y - 1, cz - 2, x - 4, y + 3, cz + 2);
    box('store', x - 5 - wlen - 8, y - 1, cz - 4, x - 5 - wlen, y + 4, cz + 4);
    // South: a corridor to a second storeroom and a stair climbing toward the surface.
    const slen = 8 + ((r() * 6) | 0);
    box('corridor', x - 2, y - 1, z + 7, x + 2, y + 3, z + 8 + slen);
    box('store', x - 4, y - 1, z + 8 + slen, x + 4, y + 4, z + 16 + slen);
    s.minX = Math.min(...s.boxes.map(b => b.b[0])); s.maxX = Math.max(...s.boxes.map(b => b.b[3]));
    s.minZ = Math.min(...s.boxes.map(b => b.b[2])); s.maxZ = Math.max(...s.boxes.map(b => b.b[5]));
    return s;
  }

  // Stone brick, sometimes mossy or cracked, and now and then hiding a Stonemite.
  function brick(seed, x, y, z) {
    const h = CC.hash2(x * 31 + y, z, seed);
    return h < 0.05 ? B.INFESTED_BRICK : h < 0.2 ? B.MOSSY : h < 0.3 ? B.STONEBRICK_CRACKED : B.STONEBRICK;
  }

  function build(gen, chunk) {
    const ox = chunk.cx * 16, oz = chunk.cz * 16, b = chunk.blocks;
    for (const s of list(gen)) {
      if (s.maxX < ox || s.minX > ox + 15 || s.maxZ < oz || s.minZ > oz + 15) continue;
      const put = (x, y, z, id) => {
        const lx = x - ox, lz = z - oz;
        if (lx < 0 || lx > 15 || lz < 0 || lz > 15 || y < 2 || y >= H) return -1;
        const i = (y * 16 + lz) * 16 + lx;
        b[i] = id;
        return i;
      };
      const hits = s.boxes.filter(({ b: q }) => !(q[3] < ox || q[0] > ox + 15 || q[5] < oz || q[2] > oz + 15));
      // Walls first, then every room's inside, so corridors open into the rooms they meet.
      for (const { b: q } of hits) for (let x = Math.max(q[0], ox); x <= Math.min(q[3], ox + 15); x++) for (let z = Math.max(q[2], oz); z <= Math.min(q[5], oz + 15); z++) {
        for (let y = q[1]; y <= q[4]; y++) put(x, y, z, brick(s.seed, x, y, z));
      }
      for (const { b: q } of hits) for (let x = Math.max(q[0] + 1, ox); x <= Math.min(q[3] - 1, ox + 15); x++) for (let z = Math.max(q[2] + 1, oz); z <= Math.min(q[5] - 1, oz + 15); z++) {
        for (let y = q[1] + 1; y <= q[4] - 1; y++) put(x, y, z, B.AIR);
      }
      for (const box of hits) decorate(s, box, chunk, put);
    }
  }

  function decorate(s, box, chunk, put) {
    const [x0, y0, z0, x1, y1, z1] = box.b, r = CC.rng(s.seed ^ (x0 * 73856093) ^ (z0 * 19349663));
    const loot = (x, y, z, k, table) => { const i = put(x, y, z, CC.FACING[B.CHEST][k]); if (i >= 0) (chunk.loot || (chunk.loot = [])).push([i, table]); };
    if (box.kind === 'corridor') {
      // a torch here and there on the walls
      const alongX = x1 - x0 > z1 - z0;
      for (let t = (alongX ? x0 : z0) + 3; t < (alongX ? x1 : z1) - 1; t += 6) {
        if (alongX) put(t, y0 + 2, z0 + 1, B.WALL_TORCH + 1); else put(x0 + 1, y0 + 2, t, B.WALL_TORCH + 2);
      }
      if (r() < 0.35) { if (alongX) loot(x0 + ((x1 - x0) >> 1), y0 + 1, z1 - 1, 0, 'stronghold'); else loot(x1 - 1, y0 + 1, z0 + ((z1 - z0) >> 1), 3, 'stronghold'); }
    } else if (box.kind === 'crossing') {
      const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1;
      for (let y = y0 + 1; y <= y1 - 1; y++) put(cx, y, cz, B.STONEBRICK);
      put(cx, y0 + 3, cz - 1, B.WALL_TORCH); put(cx, y0 + 3, cz + 1, B.WALL_TORCH + 1);
    } else if (box.kind === 'store') {
      loot(x0 + 1, y0 + 1, z0 + 1, 2, 'stronghold'); loot(x1 - 1, y0 + 1, z1 - 1, 3, 'stronghold');
      put(x0 + 1, y0 + 2, (z0 + z1) >> 1, B.WALL_TORCH + 2);
    } else if (box.kind === 'library') {
      // Bookshelves lining the walls two high, rows of shelves, cobwebs, a couple of chests.
      for (let x = x0 + 1; x < x1; x++) for (let z = z0 + 1; z < z1; z++) for (let y = y0 + 1; y <= y0 + 3; y++) {
        const wall = x === x0 + 1 || x === x1 - 1 || z === z0 + 1 || z === z1 - 1;
        const row = (x - x0) % 4 === 0 && z > z0 + 2 && z < z1 - 2 && y <= y0 + 2;
        if ((wall && y <= y0 + 3 && !(z >= ((z0 + z1) >> 1) - 1 && z <= ((z0 + z1) >> 1) + 1 && x === x0 + 1)) || row) put(x, y, z, B.BOOKSHELF);
      }
      for (let k = 0; k < 8; k++) put(x0 + 2 + ((r() * (x1 - x0 - 3)) | 0), y1 - 1 - ((r() * 2) | 0), z0 + 2 + ((r() * (z1 - z0 - 3)) | 0), B.COBWEB);
      loot(x1 - 2, y0 + 1, z0 + 2, 3, 'library'); loot(x0 + 6, y0 + 1, z1 - 2, 0, 'library');
      put((x0 + x1) >> 1, y0 + 4, z0 + 1, B.WALL_TORCH + 1); put((x0 + x1) >> 1, y0 + 4, z1 - 1, B.WALL_TORCH);
    } else if (box.kind === 'portal') {
      const [px, py, pz] = s.portal;
      // a raised platform with the twelve frames, over a pool of lava
      for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) { put(px + dx, py - 2, pz + dz, B.STONEBRICK); put(px + dx, py - 1, pz + dz, B.STONEBRICK); }
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { put(px + dx, py - 1, pz + dz, B.LAVA); put(px + dx, py, pz + dz, B.AIR); }
      const fr = (dx, dz, k) => put(px + dx, py, pz + dz, (r() < 0.1 ? B.VOID_FRAME_EYE : B.VOID_FRAME) + k);
      for (let t = -1; t <= 1; t++) { fr(t, -2, 1); fr(t, 2, 0); fr(-2, t, 2); fr(2, t, 3); }
      // stairs up the south side, with the spawner sitting on them
      for (let dx = -1; dx <= 1; dx++) { put(px + dx, py - 2, pz + 4, B.STONEBRICK); put(px + dx, py - 1, pz + 4, B.COBBLE_STAIRS); put(px + dx, py - 2, pz + 5, B.COBBLE_STAIRS); }
      const sp = put(px, py - 1, pz + 5, B.SPAWNER);
      if (sp >= 0) { (chunk.crops || (chunk.crops = [])).push(sp); (chunk.spawnerTypes || (chunk.spawnerTypes = [])).push([sp, 'stonemite']); }
      // iron bar windows and torches
      for (let z = z0 + 2; z < z1 - 1; z += 3) { put(x0, y0 + 4, z, B.IRON_BARS); put(x1, y0 + 4, z, B.IRON_BARS); put(x0 + 1, y0 + 3, z + 1, B.WALL_TORCH + 2); put(x1 - 1, y0 + 3, z + 1, B.WALL_TORCH + 3); }
    }
  }

  CC.Strongholds = {
    list, build,
    nearest(gen, x, z) {
      let best = null, bd = Infinity;
      for (const s of list(gen)) { const d = Math.hypot(s.portal[0] - x, s.portal[2] - z); if (d < bd) { bd = d; best = s; } }
      return best;
    },
    inside(gen, x, y, z) {
      return list(gen).some(s => s.boxes.some(({ b: q }) => x >= q[0] && x <= q[3] + 1 && y >= q[1] && y <= q[4] + 1 && z >= q[2] && z <= q[5] + 1));
    },
  };
})();
