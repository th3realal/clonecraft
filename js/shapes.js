'use strict';
// Blocks that aren't whole cubes. Every such block is a list of boxes, measured in
// sixteenths of a block: [x0, y0, z0, x1, y1, z1]. The same boxes are used to draw it,
// to collide with it, to aim at it and to picture it in the inventory.
//
//   shape 4  one fixed box (slabs, doors, beds, ladders, vines, lily pads...)   CC.BOX
//   shape 5  a fixed set of boxes (stairs, fence gates)
//   shape 6  boxes that depend on the neighbours (fences, walls, panes, bars)   CC.CONNECT
//
// This file also holds the movement code shared by the player and mobs, which collides
// with those boxes and steps up onto slabs and stairs without jumping.
(function () {
  const B = CC.B;

  // ---------------------------------------------------------------- shapes ---
  // Stairs: a bottom slab plus a top half on the facing side (facing 0 -z, 1 +z, 2 +x, 3 -x).
  const STAIR_TOP = [[0, 8, 0, 16, 16, 8], [0, 8, 8, 16, 16, 16], [8, 8, 0, 16, 16, 16], [0, 8, 0, 8, 16, 16]];
  const STAIRS = STAIR_TOP.map(top => [[0, 0, 0, 16, 8, 16], top]);
  // Fence gates, along x; turned for gates along z.
  const swap = b => [b[2], b[1], b[0], b[5], b[4], b[3]];
  const GATE_SHUT = [[0, 5, 7, 2, 16, 9], [14, 5, 7, 16, 16, 9], [2, 6, 7, 14, 9, 9], [2, 12, 7, 14, 15, 9], [7, 9, 7, 9, 12, 9]];
  const GATE_OPEN = [[0, 5, 7, 2, 16, 9], [14, 5, 7, 16, 16, 9], [0, 6, 9, 2, 9, 16], [0, 12, 9, 2, 15, 16], [14, 6, 9, 16, 9, 16], [14, 12, 9, 16, 15, 16]];
  const GATES = [GATE_SHUT, GATE_OPEN, GATE_SHUT.map(swap), GATE_OPEN.map(swap)];
  const GATE_COLL = [[[0, 0, 6, 16, 24, 10]], [], [[6, 0, 0, 10, 24, 16]], []];
  const isGate = id => id >= 158 && id <= 161;

  // Connected shapes: a post in the middle and an arm toward each neighbour it joins.
  //   post [lo, hi, top]   arm [w0, w1, y0, y1] (one or more per side)   tall: collision height (fences can't be jumped)
  const PROFILE = {
    1: { post: [6, 10, 16], arms: [[7, 9, 6, 9], [7, 9, 12, 15]], coll: { post: [6, 10], arm: [6, 10], h: 24 } },
    2: { post: [6, 10, 16], arms: [[7, 9, 6, 9], [7, 9, 12, 15]], coll: { post: [6, 10], arm: [6, 10], h: 24 } },
    3: { post: [4, 12, 16], arms: [[5, 11, 0, 13]], coll: { post: [4, 12], arm: [5, 11], h: 24 } },
    4: { post: [7, 9, 16], arms: [[7, 9, 0, 16]], coll: { post: [7, 9], arm: [7, 9], h: 16 } },
    5: { post: [4, 12, 16], arms: [[4, 12, 0, 16]], coll: { post: [4, 12], arm: [4, 12], h: 16 } },   // spire stems
  };
  // Does a connecting block of group g join the neighbour n?
  function joins(g, n) {
    if (!n) return false;
    if (CC.OPAQUE[n] && CC.SHAPE[n] === 0) return true;          // solid full blocks
    const ng = CC.CONNECT[n];
    if (ng === g) return true;
    if (g === 5) return n === B.SPIRE_FLOWER;
    if (g <= 3 && isGate(n)) return true;                          // fences and walls meet gates
    return (g === 3 && ng === 4) || (g === 4 && ng === 3);         // panes meet walls
  }
  // Arm box toward side s (0 -z, 1 +z, 2 +x, 3 -x) for a post spanning lo..hi.
  function arm(s, lo, hi, w0, w1, y0, y1) {
    return s === 0 ? [w0, y0, 0, w1, y1, lo] : s === 1 ? [w0, y0, hi, w1, y1, 16] : s === 2 ? [hi, y0, w0, 16, y1, w1] : [0, y0, w0, lo, y1, w1];
  }
  const SIDES = [[0, -1], [0, 1], [1, 0], [-1, 0]];
  function connected(id, nb, coll) {
    const P = PROFILE[CC.CONNECT[id]], g = CC.CONNECT[id], out = [];
    const lo = coll ? P.coll.post[0] : P.post[0], hi = coll ? P.coll.post[1] : P.post[1], top = coll ? P.coll.h : P.post[2];
    out.push([lo, 0, lo, hi, top, hi]);
    for (let s = 0; s < 4; s++) {
      if (!joins(g, nb(SIDES[s][0], SIDES[s][1]))) continue;
      if (coll) out.push(arm(s, lo, hi, P.coll.arm[0], P.coll.arm[1], 0, P.coll.h));
      else for (const a of P.arms) out.push(arm(s, lo, hi, a[0], a[1], a[2], a[3]));
    }
    return out;
  }

  const ONE = [null];
  // Boxes to draw for block id. nb(dx, dz) returns the id of the horizontal neighbour.
  CC.shapeBoxes = function (id, nb) {
    const shape = CC.SHAPE[id];
    if (shape === 4) { ONE[0] = CC.BOX[id]; return ONE; }
    if (shape === 5) return CC.STAIRS[id] ? STAIRS[CC.STAIRS[id].facing] : GATES[id - 158];
    if (shape === 6) return connected(id, nb, false);
    return null;
  };
  // Boxes to collide with (null = the whole cell).
  CC.collBoxes = function (id, nb) {
    const shape = CC.SHAPE[id];
    if (shape === 4) { ONE[0] = CC.BOX[id]; return ONE; }
    if (shape === 5) return CC.STAIRS[id] ? STAIRS[CC.STAIRS[id].facing] : GATE_COLL[id - 158];
    if (shape === 6) return connected(id, nb, true);
    return null;
  };
  // A little model for the inventory and the hand.
  const ICONS = {
    stairs: STAIRS[3],
    fence: [[2, 0, 6, 6, 16, 10], [10, 0, 6, 14, 16, 10], [0, 6, 7, 16, 9, 9], [0, 12, 7, 16, 15, 9]],
    wall: [[4, 0, 4, 12, 16, 12], [0, 0, 5, 4, 13, 11], [12, 0, 5, 16, 13, 11]],
    pane: [[0, 0, 7, 16, 16, 9]],
  };
  CC.iconBoxes = function (id) {
    if (CC.STAIRS[id]) return ICONS.stairs;
    if (CC.SLAB[id] || (CC.MODEL[id] && CC.SHAPE[id] === 4)) return [CC.BOX[id]];
    if (isGate(id)) return GATE_SHUT;
    const g = CC.CONNECT[id];
    return g === 3 ? ICONS.wall : g === 4 ? ICONS.pane : g ? ICONS.fence : null;
  };

  // -------------------------------------------------------------- collision ---
  // Which solid boxes overlap the area x0..x1, y0..y1, z0..z1? Sets CC.HIT to their combined bounds.
  const HIT = CC.HIT = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  let nbWorld = null, nbX = 0, nbY = 0, nbZ = 0;
  const nbFn = (dx, dz) => nbWorld.get(nbX + dx, nbY, nbZ + dz);
  CC.solidIn = function (world, x0, y0, z0, x1, y1, z1, pass) {
    let hit = false;
    const bx0 = Math.floor(x0), bx1 = Math.floor(x1), by0 = Math.floor(y0) - 1, by1 = Math.floor(y1), bz0 = Math.floor(z0), bz1 = Math.floor(z1);
    for (let by = by0; by <= by1; by++) for (let bz = bz0; bz <= bz1; bz++) for (let bx = bx0; bx <= bx1; bx++) {
      const id = world.get(bx, by, bz);
      if (!CC.SOLID[id] || (pass && (CC.DOOR[id] || isGate(id)))) continue;
      const shape = CC.SHAPE[id];
      if (shape < 4) {                                   // a whole cube
        if (by === by0 || bx + 1 <= x0 || bx >= x1 || by + 1 <= y0 || by >= y1 || bz + 1 <= z0 || bz >= z1) continue;
        if (!hit) { hit = true; HIT.minX = bx; HIT.maxX = bx + 1; HIT.minY = by; HIT.maxY = by + 1; HIT.minZ = bz; HIT.maxZ = bz + 1; }
        else {
          if (bx < HIT.minX) HIT.minX = bx; if (bx + 1 > HIT.maxX) HIT.maxX = bx + 1;
          if (by < HIT.minY) HIT.minY = by; if (by + 1 > HIT.maxY) HIT.maxY = by + 1;
          if (bz < HIT.minZ) HIT.minZ = bz; if (bz + 1 > HIT.maxZ) HIT.maxZ = bz + 1;
        }
        continue;
      }
      nbWorld = world; nbX = bx; nbY = by; nbZ = bz;
      const boxes = CC.collBoxes(id, nbFn);
      for (const b of boxes) {
        const ax0 = bx + b[0] / 16, ay0 = by + b[1] / 16, az0 = bz + b[2] / 16, ax1 = bx + b[3] / 16, ay1 = by + b[4] / 16, az1 = bz + b[5] / 16;
        if (ax1 <= x0 || ax0 >= x1 || ay1 <= y0 || ay0 >= y1 || az1 <= z0 || az0 >= z1) continue;
        if (!hit) { hit = true; HIT.minX = ax0; HIT.maxX = ax1; HIT.minY = ay0; HIT.maxY = ay1; HIT.minZ = az0; HIT.maxZ = az1; }
        else {
          if (ax0 < HIT.minX) HIT.minX = ax0; if (ax1 > HIT.maxX) HIT.maxX = ax1;
          if (ay0 < HIT.minY) HIT.minY = ay0; if (ay1 > HIT.maxY) HIT.maxY = ay1;
          if (az0 < HIT.minZ) HIT.minZ = az0; if (az1 > HIT.maxZ) HIT.maxZ = az1;
        }
      }
    }
    return hit;
  };
  // Is the box of body e (feet at e.y, half-width hw, height h) inside anything solid?
  CC.bodyHits = (world, x, y, z, hw, h, pass) => CC.solidIn(world, x - hw, y, z - hw, x + hw, y + h, z + hw, pass);

  // Move a body one axis at a time, in small steps, stopping at solid boxes.
  // step: how high it can step up without jumping (0.6 = slabs and stairs).
  // Returns true if it ran into a wall.
  const E = 1e-4;
  CC.moveBody = function (world, e, dx, dy, dz, step, wasGround) {
    const n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.4) || 1, hw = e.hw, h = e.h;
    dx /= n; dy /= n; dz /= n;
    let wall = false;
    e.onGround = false;
    const tryStep = () => {
      if (!step || !(wasGround || e.onGround) || HIT.maxY <= e.y || HIT.maxY - e.y > step + 1e-6) return false;
      const ny = HIT.maxY + E;
      if (CC.bodyHits(world, e.x, ny, e.z, hw, h, e.pass)) return false;
      e.y = ny;
      return true;
    };
    for (let i = 0; i < n; i++) {
      if (dy) {
        e.y += dy;
        if (CC.bodyHits(world, e.x, e.y, e.z, hw, h, e.pass)) {
          if (dy < 0) { e.y = HIT.maxY + E; e.onGround = true; } else e.y = HIT.minY - h - E;
          e.vy = 0; dy = 0;
        }
      }
      if (dx) {
        e.x += dx;
        if (CC.bodyHits(world, e.x, e.y, e.z, hw, h, e.pass) && !tryStep()) {
          e.x = dx > 0 ? HIT.minX - hw - E : HIT.maxX + hw + E;
          e.vx = 0; dx = 0; wall = true;
        }
      }
      if (dz) {
        e.z += dz;
        if (CC.bodyHits(world, e.x, e.y, e.z, hw, h, e.pass) && !tryStep()) {
          e.z = dz > 0 ? HIT.minZ - hw - E : HIT.maxZ + hw + E;
          e.vz = 0; dz = 0; wall = true;
        }
      }
    }
    if (!e.onGround && e.vy <= 0 && CC.bodyHits(world, e.x, e.y - 0.02, e.z, hw, h, e.pass)) e.onGround = true;
    return wall;
  };

  // ----------------------------------------------------------------- aiming ---
  // Where does a ray first enter one of a cell's boxes? Returns { t, nx, ny, nz } or null.
  CC.rayCell = function (ox, oy, oz, dx, dy, dz, cx, cy, cz, boxes, maxT) {
    let best = null;
    for (const b of boxes) {
      let t0 = 0, t1 = maxT, ax = 0;
      const lo = [cx + b[0] / 16, cy + b[1] / 16, cz + b[2] / 16], hi = [cx + b[3] / 16, cy + b[4] / 16, cz + b[5] / 16];
      const o = [ox, oy, oz], d = [dx, dy, dz];
      let ok = true;
      for (let k = 0; k < 3 && ok; k++) {
        if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo[k] || o[k] > hi[k]) ok = false; continue; }
        let a = (lo[k] - o[k]) / d[k], c = (hi[k] - o[k]) / d[k];
        if (a > c) { const s = a; a = c; c = s; }
        if (a > t0) { t0 = a; ax = k; }
        if (c < t1) t1 = c;
        if (t0 > t1) ok = false;
      }
      if (ok && (!best || t0 < best.t)) {
        best = { t: t0, nx: 0, ny: 0, nz: 0 };
        const s = d[ax] > 0 ? -1 : 1;
        if (ax === 0) best.nx = s; else if (ax === 1) best.ny = s; else best.nz = s;
      }
    }
    return best;
  };
})();
