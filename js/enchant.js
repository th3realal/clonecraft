'use strict';
// Enchanting: a simpler version of the real thing. Put a tool, weapon, bow, fishing rod or
// piece of armour on an enchanting table and pick one of three offers; each costs
// experience levels. Bookshelves around the table (up to 15) make stronger offers possible.
//
// An enchanted item stack carries its enchantments: { id, count, dmg, ench: { sharpness: 3 } }.
(function () {
  // on: which items can get it. Tool kinds (sword, axe, pickaxe, shovel, hoe, bow, rod, shears,
  // shield, igniter), 'armor' for any armour, or 'helmet' / 'boots' for one piece.
  CC.ENCH = {
    sharpness: { name: 'Sharpness', max: 5, on: ['sword', 'axe'], weight: 10 },
    knockback: { name: 'Knockback', max: 2, on: ['sword'], weight: 5 },
    fire_aspect: { name: 'Fire Aspect', max: 2, on: ['sword'], weight: 2 },
    looting: { name: 'Looting', max: 3, on: ['sword'], weight: 2 },
    efficiency: { name: 'Efficiency', max: 5, on: ['pickaxe', 'axe', 'shovel', 'hoe', 'shears'], weight: 10 },
    fortune: { name: 'Fortune', max: 3, on: ['pickaxe', 'shovel', 'axe'], weight: 2, not: 'silk_touch' },
    silk_touch: { name: 'Silk Touch', max: 1, on: ['pickaxe', 'shovel', 'axe'], weight: 1, not: 'fortune' },
    unbreaking: { name: 'Unbreaking', max: 3, on: ['sword', 'axe', 'pickaxe', 'shovel', 'hoe', 'bow', 'rod', 'shears', 'shield', 'igniter', 'armor', 'elytra'], weight: 5 },
    protection: { name: 'Protection', max: 4, on: ['armor'], weight: 10, not: 'fire_protection' },
    fire_protection: { name: 'Fire Protection', max: 4, on: ['armor'], weight: 5, not: 'protection' },
    feather_falling: { name: 'Feather Falling', max: 4, on: ['boots'], weight: 5 },
    respiration: { name: 'Respiration', max: 3, on: ['helmet'], weight: 2 },
    power: { name: 'Power', max: 5, on: ['bow'], weight: 10 },
    punch: { name: 'Punch', max: 2, on: ['bow'], weight: 2 },
    flame: { name: 'Flame', max: 1, on: ['bow'], weight: 2 },
    infinity: { name: 'Infinity', max: 1, on: ['bow'], weight: 1 },
    lure: { name: 'Lure', max: 3, on: ['rod'], weight: 2 },
    luck: { name: 'Luck of the Sea', max: 3, on: ['rod'], weight: 2 },
  };
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
  CC.enchName = (key, lvl) => CC.ENCH[key].name + (CC.ENCH[key].max > 1 ? ' ' + ROMAN[lvl] : '');

  // What kind of thing is this, for enchanting? (null = can't be enchanted)
  function kindsOf(id) {
    const a = CC.armorOf(id);
    if (a && a.mat === 'elytra') return ['elytra'];               // wings only take Unbreaking
    if (a) return ['armor', ['helmet', 'chest', 'legs', 'boots'][a.slot]];
    const t = CC.toolOf(id);
    return t ? [t.kind] : null;
  }
  CC.enchantable = s => !!s && !s.ench && !!kindsOf(s.id);
  // The level of one enchantment on a stack (0 if it doesn't have it).
  CC.enchLevel = (s, key) => (s && s.ench && s.ench[key]) || 0;

  // Three offers for an item, from the table's bookshelves and the player's enchanting seed.
  // Each offer: { cost (levels needed), pay (levels taken), ench: { key: level, ... } }.
  CC.enchOffers = function (s, shelves, seed) {
    const kinds = kindsOf(s.id);
    if (!kinds) return [];
    const r = CC.rng((seed * 7919 + s.id * 31) | 0);
    const pool = Object.keys(CC.ENCH).filter(k => CC.ENCH[k].on.some(o => kinds.includes(o)));
    const n = Math.min(15, shelves);
    const base = 1 + Math.floor(r() * 8) + Math.floor(n / 2) + Math.floor(r() * (n + 1));
    const costs = [Math.max(1, Math.floor(base / 3)), Math.floor(base * 2 / 3) + 1, Math.max(base, n * 2)];
    return costs.map((cost, i) => {
      const ench = {};
      // Stronger offers get higher levels and a better chance of a second enchantment.
      const pick = () => {
        const left = pool.filter(k => !ench[k] && !Object.keys(ench).some(o => CC.ENCH[o].not === k));
        const total = left.reduce((t, k) => t + CC.ENCH[k].weight, 0);
        let roll = r() * total;
        for (const k of left) {
          if ((roll -= CC.ENCH[k].weight) <= 0) {
            const e = CC.ENCH[k];
            ench[k] = Math.max(1, Math.min(e.max, Math.round((cost / 30) * e.max + (r() - 0.3))));
            return;
          }
        }
      };
      pick();
      if (pool.length > 1 && r() < cost / 40) pick();
      return { cost, pay: i + 1, ench };
    });
  };
})();
