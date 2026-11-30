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
      this.jumped = false; this.crash = false;
      this.fallPeak = 80;
      this.stepDist = 0;
      this.stepped = false;
    }

    collides() { return CC.bodyHits(this.world, this.x, this.y, this.z, HW, this.h); }

    // Would a block placed at (bx,by,bz) overlap the player?
    overlapsBlock(bx, by, bz) {
      return bx + 1 > this.x - HW && bx < this.x + HW && by + 1 > this.y && by < this.y + this.h &&
             bz + 1 > this.z - HW && bz < this.z + HW;
    }

    // Move one axis at a time, stopping at solid blocks; walking steps up onto slabs and stairs.
    move(dx, dy, dz, wasGround) { return CC.moveBody(this.world, this, dx, dy, dz, this.flying ? 0 : 0.6, wasGround); }

    // Is there solid ground under the player's feet at (x, z)?
    groundAt(x, z) {
      const y = Math.floor(this.y - 0.05);
      for (const dx of [-HW, HW]) for (const dz of [-HW, HW]) {
        if (CC.SOLID[this.world.get(Math.floor(x + dx), y, Math.floor(z + dz))]) return true;
      }
      return false;
    }

    // inp: {fwd, back, left, right, jump, sneak, sprint, canSprint, slow, glideStart, canGlide, levitate, boost}.
    // Returns fall (or crash) damage taken; this.crash says it was flying into a wall.
    update(dt, inp) {
      const w = this.world;
      this.jumped = false;
      if (this.collides()) { this.y = Math.floor(this.y) + 1 + EPS; this.vy = 0; }   // stuck inside a block: pop up

      const fx = Math.floor(this.x), fz = Math.floor(this.z);
      const feet = w.get(fx, Math.floor(this.y + 0.1), fz), waist = w.get(fx, Math.floor(this.y + 0.9), fz);
      this.inWater = CC.FLUID[feet] === 1 || CC.FLUID[waist] === 1;
      this.inLava = CC.FLUID[feet] === 2 || CC.FLUID[waist] === 2;
      this.headInWater = CC.FLUID[w.get(fx, Math.floor(this.y + this.eye), fz)] === 1;
      this.onLadder = !this.flying && !!(CC.CLIMB[feet] || CC.CLIMB[waist]);
      this.inFire = feet === B.FIRE || waist === B.FIRE;
      this.inPortal = !!(CC.PORTAL[feet] || CC.PORTAL[waist]);
      this.inWeb = feet === B.COBWEB || waist === B.COBWEB;
      const under = w.get(fx, Math.floor(this.y - 0.05), fz);
      const swimming = (this.inWater || this.inLava) && !this.flying;

      let mx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), mz = (inp.fwd ? 1 : 0) - (inp.back ? 1 : 0);
      const len = Math.hypot(mx, mz);
      if (len > 0) { mx /= len; mz /= len; }
      this.sprinting = inp.sprint && mz > 0 && !inp.sneak && inp.canSprint !== false;
      // Blocks per second, as in the real thing: walk 4.3, sprint 5.6, sneak 1.3, fly 10.9 (21.8 sprinting).
      let speed = this.flying ? (inp.sprint ? 21.8 : 10.9) : inp.sneak ? 1.3 : this.sprinting ? 5.6 : 4.3;
      if (swimming) speed *= this.inLava ? 0.3 : 0.55;
      if (under === B.SOUL_SAND && this.onGround && !this.flying) speed *= 0.45;   // soul sand drags at your feet
      if (this.onLadder) speed = Math.min(speed, 2.2);
      if (this.h < 1 && !this.gliding && !this.flying) speed = Math.min(speed, 1.3);   // crawling under something after a glide
      if (inp.slow) speed *= 0.35;                  // eating
      if (this.inWeb && !this.flying) { speed *= 0.15; this.vy = Math.max(this.vy, -1); this.fallPeak = this.y; }   // cobwebs hold you
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      const wx = (mx * c - mz * s) * speed, wz = (-mx * s - mz * c) * speed;
      // Wings: a jump in mid-air opens them; landing, water or a broken Elytra closes them.
      if (this.gliding && (this.onGround || swimming || this.flying || this.onLadder || !inp.canGlide)) this.gliding = false;
      if (!this.gliding && inp.glideStart && inp.canGlide && !this.onGround && !this.flying && !swimming && !this.onLadder && !(inp.levitate > 0)) { this.gliding = true; this.glideAcc = 0; }
      // Gliding, you're stretched out flat and only 0.6 tall, so you fit through one-block gaps.
      // Afterwards you stand up as soon as there's room (until then you crawl).
      const tall = this.gliding ? 0.6 : HEIGHT;
      if (tall < this.h || (tall > this.h && !CC.bodyHits(w, this.x, this.y, this.z, HW, tall))) this.h = tall;
      this.eye += ((this.h < 1 ? 0.4 : 1.62) - this.eye) * Math.min(1, dt * 12);   // the view settles smoothly
      this.eye = Math.min(this.eye, this.h - 0.15);                                  // (never above the top of you)
      const grip = Math.min(1, (this.knock > 0 ? 1.5 : this.flying ? 6 : this.onGround ? 14 : swimming ? 4 : 3) * dt);
      this.knock = Math.max(0, this.knock - dt);
      if (!this.gliding) {
        this.vx += (wx - this.vx) * grip;
        this.vz += (wz - this.vz) * grip;
      }

      if (this.gliding) {
        // Gliding, worked out 20 times a second as velocities in blocks per tick:
        // diving trades height for speed, pulling up trades speed back for height,
        // and you always drift toward where you're looking. A firework pushes you along it.
        this.glideAcc = (this.glideAcc || 0) + dt;
        let vx = this.vx / 20, vy = this.vy / 20, vz = this.vz / 20;
        const f = this.forward(), lx = f[0], ly = f[1], lz = f[2], pitch = -this.pitch;   // pitch > 0 here means looking down
        while (this.glideAcc >= 0.05) {
          this.glideAcc -= 0.05;
          const hl = Math.hypot(lx, lz), hv = Math.hypot(vx, vz), cp = Math.cos(pitch), cp2 = cp * cp;
          vy += -0.08 + cp2 * 0.06;
          if (vy < 0 && hl > 0) { const a = vy * -0.1 * cp2; vy += a; vx += lx * a / hl; vz += lz * a / hl; }
          if (pitch < 0 && hl > 0) { const a = hv * -Math.sin(pitch) * 0.04; vy += a * 3.2; vx -= lx * a / hl; vz -= lz * a / hl; }
          if (hl > 0) { vx += (lx / hl * hv - vx) * 0.1; vz += (lz / hl * hv - vz) * 0.1; }
          if (inp.boost > 0) { vx += lx * 0.1 + (lx * 1.5 - vx) * 0.5; vy += ly * 0.1 + (ly * 1.5 - vy) * 0.5; vz += lz * 0.1 + (lz * 1.5 - vz) * 0.5; }
          vx *= 0.99; vy *= 0.98; vz *= 0.99;
        }
        this.vx = vx * 20; this.vy = vy * 20; this.vz = vz * 20;
      } else if (inp.levitate > 0 && !this.flying) {
        this.vy += (1 - this.vy) * Math.min(1, dt * 4);            // floating up, a block a second
      } else if (this.flying) {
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
        this.vy = Math.max(-78, this.vy - 30 * dt);                  // terminal speed: about 78 blocks a second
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
      const hBefore = Math.hypot(this.vx, this.vz);
      const wall = this.move(mdx, this.vy * dt, mdz, wasGround);
      this.wallHit = wall;
      if (wall && swimming && inp.jump) this.vy = Math.max(this.vy, 6.5);    // climb out of water
      if (this.onGround && this.flying) this.flying = false;

      let damage = 0;
      if (this.gliding && wall) {                                   // flying into a wall hurts, the faster the worse
        const lost = (hBefore - Math.hypot(this.vx, this.vz)) / 20 * 10 - 3;
        if (lost > 0) { damage = Math.floor(lost); this.crash = true; }
      }
      if (this.gliding) this.fallPeak = this.y;
      if (this.flying || this.inWater || this.inLava || this.onLadder) this.fallPeak = this.y;
      else if (this.onGround) {
        const fell = this.fallPeak - this.y;
        if (fell > 3.02) damage = Math.ceil(fell - 3.02);            // half a heart per block past the first three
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
      if (id !== B.AIR && (liquids === 'source' ? CC.SHAPE[id] !== 2 || CC.FLUID_LEVEL[id] === 0 : liquids || CC.SHAPE[id] !== 2) && !CC.NOTARGET[id]) {   // 'source': buckets look past running liquid
        if (CC.SHAPE[id] >= 4) {
          // Partly-filled blocks (slabs, stairs, fences...): only their boxes count, so you can aim past the gaps.
          const bx = x, bz = z, by = y;
          const boxes = CC.shapeBoxes(id, (ddx, ddz) => world.get(bx + ddx, by, bz + ddz)).slice();
          const h = CC.rayCell(ox, oy, oz, dx, dy, dz, x, y, z, boxes, maxDist);
          if (h && h.t <= maxDist) return { x, y, z, nx: h.nx, ny: h.ny, nz: h.nz, id, t: h.t, hx: ox + dx * h.t, hy: oy + dy * h.t, hz: oz + dz * h.t };
        } else return { x, y, z, nx, ny, nz, id, t, hx: ox + dx * t, hy: oy + dy * t, hz: oz + dz * t };
      }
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
        boom: [220, 1.5, 1.0], bow: [2600, 0.14, 0.35], hiss: [6500, 1.5, 0.14], moan: [150, 2.4, 0.35], lavapop: [1100, 0.1, 0.3],
        teleport: [2400, 0.45, 0.3], scream: [4800, 0.9, 0.22], roar: [110, 2.6, 0.7] }[kind];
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
