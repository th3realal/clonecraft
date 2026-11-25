'use strict';
// Inventory screens: the player inventory (2x2 crafting), crafting table (3x3),
// furnace, chest and the creative item picker.
//
// Slot clicks: left click picks up, places, merges or swaps a stack; right click
// picks up half a stack or places one item; shift-click moves a stack across;
// number keys swap the slot under the mouse with a hotbar slot; the drop key
// throws the item under the mouse. Clicking outside the panel throws the held stack.
(function () {
  const $ = id => document.getElementById(id);
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  const copy = s => s ? Object.assign({ id: s.id, count: s.count, dmg: s.dmg || 0 }, s.ench ? { ench: Object.assign({}, s.ench) } : {}, s.box ? { box: s.box.map(b => b && Object.assign({}, b)) } : {}) : null;
  const same = (a, b) => !!a && !!b && a.id === b.id && (a.dmg || 0) === (b.dmg || 0) && !a.ench && !b.ench && !a.box && !b.box;
  const max = s => CC.maxStack(s.id);

  // A slot is a little object with get()/set() plus rules about what it accepts.
  const arraySlot = (arr, i, o) => Object.assign({ get: () => arr[i], set: s => { arr[i] = s; }, accept: () => true }, o);

  CC.InventoryUI = class {
    // ctx: { inv: {slots, sel}, mode() -> 'creative'|'survival', drop(stack), changed(), sound(name), crafted(id) }
    constructor(ctx) {
      this.ctx = ctx;
      this.panel = $('inv-panel'); this.cursorEl = $('cursor-item'); this.tip = $('tooltip');
      this.cursor = null;        // the stack being carried by the mouse
      this.kind = null;          // open screen: player | table | furnace | chest | creative
      this.tile = null;          // furnace/chest data
      this.grid = []; this.gw = 2;
      this.views = [];           // [{ slot, el }] for every slot on screen
      this.hover = null;
      this.tab = 'Building'; this.query = '';
      this.mx = 0; this.my = 0;
      document.addEventListener('mousemove', e => {
        this.mx = e.clientX; this.my = e.clientY;
        if (this.kind) this.place();
      });
      $('inventory').addEventListener('mousedown', e => {
        if (this.kind && this.cursor && !e.target.closest('.panel')) this.throwCursor(e.button === 2);
      });
    }

    isOpen() { return !!this.kind; }

    open(kind, tile) {
      this.kind = kind; this.tile = tile || null;
      this.gw = kind === 'table' ? 3 : 2;
      this.grid = new Array(kind === 'trade' ? 2 : kind === 'enchant' ? 1 : this.gw * this.gw).fill(null);
      this.sel = 0;
      this.build();
    }

    // Put crafting leftovers and the carried stack back in the inventory.
    close() {
      if (!this.kind) return;
      for (const s of this.grid) if (s) this.giveBack(s);
      if (this.cursor) this.giveBack(this.cursor);
      this.grid = []; this.cursor = null; this.kind = null; this.tile = null;
      this.tip.classList.add('hidden');
      this.place();
      this.ctx.changed();
    }
    giveBack(s) {
      const left = this.insert(copy(s), this.playerSlots(true));
      if (left) this.ctx.drop(left);
    }
    throwCursor(one) {
      if (one) {
        this.ctx.drop(Object.assign(copy(this.cursor), { count: 1 }));
        if (!--this.cursor.count) this.cursor = null;
      } else { this.ctx.drop(this.cursor); this.cursor = null; }
      this.refresh();
    }

    // ----------------------------------------------------------- slots ---
    playerSlots(hotbarFirst) {
      const slots = this.ctx.inv.slots, out = [];
      const order = hotbarFirst ? [...Array(9).keys(), ...Array.from({ length: 27 }, (_, i) => i + 9)] : Array.from({ length: 36 }, (_, i) => i);
      for (const i of order) out.push(arraySlot(slots, i, { group: 'player', index: i }));
      return out;
    }
    // Put a stack into a list of slots: merge with matching stacks first, then fill empty ones.
    insert(stack, slots) {
      for (const sl of slots) {
        const s = sl.get();
        if (stack && same(s, stack) && s.count < max(s) && sl.accept(stack)) {
          const k = Math.min(stack.count, max(s) - s.count);
          s.count += k; stack.count -= k;
          if (!stack.count) stack = null;
        }
      }
      for (const sl of slots) {
        if (stack && !sl.get() && sl.accept(stack) && !sl.output) {
          const k = Math.min(stack.count, max(stack));
          sl.set(Object.assign(copy(stack), { count: k }));
          stack.count -= k;
          if (!stack.count) stack = null;
        }
      }
      return stack;
    }
    room(stack, slots) {
      let n = 0;
      for (const sl of slots) { const s = sl.get(); n += !s ? max(stack) : same(s, stack) ? max(s) - s.count : 0; }
      return n;
    }

    click(slot, button, shift) {
      const c = this.cursor;
      if (slot.creative) {
        const id = slot.get().id;
        if (c) this.cursor = null;                                       // drop it back into the picker = delete
        else if (shift) this.insert({ id, count: CC.maxStack(id), dmg: 0 }, this.playerSlots(true));
        else this.cursor = { id, count: button === 2 ? 1 : CC.maxStack(id), dmg: 0 };
      } else if (slot.trash) {
        if (c) this.cursor = null;
        else if (shift) this.ctx.inv.slots.fill(null);
      } else if (slot.result) {
        this.takeResult(shift);
      } else if (shift) {
        this.quickMove(slot);
      } else if (slot.output) {
        const s = slot.get();
        if (s && (!c || (same(s, c) && c.count + s.count <= max(c)))) {
          if (c) c.count += s.count; else this.cursor = s;
          slot.set(null);
          this.ctx.crafted(s.id);
        }
      } else {
        const s = slot.get();
        if (button === 2) {
          if (!c && s) {                                     // pick up half
            const half = Math.ceil(s.count / 2);
            this.cursor = Object.assign(copy(s), { count: half });
            s.count -= half;
            if (!s.count) slot.set(null);
          } else if (c && !s && slot.accept(c)) {            // place one
            slot.set(Object.assign(copy(c), { count: 1 })); c.count--;
          } else if (c && same(s, c) && s.count < max(s)) {
            s.count++; c.count--;
          } else if (c && s && slot.accept(c)) {
            slot.set(c); this.cursor = s;
          }
        } else {
          if (!c) { if (s) { this.cursor = s; slot.set(null); } }
          else if (!s) { if (slot.accept(c)) { slot.set(c); this.cursor = null; } }
          else if (same(s, c)) {
            const k = Math.min(c.count, max(s) - s.count);
            s.count += k; c.count -= k;
          } else if (slot.accept(c)) { slot.set(c); this.cursor = s; }
        }
        if (this.cursor && this.cursor.count <= 0) this.cursor = null;
      }
      this.ctx.sound('click');
      this.refresh();
    }

    quickMove(slot) {
      const s = slot.get();
      if (!s) return;
      let targets;
      const player = slot.group === 'player';
      const armor = CC.armorOf(s.id);
      if (player && armor && this.armorSlots && !this.armorSlots[armor.slot].get()) targets = [this.armorSlots[armor.slot]];   // shift-click armour to wear it
      else if (player && this.kind === 'chest') targets = this.chestSlots;
      else if (player && this.kind === 'enchant' && CC.enchantable(s)) targets = [this.enchSlot];
      else if (player && this.kind === 'furnace' && CC.SMELT[s.id] !== undefined) targets = [this.furnaceSlots[0]];
      else if (player && this.kind === 'furnace' && CC.FUEL[s.id]) targets = [this.furnaceSlots[1]];
      else if (player) targets = this.playerSlots().filter(t => (slot.index < 9) !== (t.index < 9));
      else targets = this.playerSlots(true);
      const left = this.insert(copy(s), targets);
      slot.set(left);
      if (slot.output && (!left || left.count < s.count)) this.ctx.crafted(s.id);
    }

    // ---------------------------------------------------------- trading ---
    // Which offer do the two payment slots currently pay for? The selected one is tried first.
    tradeMatch() {
      if (!this.tile) return null;
      const offers = this.tile.offers, order = [this.sel, ...offers.keys()];
      for (const i of order) {
        const o = offers[i];
        if (!o || o.uses >= o.max) continue;
        const have = id => this.grid.reduce((n, s) => n + (s && s.id === id ? s.count : 0), 0);
        if (o.cost.every(([id, n]) => have(id) >= n)) return o;
      }
      return null;
    }
    takeTrade(shift) {
      for (let n = 0; n < (shift ? 64 : 1); n++) {
        const o = this.tradeMatch();
        if (!o) break;
        const out = { id: o.out[0], count: o.out[1], dmg: 0 };
        if (shift) {
          const slots = this.playerSlots(true);
          if (this.room(out, slots) < out.count) break;
          this.insert(out, slots);
        } else if (!this.cursor) this.cursor = out;
        else if (same(this.cursor, out) && this.cursor.count + out.count <= max(out)) this.cursor.count += out.count;
        else break;
        for (const [id, need] of o.cost) {
          let left = need;
          for (let i = 0; i < this.grid.length && left; i++) {
            const g = this.grid[i];
            if (g && g.id === id) { const k = Math.min(left, g.count); g.count -= k; left -= k; if (!g.count) this.grid[i] = null; }
          }
        }
        o.uses++;
        const levelled = this.ctx.traded(this.tile, o);
        this.ctx.sound('pop');
        if (levelled) { this.build(); return; }
      }
      this.build();
    }
    // Clicking an offer fills the payment slots from your inventory.
    pickOffer(i) {
      this.sel = i;
      for (let k = 0; k < this.grid.length; k++) if (this.grid[k]) { this.giveBack(this.grid[k]); this.grid[k] = null; }
      const o = this.tile.offers[i], slots = this.ctx.inv.slots;
      o.cost.forEach(([id], k) => {
        let want = CC.maxStack(id);
        for (let j = 0; j < 36 && want; j++) {
          const s = slots[j];
          if (!s || s.id !== id) continue;
          const take = Math.min(want, s.count);
          if (this.grid[k]) this.grid[k].count += take; else this.grid[k] = { id, count: take, dmg: 0 };
          s.count -= take; want -= take;
          if (!s.count) slots[j] = null;
        }
      });
      this.build();
    }

    takeResult(shift) {
      if (this.kind === 'trade') return this.takeTrade(shift);
      for (let n = 0; n < (shift ? 64 : 1); n++) {
        const r = CC.matchRecipe(this.grid, this.gw);
        if (!r) break;
        const out = { id: r.out[0], count: r.out[1], dmg: 0 };
        if (shift) {
          const slots = this.playerSlots(true);
          if (this.room(out, slots) < out.count) break;
          this.insert(out, slots);
        } else if (!this.cursor) this.cursor = out;
        else if (same(this.cursor, out) && this.cursor.count + out.count <= max(out)) this.cursor.count += out.count;
        else break;
        for (let i = 0; i < this.grid.length; i++) {
          const g = this.grid[i];
          if (g && !--g.count) this.grid[i] = null;
        }
        this.ctx.crafted(out.id);
        this.ctx.sound('pop');
      }
    }

    // ----------------------------------------------------------- layout ---
    build() {
      const p = this.panel, k = this.kind;
      p.innerHTML = '';
      p.className = 'inv inv-' + k;
      this.armorSlots = null;
      this.views = [];
      const add = (parent, slot, cls) => {
        const e = el('div', 'slot' + (cls ? ' ' + cls : ''));
        e.onmousedown = ev => { ev.preventDefault(); ev.stopPropagation(); this.click(slot, ev.button, ev.shiftKey); };
        e.onmouseenter = () => { this.hover = slot; this.showTip(); };
        e.onmouseleave = () => { if (this.hover === slot) { this.hover = null; this.showTip(); } };
        e.oncontextmenu = ev => ev.preventDefault();
        parent.appendChild(e);
        this.views.push({ slot, el: e });
        return e;
      };
      const label = (text, parent) => (parent || p).appendChild(el('div', 'label', text));
      const playerRows = (withLabel) => {
        if (withLabel) label('Inventory');
        const main = p.appendChild(el('div', 'slots g9'));
        const ps = this.playerSlots();
        for (let i = 9; i < 36; i++) add(main, ps[i]);
        const bar = p.appendChild(el('div', 'slots g9 hotrow'));
        for (let i = 0; i < 9; i++) add(bar, ps[i]);
        return bar;
      };
      const craftArea = (parent) => {
        const wrap = parent.appendChild(el('div', 'craft'));
        const g = wrap.appendChild(el('div', 'slots g' + this.gw));
        for (let i = 0; i < this.grid.length; i++) add(g, arraySlot(this.grid, i, { group: 'grid' }));
        wrap.appendChild(el('div', 'arrow'));
        const grid = this.grid, gw = this.gw;
        add(wrap, { result: true, get: () => { const r = CC.matchRecipe(grid, gw); return r ? { id: r.out[0], count: r.out[1] } : null; } }, 'big');
      };

      if (k === 'creative') {
        const tabs = p.appendChild(el('div', 'ctabs'));
        const icons = { Building: CC.B.BRICK, Nature: CC.B.GRASS, Tools: 288, Armour: 345, Items: 263, Mobs: 320, Search: 272, Inventory: CC.B.CHEST };
        for (const name of Object.keys(icons)) {
          const b = tabs.appendChild(el('button', 'ctab' + (name === this.tab ? ' on' : '')));
          b.title = name;
          b.innerHTML = '<img alt="" src="' + CC.icon(icons[name]) + '">';
          b.onmousedown = ev => { ev.stopPropagation(); this.tab = name; this.build(); };
        }
        const head = p.appendChild(el('div', 'chead'));
        head.appendChild(el('div', 'label', this.tab === 'Search' ? 'Search Items' : this.tab));
        if (this.tab === 'Inventory') {
          playerRows(false);
        } else {
          if (this.tab === 'Search') {
            const q = head.appendChild(el('input', 'csearch'));
            q.type = 'text'; q.placeholder = 'Type to search'; q.value = this.query; q.spellcheck = false;
            q.oninput = () => { this.query = q.value; this.fillPicker(); };
            setTimeout(() => q.focus(), 0);
          }
          this.picker = p.appendChild(el('div', 'slots g9 picker'));
          this.fillPicker();
          const bar = p.appendChild(el('div', 'slots g9 hotrow'));
          const ps = this.playerSlots();
          for (let i = 0; i < 9; i++) add(bar, ps[i]);
        }
        const trashRow = p.appendChild(el('div', 'trash-row'));
        trashRow.appendChild(el('span', 'hint', 'Shift-click the bin to empty your inventory'));
        add(trashRow, { trash: true, get: () => null }, 'trash');
      } else {
        const top = p.appendChild(el('div', 'top'));
        if (k === 'player') {
          // Armour slots (helmet, chestplate, leggings, boots) beside the portrait.
          const worn = top.appendChild(el('div', 'slots armor'));
          this.armorSlots = [0, 1, 2, 3].map(i => arraySlot(this.ctx.inv.armor, i, { group: 'armor', accept: s => { const a = CC.armorOf(s.id); return !!a && a.slot === i; } }));
          this.armorSlots.forEach((s, i) => { add(worn, s).style.setProperty('--ghost', 'url(' + CC.icon(340 + i) + ')'); });
          const avatar = top.appendChild(el('div', 'avatar'));
          avatar.appendChild(this.avatarCanvas());
          const right = top.appendChild(el('div', 'col'));
          label('Crafting', right);
          craftArea(right);
        } else if (k === 'table') {
          const col = top.appendChild(el('div', 'col wide'));
          label('Crafting', col);
          craftArea(col);
        } else if (k === 'furnace') {
          const col = top.appendChild(el('div', 'col wide'));
          label('Furnace', col);
          const f = col.appendChild(el('div', 'furnace'));
          const t = this.tile;
          this.furnaceSlots = [
            arraySlot(t.slots, 0, { group: 'furnace' }),
            arraySlot(t.slots, 1, { group: 'furnace', accept: s => !!CC.FUEL[s.id] }),
            arraySlot(t.slots, 2, { group: 'furnace', output: true, accept: () => false }),
          ];
          const stack = f.appendChild(el('div', 'fstack'));
          add(stack, this.furnaceSlots[0]);
          this.flame = stack.appendChild(el('div', 'flame')).appendChild(el('div'));
          add(stack, this.furnaceSlots[1]);
          this.progress = f.appendChild(el('div', 'arrow')).appendChild(el('div'));
          add(f, this.furnaceSlots[2], 'big');
        } else if (k === 'trade') {
          const v = this.tile, wrap = top.appendChild(el('div', 'trade'));
          const list = wrap.appendChild(el('div', 'offers'));
          const icon = (id, n) => '<span class="ti"><img alt="" src="' + CC.icon(id) + '">' + (n > 1 ? '<b>' + n + '</b>' : '') + '</span>';
          v.offers.forEach((o, i) => {
            const b = list.appendChild(el('button', 'offer' + (i === this.sel ? ' on' : '') + (o.uses >= o.max ? ' out' : '')));
            b.innerHTML = o.cost.map(([id, n]) => icon(id, n)).join('') + '<i class="to"></i>' + icon(o.out[0], o.out[1]);
            b.title = o.cost.map(([id, n]) => n + ' ' + CC.itemName(id)).join(' + ') + '  \u2192  ' + o.out[1] + ' ' + CC.itemName(o.out[0]) + (o.uses >= o.max ? '  (sold out until tomorrow)' : '');
            b.onmousedown = ev => { ev.preventDefault(); ev.stopPropagation(); this.pickOffer(i); };
          });
          const col = wrap.appendChild(el('div', 'col wide'));
          label(v.prof[0].toUpperCase() + v.prof.slice(1) + ' \u2014 ' + CC.TRADE_LEVELS[v.level], col);
          const xp = col.appendChild(el('div', 'xpbar')), fill = xp.appendChild(el('div'));
          const lo = v.level ? CC.TRADE_XP[v.level - 1] : 0, hi = CC.TRADE_XP[v.level] || lo + 1;
          fill.style.width = Math.min(100, (v.xp - lo) / (hi - lo) * 100) + '%';
          const row = col.appendChild(el('div', 'craft'));
          const pay = row.appendChild(el('div', 'slots g2'));
          add(pay, arraySlot(this.grid, 0, { group: 'grid' }));
          add(pay, arraySlot(this.grid, 1, { group: 'grid' }));
          row.appendChild(el('div', 'arrow'));
          add(row, { result: true, get: () => { const o = this.tradeMatch(); return o ? { id: o.out[0], count: o.out[1] } : null; } }, 'big');
        } else if (k === 'enchant') {
          // Enchanting: the item on the left, three offers on the right (cost in levels).
          const wrap = top.appendChild(el('div', 'enchant'));
          const left = wrap.appendChild(el('div', 'col'));
          label('Enchant', left);
          this.enchSlot = arraySlot(this.grid, 0, { group: 'grid', accept: s => CC.enchantable(s) });
          add(left.appendChild(el('div', 'slots g1')), this.enchSlot, 'big');
          left.appendChild(el('div', 'hint', this.tile.shelves + ' bookshelves'));
          this.offersEl = wrap.appendChild(el('div', 'offers ench'));
          this.offersKey = null;
        } else if (k === 'chest') {
          label('Chest');
          const g = p.appendChild(el('div', 'slots g9'));
          this.chestSlots = this.tile.slots.map((_, i) => arraySlot(this.tile.slots, i, { group: 'chest', accept: s => !(this.tile.shell && s && s.id === CC.B.SHELL_BOX) }));   // no shell box inside a shell box
          for (const s of this.chestSlots) add(g, s);
        }
        playerRows(true);
      }
      this.refresh();
    }

    fillPicker() {
      const g = this.picker;
      g.innerHTML = '';
      this.views = this.views.filter(v => !v.slot.creative);
      let ids;
      if (this.tab === 'Search') {
        const q = this.query.trim().toLowerCase();
        ids = Object.values(CC.CREATIVE_TABS).flat().filter(id => CC.itemName(id).toLowerCase().includes(q));
      } else ids = CC.CREATIVE_TABS[this.tab];
      const total = Math.max(45, Math.ceil(ids.length / 9) * 9);
      for (let i = 0; i < total; i++) {
        const id = ids[i];
        const e = el('div', 'slot');
        g.appendChild(e);
        if (id === undefined) continue;
        const slot = { creative: true, get: () => ({ id, count: 1 }) };
        e.onmousedown = ev => { ev.preventDefault(); ev.stopPropagation(); this.click(slot, ev.button, ev.shiftKey); };
        e.onmouseenter = () => { this.hover = slot; this.showTip(); };
        e.onmouseleave = () => { if (this.hover === slot) { this.hover = null; this.showTip(); } };
        this.views.push({ slot, el: e });
      }
      this.refresh();
    }

    avatarCanvas() {
      // A small front-view character, drawn pixel by pixel.
      const c = el('canvas'); c.width = 16; c.height = 32;
      const g = c.getContext('2d');
      const r = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
      r(4, 0, 8, 8, '#d8a67e'); r(4, 0, 8, 3, '#3a2a20'); r(4, 3, 1, 2, '#3a2a20'); r(11, 3, 1, 2, '#3a2a20');
      r(5, 4, 2, 1, '#fff'); r(9, 4, 2, 1, '#fff'); r(6, 4, 1, 1, '#2b4a7a'); r(9, 4, 1, 1, '#2b4a7a'); r(6, 6, 4, 1, '#a0624a');
      r(4, 8, 8, 12, '#b5523a'); r(4, 8, 8, 1, '#8e3e2c'); r(7, 9, 2, 6, '#e9e2d4');
      r(0, 8, 4, 12, '#b5523a'); r(12, 8, 4, 12, '#b5523a'); r(0, 17, 4, 3, '#d8a67e'); r(12, 17, 4, 3, '#d8a67e');
      r(4, 20, 8, 10, '#4b4f5c'); r(7, 22, 1, 8, '#3a3d48'); r(4, 30, 4, 2, '#2a2a2e'); r(8, 30, 4, 2, '#2a2a2e');
      return c;
    }

    // ---------------------------------------------------------- drawing ---
    slotHTML(s) {
      if (!s) return '';
      let h = '<img alt="" src="' + CC.icon(s.id) + '">';
      if (s.count > 1) h += '<span class="n">' + s.count + '</span>';
      const dur = CC.durOf(s.id);
      if (s.ench) h += '<i class="glint"></i>';
      if (dur && s.dmg > 0) {
        const left = 1 - s.dmg / dur;
        h += '<i class="dur"><b style="width:' + (left * 100).toFixed(0) + '%;background:hsl(' + (left * 120).toFixed(0) + ',90%,48%)"></b></i>';
      }
      return h;
    }
    refresh() {
      if (!this.kind) return;
      for (const v of this.views) {
        const s = v.slot.get(), key = s ? s.id + ':' + s.count + ':' + (s.dmg || 0) + (s.ench ? ':e' + Object.keys(s.ench).join() : '') : '';
        if (v.key !== key) { v.key = key; v.el.innerHTML = this.slotHTML(s); }
      }
      this.cursorEl.innerHTML = this.slotHTML(this.cursor);
      if (this.kind === 'enchant') this.drawOffers();
      this.place();
      this.showTip();
      this.ctx.changed();
    }
    place() {
      const on = this.kind && this.cursor;
      this.cursorEl.classList.toggle('hidden', !on);
      if (on) this.cursorEl.style.transform = 'translate(' + this.mx + 'px,' + this.my + 'px)';
      if (!this.tip.classList.contains('hidden')) this.tip.style.transform = 'translate(' + (this.mx + 14) + 'px,' + (this.my - 30) + 'px)';
    }
    showTip() {
      const s = this.hover && !this.cursor && this.hover.get();
      if (!s) { this.tip.classList.add('hidden'); return; }
      const lines = [CC.itemName(s.id)];
      const t = CC.toolOf(s.id), f = CC.foodOf(s.id), a = CC.armorOf(s.id);
      if (t && t.aspeed) lines.push(t.damage + ' attack damage', t.aspeed + ' attack speed');
      if (a) lines.push('+' + a.points + ' armour' + (a.tough ? ', +' + a.tough + ' toughness' : ''));
      if (s.ench) for (const k in s.ench) lines.push(CC.enchName(k, s.ench[k]));
      if (t || a) lines.push('Durability: ' + (CC.durOf(s.id) - (s.dmg || 0)) + ' / ' + CC.durOf(s.id));
      if (f) lines.push('Restores ' + f[0] / 2 + ' hunger');
      if (CC.FUEL[s.id] && this.kind === 'furnace') lines.push('Fuel: smelts ' + CC.FUEL[s.id] / CC.SMELT_TIME + ' items');
      this.tip.innerHTML = '<b></b>' + lines.slice(1).map(() => '<span></span>').join('');
      this.tip.firstChild.textContent = lines[0];
      lines.slice(1).forEach((l, i) => { this.tip.children[i + 1].textContent = l; });
      this.tip.classList.remove('hidden');
      this.place();
    }

    // The three enchanting offers for the item on the table.
    drawOffers() {
      const s = this.grid[0], level = this.ctx.level(), seed = this.ctx.enchSeed();
      const key = (s ? s.id + ':' + (s.ench ? 'e' : '') : '') + '|' + level + '|' + seed;
      if (key === this.offersKey) return;
      this.offersKey = key;
      const box = this.offersEl;
      box.innerHTML = '';
      const offers = s && CC.enchantable(s) ? CC.enchOffers(s, this.tile.shelves, seed) : [];
      for (let i = 0; i < 3; i++) {
        const o = offers[i], free = this.ctx.mode() === 'creative';
        const ok = o && (free || level >= o.cost);
        const b = box.appendChild(el('button', 'offer' + (ok ? '' : ' out')));
        if (o) {
          const names = Object.keys(o.ench).map(k => CC.enchName(k, o.ench[k]));
          b.innerHTML = '<span class="ename"></span><b class="lvl">' + o.cost + '</b>';
          b.firstChild.textContent = names[0] + (names.length > 1 ? ' . . .' : '');
          b.title = names.join(', ') + '\nNeeds level ' + o.cost + ', costs ' + o.pay + ' level' + (o.pay > 1 ? 's' : '');
          b.onmousedown = ev => { ev.preventDefault(); ev.stopPropagation(); if (ok && this.grid[0]) { this.ctx.enchant(this.grid[0], o); this.offersKey = null; this.refresh(); } };
        }
      }
    }

    // Called every frame while open (the furnace keeps working while you watch).
    tick() {
      if (this.kind !== 'furnace') return;
      const t = this.tile;
      this.flame.style.height = (t.burnMax ? t.burn / t.burnMax * 100 : 0) + '%';
      this.progress.style.width = (t.cook / CC.SMELT_TIME * 100) + '%';
      this.refresh();
    }

    // Keys while the screen is open. Returns true if the key was used.
    key(code, dropKey, all) {
      if (!this.hover || this.hover.creative || this.hover.result || this.hover.trash) return false;
      if (/^Digit[1-9]$/.test(code)) {
        const i = +code[5] - 1, slots = this.ctx.inv.slots, a = this.hover.get();
        if (this.hover.output && slots[i]) return true;
        if (a && !(this.hover.group === 'player') && slots[i] && !this.hover.accept(slots[i])) return true;
        this.hover.set(slots[i]); slots[i] = a;
        this.refresh();
        return true;
      }
      if (code === dropKey) {
        const s = this.hover.get();
        if (s) {
          const n = all ? s.count : 1;
          this.ctx.drop(Object.assign(copy(s), { count: n }));
          s.count -= n;
          if (!s.count) this.hover.set(null);
          this.refresh();
        }
        return true;
      }
      return false;
    }
  };
})();
