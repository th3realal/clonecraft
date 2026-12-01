'use strict';
// The names players see. Wherever the game this is modelled on uses ordinary words
// (Zombie, Skeleton, Diamond, Emerald, Wool, End Stone...), CloneCraft uses the same words.
// Its own invented names for creatures and items stay CloneCraft's own.
// Only display names change here: internal ids, keys and saves are untouched.
(function () {
  // Whole names.
  const EXACT = {
    'Crystal': 'Diamond', 'Crystal Ore': 'Diamond Ore',
    'Amber': 'Emerald', 'Amber Ore': 'Emerald Ore',
    'Blast Powder': 'Gunpowder', 'Spoiled Meat': 'Rotten Flesh',
    'Planks': 'Oak Planks', 'Red Flower': 'Poppy', 'Yellow Flower': 'Dandelion', 'White Daisy': 'Oxeye Daisy',
    'Pine Needles': 'Spruce Leaves', 'Pine Sapling': 'Spruce Sapling',
    'Void Stone': 'End Stone', 'Void Stone Bricks': 'End Stone Bricks',
    'Void Frame': 'End Portal Frame', 'Void Portal': 'End Portal', 'Gateway': 'End Gateway',
    'Void Crystal': 'End Crystal', 'Glow Rod': 'End Rod', 'Wyrm Egg': 'Dragon Egg',
    'Violite Block': 'Purple Block', 'Ashbone Skull': 'Charred Skeleton Skull',
  };
  // Name beginnings and endings (tools, armour, wood and cloth families).
  const PREFIX = [['Crystal ', 'Diamond '], ['Teak ', 'Jungle '], ['Sunwood ', 'Acacia '], ['Pale ', 'Birch '], ['Violite ', 'Purple ']];
  const SUFFIX = [[' Cloth', ' Wool']];
  // Creatures.
  const MOBS = {
    'Settler': 'Villager', 'Shambler': 'Zombie', 'Bone Archer': 'Skeleton', 'Ashen Shambler': 'Ashen Zombie',
    'Ashbone': 'Charred Skeleton', 'Magma Blob': 'Magma Slime', 'Void Wyrm': 'Void Dragon', 'Void Crystal': 'End Crystal',
  };
  const fix = n => {
    if (!n) return n;
    if (EXACT[n]) return EXACT[n];
    for (const [a, b] of PREFIX) if (n.startsWith(a)) n = b + n.slice(a.length);
    for (const [a, b] of SUFFIX) if (n.endsWith(a)) n = n.slice(0, -a.length) + b;
    // spawn eggs carry a creature's name ("Shambler Spawn Egg")
    for (const old of Object.keys(MOBS).sort((a, b) => b.length - a.length)) if (n.startsWith(old + ' ')) { n = MOBS[old] + n.slice(old.length); break; }
    return n;
  };
  CC.renameDisplay = fix;
  for (let i = 0; i < CC.blockNames.length; i++) CC.blockNames[i] = fix(CC.blockNames[i]);
  for (const k of Object.keys(CC.ITEMS)) CC.ITEMS[k].name = fix(CC.ITEMS[k].name);
  for (const m of Object.values(CC.MOBS)) if (MOBS[m.name]) m.name = MOBS[m.name];
  CC.BIOME_NAMES[3] = 'Snowy Plains';
})();
