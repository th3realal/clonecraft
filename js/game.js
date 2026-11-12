'use strict';
// The game itself: menus, options, input, survival rules (health, hunger, air),
// mining and combat, workstations, saving, and the main loop that ties the
// world, player, mobs and renderer together.
(function () {
  const $ = id => document.getElementById(id);
  const B = CC.B, I = CC.I;
  const SAVE_KEY = 'clonecraft.world.v1', SETTINGS_KEY = 'clonecraft.settings.v2';
  const DAY_SECONDS = 1200;                       // one full day/night cycle = 20 minutes
  const demo = /[?&]demo/.test(location.search);  // index.html?demo starts a world with no menus (for testing)
  const canvas = $('game');

  let renderer, world = null, player = null;      // player is null while the title screen shows its backdrop world
  let ents = new CC.Entities(), tiles = new Map(); // mobs + dropped items; furnace/chest contents by "x,y,z"
  let state = 'title';              // title | loading | playing | paused | inventory | dead
  let submenu = null;               // extra screen open on top of title/paused (options, newworld, achievements)
  let mode = 'creative', newMode = 'creative', seedText = '';
  let time = 0.08, seconds = 0;     // time of day 0..1 (0 = sunrise) and seconds played
  let spawn = { x: 0, y: 80, z: 0 };
  const inv = { slots: new Array(36).fill(null), sel: 0 };   // slots 0-8 are the hotbar
  const keys = {};
  let mouseL = false, mouseR = false, attackQueued = false, clickCooldown = 0;
  let target = null, targetMob = null, breakProgress = 0, breakKey = '', digTimer = 0;
  let waterQ = [], waterBudget = 0, waterTimer = 0;
  let sprintTap = 0, sprintHeld = false, jumpTap = 0;
  let saveTimer = 0, regenTimer = 0, airTimer = 0, furnaceTimer = 0, fov = 70;
  let eating = 0, eatSound = 0, invuln = 0, hurtFlash = 0, deathMsg = '', hudDirty = true;
  let lastX = 0, lastZ = 0;
  let drawing = 0, shake = 0, cropTimer = 0, villageTimer = 0, lastFoe = null, lastFoeT = 0, tradingWith = null;
  let villagesDone = new Set();     // villages whose settlers have already moved in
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
  // Sprint is not on Ctrl because Ctrl+W closes the browser tab.
  const DEFAULT_KEYS = {
    forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space',
    sneak: 'ShiftLeft', sprint: 'KeyR', drop: 'KeyQ', inventory: 'KeyE', achievements: 'KeyL', debug: 'F3',
  };
  const stored = readJSON(SETTINGS_KEY) || {};
  if (stored.keys && stored.keys.sprint === 'KeyQ') stored.keys.sprint = 'KeyR';   // Q is now "drop item"
  const settings = Object.assign({
    fov: 70, sens: 100, invertY: false, volume: 80, bob: true, dayCycle: true, difficulty: 'normal',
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
    hudDirty = true;
  }

  // Each tab is a list of controls: [type, setting, ...details].
  const OPTION_TABS = {
    General: [
      ['range', 'fov', 'Field of view', 50, 110, 1, v => v === 70 ? 'Normal' : v + '°'],
      ['range', 'sens', 'Mouse sensitivity', 10, 250, 5, v => v + '%'],
      ['range', 'volume', 'Volume', 0, 100, 5, v => v ? v + '%' : 'Off'],
      ['cycle', 'difficulty', 'Difficulty', ['peaceful', 'easy', 'normal', 'hard']],
      ['toggle', 'invertY', 'Invert mouse'],
      ['toggle', 'bob', 'View bobbing'],
      ['toggle', 'dayCycle', 'Daylight cycle'],
    ],
    Video: [
      ['range', 'dist', 'Render distance', 3, 16, 1, v => v + ' chunks'],
      ['range', 'brightness', 'Brightness', 0, 100, 5, v => v === 0 ? 'Moody' : v === 100 ? 'Bright' : v + '%'],
      ['range', 'renderScale', 'Render scale', 50, 100, 10, v => v + '%'],
      ['cycle', 'gui', 'GUI Scale', ['auto', 'small', 'normal', 'large']],
      ['toggle', 'smooth', 'Smooth lighting'],
      ['toggle', 'fancyLeaves', 'Fancy leaves'],
      ['toggle', 'clouds', 'Clouds'],
      ['toggle', 'showFps', 'Show FPS'],
      ['fullscreen', null, 'Fullscreen'],
    ],
    Controls: null,   // built by buildControls()
  };
  const OPTION_HELP = {
    General: 'Peaceful: no monsters, hunger refills. Hard: monsters hit harder and starving can kill.',
    Video: 'Game feels slow? Lower render distance or render scale, or turn off fancy leaves.',
    Controls: 'Click a key, then press the new one. Esc cancels.',
  };
  const ACTIONS = [
    ['forward', 'Walk Forward'], ['back', 'Walk Backward'], ['left', 'Strafe Left'], ['right', 'Strafe Right'],
    ['jump', 'Jump / Fly Up'], ['sneak', 'Sneak / Fly Down'], ['sprint', 'Sprint'], ['drop', 'Drop Item'],
    ['inventory', 'Inventory'], ['achievements', 'Achievements'], ['debug', 'Debug Info'],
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
    const onOff = v => v ? 'ON' : 'OFF';
    for (const [type, key, label, a, b, c, fmt] of OPTION_TABS[optTab]) {
      if (type === 'range') {
        // A slider: the label and value are written across a dark trough with a sliding handle.
        const wrap = el('div', 'slider'), text = el('span'), input = el('input');
        input.type = 'range'; input.min = a; input.max = b; input.step = c; input.value = settings[key];
        const show = () => { text.textContent = label + ': ' + fmt(settings[key]); wrap.style.setProperty('--p', (settings[key] - a) / (b - a)); };
        input.oninput = () => { settings[key] = Number(input.value); show(); changed(); };
        show();
        wrap.append(text, input);
        body.appendChild(wrap);
      } else if (type === 'toggle') {
        const btn = el('button', '', label + ': ' + onOff(settings[key]));
        btn.onclick = () => { settings[key] = !settings[key]; changed(); buildOptions(); };
        body.appendChild(btn);
      } else if (type === 'cycle') {
        const btn = el('button', '', label + ': ' + upper(settings[key]));
        btn.onclick = () => { settings[key] = a[(a.indexOf(settings[key]) + 1) % a.length]; changed(); buildOptions(); };
        body.appendChild(btn);
      } else if (type === 'fullscreen') {
        const btn = el('button', '', label + ': ' + onOff(!!document.fullscreenElement));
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
      const btn = el('button', rebinding === action ? 'wait' : clash ? 'clash' : '');
      btn.appendChild(el('span', '', rebinding === action ? '> Press a key <' : keyName(code)));
      btn.onclick = () => { rebinding = action; buildOptions(); };
      row.append(el('span', '', label), btn);
      body.appendChild(row);
    }
    const reset = el('button', '', 'Reset Keys');
    reset.onclick = () => { settings.keys = Object.assign({}, DEFAULT_KEYS); saveSettings(); buildOptions(); };
    body.appendChild(reset);
    body.appendChild(el('p', 'help wide',
      'Left click: break / attack  •  Right click: place, use, or hold to eat  •  Middle click: pick block  •  1-9 or wheel: hotbar  •  ' +
      'Double-tap forward: sprint  •  Double-tap jump: fly (Creative)  •  Esc: game menu'));
  }

  // ------------------------------------------------------------- screens ---
  function showOnly(id) {
    for (const s of document.querySelectorAll('.screen')) s.classList.add('hidden');
    if (id) $(id).classList.remove('hidden');
  }
  function setState(s) {
    if (state === 'inventory' && s !== 'inventory') ui.close();
    state = s;
    submenu = null; rebinding = null;
    showOnly({ title: 'title', loading: 'loading', paused: 'pause', inventory: 'inventory', dead: 'dead' }[s]);
    $('hud').classList.toggle('hidden', s === 'title' || s === 'loading');
    $('crosshair').classList.toggle('hidden', s !== 'playing');
    if (s !== 'playing') { mouseL = mouseR = false; attackQueued = false; for (const k in keys) keys[k] = false; }
    if (s === 'title') {
      const saved = readJSON(SAVE_KEY);
      $('btn-continue').disabled = !saved;
      $('continue-info').textContent = saved ? upper(saved.mode) + ' Mode  •  Seed: ' + saved.seedText : 'No saved world yet';
      $('splash').textContent = SPLASHES[Math.floor(Math.random() * SPLASHES.length)];
    }
    if (s === 'paused') $('pause-info').textContent = upper(mode) + ' Mode  •  ' + upper(settings.difficulty) + '  •  Seed: ' + seedText;
    hudDirty = true;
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
  function openInventory(kind, tile) {
    setState('inventory'); unlock();
    ui.open(kind, tile);
  }

  let toastTimer = 0;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').style.opacity = 1;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').style.opacity = 0; }, 1800);
  }

  // The title logo: chunky 3D letters built from the game's own stone texture.
  function drawLogo() {
    const FONT = {
      C: '01110100011000010000100001000101110', L: '10000100001000010000100001000011111',
      O: '01110100011000110001100011000101110', N: '10001110011010110011100011000110001',
      E: '11111100001000011110100001000011111', R: '11110100011000111110101001001010001',
      A: '01110100011000111111100011000110001', F: '11111100001000011110100001000010000',
      T: '11111001000010000100001000010000100',
    };
    const text = 'CLONECRAFT', S = CC.TILE_SIZE, depth = 12, pad = 6;
    const cols = text.length * 6 - 1, c = $('logo');
    c.width = cols * S + pad * 2; c.height = 7 * S + depth + pad * 2;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    const on = (col, row) => {
      const ch = FONT[text[(col / 6) | 0]], x = col % 6;
      return col >= 0 && col < cols && row >= 0 && row < 7 && x < 5 && ch[row * 5 + x] === '1';
    };
    const each = fn => { for (let row = 0; row < 7; row++) for (let col = 0; col < cols; col++) if (on(col, row)) fn(pad + col * S, pad + row * S, col, row); };
    g.fillStyle = '#000';                                        // black outline around the whole letter shape
    each((x, y) => g.fillRect(x - 4, y - 4, S + 8, S + depth + 8));
    each((x, y) => {                                             // dark extruded underside
      const grad = g.createLinearGradient(0, y, 0, y + S + depth);
      grad.addColorStop(0, '#3a3a3a'); grad.addColorStop(1, '#161616');
      g.fillStyle = grad;
      g.fillRect(x, y, S, S + depth);
    });
    each((x, y, col, row) => {                                   // stone faces with lit and shaded edges
      g.drawImage(CC.tileCanvas(CC.TILE.stone), x, y, S, S);
      const grad = g.createLinearGradient(0, y, 0, y + S);
      grad.addColorStop(0, 'rgba(255,255,255,0.22)'); grad.addColorStop(1, 'rgba(0,0,0,0.12)');
      g.fillStyle = grad; g.fillRect(x, y, S, S);
      g.fillStyle = 'rgba(255,255,255,0.45)';
      if (!on(col, row - 1)) g.fillRect(x, y, S, 3);
      if (!on(col - 1, row)) g.fillRect(x, y, 3, S);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      if (!on(col + 1, row)) g.fillRect(x + S - 3, y, 3, S);
    });
  }
  const SPLASHES = ['Now with mobs!', 'Punch a tree!', 'Watch out for Shamblers!', '100% hand-painted pixels!', 'Built by the AI Club!',
    'Hunger is real!', 'Crafting in 3x3!', 'Open source!', 'Mind the spiders!', 'Smelt responsibly!', 'Voxel-tastic!', 'Also try survival!'];

  // A quiet world that turns slowly behind the title screen.
  function startMenuWorld() {
    world = new CC.World(20260);
    player = null;
    ents = new CC.Entities();
    let best = 0;
    for (let i = 0; i < 300; i++) {
      const x = Math.round(Math.cos(i * 0.7) * i * 5), z = Math.round(Math.sin(i * 0.7) * i * 5);
      const h = world.gen.column(x, z);
      if (h > CC.SEA + 2 && h < 70 && world.gen.biome === 1) { menuCam.x = x + 0.5; menuCam.z = z + 0.5; best = h; break; }
    }
    menuCam.y = Math.max(best, CC.SEA) + 15;
  }

  // -------------------------------------------------------- achievements ---
  // Progress is saved with each world. get: unlocks when any of these items is
  // in your inventory; place: placing that block; check(p): tested twice a
  // second; goal(stats): progress 0..1; others are awarded by name in the code.
  const SWORDS = [283, 287, 291, 295, 299];
  const ACHIEVEMENTS = [
    { id: 'wood', name: 'Lumberjack', text: 'Collect a log', icon: B.LOG, get: [B.LOG, B.PALE_LOG] },
    { id: 'table', name: 'Workshop', text: 'Craft a crafting table', icon: B.TABLE, get: [B.TABLE] },
    { id: 'pick', name: 'Strike the Earth', text: 'Craft a pickaxe', icon: 280, get: [280, 284, 288, 292, 296] },
    { id: 'stone', name: 'Stone Age', text: 'Mine some cobblestone', icon: B.COBBLE, get: [B.COBBLE] },
    { id: 'stonepick', name: 'Better Tools', text: 'Craft a stone pickaxe', icon: 284, get: [284] },
    { id: 'torch', name: 'Let There Be Light', text: 'Craft torches', icon: B.TORCH, get: [B.TORCH] },
    { id: 'furnace', name: 'Hot Stuff', text: 'Build a furnace', icon: B.FURNACE, get: [B.FURNACE] },
    { id: 'iron', name: 'Ironclad', text: 'Smelt an iron ingot', icon: I.IRON, get: [I.IRON] },
    { id: 'ironpick', name: 'Heavy Metal', text: 'Craft an iron pickaxe', icon: 288, get: [288] },
    { id: 'crystal', name: 'Crystal Clear', text: 'Mine a crystal', icon: I.CRYSTAL, get: [I.CRYSTAL] },
    { id: 'sword', name: 'Armed and Ready', text: 'Craft a sword', icon: 283, get: SWORDS },
    { id: 'chest', name: 'Storage Solution', text: 'Craft a chest', icon: B.CHEST, get: [B.CHEST] },
    { id: 'hunter', name: 'Hunter-Gatherer', text: 'Collect raw meat from all 4 animals', icon: I.RAW_BEEF, goal: s => s.meats.length / 4 },
    { id: 'cook', name: 'Home Cooking', text: 'Cook some meat', icon: I.COOKED_PORK, get: [263, 265, 267, 269] },
    { id: 'eat', name: 'Snack Time', text: 'Eat something', icon: I.APPLE },
    { id: 'kill', name: 'Night Watch', text: 'Defeat a monster', icon: 287 },
    { id: 'slayer', name: 'Monster Slayer', text: 'Defeat 10 monsters', icon: 299, goal: s => s.kills / 10 },
    { id: 'night', name: 'Survivor', text: 'Make it through a night in Survival', icon: B.CLOTH_BLACK },
    { id: 'cave', name: 'Spelunker', text: 'Go deep underground (below Y 30)', icon: B.MOSSY, check: p => p.y < 30 && !openSky },
    { id: 'bedrock', name: 'Rock Bottom', text: 'Reach the bottom of the world', icon: B.BEDROCK, check: p => p.y < 4 && p.y > 0 },
    { id: 'swim', name: 'Take a Dip', text: 'Go for a swim', icon: B.WATER, check: p => p.inWater && !p.flying },
    { id: 'biomes', name: 'Explorer', text: 'Visit all 4 biomes', icon: B.SAND, goal: s => s.biomes.length / 4 },
    { id: 'build', name: 'Home Builder', text: 'Place 100 blocks', icon: B.BRICK, goal: s => s.placed / 100 },
    { id: 'fly', name: 'Take Flight', text: 'Fly in Creative mode', icon: I.FEATHER, check: p => p.flying },
    { id: 'bread', name: 'Bake Bread', text: 'Turn wheat into bread', icon: I.BREAD, get: [I.BREAD] },
    { id: 'village', name: 'Neighbours', text: 'Find a village', icon: B.HAY },
    { id: 'trade', name: 'Fair Deal', text: 'Trade with a settler', icon: I.AMBER },
    { id: 'tame', name: 'Best Friend', text: 'Tame a wolf with a bone', icon: I.BONE },
    { id: 'breed', name: 'Family Farm', text: 'Breed two animals', icon: I.WHEAT },
    { id: 'sniper', name: 'Sharpshooter', text: 'Defeat a monster with an arrow', icon: I.BOW },
  ];
  const freshStats = () => ({ walked: 0, placed: 0, crafted: 0, kills: 0, biomes: [], meats: [], night: false, diedTonight: false });
  let done = {};                                                  // achievement id -> true
  let stats = freshStats();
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
  function checkAchievements(itemsOnly) {
    if (!itemsOnly) {
      openSky = CC.openSky(world, player.x, player.y + 2, player.z) ? 1 : 0;
      world.gen.column(Math.floor(player.x), Math.floor(player.z));
      if (!stats.biomes.includes(world.gen.biome)) stats.biomes.push(world.gen.biome);
    }
    const have = new Set(inv.slots.filter(s => s).map(s => s.id));
    for (const meat of [262, 264, 266, 268]) if (have.has(meat) && !stats.meats.includes(meat)) stats.meats.push(meat);
    for (const a of ACHIEVEMENTS) {
      if (done[a.id]) continue;
      if ((!itemsOnly && ((a.check && a.check(player)) || (a.goal && a.goal(stats) >= 1))) || (a.get && a.get.some(id => have.has(id)))) award(a.id);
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
        const bar = el('div', 'progress'), fill = el('div');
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
  // Add a stack to the inventory (hotbar first). Returns how many didn't fit.
  function give(st) {
    let n = st.count;
    const mx = CC.maxStack(st.id), dmg = st.dmg || 0;
    for (const s of inv.slots) {
      if (n > 0 && s && s.id === st.id && (s.dmg || 0) === dmg && s.count < mx) { const k = Math.min(n, mx - s.count); s.count += k; n -= k; }
    }
    for (let i = 0; i < 36 && n > 0; i++) {
      if (!inv.slots[i]) { const k = Math.min(n, mx); inv.slots[i] = { id: st.id, count: k, dmg }; n -= k; }
    }
    hudDirty = true;
    return n;
  }
  // Throw a stack out in front of the player.
  function throwStack(st) {
    if (!st || !player) return;
    const f = player.forward();
    ents.addDrop({ id: st.id, count: st.count, dmg: st.dmg || 0 }, player.x, player.y + player.eye - 0.3, player.z, f[0] * 5, f[1] * 5 + 1.5, f[2] * 5, 1.5);
  }
  function held() { return inv.slots[inv.sel]; }

  const ui = new CC.InventoryUI({
    inv, mode: () => mode, drop: throwStack, sound: CC.sound,
    changed: () => { hudDirty = true; },
    crafted: () => { stats.crafted++; },
    traded: (m, o) => traded(m, o),
  });

  // Tools wear out as they're used.
  function wearTool(n) {
    const s = held(), t = s && CC.toolOf(s.id);
    if (!t || mode !== 'survival') return;
    s.dmg = (s.dmg || 0) + n;
    if (s.dmg >= t.dur) { inv.slots[inv.sel] = null; CC.sound('tool'); toast(CC.itemName(s.id) + ' broke!'); }
    hudDirty = true;
  }

  // HUD: hotbar, hearts, hunger and air bubbles. Rebuilt only when something changes.
  const ICONS = {};
  function icon(kind, fill) { return '<i style="background-image:url(' + (ICONS[kind + fill] || (ICONS[kind + fill] = CC.hudIcon(kind, fill))) + ')"></i>'; }
  function iconRow(kind, value, halves) {
    let h = '';
    for (let i = 0; i < 10; i++) h += icon(kind, value >= i * 2 + 2 ? 'full' : halves && value === i * 2 + 1 ? 'half' : 'empty');
    return h;
  }
  function drawHUD() {
    hudDirty = false;
    if (player && state !== 'dead') checkAchievements(true);   // picked up or crafted something new?
    const bar = $('hotbar');
    if (bar.children.length !== 9) { bar.innerHTML = ''; for (let i = 0; i < 9; i++) bar.appendChild(el('div', 'slot')); }
    for (let i = 0; i < 9; i++) {
      const e = bar.children[i], s = inv.slots[i], key = (i === inv.sel) + ':' + (s ? s.id + ':' + s.count + ':' + (s.dmg || 0) : '');
      if (e.dataset.k === key) continue;
      e.dataset.k = key;
      e.className = 'slot' + (i === inv.sel ? ' sel' : '');
      e.innerHTML = ui.slotHTML(s);
    }
    const survival = mode === 'survival' && !!player;
    const hearts = survival ? iconRow('heart', player.health, true) : '';
    const food = survival ? iconRow('food', player.food, true) : '';
    const bubbles = survival && (player.headInWater || player.air < 15) ? iconRow('air', Math.ceil(player.air / 1.5) * 2, false) : '';
    if ($('hearts').dataset.k !== hearts) { $('hearts').innerHTML = hearts; $('hearts').dataset.k = hearts; }
    if ($('food').dataset.k !== food) { $('food').innerHTML = food; $('food').dataset.k = food; }
    if ($('air').dataset.k !== bubbles) { $('air').innerHTML = bubbles; $('air').dataset.k = bubbles; }
    $('hearts').classList.toggle('shake', survival && player.health <= 4);
    $('food').classList.toggle('shake', survival && player.sat <= 0 && player.food < 20);
  }
  let nameTimer = 0;
  function select(i) {
    inv.sel = (i + 9) % 9;
    hudDirty = true;
    eating = 0;
    const s = held();
    $('itemname').textContent = s ? CC.itemName(s.id) : '';
    $('itemname').style.opacity = 1;
    clearTimeout(nameTimer);
    nameTimer = setTimeout(() => { $('itemname').style.opacity = 0; }, 1500);
  }

  // ------------------------------------------------------------- health ---
  const CAUSES = {
    fall: 'You fell from a high place', starve: 'You starved to death', drown: 'You drowned',
    void: 'You fell out of the world',
  };
  function hurtPlayer(amount, cause, fromX, fromZ, attacker) {
    if (attacker) { lastFoe = attacker; lastFoeT = 8; }
    if (mode !== 'survival' || state === 'dead' || amount <= 0 || !player) return;
    const fromMob = cause.startsWith('mob:');
    if (fromMob && invuln > 0) return;
    player.health = Math.max(0, player.health - amount);
    player.exh += 0.1;
    invuln = 0.5; hurtFlash = 0.45;
    CC.sound('hurt');
    if (fromX !== undefined) {                       // knocked back away from the attacker
      const dx = player.x - fromX, dz = player.z - fromZ, l = Math.hypot(dx, dz) || 1;
      player.vx = dx / l * 7; player.vz = dz / l * 7; player.vy = 6; player.knock = 0.3;
    }
    hudDirty = true;
    if (player.health <= 0) die(fromMob ? 'You were slain by a ' + cause.slice(4) : CAUSES[cause] || 'You died');
  }
  function heal(n) { player.health = Math.min(20, player.health + n); hudDirty = true; }
  function die(msg) {
    ui.close();
    for (let i = 0; i < 36; i++) {                   // everything you carry spills out
      if (inv.slots[i]) ents.addDrop(inv.slots[i], player.x, player.y + 1, player.z);
      inv.slots[i] = null;
    }
    stats.diedTonight = true;
    deathMsg = msg;
    $('death-msg').textContent = msg;
    setState('dead'); unlock();
    save();
  }

  // Hunger, regeneration, starving and drowning - the survival rules.
  function survivalTick(dt) {
    const p = player, diff = settings.difficulty;
    const moved = Math.hypot(p.x - lastX, p.z - lastZ);
    lastX = p.x; lastZ = p.z;
    if (moved < 2) {
      if (p.sprinting && !p.inWater) p.exh += 0.1 * moved;
      else if (p.inWater) p.exh += 0.01 * moved;
    }
    if (p.jumped) p.exh += p.sprinting ? 0.2 : 0.05;
    if (p.exh >= 4) {
      p.exh -= 4;
      if (p.sat > 0) p.sat = Math.max(0, p.sat - 1);
      else if (diff !== 'peaceful') { p.food = Math.max(0, p.food - 1); hudDirty = true; }
    }
    regenTimer += dt;
    if (diff === 'peaceful') {
      if (regenTimer >= 1) { regenTimer = 0; if (p.health < 20) heal(1); if (p.food < 20) { p.food++; hudDirty = true; } }
    } else if (p.sat > 0 && p.food >= 20 && p.health < 20) {
      if (regenTimer >= 0.5) { regenTimer = 0; p.exh += Math.min(p.sat, 6); heal(1); }
    } else if (p.food >= 18 && p.health < 20) {
      if (regenTimer >= 4) { regenTimer = 0; p.exh += 6; heal(1); }
    } else if (p.food <= 0) {
      if (regenTimer >= 4) {
        regenTimer = 0;
        const floor = diff === 'easy' ? 10 : diff === 'normal' ? 1 : 0;
        if (p.health > floor) hurtPlayer(1, 'starve');
      }
    } else regenTimer = Math.min(regenTimer, 4);

    if (p.headInWater) {
      p.air = Math.max(0, p.air - dt);
      hudDirty = true;
      if (p.air <= 0 && (airTimer += dt) >= 1) { airTimer = 0; hurtPlayer(2, 'drown'); }
    } else if (p.air < 15) { p.air = Math.min(15, p.air + dt * 10); hudDirty = true; }
  }

  function eat() {
    const s = held(), f = s && CC.foodOf(s.id);
    if (!f) return;
    player.food = Math.min(20, player.food + f[0]);
    player.sat = Math.min(player.food, player.sat + f[1]);
    if (--s.count <= 0) inv.slots[inv.sel] = null;
    CC.sound('pop');
    award('eat');
    hudDirty = true;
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
    const p = player;
    const ok = writeJSON(SAVE_KEY, {
      v: 2, seedText, seed: world.seed, mode, time, spawn, sel: inv.sel,
      player: { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, flying: p.flying, health: p.health, food: p.food, sat: p.sat, exh: p.exh, air: p.air },
      dead: state === 'dead' ? deathMsg : null,
      inv: inv.slots.map(s => s ? [s.id, s.count, s.dmg || 0] : 0),
      tiles: [...tiles], entities: ents.save(), villages: [...villagesDone],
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
    ents = new CC.Entities();
    tiles = new Map(saved && saved.tiles || []);
    villagesDone = new Set(saved && saved.villages || []);
    drawing = 0; shake = 0; tradingWith = null; lastFoe = null;
    done = (saved && saved.done) || {};
    stats = Object.assign(freshStats(), saved && saved.stats);

    if (saved) {
      Object.assign(player, saved.player);
      spawn = saved.spawn;
      time = saved.time;
      saved.inv.forEach((s, i) => { inv.slots[i] = s ? { id: s[0], count: s[1], dmg: s[2] || 0 } : null; });
      inv.sel = saved.sel || 0;
      ents.load(saved.entities);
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
        [B.GRASS, B.STONE, B.COBBLE, B.PLANKS, B.LOG, B.GLASS, B.BRICK, B.TORCH, 291].forEach((id, i) => { inv.slots[i] = { id, count: 1, dmg: 0 }; });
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
    lastX = player.x; lastZ = player.z;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) CC.mesher.build(world, world.chunk(pcx + dx, pcz + dz), renderer);

    waterQ = []; breakProgress = 0; target = null; targetMob = null; seconds = 0; eating = 0; invuln = 0; hurtFlash = 0;
    hudDirty = true;
    if (demo) { player.flying = true; player.y += 14; player.pitch = -0.3; player.yaw = 0.6; }
    if (saved && saved.dead) { deathMsg = saved.dead; $('death-msg').textContent = deathMsg; setState('dead'); }
    else resume();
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
  const tileKey = (x, y, z) => x + ',' + y + ',' + z;
  const dropAt = (stack, x, y, z) => ents.addDrop(stack, x + 0.5, y + 0.3, z + 0.5,
    (Math.random() - 0.5) * 2, 2.5, (Math.random() - 0.5) * 2, 0.5);

  // Called after a block is removed: things resting on it react.
  function afterRemove(x, y, z) {
    const up = world.get(x, y + 1, z);
    if (CC.NEEDS_FLOOR[up]) {                                      // plants and torches need ground
      world.set(x, y + 1, z, B.AIR);
      if (mode === 'survival') for (const [id, n] of CC.blockDrops(up, 0, Math.random)) dropAt({ id, count: n, dmg: 0 }, x, y + 1, z);
    } else if (CC.FALLS[up]) settle(x, y + 1, z);                  // sand and gravel fall
    for (const [dx, dy, dz] of NEIGHBOURS) {                       // water pours into the gap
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
      if (waterBudget > 0 && (id === B.AIR || CC.SHAPE[id] === 1 || CC.SHAPE[id] === 3) && world.chunk(x >> 4, z >> 4)) {
        if (CC.SHAPE[id] === 3 && mode === 'survival') dropAt({ id: B.TORCH, count: 1, dmg: 0 }, x, y, z);   // water washes torches away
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
    const s = held();
    world.set(t.x, t.y, t.z, B.AIR);
    CC.sound('dig');
    ents.particles(CC.TEXF[t.id * 6 + 2], t.x + 0.5, t.y + 0.5, t.z + 0.5, 10, 1.6, 2.4);
    swing = 1;
    const key = tileKey(t.x, t.y, t.z), tile = tiles.get(key);
    if (tile) {                                                    // furnace / chest contents spill out
      for (const st of tile.slots) if (st) dropAt(st, t.x, t.y, t.z);
      tiles.delete(key);
    }
    if (mode === 'survival') {
      for (const [id, n] of CC.blockDrops(t.id, s ? s.id : 0, Math.random)) dropAt({ id, count: n, dmg: 0 }, t.x, t.y, t.z);
      if (CC.HARD[t.id] > 0) wearTool(s && CC.toolOf(s.id) && CC.toolOf(s.id).kind === 'sword' ? 2 : 1);
      player.exh += 0.005;
    }
    afterRemove(t.x, t.y, t.z);
  }

  function placeBlock(t) {
    const item = held();
    if (!item || !CC.isBlock(item.id)) return;
    let id = item.id;
    let x = t.x, y = t.y, z = t.z;
    if (CC.SHAPE[t.id] !== 1) {                                  // plants are simply built over
      if (!t.nx && !t.ny && !t.nz) return;
      x += t.nx; y += t.ny; z += t.nz;
    }
    if (y < 1 || y >= CC.HEIGHT || !CC.REPLACEABLE[world.get(x, y, z)]) return;
    if (CC.SOLID[id]) {
      if (player.overlapsBlock(x, y, z)) return;
      for (const m of ents.mobs) {
        if (!m.dead && x + 1 > m.x - m.hw && x < m.x + m.hw && y + 1 > m.y && y < m.y + m.h && z + 1 > m.z - m.hw && z < m.z + m.hw) return;
      }
    }
    const below = world.get(x, y - 1, z);
    if (CC.SHAPE[id] === 1 && below !== B.GRASS && below !== B.DIRT) return;
    if (CC.SHAPE[id] === 3 && !CC.SOLID[below]) return;
    if (CC.FACING[id]) {                                         // furnaces and chests face you
      const f = player.forward();
      id = CC.FACING[id][Math.abs(f[0]) > Math.abs(f[2]) ? (f[0] > 0 ? 3 : 2) : (f[2] > 0 ? 0 : 1)];
    }
    world.set(x, y, z, id);
    CC.sound('place');
    swing = 1;
    stats.placed++;
    if (mode === 'survival') {
      if (--item.count <= 0) inv.slots[inv.sel] = null;
      hudDirty = true;
    }
    if (CC.FALLS[id]) settle(x, y, z);
    if (id === B.WATER) { waterQ.push([x, y, z]); waterBudget = 48; }
  }

  // Right-clicking a crafting table, furnace or chest opens it.
  function interact(t) {
    const kind = CC.INTERACT[t.id];
    if (kind === 'table') { openInventory('table'); return; }
    const key = tileKey(t.x, t.y, t.z);
    let tile = tiles.get(key);
    if (!tile) {
      tile = kind === 'chest' ? { type: 'chest', slots: new Array(27).fill(null) } : { type: 'furnace', slots: [null, null, null], burn: 0, burnMax: 0, cook: 0 };
      tiles.set(key, tile);
    }
    openInventory(kind, tile);
  }

  // Furnaces smelt while their chunk is loaded, whether or not anyone is watching.
  function tickFurnaces(dt) {
    for (const [key, t] of tiles) {
      if (t.type !== 'furnace') continue;
      const [x, y, z] = key.split(',').map(Number);
      if (!world.chunk(x >> 4, z >> 4)) continue;
      const [input, fuel, out] = t.slots;
      const result = input ? CC.SMELT[input.id] : undefined;
      const can = result !== undefined && (!out || (out.id === result && out.count < CC.maxStack(result)));
      if (t.burn <= 0 && can && fuel && CC.FUEL[fuel.id]) {
        t.burn = t.burnMax = CC.FUEL[fuel.id];
        if (!--fuel.count) t.slots[1] = null;
      }
      if (t.burn > 0) {
        t.burn = Math.max(0, t.burn - dt);
        if (can && (t.cook += dt) >= CC.SMELT_TIME) {
          t.cook = 0;
          if (!--input.count) t.slots[0] = null;
          if (out) out.count++; else t.slots[2] = { id: result, count: 1, dmg: 0 };
          world.changed = true;
        }
      } else t.cook = Math.max(0, t.cook - dt * 2);
      if (!can) t.cook = 0;
      const id = world.get(x, y, z), lit = t.burn > 0;
      if (lit && id >= 40 && id < 44) world.set(x, y, z, id + 4);
      else if (!lit && id >= 44 && id < 48) world.set(x, y, z, id - 4);
    }
  }

  // ----------------------------------------------------------- mobs hook ---
  const isNight = () => Math.sin(time * Math.PI * 2) < -0.05;
  const ectx = {
    get world() { return world; }, get player() { return player; },
    canTarget: () => mode === 'survival' && state !== 'dead' && settings.difficulty !== 'peaceful',
    hostileAllowed: () => settings.difficulty !== 'peaceful',
    difficulty: () => settings.difficulty,
    creative: () => mode === 'creative',
    isNight, alive: () => state !== 'dead',
    hurtPlayer: (d, name, x, z, attacker) => hurtPlayer(d, 'mob:' + name, x, z, attacker),
    scaleDamage: d => settings.difficulty === 'easy' ? Math.min(d / 2 + 1, d) : settings.difficulty === 'hard' ? d * 1.5 : d,
    give: st => give(st),
    heldItem: () => held(),
    sound: (name, src) => {
      const d = src ? Math.hypot(src.x - player.x, src.y - player.y, src.z - player.z) : 0;
      if (d < 16) CC.sound(name, 1 - d / 16);
    },
    spawnDrop: (st, x, y, z) => ents.addDrop(st, x, y, z),
    particles: (tile, x, y, z, n, spread) => ents.particles(tile, x, y, z, n, spread),
    nearest: (from, r, test) => ents.nearest(from, r, test),
    ownerFoe: () => lastFoeT > 0 && lastFoe && !lastFoe.dead ? lastFoe : null,
    hitByPlayer: mob => {
      if (!mob.tamed && !mob.def.settler && !mob.def.golem) { lastFoe = mob; lastFoeT = 8; }
      if (mob.def.settler || mob.def.golem) {                   // guards defend their village
        for (const g of ents.mobs) if (g.def.golem && !g.dead && Math.hypot(g.x - mob.x, g.z - mob.z) < 32) g.angry = 30;
      }
      if (mob.def.pack && !mob.tamed) {                          // hit one wolf and the pack turns on you
        for (const w of ents.mobs) if (w.type === mob.type && !w.tamed && Math.hypot(w.x - mob.x, w.z - mob.z) < 16) w.revenge = player;
      }
    },
    onKill: (mob, from) => {
      ents.particles('smoke', mob.x, mob.y + mob.h / 2, mob.z, 8, 0.8);
      if (from && from.player && mob.def.hostile) {
        stats.kills++; award('kill');
        if (from.arrow) award('sniper');
      }
    },
    shoot: (mob, t) => {                                         // a bone archer looses an arrow
      const sx = mob.x, sy = mob.y + mob.h * 0.85, sz = mob.z;
      const dx = t.x - sx, dz = t.z - sz, dist = Math.hypot(dx, dz);
      const dy = t.y + (t.h || 1.6) * 0.5 - sy + dist * 0.2;
      const spread = { easy: 0.12, normal: 0.07, hard: 0.03 }[settings.difficulty] || 0.07;
      const l = Math.hypot(dx, dy, dz), v = 32;
      ents.addArrow(sx, sy, sz, (dx / l + (Math.random() - 0.5) * spread) * v, (dy / l + (Math.random() - 0.5) * spread) * v, (dz / l + (Math.random() - 0.5) * spread) * v, mob, false);
      CC.sound('bow', Math.max(0, 1 - Math.hypot(sx - player.x, sz - player.z) / 16));
    },
    explode: (x, y, z, power, src) => explode(x, y, z, power, src),
    breed: (a, b) => {
      a.love = b.love = 0; a.breedCD = b.breedCD = 300;
      const baby = ents.addMob(a.type, (a.x + b.x) / 2, Math.max(a.y, b.y) + 0.1, (a.z + b.z) / 2);
      baby.setBaby();
      if (a.tamed) { baby.tamed = true; baby.hp = 20; }
      ents.particles('heart_p', baby.x, baby.y + 0.6, baby.z, 6, 0.8);
      award('breed');
    },
  };

  function attack(mob) {
    const s = held(), t = s && CC.toolOf(s.id);
    let dmg = t && t.kind !== 'bow' ? t.damage : 1;
    const crit = !player.onGround && player.vy < 0 && !player.inWater && !player.flying;
    if (crit) { dmg *= 1.5; ents.particles('spark', mob.x, mob.y + mob.h * 0.7, mob.z, 6, 1.4); }
    swing = 1;
    if (mob.tamed) return;                                       // you can't hurt your own wolf
    if (mob.damage(dmg, { x: player.x, z: player.z, player: true }, ectx, player.sprinting ? 1.6 : 1)) {
      CC.sound('hit');
      player.exh += 0.1;
      wearTool(t && t.kind === 'sword' ? 1 : 2);
    }
  }

  // Right-clicking a mob: trade, tame, sit, feed, breed or shear.
  function interactMob(m) {
    const s = held(), id = s ? s.id : 0;
    const use = () => { if (mode === 'survival' && --s.count <= 0) inv.slots[inv.sel] = null; hudDirty = true; swing = 1; };
    if (m.def.settler) {
      if (m.baby || !m.offers) return true;
      tradingWith = m; m.trading = true;
      openInventory('trade', m);
      return true;
    }
    if (m.type === 'wolf') {
      if (!m.tamed && id === I.BONE && !m.revenge) {
        use();
        if (Math.random() < 1 / 3) {
          m.tamed = true; m.hp = 20; m.sitting = true; m.revenge = null;
          ents.particles('heart_p', m.x, m.y + 0.8, m.z, 7, 0.8);
          award('tame'); toast('Wolf tamed!');
        } else ents.particles('smoke', m.x, m.y + 0.8, m.z, 5, 0.6);
        return true;
      }
      if (m.tamed) {
        if (s && m.def.breed.includes(id) && m.hp < 20) { m.hp = Math.min(20, m.hp + (CC.foodOf(id) || [2])[0] * 2); use(); ents.particles('heart_p', m.x, m.y + 0.8, m.z, 3, 0.6); return true; }
        if (s && m.def.breed.includes(id) && !m.baby && m.breedCD <= 0 && !m.love) { m.love = 30; use(); return true; }
        m.sitting = !m.sitting; m.target = null;
        return true;
      }
    }
    if (m.def.shear && id === I.SHEARS && !m.sheared && !m.baby) {
      m.sheared = true; m.shearT = 60 + Math.random() * 120;
      for (let k = 1 + Math.floor(Math.random() * 3); k > 0; k--) ents.addDrop({ id: B.CLOTH_WHITE, count: 1, dmg: 0 }, m.x, m.y + 1, m.z);
      CC.sound('dig'); wearTool(1); swing = 1;
      return true;
    }
    if (m.def.breed && s && m.def.breed.includes(id) && !m.tame) {
      if (m.baby) { m.age = Math.min(0, m.age + 120); use(); ents.particles('heart_p', m.x, m.y + 0.5, m.z, 2, 0.5); return true; }
      if (m.breedCD <= 0 && !m.love) { m.love = 30; use(); return true; }
    }
    return false;
  }

  // Right-clicking a block with a tool or item: till with a hoe, plant seeds, or use a spawn egg.
  function useOnBlock(t) {
    const s = held();
    if (!s) return false;
    const item = s.id >= 256 ? CC.ITEMS[s.id] : null, tool = item && item.tool;
    const above = world.get(t.x, t.y + 1, t.z);
    if (tool && tool.kind === 'hoe' && (t.id === B.GRASS || t.id === B.DIRT) && t.ny >= 0 && !CC.SOLID[above] && !CC.LEAF[above]) {
      if (CC.SHAPE[above] === 1) world.set(t.x, t.y + 1, t.z, B.AIR);
      world.set(t.x, t.y, t.z, B.FARMLAND);
      CC.sound('dig'); wearTool(1); swing = 1;
      return true;
    }
    if (item && item.plant && t.id === B.FARMLAND && t.ny === 1 && above === B.AIR) {
      world.set(t.x, t.y + 1, t.z, item.plant);
      CC.sound('place'); swing = 1;
      if (mode === 'survival' && --s.count <= 0) inv.slots[inv.sel] = null;
      hudDirty = true;
      return true;
    }
    if (item && item.egg) {
      const m = ents.addMob(item.egg, t.x + t.nx + 0.5, t.y + t.ny + (t.ny < 0 ? -CC.MOBS[item.egg].h : 0) + 0.01, t.z + t.nz + 0.5);
      if (item.egg === 'settler') {
        m.prof = CC.PROFESSIONS[Math.floor(Math.random() * CC.PROFESSIONS.length)];
        m.level = 0; m.xp = 0; m.offers = CC.offersFor(m.prof, 0, Math.random);
      }
      if (mode === 'survival' && --s.count <= 0) inv.slots[inv.sel] = null;
      hudDirty = true; swing = 1;
      return true;
    }
    return false;
  }

  // Release the bow: the longer it was drawn, the faster and harder the arrow.
  function releaseBow() {
    const t = Math.min(1, drawing);
    drawing = 0;
    const power = (t * t + t * 2) / 3;
    if (power < 0.1) return;
    const s = held();
    const arrowSlot = inv.slots.findIndex(x => x && x.id === I.ARROW);
    if (mode === 'survival') {
      if (arrowSlot < 0) return;
      if (--inv.slots[arrowSlot].count <= 0) inv.slots[arrowSlot] = null;
    }
    const f = player.forward(), v = power * 60;
    ents.addArrow(player.x + f[0] * 0.3, player.y + player.eye - 0.1, player.z + f[2] * 0.3, f[0] * v, f[1] * v, f[2] * v, player, power >= 1);
    CC.sound('bow');
    if (s) wearTool(1);
    hudDirty = true;
  }

  // Blast: knocks out blocks along rays from the centre, then hurts and throws everything nearby.
  function explode(x, y, z, power, src) {
    CC.sound('boom');
    shake = Math.max(shake, 0.6 * Math.max(0, 1 - Math.hypot(player.x - x, player.y - y, player.z - z) / 24));
    ents.particles('smoke', x, y, z, 40, 4, 5);
    ents.particles('spark', x, y, z, 14, 6);
    const resist = id => id === B.WATER ? 100 : CC.HARD[id] === Infinity ? Infinity : CC.TOOL[id] === 'pickaxe' ? 6 : CC.LEAF[id] ? 0.2 : CC.HARD[id] * 1.5;
    const gone = new Map();
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) for (let k = 0; k < 16; k++) {
      if (i && j && k && i !== 15 && j !== 15 && k !== 15) continue;              // rays through the surface of a 16x16x16 cube
      let dx = i / 15 * 2 - 1, dy = j / 15 * 2 - 1, dz = k / 15 * 2 - 1;
      const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
      let strength = power * (0.7 + Math.random() * 0.6), px = x, py = y, pz = z;
      while (strength > 0) {
        const bx = Math.floor(px), by = Math.floor(py), bz = Math.floor(pz), id = world.get(bx, by, bz);
        if (id) {
          strength -= (resist(id) + 0.3) * 0.3;
          if (strength > 0 && by > 0 && resist(id) < 100) gone.set(bx + ',' + by + ',' + bz, id);
        }
        px += dx * 0.3; py += dy * 0.3; pz += dz * 0.3;
        strength -= 0.225;
      }
    }
    for (const [key, id] of gone) {
      const [bx, by, bz] = key.split(',').map(Number);
      if (world.get(bx, by, bz) !== id) continue;
      const tile = tiles.get(key);
      if (tile) { for (const st of tile.slots) if (st) dropAt(st, bx, by, bz); tiles.delete(key); }
      world.set(bx, by, bz, B.AIR);
      if (mode === 'survival' && Math.random() < 1 / power) for (const [d, n] of CC.blockDrops(id, 288, Math.random)) dropAt({ id: d, count: n, dmg: 0 }, bx, by, bz);
    }
    for (const key of gone.keys()) { const [bx, by, bz] = key.split(',').map(Number); afterRemove(bx, by, bz); }
    // Damage falls off with distance; walls in between soak most of it.
    const hurtBox = (ex, ey, ez, h) => {
      const dist = Math.hypot(ex - x, ey + h / 2 - y, ez - z);
      if (dist > power * 2) return null;
      const exposure = CC.sees(world, x, y, z, ex, ey + h / 2, ez) ? 1 : 0.25;
      const impact = (1 - dist / (power * 2)) * exposure;
      return { dmg: Math.floor((impact * impact + impact) / 2 * 7 * power * 2 + 1), impact, nx: (ex - x) / (dist || 1), nz: (ez - z) / (dist || 1) };
    };
    const ph = hurtBox(player.x, player.y, player.z, 1.8);
    if (ph) {
      hurtPlayer(ctxScale(ph.dmg), src ? 'mob:' + src.def.name : 'explosion');
      player.vx += ph.nx * ph.impact * 14; player.vz += ph.nz * ph.impact * 14; player.vy += ph.impact * 9; player.knock = 0.5;
    }
    for (const m of ents.mobs) {
      if (m === src || m.dead) continue;
      const mh = hurtBox(m.x, m.y, m.z, m.h);
      if (mh) { m.invuln = 0; m.damage(mh.dmg, null, ectx); m.vx = mh.nx * mh.impact * 14; m.vz = mh.nz * mh.impact * 14; m.vy = mh.impact * 9; m.knock = 0.5; }
    }
  }
  const ctxScale = d => settings.difficulty === 'easy' ? Math.min(d / 2 + 1, d) : settings.difficulty === 'hard' ? d * 1.5 : d;

  // Crops grow a stage now and then; faster on farmland with water within 4 blocks.
  function tickCrops(dt) {
    for (const key of world.crops) {
      const [x, y, z] = key.split(',').map(Number);
      if (!world.chunk(x >> 4, z >> 4)) continue;
      const id = world.get(x, y, z), c = CC.CROP[id];
      if (!c) { world.crops.delete(key); continue; }
      if (c.last || world.get(x, y - 1, z) !== B.FARMLAND) continue;
      let wet = false;
      for (let dz = -4; dz <= 4 && !wet; dz++) for (let dx = -4; dx <= 4 && !wet; dx++) wet = world.get(x + dx, y - 1, z + dz) === B.WATER;
      if (Math.random() < dt / (wet ? 50 : 120)) world.set(x, y, z, c.next);
    }
  }

  // Settlers (and a guard) move into a village the first time you come near it.
  // Their stock refills each morning; sheared sheep regrow their wool.
  let lastTime = 0;
  function tickVillages(dt) {
    for (const v of CC.Villages.near(world.gen, player.x, player.z, 80)) {
      if (Math.hypot(player.x - v.x, player.z - v.z) < v.radius) award('village');
      const loaded = (x, z) => !!world.chunk(Math.floor(x) >> 4, Math.floor(z) >> 4);
      v.settlers.forEach((s, i) => {
        const key = v.id + '#' + i;
        if (villagesDone.has(key) || !loaded(s.home.x, s.home.z)) return;
        villagesDone.add(key);
        const m = ents.addMob('settler', s.home.x, s.home.y + 0.05, s.home.z);
        Object.assign(m, { prof: s.prof, level: 0, xp: 0, offers: CC.offersFor(s.prof, 0, CC.rng(s.seed)), home: s.home, doorIn: s.doorIn, doorOut: s.doorOut, box: s.box, center: { x: v.x, z: v.z }, village: v.id });
      });
      if (v.guard && !villagesDone.has(v.id + '#g') && loaded(v.x, v.z)) {
        villagesDone.add(v.id + '#g');
        const g = ents.addMob('sentinel', v.x + 3.5, v.y + 1.05, v.z + 0.5);
        g.home = { x: v.x, z: v.z };
      }
    }
    for (const m of ents.mobs) if (m.sheared && !((m.shearT -= dt) > 0)) m.sheared = false;   // wool grows back
  }
  function restock() {
    for (const m of ents.mobs) if (m.offers) for (const o of m.offers) o.uses = 0;
  }
  // A trade gives the settler experience; enough of it unlocks new offers.
  function traded(m, offer) {
    m.xp += offer.xp;
    stats.trades = (stats.trades || 0) + 1;
    award('trade');
    if (m.level < 4 && m.xp >= CC.TRADE_XP[m.level]) {
      m.level++;
      m.offers.push(...CC.offersFor(m.prof, m.level, Math.random));
      ents.particles('spark', m.x, m.y + 2, m.z, 10, 1);
      CC.sound('pop');
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------- game logic ---
  function step(dt) {
    const pc = world.chunk(Math.floor(player.x / 16), Math.floor(player.z / 16));
    if (!pc || !pc.mesh) return;                 // wait for the ground to exist
    const playing = state === 'playing';

    const K = settings.keys;
    const damage = player.update(dt, {
      fwd: keys[K.forward] || keys.ArrowUp, back: keys[K.back] || keys.ArrowDown,
      left: keys[K.left] || keys.ArrowLeft, right: keys[K.right] || keys.ArrowRight,
      jump: keys[K.jump], sneak: keys[K.sneak], sprint: sprintHeld || keys[K.sprint],
      canSprint: mode === 'creative' || player.food > 6, slow: eating > 0 || drawing > 0,
    });
    if (mode === 'survival' && player.flying) player.flying = false;
    if (damage) hurtPlayer(damage, 'fall');
    if (player.stepped) CC.sound('step', 0.6);
    if (player.y < -30) {
      if (mode === 'survival') hurtPlayer(99, 'void');
      else { player.x = spawn.x; player.y = spawn.y; player.z = spawn.z; player.vy = 0; }
    }
    if (state === 'dead') return;
    invuln -= dt;
    hurtFlash = Math.max(0, hurtFlash - dt);
    if (mode === 'survival') survivalTick(dt);
    if (state === 'dead') return;

    ents.update(ectx, dt, settings.dist * 16);
    if ((furnaceTimer += dt) >= 0.1) { tickFurnaces(furnaceTimer); furnaceTimer = 0; }
    if ((cropTimer += dt) >= 1) { tickCrops(cropTimer); cropTimer = 0; }
    if ((villageTimer += dt) >= 2) { tickVillages(villageTimer); villageTimer = 0; }
    lastFoeT -= dt;
    if (tradingWith && state !== 'inventory') { tradingWith.trading = false; tradingWith = null; }
    for (const m of ents.mobs) if (m.angry > 0) m.angry -= dt;
    if (state === 'inventory') ui.tick();
    if ((waterTimer += dt) > 0.15) { waterTimer = 0; if (waterQ.length) tickWater(); }
    if ((saveTimer += dt) > 15) { saveTimer = 0; save(); }
    lastTime = time;
    if (settings.dayCycle) time = (time + dt / DAY_SECONDS) % 1;
    if ((lastTime < 0.02 && time >= 0.02) || (lastTime < 0.25 && time >= 0.25)) restock();
    seconds += dt;

    // Surviving the night (in Survival) earns an achievement at sunrise.
    if (mode === 'survival') {
      if (isNight() && !stats.night) { stats.night = true; stats.diedTonight = false; }
      else if (!isNight() && stats.night && Math.sin(time * Math.PI * 2) > 0.05) {
        stats.night = false;
        if (!stats.diedTonight) award('night');
      }
    }
    if (!playing) return;

    // What are we looking at: a mob (within reach) or a block?
    const f = player.forward(), ex = player.x, ey = player.y + player.eye, ez = player.z;
    const reach = mode === 'creative' ? 6 : 5;
    target = CC.raycast(world, ex, ey, ez, f[0], f[1], f[2], reach);
    const hit = ents.raycast(ex, ey, ez, f[0], f[1], f[2], mode === 'creative' ? 5 : 3);
    targetMob = hit && (!target || hit.t < target.t) ? hit.mob : null;
    if (targetMob) target = null;

    clickCooldown -= dt;
    if (attackQueued) {
      attackQueued = false;
      if (targetMob) attack(targetMob);
      else if (!target) swing = 1;
    }
    if (mouseL && target) {
      const s = held();
      if (mode === 'creative') {
        if (clickCooldown <= 0) { breakBlock(target); clickCooldown = 0.2; }
      } else {
        const key = target.x + ',' + target.y + ',' + target.z;
        if (key !== breakKey) { breakKey = key; breakProgress = 0; }
        const bt = CC.breakTime(target.id, s ? s.id : 0);
        if (bt !== Infinity && clickCooldown <= 0) {
          breakProgress += bt > 0 ? dt / bt : 1;
          if ((digTimer -= dt) <= 0) { CC.sound('step', 0.7); digTimer = 0.22; }
          if (swing <= 0) swing = 1;
          if (breakProgress >= 1) { breakBlock(target); breakProgress = 0; breakKey = ''; clickCooldown = 0.25; }
        }
      }
    } else { breakProgress = 0; breakKey = ''; }

    // Right mouse: a mob, a workstation, a tool or item on a block, place a block, draw a bow, or (held down) eat.
    const s = held(), food = s && CC.foodOf(s.id), sneaking = keys[K.sneak];
    const station = target && CC.INTERACT[target.id] && !sneaking;
    const bow = s && s.id === I.BOW && (mode === 'creative' || inv.slots.some(x => x && x.id === I.ARROW));
    if (mouseR && targetMob && clickCooldown <= 0 && !bow) {
      clickCooldown = 0.3;
      if (interactMob(targetMob)) { if (state !== 'playing') return; mouseR = false; }
    }
    if (bow && mouseR) drawing += dt;
    else if (drawing > 0) releaseBow();
    if (bow) { eating = 0; }
    else if (mouseR && food && !station && mode === 'survival' && player.food < 20 && !targetMob) {
      eating += dt;
      if ((eatSound -= dt) <= 0) { CC.sound('eat', 0.7); eatSound = 0.22; }
      if (eating >= 1.6) { eat(); eating = 0; }
    } else {
      eating = 0;
      if (mouseR && target && clickCooldown <= 0) {
        clickCooldown = 0.2;
        if (station) { mouseR = false; interact(target); return; }
        if (!useOnBlock(target)) placeBlock(target);
      }
    }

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
  function draw(cam, timeOfDay, dist, underwater, highlight, crack, hand, scene) {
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
    renderer.render(world, cam, env, highlight, crack, hand, scene);
  }

  function drawDebug() {
    const p = player, h = (time * 24 + 6) % 24;
    world.gen.column(Math.floor(p.x), Math.floor(p.z));
    $('debug').textContent =
      'CloneCraft  ' + fps + ' fps\n' +
      'XYZ: ' + p.x.toFixed(1) + ' / ' + p.y.toFixed(1) + ' / ' + p.z.toFixed(1) + '\n' +
      'Chunk: ' + Math.floor(p.x / 16) + ', ' + Math.floor(p.z / 16) + '   loaded ' + world.chunks.size + '  drawn ' + renderer.drawn + '  queued ' + world.pending + '\n' +
      'Mobs: ' + ents.mobs.length + '   Items: ' + ents.drops.length + '\n' +
      'Biome: ' + CC.BIOME_NAMES[world.gen.biome] + '\n' +
      'Time: ' + String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.floor(h % 1 * 60)).padStart(2, '0') + '   ' + upper(mode) + ' / ' + upper(settings.difficulty) + '\n' +
      (mode === 'survival' ? 'Food: ' + p.food + '  Saturation: ' + p.sat.toFixed(1) + '  Exhaustion: ' + p.exh.toFixed(2) + '\n' : '') +
      'Seed: ' + seedText +
      (target ? '\nLooking at: ' + CC.itemName(target.id) : targetMob ? '\nLooking at: ' + targetMob.def.name + ' (' + Math.max(0, targetMob.hp) + ' hp)' : '');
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
    if (state === 'playing' || state === 'inventory') step(dt);
    if (!player) return;
    world.update(player.x, player.z, settings.dist, CC.mesher, renderer, 7);
    if (hudDirty) drawHUD();
    if (state !== 'playing' && state !== 'inventory' && ++menuFrame % 3) return;   // paused: redraw less often

    const wantFov = settings.fov + (player.sprinting && !player.flying ? 8 : 0);
    fov += (wantFov - fov) * Math.min(1, dt * 10);
    const bob = settings.bob ? bobAmount : 0, side = Math.cos(bobPhase) * 0.035 * bob;
    const sneak = keys[settings.keys.sneak] && !player.flying ? 0.08 : 0;
    const cam = {
      x: player.x + Math.cos(player.yaw) * side,
      y: player.y + player.eye - sneak + Math.abs(Math.sin(bobPhase)) * 0.06 * bob,
      z: player.z - Math.sin(player.yaw) * side,
      yaw: player.yaw, pitch: player.pitch, fov: fov - Math.min(1, drawing) * 10,
    };
    if (shake > 0) { cam.x += (Math.random() - 0.5) * shake; cam.y += (Math.random() - 0.5) * shake; cam.z += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 1.2); }
    $('underwater').style.display = player.headInWater ? 'block' : 'none';
    $('hurt').style.opacity = Math.min(1, hurtFlash * 2.2);
    const crack = mode === 'survival' && breakProgress > 0 ? Math.floor(breakProgress * 5) : -1;
    const s = held();
    const hand = state !== 'dead' ? { id: s ? s.id : 0, swing, eat: eating, draw: drawing, bob: Math.sin(bobPhase * 2) * 0.012 * bob, light: 0.45 + 0.55 * openSky } : null;
    const scene = ents.draws(cam, renderer, settings.dist * 16);
    draw(cam, time, settings.dist, player.headInWater, state === 'playing' ? target : null, crack, hand, scene);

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
      if (code === 'Escape') { if (state === 'inventory') resume(); else closeMenu(); }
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
        if (code === K.inventory) { openInventory(mode === 'creative' ? 'creative' : 'player'); return; }
        if (code === K.achievements) { pause(); openAchievements(); return; }
        if (code === K.debug) { debugOn = !debugOn; $('debug').classList.toggle('hidden', !debugOn); if (debugOn) drawDebug(); }
      }
      if (code === K.drop) {                       // Q drops one; Ctrl+Q drops the whole stack
        const s = held();
        if (s) {
          const n = e.ctrlKey ? s.count : 1;
          throwStack({ id: s.id, count: n, dmg: s.dmg });
          if (!(s.count -= n)) inv.slots[inv.sel] = null;
          hudDirty = true;
        }
      }
      keys[code] = true;
    } else if (state === 'inventory') {
      e.preventDefault();
      if (!e.repeat && (code === K.inventory || code === 'Escape')) resume();
      else ui.key(code, K.drop, e.ctrlKey);
    } else if (e.repeat) {
      return;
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
    if (e.button === 0) { mouseL = true; attackQueued = true; }
    if (e.button === 2) { mouseR = true; clickCooldown = 0; }
    if (e.button === 1 && target) {
      e.preventDefault();
      const id = CC.BASE[target.id];
      const at = inv.slots.findIndex((s, i) => i < 9 && s && s.id === id);
      if (at >= 0) select(at);
      else if (mode === 'creative') { inv.slots[inv.sel] = { id, count: 1, dmg: 0 }; select(inv.sel); }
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
  document.addEventListener('click', e => { if (e.target.closest('button') && !e.target.closest('.inv')) CC.sound('click'); });
  window.addEventListener('blur', () => { if (state === 'playing' && !demo) pause(); });
  window.addEventListener('resize', applySettings);
  window.addEventListener('beforeunload', save);

  // ------------------------------------------------------------- buttons ---
  const MODE_HELP = {
    creative: 'Unlimited blocks and items, instant breaking, and flight. Just build.',
    survival: 'Gather resources, craft tools, stay fed, and survive the monsters at night.',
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
    const p = player;
    p.x = spawn.x; p.y = spawn.y; p.z = spawn.z;
    p.vx = p.vy = p.vz = 0;
    p.health = 20; p.food = 20; p.sat = 5; p.exh = 0; p.air = 15; p.fallPeak = spawn.y;
    lastX = p.x; lastZ = p.z;
    deathMsg = '';
    hudDirty = true;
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
  CC.debug = {
    tick, openOptions, openAchievements, award, give, ui, setTime(t) { time = t; },
    get done() { return done; }, get stats() { return stats; }, get state() { return state; }, get world() { return world; },
    get player() { return player; }, get ents() { return ents; }, get tiles() { return tiles; }, get target() { return target; },
    get targetMob() { return targetMob; }, inv, settings,
  };
})();
