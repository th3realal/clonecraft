# CloneCraft

An open voxel sandbox game that runs in your browser. Explore an endless procedurally generated world, gather resources, craft tools, stay fed, fight off monsters at night, and build whatever you want.

CloneCraft is an original game: all of its code, textures, mobs and sounds were made for this project. There are no downloaded assets and no dependencies.

## Play

1. Download or clone this repository.
2. Double-click `index.html` (Chrome, Edge or Firefox).

That's it. There is nothing to install or build.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Look around |
| Space | Jump / swim up / fly up; in mid-air with an Elytra on, open your wings and glide |
| Shift | Sneak (won't walk off edges) / fly down |
| Double-tap W, or hold R | Sprint |
| Double-tap Space | Toggle flying (Creative) |
| Left click | Break block / attack |
| Right click | Place block; open a table, furnace, chest or door; sleep in a bed; till, plant, use a bucket; put on armour; throw a Void Pearl or Seeker Eye; fire a rocket (a boost while gliding) |
| Right click a mob | Trade with a villager, tame or sit a wolf, feed or breed animals, shear sheep |
| Hold right click | Eat, draw a bow (release to shoot), or raise a shield |
| Middle click | Pick the block you are looking at |
| 1-9 / mouse wheel | Choose hotbar slot |
| Q / Ctrl+Q | Drop one item / the whole stack |
| E | Inventory and crafting |
| L | Achievements |
| F3 | Debug info and performance profiler (frame time, where it goes, draw calls) |
| Esc | Game menu: options, controls, save and quit |

Every key can be changed in **Options > Controls**. Sprint isn't on Ctrl because Ctrl+W closes the browser tab.

**In the inventory:** left click picks up, places or swaps a stack; right click picks up half or places one; shift-click moves a stack across; press 1-9 over a slot to swap it with the hotbar; click outside the window to throw the held stack.

## Features

- **World:** endless and generated from a seed, with caves, ores, mountains, oceans and these biomes:
  - plains, forests, deserts, snowy plains
  - jungles: dense, tall teak trees hung with vines, and thick bushes
  - swamps: flat marshland with shallow pools, lily pads, blue orchids and vine-covered oaks
  - savannas: tall grass and flat-topped sunwood trees
  - badlands: red sand and stepped mesas striped with coloured terracotta, with cacti and dead bushes
  - sugar cane grows along shorelines
- **Structures:**
  - villages (see below)
  - dungeons: mossy cobblestone rooms deep underground with a monster spawner and one or two chests
  - desert temples: sandstone pyramids with a hidden room under the floor holding four chests (careful: there's TNT under it)
  - mineshafts: long tunnels propped with wooden beams, with cobwebs and the occasional chest
  - strongholds: buried stone-brick mazes in rings around the middle of the world (four just 350-600 blocks out, then rings of 8, 12 and 16 further away), so a Seeker Eye leads you to one quickly; each has corridors, a crossing, a library full of bookshelves and cobwebs, storerooms, and the portal room; some of the bricks hide Stonemites
  - each chest's loot is rolled the first time you open it
- **Modes:** **Creative** (every block and item, flight, instant breaking) and **Survival**
- **Survival:**
  - health, hunger with hidden saturation, regeneration when well fed, starving, drowning, fall damage, and dropping everything when you die
  - the numbers follow the real game: walking, sprinting, sneaking and flying speeds, jump height, fall damage (half a heart per block past three), hunger costs, breath, burning, reach (4.5 blocks; 5 in Creative)
  - rotten flesh and raw chicken can give you food poisoning (your hunger bar turns green and drains faster for 30 seconds)
  - monsters only spawn in complete darkness, so a few torches keep an area safe; crops, saplings, sugar cane and nether wart grow at the real game's pace
  - difficulty settings: Peaceful, Easy, Normal, Hard
- **Tools:**
  - pickaxes, axes, shovels and swords in wood, stone, iron, gold and diamond
  - each tool mines its own kind of block faster
  - better pickaxes are needed for tougher ores, and tools wear out with use
- **Crafting:**
  - 2x2 grid in your inventory and 3x3 on a crafting table, with shaped recipes that can be mirrored
  - a furnace smelts ore and cooks food using fuel
  - chests store items
- **Animals:**
  - pigs, cows, sheep, chickens and rabbits wander and drop food and materials
  - feed two of the same animal their favourite food to breed them; babies follow their parents and grow up after 20 minutes
  - shear sheep for wool, which grows back
  - wolves roam forests and snow in packs: tame one with bones and it follows you, sits on command and fights for you
- **Monsters:** they come out in the dark
  - Zombies chase you (and villagers) and burn in sunlight
  - Skeletons keep their distance and shoot arrows
  - Puffcaps sneak up, hiss, and explode, blowing holes in the ground
  - Spiders climb walls and pounce
- **Villages:**
  - found in plains, deserts and snowy flats: a well, dirt paths, houses, cobblestone smithies, wheat and carrot farms, and lamp posts
  - villagers have professions (farmer, butcher, smith, mason, fletcher), go home at night and flee from monsters
  - trade with villagers using **emeralds**; each trade gives them experience, and levelling up unlocks better offers, which restock every morning
  - a Sentinel guards each village from monsters, and turns on you if you attack a villager
- **Bows and farming:** draw a bow for stronger shots, pick your arrows back up; till soil with a hoe, plant seeds and carrots, and bake bread
- **Combat:** swings recharge (the bar under the crosshair), so timing matters
  - a recharged hit does full damage; spamming does very little
  - falling hits are critical (x1.5), a recharged sword hit on the ground sweeps nearby mobs, sprinting hits knock back further
  - swords are fast, axes hit hardest but swing slowly
- **Armour and shields:** leather, iron, golden and diamond armour reduce damage from mobs, arrows, explosions and lava; a raised shield blocks everything from the front; both wear out
- **Experience:** mobs, ores, smelting, breeding and trading drop experience orbs that fill a level bar; spend levels on enchanting
- **Enchanting:** craft an enchanting table (book, 2 diamonds, 4 obsidian), put a tool, weapon, bow, fishing rod or piece of armour on it and pick one of three offers (each needs a level and costs 1-3 levels); up to 15 bookshelves around the table make stronger offers
  - swords: Sharpness, Knockback, Fire Aspect, Looting (axes can get Sharpness too)
  - pickaxes, axes, shovels, hoes and shears: Efficiency, Fortune, Silk Touch
  - armour: Protection, Fire Protection, Feather Falling (boots), Respiration (helmets)
  - bows: Power, Punch, Flame, Infinity; fishing rods: Lure, Luck of the Sea
  - Unbreaking for anything that wears out; enchanted items shimmer
- **Building and mining:**
  - doors, beds (sleep through the night and set your respawn point), ladders, torches on walls
  - lava in deep caves, and buckets for water and lava
- **Liquids:** source blocks and flowing liquid that weakens as it runs (water 7 blocks, lava 3, or 7 in the Nether), falls as waterfalls, heads for the nearest drop, dries up when its source is taken away, and carries you along; two water sources make a third between them; water on still lava makes obsidian, on running lava cobblestone
  - mining is 5x slower underwater or off the ground
  - saplings grow into trees (bone meal speeds them up), leaves wither when the trunk is cut, and TNT is lit with flint and steel
  - stairs and slabs in seven materials (walk up them without jumping; two slabs make a full block), fences and fence gates (too tall to jump), cobblestone walls, glass panes and iron bars that join up with their neighbours
  - bookshelves, terracotta in seven colours, wool in all 16 colours, vines you can climb, cobwebs that hold you
- **Dyes:** 16 colours from flowers (now including blue orchids, white daisies and pink tulips), bone meal, coal, cocoa and cactus, or by mixing two dyes; dye any wool or terracotta
- **Fishing:** cast a rod into water, wait for the float to dip, then reel in for fish (cook them), the odd bit of junk, or treasure
- **Boats:** place one on water, right-click to get in, steer with W/A/S/D, sneak to get out
- **Maps, compass and clock:** a map fills in as you explore the area it covers; hold a compass to find your way home, or a clock to see the time of day underground
- **Fire:** flint and steel sets blocks alight; fire spreads to wood, leaves, wool and other burnable blocks, burns them away, lights TNT and hurts anyone standing in it (fire on netherrack or bedrock never goes out)
- **The Nether:**
  - build an obsidian frame (4 wide, 5 tall, corners optional; up to 23x23) and light the inside with flint and steel to make a portal
  - stand in it for 4 seconds to travel; every block in the Nether is 8 blocks in the overworld, and the game reuses or builds a matching portal on the other side
  - caverns of netherrack over a lava sea at y 31, with soul sand (slows you down), gravel, glowstone and quartz ore
  - Nether fortresses: long bridges with fenced railings, covered corridors with fenced windows and chests, Cinder spawner balconies, and a central hall with nether wart gardens and a spiral stair up to a roof terrace
  - nether wart grows only on soul sand (no water needed); plant what you find in fortress gardens
  - Cinders fly, hover and throw bursts of three fireballs; killing one drops a Cinder Rod, which crafts into 2 Cinder Essence (and burns in a furnace for 120 seconds)
  - Ashen Zombies wander in groups and leave you alone until you hit one, then the whole group attacks; they drop gold nuggets
  - Charred Skeletons: tall, soot-black skeletons that guard fortresses with stone swords; their hits wither you (your hearts turn black and drain for 10 seconds), and they sometimes drop their skull
  - Weepers: huge pale floaters over the lava seas that wail and spit exploding fireballs from far away; hit a fireball back to bring one down in one shot
  - Magma Slimes: bouncing lumps of hot rock in three sizes; big ones split into smaller ones when they die
  - water boils away, beds explode, lava runs faster and further, maps show only static, and compasses and clocks spin
  - drifting ash, distant wails and popping lava
  - fire charges (gunpowder + Cinder Essence + coal) light fires and portals like flint and steel, one use each
- **The Blight** (boss): place three Charred Skeleton Skulls on a T of four soul sand to summon it
  - it wakes over 10 seconds (it can't be hurt yet), then bursts out with a huge explosion: stand well back
  - it circles above you firing withering skulls from all three heads, and smashes out of anything that traps it
  - at half health its bones harden and arrows glance off; finish it up close
  - a health bar shows at the top of the screen; it drops a Blight Star
- **The End:**
  - **Getting there:** craft Seeker Eyes (Void Pearl + Cinder Essence) and throw them: each flies about 12 blocks toward the nearest stronghold and drops (one in five shatters). Follow them, dig down, find the portal room, and set an eye in each of the twelve End Portal Frames around the lava pool to open the portal
  - **Arrival:** you land on an obsidian platform beside the main island, a floating mass of end stone over an endless void (fall in and you're gone), under a dark violet sky scattered with stars
  - **The main island:** ten obsidian pillars of different heights, each crowned with an End Crystal (the two shortest caged in iron bars), around the bedrock fountain in the middle
  - **The Void Dragon** (boss, tuned to be beatable: 140 health, gentler hits, slow crystal healing, and it lands often): circles the pillars, swoops to spit balls of acid that leave burning clouds on the ground, charges straight at you, and lands on the fountain to breathe acid. Its wings knock you flying and it smashes through anything you build (except end stone, obsidian, bedrock and iron bars)
    - the crystals heal it with a beam: shoot them first (they explode when hit)
    - when it dies it rises in a burst of light, drops a shower of experience, and the fountain becomes the portal home; the first time, the Dragon Egg appears on top of it (it hops away if you hit it, so knock it onto a torch to collect it); a gateway to the outer islands opens nearby
    - place four End Crystals (glass, a Seeker Eye and a Weeper Tear) on the edge of the exit portal to call it back; the pillars are rebuilt and get fresh crystals
    - the first time you go home after beating it, a closing poem and the credits roll (any key skips them)
  - **Gateways:** throw a Void Pearl into one (or fly in) to travel 1,000-odd blocks out to the outer islands; a gateway back is built where you land
  - **The outer islands:** spire plants that grow in branching stalks of purple fruit (eat a fruit and it teleports you a short way; cook it into popped fruit to craft purple blocks, pillars, stairs, slabs and end rods)
  - **End cities** (common: about one per 176x176 blocks of island): purple-block towers with spiral stairs, a crowned room on top, a bridge to a side room hanging over the void, end rods, and loot chests with enchanted gear; more than half have a **ship** moored beside them with the **Elytra** on a stand in its cabin
  - **Shellkin** guard the cities: they sit still inside their shells (which shrug off most damage), open up and fire slow homing bullets; a hit makes you float upward for 10 seconds (and fall when it wears off). Knock bullets out of the air with a swing. They drop shells for Shell Boxes, which keep their contents when broken (one per slot)
  - **Voidwalkers:** tall, dark wanderers of the End (and, rarely, the overworld at night). Leave them alone and they leave you alone, but look one in the eye and it screams and comes for you. They teleport around, dodge arrows, take damage from water, carry blocks off in the overworld (and drop them when they die), and drop Void Pearls
  - **Stonemites:** tiny pests from the stronghold spawner and its infested bricks (and, now and then, from a thrown pearl)
  - **Void Pearls:** throw one and you land where it lands (taking a little damage)
- **Elytra:** wear it in the chest slot, jump off something high, and press Space in mid-air to open your wings
  - look down to dive and gain speed; look up to trade speed for height; the speed you can carry is real momentum, so pull up before the ground
  - stretched out flat you're only 0.6 blocks tall, so you can fly through one-block gaps; land somewhere low and you crawl until there's room to stand
  - fireworks (paper + gunpowder, three at a time) give a burst of thrust in the direction you're looking
  - flying into a wall too fast hurts; it wears out with use (one point a second in the air), and Unbreaking helps
- **Blocks and items:** 128 blocks and 146 items (including spawn eggs for every mob in Creative) with 32x32 textures, and 153 recipes
- **Achievements:** 52, following the path from punching trees to iron tools, surviving the night, reaching a Nether fortress, beating a Weeper at its own game, finding a stronghold, beating the Void Dragon, claiming its egg, finding an end city and an Elytra, and gliding
- **Look:** smooth lighting with sunlight, torchlight and ambient occlusion; a day/night cycle; animated, reflective water
- **Shaders** (Options > Video, on by default; Off gives the classic look):
  - real-time shadows from the sun and moon, including leaves, mobs and players
  - faces are lit by which way they point, so hills and buildings have depth
  - glowing torches, lava, glowstone and fire with soft bloom, and sun rays through trees and clouds
  - clear water that bends what is underneath and turns deep blue-green with depth
  - leaves and plants sway in the wind; soft, sunlit clouds; a bright sun and twinkling stars
  - film-style tone mapping, a light vignette and anti-aliasing
  - Ultra draws sharper, longer shadows (needs a stronger graphics card)
- **Options:** FOV, sensitivity, volume, difficulty, render distance, brightness, GUI scale, performance settings and rebindable keys
- **Saving:** your world saves automatically in the browser (one world at a time), all three dimensions; only chunks you changed are rewritten
- **Performance:** press F3 to see what limits the frame rate; Auto resolution (Options > Video) lowers sharpness when the graphics card can't keep up; with shaders on, the shadow map is reused for a few frames instead of being redrawn every frame (about half the drawing work), and terrain loading takes less time per frame when the game is already running slowly

## How the code is organised

Everything is plain JavaScript loaded by `index.html`, in this order:

| File | What it does |
| --- | --- |
| `js/core.js` | Shared constants, random numbers, noise, matrix math |
| `js/textures.js` | Paints every block, item, mob and HUD texture with code |
| `js/blocks.js` | The block list: hardness, best tool, drops, light |
| `js/items.js` | Items, tools, food, fuel, smelting, crafting recipes, creative tabs |
| `js/enchant.js` | Enchantments: what each does, what it goes on, and the table's offers |
| `js/shapes.js` | Blocks that aren't whole cubes (stairs, slabs, fences...): their boxes, and the movement and collision code they need |
| `js/villages.js` | Village placement and layout, buildings, professions and trades |
| `js/structures.js` | Dungeons, desert temples, mineshafts and the loot in their chests |
| `js/world.js` | Chunk storage, terrain, biomes and trees |
| `js/nether.js` | Nether terrain and fortress generation |
| `js/stronghold.js` | Strongholds: where they are, their rooms, and the portal room |
| `js/end.js` | The End: islands, pillars, the fountain, spire plants and end cities |
| `js/mesher.js` | Lighting, and turning blocks into triangles |
| `js/fx.js` | Shader effects: shadow map, bloom, sun rays, tone mapping, anti-aliasing |
| `js/renderer.js` | WebGL2 drawing: sky, terrain, mobs, clouds, water, held item (classic and shader versions) |
| `js/player.js` | Player movement, ray-casting (aiming), sound effects |
| `js/entities.js` | Mobs (models, AI, spawning, breeding, taming), arrows, particles and dropped items |
| `js/endmobs.js` | The End's creatures (Voidwalkers, Stonemites, Shellkin, crystals, the Void Dragon) and thrown pearls, eyes, bullets, acid and rockets |
| `js/names.js` | The names players see (ordinary words like Zombie, Diamond and Wool, matching the game it is modelled on) |
| `js/inventory.js` | Inventory, crafting table, furnace, chest and creative screens |
| `js/game.js` | Menus, options, input, survival rules, mining and combat, saving, main loop |
| `css/style.css` | Menus, HUD and inventory styling |

### Good first changes

- **Add a block:** paint a tile in `js/textures.js` with `tile('name', ...)`, add a `def(...)` line with a new id in `js/blocks.js`, then list it in `CC.CREATIVE_TABS` in `js/items.js`.
- **Add an item or food:** paint a sprite in `js/textures.js`, then add an `item(...)` line in `js/items.js`. Food takes `{ food: [hunger, saturation] }`.
- **Add a recipe:** add a line to `CC.RECIPES` in `js/items.js`. Smelting recipes go in `CC.SMELT`.
- **Add a mob:** add an entry to `CC.MOBS` in `js/entities.js`. Its body is a list of boxes, and `hostile: true` makes it attack.
- **Add a trade:** add a line to a profession in `CC.TRADES` in `js/villages.js`.
- **Add a village building:** add a kind to the `kinds` list in `layout()` and draw it in `building()` in `js/villages.js`.
- **Add an achievement:** add a line to `ACHIEVEMENTS` in `js/game.js`.
- **Change the terrain:** edit `column()` in `js/world.js` (heights and biomes) or `plants()` (trees and flowers).
- **Add a structure:** write a builder like `dungeon()` in `js/structures.js` and call it from `CC.Structures.build`. Put chests in `chunk.loot` with a loot table name.
- **Change the feel:** walking speed, jump strength and gravity are in `update()` in `js/player.js`.

Tip: open `index.html?demo` to jump straight into a test world without menus.

## Contributing

1. Create a branch: `git checkout -b my-feature`
2. Make your change and test it by opening `index.html`
3. Commit, push, and open a pull request

## License

MIT - see [LICENSE](LICENSE).
