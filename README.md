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
| Space | Jump / swim up / fly up |
| Shift | Sneak (won't walk off edges) / fly down |
| Double-tap W, or hold R | Sprint |
| Double-tap Space | Toggle flying (Creative) |
| Left click | Break block / attack |
| Right click | Place block; open a table, furnace, chest or door; sleep in a bed; till, plant, use a bucket; put on armour |
| Right click a mob | Trade with a settler, tame or sit a wolf, feed or breed animals, shear sheep |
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

- **World:** endless and generated from a seed, with plains, forests, deserts, tundra, mountains, oceans, caves and ores
- **Modes:** **Creative** (every block and item, flight, instant breaking) and **Survival**
- **Survival:**
  - health, hunger with hidden saturation, regeneration when well fed, starving, drowning, fall damage, and dropping everything when you die
  - difficulty settings: Peaceful, Easy, Normal, Hard
- **Tools:**
  - pickaxes, axes, shovels and swords in wood, stone, iron, gold and crystal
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
  - Shamblers chase you (and settlers) and burn in sunlight
  - Bone Archers keep their distance and shoot arrows
  - Puffcaps sneak up, hiss, and explode, blowing holes in the ground
  - Spiders climb walls and pounce
- **Villages:**
  - found in plains, deserts and snowy flats: a well, dirt paths, houses, cobblestone smithies, wheat and carrot farms, and lamp posts
  - settlers have professions (farmer, butcher, smith, mason, fletcher), go home at night and flee from monsters
  - trade with settlers using **amber**; each trade gives them experience, and levelling up unlocks better offers, which restock every morning
  - a Sentinel guards each village from monsters, and turns on you if you attack a settler
- **Bows and farming:** draw a bow for stronger shots, pick your arrows back up; till soil with a hoe, plant seeds and carrots, and bake bread
- **Combat:** swings recharge (the bar under the crosshair), so timing matters
  - a recharged hit does full damage; spamming does very little
  - falling hits are critical (x1.5), a recharged sword hit on the ground sweeps nearby mobs, sprinting hits knock back further
  - swords are fast, axes hit hardest but swing slowly
- **Armour and shields:** leather, iron, golden and crystal armour reduce damage from mobs, arrows, explosions and lava; a raised shield blocks everything from the front; both wear out
- **Experience:** mobs, ores, smelting, breeding and trading drop experience orbs that fill a level bar (it has no use yet; enchanting comes later)
- **Building and mining:**
  - doors, beds (sleep through the night and set your respawn point), ladders, torches on walls
  - lava in deep caves, buckets for water and lava, and obsidian where water meets lava
  - mining is 5x slower underwater or off the ground
  - saplings grow into trees (bone meal speeds them up), leaves wither when the trunk is cut, and TNT is lit with flint and steel
- **Fire:** flint and steel sets blocks alight; fire spreads to wood, leaves, cloth and other burnable blocks, burns them away, lights TNT and hurts anyone standing in it (fire on netherrack never goes out)
- **The Nether:**
  - build an obsidian frame (4 wide, 5 tall, corners optional; up to 23x23) and light the inside with flint and steel to make a portal
  - stand in it for 4 seconds to travel; every block in the Nether is 8 blocks in the overworld, and the game reuses or builds a matching portal on the other side
  - caverns of netherrack over a lava sea at y 31, with soul sand (slows you down), gravel, glowstone and quartz ore
  - Nether fortresses: long bridges of nether bricks with covered halls and a central room, guarded by Cinder spawners
  - Cinders fly, hover and throw bursts of three fireballs; killing one drops a Cinder Rod, which crafts into 2 Cinder Essence (and burns in a furnace for 120 seconds)
  - Ashen Shamblers wander in groups and leave you alone until you hit one, then the whole group attacks
  - water boils away and beds explode
- **Blocks and items:** 68 blocks and 97 items (including spawn eggs for every mob in Creative) with 32x32 textures, including torches, workstations, ores, glass, lamps, plants, coloured cloth and Nether blocks (netherrack, soul sand, glowstone, quartz, nether bricks)
- **Achievements:** 38, following the path from punching trees to iron tools, surviving the night and reaching a Nether fortress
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
- **Saving:** your world saves automatically in the browser (one world at a time); only chunks you changed are rewritten
- **Performance:** press F3 to see what limits the frame rate; Auto resolution (Options > Video) lowers sharpness when the graphics card can't keep up

## How the code is organised

Everything is plain JavaScript loaded by `index.html`, in this order:

| File | What it does |
| --- | --- |
| `js/core.js` | Shared constants, random numbers, noise, matrix math |
| `js/textures.js` | Paints every block, item, mob and HUD texture with code |
| `js/blocks.js` | The block list: hardness, best tool, drops, light |
| `js/items.js` | Items, tools, food, fuel, smelting, crafting recipes, creative tabs |
| `js/villages.js` | Village placement and layout, buildings, professions and trades |
| `js/world.js` | Chunk storage and terrain generation |
| `js/nether.js` | Nether terrain and fortress generation |
| `js/mesher.js` | Lighting, and turning blocks into triangles |
| `js/fx.js` | Shader effects: shadow map, bloom, sun rays, tone mapping, anti-aliasing |
| `js/renderer.js` | WebGL2 drawing: sky, terrain, mobs, clouds, water, held item (classic and shader versions) |
| `js/player.js` | Movement, collision, ray-casting, sound effects |
| `js/entities.js` | Mobs (models, AI, spawning, breeding, taming), arrows, particles and dropped items |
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
- **Change the feel:** walking speed, jump strength and gravity are in `update()` in `js/player.js`.

Tip: open `index.html?demo` to jump straight into a test world without menus.

## Contributing

1. Create a branch: `git checkout -b my-feature`
2. Make your change and test it by opening `index.html`
3. Commit, push, and open a pull request

## License

MIT - see [LICENSE](LICENSE).
