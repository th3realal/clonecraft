'use strict';
// The End's creatures, and the things that fly through the air out there:
//   Voidwalkers (tall, teleporting, angry if you look them in the eye, drop Void Pearls)
//   Stonemites (tiny pests that hide in stronghold walls)
//   Shellkin (box creatures in end cities; their homing bullets make you float)
//   Void Crystals (on the pillars; they heal the Wyrm and explode when hit)
//   The Void Wyrm (the End's dragon-like boss)
//   Thrown Void Pearls and Seeker Eyes, Shellkin bullets, and the Wyrm's lingering acid.
(function () {
  const B = CC.B, TAU = Math.PI * 2;
  const { record, cubeMesh, T, P, skin, M, moveBox, sees, LIGHT_GLOW } = CC._ent;

  // A safe spot to stand near (x, z): solid ground, two free blocks, no liquid. Returns [x, y, z] or null.
  function standSpot(w, x, y, z, r, tries) {
    for (let k = 0; k < (tries || 16); k++) {
      const tx = Math.floor(x + (Math.random() * 2 - 1) * r), tz = Math.floor(z + (Math.random() * 2 - 1) * r);
      for (let ty = Math.floor(y + 8); ty > Math.floor(y - 40) && ty > 1; ty--) {
        const g = w.get(tx, ty - 1, tz);
        if (CC.SOLID[g] && !CC.FLUID[g] && !CC.SOLID[w.get(tx, ty, tz)] && !CC.SOLID[w.get(tx, ty + 1, tz)] && !CC.SOLID[w.get(tx, ty + 2, tz)] &&
            !CC.FLUID[w.get(tx, ty, tz)] && !CC.FLUID[w.get(tx, ty + 1, tz)]) return [tx + 0.5, ty, tz + 0.5];
      }
    }
    return null;
  }
  CC.standSpot = standSpot;

  // ------------------------------------------------------------ Voidwalker ---
  const WSKIN = skin('walker_skin');
  const GRAB = new Set([B.GRASS, B.DIRT, B.SAND, B.RED_SAND, B.GRAVEL, B.CLAY, B.FLOWER_RED, B.FLOWER_YELLOW, B.FLOWER_BLUE, B.FLOWER_WHITE, B.FLOWER_PINK, B.CACTUS]);
  CC.Mob.prototype.teleportNear = function (ctx, x, z, r) {
    const s = standSpot(ctx.world, x, this.y, z, r || 24);
    if (!s) return false;
    ctx.particles('spark', this.x, this.y + 1.5, this.z, 12, 1);
    this.x = s[0]; this.y = s[1]; this.z = s[2]; this.vx = this.vz = this.vy = 0;
    ctx.particles('spark', this.x, this.y + 1.5, this.z, 12, 1);
    ctx.sound('teleport', this);
    return true;
  };
  CC.MOBS.voidwalker = {
    name: 'Voidwalker', hp: 40, w: 0.6, h: 2.9, speed: 3.1, neutral: true, damage: 7, range: 32,
    drops: m => m.carry ? [[399, 0, 1], [m.carry, 1, 1]] : [[399, 0, 1]],      // drops what it was carrying, too
    parts: [P('legL', [2, 30, 2], [-2, 30, 0], [-1, -30, -1], WSKIN, 'legA'), P('legR', [2, 30, 2], [2, 30, 0], [-1, -30, -1], WSKIN, 'legB'),
      P('body', [8, 12, 4], [0, 30, 0], [-4, 0, -2], WSKIN),
      P('head', [8, 8, 8], [0, 42, 0], [-4, 0, -4], skin('walker_skin', 'walker_face'), 'head', null, { when: m => !m.revenge }),
      P('headMad', [8, 8, 8], [0, 43, 0], [-4, 0, -4], skin('walker_skin', 'walker_face_angry'), 'head', null, { when: m => !!m.revenge }),
      ...[-5, 5].map((x, i) => P('arm' + i, [2, 30, 2], [x, 41, 0], [-1, -29, -1], WSKIN, (m, sw) => [m.carry ? -0.7 : (i ? sw : -sw) * 0.6, 0, 0]))],
    // Every update: water burns it, it jumps toward a foe that's far away, and it shuffles blocks around.
    pre(ctx, dt) {
      const w = ctx.world, t = this.revenge, p = ctx.player;
      if (Math.hypot(p.x - this.x, p.z - this.z) > 96 && !this.carry) return false;   // wanders off for good when you're far away (unless it's holding a block)
      if (this.inWater && (this.wetT = (this.wetT || 0) + dt) > 0.5) { this.wetT = 0; this.invuln = 0; this.damage(1, null, ctx); this.teleportNear(ctx, this.x, this.z, 24); }
      if (t && !t.dead && Math.hypot(t.x - this.x, t.z - this.z) > 12 && Math.random() < dt * 0.6) this.teleportNear(ctx, t.x, t.z, 6);
      if (!t && Math.random() < dt * 0.01) this.teleportNear(ctx, this.x, this.z, 24);
      if (!t && w.kind === 'overworld') {
        if (!this.carry && Math.random() < dt * 0.05) {
          const x = Math.floor(this.x + Math.random() * 4 - 2), y = Math.floor(this.y + Math.random() * 3 - 1), z = Math.floor(this.z + Math.random() * 4 - 2);
          const id = w.get(x, y, z);
          if (GRAB.has(id) && !CC.SOLID[w.get(x, y + 1, z)] || (GRAB.has(id) && CC.SHAPE[id] === 1)) { ctx.setBlock(x, y, z, B.AIR); this.carry = id === B.GRASS ? B.DIRT : id; }
        } else if (this.carry && Math.random() < dt * 0.02) {
          const x = Math.floor(this.x + Math.random() * 2 - 1), y = Math.floor(this.y), z = Math.floor(this.z + Math.random() * 2 - 1);
          if (w.get(x, y, z) === B.AIR && CC.SOLID[w.get(x, y - 1, z)] && !(Math.abs(x + 0.5 - this.x) < 0.8 && Math.abs(z + 0.5 - this.z) < 0.8)) { ctx.setBlock(x, y, z, this.carry); this.carry = 0; }
        }
      }
      return true;
    },
    dodge(ctx) { this.teleportNear(ctx, this.x, this.z, 16); },
    drawExtra(cam, renderer, out) {
      if (!this.carry || this.dead) return;
      const r = record(out, this.light), m = r.model, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      M.at(m, this.x - s * 0.55 - cam.x, this.y + 1.55 - cam.y, this.z - c * 0.55 - cam.z);
      M.turnY(m, this.yaw); M.grow(m, 0.5, 0.5, 0.5); M.move(m, -0.5, 0, -0.5);
      r.mesh = renderer.handMesh(this.carry);
    },
  };

  // ------------------------------------------------------------- Stonemite ---
  const MSKIN = skin('mite_skin');
  CC.MOBS.stonemite = {
    name: 'Stonemite', hp: 8, w: 0.4, h: 0.3, speed: 3.6, hostile: true, damage: 1, range: 16, drops: [],
    parts: [P('body', [5, 4, 7], [0, 0, 0], [-2.5, 0, -3.5], MSKIN), P('head', [4, 3, 3], [0, 0, -3.5], [-2, 0, -3], MSKIN, 'head'),
      P('tail', [3, 2, 4], [0, 0, 3.5], [-1.5, 0, 0], MSKIN, (m) => [0, Math.sin((m.clock || 0) * 12) * 0.4 * m.walk, 0])],
  };

  // -------------------------------------------------------------- Shellkin ---
  // Sits in place inside its shell. Now and then it opens up and fires a slow bullet that
  // follows you; a hit makes you float upward for a while. Closed, its shell takes most of a blow.
  const SHELL = skin('shellkin_shell');
  CC.MOBS.shellkin = {
    name: 'Shellkin', hp: 30, w: 1, h: 1, speed: 0, hostile: true, persist: true, heavy: true, range: 16, drops: [[405, 0, 1]],
    dmgMul(from) { return this.openA > 0.5 ? 1 : 0.2; },
    parts: [P('base', [16, 8, 16], [0, 0, 0], [-8, 0, -8], SHELL),
      P('head', [8, 7, 8], [0, 3, 0], [-4, 0, -4], skin('shellkin_head'), 'head', null, { when: m => (m.openA || 0) > 0.15 }),
      P('lid', [16, 8, 16], [0, 8, 8], [-8, 0, -16], SHELL, m => [-(m.openA || 0) * 0.55, 0, 0])],
    custom(ctx, dt) {
      if (this.dead) { this.dead += dt; return this.dead < 0.8; }
      const p = ctx.player, d = Math.hypot(p.x - this.x, p.y - this.y, p.z - this.z);
      this.vx = this.vz = 0; this.vy = 0;
      const wantOpen = (this.openT -= dt) > 0 ? 1 : (Math.sin(this.clock * 0.7 + this.x) > 0.92 ? 0.3 : 0);
      this.openA = (this.openA || 0) + (wantOpen - (this.openA || 0)) * Math.min(1, dt * 6);
      this.armored = this.openA < 0.5;
      if (ctx.canTarget() && d < 16 && sees(ctx.world, this.x, this.y + 0.6, this.z, p.x, p.y + 1, p.z)) {
        this.lookAt(p, dt);
        if ((this.shotT = (this.shotT === undefined ? 1 + Math.random() * 2 : this.shotT) - dt) <= 0) {
          this.shotT = 1 + Math.random() * 4.5; this.openT = 1.5;
          ctx.addOther(new Bullet(this, p, this.x, this.y + 0.6, this.z));
          ctx.sound('click', this);
        }
      }
      return true;
    },
  };

  // A Shellkin's bullet: it homes in on you, slowly. Hit it to knock it out of the air.
  class Bullet {
    constructor(owner, target, x, y, z) { this.owner = owner; this.target = target; this.x = x; this.y = y; this.z = z; this.vx = 0; this.vy = 3; this.vz = 0; this.age = 0; this.bullet = true; }
    update(ctx, dt) {
      this.age += dt;
      if (this.gone || this.age > 15) { ctx.particles('spark', this.x, this.y, this.z, 4, 0.4); return false; }
      const t = this.target, dx = t.x - this.x, dy = t.y + 1 - this.y, dz = t.z - this.z, l = Math.hypot(dx, dy, dz) || 1;
      const k = Math.min(1, dt * 2.2);
      this.vx += (dx / l * 5 - this.vx) * k; this.vy += (dy / l * 5 - this.vy) * k; this.vz += (dz / l * 5 - this.vz) * k;
      this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
      if (Math.random() < dt * 10) ctx.particles('spark', this.x, this.y, this.z, 1, 0.1);
      if (CC.SOLID[ctx.world.get(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z))]) return false;
      if (ctx.alive() && Math.abs(t.x - this.x) < 0.5 && Math.abs(t.z - this.z) < 0.5 && this.y > t.y && this.y < t.y + 1.9) {
        ctx.hurtPlayer(ctx.scaleDamage(4), 'Shellkin', this.x, this.z, this.owner);
        ctx.levitate(10);
        return false;
      }
      return true;
    }
    draws(cam, renderer, out) {
      const r = record(out, LIGHT_GLOW), m = r.model;
      M.at(m, this.x - cam.x, this.y - cam.y, this.z - cam.z); M.turnY(m, this.age * 5); M.turnX(m, this.age * 3);
      M.grow(m, 0.3, 0.3, 0.3); M.move(m, -0.5, -0.5, -0.5);
      r.mesh = cubeMesh(renderer, 'bullet', 16, T('bullet'));
    }
  }

  // ---------------------------------------------------------- Void Crystal ---
  CC.MOBS.vcrystal = {
    name: 'Void Crystal', hp: 1, w: 1.6, h: 2.6, speed: 0, heavy: true, fireproof: true, always: true, drawScale: 1.6, drops: [],
    parts: [P('core', [8, 8, 8], [0, 14, 0], [-4, -4, -4], skin('crystal_core'), m => [(m.clock || 0) * 2, (m.clock || 0) * 3, 0]),
      P('cage', [14, 14, 14], [0, 14, 0], [-7, -7, -7], skin('crystal_cage'), m => [-(m.clock || 0) * 1.4, (m.clock || 0) * 1.1, 0.4])],
    custom(ctx, dt) {
      if (this.dead) { ctx.explode(this.x, this.y + 1, this.z, 6, this); return false; }
      this.vx = this.vy = this.vz = 0; this.light = [1, 1];
      if (this.beamT > 0) this.beamT -= dt;
      return true;
    },
    // Anything that hurts a crystal sets it off.
    dmgMul(from) {
      if (!this.boomed) { this.boomed = true; this.boomFrom = from; }
      return 100;
    },
    drawExtra(cam, renderer, out) {
      const d = this.beamTo;
      if (!d || !(this.beamT > 0) || d.dead) return;
      const n = 24;
      for (let i = 1; i < n; i++) {
        const t = i / n, r = record(out, LIGHT_GLOW), m = r.model;
        M.at(m, this.x + (d.x - this.x) * t - cam.x, this.y + 1 + (d.y + 1.5 - this.y - 1) * t - cam.y, this.z + (d.z - this.z) * t - cam.z);
        M.grow(m, 0.12, 0.12, 0.12); M.move(m, -0.5, -0.5, -0.5);
        r.mesh = cubeMesh(renderer, 'beam', 16, T('crystal_core'));
      }
    },
  };

  // -------------------------------------------------------------- Void Wyrm ---
  const SCALE = skin('wyrm_scale'), WING = skin('wyrm_wing');
  const flap = side => m => [0, 0, side * (Math.sin((m.clock || 0) * (m.perched ? 0.8 : 3.2)) * (m.perched ? 0.15 : 0.7) + (m.perched ? 0.5 : 0.05))];
  CC.MOBS.wyrm = {
    name: 'Void Wyrm', hp: 140, w: 8, h: 4, speed: 14, hostile: true, boss: true, flies: true, fireproof: true, heavy: true, always: true, range: 150, drops: [],
    dmgMul: 0.9,
    parts: [
      P('body', [32, 24, 64], [0, 24, 0], [-16, -12, -32], SCALE),
      ...[0, 1, 2, 3].map(k => P('spike' + k, [4, 7, 6], [0, 36, -20 + k * 14], [-2, 0, -3], SCALE)),
      ...[0, 1, 2, 3, 4].map(k => P('neck' + k, [12, 12, 12], [0, 28 + k, -32 - k * 11 - 6], [-6, -6, -6], SCALE,
        m => [Math.sin((m.clock || 0) * 1.6 + k) * 0.05 + (m.breath > 0 ? 0.08 * k : 0), Math.sin((m.clock || 0) * 1.2 + k * 0.7) * 0.06, 0])),
      P('head', [24, 16, 30], [0, 34, -92], [-12, -8, -15], skin('wyrm_scale', 'wyrm_face'), m => [m.breath > 0 ? 0.35 : 0, 0, 0]),
      P('jaw', [20, 5, 26], [0, 26, -94], [-10, -3, -13], SCALE, m => [m.breath > 0 ? 0.6 : 0.05, 0, 0]),
      P('wingL', [84, 3, 50], [-16, 34, -6], [-84, 0, -25], WING, flap(-1)),
      P('wingR', [84, 3, 50], [16, 34, -6], [0, 0, -25], WING, flap(1)),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map(k => P('tail' + k, [10 - k * 0.6, 10 - k * 0.6, 12], [0, 24 + k * 0.5, 32 + k * 11 + 6], [-(10 - k * 0.6) / 2, -(10 - k * 0.6) / 2, -6], SCALE,
        m => [Math.sin((m.clock || 0) * 1.4 - k * 0.5) * 0.04 * k, Math.sin((m.clock || 0) * 1.1 - k * 0.6) * 0.05 * k, 0])),
      ...[[-12, -18], [12, -18], [-12, 18], [12, 18]].map(([x, z], k) => P('leg' + k, [8, 22, 8], [x, 14, z], [-4, -20, -4], SCALE, m => [m.perched ? 0 : 0.9, 0, 0])),
    ],
    custom(ctx, dt) {
      const d = this.def, w = ctx.world, p = ctx.player, info = ctx.endInfo();
      this.light = [1, 0.75];
      // Dying: it rises, shaking, bursting with light; then the End is free.
      if (this.dead) {
        this.dead += dt; this.clock = (this.clock || 0) + dt; this.vy = 1.2; this.y += this.vy * dt; this.hurt = Math.floor(this.dead * 8) % 2 ? 1 : 0;
        if (Math.random() < 0.6) ctx.particles('spark', this.x + (Math.random() - 0.5) * 8, this.y + Math.random() * 4, this.z + (Math.random() - 0.5) * 8, 6, 2);
        if (this.dead > 6) { ctx.wyrmDefeated(this); return false; }
        return true;
      }
      this.hurt = Math.max(0, this.hurt - dt); this.invuln -= dt;
      const fy = info.fountainY;
      if (!this.phase) { this.phase = 'hold'; this.phaseT = 8; this.ang = Math.atan2(this.z, this.x); this.vel = [0, 0, -10]; }
      this.phaseT -= dt;
      const crystals = ctx.mobs().filter(m => m.type === 'vcrystal' && !m.dead);
      const target = ctx.canTarget() && ctx.alive() && Math.hypot(p.x, p.z) < 160 ? p : null;
      let goal = null, speed = d.speed;
      this.breath = Math.max(0, (this.breath || 0) - dt); this.perched = false;
      const pick = () => {
        const r = Math.random(), perch = 0.25 + (10 - crystals.length) * 0.05;   // it lands often: your best chance to hit it
        if (target && r < perch) { this.phase = 'land'; this.phaseT = 20; }
        else if (target && r < perch + 0.35) { this.phase = 'strafe'; this.phaseT = 12; this.fired = false; }
        else if (target && r < perch + 0.5) { this.phase = 'charge'; this.phaseT = 6; }
        else { this.phase = 'hold'; this.phaseT = 6 + Math.random() * 8; this.radius = 38 + Math.random() * 24; }
      };
      if (this.phase === 'hold') {
        this.radius = this.radius || 50;
        this.ang += dt * speed / this.radius * 0.9;
        goal = [Math.cos(this.ang) * this.radius, fy + 22 + Math.sin(this.clock * 0.3) * 8, Math.sin(this.ang) * this.radius];
        if (this.phaseT <= 0) pick();
      } else if (this.phase === 'strafe') {
        speed = 16;
        goal = [target ? target.x : 0, (target ? target.y : fy) + 14, target ? target.z : 0];
        const dist = target ? Math.hypot(target.x - this.x, target.y - this.y, target.z - this.z) : 999;
        if (target && !this.fired && dist < 64 && dist > 12 && sees(w, this.x, this.y + 2, this.z, target.x, target.y + 1, target.z)) { this.fired = true; ctx.wyrmShot(this, target); this.phaseT = Math.min(this.phaseT, 2); }
        if (this.phaseT <= 0 || !target) pick();
      } else if (this.phase === 'charge') {
        speed = 22;
        goal = target ? [target.x, target.y + 1, target.z] : [0, fy + 20, 0];
        if (this.phaseT <= 0 || !target) pick();
      } else if (this.phase === 'land') {
        speed = 11;
        goal = [0, fy + 5, 0];
        if (Math.hypot(this.x, this.y - fy - 5, this.z) < 2) { this.phase = 'perch'; this.phaseT = 7 + Math.random() * 5; this.breathT = 1.5; this.perchHp = this.hp; }
        if (this.phaseT <= 0) pick();
      } else if (this.phase === 'perch') {
        // Sitting on the fountain: turn to face you and breathe a cloud of acid your way.
        this.perched = true; this.x = 0; this.z = 0; this.y = fy + 5; this.vel = [0, 0, 0];
        if (target) { const want = Math.atan2(-(target.x - this.x), -(target.z - this.z)); let rel = ((want - this.yaw) % TAU + TAU * 1.5) % TAU - Math.PI; this.yaw += Math.max(-dt * 1.5, Math.min(dt * 1.5, rel)); }
        if ((this.breathT -= dt) <= 0) {
          this.breathT = 3.5; this.breath = 1.5;
          const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
          for (let k = 1; k <= 3; k++) ctx.acidCloud(this.x - s * (5 + k * 2.5), fy + 1, this.z - c * (5 + k * 2.5), 2.2, 6);
          ctx.sound('roar', this);
        }
        if (this.phaseT <= 0 || this.perchHp - this.hp > 25) { this.phase = 'takeoff'; this.phaseT = 4; }
      } else if (this.phase === 'takeoff') {
        goal = [this.x * 1.2 + 10, fy + 30, this.z * 1.2 + 10]; speed = 10;
        if (this.phaseT <= 0) pick();
      }
      // Fly toward the goal, turning smoothly.
      if (goal) {
        const gx = goal[0] - this.x, gy = goal[1] - this.y, gz = goal[2] - this.z, gl = Math.hypot(gx, gy, gz) || 1;
        const k = Math.min(1, dt * (this.phase === 'charge' ? 1.8 : 1.1));
        this.vel[0] += (gx / gl * speed - this.vel[0]) * k; this.vel[1] += (gy / gl * speed * 0.6 - this.vel[1]) * k; this.vel[2] += (gz / gl * speed - this.vel[2]) * k;
        this.x += this.vel[0] * dt; this.y += this.vel[1] * dt; this.z += this.vel[2] * dt;
        const h = Math.hypot(this.vel[0], this.vel[2]);
        if (h > 0.5) { const want = Math.atan2(-this.vel[0], -this.vel[2]); let rel = ((want - this.yaw) % TAU + TAU * 1.5) % TAU - Math.PI; this.yaw += Math.max(-dt * 2.5, Math.min(dt * 2.5, rel)); }
      }
      this.headYaw = 0; this.headPitch = 0;
      // It flies over the island, not through it: void stone, obsidian or bedrock under its body pushes it up.
      for (let k = 0; k < 8; k++) {
        let inside = false;
        for (const [ox, oz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) if (CC.SOLID[w.get(Math.floor(this.x + ox), Math.floor(this.y + 0.5), Math.floor(this.z + oz))]) { inside = true; break; }
        if (!inside) break;
        this.y += 1;
        if (this.vel[1] < 0) this.vel[1] = 0;
      }
      // It ploughs through anything but void stone, obsidian, bedrock and iron bars.
      if ((this.smashT = (this.smashT || 0) - dt) <= 0) { this.smashT = 0.25; ctx.wyrmSmash(this); }
      // The crystals heal it.
      if ((this.healT = (this.healT || 0) - dt) <= 0) {
        this.healT = 1.5;                                          // the crystals heal it a point every 1.5 seconds
        let best = null, bd = 32;
        for (const c of crystals) { const dd = Math.hypot(c.x - this.x, c.y - this.y, c.z - this.z); if (dd < bd) { bd = dd; best = c; } }
        if (best) { this.hp = Math.min(d.hp, this.hp + 1); best.beamTo = this; best.beamT = 0.7; this.healer = best; } else this.healer = null;
      }
      // Its wings and head knock you flying.
      if (target && !this.perched && (this.bumpT = (this.bumpT || 0) - dt) <= 0) {
        const dx = target.x - this.x, dz = target.z - this.z, dy = target.y - this.y;
        if (Math.abs(dx) < 5 && Math.abs(dz) < 5 && dy > -2 && dy < 4) { this.bumpT = 1; ctx.wyrmHit(this, target, 6); }
      }
      if (Math.random() < dt * 0.08) ctx.sound('roar', this);
      return true;
    },
  };

  // ------------------------------------------------ Void Pearl and Seeker Eye ---
  // A thrown pearl: wherever it lands, you land (and take a little damage).
  CC.Pearl = class {
    constructor(owner, x, y, z, vx, vy, vz) { this.owner = owner; this.x = x; this.y = y; this.z = z; this.vx = vx; this.vy = vy; this.vz = vz; this.age = 0; }
    update(ctx, dt) {
      this.age += dt; this.vy -= 12 * dt;
      const v = Math.hypot(this.vx, this.vy, this.vz), step = v * dt;
      const hit = CC.raycast(ctx.world, this.x, this.y, this.z, this.vx / v, this.vy / v, this.vz / v, step);
      const mob = ctx.raycastMobs(this.x, this.y, this.z, this.vx / v, this.vy / v, this.vz / v, step);
      if (ctx.world.get(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z)) === B.GATEWAY) { ctx.pearlLand(this.x, this.y, this.z, null, true); return false; }
      if ((hit && CC.SOLID[hit.id]) || mob || this.y < -20 || this.age > 20) {
        const t = mob && (!hit || mob.t < hit.t) ? mob.t : hit ? hit.t : 0;
        const lx = this.x + this.vx / v * t - (hit ? hit.nx * -0.3 : 0), ly = this.y + this.vy / v * t, lz = this.z + this.vz / v * t;
        if (this.y > -20 && this.age <= 20) ctx.pearlLand(lx, ly, lz, hit);
        return false;
      }
      this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
      if (Math.random() < dt * 20) ctx.particles('spark', this.x, this.y, this.z, 1, 0.1);
      return true;
    }
    draws(cam, renderer, out) {
      const r = record(out, LIGHT_GLOW), m = r.model;
      M.at(m, this.x - cam.x, this.y - cam.y, this.z - cam.z); M.grow(m, 0.25, 0.25, 0.25); M.move(m, -0.5, -0.5, -0.5);
      r.mesh = renderer.handMesh(399);
    }
  };
  // A Seeker Eye in flight: it heads toward the nearest stronghold, rising, then drops (or shatters).
  CC.EyeFlight = class {
    constructor(x, y, z, tx, ty, tz) { this.x0 = x; this.y0 = y; this.z0 = z; this.x = x; this.y = y; this.z = z; this.tx = tx; this.ty = ty; this.tz = tz; this.age = 0; }
    update(ctx, dt) {
      this.age += dt;
      const t = Math.min(1, this.age / 1.8), e = 1 - (1 - t) * (1 - t);
      this.x = this.x0 + (this.tx - this.x0) * e; this.z = this.z0 + (this.tz - this.z0) * e;
      this.y = this.y0 + (this.ty - this.y0) * e + Math.sin(t * Math.PI) * 2.5;
      if (Math.random() < dt * 25) ctx.particles('spark', this.x, this.y, this.z, 1, 0.15);
      if (this.age > 2.4) { ctx.eyeLanded(this); return false; }
      return true;
    }
    draws(cam, renderer, out) {
      const r = record(out, LIGHT_GLOW), m = r.model;
      M.at(m, this.x - cam.x, this.y - cam.y, this.z - cam.z); M.turnY(m, this.age * 4); M.grow(m, 0.35, 0.35, 0.35); M.move(m, -0.5, 0, -0.5);
      r.mesh = renderer.handMesh(400);
    }
  };

  // ------------------------------------------------------------- acid ball ---
  // The Wyrm spits it in passing; where it bursts, a cloud of acid lingers.
  CC.AcidBall = class {
    constructor(x, y, z, vx, vy, vz) { this.x = x; this.y = y; this.z = z; this.vx = vx; this.vy = vy; this.vz = vz; this.age = 0; }
    update(ctx, dt) {
      this.age += dt;
      this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
      if (Math.random() < dt * 30) ctx.particles('acid', this.x, this.y, this.z, 1, 0.2);
      const w = ctx.world, p = ctx.player, id = w.get(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z));
      const onYou = ctx.alive() && Math.abs(p.x - this.x) < 0.9 && Math.abs(p.z - this.z) < 0.9 && this.y > p.y - 0.4 && this.y < p.y + 2.2;
      if (CC.SOLID[id] || onYou || this.age > 8 || this.y < 0) {
        let gy = Math.floor(this.y);
        while (gy > 1 && !CC.SOLID[w.get(Math.floor(this.x), gy - 1, Math.floor(this.z))] && Math.floor(this.y) - gy < 10) gy--;
        if (onYou) ctx.hurtPlayer(ctx.scaleDamage(3), 'Void Wyrm');
        ctx.acidCloud(this.x, gy, this.z, 3, 8);
        ctx.particles('acid', this.x, this.y, this.z, 16, 1.5);
        ctx.sound('fizz', this);
        return false;
      }
      return true;
    }
    draws(cam, renderer, out) {
      const r = record(out, LIGHT_GLOW), m = r.model;
      M.at(m, this.x - cam.x, this.y - cam.y, this.z - cam.z); M.turnY(m, this.age * 4); M.turnX(m, this.age * 3);
      M.grow(m, 0.7, 0.7, 0.7); M.move(m, -0.5, -0.5, -0.5);
      r.mesh = cubeMesh(renderer, 'acidball', 16, T('acid'));
    }
  };

  // --------------------------------------------------------------- rocket ---
  // A firework: it shoots up trailing sparks and bursts. (Held while gliding, it pushes you along.)
  const BURST = ['spark', 'acid', 'crystal_core'];
  CC.Rocket = class {
    constructor(x, y, z, riding) { this.x = x; this.y = y; this.z = z; this.age = 0; this.riding = riding; this.vx = (Math.random() - 0.5) * 0.6; this.vz = (Math.random() - 0.5) * 0.6; }
    update(ctx, dt) {
      this.age += dt;
      if (this.riding) {                                    // it stays with you while it burns
        const p = ctx.player; this.x = p.x; this.y = p.y + 0.4; this.z = p.z;
        if (Math.random() < dt * 40) ctx.particles('spark', this.x, this.y, this.z, 1, 0.3);
        return this.age < 1.2;
      }
      this.y += (8 + this.age * 14) * dt; this.x += this.vx * dt; this.z += this.vz * dt;
      if (Math.random() < dt * 40) ctx.particles('spark', this.x, this.y, this.z, 1, 0.2);
      if (this.age > 1.1) {
        const k = BURST[(Math.random() * BURST.length) | 0];
        ctx.particles(k, this.x, this.y, this.z, 40, 5, 3);
        ctx.particles('spark', this.x, this.y, this.z, 20, 4);
        ctx.sound('boom', { x: this.x, y: this.y - 10, z: this.z });
        return false;
      }
      return true;
    }
    draws(cam, renderer, out) {
      if (this.riding) return;
      const r = record(out, LIGHT_GLOW), m = r.model;
      M.at(m, this.x - cam.x, this.y - cam.y, this.z - cam.z); M.grow(m, 0.3, 0.3, 0.3); M.move(m, -0.5, 0, -0.5);
      r.mesh = renderer.handMesh(402);
    }
  };

  // ------------------------------------------------------------ acid cloud ---
  // The Wyrm's breath lingers on the ground and burns whoever stands in it.
  CC.AcidCloud = class {
    constructor(x, y, z, r, life) { this.x = x; this.y = y; this.z = z; this.r = r; this.life = life; this.tick = 0; }
    update(ctx, dt) {
      this.life -= dt;
      if (Math.random() < dt * 30) { const a = Math.random() * TAU, d = Math.random() * this.r; ctx.particles('acid', this.x + Math.cos(a) * d, this.y + 0.2, this.z + Math.sin(a) * d, 1, 0.3); }
      const p = ctx.player;
      if ((this.tick -= dt) <= 0 && Math.hypot(p.x - this.x, p.z - this.z) < this.r && p.y > this.y - 1 && p.y < this.y + 2.5) { this.tick = 0.75; ctx.hurtPlayer(ctx.scaleDamage(2), 'Void Wyrm'); }
      return this.life > 0;
    }
    draws() {}
  };

  // ---------------------------------------------------------- End spawning ---
  CC.Entities.prototype.spawnEnd = function (ctx, radius) {
    const w = ctx.world, p = ctx.player;
    let walkers = 0;
    for (const m of this.mobs) if (m.type === 'voidwalker') walkers++;
    if (walkers >= 14 || Math.random() > 0.6) return;
    const a = Math.random() * TAU, d = 16 + Math.random() * Math.min(48, radius - 16);
    const s = standSpot(w, p.x + Math.cos(a) * d, p.y, p.z + Math.sin(a) * d, 2, 4);
    if (s && w.get(Math.floor(s[0]), s[1] - 1, Math.floor(s[2])) === B.VOID_STONE) this.addMob('voidwalker', s[0], s[1] + 0.01, s[2]);
  };
})();
