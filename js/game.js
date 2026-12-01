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
  const inv = { slots: new Array(36).fill(null), sel: 0, armor: [null, null, null, null] };   // slots 0-8 are the hotbar; armor = helmet, chestplate, leggings, boots
  const keys = {};
  let mouseL = false, mouseR = false, attackQueued = false, clickCooldown = 0;
  let target = null, targetMob = null, breakProgress = 0, breakKey = '', digTimer = 0;
  let frozen = false;                             // the paused world has been drawn and doesn't need redrawing
  let maps = [], riding = null, heldTimer = 0, withered = 0, witherT = 0, ambientT = 0;          // explored maps; the boat you're sitting in
  let waterTimer = 0, hungerT = 0;                // hungerT: food poisoning time left
  let sprintTap = 0, sprintHeld = false, jumpTap = 0;
  let saveTimer = 0, regenTimer = 0, airTimer = 0, furnaceTimer = 0, fov = 70;
  let eating = 0, eatSound = 0, invuln = 0, hurtFlash = 0, deathMsg = '', hudDirty = true;
  let lastX = 0, lastZ = 0;
  let drawing = 0, shake = 0, cropTimer = 0, villageTimer = 0, lastFoe = null, lastFoeT = 0, tradingWith = null;
  let charge = 10, blocking = false, blockT = 0, burning = 0, lavaT = 0, fireT = 0, sleeping = 0, liquidTick = 0;
  let decayQ = [], worldSpawn = { x: 0, y: 80, z: 0 };
  let autoScale = 1, slowTime = 0, fastTime = 0;         // automatic resolution (see tick)
  const prof = { step: 0, terrain: 0, draw: 0, worst: 0, frame: 0, n: 0, built: 0, show: null };   // F3 profiler
  // Dimensions. `world`, `ents` and `tiles` always point at the one you're in;
  // dims holds both so the other keeps its blocks, mobs and chests while you're away.
  let dim = 'overworld', dims = {};
  let portals = { overworld: [], nether: [] };                 // known portal spots, so trips link up
  let portalTime = 0, portalCool = 0, fireTimer = 0, spawnerTimer = 0, fireHurtT = 0;
  let villagesDone = new Set();
  // The End: how often the Wyrm has died, whether its crystals were set out, the gateways it left
  // (and where each leads), and a respawn ritual in progress.
  const freshEnd = () => ({ killed: 0, crystals: false, gateways: 0, links: [] });
  let endState = freshEnd(), ritual = null;
  let levitate = 0, boostT = 0, glideT = 0, pearlCD = 0, gateCool = 0, prevJump = false, stareT = 0, endTimer = 0;
     // villages whose settlers have already moved in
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
    dist: 8, brightness: 50, renderScale: 100, autoRes: true, gui: 'auto', smooth: true, fancyLeaves: true, clouds: true, showFps: false, shaders: 'fancy',
  }, stored);
  settings.keys = Object.assign({}, DEFAULT_KEYS, stored.keys);
  const saveSettings = () => writeJSON(SETTINGS_KEY, settings);

  function applySettings() {
    frozen = false;                               // redraw the paused view with the new settings
    CC.volume = settings.volume / 100;
    const scale = { small: 0.85, normal: 1, large: 1.25 }[settings.gui] || Math.max(0.8, Math.min(1.5, window.innerHeight / 820));
    document.documentElement.style.fontSize = (16 * scale) + 'px';
    $('fps').classList.toggle('hidden', !settings.showFps);
    if (!settings.autoRes) autoScale = 1;
    if (renderer) renderer.scale = settings.renderScale / 100 * autoScale;
    if (renderer && renderer.fxMode !== settings.shaders && renderer.setFx(settings.shaders) !== settings.shaders) settings.shaders = 'off';   // not supported here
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
      ['cycle', 'shaders', 'Shaders', ['off', 'fancy', 'ultra']],
      ['range', 'renderScale', 'Render scale', 50, 100, 10, v => v + '%'],
      ['toggle', 'autoRes', 'Auto resolution'],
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
    Video: 'Shaders add sun shadows, glowing lights, clear water and swaying plants (Ultra: sharper, longer shadows). Auto resolution lowers sharpness when the frame rate drops. Press F3 in game to see what is slow.',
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
    showOnly({ title: 'title', loading: 'loading', paused: 'pause', inventory: 'inventory', dead: 'dead', credits: 'credits' }[s]);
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
  const SPLASHES = ['Now with mobs!', 'Punch a tree!', 'Watch out for Zombies!', '100% hand-painted pixels!', 'Built by the AI Club!',
    'Hunger is real!', 'Crafting in 3x3!', 'Open source!', 'Mind the spiders!', 'Smelt responsibly!', 'Voxel-tastic!', 'Also try survival!'];

  // A quiet world that turns slowly behind the title screen.
  function startMenuWorld() {
    world = new CC.World(20260);
    dim = 'overworld';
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
    { id: 'crystal', name: 'Hard as Rock', text: 'Mine a diamond', icon: I.CRYSTAL, get: [I.CRYSTAL] },
    { id: 'sword', name: 'Armed and Ready', text: 'Craft a sword', icon: 283, get: SWORDS },
    { id: 'chest', name: 'Storage Solution', text: 'Craft a chest', icon: B.CHEST, get: [B.CHEST] },
    { id: 'hunter', name: 'Hunter-Gatherer', text: 'Collect raw meat from all 4 animals', icon: I.RAW_BEEF, goal: s => s.meats.length / 4 },
    { id: 'cook', name: 'Home Cooking', text: 'Cook some meat', icon: I.COOKED_PORK, get: [263, 265, 267, 269] },
    { id: 'eat', name: 'Snack Time', text: 'Eat something', icon: I.APPLE },
    { id: 'kill', name: 'Night Watch', text: 'Defeat a monster', icon: 287 },
    { id: 'slayer', name: 'Monster Slayer', text: 'Defeat 10 monsters', icon: 299, goal: s => s.kills / 10 },
    { id: 'night', name: 'Survivor', text: 'Make it through a night in Survival', icon: B.CLOTH_BLACK },
    { id: 'cave', name: 'Spelunker', text: 'Go deep underground (below Y 30)', icon: B.MOSSY, check: p => dim === 'overworld' && p.y < 30 && !openSky },
    { id: 'bedrock', name: 'Rock Bottom', text: 'Reach the bottom of the world', icon: B.BEDROCK, check: p => dim === 'overworld' && p.y < 4 && p.y > 0 },
    { id: 'swim', name: 'Take a Dip', text: 'Go for a swim', icon: B.WATER, check: p => p.inWater && !p.flying },
    { id: 'biomes', name: 'Explorer', text: 'Visit all 4 biomes', icon: B.SAND, goal: s => s.biomes.length / 4 },
    { id: 'build', name: 'Home Builder', text: 'Place 100 blocks', icon: B.BRICK, goal: s => s.placed / 100 },
    { id: 'fly', name: 'Take Flight', text: 'Fly in Creative mode', icon: I.FEATHER, check: p => p.flying },
    { id: 'bread', name: 'Bake Bread', text: 'Turn wheat into bread', icon: I.BREAD, get: [I.BREAD] },
    { id: 'village', name: 'Neighbours', text: 'Find a village', icon: B.HAY },
    { id: 'trade', name: 'Fair Deal', text: 'Trade with a villager', icon: I.AMBER },
    { id: 'tame', name: 'Best Friend', text: 'Tame a wolf with a bone', icon: I.BONE },
    { id: 'breed', name: 'Family Farm', text: 'Breed two animals', icon: I.WHEAT },
    { id: 'armor', name: 'Suit Up', text: 'Wear a full set of armour', icon: 345, check: () => inv.armor.every(s => s) },
    { id: 'obsidian', name: 'Fire and Water', text: 'Get a block of obsidian', icon: B.OBSIDIAN, get: [B.OBSIDIAN] },
    { id: 'sleep', name: 'Sweet Dreams', text: 'Sleep through the night in a bed', icon: B.BED },
    { id: 'level', name: 'Seasoned', text: 'Reach experience level 10', icon: I.BONE_MEAL, check: p => p.level >= 10 },
    { id: 'portal', name: 'Gateway', text: 'Light a nether portal', icon: B.OBSIDIAN },
    { id: 'nether', name: 'Into the Fire', text: 'Enter the Nether', icon: B.NETHERRACK },
    { id: 'fortress', name: 'Fortress of Flame', text: 'Walk into a nether fortress', icon: B.NETHER_BRICKS },
    { id: 'rod', name: 'Cinder Hunter', text: 'Collect a Cinder Rod', icon: I.CINDER_ROD, get: [I.CINDER_ROD] },
    { id: 'fish', name: 'Gone Fishing', text: 'Catch a fish', icon: I.RAW_FISH },
    { id: 'treasure', name: 'Treasure Hunter', text: 'Open a chest in a dungeon, temple or mineshaft', icon: B.CHEST },
    { id: 'sail', name: 'Set Sail', text: 'Ride a boat', icon: I.BOAT },
    { id: 'return', name: 'Return to Sender', text: 'Bring down a Weeper with its own fireball', icon: I.WEEPER_TEAR },
    { id: 'blight', name: 'Blight Banished', text: 'Defeat The Blight', icon: I.BLIGHT_STAR, get: [I.BLIGHT_STAR] },
    { id: 'enchant', name: 'Enchanter', text: 'Enchant something at an enchanting table', icon: B.ENCHANT_TABLE },
    { id: 'skull', name: 'Spooky Souvenir', text: 'Collect a Charred Skeleton Skull', icon: I.ASHBONE_SKULL, get: [I.ASHBONE_SKULL] },
    { id: 'sniper', name: 'Sharpshooter', text: 'Defeat a monster with an arrow', icon: I.BOW },
    { id: 'eye', name: 'Follow the Eye', text: 'Find a stronghold', icon: I.SEEKER_EYE },
    { id: 'end', name: 'Beyond the Edge', text: 'Enter the End', icon: B.VOID_STONE },
    { id: 'wyrm', name: 'Silence the Dragon', text: 'Defeat the Void Dragon', icon: B.VOID_PORTAL },
    { id: 'egg', name: 'Heirloom', text: 'Hold the Dragon Egg', icon: B.WYRM_EGG, get: [B.WYRM_EGG] },
    { id: 'city', name: 'Violet Skyline', text: 'Find an end city', icon: B.VIOLITE },
    { id: 'elytra', name: 'Borrowed Wings', text: 'Find an Elytra', icon: I.ELYTRA, get: [I.ELYTRA] },
    { id: 'glide', name: 'Wind Rider', text: 'Glide with an Elytra', icon: I.FIREWORK },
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
      if (n > 0 && s && !st.ench && !s.ench && !st.box && !s.box && s.id === st.id && (s.dmg || 0) === dmg && s.count < mx) { const k = Math.min(n, mx - s.count); s.count += k; n -= k; }
    }
    for (let i = 0; i < 36 && n > 0; i++) {
      if (!inv.slots[i]) { const k = Math.min(n, mx); inv.slots[i] = Object.assign({ id: st.id, count: k, dmg }, st.ench ? { ench: st.ench } : {}, st.box ? { box: st.box } : {}); n -= k; }
    }
    hudDirty = true;
    return n;
  }
  // Throw a stack out in front of the player.
  function throwStack(st) {
    if (!st || !player) return;
    const f = player.forward();
    ents.addDrop(Object.assign({ id: st.id, count: st.count, dmg: st.dmg || 0 }, st.ench ? { ench: st.ench } : {}, st.box ? { box: st.box } : {}), player.x, player.y + player.eye - 0.3, player.z, f[0] * 5, f[1] * 5 + 1.5, f[2] * 5, 2);   // you can't grab it back for 2 seconds
  }
  function held() { return inv.slots[inv.sel]; }

  const ui = new CC.InventoryUI({
    inv, mode: () => mode, drop: throwStack, sound: CC.sound,
    changed: () => { hudDirty = true; },
    crafted: () => {
      stats.crafted++;
      if (ui.kind === 'furnace' && ui.tile.xp >= 1) { const n = Math.floor(ui.tile.xp); ui.tile.xp -= n; addXp(n); }   // smelting pays out experience
    },
    traded: (m, o) => traded(m, o),
    level: () => player ? player.level : 0,
    enchSeed: () => player ? player.enchSeed || 0 : 0,
    enchant: (s, o) => {                                         // pay in levels, then the item takes the offer
      if (mode !== 'creative') { player.level = Math.max(0, player.level - o.pay); player.xp = Math.min(player.xp, CC.xpForLevel(player.level) - 1); }
      s.ench = Object.assign({}, o.ench);
      player.enchSeed = (player.enchSeed || 0) + 1;
      CC.sound('pop'); CC.sound('fizz', 0.4); award('enchant');
      hudDirty = true;
    },
  });

  // Armour: total points and toughness of what's worn, and wearing it down when hit.
  function armorStats() {
    let points = 0, tough = 0;
    for (const s of inv.armor) { const a = s && CC.armorOf(s.id); if (a) { points += a.points; tough += a.tough; } }
    return { points, tough };
  }
  function wearArmor(damage) {
    if (mode !== 'survival') return;
    const n = Math.max(1, Math.floor(damage / 4));
    inv.armor.forEach((s, i) => {
      const a = s && CC.armorOf(s.id);
      if (!a || a.mat === 'elytra') return;                      // wings wear out from flying, not from blows
      if (CC.enchLevel(s, 'unbreaking') && Math.random() > 0.6 + 0.4 / (CC.enchLevel(s, 'unbreaking') + 1)) return;
      s.dmg = (s.dmg || 0) + n;
      if (s.dmg >= a.dur) { inv.armor[i] = null; CC.sound('tool'); toast(CC.itemName(s.id) + ' broke!'); }
    });
    hudDirty = true;
  }
  // Experience: collect orbs to fill the bar; each level needs more than the last.
  function addXp(v) {
    player.xp += v;
    while (player.xp >= CC.xpForLevel(player.level)) { player.xp -= CC.xpForLevel(player.level); player.level++; if (player.level % 5 === 0) CC.sound('pop'); }
    CC.sound('click', 0.5);
    hudDirty = true;
  }

  // Tools wear out as they're used.
  const wearOut = n => wearTool(n);
  function wearTool(n) {
    const s = held(), t = s && CC.toolOf(s.id);
    if (!t || mode !== 'survival') return;
    const u = CC.enchLevel(s, 'unbreaking');
    if (u) { let used = 0; for (let k = 0; k < n; k++) if (Math.random() < 1 / (u + 1)) used++; n = used; if (!n) return; }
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
    $('hud').classList.toggle('withered', withered > 0 && mode === 'survival');
    $('hud').classList.toggle('poisoned', hungerT > 0 && mode === 'survival');   // food poisoning turns the hunger bar green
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
    const points = survival ? armorStats().points : 0;
    const armor = points ? iconRow('armor', points, true) : '';
    if ($('armor').dataset.k !== armor) { $('armor').innerHTML = armor; $('armor').dataset.k = armor; }
    $('xp').classList.toggle('hidden', !survival);
    if (survival) {
      $('xpfill').style.width = (player.xp / CC.xpForLevel(player.level) * 100) + '%';
      $('xplevel').textContent = player.level || '';
    }
    const hearts = survival ? iconRow('heart', Math.ceil(player.health), true) : '';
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
    void: 'You fell out of the world', lava: 'You tried to swim in lava', fire: 'You burned to death', explosion: 'You blew up', wither: 'You withered away',
    kinetic: 'You flew into a wall',
  };
  // All damage to the player goes through here. Shields stop hits from the front;
  // armour reduces hits from mobs, arrows, explosions and lava (not falls, hunger or drowning).
  function hurtPlayer(amount, cause, fromX, fromZ, attacker) {
    if (attacker) { lastFoe = attacker; lastFoeT = 8; }
    if (mode !== 'survival' || state === 'dead' || amount <= 0 || !player) return;
    const fromMob = cause.startsWith('mob:');
    if (fromMob && invuln > 0) return;
    if (blocking && blockT > 0.25 && fromX !== undefined) {
      const f = player.forward(), dx = fromX - player.x, dz = fromZ - player.z, l = Math.hypot(dx, dz) || 1;
      if ((f[0] * dx + f[2] * dz) / l > 0) {              // the hit came from in front: the shield takes it
        CC.sound('place');
        wearTool(Math.ceil(amount));
        invuln = 0.3;
        player.vx -= dx / l * 2; player.vz -= dz / l * 2;
        return;
      }
    }
    if (fromMob || cause === 'explosion' || cause === 'lava') {
      const { points, tough } = armorStats();
      if (points) {
        wearArmor(amount);
        amount *= 1 - Math.min(20, Math.max(points / 5, points - 4 * amount / (tough + 8))) / 25;
      }
    }
    // Protective enchantments on armour (each point takes off 4%, up to 80%).
    let epf = 0;
    for (const a of inv.armor) {
      if (!a || !a.ench) continue;
      if (cause !== 'starve' && cause !== 'void' && cause !== 'drown' && cause !== 'wither') epf += CC.enchLevel(a, 'protection');
      if (cause === 'fire' || cause === 'lava') epf += 2 * CC.enchLevel(a, 'fire_protection');
      if (cause === 'fall') epf += 3 * CC.enchLevel(a, 'feather_falling');
    }
    if (epf) amount *= 1 - Math.min(20, epf) * 0.04;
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
    riding = null; withered = 0; hungerT = 0;
    ui.close();
    for (let i = 0; i < 36; i++) {                   // everything you carry spills out
      if (inv.slots[i]) ents.addDrop(inv.slots[i], player.x, player.y + 1, player.z);
      inv.slots[i] = null;
    }
    for (let i = 0; i < 4; i++) {                    // ...including the armour you're wearing
      if (inv.armor[i]) ents.addDrop(inv.armor[i], player.x, player.y + 1, player.z);
      inv.armor[i] = null;
    }
    ents.addXp(player.x, player.y + 1, player.z, Math.min(100, player.level * 7));   // and some of your experience
    player.level = 0; player.xp = 0; burning = 0; drawing = 0; blocking = false;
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
    if (hungerT > 0) { hungerT -= dt; p.exh += 0.1 * dt; if (hungerT <= 0) hudDirty = true; }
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

    // Lava burns badly and sets you alight; water puts the fire out.
    if (p.inLava) { burning = 15; if ((lavaT += dt) >= 0.5) { lavaT = 0; hurtPlayer(4, 'lava'); } } else lavaT = 0.5;
    if (p.inFire) { burning = Math.max(burning, 8); if ((fireHurtT += dt) >= 0.5) { fireHurtT = 0; hurtPlayer(1, 'fire'); } } else fireHurtT = 0.5;
    if (p.inWater) burning = 0;
    if (withered > 0 && state !== 'dead') {
      withered -= dt;
      if ((witherT += dt) >= 2) { witherT = 0; hurtPlayer(1, 'wither'); }
      if (withered <= 0) hudDirty = true;
    }
    if (burning > 0 && state !== 'dead') { burning -= dt; if ((fireT += dt) >= 1) { fireT = 0; hurtPlayer(1, 'fire'); } }
    if (state === 'dead') return;

    if (p.headInWater) {
      const before = Math.ceil(p.air / 1.5);
      p.air = Math.max(0, p.air - dt / (1 + CC.enchLevel(inv.armor[0], 'respiration')));   // Respiration makes breath last longer
      if (Math.ceil(p.air / 1.5) !== before) hudDirty = true;
      if (p.air <= 0 && (airTimer += dt) >= 1) { airTimer = 0; hurtPlayer(2, 'drown'); }
    } else if (p.air < 15) { p.air = Math.min(15, p.air + dt * 4); hudDirty = true; }   // a full breath back in under 4 seconds
  }

  function eat() {
    const s = held(), f = s && CC.foodOf(s.id);
    if (!f) return;
    player.food = Math.min(20, player.food + f[0]);
    player.sat = Math.min(player.food, player.sat + f[1]);
    // Spoiled meat (80% of the time) and raw chicken (30%) give you food poisoning: 30 seconds of faster hunger.
    if ((s.id === I.SPOILED_MEAT && Math.random() < 0.8) || (s.id === I.RAW_CHICKEN && Math.random() < 0.3)) { hungerT = 30; hudDirty = true; }
    if (--s.count <= 0) inv.slots[inv.sel] = null;
    CC.sound('pop');
    award('eat');
    hudDirty = true;
    if (s.id === I.SPIRE_FRUIT) {                                  // spire fruit throws you somewhere close by
      const spot = CC.standSpot(world, player.x, player.y, player.z, 8, 16);
      if (spot) {
        ents.particles('spark', player.x, player.y + 1, player.z, 12, 1);
        player.x = spot[0]; player.y = spot[1]; player.z = spot[2]; player.vx = player.vy = player.vz = 0; player.fallPeak = player.y;
        CC.sound('teleport');
      }
    }
  }

  // -------------------------------------------------------------- saving ---
  // Saving. The small stuff (player, inventory, mobs, chests) is written every time.
  // Block edits are stored one chunk per entry, and only chunks that changed since the
  // last save are rewritten, so saving stays fast however much you have built.
  const CHUNK_PREFIX = SAVE_KEY + '.c.', NETHER_PREFIX = SAVE_KEY + '.n.', END_PREFIX = SAVE_KEY + '.e.';
  // Stacks are saved as [id, count, dmg, enchantments?, shell box contents?].
  const stackArr = s => s ? [s.id, s.count, s.dmg || 0].concat(s.ench || s.box ? [s.ench || 0] : [], s.box ? [s.box] : []) : 0;
  const stackOf = s => s ? Object.assign({ id: s[0], count: s[1], dmg: s[2] || 0 }, s[3] ? { ench: s[3] } : {}, s[4] ? { box: s[4] } : {}) : null;
  function savedChunkKeys(prefix) {
    const keys = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (prefix ? k.startsWith(prefix) : k.startsWith(CHUNK_PREFIX) || k.startsWith(NETHER_PREFIX) || k.startsWith(END_PREFIX))) keys.push(k);
      }
    } catch (e) { /* storage unavailable */ }
    return keys;
  }
  function save() {
    if (!world || !player || demo) return;
    const p = player;
    let ok = writeJSON(SAVE_KEY, {
      v: 3, seedText, seed: world.seed, mode, time, spawn, worldSpawn, burning, sel: inv.sel,
      player: { enchSeed: p.enchSeed || 0, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, flying: p.flying, health: p.health, food: p.food, sat: p.sat, exh: p.exh, air: p.air, level: p.level, xp: p.xp },
      armor: inv.armor.map(stackArr),
      dead: state === 'dead' ? deathMsg : null,
      inv: inv.slots.map(stackArr),
      dim, portals,
      tiles: [...dims.overworld.tiles], entities: dims.overworld.ents.save(),
      netherTiles: [...dims.nether.tiles], netherEntities: dims.nether.ents.save(),
      endTiles: [...dims.end.tiles], endEntities: dims.end.ents.save(), endState,
      spawned: { overworld: [...dims.overworld.world.spawned], nether: [...dims.nether.world.spawned], end: [...dims.end.world.spawned] },
      villages: [...villagesDone], done, stats,
      maps: maps.map(m => ({ x: m.x, z: m.z, dim: m.dim, ids: toB64(m.ids), hs: toB64(m.hs) })),
    });
    for (const [d, prefix] of [['overworld', CHUNK_PREFIX], ['nether', NETHER_PREFIX], ['end', END_PREFIX]]) {
      const w = dims[d].world;
      for (const key of w.dirtyEdits) {
        const a = [];
        for (const [i, id] of w.edits.get(key)) a.push(i, id);
        if (!writeJSON(prefix + key, a)) ok = false;
      }
      if (ok) { w.dirtyEdits.clear(); w.changed = false; }
    }
    if (!ok) toast('Could not save - browser storage is full');
  }

  const nextTick = () => new Promise(r => setTimeout(r, 0));
  const toB64 = a => { let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); };
  const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function startWorld(saved, seedInput, chosenMode) {
    setState('loading');
    $('load-bar').style.width = '0';
    await nextTick();
    if (world) world.dispose(renderer);

    let seed, edits = new Map(), netherEdits = new Map(), endEdits = new Map();
    if (saved) {
      seed = saved.seed; seedText = saved.seedText; mode = saved.mode;
      const load = (into, key, a) => { const m = new Map(); for (let i = 0; i < a.length; i += 2) m.set(a[i], a[i + 1]); into.set(Number(key), m); };
      for (const key in saved.edits || {}) load(edits, key, saved.edits[key]);                // older saves kept every edit in one entry
      for (const k of savedChunkKeys(CHUNK_PREFIX)) { const a = readJSON(k); if (a) load(edits, k.slice(CHUNK_PREFIX.length), a); }
      for (const k of savedChunkKeys(NETHER_PREFIX)) { const a = readJSON(k); if (a) load(netherEdits, k.slice(NETHER_PREFIX.length), a); }
      for (const k of savedChunkKeys(END_PREFIX)) { const a = readJSON(k); if (a) load(endEdits, k.slice(END_PREFIX.length), a); }
    } else {
      seedText = seedInput.trim() || String((Math.random() * 1e9) | 0);
      seed = /^-?\d+$/.test(seedText) ? Number(seedText) | 0 : CC.hashString(seedText) | 0;
      mode = chosenMode;
      for (const k of savedChunkKeys()) localStorage.removeItem(k);                         // a new world replaces the old one
    }
    // Both dimensions exist from the start; the Nether only generates terrain once you go there.
    dims = {
      overworld: { world: new CC.World(seed, edits), ents: new CC.Entities(), tiles: new Map(saved && saved.tiles || []) },
      nether: { world: new CC.World(seed, netherEdits, 'nether'), ents: new CC.Entities(), tiles: new Map(saved && saved.netherTiles || []) },
      end: { world: new CC.World(seed, endEdits, 'end'), ents: new CC.Entities(), tiles: new Map(saved && saved.endTiles || []) },
    };
    for (const d in dims) dims[d].world.spawned = new Set(saved && saved.spawned && saved.spawned[d] || []);
    endState = Object.assign(freshEnd(), saved && saved.endState);
    ritual = null; levitate = 0; boostT = 0; glideT = 0; gateCool = 0;
    if (saved && saved.edits) for (const key of edits.keys()) dims.overworld.world.dirtyEdits.add(key);   // move an older save to the new layout
    if (saved) { dims.overworld.ents.load(saved.entities); dims.nether.ents.load(saved.netherEntities); dims.end.ents.load(saved.endEntities); }
    dim = (saved && saved.dim) || 'overworld';
    portals = Object.assign({ overworld: [], nether: [], end: [] }, saved && saved.portals);
    portalTime = 0; portalCool = 0;
    ({ world, ents, tiles } = dims[dim]);
    player = new CC.Player(world);
    player.level = 0; player.xp = 0;
    inv.armor.fill(null);
    charge = 10; blocking = false; burning = (saved && saved.burning) || 0; sleeping = 0; decayQ = [];
    villagesDone = new Set(saved && saved.villages || []);
    drawing = 0; shake = 0; tradingWith = null; lastFoe = null;
    done = (saved && saved.done) || {};
    stats = Object.assign(freshStats(), saved && saved.stats);
    maps = ((saved && saved.maps) || []).map(m => ({ x: m.x, z: m.z, dim: m.dim, ids: fromB64(m.ids), hs: fromB64(m.hs), cursor: 0 }));
    riding = null;

    if (saved) {
      Object.assign(player, saved.player);
      spawn = saved.spawn;
      worldSpawn = saved.worldSpawn || saved.spawn;
      (saved.armor || []).forEach((s, i) => { inv.armor[i] = stackOf(s); });
      time = saved.time;
      saved.inv.forEach((s, i) => { inv.slots[i] = stackOf(s); });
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
      worldSpawn = spawn;
    }
    dims.nether.world.gen.setAnchor(Math.floor(worldSpawn.x / 8), Math.floor(worldSpawn.z / 8));   // the first fortress is near here
    player.fallPeak = player.y;
    lastX = player.x; lastZ = player.z;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) CC.mesher.build(world, world.chunk(pcx + dx, pcz + dz), renderer);

    fluidQ = new Map(); breakProgress = 0; target = null; targetMob = null; seconds = 0; eating = 0; invuln = 0; hurtFlash = 0;
    hudDirty = true;
    if (demo) { player.flying = true; player.y += 14; player.pitch = -0.3; player.yaw = 0.6; }
    if (saved && saved.dead) { deathMsg = saved.dead; $('death-msg').textContent = deathMsg; setState('dead'); }
    else resume();
    if (!saved) save();
  }

  function quitToTitle() {
    save();
    unlock();
    for (const d in dims) dims[d].world.dispose(renderer);
    dims = {};
    startMenuWorld();
    setState('title');
  }

  // ------------------------------------------------------- block changes ---
  const NEIGHBOURS = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
  const tileKey = (x, y, z) => x + ',' + y + ',' + z;
  const dropAt = (stack, x, y, z) => ents.addDrop(stack, x + 0.5, y + 0.3, z + 0.5,
    (Math.random() - 0.5) * 2, 2.5, (Math.random() - 0.5) * 2, 0.5);

  const SIX = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];

  // Called after a block is removed: anything hanging on it pops off, sand falls, liquids pour in.
  function afterRemove(x, y, z) {
    for (const [dx, dy, dz] of SIX) {
      const nx = x + dx, ny = y + dy, nz = z + dz, id = world.get(nx, ny, nz), sup = CC.SUPPORT[id];
      if (sup && nx + sup[0] === x && ny + sup[1] === y && nz + sup[2] === z) popBlock(nx, ny, nz, id);
    }
    if (CC.FALLS[world.get(x, y + 1, z)]) settle(x, y + 1, z);         // sand and gravel fall
    for (const [dx, dy, dz] of SIX) if (CC.PORTAL[world.get(x + dx, y + dy, z + dz)]) collapsePortal(x + dx, y + dy, z + dz);   // a broken frame shuts the portal
    flowAround(x, y, z);                                         // liquids next to the gap run in
  }
  // A torch, plant, ladder or door lost what it was attached to.
  function popBlock(x, y, z, id) {
    world.set(x, y, z, B.AIR);
    if (CC.DOOR[id] && CC.DOOR[world.get(x, y + 1, z)]) world.set(x, y + 1, z, B.AIR);
    if (mode === 'survival') {
      const drops = CC.DOOR[id] ? [[B.DOOR, 1]] : CC.blockDrops(id, 0, Math.random);
      for (const [d, n] of drops) dropAt({ id: d, count: n, dmg: 0 }, x, y, z);
    }
    afterRemove(x, y, z);
  }
  function settle(x, y, z) {
    const id = world.get(x, y, z);
    if (!CC.FALLS[id]) return;
    let ny = y;
    while (ny > 1 && CC.REPLACEABLE[world.get(x, ny - 1, z)]) ny--;
    if (id === B.WYRM_EGG && CC.SHAPE[world.get(x, ny - 1, z)] === 3) {   // dropping onto a torch knocks the egg loose
      world.set(x, y, z, B.AIR); dropAt({ id, count: 1, dmg: 0 }, x, ny, z); afterRemove(x, y, z);
      return;
    }
    if (ny === y) return;
    world.set(x, y, z, B.AIR);
    world.set(x, ny, z, id);
    afterRemove(x, y, z);
  }
  // ------------------------------------------------------------- liquids ---
  // Water and lava come as source blocks and flowing blocks. Flowing liquid gets weaker the
  // further it runs (levels 1-7) and falls at full strength. Each update a flowing block
  // checks what feeds it: with nothing upstream it dries up. Liquid heads for the nearest
  // drop, and two water sources side by side fill the gap between them with a new source.
  // Water runs 7 blocks; lava runs 3 (7 in the Nether, where it's also faster).
  const isLiquid = id => CC.FLUID[id] > 0;
  const H4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const fluidId = (kind, level) => level === 0 ? (kind === 1 ? B.WATER : B.LAVA) : (kind === 1 ? B.WATER_FLOW : B.LAVA_FLOW) + level - 1;
  const fluidStep = kind => kind === 2 && dim !== 'nether' ? 2 : 1;
  let fluidQ = new Map();
  // Look at this block and its neighbours again on the next liquid update.
  function flowAround(x, y, z) {
    for (const [dx, dy, dz] of [[0, 0, 0], ...SIX]) {
      if (isLiquid(world.get(x + dx, y + dy, z + dz))) fluidQ.set((x + dx) + ',' + (y + dy) + ',' + (z + dz), [x + dx, y + dy, z + dz]);
    }
  }
  // Can liquid run into this block? (air, plants, torches, fire - which get washed or burnt away)
  const enterable = id => id === B.AIR || (CC.REPLACEABLE[id] && !CC.FLUID[id]) || CC.SHAPE[id] === 1 || CC.SHAPE[id] === 3;
  function pour(x, y, z, kind, level) {
    const id = world.get(x, y, z);
    if (!world.chunk(x >> 4, z >> 4)) return;
    if (id !== B.AIR && kind === 1 && mode === 'survival') for (const [d, n] of CC.blockDrops(id, 0, Math.random)) dropAt({ id: d, count: n, dmg: 0 }, x, y, z);
    world.set(x, y, z, fluidId(kind, level));
    if (id !== B.AIR) afterRemove(x, y, z);
    flowAround(x, y, z);
    liquidContact(x, y, z);
  }
  // Which ways should liquid spread from here? Toward the nearest place it can fall within a few
  // blocks; if there's none, every way.
  function flowDirs(x, y, z, kind) {
    const far = kind === 1 || dim === 'nether' ? 4 : 2;
    let best = far + 1, out = [];
    for (let d = 0; d < 4; d++) {
      const [dx, dz] = H4[d];
      // walk outward in a straight line and a little to the sides, looking for a drop
      let found = far + 1;
      const seen = new Set(), q = [[x + dx, z + dz, 1]];
      while (q.length) {
        const [cx, cz, n] = q.shift();
        if (n > far || seen.has(cx + ',' + cz)) continue;
        seen.add(cx + ',' + cz);
        const here = world.get(cx, y, cz);
        if (!(enterable(here) || (CC.FLUID[here] === kind && CC.FLUID_LEVEL[here] !== 0))) continue;
        if (enterable(world.get(cx, y - 1, cz)) || (CC.FLUID[world.get(cx, y - 1, cz)] === kind && CC.FLUID_LEVEL[world.get(cx, y - 1, cz)] !== 0)) { found = n; break; }
        for (const [ex, ez] of H4) if (!(cx + ex === x && cz + ez === z)) q.push([cx + ex, cz + ez, n + 1]);
      }
      if (found < best) { best = found; out = [d]; } else if (found === best && found <= far) out.push(d);
    }
    return best <= far ? out : [0, 1, 2, 3];
  }
  function updateFluid(x, y, z) {
    let id = world.get(x, y, z);
    const kind = CC.FLUID[id];
    if (!kind) return;
    const step = fluidStep(kind);
    // 1. A flowing block takes its strength from what feeds it.
    if (CC.FLUID_LEVEL[id] !== 0) {
      let want = -1;
      if (CC.FLUID[world.get(x, y + 1, z)] === kind) want = 8;                         // liquid falling from above
      else {
        let min = 99, sources = 0;
        for (const [dx, dz] of H4) {
          const n = world.get(x + dx, y, z + dz);
          if (CC.FLUID[n] !== kind) continue;
          const l = CC.FLUID_LEVEL[n];
          if (l === 0) sources++;
          min = Math.min(min, l === 8 ? 0 : l);
        }
        const under = world.get(x, y - 1, z);
        if (kind === 1 && sources >= 2 && (CC.SOLID[under] || under === B.WATER)) want = 0;   // water makes more water
        else if (min < 99 && min + step <= 7) want = min + step;
      }
      if (want < 0) { world.set(x, y, z, B.AIR); flowAround(x, y, z); return; }      // nothing feeds it: it dries up
      if (want !== CC.FLUID_LEVEL[id]) { id = fluidId(kind, want); world.set(x, y, z, id); flowAround(x, y, z); }
    }
    // 2. Fall if it can.
    const below = world.get(x, y - 1, z);
    if (y > 1 && enterable(below)) { pour(x, y - 1, z, kind, 8); return; }
    if (CC.FLUID[below] && CC.FLUID[below] !== kind) { liquidContact(x, y, z); return; }
    if (CC.FLUID[below] === kind && CC.FLUID_LEVEL[below] !== 0) return;                // already running down
    // 3. Spread sideways, one step weaker.
    const level = CC.FLUID_LEVEL[id], next = (level === 8 ? 0 : level) + step;
    if (next > 7) return;
    for (const d of flowDirs(x, y, z, kind)) {
      const nx = x + H4[d][0], nz = z + H4[d][1], n = world.get(nx, y, nz);
      if (enterable(n)) pour(nx, y, nz, kind, next);
      else if (CC.FLUID[n] && CC.FLUID[n] !== kind) liquidContact(x, y, z);
    }
  }
  // Where water meets lava the lava hardens: still lava into obsidian, running lava into cobblestone.
  function liquidContact(x, y, z) {
    const id = world.get(x, y, z), kind = CC.FLUID[id];
    if (!kind) return;
    for (const [dx, dy, dz] of SIX) {
      const n = world.get(x + dx, y + dy, z + dz), nk = CC.FLUID[n];
      if (!nk || nk === kind) continue;
      const [lx, ly, lz, lid] = kind === 2 ? [x, y, z, id] : [x + dx, y + dy, z + dz, n];
      world.set(lx, ly, lz, CC.FLUID_LEVEL[lid] === 0 ? B.OBSIDIAN : B.COBBLE);
      CC.sound('fizz', 0.6); ents.particles('smoke', lx + 0.5, ly + 1, lz + 0.5, 6, 0.8);
      flowAround(lx, ly, lz);
      if (kind === 2) return;
    }
  }
  // Water moves every update, lava every few (more often in the Nether).
  function tickWater() {
    liquidTick++;
    const lavaTurn = liquidTick % (dim === 'nether' ? 2 : 6) === 0;
    const now = fluidQ;
    fluidQ = new Map();
    let n = 0;
    for (const [key, p] of now) {
      const kind = CC.FLUID[world.get(p[0], p[1], p[2])];
      if (!kind) continue;
      if ((kind === 2 && !lavaTurn) || n >= 600) { fluidQ.set(key, p); continue; }       // wait for its turn / next time
      n++;
      updateFluid(p[0], p[1], p[2]);
    }
  }
  // Which way does the liquid around here push you? (from strong toward weak, and down)
  function currentAt(w, x, y, z) {
    const id = w.get(Math.floor(x), Math.floor(y), Math.floor(z)), kind = CC.FLUID[id];
    if (!kind) return null;
    const lvl = l => l === 8 ? 0 : l, here = lvl(CC.FLUID_LEVEL[id]);
    let px = 0, pz = 0;
    for (const [dx, dz] of H4) {
      const n = w.get(Math.floor(x) + dx, Math.floor(y), Math.floor(z) + dz);
      if (CC.FLUID[n] === kind) { const d = lvl(CC.FLUID_LEVEL[n]) - here; px += dx * d; pz += dz * d; }
      else if (enterable(n) && here > 0) { px += dx * 2; pz += dz * 2; }
    }
    const l = Math.hypot(px, pz);
    return l ? [px / l, pz / l, kind] : null;
  }
  CC.flowVector = currentAt;

  // Leaves wither once no log is within 5 blocks of them (through other leaves).
  function scheduleDecay(x, y, z) {
    const R = 10, reached = new Set(), key = (a, b, c) => a + ',' + b + ',' + c;
    let frontier = [];
    for (let dy = -R; dy <= R; dy++) for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const id = world.get(x + dx, y + dy, z + dz);
      if (CC.LOGS[id]) frontier.push([x + dx, y + dy, z + dz]);
    }
    for (let depth = 0; depth < 5 && frontier.length; depth++) {
      const next = [];
      for (const [a, b, c] of frontier) for (const [dx, dy, dz] of SIX) {
        const k = key(a + dx, b + dy, c + dz);
        if (!reached.has(k) && CC.LEAF[world.get(a + dx, b + dy, c + dz)]) { reached.add(k); next.push([a + dx, b + dy, c + dz]); }
      }
      frontier = next;
    }
    for (let dy = -6; dy <= 6; dy++) for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
      if (CC.LEAF[world.get(x + dx, y + dy, z + dz)] && !reached.has(key(x + dx, y + dy, z + dz))) decayQ.push({ x: x + dx, y: y + dy, z: z + dz, t: seconds + 1 + Math.random() * 10 });
    }
  }
  function tickDecay() {
    let n = 0;
    decayQ = decayQ.filter(d => {
      if (d.t > seconds || n >= 3) return true;
      const id = world.get(d.x, d.y, d.z);
      if (CC.LEAF[id]) {
        n++;
        world.set(d.x, d.y, d.z, B.AIR);
        ents.particles(CC.TEXF[id * 6], d.x + 0.5, d.y + 0.5, d.z + 0.5, 4, 1, 2);
        if (mode === 'survival') for (const [dr, c] of CC.blockDrops(id, 0, Math.random)) dropAt({ id: dr, count: c, dmg: 0 }, d.x, d.y, d.z);
      }
      return false;
    });
  }
  // A sapling becomes a full tree.
  function growTree(x, y, z, kind) {
    world.set(x, y, z, B.AIR);
    CC.buildTree((px, py, pz, id, soft) => {
      const cur = world.get(px, py, pz);
      if (cur === B.AIR || (!soft && !CC.OPAQUE[cur])) world.set(px, py, pz, id);
    }, x, y - 1, z, kind, Math.random());
  }

  // Silk Touch takes the block itself; Fortune multiplies what ores and glowstone give.
  const silkable = id => !CC.CROP[id] && !CC.DOOR[id] && CC.BASE[id] !== B.BED && id !== B.SPAWNER && CC.HARD[id] !== Infinity && !CC.SLAB[id];
  const FORTUNE = new Set([B.COAL_ORE, B.CRYSTAL_ORE, B.AMBER_ORE, B.QUARTZ_ORE, B.GLOWSTONE]);
  const fortune = (id, drops, lvl) => !lvl || !FORTUNE.has(id) ? drops : drops.map(([d, n]) => [d, n * (1 + Math.max(0, Math.floor(Math.random() * (lvl + 2)) - 1))]);

  function breakBlock(t) {
    if (t.y === 0 || (mode === 'survival' && CC.HARD[t.id] === Infinity)) return;
    if (t.id === B.WYRM_EGG && mode === 'survival') { eggHop(t.x, t.y, t.z); return; }   // the egg won't be dug up: it hops away
    const s = held();
    world.set(t.x, t.y, t.z, B.AIR);
    CC.sound('dig');
    ents.particles(CC.TEXF[t.id * 6 + 2], t.x + 0.5, t.y + 0.5, t.z + 0.5, 10, 1.6, 2.4);
    swing = 1;
    const key = tileKey(t.x, t.y, t.z), tile = standTile(key, t.id) || (CC.INTERACT[t.id] === 'chest' ? lootChest(key) : null);
    if (t.id === B.SHELL_BOX) {                                    // a shell box keeps what's inside it
      tiles.delete(key);
      const full = tile && tile.slots.some(x => x);
      if (mode === 'survival' || full) dropAt(Object.assign({ id: B.SHELL_BOX, count: 1, dmg: 0 }, full ? { box: tile.slots } : {}), t.x, t.y, t.z);
    } else if (tile) {                                             // furnace / chest contents spill out
      for (const st of tile.slots) if (st) dropAt(st, t.x, t.y, t.z);
      tiles.delete(key);
    }
    // Doors and beds are two blocks: breaking one half takes the other with it.
    const pair = CC.DOOR[t.id] ? B.DOOR : CC.BASE[t.id] === B.BED ? B.BED : 0;
    if (pair === B.DOOR) { const oy = t.y + (CC.doorInfo(t.id).top ? -1 : 1); if (CC.DOOR[world.get(t.x, oy, t.z)]) world.set(t.x, oy, t.z, B.AIR); }
    if (pair === B.BED) {
      const bi = CC.bedInfo(t.id), d = CC.DIRS[bi.facing], k = bi.head ? -1 : 1;
      if (CC.BASE[world.get(t.x + d[0] * k, t.y, t.z + d[2] * k)] === B.BED) world.set(t.x + d[0] * k, t.y, t.z + d[2] * k, B.AIR);
    }
    if (CC.LOGS[t.id]) scheduleDecay(t.x, t.y, t.z);
    if (mode === 'survival') {
      const silk = !pair && CC.enchLevel(s, 'silk_touch') && silkable(t.id) && CC.canHarvest(t.id, s.id);
      const drops = pair ? [[pair, 1]] : silk ? [[CC.BASE[t.id] || t.id, 1]] : fortune(t.id, CC.blockDrops(t.id, s ? s.id : 0, Math.random), CC.enchLevel(s, 'fortune'));
      for (const [id, n] of drops) dropAt({ id, count: n, dmg: 0 }, t.x, t.y, t.z);
      const oreXp = CC.ORE_XP[t.id];
      if (oreXp && !silk && CC.canHarvest(t.id, s ? s.id : 0)) ents.addXp(t.x + 0.5, t.y + 0.5, t.z + 0.5, oreXp[0] + Math.floor(Math.random() * (oreXp[1] - oreXp[0] + 1)));
      if (CC.HARD[t.id] > 0) wearTool(s && CC.toolOf(s.id) && CC.toolOf(s.id).kind === 'sword' ? 2 : 1);
      player.exh += 0.005;
    }
    if (t.id === B.INFESTED_BRICK && settings.difficulty !== 'peaceful') ents.addMob('stonemite', t.x + 0.5, t.y, t.z + 0.5);
    if (t.id === B.SPIRE_STEM || t.id === B.SPIRE_FLOWER) spireCollapse(t.x, t.y, t.z);
    afterRemove(t.x, t.y, t.z);
  }

  // A spire plant that has lost its footing on void stone comes down, dropping fruit.
  function spireCollapse(x, y, z) {
    for (const [dx, dy, dz] of SIX) {
      const seen = new Map(), todo = [[x + dx, y + dy, z + dz]];
      let rooted = false;
      while (todo.length && seen.size < 400) {
        const [cx, cy, cz] = todo.pop(), k = cx + ',' + cy + ',' + cz, id = world.get(cx, cy, cz);
        if (seen.has(k) || (id !== B.SPIRE_STEM && id !== B.SPIRE_FLOWER)) continue;
        seen.set(k, [cx, cy, cz, id]);
        if (world.get(cx, cy - 1, cz) === B.VOID_STONE) { rooted = true; break; }
        for (const [ex, ey, ez] of SIX) todo.push([cx + ex, cy + ey, cz + ez]);
      }
      if (rooted) continue;
      for (const [cx, cy, cz, id] of seen.values()) {
        world.set(cx, cy, cz, B.AIR);
        ents.particles(CC.TEXF[id * 6 + 2], cx + 0.5, cy + 0.5, cz + 0.5, 3, 1);
        if (mode === 'survival') {
          if (id === B.SPIRE_FLOWER) dropAt({ id, count: 1, dmg: 0 }, cx, cy, cz);
          else if (Math.random() < 0.5) dropAt({ id: I.SPIRE_FRUIT, count: 1, dmg: 0 }, cx, cy, cz);
        }
      }
    }
  }

  // The Wyrm Egg jumps away when it's hit or touched.
  function eggHop(x, y, z) {
    for (let k = 0; k < 60; k++) {
      const nx = x + Math.floor(Math.random() * 31) - 15, nz = z + Math.floor(Math.random() * 31) - 15, ny = y + Math.floor(Math.random() * 15) - 7;
      if (ny < 2 || world.get(nx, ny, nz) !== B.AIR || !world.chunk(nx >> 4, nz >> 4)) continue;
      let gy = ny;
      while (gy > 1 && CC.REPLACEABLE[world.get(nx, gy - 1, nz)] && ny - gy < 16) gy--;
      if (gy <= 1 || ny - gy >= 16) continue;                      // never over the void
      world.set(x, y, z, B.AIR); world.set(nx, ny, nz, B.WYRM_EGG);
      ents.particles('spark', x + 0.5, y + 0.5, z + 0.5, 14, 1.2); ents.particles('spark', nx + 0.5, ny + 0.5, nz + 0.5, 8, 1);
      CC.sound('teleport', 0.6);
      afterRemove(x, y, z); settle(nx, ny, nz);
      return;
    }
  }

  // Can this plant grow here? Sugar cane needs water beside it; dead bushes like sand.
  function plantOK(id, x, y, z) {
    const below = world.get(x, y - 1, z);
    if (id === B.SUGAR_CANE) {
      if (below === B.SUGAR_CANE) return true;
      if (below !== B.GRASS && below !== B.DIRT && below !== B.SAND && below !== B.RED_SAND) return false;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (CC.FLUID[world.get(x + dx, y - 1, z + dz)] === 1) return true;
      return false;
    }
    if (id === B.DEAD_BUSH) return below === B.SAND || below === B.RED_SAND || below === B.DIRT || (below >= B.TERRACOTTA && below <= B.TERRACOTTA_LIGHT_GRAY);
    if (id === B.COBWEB) return true;
    return below === B.GRASS || below === B.DIRT;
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
    // Slabs: one on top of the matching half makes a full block; otherwise top or bottom depends on where you click.
    const sl = CC.SLAB[id];
    if (sl) {
      const hit = CC.SLAB[t.id], here = CC.SLAB[world.get(x, y, z)];
      const onIt = hit && hit.base === sl.base && ((hit.top === 0 && t.ny === 1) || (hit.top === 1 && t.ny === -1));
      if (onIt || (here && here.base === sl.base)) {
        const mx = onIt ? t.x : x, my = onIt ? t.y : y, mz = onIt ? t.z : z;
        if (player.overlapsBlock(mx, my, mz)) return;
        world.set(mx, my, mz, sl.mat);
        CC.sound('place'); swing = 1; stats.placed++;
        if (mode === 'survival') { if (--item.count <= 0) inv.slots[inv.sel] = null; hudDirty = true; }
        return;
      }
      id = sl.base + (t.ny === -1 || (t.ny === 0 && t.hy - t.y > 0.5) ? 1 : 0);
    }
    if (y < 1 || y >= CC.HEIGHT || !CC.REPLACEABLE[world.get(x, y, z)]) return;
    if (CC.SOLID[id] && !sl) {
      if (player.overlapsBlock(x, y, z)) return;
      for (const m of ents.mobs) {
        if (!m.dead && x + 1 > m.x - m.hw && x < m.x + m.hw && y + 1 > m.y && y < m.y + m.h && z + 1 > m.z - m.hw && z < m.z + m.hw) return;
      }
    }
    const below = world.get(x, y - 1, z), side = t.ny === 0 && (t.nx || t.nz) && CC.OPAQUE[t.id];
    if (CC.SHAPE[id] === 1 && !plantOK(id, x, y, z)) return;
    let second = null;                                           // doors and beds fill a second cell
    if (id === B.TORCH) {
      if (side) id = B.WALL_TORCH + CC.dirIndex(t.nx, t.nz);     // on a wall: hang it there
      else if (!CC.SOLID[below]) return;
    } else if (CC.STAIRS[id]) {                                  // stairs climb away from you
      const f = player.forward();
      id = CC.BASE[id] + CC.dirIndex(f[0], f[2]);
    } else if (id === B.GATE) {                                  // gates run across your view
      const f = player.forward();
      id = B.GATE + (Math.abs(f[2]) >= Math.abs(f[0]) ? 0 : 2);
    } else if (id === B.VINES) {
      if (!side) return;
      id = B.VINES + CC.dirIndex(t.nx, t.nz);
    } else if (id === B.VOID_FRAME) {                            // frames face you
      const f = player.forward();
      id = B.VOID_FRAME + CC.dirIndex(-f[0], -f[2]);
    } else if (id === B.LILY_PAD) {
      return;                                                    // lily pads go on water (see useItem)
    } else if (id === B.LADDER) {
      if (!side) return;
      id = B.LADDER + CC.dirIndex(t.nx, t.nz);
    } else if (id === B.DOOR) {
      if (!CC.SOLID[below] || y + 1 >= CC.HEIGHT || !CC.REPLACEABLE[world.get(x, y + 1, z)]) return;
      const f = player.forward();
      id = B.DOOR + CC.dirIndex(-f[0], -f[2]) * 4;
      second = [x, y + 1, z, id + 1];
    } else if (id === B.BED) {
      const f = player.forward(), k = CC.dirIndex(f[0], f[2]), d = CC.DIRS[k];
      if (!CC.REPLACEABLE[world.get(x + d[0], y, z + d[2])] || player.overlapsBlock(x + d[0], y, z + d[2])) return;
      id = B.BED + k * 2;
      second = [x + d[0], y, z + d[2], id + 1];
    }
    if (CC.FACING[id]) {                                         // furnaces and chests face you
      const f = player.forward();
      id = CC.FACING[id][Math.abs(f[0]) > Math.abs(f[2]) ? (f[0] > 0 ? 3 : 2) : (f[2] > 0 ? 0 : 1)];
    }
    world.set(x, y, z, id);
    if (second) world.set(second[0], second[1], second[2], second[3]);
    if (id === B.SHELL_BOX && item.box) tiles.set(tileKey(x, y, z), { type: 'chest', slots: item.box.map(s => s && Object.assign({}, s)) });
    CC.sound('place');
    swing = 1;
    stats.placed++;
    if (mode === 'survival') {
      if (--item.count <= 0) inv.slots[inv.sel] = null;
      hudDirty = true;
    }
    if (CC.FALLS[id]) settle(x, y, z);
    if (CC.FLUID[id] === 1 && dim === 'nether') { world.set(x, y, z, B.AIR); CC.sound('fizz'); ents.particles('smoke', x + 0.5, y + 0.5, z + 0.5, 12, 1.2); return; }
    flowAround(x, y, z);                                         // liquids around it (or the one just placed) move on
    if (isLiquid(id)) liquidContact(x, y, z);
  }

  // A wing stand holds its Elytra as a one-slot tile; one built with a city holds a new one.
  function standTile(key, id) {
    return tiles.get(key) || (id === B.ELYTRA_STAND ? { type: 'stand', slots: [{ id: I.ELYTRA, count: 1, dmg: 0 }] } : null);
  }
  // A chest in a dungeon, temple or mineshaft gets its loot the first time it's opened or broken.
  function lootChest(key) {
    const table = world.loot.get(key);
    if (!table) return null;
    world.loot.delete(key);
    award('treasure');
    return { type: 'chest', slots: CC.Loot.fill(table, CC.hashString(key + ':' + world.seed)) };
  }

  // Right-clicking a crafting table, furnace or chest opens it.
  function interact(t) {
    const kind = CC.INTERACT[t.id];
    if (kind === 'table') { openInventory('table'); return; }
    if (kind === 'enchant') {                                    // count the bookshelves around the table (one block away, up to 15)
      let shelves = 0;
      for (let dy = 0; dy <= 1; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        if ((Math.abs(dx) === 2 || Math.abs(dz) === 2) && world.get(t.x + dx, t.y + dy, t.z + dz) === B.BOOKSHELF) shelves++;
      }
      openInventory('enchant', { type: 'enchant', shelves: Math.min(15, shelves) });
      return;
    }
    if (kind === 'stand') {                                      // take the Elytra off its stand (or hang one back up)
      const s = held(), key = tileKey(t.x, t.y, t.z);
      if (t.id === B.ELYTRA_STAND) {
        const e = standTile(key, t.id).slots[0];                 // the one hanging here, as worn as it was
        tiles.delete(key);
        world.set(t.x, t.y, t.z, B.STAND);
        if (give(e)) dropAt(e, t.x, t.y + 1, t.z);
        CC.sound('pop'); checkAchievements(true);
      } else if (s && s.id === I.ELYTRA) {
        world.set(t.x, t.y, t.z, B.ELYTRA_STAND);
        tiles.set(key, { type: 'stand', slots: [s] });
        inv.slots[inv.sel] = null; CC.sound('place'); hudDirty = true;
      }
      return;
    }
    if (kind === 'egg') { eggHop(t.x, t.y, t.z); return; }
    if (kind === 'gate') { world.set(t.x, t.y, t.z, t.id ^ 1); CC.sound('place'); return; }   // swing it open or shut
    if (kind === 'door') {                                       // swing both halves open or shut
      const other = t.y + (CC.doorInfo(t.id).top ? -1 : 1), flip = id => B.DOOR + ((id - B.DOOR) ^ 2);
      world.set(t.x, t.y, t.z, flip(t.id));
      if (CC.DOOR[world.get(t.x, other, t.z)]) world.set(t.x, other, t.z, flip(world.get(t.x, other, t.z)));
      CC.sound('place');
      return;
    }
    if (kind === 'bed' && dim !== 'overworld') {                  // beds don't work down here (or out there)...
      const bi = CC.bedInfo(t.id), d = CC.DIRS[bi.facing], k = bi.head ? -1 : 1;
      world.set(t.x, t.y, t.z, B.AIR);
      if (CC.BASE[world.get(t.x + d[0] * k, t.y, t.z + d[2] * k)] === B.BED) world.set(t.x + d[0] * k, t.y, t.z + d[2] * k, B.AIR);
      explode(t.x + 0.5, t.y + 0.5, t.z + 0.5, 5, null);
      for (let n = 0; n < 8; n++) placeFire(t.x + Math.floor(Math.random() * 7) - 3, t.y + Math.floor(Math.random() * 3) - 1, t.z + Math.floor(Math.random() * 7) - 3);
      return;
    }
    if (kind === 'bed') {
      // Any bed you use becomes your respawn point; at night it also skips to morning.
      spawn = { x: t.x + 0.5, y: t.y + 1.01, z: t.z + 0.5, bed: [t.x, t.y, t.z] };
      if (!isNight()) { toast('You can only sleep at night. Respawn point set.'); return; }
      if (ents.mobs.some(m => m.def.hostile && !m.dead && Math.hypot(m.x - player.x, m.z - player.z) < 8 && Math.abs(m.y - player.y) < 5)) {
        toast('You can\'t sleep now: monsters are nearby'); return;
      }
      sleeping = 2;
      return;
    }
    const key = tileKey(t.x, t.y, t.z);
    let tile = tiles.get(key);
    if (!tile) {
      tile = kind === 'chest' ? lootChest(key) || { type: 'chest', slots: new Array(27).fill(null) } : { type: 'furnace', slots: [null, null, null], burn: 0, burnMax: 0, cook: 0 };
      tiles.set(key, tile);
    }
    if (t.id === B.SHELL_BOX) tile.shell = true;
    openInventory(kind, tile);
  }

  // Furnaces smelt while their chunk is loaded, whether or not anyone is watching.
  function tickFurnaces(dt) {
    for (const [key, t] of tiles) {
      if (t.type !== 'furnace') continue;
      const [x, y, z] = t.pos || (t.pos = key.split(',').map(Number));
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
          t.xp = (t.xp || 0) + (result === I.IRON || result === I.GOLD ? 0.7 : 0.35);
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
      if (from && from.player && !mob.baby && !mob.def.settler && !mob.def.golem) ents.addXp(mob.x, mob.y + 0.5, mob.z, mob.def.hostile ? 5 : 1 + Math.floor(Math.random() * 3));
      if (mob.def.boss) { toast(mob.def.name + ' has been defeated!'); ents.addXp(mob.x, mob.y + 1, mob.z, 50); }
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
    addXp: v => addXp(v),
    fireball: (mob, t) => {                                       // a Cinder hurls a fireball
      const sx = mob.x, sy = mob.y + 1.4, sz = mob.z;
      const dx = t.x - sx, dy = t.y + (t.h || 1.6) * 0.5 - sy, dz = t.z - sz, l = Math.hypot(dx, dy, dz) || 1, v = 14, s = 0.06;
      ents.addArrow(sx, sy, sz, (dx / l + (Math.random() - 0.5) * s) * v, (dy / l + (Math.random() - 0.5) * s) * v, (dz / l + (Math.random() - 0.5) * s) * v, mob, false, true);
      CC.sound('fizz', Math.max(0, 1 - Math.hypot(sx - player.x, sz - player.z) / 24));
    },
    ignitePlayer: s => { if (mode === 'survival') burning = Math.max(burning, s); },
    witherPlayer: s => { if (mode === 'survival' && state !== 'dead') { if (withered <= 0) witherT = 0; withered = Math.max(withered, s); hudDirty = true; } },
    addMob: (type, x, y, z) => ents.addMob(type, x, y, z),
    returned: () => award('return'),
    bossShot: (mob, t, side) => {                                // a withering skull from one of the three heads
      const s = Math.sin(mob.yaw), c = Math.cos(mob.yaw);
      const sx = mob.x + c * side * 1.4 - s * 0.6, sy = mob.y + (side ? 3.1 : 3.4), sz = mob.z - s * side * 1.4 - c * 0.6;
      const aim = side ? 0.15 : 0.04;
      const dx = t.x - sx + (Math.random() - 0.5) * aim * 20, dy = t.y + 1 - sy, dz = t.z - sz + (Math.random() - 0.5) * aim * 20, l = Math.hypot(dx, dy, dz) || 1, v = 13;
      const a = ents.addArrow(sx, sy, sz, dx / l * v, dy / l * v, dz / l * v, mob, false, true);
      a.blast = 1; a.skull = true;
      CC.sound('bow', Math.max(0.2, 1 - l / 40));
    },
    bossBreak: m => {                                             // clear the blocks it's stuck in (not the toughest ones)
      for (let dy = 0; dy <= Math.ceil(m.h); dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const x = Math.floor(m.x) + dx, y = Math.floor(m.y) + dy, z = Math.floor(m.z) + dz, id = world.get(x, y, z);
        if (id && !isLiquid(id) && CC.HARD[id] !== Infinity && id !== B.OBSIDIAN && !CC.PORTAL[id]) { world.set(x, y, z, B.AIR); afterRemove(x, y, z); }
      }
      CC.sound('boom', 0.4);
    },
    weeperShot: (mob, t) => {                                     // a big, slow fireball that explodes where it lands
      const sx = mob.x - Math.sin(mob.yaw) * 2.2, sy = mob.y + 2.5, sz = mob.z - Math.cos(mob.yaw) * 2.2;
      const dx = t.x - sx, dy = t.y + 1 - sy, dz = t.z - sz, l = Math.hypot(dx, dy, dz) || 1, v = 11;
      const a = ents.addArrow(sx, sy, sz, dx / l * v, dy / l * v, dz / l * v, mob, false, true);
      a.blast = 1;
      CC.sound('moan', Math.max(0.2, 1 - l / 48));
    },
    placeFire: (x, y, z) => placeFire(x, y, z),
    // --- the End
    setBlock: (x, y, z, id) => { const old = world.get(x, y, z); world.set(x, y, z, id); if (id === B.AIR) afterRemove(x, y, z); else if (CC.FALLS[id]) settle(x, y, z); return old; },
    levitate: s => { if (mode === 'survival' && state !== 'dead') levitate = Math.max(levitate, s); },
    mobs: () => ents.mobs,
    addOther: e => ents.addOther(e),
    raycastMobs: (x, y, z, dx, dy, dz, t) => ents.raycast(x, y, z, dx, dy, dz, t, m => !m.def.vehicle),
    endInfo: () => ({ fountainY: world.gen.fountainY || 64 }),
    pearlLand: (x, y, z, hit, gate) => pearlLand(x, y, z, hit, gate),
    eyeLanded: e => {                                             // most eyes drop to be picked up again; some shatter
      if (Math.random() < 0.8) ents.addDrop({ id: I.SEEKER_EYE, count: 1, dmg: 0 }, e.x, e.y, e.z, 0, 0, 0);
      else { ents.particles('spark', e.x, e.y, e.z, 12, 0.8); CC.sound('pop', 0.6); }
    },
    wyrmShot: (m, t) => {                                         // a ball of acid that bursts into a lingering cloud
      const s = Math.sin(m.yaw), c = Math.cos(m.yaw), sx = m.x - s * 6, sy = m.y + 2, sz = m.z - c * 6;
      const dx = t.x - sx, dy = t.y + 1 - sy, dz = t.z - sz, l = Math.hypot(dx, dy, dz) || 1, v = 16;
      ents.addOther(new CC.AcidBall(sx, sy, sz, dx / l * v, dy / l * v, dz / l * v));
      CC.sound('fizz', Math.max(0.3, 1 - l / 64));
    },
    acidCloud: (x, y, z, r, life) => ents.addOther(new CC.AcidCloud(x, y, z, r, life)),
    wyrmSmash: m => wyrmSmash(m),
    wyrmHit: (m, t, d) => {
      hurtPlayer(ctxScale(d), 'mob:' + m.def.name, m.x, m.z, m);
      const dx = t.x - m.x, dz = t.z - m.z, l = Math.hypot(dx, dz) || 1;
      player.vx += dx / l * 16; player.vz += dz / l * 16; player.vy = 9; player.knock = 0.6;
    },
    wyrmDefeated: m => wyrmDefeated(m),
    breed: (a, b) => {
      a.love = b.love = 0; a.breedCD = b.breedCD = 300;
      const baby = ents.addMob(a.type, (a.x + b.x) / 2, Math.max(a.y, b.y) + 0.1, (a.z + b.z) / 2);
      baby.setBaby();
      if (a.tamed) { baby.tamed = true; baby.hp = 20; }
      ents.particles('heart_p', baby.x, baby.y + 0.6, baby.z, 6, 0.8);
      ents.addXp(baby.x, baby.y + 0.5, baby.z, 1 + Math.floor(Math.random() * 7));
      award('breed');
    },
  };

  // How many swings per second the held item allows (bare hands are fastest).
  function attackSpeed() {
    const s = held(), t = s && CC.toolOf(s.id);
    return t && t.aspeed ? t.aspeed : 4;
  }
  // Hit a mob. c (0-1) is how recharged the swing is: weak hits right after a swing, full damage once recharged.
  // A recharged hit while falling is a critical; with a sword on the ground it sweeps nearby mobs;
  // while sprinting it knocks the target back further.
  function attack(mob, c) {
    const s = held(), t = s && CC.toolOf(s.id);
    let dmg = (t && t.aspeed ? t.damage : 1) * (0.2 + c * c * 0.8);
    const strong = c > 0.848;
    const crit = strong && !player.onGround && player.vy < 0 && !player.inWater && !player.flying && !player.sprinting && !player.onLadder;
    if (crit) { dmg *= 1.5; ents.particles('spark', mob.x, mob.y + mob.h * 0.7, mob.z, 6, 1.4); }
    swing = 1;
    if (mob.tamed) return;                                       // you can't hurt your own wolf
    const sharp = CC.enchLevel(s, 'sharpness'), knock = CC.enchLevel(s, 'knockback'), burn = CC.enchLevel(s, 'fire_aspect');
    if (sharp) dmg += (0.5 * sharp + 0.5) * (0.2 + c * c * 0.8);
    const from = { x: player.x, z: player.z, player: true, looting: CC.enchLevel(s, 'looting') };
    if (!mob.damage(dmg, from, ectx, (strong && player.sprinting ? 1.8 : 1) + knock * 1.2)) return;
    if (burn && !mob.def.fireproof) mob.fireT = Math.max(mob.fireT || 0, 4 * burn);
    CC.sound('hit');
    player.exh += 0.1;
    if (strong && !crit && player.onGround && !player.sprinting && t && t.kind === 'sword') {
      for (const m of ents.mobs) {
        if (m === mob || m.dead || m.tamed || m.def.settler) continue;
        if (Math.hypot(m.x - mob.x, m.z - mob.z) < 1.2 + m.hw && Math.abs(m.y - mob.y) < 1 && Math.hypot(m.x - player.x, m.z - player.z) < 3.5) m.damage(1, from, ectx, 0.7);
      }
      const f = player.forward();
      ents.particles('spark', player.x + f[0] * 1.6, player.y + 1.1, player.z + f[2] * 1.6, 5, 1.2);
    }
    wearTool(t && t.kind === 'sword' ? 1 : 2);
  }

  // Right-clicking a mob: trade, tame, sit, feed, breed or shear.
  function interactMob(m) {
    const s = held(), id = s ? s.id : 0;
    if (m.def.vehicle) { if (!riding) { riding = m; player.flying = false; award('sail'); } return true; }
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

  // Right-click with an item that doesn't need a block: wear armour, or fill/empty a bucket.
  function useItem(s) {
    const armor = CC.armorOf(s.id), item = s.id >= 256 ? CC.ITEMS[s.id] : null;
    if (armor) {                                                 // put it on (swapping with what's worn)
      const old = inv.armor[armor.slot];
      inv.armor[armor.slot] = s;
      inv.slots[inv.sel] = old;
      CC.sound('place'); hudDirty = true;
      return true;
    }
    const f = player.forward(), ex = player.x, ey = player.y + player.eye, ez = player.z;
    if (s.id === I.BUCKET) {
      const t = CC.raycast(world, ex, ey, ez, f[0], f[1], f[2], 5, 'source');
      if (!t || !isLiquid(t.id) || CC.FLUID_LEVEL[t.id] !== 0) return false;   // only a source block fills a bucket
      world.set(t.x, t.y, t.z, B.AIR);
      afterRemove(t.x, t.y, t.z);                                  // the liquid around it flows back in
      const full = { id: CC.FLUID[t.id] === 1 ? I.WATER_BUCKET : I.LAVA_BUCKET, count: 1, dmg: 0 };
      if (mode === 'survival') {
        if (--s.count <= 0) inv.slots[inv.sel] = full;
        else if (give(full)) throwStack(full);
      } else if (!inv.slots.some(x => x && x.id === full.id)) give(full);
      CC.sound('pop'); swing = 1; hudDirty = true;
      return true;
    }
    if (s.id === B.LILY_PAD || s.id === I.BOAT) {
      const t = CC.raycast(world, ex, ey, ez, f[0], f[1], f[2], 5, true);
      if (!t) return false;
      if (s.id === B.LILY_PAD) {
        if (CC.FLUID[t.id] !== 1 || world.get(t.x, t.y + 1, t.z) !== B.AIR) return false;
        world.set(t.x, t.y + 1, t.z, B.LILY_PAD);
      } else {
        if (CC.FLUID[t.id] !== 1 && t.ny !== 1) return false;
        const m = ents.addMob('boat', t.hx, CC.FLUID[t.id] === 1 ? t.y + 0.55 : t.y + 1.01, t.hz);
        m.yaw = player.yaw;
      }
      if (mode === 'survival' && --s.count <= 0) inv.slots[inv.sel] = null;
      CC.sound('place'); swing = 1; hudDirty = true;
      return true;
    }
    if (s.id === I.FISHING_ROD) {
      const b = ents.bobbers.find(q => q.owner === player);
      if (b) reel(b);
      else { const b = ents.addBobber(player, ex + f[0] * 0.6, ey + f[1] * 0.6, ez + f[2] * 0.6, f[0] * 9, f[1] * 9 + 2.5, f[2] * 9); b.lure = CC.enchLevel(s, 'lure'); b.wait = Math.max(1, b.wait - 5 * b.lure); CC.sound('bow', 0.5); }
      swing = 1;
      return true;
    }
    if (s.id === I.VOID_PEARL) {                                  // throw it: you land where it lands
      if (pearlCD > 0) return true;
      pearlCD = 1;
      ents.addOther(new CC.Pearl(player, ex + f[0] * 0.4, ey + f[1] * 0.4, ez + f[2] * 0.4, f[0] * 30 + player.vx * 0.3, f[1] * 30, f[2] * 30 + player.vz * 0.3));
      if (mode === 'survival' && --s.count <= 0) inv.slots[inv.sel] = null;
      CC.sound('bow', 0.5); swing = 1; hudDirty = true;
      return true;
    }
    if (s.id === I.SEEKER_EYE) {                                  // it flies off toward the nearest stronghold
      if (target && target.id >= B.VOID_FRAME && target.id < B.VOID_FRAME + 4) return false;   // (or goes into a frame: see useOnBlock)
      if (dim !== 'overworld') return false;
      const sh = CC.Strongholds.nearest(world.gen, player.x, player.z);
      if (!sh) return false;
      const dx = sh.portal[0] + 0.5 - player.x, dz = sh.portal[2] + 0.5 - player.z, d = Math.hypot(dx, dz), k = Math.min(12, d) / (d || 1);
      const ty = d < 12 ? Math.max(sh.portal[1] + 1, player.y - 8) : ey + 8;
      ents.addOther(new CC.EyeFlight(ex, ey, ez, player.x + dx * k, ty, player.z + dz * k));
      if (mode === 'survival' && --s.count <= 0) inv.slots[inv.sel] = null;
      CC.sound('bow', 0.5); swing = 1; hudDirty = true;
      return true;
    }
    if (s.id === I.FIREWORK && player.gliding) {                  // a rocket while gliding: a burst of speed
      boostT = 1.1 + Math.random() * 0.4;
      ents.addOther(new CC.Rocket(player.x, player.y + 0.5, player.z, true));
      if (mode === 'survival' && --s.count <= 0) inv.slots[inv.sel] = null;
      CC.sound('hiss', 0.5); swing = 1; hudDirty = true;
      return true;
    }
    if (s.id === I.EMPTY_MAP) {
      const n = maps.length;
      maps.push(newMap(player.x, player.z));
      updateMap(maps[n], 16384);
      const full = { id: I.MAP, count: 1, dmg: n };
      if (mode === 'survival' && s.count > 1) { s.count--; if (give(full)) throwStack(full); } else inv.slots[inv.sel] = full;
      CC.sound('place'); swing = 1; hudDirty = true;
      return true;
    }
    if (item && item.pours) {
      const t = CC.raycast(world, ex, ey, ez, f[0], f[1], f[2], 5);
      if (!t) return false;
      let x = t.x, y = t.y, z = t.z;
      if (!CC.REPLACEABLE[t.id]) { x += t.nx; y += t.ny; z += t.nz; }
      const cur = world.get(x, y, z);
      if (y < 1 || y >= CC.HEIGHT || !(CC.REPLACEABLE[cur] || CC.SUPPORT[cur])) return false;
      if (dim === 'nether' && CC.FLUID[item.pours] === 1) {          // water boils away instantly in the Nether
        CC.sound('fizz'); ents.particles('smoke', x + 0.5, y + 0.5, z + 0.5, 12, 1.2);
        if (mode === 'survival') inv.slots[inv.sel] = { id: I.BUCKET, count: 1, dmg: 0 };
        swing = 1; hudDirty = true;
        return true;
      }
      world.set(x, y, z, item.pours);
      flowAround(x, y, z);
      liquidContact(x, y, z);
      if (mode === 'survival') inv.slots[inv.sel] = { id: I.BUCKET, count: 1, dmg: 0 };
      CC.sound('place'); swing = 1; hudDirty = true;
      return true;
    }
    return false;
  }

  // Three Ashbone Skulls on top of a T of soul sand (three across, one below the middle) raise The Blight.
  function summonBlight(x, y, z) {
    const skull = id => CC.BASE[id] === B.SKULL;
    for (const [ax, az] of [[1, 0], [0, 1]]) for (let off = -1; off <= 1; off++) {
      const mx = x - ax * off, mz = z - az * off;
      let ok = world.get(mx, y - 2, mz) === B.SOUL_SAND;
      for (let k = -1; k <= 1 && ok; k++) ok = skull(world.get(mx + ax * k, y, mz + az * k)) && world.get(mx + ax * k, y - 1, mz + az * k) === B.SOUL_SAND;
      if (!ok) continue;
      for (let k = -1; k <= 1; k++) { world.set(mx + ax * k, y, mz + az * k, B.AIR); world.set(mx + ax * k, y - 1, mz + az * k, B.AIR); }
      world.set(mx, y - 2, mz, B.AIR);
      const boss = ents.addMob('blight', mx + 0.5, y - 2, mz + 0.5);
      boss.spawnT = 10; boss.hp = 1; boss.yaw = player.yaw + Math.PI;
      CC.sound('boom', 0.5); toast('The Blight is waking...');
      return boss;
    }
    return null;
  }

  // Reel in a fishing line. If a fish was biting, it comes flying in, with a little experience.
  function reel(b) {
    b.gone = true;
    CC.sound('pop');
    if (b.bite > 0 && b.inWater) {
      const roll = Math.random(), luck = CC.enchLevel(held(), 'luck');
      const id = roll < 0.85 - luck * 0.04 ? I.RAW_FISH : roll < 0.95 - luck * 0.02 ? [I.STICK, I.STRING, I.LEATHER, I.BONE, B.LILY_PAD][Math.floor(Math.random() * 5)] : [I.BOOK, I.BOW, I.AMBER][Math.floor(Math.random() * 3)];
      ents.addDrop({ id, count: 1, dmg: 0 }, player.x, player.y + 1, player.z, 0, 0, 0, 0);
      ents.addXp(player.x, player.y + 0.5, player.z, 1 + Math.floor(Math.random() * 6));
      if (id === I.RAW_FISH) award('fish');
      wearTool(1);
    } else if (b.onGround) wearTool(2);
  }

  // ------------------------------------------------------------------ maps ---
  // A map covers 128 x 128 blocks around where it was made. It fills in as you explore
  // the area while holding it: each pixel remembers the top block and its height.
  function newMap(x, z) {
    return { x: Math.floor(x / 128) * 128 + 64, z: Math.floor(z / 128) * 128 + 64, dim, ids: new Uint8Array(16384), hs: new Uint8Array(16384), cursor: 0 };
  }
  function updateMap(m, budget) {
    if (m.dim !== dim) return;
    for (let k = 0; k < budget; k++) {
      const i = m.cursor = (m.cursor + 1) % 16384;
      const wx = m.x - 64 + (i & 127), wz = m.z - 64 + (i >> 7);
      if (budget < 16384 && (Math.abs(wx - player.x) > 64 || Math.abs(wz - player.z) > 64)) continue;
      const c = world.chunk(wx >> 4, wz >> 4);
      if (!c) continue;
      const b = c.blocks, col = (wz & 15) * 16 + (wx & 15);
      for (let y = c.maxY; y > 0; y--) {
        const id = b[y * 256 + col];
        if (id && id !== B.TALLGRASS && CC.SHAPE[id] !== 3) { m.ids[i] = id; m.hs[i] = y; break; }
      }
    }
  }
  const mapColors = [];
  function drawMap(g, m) {
    const img = g.createImageData(128, 128), d = img.data;
    for (let i = 0; i < 16384; i++) {
      const id = m.ids[i];
      let c;
      if (!id) c = [214, 198, 156];                                          // not explored yet
      else {
        c = mapColors[id] || (mapColors[id] = CC.tileColor(CC.TEXF[id * 6 + 2]));
        const north = i >= 128 ? m.hs[i - 128] : m.hs[i], k = m.hs[i] > north ? 1.12 : m.hs[i] < north ? 0.8 : 1;
        c = [c[0] * k, c[1] * k, c[2] * k];
      }
      d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // You are here: an arrow pointing the way you face.
    const px = player.x - (m.x - 64), pz = player.z - (m.z - 64);
    if (m.dim === dim && px >= 0 && px < 128 && pz >= 0 && pz < 128) {
      g.save(); g.translate(px, pz); g.rotate(-player.yaw);
      g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, -5); g.lineTo(3.5, 4); g.lineTo(0, 2); g.lineTo(-3.5, 4); g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
  }
  // Holding a map, compass or clock shows it above the hotbar.
  function drawHeld() {
    const s = held(), el = $('held');
    const kind = s && (s.id === I.MAP ? 'map' : s.id === I.COMPASS ? 'compass' : s.id === I.CLOCK ? 'clock' : '');
    el.className = kind || 'hidden';
    if (!kind) return;
    const g = el.getContext('2d');
    if (kind === 'map') {
      const m = maps[s.dmg];
      if (el.width !== 128) el.width = el.height = 128;
      if (dim !== 'overworld') {                                  // maps can't make sense of the Nether or the End
        const img = g.createImageData(128, 128);
        for (let i = 0; i < 16384; i++) { const v = 150 + Math.random() * 70; img.data[i * 4] = v; img.data[i * 4 + 1] = v * 0.85; img.data[i * 4 + 2] = v * 0.62; img.data[i * 4 + 3] = 255; }
        g.putImageData(img, 0, 0);
        return;
      }
      if (!m) { g.fillStyle = '#d6c69c'; g.fillRect(0, 0, 128, 128); return; }
      updateMap(m, 700);
      drawMap(g, m);
      return;
    }
    if (el.width !== 64) el.width = el.height = 64;
    g.clearRect(0, 0, 64, 64);
    g.save(); g.translate(32, 32);
    if (kind === 'compass') {
      g.fillStyle = '#7d7f86'; g.beginPath(); g.arc(0, 0, 30, 0, 7); g.fill();
      g.fillStyle = '#d8d2c4'; g.beginPath(); g.arc(0, 0, 25, 0, 7); g.fill();
      // Points home (to your spawn point); in the Nether it just spins.
      const vx = spawn.x - player.x, vz = spawn.z - player.z, sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
      const a = dim !== 'overworld' ? seconds * 7 : Math.atan2(vx * cy - vz * sy, -vx * sy - vz * cy);
      g.rotate(a);
      g.fillStyle = '#d42828'; g.beginPath(); g.moveTo(0, -22); g.lineTo(4, 0); g.lineTo(-4, 0); g.fill();
      g.fillStyle = '#55575e'; g.beginPath(); g.moveTo(0, 22); g.lineTo(4, 0); g.lineTo(-4, 0); g.fill();
    } else {
      g.fillStyle = '#e2b83c'; g.beginPath(); g.arc(0, 0, 30, 0, 7); g.fill();
      const ang = dim !== 'overworld' ? seconds * 6 : time * Math.PI * 2, day = Math.sin(ang) > -0.1;   // spins in the Nether and the End
      g.fillStyle = day ? '#4e8ce2' : '#101830'; g.beginPath(); g.arc(0, 0, 25, 0, 7); g.fill();
      g.fillStyle = '#3e7a28'; g.fillRect(-25, 4, 50, 22);
      g.beginPath(); g.arc(0, 0, 25, 0, 7); g.globalCompositeOperation = 'destination-in'; g.fill(); g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#fae860'; g.beginPath(); g.arc(Math.cos(ang) * 16, -Math.sin(ang) * 16, 5, 0, 7); g.fill();
      g.fillStyle = '#d6dcea'; g.beginPath(); g.arc(-Math.cos(ang) * 16, Math.sin(ang) * 16, 4, 0, 7); g.fill();
    }
    g.restore();
  }

  // Right-clicking a block with a tool or item: light TNT, use bone meal, till with a hoe, plant seeds, or use a spawn egg.
  function useOnBlock(t) {
    const s = held();
    if (!s) return false;
    const item = s.id >= 256 ? CC.ITEMS[s.id] : null, tool = item && item.tool;
    const above = world.get(t.x, t.y + 1, t.z);
    const spend = () => { if (mode === 'survival' && --s.count <= 0) inv.slots[inv.sel] = null; hudDirty = true; swing = 1; };
    if ((tool && tool.kind === 'igniter') || s.id === I.FIRE_CHARGE) {
      swing = 1;
      const charge = s.id === I.FIRE_CHARGE, wearTool = n => { if (charge) spend(); else wearOut(n); };
      if (t.id === B.TNT) {
        world.set(t.x, t.y, t.z, B.AIR);
        ents.addPrimed(t.x + 0.5, t.y, t.z + 0.5, 4);
        CC.sound('hiss'); wearTool(1);
        return true;
      }
      const x = t.x + t.nx, y = t.y + t.ny, z = t.z + t.nz;
      if (world.get(x, y, z) !== B.AIR) return true;
      if (lightPortal(x, y, z)) { CC.sound('boom', 0.3); wearTool(1); award('portal'); return true; }
      if (placeFire(x, y, z, true)) { CC.sound('fizz', 0.6); wearTool(1); }
      return true;
    }
    if (s.id === I.SEEKER_EYE && t.id >= B.VOID_FRAME && t.id < B.VOID_FRAME + 4) {   // set an eye into a frame
      world.set(t.x, t.y, t.z, t.id + 4);
      spend(); CC.sound('place');
      ents.particles('spark', t.x + 0.5, t.y + 1, t.z + 0.5, 6, 0.6);
      checkVoidPortal(t.x, t.y, t.z);
      return true;
    }
    if (s.id === I.VOID_CRYSTAL && (t.id === B.OBSIDIAN || t.id === B.BEDROCK) && t.ny === 1 && world.get(t.x, t.y + 1, t.z) === B.AIR && world.get(t.x, t.y + 2, t.z) === B.AIR) {
      ents.addMob('vcrystal', t.x + 0.5, t.y + 1, t.z + 0.5);
      spend(); CC.sound('place');
      if (dim === 'end') checkRespawn();
      return true;
    }
    if (s.id === I.FIREWORK) {                                    // set one off from the ground
      ents.addOther(new CC.Rocket(t.hx, t.hy + 0.1, t.hz));
      spend(); CC.sound('hiss', 0.5);
      return true;
    }
    if (s.id === I.BONE_MEAL) {
      const c = CC.CROP[t.id];
      if (c && c.kind === 'sapling') { spend(); if (Math.random() < 0.45) growTree(t.x, t.y, t.z, c.tree); }
      else if (c && !c.last) { spend(); let id = t.id; for (let k = 2 + Math.floor(Math.random() * 4); k > 0 && CC.CROP[id].next; k--) id = CC.CROP[id].next; world.set(t.x, t.y, t.z, id); }
      else if (t.id === B.GRASS) {
        spend();
        for (let k = 0; k < 14; k++) {
          const x = t.x + Math.floor(Math.random() * 7) - 3, z = t.z + Math.floor(Math.random() * 7) - 3;
          if (world.get(x, t.y, z) === B.GRASS && world.get(x, t.y + 1, z) === B.AIR) world.set(x, t.y + 1, z, Math.random() < 0.8 ? B.TALLGRASS : Math.random() < 0.5 ? B.FLOWER_RED : B.FLOWER_YELLOW);
        }
      } else return false;
      ents.particles('spark', t.x + 0.5, t.y + 1, t.z + 0.5, 6, 0.8);
      return true;
    }
    if (tool && tool.kind === 'hoe' && (t.id === B.GRASS || t.id === B.DIRT) && t.ny >= 0 && !CC.SOLID[above] && !CC.LEAF[above]) {
      if (CC.SHAPE[above] === 1) world.set(t.x, t.y + 1, t.z, B.AIR);
      world.set(t.x, t.y, t.z, B.FARMLAND);
      CC.sound('dig'); wearTool(1); swing = 1;
      return true;
    }
    if (item && item.plant && (t.id === B.FARMLAND || (t.id === B.SOUL_SAND && item.plant === B.NETHER_WART)) && (item.plant !== B.NETHER_WART || t.id === B.SOUL_SAND) && t.ny === 1 && above === B.AIR) {
      world.set(t.x, t.y + 1, t.z, item.plant);
      CC.sound('place'); swing = 1;
      if (mode === 'survival' && --s.count <= 0) inv.slots[inv.sel] = null;
      hudDirty = true;
      return true;
    }
    if (s.id === I.ASHBONE_SKULL && (t.ny === 1 || (t.ny === 0 && CC.OPAQUE[t.id]))) {
      const x = t.x + t.nx, y = t.y + t.ny, z = t.z + t.nz;
      if (!CC.REPLACEABLE[world.get(x, y, z)] || player.overlapsBlock(x, y, z)) return true;
      const f = player.forward();
      world.set(x, y, z, CC.FACING[B.SKULL][Math.abs(f[0]) > Math.abs(f[2]) ? (f[0] > 0 ? 3 : 2) : (f[2] > 0 ? 0 : 1)]);
      spend(); CC.sound('place');
      summonBlight(x, y, z);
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
    const arrowSlot = inv.slots.findIndex(x => x && x.id === I.ARROW), infinite = CC.enchLevel(s, 'infinity');
    if (mode === 'survival') {
      if (arrowSlot < 0) return;
      if (!infinite && --inv.slots[arrowSlot].count <= 0) inv.slots[arrowSlot] = null;
    }
    const f = player.forward(), v = power * 60;
    const a = ents.addArrow(player.x + f[0] * 0.3, player.y + player.eye - 0.1, player.z + f[2] * 0.3, f[0] * v, f[1] * v, f[2] * v, player, power >= 1);
    a.powerL = CC.enchLevel(s, 'power'); a.punch = CC.enchLevel(s, 'punch'); a.flame = CC.enchLevel(s, 'flame'); a.noPickup = !!infinite;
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
    const resist = id => CC.FLUID[id] === 1 ? 100 : CC.HARD[id] === Infinity ? Infinity : CC.TOOL[id] === 'pickaxe' ? 6 : CC.LEAF[id] ? 0.2 : CC.HARD[id] * 1.5;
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
      const tile = standTile(key, id);
      if (tile) { for (const st of tile.slots) if (st) dropAt(st, bx, by, bz); tiles.delete(key); }
      world.set(bx, by, bz, B.AIR);
      if (id === B.TNT) { ents.addPrimed(bx + 0.5, by, bz + 0.5, 0.5 + Math.random()); continue; }   // chain reaction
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
      hurtPlayer(ctxScale(ph.dmg), src ? 'mob:' + src.def.name : 'explosion', x, z);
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
    for (const [key, [x, y, z]] of world.crops) {
      if (!world.chunk(x >> 4, z >> 4)) continue;
      const id = world.get(x, y, z), c = CC.CROP[id];
      if (!c) { world.crops.delete(key); continue; }
      // Growth times are the real game's averages: a sapling ~16 minutes, a stage of wheat ~3.5
      // minutes on wet farmland (~8 dry), a block of cane ~18 minutes, a stage of wart ~11 minutes.
      if (c.kind === 'sapling') { if (Math.random() < dt / 950) growTree(x, y, z, c.tree); continue; }
      if (c.kind === 'cane') {                                       // grows up to 3 blocks tall
        if (world.get(x, y + 1, z) === B.AIR && world.get(x, y - 2, z) !== B.SUGAR_CANE && Math.random() < dt / 1090) world.set(x, y + 1, z, B.SUGAR_CANE);
        continue;
      }
      if (c.kind === 'wart') { if (!c.last && world.get(x, y - 1, z) === B.SOUL_SAND && Math.random() < dt / 680) world.set(x, y, z, c.next); continue; }
      if (c.last || world.get(x, y - 1, z) !== B.FARMLAND) continue;
      let wet = false;
      for (let dz = -4; dz <= 4 && !wet; dz++) for (let dx = -4; dx <= 4 && !wet; dx++) wet = CC.FLUID[world.get(x + dx, y - 1, z + dz)] === 1;
      if (Math.random() < dt / (wet ? 205 : 480)) world.set(x, y, z, c.next);
    }
  }

  // ---------------------------------------------------------------- fire ---
  // Fire needs something to stand on or something burnable beside it. It burns out after
  // a while, except on netherrack, and spreads to wood, leaves, cloth and the like.
  function canBurnAt(x, y, z) {
    if (CC.SOLID[world.get(x, y - 1, z)]) return true;
    for (const [dx, dy, dz] of SIX) if (CC.FLAMMABLE[world.get(x + dx, y + dy, z + dz)]) return true;
    return false;
  }
  function placeFire(x, y, z, byPlayer) {
    const id = world.get(x, y, z);
    if (y < 1 || y >= CC.HEIGHT - 1 || (id !== B.AIR && !(CC.SHAPE[id] === 1 && !CC.CROP[id])) || !canBurnAt(x, y, z)) return false;
    if (world.fires.size > 400 && !byPlayer) return false;     // keep a runaway blaze from slowing the game down
    world.set(x, y, z, B.FIRE);
    return true;
  }
  function tickFire(dt) {
    for (const [key, f] of world.fires) {
      const [x, y, z] = f;
      if (!world.chunk(x >> 4, z >> 4)) continue;
      if (world.get(x, y, z) !== B.FIRE) { world.fires.delete(key); continue; }
      const below = world.get(x, y - 1, z);
      if (below === B.NETHERRACK || below === B.BEDROCK) continue;   // netherrack (and bedrock) burn forever
      if (!canBurnAt(x, y, z)) { world.set(x, y, z, B.AIR); continue; }
      f.age = (f.age || 0) + dt;
      if (f.age > (f.life || (f.life = 4 + Math.random() * 8))) { world.set(x, y, z, B.AIR); continue; }
      // Burn neighbouring blocks away (TNT gets lit instead), and jump to nearby air beside fuel.
      for (const [dx, dy, dz] of SIX) {
        const nx = x + dx, ny = y + dy, nz = z + dz, n = world.get(nx, ny, nz);
        if (!CC.FLAMMABLE[n] || Math.random() > dt * 0.15) continue;
        if (n === B.TNT) { world.set(nx, ny, nz, B.AIR); ents.addPrimed(nx + 0.5, ny, nz + 0.5, 1 + Math.random()); continue; }
        world.set(nx, ny, nz, Math.random() < 0.6 ? B.FIRE : B.AIR);
        afterRemove(nx, ny, nz);
      }
      if (Math.random() < dt * 0.3) placeFire(x + Math.floor(Math.random() * 3) - 1, y + Math.floor(Math.random() * 4) - 1, z + Math.floor(Math.random() * 3) - 1);
    }
  }

  // ------------------------------------------------------------- portals ---
  // A portal is an obsidian frame (corners optional) with an inside between 2x3 and 21x21.
  // Lighting fire inside it fills the inside with portal blocks.
  function lightPortal(x, y, z) {
    const open = id => id === B.AIR || id === B.FIRE;
    for (const [ax, az, pid] of [[1, 0, B.PORTAL], [0, 1, B.PORTAL_Z]]) {
      let by = y;
      while (by > y - 21 && open(world.get(x, by - 1, z))) by--;
      if (world.get(x, by - 1, z) !== B.OBSIDIAN) continue;
      let lo = 0, hi = 0;
      while (lo < 22 && open(world.get(x - ax * (lo + 1), by, z - az * (lo + 1)))) lo++;
      while (hi < 22 && open(world.get(x + ax * (hi + 1), by, z + az * (hi + 1)))) hi++;
      const w = lo + hi + 1, x0 = x - ax * lo, z0 = z - az * lo;
      if (w < 2 || w > 21) continue;
      let h = 0;
      while (h < 22 && open(world.get(x0, by + h, z0))) h++;
      if (h < 3 || h > 21) continue;
      let ok = true;
      for (let u = 0; u < w && ok; u++) {
        const cx = x0 + ax * u, cz = z0 + az * u;
        ok = world.get(cx, by - 1, cz) === B.OBSIDIAN && world.get(cx, by + h, cz) === B.OBSIDIAN;
        for (let v = 0; v < h && ok; v++) ok = open(world.get(cx, by + v, cz));
      }
      for (let v = 0; v < h && ok; v++) ok = world.get(x0 - ax, by + v, z0 - az) === B.OBSIDIAN && world.get(x0 + ax * w, by + v, z0 + az * w) === B.OBSIDIAN;
      if (!ok) continue;
      for (let u = 0; u < w; u++) for (let v = 0; v < h; v++) world.set(x0 + ax * u, by + v, z0 + az * u, pid);
      rememberPortal(dim, x0, by, z0, ax);
      return true;
    }
    return false;
  }
  function rememberPortal(d, x, y, z, ax) {
    const list = portals[d];
    if (!list.some(p => Math.abs(p[0] - x) < 3 && Math.abs(p[1] - y) < 3 && Math.abs(p[2] - z) < 3)) list.push([x, y, z, ax]);
  }
  function collapsePortal(x, y, z) {
    const todo = [[x, y, z]], seen = new Set();
    while (todo.length && seen.size < 600) {
      const [cx, cy, cz] = todo.pop(), k = cx + ',' + cy + ',' + cz;
      if (seen.has(k) || !CC.PORTAL[world.get(cx, cy, cz)]) continue;
      seen.add(k);
      world.set(cx, cy, cz, B.AIR);
      for (const [dx, dy, dz] of SIX) todo.push([cx + dx, cy + dy, cz + dz]);
    }
    if (seen.size) CC.sound('fizz', 0.5);
  }

  // Swap which dimension is live. The one you leave keeps its blocks and mobs, but its
  // chunk meshes are freed (they're rebuilt when you come back).
  function switchDim(to) {
    riding = null; fluidQ = new Map();
    for (const c of world.chunks.values()) { renderer.free(c); c.dirty = true; }
    world.urgent.length = 0;
    dim = to;
    ({ world, ents, tiles } = dims[dim]);
    player.world = world;
    fluidQ = new Map(); decayQ = []; target = null; targetMob = null; breakProgress = 0;
  }
  // Generate (and light-mesh) the area around a spot so you don't arrive in the void.
  function prepareArea(x, z) {
    const cx = Math.floor(x) >> 4, cz = Math.floor(z) >> 4;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (!world.chunk(cx + dx, cz + dz)) world.generateChunk(cx + dx, cz + dz);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) CC.mesher.build(world, world.chunk(cx + dx, cz + dz), renderer);
  }
  // Step through a portal. Distances in the Nether are 8 times shorter, so (x, z) is
  // divided or multiplied by 8. An existing portal near that spot is reused; otherwise
  // a new one is built, with a small obsidian ledge to stand on.
  function travel() {
    const toNether = dim === 'overworld', scale = toNether ? 1 / 8 : 8;
    const tx = Math.floor(player.x * scale), tz = Math.floor(player.z * scale);
    switchDim(toNether ? 'nether' : 'overworld');
    const range = toNether ? 16 : 128;
    let found = null;
    const known = portals[dim].slice().sort((a, b) => Math.hypot(a[0] - tx, a[2] - tz) - Math.hypot(b[0] - tx, b[2] - tz));
    for (const p of known) {
      if (Math.hypot(p[0] - tx, p[2] - tz) > range) break;
      prepareArea(p[0], p[2]);
      if (CC.PORTAL[world.get(p[0], p[1], p[2])]) { found = p; break; }
      portals[dim].splice(portals[dim].indexOf(p), 1);           // that one was broken
    }
    if (!found) found = buildPortal(tx, tz);
    prepareArea(found[0], found[2]);
    const [px, py, pz, ax] = found;
    player.x = px + (ax ? 1 : 0.5); player.z = pz + (ax ? 0.5 : 1); player.y = py + 0.01;
    player.vx = player.vy = player.vz = 0; player.fallPeak = player.y;
    player.yaw = ax ? 0 : Math.PI / 2;
    lastX = player.x; lastZ = player.z;
    portalTime = 0; portalCool = 3;
    CC.sound('boom', 0.4);
    if (dim === 'nether') award('nether');
    hudDirty = true;
    save();
  }
  function buildPortal(tx, tz) {
    prepareArea(tx, tz);
    let y0 = -1;
    const roomy = (x, y, z) => { for (let u = -1; u <= 2; u++) for (let v = 0; v < 4; v++) for (let w = -1; w <= 1; w++) if (CC.SOLID[world.get(x + u, y + v, z + w)] || CC.FLUID[world.get(x + u, y + v, z + w)] === 2) return false; return true; };
    if (dim === 'nether') {
      // Look for an open pocket above solid ground, between the lava sea and the roof.
      search: for (let r = 0; r <= 8; r += 2) for (let dz = -r; dz <= r; dz += 2) for (let dx = -r; dx <= r; dx += 2) {
        for (let y = 100; y > CC.NETHER_LAVA + 1; y--) {
          if (CC.SOLID[world.get(tx + dx, y - 1, tz + dz)] && roomy(tx + dx, y, tz + dz)) { tx += dx; tz += dz; y0 = y; break search; }
        }
      }
      if (y0 < 0) y0 = 70;                                        // nowhere open: carve a room
    } else {
      y0 = world.surface(tx, tz) + 1;
      if (y0 < CC.SEA + 1) y0 = CC.SEA + 2;
    }
    for (let u = -2; u <= 3; u++) for (let v = 0; v <= 4; v++) for (let w = -1; w <= 1; w++) world.set(tx + u, y0 + v, tz + w, B.AIR);
    for (let u = -2; u <= 3; u++) for (let w = -1; w <= 1; w++) world.set(tx + u, y0 - 1, tz + w, B.OBSIDIAN);   // a ledge to stand on
    for (let u = -1; u <= 2; u++) for (let v = -1; v <= 3; v++) {
      const frame = u === -1 || u === 2 || v === -1 || v === 3;
      world.set(tx + u, y0 + v, tz, frame ? B.OBSIDIAN : B.PORTAL);
    }
    rememberPortal(dim, tx, y0, tz, 1);
    return [tx, y0, tz, 1];
  }

  // --------------------------------------------------------------- the End ---
  // Stepping into a Void Portal: from the overworld you arrive on a small obsidian platform
  // out in the void beside the main island (rebuilt every trip); from the End you go home.
  const ensureChunk = (x, z) => { if (!world.chunk(x >> 4, z >> 4)) world.generateChunk(x >> 4, z >> 4); };
  function enterEnd() {
    switchDim('end');
    prepareArea(100, 0);
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      world.set(100 + dx, 48, dz, B.OBSIDIAN);
      for (let y = 49; y <= 51; y++) world.set(100 + dx, y, dz, B.AIR);
    }
    player.x = 100.5; player.y = 49.01; player.z = 0.5; player.yaw = Math.PI / 2; player.pitch = 0;
    player.vx = player.vy = player.vz = 0; player.fallPeak = player.y; player.gliding = false;
    lastX = player.x; lastZ = player.z; gateCool = 2;
    setupEnd();
    CC.sound('teleport'); award('end'); hudDirty = true;
    save();
  }
  // The first visit sets out the crystals and wakes the Wyrm.
  function setupEnd() {
    const gen = world.gen;
    if (!endState.crystals) {
      for (const p of gen.pillars) ents.addMob('vcrystal', p.x + 0.5, p.h + 2, p.z + 0.5);
      endState.crystals = true;
    }
    if (!endState.killed && !ents.mobs.some(m => m.type === 'wyrm' && !m.dead)) ents.addMob('wyrm', 0, gen.fountainY + 30, 40);
  }
  function leaveEnd() {
    switchDim('overworld');
    prepareArea(spawn.x, spawn.z);
    if (spawn.bed && CC.BASE[world.get(spawn.bed[0], spawn.bed[1], spawn.bed[2])] !== B.BED) { spawn = worldSpawn; toast('Your bed is gone'); }
    player.x = spawn.x; player.y = spawn.y; player.z = spawn.z;
    if (CC.bodyHits(world, player.x, player.y, player.z, 0.3, 1.8)) player.y = world.surface(Math.floor(player.x), Math.floor(player.z)) + 1.01;
    player.vx = player.vy = player.vz = 0; player.fallPeak = player.y; player.gliding = false;
    lastX = player.x; lastZ = player.z;
    CC.sound('teleport'); hudDirty = true;
    save();
    if (endState.killed && !endState.credits) { endState.credits = true; showCredits(); }   // the first time home after beating the Wyrm
  }
  // The closing words and credits roll once; any key or click skips them.
  function showCredits() {
    const roll = $('credits-roll');
    roll.style.animation = 'none'; void roll.offsetHeight; roll.style.animation = '';
    setState('credits'); unlock();
  }
  function endCredits() { if (state === 'credits') resume(); }
  // Twelve frames, each with an eye, in a ring around a 3x3 hole: the hole becomes a Void Portal.
  function checkVoidPortal(x, y, z) {
    const eye = (px, pz) => { const id = world.get(px, y, pz); return id >= B.VOID_FRAME_EYE && id < B.VOID_FRAME_EYE + 4; };
    for (let cx = x - 4; cx <= x + 4; cx++) for (let cz = z - 4; cz <= z + 4; cz++) {
      let ok = true;
      for (let t = -1; t <= 1 && ok; t++) ok = eye(cx + t, cz - 2) && eye(cx + t, cz + 2) && eye(cx - 2, cz + t) && eye(cx + 2, cz + t);
      if (!ok) continue;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) world.set(cx + dx, y, cz + dz, B.VOID_PORTAL);
      CC.sound('boom', 0.6); ents.particles('spark', cx + 0.5, y + 1, cz + 0.5, 30, 2);
      toast('The way to the End is open');
      return true;
    }
    return false;
  }
  // A thrown pearl landed: you go with it (and take a little damage). Through a gateway, it takes you along.
  function pearlLand(x, y, z, hit, gate) {
    if (state === 'dead' || !player) return;
    if (gate) { gatewayTravel(Math.floor(x), Math.floor(y), Math.floor(z), true); return; }
    // Land on the face the pearl hit; if that would put you inside something (a low ceiling,
    // a wall's edge), try a little higher or lower, then the last open spot along its flight.
    let tx = x, ty = y - 0.9, tz = z;
    if (hit) { tx = hit.x + 0.5 + hit.nx * 0.8; ty = hit.y + (hit.ny === 1 ? 1 : hit.ny === -1 ? -1.82 : 0); tz = hit.z + 0.5 + hit.nz * 0.8; }
    const free = (a, b, c) => !CC.bodyHits(world, a, b, c, 0.3, 1.8);
    if (!free(tx, ty, tz)) {
      const steps = [];
      for (let d = 0.25; d <= 2.5; d += 0.25) steps.push(-d, d);    // nearest first, a little lower before a little higher
      const tries = steps.map(d => [tx, ty + d, tz]).concat(steps.map(d => [x, y - 0.9 + d, z]));
      const ok = tries.find(([a, b, c]) => free(a, b, c));
      if (ok) [tx, ty, tz] = ok; else { tx = x; ty = y - 0.9; tz = z; }
    }
    ents.particles('spark', player.x, player.y + 1, player.z, 14, 1);
    riding = null;
    player.x = tx; player.y = ty + 0.01; player.z = tz; player.vx = player.vy = player.vz = 0; player.fallPeak = player.y; player.gliding = false;
    lastX = player.x; lastZ = player.z;
    ents.particles('spark', tx, ty + 1, tz, 14, 1);
    CC.sound('teleport');
    hurtPlayer(5, 'fall');
    if (Math.random() < 0.05 && settings.difficulty !== 'peaceful') ents.addMob('stonemite', tx, ty + 0.01, tz);
  }
  // Gateways: the first trip through one finds an outer island along the same line, 1000-odd
  // blocks out, and builds a gateway back. After that the two are linked.
  function gatewayTravel(gx, gy, gz, byPearl) {
    if (dim !== 'end' || gateCool > 0) return;
    let link = endState.links.find(l => l[0] === gx && l[1] === gy && l[2] === gz);
    if (!link) {
      const main = Math.hypot(gx, gz) < 300, a = Math.atan2(gz, gx);
      if (main) {
        let tx = 0, tz = 0, found = false;
        for (let d = 1000; d < 1800 && !found; d += 8) { tx = Math.round(Math.cos(a) * d); tz = Math.round(Math.sin(a) * d); found = world.gen.island(tx, tz).v > 0.5; }
        prepareArea(tx, tz);
        let top = world.surface(tx, tz);
        if (!found || top < 20) {                                 // nothing out there: make a little island
          for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) if (dx * dx + dz * dz <= 10) world.set(tx + dx, 60, tz + dz, B.VOID_STONE);
          top = 60;
        }
        const rx = tx, ry = top + 2, rz = tz;                      // the gateway back, on a bedrock post
        world.set(rx, ry - 1, rz, B.BEDROCK); world.set(rx, ry, rz, B.GATEWAY); world.set(rx, ry + 1, rz, B.BEDROCK);
        const back = [Math.round(Math.cos(a) * 80), 0, Math.round(Math.sin(a) * 80)];
        link = [gx, gy, gz, tx + 0.5 + Math.cos(a) * 3, top + 1.01, tz + 0.5 + Math.sin(a) * 3];
        endState.links.push(link, [rx, ry, rz].concat(back));
      } else link = [gx, gy, gz, Math.round(Math.cos(a) * 80), 0, Math.round(Math.sin(a) * 80)];
    }
    let [, , , x, y, z] = link;
    prepareArea(x, z);
    if (!y) {                                                     // back to the main island: land on its ground
      let r = Math.hypot(x, z);
      const a = Math.atan2(z, x);
      for (; r > 20; r -= 4) { const sx = Math.round(Math.cos(a) * r), sz = Math.round(Math.sin(a) * r); ensureChunk(sx, sz); const s = world.surface(sx, sz); if (s > 20) { x = sx + 0.5; z = sz + 0.5; y = s + 1.01; break; } }
      if (!y) y = world.gen.fountainY + 2;
    }
    ents.particles('spark', player.x, player.y + 1, player.z, 20, 1.4);
    player.x = x; player.y = y; player.z = z; player.vx = player.vy = player.vz = 0; player.fallPeak = player.y; player.gliding = false;
    lastX = player.x; lastZ = player.z; gateCool = 3;
    CC.sound('teleport'); hudDirty = true;
  }
  // The Wyrm is dead: the fountain fills with a portal home, the egg appears on its spire
  // (the first time only), and a gateway opens out toward the far islands.
  function wyrmDefeated(m) {
    const fy = world.gen.fountainY, first = !endState.killed;
    endState.killed++;
    for (const [x, z] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) ensureChunk(x, z);
    ents.addXp(0, fy + 4, 0, first ? 1200 : 300);
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (dx * dx + dz * dz <= 6 && (dx || dz)) world.set(dx, fy + 1, dz, B.VOID_PORTAL);
    if (first) world.set(0, fy + 5, 0, B.WYRM_EGG);
    if (endState.gateways < 20) {
      const a = endState.gateways * Math.PI * 2 / 20 + 0.3, gx = Math.round(Math.cos(a) * 96), gz = Math.round(Math.sin(a) * 96), gy = fy + 12;
      ensureChunk(gx, gz);
      world.set(gx, gy - 1, gz, B.BEDROCK); world.set(gx, gy, gz, B.GATEWAY); world.set(gx, gy + 1, gz, B.BEDROCK);
      endState.gateways++;
    }
    ents.particles('spark', m.x, m.y + 2, m.z, 60, 6);
    CC.sound('boom');
    award('wyrm');
    toast('The Void Dragon has fallen. The way home is open.');
    save();
  }
  // Four crystals on the rim of the exit portal call the Wyrm back.
  const RIM = [[3, 0], [-3, 0], [0, 3], [0, -3]];
  function checkRespawn() {
    if (!endState.killed || ritual || ents.mobs.some(m => m.type === 'wyrm' && !m.dead)) return;
    const fy = world.gen.fountainY;
    const on = RIM.map(([x, z]) => ents.mobs.find(c => c.type === 'vcrystal' && !c.dead && Math.abs(c.x - x - 0.5) < 1.2 && Math.abs(c.z - z - 0.5) < 1.2 && Math.abs(c.y - fy - 2) < 1.5));
    if (on.some(c => !c)) return;
    ritual = { crystals: on, t: 8 };
    toast('The crystals are calling something back...');
  }
  function tickRitual(dt) {
    const fy = world.gen.fountainY, mid = { x: 0, y: fy + 3, z: 0, dead: 0 };
    if (ritual.crystals.some(c => c.dead || !ents.mobs.includes(c))) { ritual = null; return; }
    for (const c of ritual.crystals) { c.beamTo = mid; c.beamT = 0.5; }
    if (Math.random() < dt * 6) ents.particles('spark', 0.5, fy + 4 + Math.random() * 6, 0.5, 3, 1.5);
    if ((ritual.t -= dt) > 0) return;
    ents.mobs = ents.mobs.filter(m => !ritual.crystals.includes(m));
    for (const c of ritual.crystals) ents.particles('spark', c.x, c.y + 1, c.z, 20, 2);
    ritual = null;
    // the pillars are rebuilt and get fresh crystals, the portal closes, and the Wyrm returns
    for (const p of world.gen.pillars) {
      for (let dz = -p.rad - 2; dz <= p.rad + 2; dz += 4) for (let dx = -p.rad - 2; dx <= p.rad + 2; dx += 4) ensureChunk(p.x + dx, p.z + dz);
      CC.buildEndPillar(p, (x, y, z, id) => { if (world.get(x, y, z) !== id) world.set(x, y, z, id); return 0; });
      if (!ents.mobs.some(c => c.type === 'vcrystal' && Math.abs(c.x - p.x - 0.5) < 1 && Math.abs(c.z - p.z - 0.5) < 1)) ents.addMob('vcrystal', p.x + 0.5, p.h + 2, p.z + 0.5);
    }
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (world.get(dx, fy + 1, dz) === B.VOID_PORTAL) world.set(dx, fy + 1, dz, B.AIR);
    ents.addMob('wyrm', 0, fy + 8, 0);
    CC.sound('roar'); CC.sound('boom', 0.8);
  }
  // The Wyrm ploughs through blocks, except the End's own sturdy ones.
  const WYRM_PROOF = new Set([B.VOID_STONE, B.OBSIDIAN, B.BEDROCK, B.IRON_BARS, B.VOID_PORTAL, B.GATEWAY, B.FIRE, B.WYRM_EGG, B.WALL_TORCH, B.WALL_TORCH + 1, B.WALL_TORCH + 2, B.WALL_TORCH + 3]);
  function wyrmSmash(m) {
    let n = 0;
    for (let y = Math.floor(m.y); y <= Math.floor(m.y + 3); y++) for (let z = Math.floor(m.z - 3); z <= Math.floor(m.z + 3); z++) for (let x = Math.floor(m.x - 3); x <= Math.floor(m.x + 3); x++) {
      const id = world.get(x, y, z);
      if (!id || WYRM_PROOF.has(id) || CC.FLUID[id] || CC.HARD[id] === Infinity || n > 80) continue;
      world.set(x, y, z, B.AIR); n++;
      if (n % 6 === 1) ents.particles(CC.TEXF[id * 6 + 2], x + 0.5, y + 0.5, z + 0.5, 3, 1.5);
    }
    if (n) CC.sound('dig', 0.7);
  }
  // A Voidwalker you look in the eye comes for you.
  function stareCheck() {
    if (mode !== 'survival' || state !== 'playing') return;
    const f = player.forward(), ex = player.x, ey = player.y + player.eye, ez = player.z;
    for (const m of ents.mobs) {
      if (m.type !== 'voidwalker' || m.dead || m.revenge) continue;
      const dx = m.x - ex, dy = m.y + 2.6 - ey, dz = m.z - ez, d = Math.hypot(dx, dy, dz);
      if (d > 64 || d < 0.5) continue;
      if ((dx * f[0] + dy * f[1] + dz * f[2]) / d > 1 - 0.025 / d && CC.sees(world, ex, ey, ez, m.x, m.y + 2.6, m.z)) {
        m.revenge = player; m.aggro = true;
        CC.sound('scream', Math.max(0.3, 1 - d / 64));
      }
    }
  }
  const canGlide = () => { const e = inv.armor[1]; return !!e && e.id === I.ELYTRA && (e.dmg || 0) < CC.durOf(I.ELYTRA) - 1; };

  // ------------------------------------------------------------ spawners ---
  // A spawner wakes when you come within 16 blocks and every 10-40 seconds summons
  // two to four Cinders nearby (up to six around it at once).
  function tickSpawners(dt) {
    for (const [key, s] of world.spawners) {
      const [x, y, z] = s;
      if (!world.chunk(x >> 4, z >> 4)) continue;
      if (world.get(x, y, z) !== B.SPAWNER) { world.spawners.delete(key); continue; }
      if (Math.hypot(player.x - x, player.y - y, player.z - z) > 16) continue;
      if (Math.random() < dt * 2) ents.particles('spark', x + Math.random(), y + Math.random(), z + Math.random(), 1, 0.3);
      if (s.wait === undefined) s.wait = 2 + Math.random() * 4;
      if ((s.wait -= dt) > 0) continue;
      s.wait = 10 + Math.random() * 30;
      if (!settings || settings.difficulty === 'peaceful') continue;
      const type = world.spawnerTypes.get(key) || (dim === 'nether' ? 'cinder' : ['shambler', 'shambler', 'archer', 'spider'][Math.floor(CC.hash2(x, z, y) * 4)]);
      const near = ents.mobs.filter(m => m.type === type && !m.dead && Math.hypot(m.x - x, m.z - z) < 9).length;
      for (let n = 2 + Math.floor(Math.random() * 3), k = 0; n > 0 && k < 20 && near + (4 - n) < 6; k++) {
        const sx = x + Math.floor(Math.random() * 9) - 4, sy = y + Math.floor(Math.random() * 3) - 1, sz = z + Math.floor(Math.random() * 9) - 4;
        if (CC.SOLID[world.get(sx, sy, sz)] || CC.SOLID[world.get(sx, sy + 1, sz)]) continue;
        ents.addMob(type, sx + 0.5, sy + 0.1, sz + 0.5);
        ents.particles('smoke', sx + 0.5, sy + 1, sz + 0.5, 6, 0.8);
        n--;
      }
    }
  }

  // Settlers (and a guard) move into a village the first time you come near it.
  // Their stock refills each morning; sheared sheep regrow their wool.
  let lastTime = 0;
  function tickVillages(dt) {
    if (dim !== 'overworld') return;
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
    ents.addXp(m.x, m.y + 1, m.z, 3 + Math.floor(Math.random() * 4));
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
    if (riding && (riding.dead || !ents.mobs.includes(riding))) riding = null;
    let damage = 0;
    if (riding) {
      riding.input = { fwd: keys[K.forward] || keys.ArrowUp, back: keys[K.back] || keys.ArrowDown, left: keys[K.left] || keys.ArrowLeft, right: keys[K.right] || keys.ArrowRight };
      player.yaw += riding.turned || 0; riding.turned = 0;
      player.x = riding.x; player.z = riding.z; player.y = riding.y - 0.3;
      player.vx = riding.vx; player.vz = riding.vz; player.vy = 0;
      player.onGround = true; player.fallPeak = player.y; player.inWater = false; player.headInWater = false;
      if (keys[K.sneak]) {                                        // hop out beside the boat
        const b = riding; riding = null;
        player.y = b.y + 0.6;
        for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) {
          if (!CC.bodyHits(world, b.x + dx, b.y + 0.6, b.z + dz, 0.3, 1.8)) { player.x = b.x + dx; player.z = b.z + dz; break; }
        }
      }
    } else damage = player.update(dt, {
      fwd: keys[K.forward] || keys.ArrowUp, back: keys[K.back] || keys.ArrowDown,
      left: keys[K.left] || keys.ArrowLeft, right: keys[K.right] || keys.ArrowRight,
      jump: keys[K.jump], sneak: keys[K.sneak], sprint: sprintHeld || keys[K.sprint],
      canSprint: mode === 'creative' || player.food > 6, slow: eating > 0 || drawing > 0 || blocking,
      glideStart: keys[K.jump] && !prevJump, canGlide: canGlide(), levitate, boost: boostT,
    });
    prevJump = !!keys[K.jump];
    if (mode === 'survival' && player.flying) player.flying = false;
    if (!riding && (player.inWater || player.inLava) && !player.flying) {      // running water (or lava) carries you along
      const c = currentAt(world, player.x, player.y + 0.4, player.z);
      if (c) { const k = c[2] === 1 ? 14 : 3; player.vx += c[0] * k * dt; player.vz += c[1] * k * dt; }
    }
    if (damage && !(player.crash && invuln > 0)) hurtPlayer(damage, player.crash ? 'kinetic' : 'fall');   // a crash can't hurt you again straight away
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

    // Wings, rockets and floating
    pearlCD -= dt; gateCool -= dt;
    if (boostT > 0) boostT -= dt;
    if (levitate > 0) { levitate -= dt; if (Math.random() < dt * 8) ents.particles('spark', player.x, player.y + 0.4, player.z, 1, 0.4); }
    if (player.gliding) {
      award('glide');
      if (mode === 'survival' && (glideT += dt) >= 1) {
        glideT -= 1;
        const e = inv.armor[1];
        if (e && e.id === I.ELYTRA && !(CC.enchLevel(e, 'unbreaking') && Math.random() > 1 / (CC.enchLevel(e, 'unbreaking') + 1))) {
          e.dmg = (e.dmg || 0) + 1;
          if (e.dmg >= CC.durOf(I.ELYTRA) - 1) toast('Your Elytra is worn out');
        }
        hudDirty = true;
      }
    }
    // Void portals and gateways take you the moment you touch them.
    {
      const bx = Math.floor(player.x), bz = Math.floor(player.z), fy = Math.floor(player.y + 0.1), hy = Math.floor(player.y + 1.4);
      const fid = world.get(bx, fy, bz), hid = world.get(bx, hy, bz);
      if (fid === B.VOID_PORTAL || hid === B.VOID_PORTAL) { if (dim === 'end') leaveEnd(); else enterEnd(); return; }
      // A gateway sits between bedrock caps, so touching it from any side is enough.
      if (dim === 'end' && gateCool <= 0) {
        for (let gy = Math.floor(player.y - 0.15); gy <= Math.floor(player.y + 1.95); gy++)
          for (let gz = Math.floor(player.z - 0.45); gz <= Math.floor(player.z + 0.45); gz++)
            for (let gx = Math.floor(player.x - 0.45); gx <= Math.floor(player.x + 0.45); gx++)
              if (world.get(gx, gy, gz) === B.GATEWAY) { gatewayTravel(gx, gy, gz); return; }
      }
    }
    ents.update(ectx, dt, settings.dist * 16);
    // Creatures a structure was built with join the world when you come near.
    for (let i = world.spawnQueue.length - 1; i >= 0; i--) {
      const [type, x, y, z, k] = world.spawnQueue[i];
      if (Math.hypot(x - player.x, z - player.z) > 56) continue;
      world.spawnQueue.splice(i, 1); world.queued.delete(k);
      if (world.spawned.has(k)) continue;
      world.spawned.add(k);
      ents.addMob(type, x, y, z);
    }
    if (dim === 'end' && ritual) tickRitual(dt);
    if ((stareT -= dt) <= 0) { stareT = 0.15; stareCheck(); }
    if ((endTimer += dt) >= 1) {
      endTimer = 0;
      if (dim === 'overworld' && CC.Strongholds.inside(world.gen, Math.floor(player.x), Math.floor(player.y), Math.floor(player.z))) award('eye');
      if (dim === 'end' && CC.EndCities.near(world.gen, player.x, player.z, 40).length) award('city');
    }
    if (decayQ.length) tickDecay();
    charge += dt;
    // Sleeping: the screen fades, then it's morning.
    if (sleeping > 0) {
      sleeping -= dt;
      if (sleeping <= 0) { time = 0.01; restock(); award('sleep'); toast('Good morning'); stats.night = false; }
      return;
    }
    if ((furnaceTimer += dt) >= 0.1) { tickFurnaces(furnaceTimer); furnaceTimer = 0; }
    if ((cropTimer += dt) >= 1) { tickCrops(cropTimer); cropTimer = 0; }
    if ((fireTimer += dt) >= 0.25) { tickFire(fireTimer); fireTimer = 0; }
    if ((spawnerTimer += dt) >= 0.5) { tickSpawners(spawnerTimer); spawnerTimer = 0; }
    // Standing in a portal: after 4 seconds (instantly in Creative) you're pulled through.
    // After arriving you have to step out once before the portal will take you back.
    if (!player.inPortal) portalCool = 0;
    if (player.inPortal && !portalCool) {
      portalTime += dt;
      if (portalTime >= (mode === 'creative' ? 0.3 : 4)) { travel(); return; }
    } else portalTime = Math.max(0, portalTime - dt * 2);
    if (dim === 'nether' && CC.Fortresses.inside(world.gen, player.x, player.y, player.z)) award('fortress');
    if ((villageTimer += dt) >= 2) { tickVillages(villageTimer); villageTimer = 0; }
    lastFoeT -= dt;
    if (tradingWith && state !== 'inventory') { tradingWith.trading = false; tradingWith = null; }
    for (const m of ents.mobs) if (m.angry > 0) m.angry -= dt;
    if (state === 'inventory') ui.tick();
    if ((waterTimer += dt) > 0.2) { waterTimer = 0; if (fluidQ.size) tickWater(); }
    if ((saveTimer += dt) > 15) { saveTimer = 0; save(); }
    if ((heldTimer += dt) > 0.1) {
      heldTimer = 0; drawHeld();
      const boss = ents.mobs.find(m => m.def.boss && !m.dead && Math.hypot(m.x - player.x, m.z - player.z) < (dim === 'end' ? 300 : 80));
      $('bossbar').classList.toggle('hidden', !boss);
      if (boss) { $('boss-name').textContent = boss.def.name; $('boss-fill').style.width = (boss.hp / boss.def.hp * 100).toFixed(1) + '%'; $('bossbar').classList.toggle('armored', !!boss.armored); }
    }
    if (dim === 'nether') {
      if (Math.random() < dt * 6) ents.particles('ash', player.x + (Math.random() - 0.5) * 16, player.y + 2 + Math.random() * 6, player.z + (Math.random() - 0.5) * 16, 1, 0.05, 1.2);
      if ((ambientT -= dt) <= 0) {
        ambientT = 2;
        if (Math.random() < 0.08) CC.sound('moan', 0.25);
        for (let k = 0; k < 6; k++) {
          const lx = Math.floor(player.x + (Math.random() - 0.5) * 16), ly = Math.floor(player.y + (Math.random() - 0.5) * 8), lz = Math.floor(player.z + (Math.random() - 0.5) * 16);
          if (CC.FLUID[world.get(lx, ly, lz)] === 2 && world.get(lx, ly + 1, lz) === B.AIR) { CC.sound('lavapop', 0.5); ents.particles('spark', lx + 0.5, ly + 1, lz + 0.5, 2, 0.6); break; }
        }
      }
    }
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
    const reach = mode === 'creative' ? 5 : 4.5;                 // how far you can reach blocks
    target = CC.raycast(world, ex, ey, ez, f[0], f[1], f[2], reach);
    const hit = ents.raycast(ex, ey, ez, f[0], f[1], f[2], mode === 'creative' ? 5 : 3);
    targetMob = hit && (!target || hit.t < target.t) ? hit.mob : null;
    if (targetMob) target = null;

    clickCooldown -= dt;
    if (attackQueued) {
      for (const o of ents.others) {                             // a Shellkin's bullet can be knocked out of the air
        if (!o.bullet) continue;
        const rx = o.x - ex, ry = o.y - ey, rz = o.z - ez, along = rx * f[0] + ry * f[1] + rz * f[2];
        if (along < 0 || along > 4 || Math.hypot(rx - f[0] * along, ry - f[1] * along, rz - f[2] * along) > 0.9) continue;
        o.gone = true; CC.sound('hit'); swing = 1;
      }
      for (const a of ents.arrows) {
        if (!a.blast || a.deflected) continue;
        const rx = a.x - ex, ry = a.y - ey, rz = a.z - ez, along = rx * f[0] + ry * f[1] + rz * f[2];
        if (along < 0 || along > 4.5 || Math.hypot(rx - f[0] * along, ry - f[1] * along, rz - f[2] * along) > 1.2) continue;
        const v = Math.hypot(a.vx, a.vy, a.vz) * 1.3;
        a.vx = f[0] * v; a.vy = f[1] * v; a.vz = f[2] * v; a.shooter = player; a.deflected = true;
        CC.sound('hit'); swing = 1;
      }
    }
    if (attackQueued) {                            // every swing, hit or miss, restarts the recharge
      attackQueued = false;
      const c = Math.min(1, charge * attackSpeed());
      charge = 0;
      if (targetMob) attack(targetMob, c);
      else if (!target) swing = 1;
    }
    if (mouseL && target) {
      const s = held();
      if (mode === 'creative') {
        const sw = s && CC.toolOf(s.id);
        if (clickCooldown <= 0 && !(sw && sw.kind === 'sword')) { breakBlock(target); clickCooldown = 0.2; }   // swords don't break blocks in Creative
      } else {
        const key = target.x + ',' + target.y + ',' + target.z;
        if (key !== breakKey) { breakKey = key; breakProgress = 0; }
        let bt = CC.breakTime(target.id, s ? s.id : 0, CC.enchLevel(s, 'efficiency'));
        if (player.headInWater) bt *= 5;             // mining is 5x slower underwater...
        if (!player.onGround) bt *= 5;               // ...and 5x slower when you're not standing on something
        if (bt !== Infinity && clickCooldown <= 0) {
          breakProgress += bt > 0 ? dt / bt : 1;
          if ((digTimer -= dt) <= 0) {
            CC.sound('step', 0.7); digTimer = 0.22;
            ents.particles(CC.TEXF[target.id * 6 + 2], target.x + 0.5 + target.nx * 0.55, target.y + 0.5 + target.ny * 0.55, target.z + 0.5 + target.nz * 0.55, 2, 1, 1.6);
          }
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
    blocking = !!(mouseR && s && s.id === I.SHIELD);
    blockT = blocking ? blockT + dt : 0;
    if (mouseR && clickCooldown <= 0 && s && !blocking && !bow && useItem(s)) { clickCooldown = 0.3; mouseR = false; return; }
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
    if (dim === 'nether') {                                       // red haze, no sky, and a little ambient light
      Object.assign(env, {
        noSky: true, clouds: false, night: 0, spec: 0, skyTop: [0.24, 0.05, 0.04], fog: [0.2, 0.03, 0.02], glow: [0, 0, 0],
        skyColor: [0, 0, 0], minLight: 0.2 + settings.brightness * 0.002, fogNear: Math.min(fogFar, 96) * 0.3, fogFar: Math.min(fogFar, 96),
      });
    }
    if (dim === 'end') {                                          // a dark violet void: no sun, no day or night
      Object.assign(env, {
        noSky: true, endSky: true, clouds: false, night: 0, day: 0.8, spec: 0.15, skyTop: [0.05, 0.03, 0.08], fog: [0.09, 0.06, 0.12], glow: [0, 0, 0],
        sun: [0.35, 0.88, 0.3], skyColor: [0.62, 0.56, 0.74], minLight: 0.2 + settings.brightness * 0.002,
        fogNear: Math.min(fogFar, 200) * 0.45, fogFar: Math.min(fogFar, 200),
      });
    }
    if (underwater) {
      env.fog = [0.05 * day, 0.2 * day, 0.45 * day];
      env.fogNear = 0; env.fogFar = 28;
    }
    renderer.render(world, cam, env, highlight, crack, hand, scene);
  }

  // The performance part of the F3 screen. "Game code" is time our JavaScript spends per
  // frame; whatever is left of the frame is the browser and graphics card drawing it.
  function profilerText() {
    const s = prof.show;
    if (!s) return '';
    const code = s.step + s.terrain + s.draw, target = 1000 / 60;
    const verdict = s.frame < target * 1.15 ? 'smooth' : code > s.frame * 0.6 ? 'limited by game code' : 'limited by graphics (try a lower render distance or render scale)';
    return '\n\n-- Performance --\n' +
      'Frame: ' + s.frame.toFixed(1) + ' ms   worst in 3s: ' + s.worst.toFixed(0) + ' ms   (' + verdict + ')\n' +
      'Game code: ' + code.toFixed(1) + ' ms  =  update ' + s.step.toFixed(1) + ' + terrain ' + s.terrain.toFixed(1) + ' + draw ' + s.draw.toFixed(1) + '\n' +
      'Draw calls: ' + renderer.calls + '   Faces: ' + Math.round(renderer.quads / 1000) + 'k   Chunks rebuilt/s: ' + s.built.toFixed(0) + '\n' +
      'Resolution: ' + Math.round(renderer.scale * 100) + '%' + (autoScale < 1 ? ' (lowered automatically)' : '') + '   Draw records: ' + ents.out.length;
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
      'Seed: ' + seedText + profilerText() +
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
      world.update(menuCam.x, menuCam.z, dist, CC.mesher, renderer, submenu ? 3 : 6);
      // Behind a menu the world is blurred, so draw it at half resolution - but every frame, so it turns smoothly.
      const scale = settings.renderScale / 100 * autoScale * (submenu ? 0.5 : 1);
      if (renderer.scale !== scale) renderer.scale = scale;
      draw({ x: menuCam.x, y: menuCam.y, z: menuCam.z, yaw: menuCam.yaw, pitch: -0.2, fov: 72 }, 0.11, dist, false, null, -1);
      return;
    }
    const t0 = performance.now();
    if (state === 'playing' || state === 'inventory') step(dt);
    if (!player) return;
    // Paused (or dead, or reading achievements): the world stands still, so draw it once and then leave
    // the graphics card free for the menu. Terrain loading waits too.
    const live = state === 'playing' || state === 'inventory';
    if (!live && frozen) { if (hudDirty) drawHUD(); return; }
    frozen = !live;
    const wantScale = settings.renderScale / 100 * autoScale;
    if (renderer.scale !== wantScale) renderer.scale = wantScale;
    const t1 = performance.now();
    // Loading terrain gets less time per frame when the game is already struggling, so it never adds a stutter.
    world.update(player.x, player.z, settings.dist, CC.mesher, renderer, dt > 0.024 ? 3 : dt > 0.019 ? 5 : 7);
    const t2 = performance.now();
    if (hudDirty) drawHUD();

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
    $('fire').style.opacity = burning > 0 && mode === 'survival' ? 0.75 + Math.sin(seconds * 20) * 0.15 : 0;
    $('sleep').style.opacity = sleeping > 0 ? Math.min(1, (2 - sleeping) * 1.2) : 0;
    $('portal').style.opacity = Math.min(1, portalTime / 4 * 0.85 + (player.inPortal ? 0.15 : 0));
    const c = Math.min(1, charge * attackSpeed());
    $('charge').style.opacity = c < 1 && state === 'playing' ? 1 : 0;
    $('charge').firstChild.style.width = (c * 100) + '%';
    const crack = mode === 'survival' && breakProgress > 0 ? Math.floor(breakProgress * 5) : -1;
    const s = held();
    const hand = state !== 'dead' ? { id: s ? s.id : 0, swing, eat: eating, draw: drawing, block: blocking ? Math.min(1, blockT * 5) : 0, bob: Math.sin(bobPhase * 2) * 0.012 * bob, light: 0.45 + 0.55 * openSky } : null;
    const scene = ents.draws(cam, renderer, settings.dist * 16);
    draw(cam, time, settings.dist, player.headInWater, state === 'playing' ? target : null, crack, hand, scene);

    // Profiler: where the time in each frame goes (shown on the F3 screen).
    const t3 = performance.now();
    prof.step += t1 - t0; prof.terrain += t2 - t1; prof.draw += t3 - t2; prof.frame += dt * 1000; prof.n++;
    if (dt * 1000 > prof.worst) prof.worst = dt * 1000;

    frames++;
    if ((debugTimer += dt) >= 0.5) {
      fps = Math.round(frames / debugTimer);
      // Automatic resolution: if the frame rate stays low, draw at a lower resolution; raise it again when there's room.
      if (settings.autoRes && state === 'playing') {
        slowTime = fps < 42 ? slowTime + debugTimer : 0;
        fastTime = fps > 57 ? fastTime + debugTimer : 0;
        const s = prof.show, codeBound = !!s && s.step + s.terrain + s.draw > s.frame * 0.6;   // lower resolution only helps when graphics is the limit
        if (slowTime >= 2 && autoScale > 0.5 && !codeBound) { autoScale = Math.max(0.5, autoScale - 0.1); slowTime = 0; applySettings(); }
        else if (fastTime >= 8 && autoScale < 1) { autoScale = Math.min(1, autoScale + 0.1); fastTime = 0; applySettings(); }
      }
      const n = prof.n || 1;
      prof.show = { frame: prof.frame / n, worst: prof.worst, step: prof.step / n, terrain: prof.terrain / n, draw: prof.draw / n,
        built: (CC.mesher.built - prof.built) / debugTimer };
      prof.step = prof.terrain = prof.draw = prof.frame = prof.n = 0; prof.built = CC.mesher.built;
      if ((prof.hold = (prof.hold || 0) + 1) >= 6) { prof.hold = 0; prof.worst = 0; }      // 'worst frame' covers the last 3 seconds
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
    if (state === 'credits') { e.preventDefault(); endCredits(); return; }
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
  $('credits').onclick = endCredits;
  $('credits-roll').addEventListener('animationend', endCredits);
  $('btn-achievements').onclick = openAchievements;
  $('btn-quit').onclick = $('btn-quit2').onclick = quitToTitle;
  $('btn-respawn').onclick = () => {
    const p = player;
    if (dim !== 'overworld') { switchDim('overworld'); prepareArea(spawn.x, spawn.z); }
    if (spawn.bed && world.chunk(spawn.bed[0] >> 4, spawn.bed[2] >> 4) && CC.BASE[world.get(spawn.bed[0], spawn.bed[1], spawn.bed[2])] !== B.BED) {
      spawn = worldSpawn; toast('Your bed is gone');
    }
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
    get dim() { return dim; }, get dims() { return dims; }, get portals() { return portals; }, travel, lightPortal, placeFire,
    tick, openOptions, openAchievements, award, give, ui, setTime(t) { time = t; }, applySettings, get renderer() { return renderer; },
    get riding() { return riding; }, get maps() { return maps; }, get withered() { return withered; },
    get done() { return done; }, get stats() { return stats; }, get state() { return state; }, get world() { return world; },
    get player() { return player; }, get ents() { return ents; }, get tiles() { return tiles; }, get target() { return target; },
    get endState() { return endState; }, get ritual() { return ritual; }, get levitate() { return levitate; }, set levitate(v) { levitate = v; }, get boost() { return boostT; },
    enterEnd, leaveEnd, showCredits, endCredits, gatewayTravel, wyrmDefeated, checkVoidPortal, checkRespawn, eggHop, useItem, useOnBlock, interact, breakBlock, placeBlock, eat, stareCheck,
    get targetMob() { return targetMob; }, inv, settings, hurtPlayer, addXp, explode, save, get spawn() { return spawn; }, get decay() { return decayQ.length; },
  };
})();
