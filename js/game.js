'use strict';
// The game itself: menus, options, input, breaking/placing blocks, inventory,
// saving and the main loop that ties the world, player and renderer together.
(function () {
  const $ = id => document.getElementById(id);
  const B = CC.B;
  const SAVE_KEY = 'clonecraft.world.v1', SETTINGS_KEY = 'clonecraft.settings.v2';
  const DAY_SECONDS = 1200;                       // one full day/night cycle = 20 minutes
  const demo = /[?&]demo/.test(location.search);  // index.html?demo starts a world with no menus (for testing)
  const canvas = $('game');

  let renderer, world = null, player = null;      // player is null while the title screen shows its backdrop world
  let state = 'title';              // title | loading | playing | paused | inventory | dead
  let submenu = null;               // extra screen open on top of title/paused (options, newworld)
  let mode = 'creative', newMode = 'creative', seedText = '';
  let time = 0.08, seconds = 0;     // time of day 0..1 (0 = sunrise) and seconds played
  let spawn = { x: 0, y: 80, z: 0 };
  const inv = { slots: new Array(36).fill(null), sel: 0 };   // slots 0-8 are the hotbar
  const keys = {};
  let mouseL = false, mouseR = false, clickCooldown = 0;
  let target = null, breakProgress = 0, breakKey = '', digTimer = 0;
  let waterQ = [], waterBudget = 0, waterTimer = 0;
  let sprintTap = 0, sprintHeld = false, jumpTap = 0;
  let saveTimer = 0, regenTimer = 0, fov = 70, heldSlot = -1;
  let bobPhase = 0, bobAmount = 0, swing = 0, openSky = 1, menuFrame = 0;
  let debugOn = false, debugTimer = 0, fps = 0, frames = 0, last = 0;
  const menuCam = { x: 0, y: 80, z: 0, yaw: 0 };

  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key)) || null; } catch (e) { return null; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  // ------------------------------------------------------------- settings ---
  const DEFAULT_KEYS = {
    forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space',
    sneak: 'ShiftLeft', sprint: 'KeyQ', inventory: 'KeyE', achievements: 'KeyL', debug: 'F3',
  };
  const stored = readJSON(SETTINGS_KEY) || {};
  const settings = Object.assign({
    fov: 70, sens: 100, invertY: false, volume: 80, bob: true, dayCycle: true,
    dist: 8, brightness: 50, renderScale: 100, gui: 'auto', smooth: true, fancyLeaves: true, clouds: true, showFps: false,
  }, stored);
  settings.keys = Object.assign({}, DEFAULT_KEYS, stored.keys);
  const saveSettings = () => writeJSON(SETTINGS_KEY, settings);

  function applySettings() {
    CC.volume = settings.volume / 100;
    const scale = { small: 0.85, normal: 1, large: 1.25 }[settings.gui] || Math.max(0.8, Math.min(1.5, window.innerHeight / 820));
    document.documentElement.style.fontSize = (16 * scale) + 'px';
    $('fps').classList.toggle('hidden', !settings.showFps);
    if (renderer) renderer.scale = settings.renderScale / 100;
    if (CC.smoothLight !== settings.smooth || CC.fastLeaves === settings.fancyLeaves) {
      CC.smoothLight = settings.smooth;
      CC.fastLeaves = !settings.fancyLeaves;
      if (world) for (const c of world.chunks.values()) c.dirty = true;   // re-light everything
    }
  }

  // Each tab is a list of controls: [type, setting, ...details].
  const OPTION_TABS = {
    General: [
      ['range', 'fov', 50, 110, 1, v => 'FOV: ' + (v === 70 ? 'Normal' : v === 110 ? 'Wide' : v)],
      ['range', 'sens', 10, 250, 5, v => 'Mouse Sensitivity: ' + v + '%'],
      ['range', 'volume', 0, 100, 5, v => 'Volume: ' + (v ? v + '%' : 'OFF')],
      ['toggle', 'invertY', 'Invert Mouse'],
      ['toggle', 'bob', 'View Bobbing'],
      ['toggle', 'dayCycle', 'Daylight Cycle'],
    ],
    Video: [
      ['range', 'dist', 3, 16, 1, v => 'Render Distance: ' + v + ' chunks'],
      ['range', 'brightness', 0, 100, 5, v => 'Brightness: ' + (v === 0 ? 'Moody' : v === 100 ? 'Bright' : v + '%')],
      ['range', 'renderScale', 50, 100, 10, v => 'Render Scale: ' + v + '%'],
      ['cycle', 'gui', ['auto', 'small', 'normal', 'large'], 'GUI Scale'],
      ['toggle', 'smooth', 'Smooth Lighting'],
      ['toggle', 'fancyLeaves', 'Fancy Leaves'],
      ['toggle', 'clouds', 'Clouds'],
      ['toggle', 'showFps', 'Show FPS'],
      ['fullscreen'],
    ],
    Controls: null,   // built by buildControls()
  };
  const OPTION_HELP = {
    General: 'Daylight Cycle off keeps the sun where it is.',
    Video: 'Game feels slow? Lower Render Distance or Render Scale, or turn off Fancy Leaves.',
    Controls: 'Click a key, then press the new one. Esc cancels.',
  };
  const ACTIONS = [
    ['forward', 'Walk Forward'], ['back', 'Walk Backward'], ['left', 'Strafe Left'], ['right', 'Strafe Right'],
    ['jump', 'Jump / Fly Up'], ['sneak', 'Sneak / Fly Down'], ['sprint', 'Sprint'], ['inventory', 'Inventory'], ['achievements', 'Achievements'], ['debug', 'Debug Info'],
  ];
  let optTab = 'General', rebinding = null;

  function keyName(code) {
    return code.replace(/^Key|^Digit/, '').replace(/^Arrow(.+)/, '$1 Arrow').replace(/(.+)(Left|Right)$/, '$2 $1').replace(/^Numpad/, 'Num ');
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  const upper = s => s[0].toUpperCase() + s.slice(1);

  function buildOptions() {
    const tabs = $('opt-tabs'), body = $('opt-body');
    tabs.innerHTML = body.innerHTML = '';
    for (const name in OPTION_TABS) {
      const b = el('button', name === optTab ? 'on' : '', name);
      b.onclick = () => { optTab = name; rebinding = null; buildOptions(); };
      tabs.appendChild(b);
    }
    $('opt-help').textContent = OPTION_HELP[optTab];
    if (optTab === 'Controls') return buildControls(body);

    const changed = () => { applySettings(); saveSettings(); };
    for (const [type, key, a, b, c, d] of OPTION_TABS[optTab]) {
      if (type === 'range') {
        const wrap = el('div', 'slider'), label = el('span'), input = el('input');
        input.type = 'range'; input.min = a; input.max = b; input.step = c; input.value = settings[key];
        const show = () => { label.textContent = d(settings[key]); wrap.style.setProperty('--p', (settings[key] - a) / (b - a)); };
        input.oninput = () => { settings[key] = Number(input.value); show(); changed(); };
        show();
        wrap.append(label, input);
        body.appendChild(wrap);
      } else if (type === 'toggle') {
        const btn = el('button', '', a + ': ' + (settings[key] ? 'ON' : 'OFF'));
        btn.onclick = () => { settings[key] = !settings[key]; changed(); buildOptions(); };
        body.appendChild(btn);
      } else if (type === 'cycle') {
        const btn = el('button', '', b + ': ' + upper(settings[key]));
        btn.onclick = () => { settings[key] = a[(a.indexOf(settings[key]) + 1) % a.length]; changed(); buildOptions(); };
        body.appendChild(btn);
      } else if (type === 'fullscreen') {
        const btn = el('button', '', 'Fullscreen: ' + (document.fullscreenElement ? 'ON' : 'OFF'));
        btn.onclick = () => {
          if (document.fullscreenElement) document.exitFullscreen();
          else document.documentElement.requestFullscreen().catch(() => toast('Fullscreen is not available here'));
        };
        body.appendChild(btn);
      }
    }
  }

  function buildControls(body) {
    const used = Object.values(settings.keys);
    for (const [action, label] of ACTIONS) {
      const row = el('div', 'bind'), code = settings.keys[action];
      const clash = used.filter(c => c === code).length > 1;
      const btn = el('button', rebinding === action ? 'wait' : clash ? 'clash' : '', rebinding === action ? '> press a key <' : keyName(code));
      btn.onclick = () => { rebinding = action; buildOptions(); };
      row.append(el('span', '', label), btn);
      body.appendChild(row);
    }
    const reset = el('button', '', 'Reset Keys');
    reset.onclick = () => { settings.keys = Object.assign({}, DEFAULT_KEYS); saveSettings(); buildOptions(); };
    body.appendChild(reset);
    body.appendChild(el('p', 'help wide',
      'Left click: break  •  Right click: place  •  Middle click: pick block  •  1-9 or wheel: hotbar  •  ' +
      'Double-tap forward: sprint  •  Double-tap jump: fly (Creative)  •  Esc: game menu'));
  }

  // ------------------------------------------------------------- screens ---
  function showOnly(id) {
    for (const s of document.querySelectorAll('.screen')) s.classList.add('hidden');
    if (id) $(id).classList.remove('hidden');
  }
  function setState(s) {
    state = s;
    submenu = null; rebinding = null;
    showOnly({ title: 'title', loading: 'loading', paused: 'pause', inventory: 'inventory', dead: 'dead' }[s]);
    $('hud').classList.toggle('hidden', s === 'title' || s === 'loading');
    if (s !== 'playing') { mouseL = mouseR = false; for (const k in keys) keys[k] = false; }
    if (s === 'title') {
      const saved = readJSON(SAVE_KEY);
      $('btn-continue').disabled = !saved;
      $('continue-info').textContent = saved ? upper(saved.mode) + ' Mode  •  Seed: ' + saved.seedText : '';
    }
    if (s === 'paused') $('pause-info').textContent = upper(mode) + ' Mode  •  Seed: ' + seedText;
  }
  function openMenu(id) { submenu = id; showOnly(id); }
  function closeMenu() { setState(player ? 'paused' : 'title'); }
  function openOptions(tab) { optTab = tab; buildOptions(); openMenu('options'); }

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

  // The title logo is drawn from the game's own grass and dirt textures.
  function drawLogo() {
    const FONT = {
      C: '01110100011000010000100001000101110', L: '10000100001000010000100001000011111',
      O: '01110100011000110001100011000101110', N: '10001110011010110011100011000110001',
      E: '11111100001000011110100001000011111', R: '11110100011000111110101001001010001',
      A: '01110100011000111111100011000110001', F: '11111100001000011110100001000010000',
      T: '11111001000010000100001000010000100',
    };
    const text = 'CLONECRAFT', S = CC.TILE_SIZE, depth = 10;
    const cols = text.length * 6 - 1, c = $('logo');
    c.width = cols * S + depth; c.height = 7 * S + depth;
    const g = c.getContext('2d');
    const on = (col, row) => {
      const ch = FONT[text[(col / 6) | 0]], x = col % 6;
      return col >= 0 && col < cols && row >= 0 && row < 7 && x < 5 && ch[row * 5 + x] === '1';
    };
    for (let pass = 0; pass < 2; pass++) {
      for (let row = 0; row < 7; row++) for (let col = 0; col < cols; col++) {
        if (!on(col, row)) continue;
        if (pass === 0) {                       // dark "side" of each block, for a 3D look
          g.fillStyle = '#2b1d12';
          for (let k = 1; k <= depth; k++) g.fillRect(col * S + k, row * S + k, S, S);
        } else {
          g.drawImage(CC.tileCanvas(on(col, row - 1) ? CC.TILE.dirt : CC.TILE.grass_side), col * S, row * S);
        }
      }
    }
  }

  // A quiet world that turns slowly behind the title screen.
  function startMenuWorld() {
    world = new CC.World(20260);
    player = null;
    let best = 0;
    for (let i = 0; i < 300; i++) {
      const x = Math.round(Math.cos(i * 0.7) * i * 5), z = Math.round(Math.sin(i * 0.7) * i * 5);
      const h = world.gen.column(x, z);
      if (h > CC.SEA + 2 && h < 70 && world.gen.biome === 1) { menuCam.x = x + 0.5; menuCam.z = z + 0.5; best = h; break; }
    }
    menuCam.y = Math.max(best, CC.SEA) + 15;
  }

  // -------------------------------------------------------- achievements ---
  // Progress is saved with each world. Fields: mine / place / craft name a block
  // that unlocks it; check(p) is tested twice a second; goal(s) returns 0..1.
  const ACHIEVEMENTS = [
    { id: 'steps', name: 'First Steps', text: 'Walk 100 blocks', icon: B.GRASS, goal: s => s.walked / 100 },
    { id: 'wood', name: 'Timber!', text: 'Chop down a log', icon: B.LOG, mine: B.LOG },
    { id: 'planks', name: 'Carpenter', text: 'Craft planks', icon: B.PLANKS, craft: B.PLANKS },
    { id: 'stone', name: 'Stone Age', text: 'Mine some stone', icon: B.COBBLE, mine: B.STONE },
    { id: 'cave', name: 'Spelunker', text: 'Go deep underground (below Y 30)', icon: B.MOSSY, check: p => p.y < 30 && !openSky },
    { id: 'coal', name: 'Fuel Up', text: 'Mine coal ore', icon: B.COAL_ORE, mine: B.COAL_ORE },
    { id: 'lamp', name: 'Let There Be Light', text: 'Place a lamp', icon: B.LAMP, place: B.LAMP },
    { id: 'iron', name: 'Iron Will', text: 'Mine iron ore', icon: B.IRON_ORE, mine: B.IRON_ORE },
    { id: 'gold', name: 'Gold Rush', text: 'Mine gold ore', icon: B.GOLD_ORE, mine: B.GOLD_ORE },
    { id: 'crystal', name: 'Crystal Clear', text: 'Mine crystal ore', icon: B.CRYSTAL_ORE, mine: B.CRYSTAL_ORE },
    { id: 'bedrock', name: 'Rock Bottom', text: 'Reach the bottom of the world', icon: B.BEDROCK, check: p => p.y < 4 && p.y > 0 },
    { id: 'glass', name: 'Glazier', text: 'Craft glass', icon: B.GLASS, craft: B.GLASS },
    { id: 'crafter', name: 'Handy', text: 'Craft 10 times', icon: B.STONEBRICK, goal: s => s.crafted / 10 },
    { id: 'swim', name: 'Take a Dip', text: 'Go for a swim', icon: B.WATER, check: p => p.inWater && !p.flying },
    { id: 'peak', name: 'Peak Performance', text: 'Stand above Y 100', icon: B.SNOW, check: p => p.y > 100 && p.onGround },
    { id: 'night', name: 'Night Owl', text: 'Be out under the stars at midnight', icon: B.CLOTH_BLACK, check: () => openSky && time > 0.72 && time < 0.78 },
    { id: 'fly', name: 'Take Flight', text: 'Fly in Creative mode', icon: B.CLOTH_WHITE, check: p => p.flying },
    { id: 'biomes', name: 'Explorer', text: 'Visit all 4 biomes', icon: B.SAND, goal: s => s.biomes.length / 4 },
    { id: 'build', name: 'Home Builder', text: 'Place 100 blocks', icon: B.BRICK, goal: s => s.placed / 100 },
    { id: 'master', name: 'Master Builder', text: 'Place 1000 blocks', icon: B.CLOTH_YELLOW, goal: s => s.placed / 1000 },
  ];
  let done = {};                                                  // achievement id -> true
  let stats = { walked: 0, placed: 0, crafted: 0, biomes: [] };
  let achTimer = 0, popTimer = 0;

  function award(id) {
    if (done[id] || !player) return;
    const a = ACHIEVEMENTS.find(x => x.id === id);
    done[id] = true;
    world.changed = true;
    $('pop-icon').src = CC.icon(a.icon);
    $('pop-name').textContent = a.name;
    $('ach-pop').classList.add('show');
    clearTimeout(popTimer);
    popTimer = setTimeout(() => $('ach-pop').classList.remove('show'), 4000);
    CC.sound('pop');
  }
  function checkAchievements() {
    // Is there open sky above the player? (also dims the held block in caves)
    let open = 1;
    for (let y = Math.floor(player.y + 2); y < CC.HEIGHT; y++) {
      if (CC.OPAQUE[world.get(Math.floor(player.x), y, Math.floor(player.z))]) { open = 0; break; }
    }
    openSky = open;
    world.gen.column(Math.floor(player.x), Math.floor(player.z));
    if (!stats.biomes.includes(world.gen.biome)) stats.biomes.push(world.gen.biome);
    for (const a of ACHIEVEMENTS) {
      if (done[a.id]) continue;
      if ((a.check && a.check(player)) || (a.goal && a.goal(stats) >= 1)) award(a.id);
    }
  }
  function openAchievements() {
    const list = $('ach-list');
    list.innerHTML = '';
    let n = 0;
    for (const a of ACHIEVEMENTS) {
      const got = !!done[a.id];
      if (got) n++;
      const card = el('div', 'ach' + (got ? ' got' : ''));
      const img = el('img'); img.alt = ''; img.src = CC.icon(a.icon);
      const body = el('div');
      body.append(el('b', '', a.name), el('span', '', a.text));
      if (a.goal && !got) {
        const bar = el('div', 'bar'), fill = el('div');
        fill.style.width = Math.min(100, a.goal(stats) * 100) + '%';
        bar.appendChild(fill);
        body.appendChild(bar);
      }
      card.append(img, body, el('i', '', got ? '✔' : ''));
      list.appendChild(card);
    }
    $('ach-count').textContent = n + ' of ' + ACHIEVEMENTS.length + ' unlocked';
    $('ach-bar').style.width = (n / ACHIEVEMENTS.length * 100) + '%';
    openMenu('achievements');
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
    const e = el('div', 'slot' + (cls ? ' ' + cls : ''));
    e.innerHTML = slotHTML(s);
    if (title) e.title = title;
    if (onClick) e.onclick = onClick;
    parent.appendChild(e);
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
          stats.crafted++;
          for (const a of ACHIEVEMENTS) if (a.craft === r.out[0]) award(a.id);
          drawInventory();
        };
        craft.appendChild(btn);
      }
    }
  }

  // -------------------------------------------------------------- saving ---
  function save() {
    if (!world || !player || demo) return;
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
      done, stats, edits,
    });
    if (ok) world.changed = false; else toast('Could not save - browser storage is full');
  }

  const nextTick = () => new Promise(r => setTimeout(r, 0));

  async function startWorld(saved, seedInput, chosenMode) {
    setState('loading');
    $('load-bar').style.width = '0';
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
    done = (saved && saved.done) || {};
    stats = Object.assign({ walked: 0, placed: 0, crafted: 0, biomes: [] }, saved && saved.stats);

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
      $('load-bar').style.width = ((dz + 3) * 20) + '%';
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
    unlock();
    world.dispose(renderer);
    startMenuWorld();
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
    swing = 1;
    for (const a of ACHIEVEMENTS) if (a.mine === t.id) award(a.id);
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
    swing = 1;
    stats.placed++;
    for (const a of ACHIEVEMENTS) if (a.place === id) award(a.id);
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

    const K = settings.keys;
    const damage = player.update(dt, {
      fwd: keys[K.forward] || keys.ArrowUp, back: keys[K.back] || keys.ArrowDown,
      left: keys[K.left] || keys.ArrowLeft, right: keys[K.right] || keys.ArrowRight,
      jump: keys[K.jump], sneak: keys[K.sneak], sprint: sprintHeld || keys[K.sprint],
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
    if (settings.dayCycle) time = (time + dt / DAY_SECONDS) % 1;
    seconds += dt;

    // View bobbing: a gentle sway that follows walking speed.
    const walking = player.onGround ? Math.min(1, Math.hypot(player.vx, player.vz) / 4.3) : 0;
    bobAmount += (walking - bobAmount) * Math.min(1, dt * 8);
    bobPhase += dt * 7.5 * (0.4 + walking);
    swing = Math.max(0, swing - dt * 4);
    if (player.onGround) stats.walked += Math.hypot(player.vx, player.vz) * dt;
    if ((achTimer += dt) > 0.5) { achTimer = 0; checkAchievements(); }
  }

  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  // Work out sky colours and fog for the time of day, then draw the scene.
  function draw(cam, timeOfDay, dist, underwater, highlight, crack, hand) {
    const ang = timeOfDay * Math.PI * 2, elev = Math.sin(ang);
    const dayF = CC.smooth(-0.15, 0.25, elev);
    const sunset = Math.max(0, 1 - Math.abs(elev) * 4);
    let fog = lerp3([0.03, 0.045, 0.1], [0.68, 0.81, 0.96], dayF);
    fog = lerp3(fog, [0.95, 0.52, 0.28], sunset * 0.6);
    const day = 0.3 + 0.7 * dayF;
    const fogFar = dist * 16 - 6;
    const env = {
      skyTop: lerp3([0.01, 0.015, 0.05], [0.3, 0.52, 0.92], dayF),
      fog, day, night: 1 - dayF,
      sun: [Math.cos(ang) * 0.94, elev * 0.94, 0.34],
      cloud: lerp3(lerp3([0.12, 0.13, 0.18], [1, 1, 1], dayF), [1, 0.7, 0.5], sunset * 0.4),
      fogNear: fogFar * 0.62, fogFar, seconds, underwater,
      clouds: settings.clouds, minLight: 0.015 + settings.brightness * 0.0013,
      // Sunlight colour: warm white by day, orange at sunset, dim blue moonlight at night.
      skyColor: lerp3(lerp3([0.2, 0.25, 0.4], [1, 0.98, 0.93], dayF), [1, 0.72, 0.5], sunset * 0.45 * dayF),
      glow: lerp3([0.1 * dayF, 0.08 * dayF, 0.04 * dayF], [0.85, 0.4, 0.12], sunset * 0.8),
      spec: dayF * 1.4,
    };
    if (underwater) {
      env.fog = [0.05 * day, 0.2 * day, 0.45 * day];
      env.fogNear = 0; env.fogFar = 28;
    }
    renderer.render(world, cam, env, highlight, crack, hand);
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
    if (!world || state === 'loading') return;
    if (!player) {                               // title screen backdrop
      const dist = Math.min(settings.dist, 7);
      menuCam.yaw += dt * 0.045;
      seconds += dt;
      world.update(menuCam.x, menuCam.z, dist, CC.mesher, renderer, 6);
      if (submenu && ++menuFrame % 3) return;     // blurred behind a menu: redraw less often
      draw({ x: menuCam.x, y: menuCam.y, z: menuCam.z, yaw: menuCam.yaw, pitch: -0.2, fov: 72 }, 0.11, dist, false, null, -1);
      return;
    }
    if (state === 'playing') step(dt);
    if (!player) return;
    world.update(player.x, player.z, settings.dist, CC.mesher, renderer, 7);
    if (state !== 'playing' && ++menuFrame % 3) return;   // paused: the world is blurred, so redraw less often

    const wantFov = settings.fov + (player.sprinting && !player.flying ? 8 : 0);
    fov += (wantFov - fov) * Math.min(1, dt * 10);
    const bob = settings.bob ? bobAmount : 0, side = Math.cos(bobPhase) * 0.035 * bob;
    const cam = {
      x: player.x + Math.cos(player.yaw) * side,
      y: player.y + player.eye + Math.abs(Math.sin(bobPhase)) * 0.06 * bob,
      z: player.z - Math.sin(player.yaw) * side,
      yaw: player.yaw, pitch: player.pitch, fov,
    };
    $('underwater').style.display = player.headInWater ? 'block' : 'none';
    const crack = mode === 'survival' && breakProgress > 0 ? Math.floor(breakProgress * 5) : -1;
    const held = inv.slots[inv.sel];
    const hand = held && state !== 'dead' ? { id: held.id, swing, bob: Math.sin(bobPhase * 2) * 0.012 * bob, light: 0.45 + 0.55 * openSky } : null;
    draw(cam, time, settings.dist, player.headInWater, state === 'playing' ? target : null, crack, hand);

    frames++;
    if ((debugTimer += dt) >= 0.5) {
      fps = Math.round(frames / debugTimer);
      frames = 0; debugTimer = 0;
      if (debugOn) drawDebug();
      if (settings.showFps) $('fps').textContent = fps + ' fps';
      if (demo) document.title = 'CC-OK loaded=' + world.chunks.size + ' drawn=' + renderer.drawn + ' queued=' + world.pending + ' fps=' + fps;
    }
  }

  // --------------------------------------------------------------- input ---
  document.addEventListener('keydown', e => {
    const code = e.code, K = settings.keys;
    if (rebinding) {                             // Options > Controls is waiting for a key
      e.preventDefault();
      if (code !== 'Escape') { settings.keys[rebinding] = code; saveSettings(); }
      rebinding = null;
      buildOptions();
      return;
    }
    if (e.target.tagName === 'INPUT' && e.target.type === 'text') {
      if (code === 'Enter' && submenu === 'newworld') $('btn-create').click();
      if (code === 'Escape') closeMenu();
      return;
    }
    if (state === 'playing') {
      if (code === 'Tab' || code.startsWith('Arrow') || Object.values(K).includes(code)) e.preventDefault();
      if (!e.repeat) {
        const now = performance.now();
        if (code === K.forward) { sprintHeld = now - sprintTap < 280; sprintTap = now; }
        if (code === K.jump) {
          if (mode === 'creative' && now - jumpTap < 280) {
            player.flying = !player.flying; player.vy = 0;
            toast(player.flying ? 'Flying' : 'Walking');
            jumpTap = 0;
          } else jumpTap = now;
        }
        if (code.startsWith('Digit') && code !== 'Digit0') select(Number(code[5]) - 1);
        if (code === K.inventory) { heldSlot = -1; setState('inventory'); unlock(); drawInventory(); return; }
        if (code === K.achievements) { pause(); openAchievements(); return; }
        if (code === K.debug) { debugOn = !debugOn; $('debug').classList.toggle('hidden', !debugOn); if (debugOn) drawDebug(); }
      }
      keys[code] = true;
    } else if (e.repeat) {
      return;
    } else if (state === 'inventory' && (code === K.inventory || code === 'Escape')) {
      resume();
    } else if (code === 'Escape') {
      if (submenu) closeMenu();
      else if (state === 'paused') resume();
    }
  });
  document.addEventListener('keyup', e => {
    keys[e.code] = false;
    if (e.code === settings.keys.forward) sprintHeld = false;
  });
  document.addEventListener('mousemove', e => {
    if (state !== 'playing' || !player || (!demo && document.pointerLockElement !== canvas)) return;
    if (demo && !e.buttons) return;
    const k = 0.0023 * settings.sens / 100;
    player.yaw -= e.movementX * k;
    player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch - e.movementY * k * (settings.invertY ? -1 : 1)));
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
  document.addEventListener('fullscreenchange', () => { if (submenu === 'options') buildOptions(); });
  document.addEventListener('click', e => { if (e.target.closest('button')) CC.sound('click'); });
  window.addEventListener('blur', () => { if (state === 'playing' && !demo) pause(); });
  window.addEventListener('resize', applySettings);
  window.addEventListener('beforeunload', save);

  // ------------------------------------------------------------- buttons ---
  const MODE_HELP = {
    creative: 'Unlimited blocks, instant breaking, and flight. Just build.',
    survival: 'Mine blocks to collect them, craft new ones, and watch your health.',
  };
  function pickMode(m) {
    newMode = m;
    $('btn-mode').textContent = 'Game Mode: ' + upper(m);
    $('mode-help').textContent = MODE_HELP[m];
  }
  $('btn-continue').onclick = () => { const s = readJSON(SAVE_KEY); if (s) startWorld(s); };
  $('btn-new').onclick = () => {
    $('overwrite').classList.toggle('hidden', !readJSON(SAVE_KEY));
    pickMode(newMode);
    openMenu('newworld');
    $('seed').focus();
  };
  $('btn-mode').onclick = () => pickMode(newMode === 'creative' ? 'survival' : 'creative');
  $('btn-create').onclick = () => startWorld(null, $('seed').value, newMode);
  $('btn-options').onclick = $('btn-options2').onclick = () => openOptions('General');
  $('btn-controls').onclick = $('btn-controls2').onclick = () => openOptions('Controls');
  for (const b of document.querySelectorAll('.back')) b.onclick = closeMenu;
  $('btn-resume').onclick = resume;
  $('btn-achievements').onclick = openAchievements;
  $('btn-quit').onclick = $('btn-quit2').onclick = quitToTitle;
  $('btn-respawn').onclick = () => {
    player.x = spawn.x; player.y = spawn.y; player.z = spawn.z;
    player.vx = player.vy = player.vz = 0;
    player.health = 20; player.fallPeak = spawn.y;
    drawHotbar();
    resume();
  };

  // ---------------------------------------------------------------- boot ---
  renderer = new CC.Renderer(canvas);
  CC.smoothLight = !settings.smooth;   // force applySettings to sync both lighting flags
  const css = document.documentElement.style;
  css.setProperty('--tile-stone', 'url(' + CC.tileCanvas(CC.TILE.stone).toDataURL() + ')');
  css.setProperty('--tile-dirt', 'url(' + CC.tileCanvas(CC.TILE.dirt).toDataURL() + ')');
  applySettings();
  drawLogo();
  startMenuWorld();
  setState('title');
  requestAnimationFrame(frame);
  if (demo) startWorld(null, 'demo', /survival/.test(location.search) ? 'survival' : 'creative');
  CC.debug = { tick, openOptions, openAchievements, award, get done() { return done; }, get stats() { return stats; }, setTime(t) { time = t; }, get state() { return state; }, get world() { return world; }, get player() { return player; }, inv, settings };
})();
