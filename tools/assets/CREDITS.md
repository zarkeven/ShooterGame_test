# Asset library credits

`renderer/src/assetlib.js` (the level editor's built-in models) is baked by `node tools/bake-assets.js` from:

- **Generated** models: procedural code in `tools/assets/generated/` (part of this project).
- **Downloaded** models: the files in `tools/assets/src/<pack>/` (only the `.obj`, `.mtl` and palette `.png` files
  that are used). All of them are by **Kenney** (www.kenney.nl) and released under
  **Creative Commons Zero (CC0 1.0)**: public domain, no attribution required, credit given anyway. Each pack's
  zip includes a `License.txt` that says so (checked for every pack below). The bake recolours them to the game's
  palette and rescales them to real-world sizes.

| Pack | Author | URL | Licence | Models used |
|---|---|---|---|---|
| Furniture Kit | Kenney | https://kenney.nl/assets/furniture-kit | CC0 1.0 | 77 |
| Nature Kit | Kenney | https://kenney.nl/assets/nature-kit | CC0 1.0 | 75 |
| Graveyard Kit | Kenney | https://kenney.nl/assets/graveyard-kit | CC0 1.0 | 27 |
| City Kit (Roads) | Kenney | https://kenney.nl/assets/city-kit-roads | CC0 1.0 | 22 |
| Fantasy Town Kit | Kenney | https://kenney.nl/assets/fantasy-town-kit | CC0 1.0 | 20 |
| Food Kit | Kenney | https://kenney.nl/assets/food-kit | CC0 1.0 | 19 |
| Survival Kit | Kenney | https://kenney.nl/assets/survival-kit | CC0 1.0 | 17 |
| Factory Kit | Kenney | https://kenney.nl/assets/factory-kit | CC0 1.0 | 17 |
| Retro Urban Kit | Kenney | https://kenney.nl/assets/retro-urban-kit | CC0 1.0 | 17 |
| Racing Kit | Kenney | https://kenney.nl/assets/racing-kit | CC0 1.0 | 16 |
| Pirate Kit | Kenney | https://kenney.nl/assets/pirate-kit | CC0 1.0 | 14 |
| Holiday Kit | Kenney | https://kenney.nl/assets/holiday-kit | CC0 1.0 | 12 |
| City Kit (Commercial) | Kenney | https://kenney.nl/assets/city-kit-commercial | CC0 1.0 | 10 |
| City Kit (Industrial) | Kenney | https://kenney.nl/assets/city-kit-industrial | CC0 1.0 | 10 |
| City Kit (Suburban) | Kenney | https://kenney.nl/assets/city-kit-suburban | CC0 1.0 | 8 |
| Space Kit | Kenney | https://kenney.nl/assets/space-kit | CC0 1.0 | 8 |
| Castle Kit | Kenney | https://kenney.nl/assets/castle-kit | CC0 1.0 | 5 |
| Car Kit | Kenney | https://kenney.nl/assets/car-kit | CC0 1.0 | 5 |
| Tower Defense Kit | Kenney | https://kenney.nl/assets/tower-defense-kit | CC0 1.0 | 4 |
| Train Kit | Kenney | https://kenney.nl/assets/train-kit | CC0 1.0 | 1 |
| Watercraft Kit | Kenney | https://kenney.nl/assets/watercraft-kit | CC0 1.0 | 1 |

## Rebuilding

1. Download a pack's zip from its page into `tools/assets/downloads/<pack>/<pack>.zip` and extract it to
   `tools/assets/downloads/<pack>/x/` (that folder is git-ignored). Only needed to add models that aren't in
   `tools/assets/src/` yet.
2. List the model in `tools/assets/packs.js` (or write a generator in `tools/assets/generated/`).
3. `node tools/bake-assets.js` (copies new source files into `tools/assets/src/`, then rewrites `assetlib.js`).
   `node tools/bake-assets.js --check` tells you whether `assetlib.js` matches a fresh bake.
