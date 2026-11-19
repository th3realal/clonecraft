'use strict';
// Player movement and collision, block ray-casting, and sound effects.
(function () {
  const B = CC.B;
  const HW = 0.3, HEIGHT = 1.8, EPS = 1e-4;

  CC.Player = class {
    constructor(world) {
      this.world = world;
      this.x = 0; this.y = 80; this.z = 0;      // feet position (centre of the body)
      this.vx = 0; this.vy = 0; this.vz = 0;
      this.yaw = 0; this.pitch = 0;
      this.eye = 1.62;
      this.onGround = false; this.flying = false;
      this.inWater = false; this.headInWater = false;
      this.health = 20;
      this.hw = 0.3; this.h = 1.8;                 // half-width and height (mobs aim at this box)
      this.food = 20; this.sat = 5; this.exh = 0;   // hunger, saturation, exhaustion
      this.air = 15;                                // seconds of breath left underwater
      this.knock = 0;                               // knockback time left (less control)
      this.jumped = false;
      this.fallPeak = 80;
      this.stepDist = 0;
      this.stepped = false;
    }

    collides() {
      const w = this.world;
      const x0 = Math.floor(this.x - HW), x1 = Math.floor(this.x + HW);
      const y0 = Math.floor(this.y), y1 = Math.floor(this.y + HEIGHT);
      const z0 = Math.floor(this.z - HW), z1 = Math.floor(this.z + HW);
      for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        if (CC.SOLID[w.get(x, y, z)]) return true;
      }
      return false;
    }

    // Would a block placed at (bx,by,bz) overlap the player?
    overlapsBlock(bx, by, bz) {
      return bx + 1 > this.x - HW && bx < this.x + HW && by + 1 > this.y && by < this.y + HEIGHT &&
             bz + 1 > this.z - HW && bz < this.z + HW;
    }

    // Move one axis at a time, in small steps, stopping at solid blocks.
    move(dx, dy, dz) {
      const n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.4) || 1;
      dx /= n; dy /= n; dz /= n;
      let wall = false;
      for (let i = 0; i < n; i++) {
        if (dy) {
          this.y += dy;
          if (this.collides()) {
            if (dy < 0) { this.y = Math.floor(this.y) + 1 + EPS; this.onGround = true; }
            else this.y = Math.floor(this.y + HEIGHT) - HEIGHT - EPS;
            this.vy = 0; dy = 0;
          }
        }
        if (dx) {
          this.x += dx;
          if (this.collides()) {
            this.x = dx > 0 ? Math.floor(this.x + HW) - HW - EPS : Math.floor(this.x - HW) + 1 + HW + EPS;
            this.vx = 0; dx = 0; wall = true;
          }
        }
        if (dz) {
          this.z += dz;
          if (this.collides()) {
            this.z = dz > 0 ? Math.floor(this.z + HW) - HW - EPS : Math.floor(this.z - HW) + 1 + HW + EPS;
            this.vz = 0; dz = 0; wall = true;
          }
        }
      }
      return wall;
    }

    // Is there solid ground under the player's feet at (x, z)?
    groundAt(x, z) {
      const y = Math.floor(this.y - 0.05);
      for (const dx of [-HW, HW]) for (const dz of [-HW, HW]) {
        if (CC.SOLID[this.world.get(Math.floor(x + dx), y, Math.floor(z + dz))]) return true;
      }
      return false;
    }

    // inp: {fwd, back, left, right, jump, sneak, sprint, canSprint, slow}. Returns fall damage taken.
    update(dt, inp) {
      const w = this.world;
      this.jumped = false;
      if (this.collides()) { this.y = Math.floor(this.y) + 1 + EPS; this.vy = 0; }   // stuck inside a block: pop up

      const fx = Math.floor(this.x), fz = Math.floor(this.z);
      const feet = w.get(fx, Math.floor(this.y + 0.1), fz), waist = w.get(fx, Math.floor(this.y + 0.9), fz);
      this.inWater = feet === B.WATER || waist === B.WATER;
      this.inLava = feet === B.LAVA || waist === B.LAVA;
      this.headInWater = w.get(fx, Math.floor(this.y + this.eye), fz) === B.WATER;
      this.onLadder = !this.flying && !!(CC.CLIMB[feet] || CC.CLIMB[waist]);
      this.inFire = feet === B.FIRE || waist === B.FIRE;
      this.inPortal = !!(CC.PORTAL[feet] || CC.PORTAL[waist]);
      const under = w.get(fx, Math.floor(this.y - 0.05), fz);
      const swimming = (this.inWater || this.inLava) && !this.flying;

      let mx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), mz = (inp.fwd ? 1 : 0) - (inp.back ? 1 : 0);
      const len = Math.hypot(mx, mz);
      if (len > 0) { mx /= len; mz /= len; }
      this.sprinting = inp.sprint && mz > 0 && !inp.sneak && inp.canSprint !== false;
      let speed = this.flying ? (inp.sprint ? 24 : 11) : inp.sneak ? 1.5 : this.sprinting ? 5.8 : 4.3;
      if (swimming) speed *= this.inLava ? 0.3 : 0.55;
      if (under === B.SOUL_SAND && this.onGround && !this.flying) speed *= 0.45;   // soul sand drags at your feet
      if (this.onLadder) speed = Math.min(speed, 2.2);
      if (inp.slow) speed *= 0.35;                  // eating
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      const wx = (mx * c - mz * s) * speed, wz = (-mx * s - mz * c) * speed;
      const grip = Math.min(1, (this.knock > 0 ? 1.5 : this.flying ? 6 : this.onGround ? 14 : swimming ? 4 : 3) * dt);
      this.knock = Math.max(0, this.knock - dt);
      this.vx += (wx - this.vx) * grip;
      this.vz += (wz - this.vz) * grip;

      if (this.flying) {
        const wy = ((inp.jump ? 1 : 0) - (inp.sneak ? 1 : 0)) * speed * 0.8;
        this.vy += (wy - this.vy) * Math.min(1, 8 * dt);
      } else if (swimming) {
        this.vy -= 10 * dt;
        this.vy *= Math.max(0, 1 - 3 * dt);
        if (inp.jump) this.vy = Math.min(this.vy + 34 * dt, 4);
      } else if (this.onLadder) {
        // Ladders: walk into them or hold jump to climb; sneak to hang on; otherwise slide down slowly.
        this.vy = Math.max(-3, this.vy - 30 * dt);
        if (inp.jump || (this.wallHit && (mx || mz))) this.vy = 2.4;
        else if (inp.sneak && this.vy < 0) this.vy = 0;
      } else {
        this.vy = Math.max(-60, this.vy - 30 * dt);
        if (inp.jump && this.onGround) { this.vy = 8.7; this.jumped = true; }
      }

      const wasGround = this.onGround;
      this.onGround = false;
      let mdx = this.vx * dt, mdz = this.vz * dt;
      // Sneaking stops you from walking off an edge.
      if (inp.sneak && wasGround && !this.flying && !swimming) {
        if (!this.groundAt(this.x + mdx, this.z)) { mdx = 0; this.vx = 0; }
        if (!this.groundAt(this.x + mdx, this.z + mdz)) { mdz = 0; this.vz = 0; }
      }
      const wall = this.move(mdx, this.vy * dt, mdz);
      this.wallHit = wall;
      if (wall && swimming && inp.jump) this.vy = Math.max(this.vy, 6.5);    // climb out of water
      if (this.onGround && this.flying) this.flying = false;

      let damage = 0;
      if (this.flying || this.inWater || this.inLava || this.onLadder) this.fallPeak = this.y;
      else if (this.onGround) {
        const fell = this.fallPeak - this.y;
        if (fell > 3.5) damage = Math.floor(fell - 3);
        this.fallPeak = this.y;
      } else if (this.y > this.fallPeak) this.fallPeak = this.y;

      this.stepped = false;
      if (this.onGround && wasGround) {
        this.stepDist += Math.hypot(this.vx, this.vz) * dt;
        if (this.stepDist > 2.4) { this.stepDist = 0; this.stepped = true; }
      }
      return damage;
    }

    forward() {
      const cp = Math.cos(this.pitch);
      return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    }
  };

  // Walk a ray through the block grid and return the first block it hits, plus
  // the face it entered through (nx,ny,nz) - that is where a new block gets placed.
  // liquids: true makes water and lava count as hits (used for buckets).
  CC.raycast = function (world, ox, oy, oz, dx, dy, dz, maxDist, liquids) {
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx === 0 ? Infinity : Math.abs(1 / dx), tdy = dy === 0 ? Infinity : Math.abs(1 / dy), tdz = dz === 0 ? Infinity : Math.abs(1 / dz);
    let tx = dx === 0 ? Infinity : (dx > 0 ? x + 1 - ox : ox - x) * tdx;
    let ty = dy === 0 ? Infinity : (dy > 0 ? y + 1 - oy : oy - y) * tdy;
    let tz = dz === 0 ? Infinity : (dz > 0 ? z + 1 - oz : oz - z) * tdz;
    let nx = 0, ny = 0, nz = 0, t = 0;
    while (t <= maxDist) {
      const id = world.get(x, y, z);
      if (id !== B.AIR && (liquids || CC.SHAPE[id] !== 2) && !CC.NOTARGET[id]) return { x, y, z, nx, ny, nz, id, t };
      if (tx < ty && tx < tz) { x += sx; t = tx; tx += tdx; nx = -sx; ny = 0; nz = 0; }
      else if (ty < tz) { y += sy; t = ty; ty += tdy; nx = 0; ny = -sy; nz = 0; }
      else { z += sz; t = tz; tz += tdz; nx = 0; ny = 0; nz = -sz; }
    }
    return null;
  };

  // ---------------------------------------------------------------- sound ---
  // Tiny synthesized effects (filtered noise bursts) - no audio files needed.
  let actx = null, noise = null;
  CC.volume = 0.8;     // 0 = muted, 1 = full
  CC.sound = function (kind, vol) {
    if (!(CC.volume > 0)) return;
    try {
      if (!actx) {
        actx = new (window.AudioContext || window.webkitAudioContext)();
        noise = actx.createBuffer(1, actx.sampleRate * 1.8, actx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (actx.state === 'suspended') actx.resume();
      const p = { dig: [900, 0.16, 0.35], place: [420, 0.1, 0.4], step: [600, 0.06, 0.1], hurt: [240, 0.25, 0.5], pop: [1600, 0.07, 0.2], click: [1900, 0.035, 0.12],
        eat: [1300, 0.09, 0.3], hit: [520, 0.12, 0.5], tool: [2600, 0.3, 0.4], mobhurt: [760, 0.16, 0.4], grunt: [170, 0.35, 0.35], fizz: [3200, 0.35, 0.18],
        boom: [220, 1.5, 1.0], bow: [2600, 0.14, 0.35], hiss: [6500, 1.5, 0.14] }[kind];
      const src = actx.createBufferSource(), filter = actx.createBiquadFilter(), gain = actx.createGain();
      src.buffer = noise;
      filter.type = 'lowpass';
      filter.frequency.value = p[0] * (0.85 + Math.random() * 0.3);
      gain.gain.setValueAtTime(Math.max(0.001, p[2] * CC.volume * (vol === undefined ? 1 : vol)), actx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + p[1]);
      src.connect(filter); filter.connect(gain); gain.connect(actx.destination);
      src.start(actx.currentTime, Math.random() * 0.2, p[1]);
    } catch (e) { /* sound is optional */ }
  };
})();
