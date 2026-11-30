'use strict';
// Mobs, arrows, particles and dropped items.
//
// Mobs are built from boxes ("parts") measured in pixels (1/16 of a block) and
// animated by rotating each part around a pivot. Model space: origin at the
// feet, +y up, the mob faces -z. Each mob type below lists its stats, body and
// behaviour flags; the shared AI in Mob.update() reads those flags.
(function () {
  const M = CC.mat4, B = CC.B, H = CC.HEIGHT;
  const TAU = Math.PI * 2;
  const I = CC.I;

  // ------------------------------------------------------------- physics ---
  // Collision lives in shapes.js (it knows about slabs, stairs and fences).
  // pass: true lets the box through doors and gates (villagers open them).
  const boxHits = (world, x, y, z, hw, h, pass) => CC.bodyHits(world, x, y, z, hw, h, pass);
  // Mobs step up onto slabs and stairs like the player does.
  const moveBox = (world, e, dx, dy, dz) => CC.moveBody(world, e, dx, dy, dz, e.def ? 0.6 : 0, e.onGround);
  CC.boxHits = boxHits;

  // Rough light level at a point: [sky 0-1, lamp 0-1]. Used to shade mobs and items.
  // lamps: false skips the search for nearby torches when the spot is in open daylight (the common case).
  function lightAt(world, x, y, z, lamps) {
    const bx = Math.floor(x), by = Math.floor(y + 0.5), bz = Math.floor(z);
    let sky = 1;
    for (let yy = by + 1; yy < H; yy++) if (CC.OPAQUE[world.get(bx, yy, bz)]) { sky = 0.3; break; }
    let lamp = 0;
    if (sky === 1 && lamps === false) return [1, 0];
    for (let dy = -4; dy <= 4; dy++) for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
      const e = CC.EMIT[world.get(bx + dx, by + dy, bz + dz)];
      if (e) lamp = Math.max(lamp, (e - Math.abs(dx) - Math.abs(dy) - Math.abs(dz)) / 15);
    }
    return [sky, Math.max(0, lamp)];
  }
  CC.lightAt = lightAt;
  CC.openSky = (world, x, y, z) => {
    for (let yy = Math.floor(y); yy < H; yy++) if (CC.OPAQUE[world.get(Math.floor(x), yy, Math.floor(z))]) return false;
    return true;
  };
  // Can you see from a to b without a solid block in the way?
  function sees(world, ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz);
    if (d < 0.01) return true;
    const hit = CC.raycast(world, ax, ay, az, dx / d, dy / d, dz / d, d);
    return !hit || !CC.OPAQUE[hit.id];
  }
  CC.sees = sees;
  // Lamp light (0-15) at a block, worked out like the game's lighting: light from each glowing
  // block loses one level per step through open space. Used for spawning, so it's exact.
  function blockLight(world, x, y, z) {
    const seen = new Map(), q = [[x, y, z, 0]];
    let best = CC.EMIT[world.get(x, y, z)] || 0;
    seen.set(x + ',' + y + ',' + z, 1);
    for (let i = 0; i < q.length && i < 6000; i++) {
      const [cx, cy, cz, d] = q[i];
      if (d >= 14 || 15 - d <= best) continue;
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const nx = cx + dx, ny = cy + dy, nz = cz + dz, k = nx + ',' + ny + ',' + nz;
        if (seen.has(k) || ny < 0 || ny >= H) continue;
        seen.set(k, 1);
        const id = world.get(nx, ny, nz), e = CC.EMIT[id];
        if (e) best = Math.max(best, e - d - 1);
        if (!CC.OPAQUE[id]) q.push([nx, ny, nz, d + 1]);
      }
    }
    return Math.max(0, best);
  }
  CC.blockLight = blockLight;
  const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

  // ------------------------------------------------------- draw records ---
  // Everything here is drawn every frame, so nothing is allocated per frame:
  // draw records (and their matrices) come from a pool that is reused, and
  // matrices are built in place with the M.at / M.move / M.turn / M.grow helpers.
  const pool = [];
  let used = 0;
  function record(out, light, hurt, flash) {
    let r = pool[used];
    if (!r) r = pool[used] = { mesh: null, model: new Float32Array(16), light: null, hurt: 0, flash: 0 };
    used++;
    r.light = light; r.hurt = hurt || 0; r.flash = flash || 0;
    out.push(r);
    return r;
  }
  const BASE = new Float32Array(16);
  const LIGHT_GLOW = [1, 1], LIGHT_DIM = [1, 0.3], LIGHT_TNT = [1, 0.4];
  const meshCache = new Map();
  function cubeMesh(renderer, key, size, tile) {
    let m = meshCache.get(key);
    if (!m) meshCache.set(key, m = renderer.boxMesh(key, size, size, size, [tile, tile, tile, tile, tile, tile]));
    return m;
  }

  // --------------------------------------------------------------- models ---
  const T = n => { if (CC.TILE[n] === undefined) throw new Error('Unknown tile: ' + n); return CC.TILE[n]; };
  const skin = (all, front) => { const a = T(all); return [a, a, a, a, a, front ? T(front) : a]; };
  // part: name, size [w,h,d], pivot [x,y,z], box offset from pivot, tiles, animation, rest rotation, extra
  const P = (n, s, p, f, t, a, r, x) => Object.assign({ n, s, p, f, t, a, r: r || [0, 0, 0] }, x);
  function legs4(s, y, x, z, t, zBack) {
    const f = [-s[0] / 2, -s[1], -s[2] / 2];
    return [P('leg0', s, [-x, y, -z], f, t, 'legA'), P('leg1', s, [x, y, -z], f, t, 'legB'),
      P('leg2', s, [-x, y, zBack === undefined ? z : zBack], f, t, 'legB', null, { back: true }),
      P('leg3', s, [x, y, zBack === undefined ? z : zBack], f, t, 'legA', null, { back: true })];
  }
  const robe = m => skin('robe_' + m.prof);
  const is = prof => m => m.prof === prof;

  // Mob types. Numbers are in blocks and seconds; hp and damage are in half-hearts.
  //   breed: items that make it ready to breed (and that it follows you for)
  //   hostile / burns / spider / ranged / exploder / settler / golem / tame / hop: behaviours
  CC.MOBS = {
    pig: {
      name: 'Pig', hp: 10, w: 0.9, h: 0.9, speed: 2.2, drops: [[262, 1, 3]], breed: [I.CARROT],
      parts: [P('body', [10, 8, 16], [0, 6, 0], [-5, 0, -8], skin('pig_skin')),
        P('head', [8, 8, 8], [0, 10, -8], [-4, -4, -8], skin('pig_skin', 'pig_face'), 'head'),
        P('snout', [4, 3, 1], [0, 10, -8], [-2, -3, -9], skin('pig_snout'), 'head'),
        ...legs4([4, 6, 4], 6, 3, 5, skin('pig_skin'))],
    },
    cow: {
      name: 'Cow', hp: 10, w: 0.9, h: 1.4, speed: 2.0, drops: [[264, 1, 3], [271, 0, 2]], breed: [I.WHEAT],
      parts: [P('body', [12, 10, 18], [0, 12, 0], [-6, 0, -9], skin('cow_hide')),
        P('head', [8, 8, 6], [0, 19, -9], [-4, -4, -6], skin('cow_hide', 'cow_face'), 'head'),
        P('hornL', [2, 3, 1], [0, 19, -9], [-6, 2, -4], skin('bone'), 'head'),
        P('hornR', [2, 3, 1], [0, 19, -9], [4, 2, -4], skin('bone'), 'head'),
        ...legs4([4, 12, 4], 12, 4, 6, skin('cow_hide'))],
    },
    sheep: {
      name: 'Sheep', hp: 8, w: 0.9, h: 1.3, speed: 2.1, breed: [I.WHEAT], shear: true,
      drops: m => m.sheared ? [[268, 1, 2]] : [[B.CLOTH_WHITE, 1, 1], [268, 1, 2]],
      parts: [P('body', [10, 10, 16], [0, 11, 0], [-5, 0, -8], skin('wool'), null, null, { when: m => !m.sheared }),
        P('shorn', [8, 8, 14], [0, 12, 0], [-4, 0, -7], skin('sheep_skin'), null, null, { when: m => m.sheared }),
        P('head', [6, 6, 8], [0, 17, -8], [-3, -3, -6], skin('sheep_skin', 'sheep_face'), 'head'),
        P('cap', [7, 3, 6], [0, 17, -8], [-3.5, 2, -4.5], skin('wool'), 'head', null, { when: m => !m.sheared }),
        ...legs4([4, 11, 4], 11, 3, 5, skin('sheep_skin'))],
    },
    chicken: {
      name: 'Chicken', hp: 4, w: 0.4, h: 0.7, speed: 2.0, drops: [[266, 1, 1], [272, 0, 2]], flutter: true, breed: [I.SEEDS],
      parts: [P('body', [6, 6, 8], [0, 4, 0], [-3, 0, -4], skin('chicken_feather')),
        P('head', [4, 6, 3], [0, 8, -4], [-2, 0, -2], skin('chicken_feather', 'chicken_face'), 'head'),
        P('beak', [4, 2, 2], [0, 8, -4], [-2, 3, -4], skin('beak'), 'head'),
        P('wattle', [2, 2, 2], [0, 8, -4], [-1, 1, -3], skin('wattle'), 'head'),
        P('wingL', [1, 4, 6], [-3, 9, 0], [-1, -4, -3], skin('chicken_feather'), 'wingL'),
        P('wingR', [1, 4, 6], [3, 9, 0], [0, -4, -3], skin('chicken_feather'), 'wingR'),
        P('legL', [1, 4, 1], [-1.5, 4, 1], [-0.5, -4, -0.5], skin('beak'), 'legA'),
        P('legR', [1, 4, 1], [1.5, 4, 1], [-0.5, -4, -0.5], skin('beak'), 'legB')],
    },
    rabbit: {
      name: 'Rabbit', hp: 3, w: 0.4, h: 0.5, speed: 3.6, hop: true, shy: true, drops: [[304, 0, 1], [306, 0, 1]],
      breed: [I.CARROT, B.FLOWER_YELLOW],
      parts: [P('body', [5, 5, 7], [0, 2, 1], [-2.5, 0, -3.5], skin('rabbit_fur')),
        P('head', [5, 4, 5], [0, 5, -2], [-2.5, 0, -4], skin('rabbit_fur', 'rabbit_face'), 'head'),
        P('earL', [1, 5, 2], [-1.5, 9, -4], [-0.5, 0, 0], skin('rabbit_fur'), 'head'),
        P('earR', [1, 5, 2], [1.5, 9, -4], [-0.5, 0, 0], skin('rabbit_fur'), 'head'),
        P('tail', [2, 2, 2], [0, 4, 4.5], [-1, 0, 0], skin('wool')),
        ...legs4([2, 2, 2], 2, 1.5, 2, skin('rabbit_fur'), 3)],
    },
    wolf: {
      name: 'Wolf', hp: 8, w: 0.6, h: 0.85, speed: 3.2, damage: 4, tame: true, pack: true, drops: [],
      breed: [262, 263, 264, 265, 266, 267, 268, 269, 270, 304, 305],
      parts: [P('body', [6, 6, 9], [0, 6, 1], [-3, 0, -4.5], skin('wolf_fur'), 'body'),
        P('mane', [8, 7, 6], [0, 5.5, -3], [-4, 0, -3], skin('wolf_fur'), 'body'),
        P('collar', [8.4, 2, 6.4], [0, 9.5, -3], [-4.2, 0, -3.2], skin('collar'), 'body', null, { when: m => m.tamed }),
        P('head', [6, 6, 4], [0, 9.5, -6], [-3, -2, -4], skin('wolf_fur', 'wolf_face'), 'head'),
        P('snout', [3, 3, 4], [0, 9.5, -6], [-1.5, -2, -8], skin('wolf_snout'), 'head'),
        P('earL', [2, 2, 1], [0, 9.5, -6], [-3, 4, -2.5], skin('wolf_fur'), 'head'),
        P('earR', [2, 2, 1], [0, 9.5, -6], [1, 4, -2.5], skin('wolf_fur'), 'head'),
        P('tail', [2, 8, 2], [0, 10, 5], [-1, -8, -1], skin('wolf_fur'), 'tail', [0.7, 0, 0]),
        ...legs4([2, 6, 2], 6, 1.5, -3, skin('wolf_fur'), 4)],
    },
    settler: {
      name: 'Settler', hp: 20, w: 0.6, h: 1.95, speed: 2.4, settler: true, drops: [],
      parts: [P('legL', [4, 12, 4], [-2, 12, 0], [-2, -12, -2], robe, 'legA'),
        P('legR', [4, 12, 4], [2, 12, 0], [-2, -12, -2], robe, 'legB'),
        P('body', [8, 12, 6], [0, 12, 0], [-4, 0, -3], robe),
        P('head', [8, 10, 8], [0, 24, 0], [-4, 0, -4], skin('settler_skin', 'settler_face'), 'head'),
        P('brim', [12, 1, 12], [0, 24, 0], [-6, 9, -6], skin('straw'), 'head', null, { when: is('farmer') }),
        P('crown', [8, 3, 8], [0, 24, 0], [-4, 10, -4], skin('straw'), 'head', null, { when: is('farmer') }),
        P('cap', [9, 3, 9], [0, 24, 0], [-4.5, 8.5, -4.5], skin('cap_leather'), 'head', null, { when: m => m.prof === 'mason' || m.prof === 'fletcher' }),
        P('feather', [1, 5, 2], [0, 24, 0], [3, 10, -1], skin('chicken_feather'), 'head', null, { when: is('fletcher') }),
        P('band', [8.6, 2, 8.6], [0, 24, 0], [-4.3, 7, -4.3], skin('wool'), 'head', null, { when: is('butcher') }),
        P('armL', [4, 12, 4], [-6, 22, 0], [-2, -11, -2], robe, 'legB', [0, 0, 0.05]),
        P('armR', [4, 12, 4], [6, 22, 0], [-2, -11, -2], robe, 'legA', [0, 0, -0.05])],
    },
    sentinel: {
      name: 'Sentinel', hp: 100, w: 1.4, h: 2.7, speed: 1.7, golem: true, heavy: true, drops: [[258, 3, 5], [B.FLOWER_RED, 0, 2]],
      parts: [P('legL', [6, 16, 5], [-4, 16, 0], [-3, -16, -2.5], skin('sentinel_body'), 'legA'),
        P('legR', [6, 16, 5], [4, 16, 0], [-3, -16, -2.5], skin('sentinel_body'), 'legB'),
        P('body', [18, 12, 11], [0, 16, 0], [-9, 0, -5.5], skin('sentinel_body')),
        P('core', [4, 4, 1], [0, 16, 0], [-2, 4, -6.5], skin('sentinel_core')),
        P('head', [8, 10, 8], [0, 28, -2], [-4, 0, -6], skin('sentinel_body', 'sentinel_face'), 'head'),
        P('armL', [4, 30, 6], [-11, 28, 0], [-2, -28, -3], skin('sentinel_body'), 'golemArm'),
        P('armR', [4, 30, 6], [11, 28, 0], [-2, -28, -3], skin('sentinel_body'), 'golemArm')],
    },
    shambler: {
      name: 'Shambler', hp: 20, w: 0.6, h: 1.95, speed: 2.5, hostile: true, damage: 3, range: 35, burns: true, huntsSettlers: true,
      drops: [[270, 0, 2]],
      parts: [P('legL', [4, 12, 4], [-2, 12, 0], [-2, -12, -2], skin('shamb_pants'), 'legA'),
        P('legR', [4, 12, 4], [2, 12, 0], [-2, -12, -2], skin('shamb_pants'), 'legB'),
        P('body', [8, 12, 4], [0, 12, 0], [-4, 0, -2], skin('shamb_shirt')),
        P('head', [8, 8, 8], [0, 24, 0], [-4, 0, -4], skin('shamb_skin', 'shamb_face'), 'head'),
        P('armL', [4, 12, 4], [-6, 22, 0], [-2, -10, -2], skin('shamb_skin'), 'reach'),
        P('armR', [4, 12, 4], [6, 22, 0], [-2, -10, -2], skin('shamb_skin'), 'reach')],
    },
    spider: {
      name: 'Spider', hp: 16, w: 1.4, h: 0.9, speed: 3.2, hostile: true, damage: 2, range: 16, spider: true, drops: [[273, 0, 2]],
      parts: [P('thorax', [6, 6, 6], [0, 5, 0], [-3, 0, -3], skin('spider_body')),
        P('abdomen', [10, 8, 12], [0, 4, 3], [-5, 0, 0], skin('spider_body')),
        P('head', [8, 8, 8], [0, 4, -3], [-4, 0, -8], skin('spider_body', 'spider_face'), 'head'),
        ...[-2, -0.7, 0.7, 2].flatMap((z, i) => {
          const spread = [0.7, 0.25, -0.25, -0.7][i];
          return [P('legR' + i, [14, 2, 2], [3, 7, z], [0, -1, -1], skin('spider_leg'), 'spider' + i, [0, spread, -0.55]),
            P('legL' + i, [14, 2, 2], [-3, 7, z], [-14, -1, -1], skin('spider_leg'), 'spider' + (i + 4), [0, -spread, 0.55])];
        })],
    },
    archer: {
      name: 'Bone Archer', hp: 20, w: 0.6, h: 1.99, speed: 2.5, hostile: true, ranged: true, range: 16, burns: true,
      drops: [[275, 0, 2], [276, 0, 2]],
      parts: [P('legL', [2, 12, 2], [-2, 12, 0], [-1, -12, -1], skin('bone_body'), 'legA'),
        P('legR', [2, 12, 2], [2, 12, 0], [-1, -12, -1], skin('bone_body'), 'legB'),
        P('body', [8, 12, 4], [0, 12, 0], [-4, 0, -2], skin('bone_body')),
        P('head', [8, 8, 8], [0, 24, 0], [-4, 0, -4], skin('bone_skull', 'skull_face'), 'head'),
        P('hood', [9, 8.5, 4], [0, 24, 0], [-4.5, 0, 1], skin('hood'), 'head'),
        P('hoodTop', [9, 1.5, 9], [0, 24, 0], [-4.5, 8, -4.5], skin('hood'), 'head'),
        P('armL', [2, 12, 2], [-5, 22, 0], [-1, -10, -1], skin('bone_body'), 'aim'),
        P('armR', [2, 12, 2], [5, 22, 0], [-1, -10, -1], skin('bone_body'), 'aim'),
        P('bow', [1, 1, 14], [-5, 22, 0], [-0.5, -11, -7], skin('log_side'), 'aim')],
    },
    puffcap: {
      name: 'Puffcap', hp: 20, w: 0.6, h: 1.4, speed: 2.6, hostile: true, exploder: true, range: 16, drops: [[278, 0, 2]],
      parts: [...legs4([3, 4, 3], 4, 2, 2, skin('puff_stalk')),
        P('stalk', [6, 10, 5], [0, 4, 0], [-3, 0, -2.5], skin('puff_stalk', 'puff_face')),
        P('cap', [12, 5, 12], [0, 14, 0], [-6, 0, -6], skin('puff_cap')),
        P('capTop', [8, 2, 8], [0, 19, 0], [-4, 0, -4], skin('puff_cap'))],
    },
  };
  // --- Nether mobs ---
  // The Cinder: a molten core ringed by glowing rods, hovering in fortresses. It shoots
  // bursts of three fireballs and drops Cinder Rods. Fire and lava don't hurt it.
  CC.MOBS.cinder = {
    name: 'Cinder', hp: 20, w: 0.6, h: 1.8, speed: 2.4, hostile: true, flies: true, fireproof: true, range: 48, damage: 6,
    blaster: true, drops: [], killDrops: [[360, 0, 1]],
    parts: [P('head', [8, 8, 8], [0, 20, 0], [-4, 0, -4], skin('cinder_core', 'cinder_face'), 'head'),
      ...[0, 1, 2].flatMap(ring => [0, 1, 2, 3].map(k => P('rod' + ring + k, [2, 8, 2], [0, 16 - ring * 6, 0], [-1, -4, -1 - (9 - ring)],
        skin('cinder_rod_block'), 'orbit', null, { orbit: [k * Math.PI / 2 + ring * 0.6, ring % 2 ? -1.6 : 1.8] })))],
  };
  // The Ashen Shambler: charred figures that wander the Nether in groups, carrying gold swords.
  // They leave you alone unless you hit one, and then the whole group comes for you.
  CC.MOBS.ashen = {
    name: 'Ashen Shambler', hp: 20, w: 0.6, h: 1.95, speed: 2.3, neutral: true, pack: true, fireproof: true, damage: 5,
    drops: [[270, 0, 1], [259, 0, 1]],
    parts: [P('legL', [4, 12, 4], [-2, 12, 0], [-2, -12, -2], skin('ash_skin'), 'legA'),
      P('legR', [4, 12, 4], [2, 12, 0], [-2, -12, -2], skin('ash_skin'), 'legB'),
      P('body', [8, 12, 4], [0, 12, 0], [-4, 0, -2], skin('ash_cloth')),
      P('head', [8, 8, 8], [0, 24, 0], [-4, 0, -4], skin('ash_skin', 'ash_face'), 'head'),
      P('armL', [4, 12, 4], [-6, 22, 0], [-2, -10, -2], skin('ash_skin'), 'legB'),
      P('armR', [4, 12, 4], [6, 22, 0], [-2, -10, -2], skin('ash_skin'), 'swordArm'),
      P('sword', [1, 2, 12], [6, 22, 0], [-0.5, -11, -12], skin('gold_bar'), 'swordArm')],
  };
  // The Ashbone: a tall, soot-black skeleton that guards fortresses with a stone sword.
  // Its hits wither you: your health drains for a while afterwards.
  const ABONE = skin('ashbone_bone');
  CC.MOBS.ashbone = {
    name: 'Ashbone', hp: 20, w: 0.7, h: 2.4, speed: 2.7, hostile: true, fireproof: true, damage: 8, wither: 10, range: 16,
    drops: [[257, 0, 1], [276, 0, 2]], rare: [[393, 0.04]],
    parts: [P('legL', [3, 15, 3], [-2, 15, 0], [-1.5, -15, -1.5], ABONE, 'legA'), P('legR', [3, 15, 3], [2, 15, 0], [-1.5, -15, -1.5], ABONE, 'legB'),
      P('body', [9, 14, 5], [0, 15, 0], [-4.5, 0, -2.5], ABONE),
      P('head', [9, 9, 9], [0, 29, 0], [-4.5, 0, -4.5], skin('ashbone_skull', 'ashbone_face'), 'head'),
      P('armL', [3, 15, 3], [-6, 27, 0], [-1.5, -13, -1.5], ABONE, 'legB'),
      P('armR', [3, 15, 3], [6, 27, 0], [-1.5, -13, -1.5], ABONE, 'swordArm'),
      P('sword', [1, 2, 14], [6, 27, 0], [-0.5, -14, -14], skin('stone'), 'swordArm')],
  };
  // The Weeper: a huge pale floater over the lava seas. It wails, and from far away it
  // spits slow fireballs that explode. Hit a fireball back at it to bring it down.
  CC.MOBS.weeper = {
    name: 'Weeper', hp: 10, w: 4, h: 4, speed: 1.6, hostile: true, flies: true, fireproof: true, weeper: true, range: 64,
    drops: [[394, 0, 1], [278, 0, 2]],
    parts: [P('body', [64, 64, 64], [0, 6, 0], [-32, 0, -32], skin('weeper_skin', 'weeper_face'), null, null, { when: m => !(m.charging > 0.5) }),
      P('bodyFire', [64, 64, 64], [0, 6, 0], [-32, 0, -32], skin('weeper_skin', 'weeper_face_fire'), null, null, { when: m => m.charging > 0.5 }),
      ...[[-20, -20], [0, -22], [20, -20], [-22, 0], [0, 0], [22, 0], [-20, 20], [0, 22], [20, 20]].map(([x, z], k) =>
        P('tent' + k, [4, 14 + (k * 7) % 12, 4], [x, 8, z], [-2, -14 - (k * 7) % 12, -2], skin('weeper_skin'), 'tentacle', null, { tent: k }))],
  };
  // Magma blobs: bouncing lumps of hot rock. Big ones split into smaller ones when they die.
  CC.MOBS.magma = {
    name: 'Magma Blob', hp: 16, w: 0.51, h: 0.51, speed: 2.6, hostile: true, fireproof: true, hop: true, blob: true, range: 16, damage: 3,
    drops: [],
    parts: [P('body', [8, 8, 8], [0, 0, 0], [-4, 0, -4], skin('magma_skin', 'magma_face'))],
  };
  // The Blight: a three-headed skeletal horror raised from Ashbone Skulls and soul sand.
  // It wakes over 10 seconds, bursts out with an explosion, then circles above you firing
  // withering skulls from all three heads. Below half health its bones harden: arrows glance off.
  const BLIGHT = skin('ashbone_bone');
  CC.MOBS.blight = {
    name: 'The Blight', hp: 300, w: 0.9, h: 3.5, speed: 3.2, hostile: true, boss: true, flies: true, fireproof: true, heavy: true, range: 64,
    drawScale: 1.4, drops: [[398, 1, 1]],
    parts: [P('spine', [3, 18, 3], [0, 8, 0], [-1.5, 0, -1.5], BLIGHT),
      P('rib1', [12, 2, 3], [0, 22, 0], [-6, 0, -1.5], BLIGHT), P('rib2', [10, 2, 3], [0, 18, 0], [-5, 0, -1.5], BLIGHT), P('rib3', [8, 2, 3], [0, 14, 0], [-4, 0, -1.5], BLIGHT),
      P('shoulders', [22, 3, 3], [0, 26, 0], [-11, 0, -1.5], BLIGHT),
      P('head', [8, 8, 8], [0, 29, 0], [-4, 0, -4], skin('ashbone_skull', 'ashbone_face'), 'head'),
      P('headL', [6, 6, 6], [-10, 27, 0], [-3, 0, -3], skin('ashbone_skull', 'ashbone_face'), 'head'),
      P('headR', [6, 6, 6], [10, 27, 0], [-3, 0, -3], skin('ashbone_skull', 'ashbone_face'), 'head')],
  };
  // A boat: not alive, but built like a mob so it can be hit, saved and ridden.
  const PLANK = skin('planks');
  CC.MOBS.boat = {
    name: 'Boat', hp: 4, w: 1.3, h: 0.55, speed: 0, vehicle: true, heavy: true, drops: [[389, 1, 1]],
    parts: [P('floor', [14, 2, 22], [0, 0, 0], [-7, 1, -11], PLANK),
      P('left', [2, 5, 22], [0, 0, 0], [-9, 2, -11], PLANK), P('right', [2, 5, 22], [0, 0, 0], [7, 2, -11], PLANK),
      P('front', [14, 5, 2], [0, 0, 0], [-7, 2, -13], PLANK), P('back', [14, 5, 2], [0, 0, 0], [-7, 2, 11], PLANK)],
  };
  const PASSIVE = ['pig', 'cow', 'sheep', 'chicken'];


  // ------------------------------------------------------------------ mob ---
  class Mob {
    constructor(type, x, y, z) {
      this.type = type; this.def = CC.MOBS[type];
      this.x = x; this.y = y; this.z = z; this.vx = 0; this.vy = 0; this.vz = 0;
      this.hw = this.def.w / 2; this.h = this.def.h;
      this.hp = this.def.hp;
      this.yaw = this.wantYaw = Math.random() * TAU; this.headYaw = 0; this.headPitch = 0;
      this.onGround = false; this.inWater = false;
      this.phase = 0; this.walk = 0; this.swing = 0;
      this.hurt = 0; this.invuln = 0; this.dead = 0; this.knock = 0;
      this.wander = Math.random() * 3; this.moving = false; this.panic = 0;
      this.attackCD = 0; this.aggro = false; this.burnT = 0; this.peak = y;
      this.light = [1, 0]; this.lightT = Math.random() * 0.5; this.sky = true;
      this.target = null; this.revenge = null;
      this.pass = !!this.def.settler;            // settlers walk through doors
      this.age = 0;                  // negative while a baby; counts up to 0, then it's grown
      this.love = 0; this.breedCD = 0;
      this.fuse = 0; this.stuck = 0; this.lastX = x; this.lastZ = z; this.detour = 0;
      if (this.def.blob) this.setSize(2);
    }

    get baby() { return this.age < 0; }
    // Magma blobs come in sizes 1, 2 and 4: bigger means more health, a bigger hop and a harder hit.
    setSize(s) { this.size = s; this.hw = this.def.w / 2 * s; this.h = this.def.h * s; this.hp = s * s; return this; }
    setBaby() { this.age = -1200; this.hw = this.def.w / 4; this.h = this.def.h / 2; }

    // Returns false when the mob should be removed.
    update(ctx, dt) {
      const d = this.def, p = ctx.player, w = ctx.world;
      if (this.dead && this.def.custom) return this.def.custom.call(this, ctx, dt);   // big bosses die their own way
      if (this.dead) { this.dead += dt; this.physics(ctx, dt, 0); return this.dead < 0.8; }
      this.clock = (this.clock || 0) + dt;
      this.hurt = Math.max(0, this.hurt - dt); this.invuln -= dt; this.attackCD -= dt;
      this.swing = Math.max(0, this.swing - dt * 3); this.knock -= dt;
      this.love = Math.max(0, this.love - dt); this.breedCD -= dt;
      if (this.age < 0 && (this.age += dt) >= 0) { this.age = 0; this.hw = d.w / 2; this.h = d.h; }
      if ((this.lightT -= dt) <= 0) {
        this.lightT = 0.5;
        this.light = lightAt(w, this.x, this.y + this.h * 0.6, this.z, ctx.isNight());
        this.sky = CC.openSky(w, this.x, this.y + this.h, this.z);
        if (this.love > 0) ctx.particles('heart_p', this.x, this.y + this.h, this.z, 1, 0.6);
      }
      if (d.vehicle) return this.vehicleUpdate(ctx, dt);
      if (d.custom) return d.custom.call(this, ctx, dt);
      if (d.boss) return this.bossUpdate(ctx, dt);
      if (d.pre && d.pre.call(this, ctx, dt) === false) return false;
      const pdist = Math.hypot(p.x - this.x, p.z - this.z);

      // Monsters give up when far away (they respawn closer).
      if (d.hostile && !d.boss && !d.persist && (pdist > 64 || (pdist > 32 && Math.random() < dt * 0.025) || !ctx.hostileAllowed())) return false;

      // On fire (from fire blocks, lava or fireballs): 1 damage a second until it goes out.
      if (this.fireT > 0 && !d.fireproof) {
        this.fireT -= dt; if (this.inWater) this.fireT = 0;
        if ((this.fireDmgT = (this.fireDmgT || 0) + dt) >= 1) { this.fireDmgT = 0; this.damage(1, null, ctx); ctx.particles('spark', this.x, this.y + this.h * 0.6, this.z, 3, 0.6); }
      }

      // Undead burn in sunlight.
      if (d.burns && !ctx.isNight() && this.sky && !this.inWater) {
        if ((this.burnT += dt) >= 1) { this.burnT = 0; this.damage(1, null, ctx); ctx.sound('fizz', this); ctx.particles('smoke', this.x, this.y + this.h, this.z, 3, 0.4); }
      }

      this.target = this.pickTarget(ctx);
      let speed = 0, goal = null;
      const t = this.target;

      if (this.sitting) {
        this.lookAt(p, dt);
      } else if (t && !d.golem && !d.hostile && !d.tame && !d.neutral) {
        // (no passive mob attacks)
      } else if (t) {
        const tdx = t.x - this.x, tdz = t.z - this.z, td = Math.hypot(tdx, tdz), tdy = t.y - this.y;
        this.lookAt(t, dt);
        if (d.weeper) {
          // Hang high above, keep its distance, and lob an exploding fireball every few seconds.
          const see = sees(w, this.x, this.y + 2.5, this.z, t.x, t.y + 1.6, t.z);
          this.flyY = t.y + 7 + Math.sin(this.clock * 0.4) * 3;
          if (td > 36 || !see) { goal = t; speed = d.speed; }
          else { this.wantYaw = Math.atan2(-tdx, -tdz) + Math.sin(this.clock * 0.3) * 0.6; speed = td < 16 ? -d.speed * 0.5 : d.speed * 0.2; }
          if (see && td < 60 && this.attackCD <= 0) {
            this.charging = (this.charging || 0) + dt;
            if (this.charging > 1) { this.charging = 0; this.attackCD = 3 + Math.random() * 2; ctx.weeperShot(this, t); }
          } else if (!see) this.charging = 0;
          if (Math.random() < dt * 0.1) ctx.sound('moan', this);
        } else if (d.blaster) {
          // Hover above and around the target; every few seconds, glow and fire three fireballs.
          const see = sees(w, this.x, this.y + 1.4, this.z, t.x, t.y + (t.h || 1.6) * 0.6, t.z);
          this.flyY = t.y + 2 + Math.sin(this.clock * 0.9) * 1.2;
          if (td > 10 || !see) { goal = t; speed = d.speed; }
          else { this.wantYaw = Math.atan2(-tdx, -tdz) + Math.sin(this.clock * 0.5) * 1.2; speed = d.speed * 0.3; }
          if (td < 1.6 && Math.abs(tdy) < 2 && this.attackCD <= 0) this.melee(t, ctx);
          else if (see && td < 30) {
            if (this.burst > 0) {
              if ((this.burstT -= dt) <= 0) { this.burstT = 0.3; this.burst--; ctx.fireball(this, t); }
            } else if (this.attackCD <= 0) {
              this.charging = (this.charging || 0) + dt;
              if (this.charging > 1) { this.charging = 0; this.burst = 3; this.burstT = 0; this.attackCD = 3 + Math.random() * 2; }
            }
          }
        } else
        if (d.ranged) {
          // Keep a comfortable distance and shoot when there's a clear line.
          const see = sees(w, this.x, this.y + this.h * 0.85, this.z, t.x, t.y + (t.h || 1.6) * 0.8, t.z);
          if (td > 12 || !see) { goal = t; speed = d.speed; }
          else if (td < 6) { this.wantYaw = Math.atan2(tdx, tdz); speed = d.speed * 0.8; }
          else { this.wantYaw = Math.atan2(-tdx, -tdz) + (Math.sin(this.phase * 0.3) > 0 ? 1.4 : -1.4); speed = d.speed * 0.4; }
          if (see && td < 16 && this.attackCD <= 0) {
            this.attackCD = ctx.difficulty() === 'hard' ? 1.2 : 2;
            ctx.shoot(this, t);
          }
        } else if (d.exploder) {
          // Creep up, then stop, hiss and swell; walking away cancels it.
          const see = sees(w, this.x, this.y + 1, this.z, t.x, t.y + 1, t.z);
          if (this.fuse > 0 || (td < 3 && see)) {
            if (this.fuse === 0) ctx.sound('hiss', this);
            this.fuse += dt;
            if (td > 7) this.fuse = 0;
            if (this.fuse >= 1.5) { ctx.explode(this.x, this.y + 0.6, this.z, 3, this); this.dead = 1; this.hp = 0; return false; }
          } else { goal = t; speed = d.speed; }
        } else {
          goal = t; speed = d.speed * (d.golem ? 1 : d.tame ? 1.2 : 1);
          const reach = this.hw + (t.hw || 0.3) + 0.8;
          if (td < reach && tdy > -1.5 && tdy < this.h && this.attackCD <= 0) this.melee(t, ctx);
          if (d.spider && this.onGround && td > 2 && td < 5 && Math.random() < dt * 1.2) {   // pounce
            this.vy = 6.5; this.vx = tdx / td * 7; this.vz = tdz / td * 7; this.knock = 0.4;
          }
        }
        if (d.hostile && Math.random() < dt * 0.15) ctx.sound('grunt', this);
      } else if (this.panic > 0) {
        this.panic -= dt;
        if ((this.wander -= dt) <= 0) { this.wander = 0.8 + Math.random(); this.wantYaw = Math.random() * TAU; }
        speed = d.speed * 1.6;
      } else {
        goal = this.idleGoal(ctx, dt);
        speed = goal ? d.speed * (goal.fast ? 1 : 0.6) : 0;
        if (!goal) {
          if ((this.wander -= dt) <= 0) {
            this.moving = !this.moving && Math.random() < 0.6;
            this.wander = this.moving ? 1.5 + Math.random() * 3 : 2 + Math.random() * 5;
            if (this.moving) this.wantYaw = Math.random() * TAU;
          }
          speed = this.moving ? d.speed * 0.5 : 0;
          if (pdist < 8 && Math.random() < 0.3) this.lookAt(p, dt); else { this.headYaw *= 1 - Math.min(1, dt * 3); this.headPitch *= 1 - Math.min(1, dt * 3); }
        }
      }
      if (this.fuse > 0 && (!t || !d.exploder)) this.fuse = Math.max(0, this.fuse - dt);
      if (this.trading) { speed = 0; this.lookAt(p, dt); }

      if (goal) {
        if (this.detour > 0) this.detour -= dt;
        else this.wantYaw = Math.atan2(-(goal.x - this.x), -(goal.z - this.z));
        if (Math.hypot(goal.x - this.x, goal.z - this.z) < (goal.near || 0.6)) speed = 0;
      }

      // Turn smoothly toward where we want to go.
      const turn = ((this.wantYaw - this.yaw) % TAU + TAU * 1.5) % TAU - Math.PI;
      this.yaw += Math.max(-dt * 7, Math.min(dt * 7, turn));

      // Don't walk off big drops (unless chasing someone up close).
      if (speed && this.onGround && !(t && Math.hypot(t.x - this.x, t.z - this.z) < 3)) {
        const ax = this.x - Math.sin(this.yaw) * (this.hw + 0.5), az = this.z - Math.cos(this.yaw) * (this.hw + 0.5);
        let floor = false;
        for (let k = 0; k <= 3 && !floor; k++) {
          const id = w.get(Math.floor(ax), Math.floor(this.y) - k, Math.floor(az));
          floor = CC.SOLID[id] || CC.FLUID[id] === 1;
        }
        if (!floor) { speed = 0; this.wantYaw += Math.PI; this.wander = 0.5; this.detour = 0.6; }
      }
      // Stuck against something while trying to get somewhere: try a sideways detour.
      if (goal && speed && (this.stuckT = (this.stuckT || 0) + dt) > 1.5) {
        this.stuckT = 0;
        if (Math.hypot(this.x - this.lastX, this.z - this.lastZ) < 0.5) { this.wantYaw += (Math.random() < 0.5 ? 1 : -1) * (0.8 + Math.random()); this.detour = 1.2; }
        this.lastX = this.x; this.lastZ = this.z;
      }
      this.physics(ctx, dt, speed, t);
      return true;
    }

    // Who (if anyone) should this mob go after right now?
    pickTarget(ctx) {
      const d = this.def, p = ctx.player;
      const alive = e => e && !e.dead && (e !== p || ctx.alive());
      const near = (e, r) => alive(e) && dist2(e, this) < r * r && Math.abs(e.y - this.y) < (d.weeper ? 48 : 12);
      const canPlayer = ctx.canTarget();
      if (this.revenge && near(this.revenge, 24) && (this.revenge !== p || canPlayer)) return this.revenge;
      this.revenge = null;
      if (d.neutral) return null;                                   // only fights back (handled by revenge above)
      if (d.hostile) {
        const dark = ctx.isNight() || !this.sky;
        if (d.spider && !dark && !this.aggro) return null;
        if (canPlayer && near(p, d.range)) return p;
        if (d.huntsSettlers) return ctx.nearest(this, 24, m => m.def.settler);
        return null;
      }
      if (d.golem) {
        if (this.angry > 0 && canPlayer && near(p, 24)) return p;
        return ctx.nearest(this, 16, m => m.def.hostile && !m.def.exploder);
      }
      if (d.tame && this.tamed) {
        if (this.sitting) return null;
        const foe = ctx.ownerFoe();
        return foe && near(foe, 16) && !foe.def.exploder && !foe.tamed ? foe : null;
      }
      if (d.tame && !this.tamed && Math.random() < 0.002) this.hunting = ctx.nearest(this, 12, m => m.type === 'rabbit');
      if (this.hunting && near(this.hunting, 16)) return this.hunting;
      return null;
    }

    // What a calm mob wants to walk to: home, its owner, a parent, a mate, or you holding its food.
    idleGoal(ctx, dt) {
      const d = this.def, p = ctx.player;
      if (d.settler) return this.settlerGoal(ctx);
      if (d.golem && this.home) {
        if (dist2(this, this.home) > 22 * 22) return { x: this.home.x, z: this.home.z, near: 4 };
        return null;
      }
      if (this.tamed) {
        const pd = Math.hypot(p.x - this.x, p.z - this.z);
        if (pd > 14 && p.onGround && ctx.alive()) {                         // catch up by teleporting
          this.x = p.x + (Math.random() - 0.5) * 2; this.z = p.z + (Math.random() - 0.5) * 2; this.y = p.y + 0.1;
          return null;
        }
        if (pd > 5) return { x: p.x, z: p.z, near: 2.5, fast: true };
      }
      if (this.love > 0) {
        const mate = ctx.nearest(this, 8, m => m.type === this.type && m !== this && m.love > 0 && !m.baby);
        if (mate) {
          if (dist2(mate, this) < 1.6 * 1.6) ctx.breed(this, mate);
          return { x: mate.x, z: mate.z, near: 0.8 };
        }
      }
      if (this.baby && !this.tamed) {
        const parent = ctx.nearest(this, 10, m => m.type === this.type && !m.baby);
        if (parent && dist2(parent, this) > 9) return { x: parent.x, z: parent.z, near: 2 };
      }
      if (d.breed && ctx.alive()) {
        const s = ctx.heldItem();
        if (s && d.breed.includes(s.id) && Math.hypot(p.x - this.x, p.z - this.z) < 10) { this.lookAt(p, dt); return { x: p.x, z: p.z, near: 2 }; }
      }
      if (d.shy && ctx.alive() && Math.hypot(p.x - this.x, p.z - this.z) < 6 && !(ctx.heldItem() && d.breed.includes(ctx.heldItem().id))) {
        return { x: this.x * 2 - p.x, z: this.z * 2 - p.z, fast: true };
      }
      return null;
    }

    // Settlers head home at night, avoid monsters, and wander the village by day.
    settlerGoal(ctx) {
      const threat = ctx.nearest(this, 8, m => m.def.hostile && !m.dead);
      if (threat) return { x: this.x * 2 - threat.x, z: this.z * 2 - threat.z, fast: true };
      if (!this.home) return null;
      const b = this.box, inside = b && this.x >= b[0] && this.x <= b[2] + 1 && this.z >= b[1] && this.z <= b[3] + 1;
      if (ctx.isNight()) {
        if (!inside) return Math.hypot(this.x - this.doorOut.x, this.z - this.doorOut.z) > 1 ? { x: this.doorOut.x, z: this.doorOut.z, near: 0.7 } : { x: this.doorIn.x, z: this.doorIn.z, near: 0.3 };
        return { x: this.home.x, z: this.home.z, near: 0.8 };
      }
      if (inside) return Math.hypot(this.x - this.doorIn.x, this.z - this.doorIn.z) > 0.8 ? { x: this.doorIn.x, z: this.doorIn.z, near: 0.4 } : { x: this.doorOut.x, z: this.doorOut.z, near: 0.4 };
      if (!this.stroll || Math.random() < 0.002) {
        const c = this.center || this.home;
        this.stroll = { x: c.x + (Math.random() - 0.5) * 36, z: c.z + (Math.random() - 0.5) * 36, near: 1.5 };
      }
      if (Math.hypot(this.stroll.x - this.x, this.stroll.z - this.z) < 1.5) { if (Math.random() < 0.01) this.stroll = null; return null; }
      return this.stroll;
    }

    melee(t, ctx) {
      const d = this.def;
      this.attackCD = d.golem ? 1.2 : 1;
      this.swing = 1;
      let dmg = this.size ? [0, 3, 4, 0, 6][this.size] : d.damage || 2;
      if (d.golem) dmg = 7 + Math.floor(Math.random() * 15);
      if (t === ctx.player) {
        ctx.hurtPlayer(d.golem ? dmg : ctx.scaleDamage(dmg), d.name, this.x, this.z, this);
        if (d.wither) ctx.witherPlayer(d.wither);
        if (d.golem) ctx.player.vy = 9;
      } else if (t.damage(dmg, this, ctx) && d.golem) t.vy = 9;
    }

    lookAt(p, dt) {
      const hy = Math.atan2(-(p.x - this.x), -(p.z - this.z));
      let rel = ((hy - this.yaw) % TAU + TAU * 1.5) % TAU - Math.PI;
      rel = Math.max(-1.2, Math.min(1.2, rel));
      this.headYaw += (rel - this.headYaw) * Math.min(1, dt * 8);
      const pitch = Math.atan2(((p.y || 0) + 1.5) - (this.y + this.h), Math.hypot(p.x - this.x, p.z - this.z));
      this.headPitch += (Math.max(-0.8, Math.min(0.8, -pitch)) - this.headPitch) * Math.min(1, dt * 8);
    }

    bossUpdate(ctx, dt) {
      const d = this.def, w = ctx.world, p = ctx.player;
      if (!ctx.hostileAllowed()) return false;
      // Waking up: it hangs still, gathering health, then bursts free.
      if (this.spawnT > 0) {
        this.spawnT -= dt; this.invuln = 1; this.vx = this.vz = this.vy = 0;
        this.hp = Math.max(1, Math.round(d.hp * (1 - this.spawnT / 10)));
        this.charging = Math.floor(this.clock * 6) % 2;
        if (this.spawnT <= 0) { this.spawnT = 0; this.hp = d.hp; this.charging = 0; ctx.explode(this.x, this.y + 1.5, this.z, 7, this); }
        return true;
      }
      this.armored = this.hp <= d.hp / 2;
      if ((this.regenT = (this.regenT || 0) + dt) >= 1) { this.regenT = 0; this.hp = Math.min(d.hp, this.hp + 1); }
      const t = ctx.canTarget() && Math.hypot(p.x - this.x, p.z - this.z) < d.range ? p : null;
      this.target = t;
      let speed = 0;
      if (t) {
        // Circle around and above you (closer and lower once its bones have hardened).
        this.orbit = (this.orbit || Math.random() * 6) + dt * 0.35;
        const r = this.armored ? 6 : 10, gx = t.x + Math.cos(this.orbit) * r, gz = t.z + Math.sin(this.orbit) * r;
        this.flyY = t.y + (this.armored ? 2.5 : 5);
        this.wantYaw = Math.atan2(-(gx - this.x), -(gz - this.z));
        speed = Math.min(d.speed, Math.hypot(gx - this.x, gz - this.z) * 1.5);
        this.lookAt(t, dt);
        this.mainT = (this.mainT || 0) - dt; this.sideT = (this.sideT || 0) - dt;
        if (this.mainT <= 0 && CC.sees(w, this.x, this.y + 3.3, this.z, t.x, t.y + 1.5, t.z)) { this.mainT = ctx.difficulty() === 'hard' ? 1.2 : 2; ctx.bossShot(this, t, 0); }
        if (this.sideT <= 0) { this.sideT = 3 + Math.random(); ctx.bossShot(this, t, Math.random() < 0.5 ? -1 : 1); }
      } else { this.flyY = this.y; if ((this.wander -= dt) <= 0) { this.wander = 3; this.wantYaw = Math.random() * TAU; } speed = 1; }
      let rel = ((this.wantYaw - this.yaw) % TAU + TAU * 1.5) % TAU - Math.PI;
      this.yaw += Math.max(-dt * 3, Math.min(dt * 3, rel));
      const wall = (() => { this.physics(ctx, dt, speed, t); return this.lastWall; })();
      // Hemmed in? It smashes its way out.
      if ((this.breakT = (this.breakT || 0) - dt) <= 0 && CC.bodyHits(w, this.x, this.y, this.z, this.hw + 0.3, this.h + 0.3)) { this.breakT = 1; ctx.bossBreak(this); }
      return true;
    }

    // Boats float on water and are steered by whoever rides them (this.input: fwd, back, left, right).
    vehicleUpdate(ctx, dt) {
      const w = ctx.world, inp = this.input || {};
      this.input = null;
      const turn = ((inp.left ? 1 : 0) - (inp.right ? 1 : 0)) * 2.4 * dt;
      this.yaw += turn; this.turned = turn;
      const wy = Math.floor(this.y + 0.25), here = w.get(Math.floor(this.x), wy, Math.floor(this.z)), below = w.get(Math.floor(this.x), wy - 1, Math.floor(this.z));
      const afloat = CC.FLUID[here] === 1 || CC.FLUID[below] === 1;
      const push = ((inp.fwd ? 1 : 0) - (inp.back ? 0.5 : 0)) * (afloat ? 9 : 1.2);
      this.vx += (-Math.sin(this.yaw) * push - this.vx * (afloat ? 0.9 : 6)) * dt;
      this.vz += (-Math.cos(this.yaw) * push - this.vz * (afloat ? 0.9 : 6)) * dt;
      if (afloat) { const c = CC.flowVector(w, this.x, this.y + 0.1, this.z) || CC.flowVector(w, this.x, this.y - 0.5, this.z); if (c) { this.vx += c[0] * 3 * dt; this.vz += c[1] * 3 * dt; } }
      if (CC.FLUID[here] === 1) this.vy = Math.min(this.vy + 30 * dt, 2);            // bob back up to the surface
      else if (CC.FLUID[below] === 1 && this.y - wy < 0.3) this.vy *= Math.max(0, 1 - 8 * dt);
      else this.vy -= 25 * dt;
      moveBox(w, this, this.vx * dt, this.vy * dt, this.vz * dt);
      this.walk = 0;
      return true;
    }

    physics(ctx, dt, speed, target) {
      const w = ctx.world, d = this.def;
      if (d.hop && speed && this.onGround) this.vy = d.blob ? 5.5 + (this.size || 1) * 0.9 : 5.5;                     // rabbits move in hops
      const mul = d.hop && this.onGround && !this.dead ? 0 : 1;
      const fx = -Math.sin(this.yaw) * speed * mul, fz = -Math.cos(this.yaw) * speed * mul;
      const grip = Math.min(1, (this.knock > 0 ? 1 : this.onGround ? 10 : d.hop ? 6 : 2) * dt);
      this.vx += (fx - this.vx) * grip;
      this.vz += (fz - this.vz) * grip;
      const at = w.get(Math.floor(this.x), Math.floor(this.y + 0.4), Math.floor(this.z));
      this.inWater = CC.FLUID[at] === 1;
      if (!d.fireproof && !this.dead) {
        if (CC.FLUID[at] === 2 && (this.lavaT = (this.lavaT || 0) + dt) > 0.5) { this.lavaT = 0; this.invuln = 0; this.damage(4, null, ctx); this.fireT = 8; }
        if (at === B.FIRE || w.get(Math.floor(this.x), Math.floor(this.y + 0.1), Math.floor(this.z)) === B.FIRE) this.fireT = Math.max(this.fireT || 0, 8);
      }
      if (d.flies) {                                                // hover toward the height it wants
        const want = this.dead ? -4 : Math.max(-2.5, Math.min(2.5, ((this.flyY === undefined ? this.y : this.flyY) - this.y) * 2));
        this.vy += (want - this.vy) * Math.min(1, dt * 4);
      } else this.vy -= 30 * dt;
      if (this.inWater) { this.vy = Math.min(this.vy + 44 * dt, 2.2); const c = CC.flowVector(w, this.x, this.y + 0.4, this.z); if (c) { this.vx += c[0] * 4 * dt; this.vz += c[1] * 4 * dt; } }
      if (d.flutter && !this.onGround) this.vy = Math.max(this.vy, -3);
      const wasGround = this.onGround;
      const wall = moveBox(w, this, this.vx * dt, this.vy * dt, this.vz * dt);
      if (wall && speed) {
        if (d.spider && target) this.vy = 3.5;                     // spiders climb walls
        else if (this.onGround || this.inWater) this.vy = 8.4;     // hop up one block
      }
      if (this.onGround) {
        const fell = this.peak - this.y;
        if (!wasGround && fell > 3.5 && !d.flutter && !d.heavy && !this.inWater) this.damage(Math.floor(fell - 3), null, ctx);
        this.peak = this.y;
      } else if (this.y > this.peak || this.inWater) this.peak = this.y;
      const v = Math.hypot(this.vx, this.vz);
      this.walk += (Math.min(1, v / 2) - this.walk) * Math.min(1, dt * 8);
      this.phase += v * dt * 3.2;
    }

    // Take damage. from: a Mob, { x, z, player: true } for the player, or null. Returns true if it landed.
    damage(amount, from, ctx, knockMul) {
      if (this.dead || this.invuln > 0) return false;
      if (this.def.dmgMul) amount *= this.def.dmgMul.call ? this.def.dmgMul.call(this, from) : this.def.dmgMul;
      this.hp -= amount; this.hurt = 0.35; this.invuln = 0.5;
      if (from) {
        const dx = this.x - from.x, dz = this.z - from.z, l = Math.hypot(dx, dz) || 1, k = this.def.heavy ? 0 : 6 * (knockMul || 1);
        this.vx = dx / l * k; this.vz = dz / l * k; if (k) this.vy = 5.5; this.knock = 0.35;
        this.aggro = true;
        const attacker = from.player ? ctx.player : from instanceof Mob ? from : null;
        if (attacker && (this.def.hostile || this.def.golem || this.def.tame || this.def.neutral) && attacker !== this) this.revenge = attacker;
        if (from.player) ctx.hitByPlayer(this);
      }
      if (this.sitting) this.sitting = false;
      if (!this.def.hostile && !this.def.golem && !this.def.neutral && !(this.def.tame && this.revenge)) { this.panic = 5; this.wander = 0; }
      ctx.sound('mobhurt', this);
      if (this.hp <= 0) {
        this.dead = 1e-4;
        if (!this.baby) {
          let drops = typeof this.def.drops === 'function' ? this.def.drops(this) : this.def.drops;
          if (this.def.killDrops && from && from.player) drops = drops.concat(this.def.killDrops);
          if (this.def.rare && from && from.player) for (const [id, chance] of this.def.rare) if (Math.random() < chance) ctx.spawnDrop({ id, count: 1, dmg: 0 }, this.x, this.y + 0.5, this.z);
          if (this.def.blob && this.size >= 2 && Math.random() < 0.3) ctx.spawnDrop({ id: 395, count: 1, dmg: 0 }, this.x, this.y + 0.3, this.z);   // some drops only come from a player's kill
          for (const [id, lo, hi] of drops) {
            const n = lo + Math.floor(Math.random() * (hi - lo + 1 + ((from && from.looting) || 0)));   // Looting: a few more
            if (n > 0) ctx.spawnDrop({ id, count: n, dmg: 0 }, this.x, this.y + 0.5, this.z);
          }
        }
        if (this.def.blob && this.size > 1) {
          for (let n = 2 + Math.floor(Math.random() * 3); n > 0; n--) {
            const c = ctx.addMob('magma', this.x + (Math.random() - 0.5) * this.hw, this.y + 0.2, this.z + (Math.random() - 0.5) * this.hw);
            c.setSize(this.size / 2); c.vy = 4;
          }
        }
        ctx.onKill(this, from);
      }
      return true;
    }

    // Draw calls for this mob. cam: camera position.
    draws(cam, renderer, out) {
      const d = this.def;
      M.at(BASE, this.x - cam.x, this.y - cam.y - (this.sitting ? 0.18 : 0), this.z - cam.z);
      M.turnY(BASE, this.yaw);
      if (this.dead && !d.custom) M.turnZ(BASE, Math.min(1, this.dead * 4) * Math.PI / 2);
      if (this.baby) M.grow(BASE, 0.5, 0.5, 0.5);
      if (this.size) M.grow(BASE, this.size, this.size, this.size);
      if (d.drawScale) M.grow(BASE, d.drawScale, d.drawScale, d.drawScale);
      if (this.fuse > 0) { const s = 1 + this.fuse * 0.12 + Math.sin(this.fuse * 30) * 0.02; M.grow(BASE, s, 1 + this.fuse * 0.05, s); }
      const sw = Math.sin(this.phase) * 0.8 * this.walk, hurt = this.hurt > 0 || this.dead ? 1 : 0;
      const flash = (this.fuse > 0 && Math.floor(this.fuse * 6) % 2) || (this.charging > 0.5 && Math.floor(this.clock * 10) % 2) ? 1 : 0;
      for (const part of d.parts) {
        if (part.when && !part.when(this)) continue;
        let rx = part.r[0], ry = part.r[1], rz = part.r[2];
        const a = part.a;
        if (a === 'legA') rx += sw;
        else if (a === 'legB') rx -= sw;
        else if (a === 'head') { rx += this.headPitch; ry += this.headYaw; }
        else if (a === 'reach') rx += 1.45 + Math.sin(this.phase * 0.5) * 0.06 - Math.sin(this.swing * Math.PI) * 0.6;
        else if (a === 'aim') rx += this.target ? 1.5 : sw * 0.5;
        else if (a === 'golemArm') rx += this.swing > 0 ? -Math.sin(this.swing * Math.PI) * 1.8 : sw * 0.6;
        else if (a === 'orbit') ry += part.orbit[0] + this.clock * part.orbit[1];
        else if (a === 'tentacle') rx += Math.sin(this.clock * 2 + part.tent * 1.3) * 0.3;
        else if (typeof a === 'function') { const t = a(this, sw, part); rx += t[0]; ry += t[1]; rz += t[2]; }
        else if (a === 'swordArm') rx += (this.target ? 0.9 : sw * 0.6) - Math.sin(this.swing * Math.PI) * 1.2;
        else if (a === 'tail') rx += this.tamed ? 0.5 - Math.min(0.4, (20 - this.hp) * 0.03) : 0;
        else if (a === 'wingL' || a === 'wingR') rz += (this.onGround ? 0 : Math.abs(Math.sin(this.phase * 6 + performance.now() / 60)) * 0.9) * (a === 'wingL' ? -1 : 1);
        else if (a && a.startsWith('spider')) {
          const i = +a.slice(6), s = Math.sin(this.phase * 1.4 + i * 1.6) * 0.35 * this.walk;
          ry += s; rz += Math.abs(s) * (i < 4 ? 1 : -1) * 0.6;
        }
        if (this.sitting) {
          if (part.back) rx -= 1.3;
          if (a === 'body') rx -= 0.35;
          if (a === 'tail') rx += 0.8;
        }
        const r = record(out, this.light, hurt, flash), m = r.model;
        m.set(BASE);
        M.move(m, part.p[0] / 16, part.p[1] / 16, part.p[2] / 16);
        if (this.baby && a === 'head') M.grow(m, 1.4, 1.4, 1.4);
        if (ry) M.turnY(m, ry);
        if (rx) M.turnX(m, rx);
        if (rz) M.turnZ(m, rz);
        M.move(m, part.f[0] / 16, part.f[1] / 16, part.f[2] / 16);
        // Each part's mesh is built once and remembered (per outfit, for parts whose tiles depend on the mob).
        if (typeof part.t === 'function') {
          const variant = this.prof || '';
          r.mesh = (part.meshes || (part.meshes = {}))[variant] || (part.meshes[variant] = renderer.boxMesh(this.type + '.' + part.n + '.' + variant, part.s[0], part.s[1], part.s[2], part.t(this)));
        } else r.mesh = part.mesh || (part.mesh = renderer.boxMesh(this.type + '.' + part.n, part.s[0], part.s[1], part.s[2], part.t));
      }
      if (d.drawExtra) d.drawExtra.call(this, cam, renderer, out);
    }

    // Extra state that's saved with the world.
    saveExtra() {
      const e = {};
      for (const k of ['prof', 'level', 'xp', 'offers', 'home', 'doorIn', 'doorOut', 'box', 'center', 'tamed', 'sitting', 'sheared', 'village', 'size', 'carry', 'pillar']) if (this[k] !== undefined) e[k] = this[k];
      if (this.age < 0) e.age = Math.round(this.age);
      return e;
    }
  }
  CC.Mob = Mob;
  CC._ent = { record, cubeMesh, T, P, skin, M, moveBox, lightAt, sees, rayBox, LIGHT_GLOW, LIGHT_DIM, get BASE() { return BASE; } };

  // ----------------------------------------------------------------- arrow ---
  class Arrow {
    // fire: true makes it a fireball (flies straight, sets things alight, never sticks).
    constructor(x, y, z, vx, vy, vz, shooter, crit, fire) {
      this.x = x; this.y = y; this.z = z; this.vx = vx; this.vy = vy; this.vz = vz;
      this.shooter = shooter; this.crit = crit; this.fire = !!fire; this.stuck = false; this.age = 0;
      this.light = [1, 0];
    }
    update(ctx, dt, ents) {
      this.age += dt;
      if (this.stuck) {
        // Arrows the player shot can be picked back up.
        const p = ctx.player;
        if (this.shooter === p && !this.noPickup && ctx.alive() && this.age > 0.5 && Math.abs(p.x - this.x) < 1.2 && Math.abs(p.z - this.z) < 1.2 && Math.abs(p.y + 0.9 - this.y) < 1.6) {
          if (ctx.creative() || ctx.give({ id: I.ARROW, count: 1, dmg: 0 }) === 0) { ctx.sound('pop'); return false; }
        }
        return this.age < 60;
      }
      const w = ctx.world;
      if (!this.fire) {
        this.vy -= 20 * dt;
        const drag = Math.pow(0.99, dt * 20);
        this.vx *= drag; this.vy *= drag; this.vz *= drag;
      } else if (Math.random() < dt * 20) ctx.particles(this.skull ? 'ash' : 'smoke', this.x, this.y, this.z, 1, 0.2);
      const v = Math.hypot(this.vx, this.vy, this.vz), step = v * dt;
      const dx = this.vx / v, dy = this.vy / v, dz = this.vz / v;
      const block = CC.raycast(w, this.x, this.y, this.z, dx, dy, dz, step);
      const limit = block && CC.SOLID[block.id] ? block.t : step;
      // Did it hit a mob or the player before the block?
      let hit = ents.raycast(this.x, this.y, this.z, dx, dy, dz, limit, m => m !== this.shooter);
      const p = ctx.player;
      if (this.shooter !== p && ctx.alive() && !ctx.creative()) {
        const t = rayBox(this.x, this.y, this.z, dx, dy, dz, limit, p.x - p.hw, p.y, p.z - p.hw, p.x + p.hw, p.y + p.h, p.z + p.hw);
        if (t !== null && (!hit || t < hit.t)) hit = { player: true, t };
      }
      if (this.blast && (hit || (block && CC.SOLID[block.id]))) {
        // A Weeper's fireball bursts. Sent back into a Weeper, it brings it down in one hit.
        const t = hit ? hit.t : block.t;
        const bx = this.x + dx * t, by = this.y + dy * t, bz = this.z + dz * t;
        if (hit && hit.mob && hit.mob.def.weeper && this.deflected) { hit.mob.invuln = 0; hit.mob.damage(1000, { x: bx, z: bz, player: true }, ctx); ctx.returned(); }
        else if (hit && hit.player) { ctx.hurtPlayer(ctx.scaleDamage(this.skull ? 8 : 6), this.shooter.def ? this.shooter.def.name : 'fireball', bx - dx, bz - dz, this.shooter.def ? this.shooter : null); if (this.skull) ctx.witherPlayer(10); }
        else if (hit && hit.mob && this.skull && !hit.mob.def.boss) hit.mob.damage(8, this.shooter, ctx);
        ctx.explode(bx - dx * 0.3, by - dy * 0.3, bz - dz * 0.3, 1, this.shooter && this.shooter.def ? this.shooter : null);
        if (!this.skull) for (let k = 0; k < 4; k++) ctx.placeFire(Math.floor(bx + Math.random() * 3 - 1.5), Math.floor(by + Math.random() * 2 - 0.5), Math.floor(bz + Math.random() * 3 - 1.5));
        return false;
      }
      if (hit && this.fire) {                              // fireball: 5 damage and sets the target alight
        if (hit.player) { ctx.hurtPlayer(ctx.scaleDamage(5), this.shooter.def.name, this.x - dx, this.z - dz, this.shooter); ctx.ignitePlayer(5); }
        else if (!hit.mob.def.fireproof) { hit.mob.damage(5, this.shooter, ctx, 0.4); hit.mob.fireT = 5; }
        return false;
      }
      if (this.fire && block && CC.SOLID[block.id]) {
        const fx = block.x + block.nx, fy = block.y + block.ny, fz = block.z + block.nz;
        ctx.placeFire(fx, fy, fz);
        return false;
      }
      if (hit && hit.mob && hit.mob.def.dodge && !this.fire) { hit.mob.def.dodge.call(hit.mob, ctx); return this.y > -20; }
      if (hit && hit.mob && hit.mob.armored && !this.fire) { ctx.sound('step', this); return false; }   // glances off
      if (hit) {
        let dmg = Math.ceil(v / 10);
        if (this.crit) dmg += Math.floor(Math.random() * (dmg / 2 + 2));
        if (this.powerL) dmg = Math.ceil(dmg * (1 + 0.25 * (this.powerL + 1)));
        if (this.flame && hit.mob && !hit.mob.def.fireproof) hit.mob.fireT = 5;
        if (this.flame && hit.player) ctx.ignitePlayer(5);
        if (hit.player) ctx.hurtPlayer(ctx.scaleDamage(dmg), this.shooter.def ? this.shooter.def.name : 'arrow', this.x - dx, this.z - dz, this.shooter.def ? this.shooter : null);
        else hit.mob.damage(dmg, this.shooter === p ? { x: this.x - dx * 2, z: this.z - dz * 2, player: true, arrow: true } : this.shooter, ctx, 0.6 + (this.punch || 0) * 1.2);
        return false;
      }
      if (block && CC.SOLID[block.id]) {
        this.x += dx * (block.t - 0.05); this.y += dy * (block.t - 0.05); this.z += dz * (block.t - 0.05);
        this.stuck = true; this.age = 0; ctx.sound('step', this);
        return true;
      }
      this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
      if ((this.lt = (this.lt || 0) - dt) <= 0) { this.lt = 0.5; this.light = lightAt(w, this.x, this.y, this.z, ctx.isNight()); }
      return this.y > -20 && this.age < 30;
    }
    draws(cam, renderer, out) {
      const h = Math.hypot(this.vx, this.vz);
      if (!this.stuck) { this.yaw = Math.atan2(-this.vx, -this.vz); this.pitch = Math.atan2(this.vy, h); }
      if (this.fire) {
        const r = record(out, LIGHT_GLOW), m = r.model, s = this.blast ? 12 / 16 : 5 / 16;
        M.at(m, this.x - cam.x, this.y - cam.y, this.z - cam.z);
        M.turnY(m, this.age * 6); M.turnX(m, this.age * 4);
        M.grow(m, s, s, s); M.move(m, -0.5, -0.5, -0.5);
        r.mesh = this.skull ? cubeMesh(renderer, 'skullball', 16, T('ashbone_face')) : cubeMesh(renderer, 'fireball', 16, T('fireball'));
        return;
      }
      const r = record(out, this.light), m = r.model;
      M.at(m, this.x - cam.x, this.y - cam.y, this.z - cam.z);
      M.turnY(m, this.yaw); M.turnX(m, this.pitch);
      M.move(m, -0.5 / 16, -0.5 / 16, -8 / 16);
      if (!meshCache.has('arrow')) { const t = T('log_side'); meshCache.set('arrow', renderer.boxMesh('arrow', 1, 1, 9, [t, t, t, t, t, T('flint')])); }
      r.mesh = meshCache.get('arrow');
    }
  }
  function rayBox(ox, oy, oz, dx, dy, dz, maxT, x0, y0, z0, x1, y1, z1) {
    const lo = [x0, y0, z0], hi = [x1, y1, z1], o = [ox, oy, oz], d = [dx, dy, dz];
    let t0 = 0, t1 = maxT;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo[k] || o[k] > hi[k]) return null; continue; }
      let a = (lo[k] - o[k]) / d[k], b = (hi[k] - o[k]) / d[k];
      if (a > b) { const t = a; a = b; b = t; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) return null;
    }
    return t0;
  }

  // ------------------------------------------------------------- particles ---
  class Particle {
    constructor(tile, x, y, z, spread, size) {
      this.tile = tile; this.x = x; this.y = y; this.z = z;
      const a = Math.random() * TAU, s = Math.random() * spread;
      this.vx = Math.cos(a) * s; this.vz = Math.sin(a) * s; this.vy = (Math.random() * 1.2 + 0.4) * spread;
      this.life = this.max = 0.6 + Math.random() * 0.8; this.size = size || 2;
      this.grav = tile === 'smoke' || tile === 'heart_p' ? -1.5 : tile === 'ash' ? 0.35 : 14;
      if (tile === 'ash') this.life = this.max = 3 + Math.random() * 3;   // Nether ash drifts down slowly
    }
    update(ctx, dt) {
      this.life -= dt;
      this.vy -= this.grav * dt;
      this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
      this.vx *= 0.96; this.vz *= 0.96;
      if (this.grav > 0 && CC.SOLID[ctx.world.get(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z))]) { this.vy = 0; this.vx = this.vz = 0; this.y = Math.floor(this.y) + 1; }
      return this.life > 0;
    }
    draws(cam, renderer, out) {
      const s = this.size * (this.tile === 'smoke' ? 0.6 + (1 - this.life / this.max) * 1.4 : this.life / this.max);
      const r = record(out, this.tile === 'spark' ? LIGHT_GLOW : LIGHT_DIM), m = r.model;
      M.at(m, this.x - cam.x, this.y - cam.y, this.z - cam.z);
      M.grow(m, s / 16, s / 16, s / 16);
      M.move(m, -0.5, -0.5, -0.5);
      const t = typeof this.tile === 'number' ? this.tile : T(this.tile);
      r.mesh = cubeMesh(renderer, 'p' + t, 1, t);
    }
  }

  // ------------------------------------------------- experience and TNT ---
  // Glowing orbs that drift toward the player and add experience when touched.
  class Orb {
    constructor(x, y, z, value) {
      this.x = x; this.y = y; this.z = z; this.value = value; this.age = 0;
      const a = Math.random() * TAU;
      this.vx = Math.cos(a) * 2; this.vz = Math.sin(a) * 2; this.vy = 3 + Math.random() * 2;
      this.hw = 0.1; this.h = 0.2; this.onGround = false;
    }
    update(ctx, dt) {
      this.age += dt;
      const p = ctx.player, dx = p.x - this.x, dy = p.y + 0.9 - this.y, dz = p.z - this.z, d = Math.hypot(dx, dy, dz);
      if (ctx.alive() && d < 7 && this.age > 0.4) {
        const pull = (1 - d / 7) * 40 * dt;
        this.vx += dx / d * pull; this.vy += dy / d * pull + 18 * dt * (1 - d / 7); this.vz += dz / d * pull;
        if (d < 1.1) { ctx.addXp(this.value); return false; }
      }
      this.vy -= 18 * dt;
      const f = Math.pow(this.onGround ? 0.01 : 0.5, dt);
      this.vx *= f; this.vz *= f;
      moveBox(ctx.world, this, this.vx * dt, this.vy * dt, this.vz * dt);
      return this.age < 300;
    }
    draws(cam, renderer, out) {
      const s = 0.14 + Math.min(0.12, this.value * 0.01) + Math.sin(this.age * 6) * 0.02, t = T('xp');
      const r = record(out, LIGHT_GLOW), m = r.model;
      M.at(m, this.x - cam.x, this.y - cam.y + 0.15, this.z - cam.z);
      M.turnY(m, this.age * 2);
      M.grow(m, s, s, s);
      M.move(m, -0.5, -0.5, -0.5);
      r.mesh = cubeMesh(renderer, 'xp', 16, t);
    }
  }
  // Lit TNT: falls, flashes, then explodes.
  class Primed {
    constructor(x, y, z, fuse) {
      this.x = x; this.y = y; this.z = z; this.fuse = fuse; this.vx = 0; this.vy = 4; this.vz = 0;
      this.hw = 0.49; this.h = 0.98; this.onGround = false;
    }
    update(ctx, dt) {
      this.vy -= 30 * dt;
      moveBox(ctx.world, this, 0, this.vy * dt, 0);
      if ((this.fuse -= dt) <= 0) { ctx.explode(this.x, this.y + 0.5, this.z, 4, null); return false; }
      return true;
    }
    draws(cam, renderer, out) {
      const s = this.fuse < 0.4 ? 1 + (0.4 - this.fuse) * 0.5 : 1;
      const r = record(out, LIGHT_TNT, 0, Math.floor(this.fuse * 5) % 2), m = r.model;
      M.at(m, this.x - cam.x, this.y - cam.y + 0.49 * (1 - s), this.z - cam.z);
      M.grow(m, s, s, s);
      M.move(m, -0.5, 0, -0.5);
      r.mesh = renderer.handMesh(B.TNT);
    }
  }

  // -------------------------------------------------------------- bobber ---
  // The end of a fishing line. In water it waits a while, then dips under (a bite);
  // reeling in during a bite catches something.
  class Bobber {
    constructor(owner, x, y, z, vx, vy, vz) {
      this.owner = owner; this.x = x; this.y = y; this.z = z; this.vx = vx; this.vy = vy; this.vz = vz;
      this.hw = 0.1; this.h = 0.2; this.onGround = false; this.age = 0;
      this.wait = 5 + Math.random() * 20; this.bite = 0; this.inWater = false;
    }
    update(ctx, dt) {
      const w = ctx.world, p = this.owner;
      this.age += dt;
      if (this.gone || Math.hypot(p.x - this.x, p.y - this.y, p.z - this.z) > 32) return false;
      const fx = Math.floor(this.x), fz = Math.floor(this.z);
      this.inWater = CC.FLUID[w.get(fx, Math.floor(this.y + 0.05), fz)] === 1;
      if (this.inWater) {
        const surface = Math.floor(this.y + 0.05) + (CC.FLUID[w.get(fx, Math.floor(this.y + 0.05) + 1, fz)] === 1 ? 1 : 0.88);
        this.vy += ((surface - this.y) * 30 - this.vy * 6) * dt;
        this.vx *= Math.max(0, 1 - 4 * dt); this.vz *= Math.max(0, 1 - 4 * dt);
        if (this.bite > 0) {
          this.bite -= dt; this.vy = -1.5;
          if (this.bite <= 0) this.wait = Math.max(1, 5 + Math.random() * 20 - 5 * (this.lure || 0));   // got away
        } else if ((this.wait -= dt) <= 0) {
          this.bite = 0.9;
          ctx.particles('spark', this.x, this.y + 0.2, this.z, 6, 0.6);
          ctx.sound('pop', this);
        } else if (this.wait < 2 && Math.random() < dt * 6) ctx.particles('spark', this.x + (Math.random() - 0.5) * this.wait, this.y + 0.15, this.z + (Math.random() - 0.5) * this.wait, 1, 0.2);
      } else this.vy -= 18 * dt;
      moveBox(w, this, this.vx * dt, this.vy * dt, this.vz * dt);
      if (this.onGround) { this.vx *= 0.5; this.vz *= 0.5; }
      return true;
    }
    draws(cam, renderer, out) {
      const r = record(out, LIGHT_GLOW), m = r.model;
      M.at(m, this.x - cam.x, this.y - cam.y, this.z - cam.z);
      M.grow(m, 0.16, 0.16, 0.16);
      M.move(m, -0.5, 0, -0.5);
      r.mesh = cubeMesh(renderer, 'bobber', 16, T('bobber'));
      // The line: a sagging row of dots from the rod tip to the float.
      const p = this.owner, yaw = p.yaw;
      const hx = p.x - Math.sin(yaw) * 0.6 - Math.cos(yaw) * 0.35, hy = p.y + p.eye - 0.1, hz = p.z - Math.cos(yaw) * 0.6 + Math.sin(yaw) * 0.35;
      const dist = Math.hypot(this.x - hx, this.y - hy, this.z - hz), n = Math.min(40, Math.ceil(dist * 4));
      for (let i = 1; i < n; i++) {
        const t = i / n, sag = Math.sin(t * Math.PI) * Math.min(1.2, dist * 0.08);
        const q = record(out, LIGHT_GLOW), mm = q.model;
        M.at(mm, hx + (this.x - hx) * t - cam.x, hy + (this.y + 0.1 - hy) * t - sag - cam.y, hz + (this.z - hz) * t - cam.z);
        M.grow(mm, 0.025, 0.025, 0.025);
        q.mesh = cubeMesh(renderer, 'fline', 16, T('obsidian'));
      }
    }
  }

  // --------------------------------------------------------- dropped item ---
  class Drop {
    constructor(stack, x, y, z, vx, vy, vz, delay) {
      this.stack = stack;
      this.x = x; this.y = y; this.z = z; this.vx = vx || 0; this.vy = vy || 0; this.vz = vz || 0;
      this.hw = 0.125; this.h = 0.25; this.age = 0; this.delay = delay === undefined ? 0.5 : delay;
      this.spin = Math.random() * TAU; this.light = [1, 0]; this.lightT = 0; this.onGround = false;
    }
    update(ctx, dt, ents) {
      const w = ctx.world;
      this.age += dt; this.delay -= dt;
      if (this.age > 300) return false;
      if ((this.lightT -= dt) <= 0) {
        this.lightT = 2; this.light = lightAt(w, this.x, this.y, this.z, ctx.isNight());
        // Matching items lying close together merge into one stack.
        for (const o of ents.drops) {
          if (o !== this && o.stack.count && o.stack.id === this.stack.id && (o.stack.dmg || 0) === (this.stack.dmg || 0) &&
              Math.abs(o.x - this.x) < 0.8 && Math.abs(o.y - this.y) < 0.8 && Math.abs(o.z - this.z) < 0.8 &&
              this.stack.count + o.stack.count <= CC.maxStack(this.stack.id)) { this.stack.count += o.stack.count; o.stack.count = 0; }
        }
      }
      if (!this.stack.count) return false;
      const inWater = CC.FLUID[w.get(Math.floor(this.x), Math.floor(this.y + 0.1), Math.floor(this.z))] === 1;
      this.vy = inWater ? Math.min(this.vy + 20 * dt, 1) : this.vy - 18 * dt;
      if (inWater) { const c = CC.flowVector(w, this.x, this.y + 0.1, this.z); if (c) { this.vx += c[0] * 5 * dt; this.vz += c[1] * 5 * dt; } }
      const f = Math.pow(this.onGround ? 0.002 : 0.4, dt);
      this.vx *= f; this.vz *= f;
      if (boxHits(w, this.x, this.y, this.z, this.hw, this.h)) this.y = Math.floor(this.y) + 1.01;   // pushed out of blocks
      moveBox(w, this, this.vx * dt, this.vy * dt, this.vz * dt);
      const p = ctx.player;
      if (this.delay <= 0 && ctx.alive() && Math.abs(p.x - this.x) < 1.4 && Math.abs(p.z - this.z) < 1.4 && this.y > p.y - 0.8 && this.y < p.y + 2.2) {
        const left = ctx.give(this.stack);
        if (left < this.stack.count) ctx.sound('pop');
        this.stack.count = left;
        if (!left) return false;
      }
      return true;
    }
    draws(cam, renderer, out) {
      const id = this.stack.id, flat = CC.isFlat(id);
      const copies = this.stack.count > 16 ? 3 : this.stack.count > 1 ? 2 : 1;
      for (let k = 0; k < copies; k++) {
        const r = record(out, this.light), m = r.model, s = flat ? 0.4 : 0.25;
        M.at(m, this.x - cam.x + k * 0.07, this.y - cam.y + 0.12 + Math.sin(this.age * 2.2 + this.spin) * 0.06 + k * 0.05, this.z - cam.z + k * 0.05);
        M.turnY(m, this.age * 1.6 + this.spin);
        M.grow(m, s, s, s);
        M.move(m, -0.5, 0, -0.5);
        r.mesh = renderer.handMesh(id);
      }
    }
  }

  // -------------------------------------------------------------- manager ---
  CC.Entities = class {
    constructor() { this.mobs = []; this.drops = []; this.arrows = []; this.parts = []; this.orbs = []; this.primed = []; this.bobbers = []; this.others = []; this.out = []; this.spawnT = 2; }

    update(ctx, dt, radius) {
      const p = ctx.player, r2 = radius * radius;
      const near = e => (e.x - p.x) ** 2 + (e.z - p.z) ** 2 < r2 && ctx.world.chunk(Math.floor(e.x) >> 4, Math.floor(e.z) >> 4);
      this.born = []; this.updating = true;            // mobs born during the update (babies) wait in "born"
      this.mobs = this.mobs.filter(m => (!m.def.always && !near(m)) || m.update(ctx, dt));   // the End's boss and crystals never sleep
      this.updating = false;
      this.mobs.push(...this.born);
      this.drops = this.drops.filter(d => !near(d) || d.update(ctx, dt, this));
      this.arrows = this.arrows.filter(a => !near(a) || a.update(ctx, dt, this));
      this.parts = this.parts.filter(q => q.update(ctx, dt));
      this.orbs = this.orbs.filter(o => !near(o) || o.update(ctx, dt));
      this.primed = this.primed.filter(t => t.update(ctx, dt));
      this.bobbers = this.bobbers.filter(b => b.update(ctx, dt));
      this.others = this.others.filter(o => o.update(ctx, dt, this));
      if ((this.spawnT -= dt) <= 0) { this.spawnT = 1; this.spawn(ctx, radius); }
    }

    addDrop(stack, x, y, z, vx, vy, vz, delay) {
      if (vx === undefined) { const a = Math.random() * TAU; vx = Math.cos(a) * 1.5; vz = Math.sin(a) * 1.5; vy = 3.5; }
      this.drops.push(new Drop(stack, x, y, z, vx, vy, vz, delay));
    }
    addMob(type, x, y, z) { const m = new Mob(type, x, y, z); (this.updating ? this.born : this.mobs).push(m); return m; }
    addArrow(x, y, z, vx, vy, vz, shooter, crit, fire) { const a = new Arrow(x, y, z, vx, vy, vz, shooter, crit, fire); this.arrows.push(a); return a; }
    // Drop experience as a few orbs (bigger amounts make bigger orbs).
    addXp(x, y, z, amount) {
      for (const v of [11, 7, 3, 1]) while (amount >= v && this.orbs.length < 200) { this.orbs.push(new Orb(x, y, z, v)); amount -= v; }
    }
    addPrimed(x, y, z, fuse) { this.primed.push(new Primed(x, y, z, fuse)); }
    addOther(e) { this.others.push(e); return e; }
    addBobber(owner, x, y, z, vx, vy, vz) { const b = new Bobber(owner, x, y, z, vx, vy, vz); this.bobbers.push(b); return b; }
    particles(tile, x, y, z, n, spread, size) {
      for (let i = 0; i < n && this.parts.length < 400; i++) this.parts.push(new Particle(tile, x, y, z, spread || 1, size));
    }
    nearest(from, r, test) {
      let best = null, bd = r * r;
      for (const m of this.mobs) {
        if (m === from || m.dead || !test(m)) continue;
        const d = dist2(m, from);
        if (d < bd && Math.abs(m.y - from.y) < 10) { bd = d; best = m; }
      }
      return best;
    }

    // Natural spawning. Animals appear in groups; monsters in the dark.
    spawn(ctx, radius) {
      if (ctx.world.kind === 'nether') return this.spawnNether(ctx, radius);
      if (ctx.world.kind === 'end') return this.spawnEnd && this.spawnEnd(ctx, radius);
      const w = ctx.world, p = ctx.player, gen = w.gen;
      let passive = 0, hostile = 0;
      for (const m of this.mobs) if (m.def.hostile) hostile++; else if (!m.def.settler && !m.def.golem && !m.tamed) passive++;
      const spot = (minD, maxD) => {
        const a = Math.random() * TAU, d = minD + Math.random() * Math.min(maxD - minD, radius - minD);
        const x = Math.floor(p.x + Math.cos(a) * d), z = Math.floor(p.z + Math.sin(a) * d);
        return w.chunk(x >> 4, z >> 4) ? [x, z] : null;
      };
      const free = (x, y, z) => !CC.SOLID[w.get(x, y, z)] && !CC.SOLID[w.get(x, y + 1, z)] && CC.FLUID[w.get(x, y, z)] !== 1;

      if (passive < 12 && Math.random() < 0.35) {
        const s = spot(24, 64);
        if (s) {
          // Find the ground under any trees.
          let y = -1, ground = 0;
          for (let yy = H - 2; yy > CC.SEA; yy--) {
            const id = w.get(s[0], yy, s[1]);
            if (id === B.GRASS || id === B.SNOW || id === B.SAND) { y = yy; ground = id; break; }
            if (CC.SOLID[id] && !CC.LEAF[id] && !CC.LOGS[id]) break;
          }
          gen.column(s[0], s[1]);
          const biome = gen.biome;
          if (y > 0 && free(s[0], y + 1, s[1]) && !CC.Villages.inside(gen, s[0], s[1])) {
            let type, n = 2 + Math.floor(Math.random() * 3);
            if (ground === B.GRASS) type = biome === 1 && Math.random() < 0.3 ? 'wolf' : Math.random() < 0.15 ? 'rabbit' : PASSIVE[Math.floor(Math.random() * PASSIVE.length)];
            else if (ground === B.SNOW) type = Math.random() < 0.5 ? 'wolf' : 'rabbit';
            else if (ground === B.SAND && biome === 2) type = 'rabbit';
            if (type === 'wolf') n = 2 + Math.floor(Math.random() * 3);
            if (type) {
              for (let i = 0; i < n; i++) {
                const x = s[0] + Math.floor(Math.random() * 5) - 2, z = s[1] + Math.floor(Math.random() * 5) - 2;
                if (w.get(x, y, z) === ground && free(x, y + 1, z)) {
                  const m = this.addMob(type, x + 0.5, y + 1.01, z + 0.5);
                  if (Math.random() < 0.1) m.setBaby();
                }
              }
            }
          }
        }
      }

      if (ctx.hostileAllowed() && hostile < 10 && Math.random() < 0.6) {
        for (let tries = 0; tries < 4; tries++) {
          const s = spot(20, 44);
          if (!s) continue;
          const [x, z] = s, top = w.surface(x, z);
          let y;
          if (Math.random() < 0.5) {                      // on the surface, at night
            if (!ctx.isNight() || CC.LEAF[w.get(x, top, z)]) continue;
            y = top;
          } else {                                       // somewhere in a cave
            y = 5 + Math.floor(Math.random() * Math.max(1, Math.min(top - 8, p.y + 16) - 5));
            if (CC.openSky(w, x, y + 1, z)) continue;
          }
          if (!CC.SOLID[w.get(x, y, z)] || !free(x, y + 1, z)) continue;
          if (blockLight(w, x, y + 1, z) > 0) continue;   // monsters only appear in total darkness (no lamp light at all)
          if (Math.hypot(x - p.x, z - p.z) < 20) continue;
          const roll = Math.random();
          this.addMob(roll < 0.08 ? 'voidwalker' : roll < 0.33 ? 'shambler' : roll < 0.6 ? 'archer' : roll < 0.83 ? 'puffcap' : 'spider', x + 0.5, y + 1.01, z + 0.5);
          break;
        }
      }
    }

    // Nether spawning: Ashen Shamblers wander in groups anywhere; Cinders appear inside fortresses.
    spawnNether(ctx, radius) {
      const w = ctx.world, p = ctx.player, gen = w.gen;
      let ashen = 0, cinders = 0, ashbones = 0, weepers = 0, blobs = 0;
      for (const m of this.mobs) {
        if (m.type === 'ashen') ashen++; if (m.type === 'cinder') cinders++; if (m.type === 'ashbone') ashbones++;
        if (m.type === 'weeper') weepers++; if (m.type === 'magma') blobs++;
      }
      const ground = (x, z, yLo, yHi) => {
        for (let tries = 0; tries < 6; tries++) {
          const y = yLo + Math.floor(Math.random() * (yHi - yLo));
          for (let yy = y; yy > yLo - 10 && yy > 1; yy--) {
            if (CC.SOLID[w.get(x, yy, z)] && !CC.SOLID[w.get(x, yy + 1, z)] && !CC.SOLID[w.get(x, yy + 2, z)] && CC.FLUID[w.get(x, yy + 1, z)] !== 2) return yy + 1;
          }
        }
        return -1;
      };
      if (ashen < 8 && Math.random() < 0.3) {
        const a = Math.random() * TAU, d = 20 + Math.random() * Math.min(30, radius - 20);
        const x = Math.floor(p.x + Math.cos(a) * d), z = Math.floor(p.z + Math.sin(a) * d);
        if (w.chunk(x >> 4, z >> 4)) {
          const y = ground(x, z, Math.max(CC.NETHER_LAVA + 1, Math.floor(p.y) - 16), Math.min(120, Math.floor(p.y) + 16));
          if (y > 0) for (let k = 0; k < 2 + Math.floor(Math.random() * 3); k++) this.addMob('ashen', x + 0.5 + Math.random() * 2 - 1, y + 0.01, z + 0.5 + Math.random() * 2 - 1);
        }
      }
      if (ctx.hostileAllowed() && weepers < 2 && Math.random() < 0.05) {
        const a = Math.random() * TAU, d = 28 + Math.random() * 28;
        const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, y = 40 + Math.random() * 50;
        if (w.chunk(Math.floor(x) >> 4, Math.floor(z) >> 4) && !CC.bodyHits(w, x, y - 2, z, 3, 8) && !CC.Fortresses.inside(gen, x, y, z)) this.addMob('weeper', x, y, z);
      }
      if (ctx.hostileAllowed() && blobs < 4 && Math.random() < 0.08) {
        const a = Math.random() * TAU, d = 20 + Math.random() * Math.min(30, radius - 20);
        const x = Math.floor(p.x + Math.cos(a) * d), z = Math.floor(p.z + Math.sin(a) * d);
        if (w.chunk(x >> 4, z >> 4)) {
          const y = ground(x, z, Math.max(CC.NETHER_LAVA + 1, Math.floor(p.y) - 16), Math.min(120, Math.floor(p.y) + 16));
          if (y > 0) this.addMob('magma', x + 0.5, y + 0.01, z + 0.5).setSize([1, 2, 4][Math.floor(Math.random() * 3)]);
        }
      }
      if (ctx.hostileAllowed() && (cinders < 6 || ashbones < 5) && Math.random() < 0.35) {
        for (const f of CC.Fortresses.near(gen, p.x, p.z, 48)) {
          const box = f.boxes[Math.floor(Math.random() * f.boxes.length)];
          const x = box[0] + Math.floor(Math.random() * (box[2] - box[0])), z = box[1] + Math.floor(Math.random() * (box[3] - box[1]));
          if (!w.chunk(x >> 4, z >> 4) || Math.hypot(x - p.x, z - p.z) < 12) continue;
          if (!CC.SOLID[w.get(x, f.y, z)] || CC.SOLID[w.get(x, f.y + 1, z)] || CC.SOLID[w.get(x, f.y + 2, z)]) continue;
          if (ashbones < 5 && (Math.random() < 0.6 || cinders >= 6)) this.addMob('ashbone', x + 0.5, f.y + 1.01, z + 0.5);
          else if (cinders < 6) this.addMob('cinder', x + 0.5, f.y + 1.5, z + 0.5);
          break;
        }
      }
    }

    // First living mob hit by a ray, or null. Returns { mob, t }.
    raycast(ox, oy, oz, dx, dy, dz, maxT, test) {
      let best = null;
      for (const m of this.mobs) {
        if (m.dead || (test && !test(m))) continue;
        const t = rayBox(ox, oy, oz, dx, dy, dz, maxT, m.x - m.hw, m.y, m.z - m.hw, m.x + m.hw, m.y + m.h, m.z + m.hw);
        if (t !== null && (!best || t < best.t)) best = { mob: m, t };
      }
      return best;
    }

    draws(cam, renderer, radius) {
      const out = this.out || (this.out = []), r2 = radius * radius;
      out.length = 0; used = 0;
      for (let k = 0; k < 8; k++) {
        const list = k === 0 ? this.mobs : k === 1 ? this.drops : k === 2 ? this.arrows : k === 3 ? this.parts : k === 4 ? this.orbs : k === 5 ? this.primed : k === 6 ? this.bobbers : this.others;
        for (let i = 0; i < list.length; i++) { const e = list[i]; if ((e.x - cam.x) ** 2 + (e.z - cam.z) ** 2 < r2) e.draws(cam, renderer, out); }
      }
      return out;
    }

    // Animals, villagers, guards and dropped items are saved with the world; monsters are not.
    save() {
      return {
        mobs: this.mobs.filter(m => (!m.def.hostile || m.def.boss || m.def.persist) && !m.dead).map(m => [m.type, +m.x.toFixed(2), +m.y.toFixed(2), +m.z.toFixed(2), m.hp, +m.yaw.toFixed(2), m.saveExtra()]),
        drops: this.drops.map(d => [d.stack.id, d.stack.count, d.stack.dmg || 0, d.stack.ench || 0, +d.x.toFixed(2), +d.y.toFixed(2), +d.z.toFixed(2), Math.round(d.age)]),
      };
    }
    load(data) {
      if (!data) return;
      for (const [type, x, y, z, hp, yaw, extra] of data.mobs || []) {
        if (!CC.MOBS[type]) continue;
        const m = this.addMob(type, x, y, z); m.hp = hp; m.yaw = m.wantYaw = yaw;
        if (extra) {
          Object.assign(m, extra);
          if (m.age < 0) { m.hw = m.def.w / 4; m.h = m.def.h / 2; }
        }
      }
      for (const row of data.drops || []) {
        if (row.length === 7) row.splice(3, 0, 0);                  // older saves had no enchantments
        const [id, count, dmg, ench, x, y, z, age] = row;
        const d = new Drop(Object.assign({ id, count, dmg }, ench ? { ench } : {}), x, y, z, 0, 0, 0, 0); d.age = age; this.drops.push(d);
      }
    }
  };
})();
