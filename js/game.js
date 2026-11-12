'use strict';
// The game itself: menus, input, breaking/placing blocks, inventory, saving and
// the main loop that ties the world, player and renderer together.
(function () {
  const $ = id => document.getElementById(id);
  const B = CC.B;
  const SAVE_KEY = 'clonecraft.world.v1', SETTINGS_KEY = 'clonecraft.settings.v1';
  const DAY_SECONDS = 1200;                       // one full day/night cycle = 20 minutes
  const demo = /[?&]demo/.test(location.search);  // index.html?demo starts a world with no menus (for testing)
  const canvas = $('game');

  let renderer, world = null, player = null;
  let state = 'title';              // title | loading | playing | paused | inventory | dead
  let mode = 'creative', newMode = 'creative', seedText = '';
  let time = 0.08, seconds = 0;     // time of day 0..1 (0 = sunrise) and seconds played
  let spawn = { x: 0, y: 80, z: 0 };
  const inv = { slots: new Array(36).fill(null), sel: 0 };   // slots 0-8 are the hotbar
  const keys = {};
  let mouseL = false, mouseR = false, clickCooldown = 0;
  let target = null, breakProgress = 0, breakKey = '', digTimer = 0;
  let waterQ = [], waterBudget = 0, waterTimer = 0;
  let sprintTap = 0, sprintHeld = false, spaceTap = 0;
  let saveTimer = 0, regenTimer = 0, fov = 70, heldSlot = -1;
  let debugOn = false, debugTimer = 0, fps = 0, frames = 0, last = 0;

  const settings = Object.assign({ dist: 8, fov: 70, sens: 1, sound: true }, readJSON(SETTINGS_KEY));
  CC.soundOn = settings.sound;

  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key)) || null; } catch (e) { return null; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  // ------------------------------------------------------------- screens ---
  function setState(s) {
    state = s;
    for (const el of document.querySelectorAll('.screen')) el.classList.add('hidden');
    const screen = { title: 'title', loading: 'loading', paused: 'pause', inventory: 'inventory', dead: 'dead' }[s];
    if (screen) $(screen).classList.remove('hidden');
    $('hud').classList.toggle('hidden', s === 'title' || s === 'loading');
    if (s !== 'playing') { mouseL = mouseR = false; for (const k in keys) keys[k] = false; }
    if (s === 'title') $('btn-continue').disabled = !readJSON(SAVE_KEY);
  }
  function showMenu(id) {
    for (const el of document.querySelectorAll('.screen')) el.classList.add('hidden');
    $(id).classList.remove('hidden');
  }
  function lock() {
    if (demo) return;
    try {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => { if (state === 'playing') pause(); });
    } catch (e) { pause(); }
  }
  function unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  function resume() { setState('playing'); lock(); }
  function pause() { save(); setState('paused'); unlock(); }

  let toastTimer = 0;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').style.opacity = 1;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').style.opacity = 0; }, 1800);
  }

  // ----------------------------------------------------------- inventory ---
  function addItem(id, n) {
    for (const s of inv.slots) {
      if (n > 0 && s && s.id === id && s.count < 64) { const k = Math.min(n, 64 - s.count); s.count += k; n -= k; }
    }
    for (let i = 0; i < 36 && n > 0; i++) {
      if (!inv.slots[i]) { const k = Math.min(n, 64); inv.slots[i] = { id, count: k }; n -= k; }
    }
    drawHotbar();
  }
  function countItem(id) {
    let n = 0;
    for (const s of inv.slots) if (s && s.id === id) n += s.count;
    return n;
  }
  function removeItem(id, n) {
    for (let i = 0; i < 36 && n > 0; i++) {
      const s = inv.slots[i];
      if (s && s.id === id) { const k = Math.min(n, s.count); s.count -= k; n -= k; if (!s.count) inv.slots[i] = null; }
    }
  }
  function slotHTML(s) {
    if (!s) return '';
    return '<img alt="" src="' + CC.icon(s.id) + '">' + (mode === 'survival' && s.count > 1 ? '<span>' + s.count + '</span>' : '');
  }
  function makeSlot(parent, s, cls, title, onClick) {
    const el = document.createElement('div');
    el.className = 'slot' + (cls ? ' ' + cls : '');
    el.innerHTML = slotHTML(s);
    if (title) el.title = title;
    if (onClick) el.onclick = onClick;
    parent.appendChild(el);
  }
  function drawHotbar() {
    const bar = $('hotbar');
    bar.innerHTML = '';
    for (let i = 0; i < 9; i++) makeSlot(bar, inv.slots[i], i === inv.sel ? 'sel' : '');
    let hearts = '';
    if (mode === 'survival' && player) {
      for (let i = 0; i < 10; i++) {
        hearts += '<span class="' + (player.health >= i * 2 + 2 ? 'full' : player.health === i * 2 + 1 ? 'half' : 'none') + '">♥</span>';
      }
    }
    $('hearts').innerHTML = hearts;
  }
  let nameTimer = 0;
  function select(i) {
    inv.sel = (i + 9) % 9;
    drawHotbar();
    const s = inv.slots[inv.sel];
    $('itemname').textContent = s ? CC.blockNames[s.id] : '';
    $('itemname').style.opacity = 1;
    clearTimeout(nameTimer);
    nameTimer = setTimeout(() => { $('itemname').style.opacity = 0; }, 1500);
  }

  function drawInventory() {
    const grid = $('inv-grid'), bar = $('inv-hotbar'), craft = $('craft');
    grid.innerHTML = bar.innerHTML = craft.innerHTML = '';
    const creative = mode === 'creative';
    $('inv-title').textContent = creative ? 'Blocks - click one to put it in your selected hotbar slot' : 'Inventory - click two slots to swap them';
    $('craft-wrap').classList.toggle('hidden', creative);
    const swap = i => () => {
      if (heldSlot < 0) { if (inv.slots[i]) heldSlot = i; }
      else { const t = inv.slots[i]; inv.slots[i] = inv.slots[heldSlot]; inv.slots[heldSlot] = t; heldSlot = -1; }
      drawInventory(); drawHotbar();
    };
    const name = s => s ? CC.blockNames[s.id] : '';
    if (creative) {
      for (const id of CC.PALETTE) {
        makeSlot(grid, { id, count: 1 }, '', CC.blockNames[id], () => { inv.slots[inv.sel] = { id, count: 1 }; drawInventory(); select(inv.sel); });
      }
      for (let i = 0; i < 9; i++) makeSlot(bar, inv.slots[i], i === inv.sel ? 'sel' : '', name(inv.slots[i]), () => { select(i); drawInventory(); });
    } else {
      for (let i = 9; i < 36; i++) makeSlot(grid, inv.slots[i], i === heldSlot ? 'held' : '', name(inv.slots[i]), swap(i));
      for (let i = 0; i < 9; i++) makeSlot(bar, inv.slots[i], i === heldSlot ? 'held' : (i === inv.sel ? 'sel' : ''), name(inv.slots[i]), swap(i));
      for (const r of CC.RECIPES) {
        const btn = document.createElement('button');
        btn.innerHTML = r.in.map(([id, n]) => n + '<img alt="" src="' + CC.icon(id) + '">').join('+') + ' → ' + r.out[1] + '<img alt="" src="' + CC.icon(r.out[0]) + '">';
        btn.title = r.in.map(([id, n]) => n + ' ' + CC.blockNames[id]).join(' + ') + ' = ' + r.out[1] + ' ' + CC.blockNames[r.out[0]];
        btn.disabled = !r.in.every(([id, n]) => countItem(id) >= n);
        btn.onclick = () => {
          for (const [id, n] of r.in) removeItem(id, n);
          addItem(r.out[0], r.out[1]);
          CC.sound('pop');
          drawInventory();
        };
        craft.appendChild(btn);
      }
    }
  }

  // -------------------------------------------------------------- saving ---
  function save() {
    if (!world || demo) return;
    const edits = {};
    for (const [key, m] of world.edits) {
      const a = [];
      for (const [i, id] of m) a.push(i, id);
      edits[key] = a;
    }
    const ok = writeJSON(SAVE_KEY, {
      v: 1, seedText, seed: world.seed, mode, time, spawn, sel: inv.sel,
      player: { x: player.x, y: player.y, z: player.z, yaw: player.yaw, pitch: player.pitch, flying: player.flying, health: player.health },
      inv: inv.slots.map(s => s ? [s.id, s.count] : 0),
      edits,
    });
    if (ok) world.changed = false; else toast('Could not save - browser storage is full');
  }

  const nextTick = () => new Promise(r => setTimeout(r, 0));

  async function startWorld(saved, seedInput, chosenMode) {
    setState('loading');
    await nextTick();
    if (world) world.dispose(renderer);

    let seed, edits = new Map();
    if (saved) {
      seed = saved.seed; seedText = saved.seedText; mode = saved.mode;
      for (const key in saved.edits) {
        const a = saved.edits[key], m = new Map();
        for (let i = 0; i < a.length; i += 2) m.set(a[i], a[i + 1]);
        edits.set(Number(key), m);
      }
    } else {
      seedText = seedInput.trim() || String((Math.random() * 1e9) | 0);
      seed = /^-?\d+$/.test(seedText) ? Number(seedText) | 0 : CC.hashString(seedText) | 0;
      mode = chosenMode;
    }
    world = new CC.World(seed, edits);
    player = new CC.Player(world);

    if (saved) {
      Object.assign(player, saved.player);
      spawn = saved.spawn;
      time = saved.time;
      saved.inv.forEach((s, i) => { inv.slots[i] = s ? { id: s[0], count: s[1] } : null; });
      inv.sel = saved.sel || 0;
    } else {
      // Look outward in a spiral for dry land to start on.
      let sx = 0, sz = 0;
      for (let i = 0; i < 600; i++) {
        const x = Math.round(Math.cos(i * 0.7) * i * 6), z = Math.round(Math.sin(i * 0.7) * i * 6);
        const h = world.gen.column(x, z);
        if (h > CC.SEA + 1 && h < 84) { sx = x; sz = z; break; }
      }
      player.x = sx + 0.5; player.z = sz + 0.5;
      time = 0.08;
      inv.slots.fill(null);
      inv.sel = 0;
      if (mode === 'creative') {
        [B.GRASS, B.STONE, B.COBBLE, B.PLANKS, B.LOG, B.GLASS, B.BRICK, B.LAMP, B.WATER].forEach((id, i) => { inv.slots[i] = { id, count: 1 }; });
      }
    }

    // Build the area around the player before handing over control.
    const pcx = Math.floor(player.x / 16), pcz = Math.floor(player.z / 16);
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) world.generateChunk(pcx + dx, pcz + dz);
      await nextTick();
    }
    if (!saved) {
      player.y = world.surface(Math.floor(player.x), Math.floor(player.z)) + 1.01;
      spawn = { x: player.x, y: player.y, z: player.z };
    }
    player.fallPeak = player.y;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) CC.mesher.build(world, world.chunk(pcx + dx, pcz + dz), renderer);

    waterQ = []; breakProgress = 0; target = null; seconds = 0;
    drawHotbar();
    if (demo) { player.flying = true; player.y += 14; player.pitch = -0.3; player.yaw = 0.6; }
    resume();
    if (!saved) save();
  }

  function quitToTitle() {
    save();
    world.dispose(renderer);
    world = null; player = null;
    setState('title');
  }

  // ------------------------------------------------------- block changes ---
  const NEIGHBOURS = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];

  // Called after a block is removed: things resting on it react.
  function afterRemove(x, y, z) {
    const up = world.get(x, y + 1, z);
    if (CC.SHAPE[up] === 1) world.set(x, y + 1, z, B.AIR);      // plants need ground
    else if (CC.FALLS[up]) settle(x, y + 1, z);                 // sand and gravel fall
    for (const [dx, dy, dz] of NEIGHBOURS) {                    // water pours into the gap
      if (world.get(x + dx, y + dy, z + dz) === B.WATER && world.get(x, y, z) === B.AIR) {
        world.set(x, y, z, B.WATER);
        waterQ.push([x, y, z]);
        waterBudget = 48;
      }
    }
  }
  function settle(x, y, z) {
    const id = world.get(x, y, z);
    if (!CC.FALLS[id]) return;
    let ny = y;
    while (ny > 1 && CC.REPLACEABLE[world.get(x, ny - 1, z)]) ny--;
    if (ny === y) return;
    world.set(x, y, z, B.AIR);
    world.set(x, ny, z, id);
    afterRemove(x, y, z);
  }
  // Simple water: it falls straight down, and spreads sideways when it lands.
  function tickWater() {
    const q = waterQ;
    waterQ = [];
    const flow = (x, y, z) => {
      const id = world.get(x, y, z);
      if (waterBudget > 0 && (id === B.AIR || CC.SHAPE[id] === 1) && world.chunk(x >> 4, z >> 4)) {
        world.set(x, y, z, B.WATER);
        waterBudget--;
        waterQ.push([x, y, z]);
      }
    };
    for (const [x, y, z] of q) {
      if (world.get(x, y, z) !== B.WATER) continue;
      const below = world.get(x, y - 1, z);
      if (y > 1 && (below === B.AIR || CC.SHAPE[below] === 1)) flow(x, y - 1, z);
      else if (below !== B.WATER) { flow(x + 1, y, z); flow(x - 1, y, z); flow(x, y, z + 1); flow(x, y, z - 1); }
    }
  }

  function breakBlock(t) {
    if (t.y === 0 || (mode === 'survival' && CC.HARD[t.id] === Infinity)) return;
    world.set(t.x, t.y, t.z, B.AIR);
    CC.sound('dig');
    if (mode === 'survival' && CC.DROP[t.id]) addItem(CC.DROP[t.id], 1);
    afterRemove(t.x, t.y, t.z);
  }

  function placeBlock(t) {
    const item = inv.slots[inv.sel];
    if (!item) return;
    const id = item.id;
    let x = t.x, y = t.y, z = t.z;
    if (CC.SHAPE[t.id] !== 1) {                                  // plants are simply built over
      if (!t.nx && !t.ny && !t.nz) return;
      x += t.nx; y += t.ny; z += t.nz;
    }
    if (y < 1 || y >= CC.HEIGHT || !CC.REPLACEABLE[world.get(x, y, z)]) return;
    if (CC.SOLID[id] && player.overlapsBlock(x, y, z)) return;
    if (CC.SHAPE[id] === 1) {
      const below = world.get(x, y - 1, z);
      if (below !== B.GRASS && below !== B.DIRT) return;
    }
    world.set(x, y, z, id);
    CC.sound('place');
    if (mode === 'survival') {
      if (--item.count <= 0) inv.slots[inv.sel] = null;
      drawHotbar();
    }
    if (CC.FALLS[id]) settle(x, y, z);
    if (id === B.WATER) { waterQ.push([x, y, z]); waterBudget = 48; }
  }

  function hurt(amount) {
    if (mode !== 'survival' || amount <= 0) return;
    player.health = Math.max(0, player.health - amount);
    CC.sound('hurt');
    drawHotbar();
    if (player.health <= 0) { setState('dead'); unlock(); }
  }

  // ---------------------------------------------------------- game logic ---
  function step(dt) {
    const pc = world.chunk(Math.floor(player.x / 16), Math.floor(player.z / 16));
    if (!pc || !pc.mesh) return;                 // wait for the ground to exist

    const damage = player.update(dt, {
      fwd: keys.KeyW || keys.ArrowUp, back: keys.KeyS || keys.ArrowDown,
      left: keys.KeyA || keys.ArrowLeft, right: keys.KeyD || keys.ArrowRight,
      jump: keys.Space, sneak: keys.ShiftLeft || keys.ShiftRight, sprint: sprintHeld || keys.KeyQ,
    });
    if (mode === 'survival' && player.flying) player.flying = false;
    hurt(damage);
    if (player.stepped) CC.sound('step');
    if (player.y < -30) {
      if (mode === 'survival') hurt(99);
      else { player.x = spawn.x; player.y = spawn.y; player.z = spawn.z; player.vy = 0; }
    }
    if (state !== 'playing') return;

    const f = player.forward();
    target = CC.raycast(world, player.x, player.y + player.eye, player.z, f[0], f[1], f[2], mode === 'creative' ? 6 : 5);
    clickCooldown -= dt;
    if (mouseL && target) {
      if (mode === 'creative') {
        if (clickCooldown <= 0) { breakBlock(target); clickCooldown = 0.2; }
      } else {
        const key = target.x + ',' + target.y + ',' + target.z;
        if (key !== breakKey) { breakKey = key; breakProgress = 0; }
        if (CC.HARD[target.id] !== Infinity) {
          breakProgress += dt / CC.HARD[target.id];
          if ((digTimer -= dt) <= 0) { CC.sound('step'); digTimer = 0.22; }
          if (breakProgress >= 1) { breakBlock(target); breakProgress = 0; breakKey = ''; }
        }
      }
    } else { breakProgress = 0; breakKey = ''; }
    if (mouseR && target && clickCooldown <= 0) { placeBlock(target); clickCooldown = 0.2; }

    if ((waterTimer += dt) > 0.15) { waterTimer = 0; if (waterQ.length) tickWater(); }
    if (mode === 'survival' && player.health < 20 && (regenTimer += dt) > 4) { regenTimer = 0; player.health++; drawHotbar(); }
    if ((saveTimer += dt) > 15) { saveTimer = 0; if (world.changed) save(); }
    time = (time + dt / DAY_SECONDS) % 1;
    seconds += dt;
  }

  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  function draw(dt) {
    const ang = time * Math.PI * 2, elev = Math.sin(ang);
    const dayF = CC.smooth(-0.15, 0.25, elev);
    const sunset = Math.max(0, 1 - Math.abs(elev) * 4);
    let fog = lerp3([0.03, 0.045, 0.1], [0.68, 0.81, 0.96], dayF);
    fog = lerp3(fog, [0.95, 0.52, 0.28], sunset * 0.6);
    const day = 0.3 + 0.7 * dayF;
    const fogFar = settings.dist * 16 - 6;
    const env = {
      skyTop: lerp3([0.01, 0.015, 0.05], [0.3, 0.52, 0.92], dayF),
      fog, day, night: 1 - dayF,
      sun: [Math.cos(ang) * 0.94, elev * 0.94, 0.34],
      cloud: lerp3(lerp3([0.12, 0.13, 0.18], [1, 1, 1], dayF), [1, 0.7, 0.5], sunset * 0.4),
      fogNear: fogFar * 0.62, fogFar, seconds, underwater: player.headInWater,
    };
    if (env.underwater) {
      env.fog = [0.05 * day, 0.2 * day, 0.45 * day];
      env.fogNear = 0; env.fogFar = 28;
    }
    $('underwater').style.display = env.underwater ? 'block' : 'none';
    const wantFov = settings.fov + (player.sprinting && !player.flying ? 8 : 0);
    fov += (wantFov - fov) * Math.min(1, dt * 10);
    const crack = mode === 'survival' && breakProgress > 0 ? Math.floor(breakProgress * 5) : -1;
    renderer.render(world, { x: player.x, y: player.y + player.eye, z: player.z, yaw: player.yaw, pitch: player.pitch, fov },
      env, state === 'playing' ? target : null, crack);
  }

  function drawDebug() {
    const p = player, h = (time * 24 + 6) % 24;
    world.gen.column(Math.floor(p.x), Math.floor(p.z));
    $('debug').textContent =
      'CloneCraft  ' + fps + ' fps\n' +
      'XYZ: ' + p.x.toFixed(1) + ' / ' + p.y.toFixed(1) + ' / ' + p.z.toFixed(1) + '\n' +
      'Chunk: ' + Math.floor(p.x / 16) + ', ' + Math.floor(p.z / 16) + '   loaded ' + world.chunks.size + '  drawn ' + renderer.drawn + '  queued ' + world.pending + '\n' +
      'Biome: ' + CC.BIOME_NAMES[world.gen.biome] + '\n' +
      'Time: ' + String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.floor(h % 1 * 60)).padStart(2, '0') + '   Mode: ' + mode + '\n' +
      'Seed: ' + seedText + (target ? '\nLooking at: ' + CC.blockNames[target.id] : '');
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000) || 0;
    last = now;
    tick(dt);
  }

  // One frame of the game: update, stream in terrain, draw.
  function tick(dt) {
    if (!world || state === 'loading' || state === 'title') return;
    if (state === 'playing') step(dt);
    if (!world) return;
    world.update(player.x, player.z, settings.dist, CC.mesher, renderer, 7);
    draw(dt);
    frames++;
    if ((debugTimer += dt) >= 0.5) {
      fps = Math.round(frames / debugTimer);
      frames = 0; debugTimer = 0;
      if (debugOn) drawDebug();
      if (demo) document.title = 'CC-OK loaded=' + world.chunks.size + ' drawn=' + renderer.drawn + ' queued=' + world.pending + ' fps=' + fps;
    }
  }

  // --------------------------------------------------------------- input ---
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' && e.target.type === 'text') return;
    const code = e.code;
    if (state === 'playing') {
      if (['Space', 'Tab', 'F3', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e.preventDefault();
      if (!e.repeat) {
        const now = performance.now();
        if (code === 'KeyW') { sprintHeld = now - sprintTap < 280; sprintTap = now; }
        if (code === 'Space') {
          if (mode === 'creative' && now - spaceTap < 280) {
            player.flying = !player.flying; player.vy = 0;
            toast(player.flying ? 'Flying' : 'Walking');
            spaceTap = 0;
          } else spaceTap = now;
        }
        if (code.startsWith('Digit') && code !== 'Digit0') select(Number(code[5]) - 1);
        if (code === 'KeyE') { heldSlot = -1; setState('inventory'); unlock(); drawInventory(); return; }
        if (code === 'F3') { debugOn = !debugOn; $('debug').classList.toggle('hidden', !debugOn); if (debugOn) drawDebug(); }
      }
      keys[code] = true;
    } else if (state === 'inventory' && (code === 'KeyE' || code === 'Escape') && !e.repeat) {
      resume();
    } else if (state === 'paused' && code === 'Escape' && !e.repeat) {
      resume();
    }
  });
  document.addEventListener('keyup', e => {
    keys[e.code] = false;
    if (e.code === 'KeyW') sprintHeld = false;
  });
  document.addEventListener('mousemove', e => {
    if (state !== 'playing' || !player || (!demo && document.pointerLockElement !== canvas)) return;
    if (demo && !e.buttons) return;
    player.yaw -= e.movementX * 0.0023 * settings.sens;
    player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch - e.movementY * 0.0023 * settings.sens));
  });
  canvas.addEventListener('mousedown', e => {
    if (state !== 'playing') return;
    if (!demo && document.pointerLockElement !== canvas) { lock(); return; }
    if (e.button === 0) { mouseL = true; clickCooldown = 0; }
    if (e.button === 2) { mouseR = true; clickCooldown = 0; }
    if (e.button === 1 && target) {
      e.preventDefault();
      const at = inv.slots.findIndex((s, i) => i < 9 && s && s.id === target.id);
      if (at >= 0) select(at);
      else if (mode === 'creative') { inv.slots[inv.sel] = { id: target.id, count: 1 }; select(inv.sel); }
    }
  });
  document.addEventListener('mouseup', e => {
    if (e.button === 0) mouseL = false;
    if (e.button === 2) mouseR = false;
  });
  document.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('wheel', e => { if (state === 'playing') select(inv.sel + (e.deltaY > 0 ? 1 : -1)); }, { passive: true });
  document.addEventListener('pointerlockchange', () => {
    if (!demo && document.pointerLockElement !== canvas && state === 'playing') pause();
  });
  window.addEventListener('blur', () => { if (state === 'playing' && !demo) pause(); });
  window.addEventListener('beforeunload', save);

  // ------------------------------------------------------------- buttons ---
  const MODE_HELP = {
    creative: 'Unlimited blocks, instant breaking, and flight. Just build.',
    survival: 'Mine blocks to collect them, craft new ones, and watch your health.',
  };
  function pickMode(m) {
    newMode = m;
    $('mode-creative').classList.toggle('on', m === 'creative');
    $('mode-survival').classList.toggle('on', m === 'survival');
    $('mode-help').textContent = MODE_HELP[m];
  }
  $('btn-continue').onclick = () => { const s = readJSON(SAVE_KEY); if (s) startWorld(s); };
  $('btn-new').onclick = () => { $('overwrite').classList.toggle('hidden', !readJSON(SAVE_KEY)); pickMode(newMode); showMenu('newworld'); };
  $('btn-controls').onclick = () => showMenu('controls');
  for (const b of document.querySelectorAll('.back')) b.onclick = () => setState('title');
  $('mode-creative').onclick = () => pickMode('creative');
  $('mode-survival').onclick = () => pickMode('survival');
  $('btn-create').onclick = () => startWorld(null, $('seed').value, newMode);
  $('btn-resume').onclick = resume;
  $('btn-quit').onclick = quitToTitle;
  $('btn-respawn').onclick = () => {
    player.x = spawn.x; player.y = spawn.y; player.z = spawn.z;
    player.vx = player.vy = player.vz = 0;
    player.health = 20; player.fallPeak = spawn.y;
    drawHotbar();
    resume();
  };

  function bindSetting(id, key, label, format) {
    const el = $(id);
    el.value = settings[key];
    const show = () => { $(label).textContent = format(settings[key]); };
    el.oninput = () => { settings[key] = Number(el.value); show(); writeJSON(SETTINGS_KEY, settings); };
    show();
  }
  bindSetting('set-dist', 'dist', 'dist-v', v => v);
  bindSetting('set-fov', 'fov', 'fov-v', v => v + '°');
  bindSetting('set-sens', 'sens', 'sens-v', v => v.toFixed(1) + 'x');
  $('set-sound').checked = settings.sound;
  $('set-sound').onchange = () => { settings.sound = CC.soundOn = $('set-sound').checked; writeJSON(SETTINGS_KEY, settings); };

  // ---------------------------------------------------------------- boot ---
  renderer = new CC.Renderer(canvas);
  setState('title');
  requestAnimationFrame(frame);
  if (demo) startWorld(null, 'demo', /survival/.test(location.search) ? 'survival' : 'creative');
  CC.debug = { tick, setTime(t) { time = t; }, get state() { return state; }, get world() { return world; }, get player() { return player; }, inv, settings };
})();
