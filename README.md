# CloneCraft

An open voxel sandbox game that runs in your browser. Explore an endless procedurally generated world, dig into caves, and build whatever you want.

CloneCraft is an original game: all of its code, textures and sounds were made for this project. There are no downloaded assets and no dependencies.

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
| Shift | Sneak / fly down |
| Double-tap W, or hold Q | Sprint |
| Double-tap Space | Toggle flying (Creative) |
| Left click | Break block |
| Right click | Place block |
| Middle click | Pick the block you are looking at |
| 1-9 / mouse wheel | Choose hotbar slot |
| E | Inventory and crafting |
| L | Achievements |
| F3 | Debug info (position, FPS, biome, seed) |
| Esc | Game menu: options, controls, save and quit |

Every key can be changed in **Options > Controls**.

## Features

- Endless world generated from a seed: plains, forests, deserts, tundra, mountains, oceans and caves
- Two modes: **Creative** (unlimited blocks, flight) and **Survival** (mine to collect, crafting, health and fall damage)
- 39 block types with 32x32 textures, including ores, glass, lamps, plants and coloured cloth
- 20 achievements that track your progress in each world
- Smooth lighting with sunlight, lamp light and ambient occlusion
- Day/night cycle with sun, moon, stars and drifting clouds; animated, reflective water
- Falling sand and gravel, flowing water, swimming
- Options menu: FOV, mouse sensitivity, volume, render distance, brightness, GUI scale, smooth lighting, clouds, view bobbing, fullscreen, rebindable keys, and performance settings (render scale, fancy leaves)
- Your world saves automatically in the browser (one world at a time)

## How the code is organised

Everything is plain JavaScript loaded by `index.html`, in this order:

| File | What it does |
| --- | --- |
| `js/core.js` | Shared constants, random numbers, noise, matrix math |
| `js/textures.js` | Paints every block texture and inventory icon with code |
| `js/blocks.js` | The block list and crafting recipes |
| `js/world.js` | Chunk storage and terrain generation |
| `js/mesher.js` | Lighting, and turning blocks into triangles |
| `js/renderer.js` | WebGL2 drawing: sky, terrain, clouds, water |
| `js/player.js` | Movement, collision, ray-casting, sound effects |
| `js/game.js` | Menus, options, input, inventory, saving, main loop |
| `css/style.css` | Menus and HUD styling |

### Good first changes

- **Add a block:** paint a tile in `js/textures.js` with `tile('name', ...)`, then add a `def(...)` line with a new id in `js/blocks.js`. It appears in the Creative inventory automatically.
- **Add a recipe:** add a line to `CC.RECIPES` in `js/blocks.js`.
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
