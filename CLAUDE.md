# Clank War: agent guide

Three.js FPS in Electron (`npm start`), LAN team deathmatch with a Node WebSocket server and host-run bots.
README.md is the **player-facing** manual (long). Don't read it to find code; update its matching section when you
change behaviour the player sees.

## Commands
| | |
|---|---|
| Run from source | `npm start` |
| Build the exe the user plays | `npm run dist` → `dist\ClankWar.exe` (~1 min; fails if the user has the game open). `tools/fuses.js` (afterPack) flips the Electron fuses. **Rebuild after every change.** |
| Server rules regression (~24 checks, ~6 s) | `npm run test:server` |
| Network load (KB/s and msgs/s per client) | `node tools/net-bench.js [players] [secs]` |
| Weapon stats (final numbers, with attachments) | `npm run weapons -- [class\|id] [attachmentCode]`, `npm run weapons -- --grenades` |
| Pellet/hit Monte Carlo per distance | `npm run sim -- <id> [attachmentCode] [10,20,30]` |
| Syntax check | `for f in renderer/src/*.js server.js main.js preload.js updater.js; do node --check $f; done` |
| Release / auto-update | push to `main` → `.github/workflows/release.yml` builds the exe and publishes release `build-<N>` (signed feed via `tools/release.js pack`, secret `UPDATE_SIGNING_KEY`; backup key in `%USERPROFILE%\.clankwar`). `npm run release:list` shows each file's update kind. Test the updater from source: `CLANK_UPDATE_FEED=<folder with manifest.json> npx electron .` (uses the real `%APPDATA%\Frontline Protocol\updates`: delete it afterwards) |

Node prints a harmless `MODULE_TYPELESS_PACKAGE_JSON` warning when tools import renderer modules.

## Files (lines) and how to read them
Big files: grep for the symbol, then Read only that range. Never read models.js, game.js, editor.js, bots.js or
killstreaks.js whole.

| File | Lines | What's in it |
|---|---|---|
| `server.js` | 420 | GameServer: match rules, damage authority (`applyDamage`), burning (`ignite`), spawn protection, drops, killstreak relay, snapshots. Constants at the top |
| `main.js` / `preload.js` / `cursorclip.js` | 105/10/65 | Electron window (userData pinned to `%APPDATA%\Frontline Protocol`, the pre-rename folder, so saves survive; keep `appId`/package `name`), IPC (`host-start`, `confine-cursor`), anti-DevTools (`debugLaunch` refuses debug switches; shortcuts, stray web contents or an attached debugger → `niceTry` → renderer sends `devkick`, server kicks; use the browser preview to debug), Windows cursor clipping helper |
| `updater.js` | 330 | Auto-update, once per launch: signed manifest from the latest GitHub release (`PUBLIC_KEY`, `REPO`), kinds from `tools/release.js` (`ASSET` patterns, else critical; `SHELL` files need a new exe). Asset-only → hot (`loadWindow` waits `LOAD_WAIT` for it, else renderer reloads on the menu via `update-apply`); critical → `staged.json`, applied by `restart`; shell → `fetchExe` saves `ClankWar-update.exe`, `restart` launches it with `--cw-replace=<old exe>` and its `installSelf` copies it over the old one (the portable launcher locks its exe and kills helper processes, so no in-place swap). Serves patched files via `protocol.handle('file')` from memory (`served`), `loadServer` for a patched server.js, `effectiveBuild` for the server's join check. Renderer side: main.js "auto-update" (`#update-bar`, `playLocked` blocks range/host/join/editor) |
| `renderer/index.html`, `style.css` | 220/340 | All screens and HUD markup; styles (sections by comment) |
| `src/game.js` | 1225 | Game: loop, input, modes (`startRange`, `startMP`), net message switch (`onNet`), combat routing (`hittableTargets`, `traceBulletAll`, `applyBulletDamage`, `explode`), spawn, minimap, killcam glue |
| `src/main.js` | 528 | Menus, host screen (`openHost`, `HOST_DEFAULTS`, map list `hostMaps`), loadout screen (`renderList`, `showDetail`, attachments/perks/killstreak tabs), settings |
| `src/weapons.js` | 440 | `WEAPONS`, `GRENADES`, class factories R/M (marksman: semi, medium damage)/SN (sniper: bolt, heavy; the .50 Goliath is the semi exception)/L/S/G/P, `isLongGun(def)` (marksman or sniper: use it instead of checking `cat === 'marksman'`), `TTK_SCALE`, iron-sight transform, `damageAt` |
| `src/attachments.js` | 270 | `ATTACHMENTS` (8 categories: new ones go at the END of `ATT_CATS`, it's the network code order), `MAX_ATT` (5 per gun, enforced by `cleanAtt`), `optionsFor`, `gunDef(id, att)` (cached modified def), `encodeAtt`/`decodeAtt` |
| `src/classes.js` | 60 | Five custom classes (`fixClasses`, `loadoutOf`); stored as `fp.classes` by main.js, killstreaks shared. `game.loadout` = active class + `ks`. Picking a class on the loadout screen equips it. Loadout opened during spawn protection (`game.canSwapLoadout`) swaps in place on Done (`setLoadout(lo, swapNow)`, server `perks` message, `LOADOUT_SWAP_WINDOW`) |
| `src/gunsmith.js` | 280 | Gunsmith screen (`#gunsmith`): own WebGL renderer, orbit view, slot boxes, picker, `gunRatings` (the 6 bars). Opened by main.js `openGunsmith`; `testInRange` there |
| `src/tacgear.js` | 170 | Laser / weapon-light visuals: ONE pre-made SpotLight for your light, beams, glare, cone, enemy-light dazzle |
| `src/weapon.js` | 554 | WeaponController: viewmodel, ADS, spread (`spreadDeg`), fire, reload timing (ammo given at `clip.giveAt`), scope sway (`updateScope`) |
| `src/reloadanim.js` | 570 | `ReloadRig` (one per viewmodel slot): first-person reload clips. Type per gun (mag/pistol/belt/shells/break/revolver/rocket), points in gun space (`pts`), clip builders (`magClip`, `beltClip`...; variants via `choose`, pin one with `rig.force = {mag: 0}`), `CHARGE` per model kind, gun tilt `CANT` (+`bullpup`), `compile` (snappy timing: moves, holds, beats) |
| `src/reload3p.js` | 140 | `Reload3P`: other players' / bots' reloads on the soldier model (keyframes per type in arms space, `reachLeft` re-poses the left arm, mag follows the hand). Driven by snapshot `rl`/`rd`; built in `RemotePlayer.setWeapon` |
| `src/player.js` | 448 | Movement controller, `SPEEDS`, `HEIGHTS`, `playerHitboxes(pos, stance, yaw)` |
| `src/models.js` | 1536 | Procedural gun / soldier / grenade models. Gun builders `buildAR`, `buildAK`... (`BUILDERS`), `addSight`, `addAttachmentParts`, `buildGrenade` |
| `src/bots.js` | 799 | `NavGrid` (multi-level nav + A*), Bot AI, `BotManager`, `DIFF` difficulty table |
| `src/killstreaks.js` | 833 | `STREAKS` table + Killstreaks manager (earning, `use`, entities `tick_*`, gunship control, HUD, net) |
| `src/killcam.js` | 330 | Final killcam recorder/player (projectile chase cam; its own `Ragdolls` for the replay) |
| `src/ragdoll.js` | 300 | `Ragdolls` (spawn from a `buildSoldier` model, update, `LIFE`/`MAX`), verlet `Ragdoll` (`PTS`, `STICKS`, `MINS` joint limits, box collisions via `world.query`). Drawn as ONE `InstancedMesh` per `Ragdolls` (each body a 16-instance slot, per-instance colours; don't add per-body meshes). Remote deaths: `RemotePlayer.ragdolls` + `deathHit` (set from the kill message by game.js `deathPush`); dummies: `applyBulletDamage` |
| `src/fire.js` / `drops.js` / `glint.js` / `perks.js` | ~100 each | Fire patches + flames; dropped guns; scope glint; `PERKS` table |
| `src/targets.js` | 272 | `Dummy`, `RemotePlayer` (interpolation, stance pose, attachments, flags pt/bn/ar) |
| `src/world.js` / `terrain.js` | 333/409 | Box world (collision, raycast, `SURFACES`, `buildAt(dy, fn)` raises everything built inside by dy; box opt `clip` = player clip, skipped by `raycast`); heightfield `Terrain` (layers, quantised to 0.4 m; `buildMesh(region, material, {skip, smooth, skirt})` draws a cell range, used for the editor's chunks and the background; `surfaceY(x, z, smooth)` = height of that drawn surface), boulder/tree/bush/lamp |
| `src/buildings.js` | 625 | Building models ("art pass") laid over box-built buildings. A map wraps a building in `world.beginBuilding({id, model, style?, roofAccess?, rot?})` … `world.endBuilding()`: boxes/walls/stairs inside still collide exactly as before, but no grid meshes are made; World records them (roles wall/roof/floor/stairs/parapet/misc, walls with openings) and `buildBuilding` draws a model from `MODELS` (`STYLES` fed to `decorate`, plus `shrine`, `blockout` = the old look). Swap one: `OVERRIDES[id]`, live `swapBuilding(world, id, model)`. Style = the terrain's (no textures, flat-shaded vertex colours with `vnoise`, cell `PATTERNS` for bricks/planks/ribs); merged per material. Kit `house()` takes `id`/`model`/`style` (ids get `.a`/`.b` per side), and `fh`/`openings` for level-editor designs (level.js `sanitizeDesign`, `buildingCode`; editor `dialogDesign`). Keep visual-only detail a few cm off faces; rooftop clutter only on roofs nobody can reach, and none where players look across the roof (kiln house) |
| `src/maps.js` | 470 | `MAPS` registry, firing range, old Four Square, map helpers |
| `src/map_*.js` | 120–300 | One file per map: `kestrel`, `harrow` (terrain), `kiln`, `marrow`, `docks`, `offices`, `sirocco` (box-built), `frost`, `ruins` (terrain). `map_kit.js` = shared helpers (`kit(world, s)`: house (any floors; `stairwell` = switchback stairs + roof hatch, clear of doors), container, `car(x, z, alongX, color, model?)`, `tank(x, z, alongX, color)`, spawn... with the symmetry built in) |
| `src/vehicles.js` | 290 | Car / tank visuals: `CAR_MODELS` (sedan, hatchback, estate, pickup, suv, wreck), `CAR_LABEL`, `carModel`/`tankModel` (function models for `world.beginBuilding`, drawn over kit `car`/`tank` collision boxes, which are unchanged), `carAt(x, z)` (position hash → model, so every client sees the same car), `VB` vertex-colour batcher (merged per material). Local frame: front +x |
| `src/level.js` / `editor.js` | 721/1711 | Level format (`OBJ_TYPES`: fields/ints/choice/flags/doors/surfaceAuto; `DEFAULTS`; `sanitizeObject`) and `placeObject`, which builds each type: shapes (box/stairs take a building `model`), map-kit cover and `house` via `withKit` (rot → kit s/alongX, y via `buildAt`), terrain props, water, lamps, `iwall` (invisible wall: clip unless `solid`; editor-only marker). Saved levels: `LevelStore` (list in localStorage `fp.levels`, data in IndexedDB `fp-levels`; `migrate()` moves pre-46 saves). `L.bg` = background scenery ring (`BG_CELL` 1 m; old saves without `bg.c` had 4 m and go through `resampleBg`; `bgGrid`, `bgHole`, `makeBackground`, `backgroundTerrain`; no collision, null on old levels). `L.grass` = foliage-brush tufts `{x, z, s, t}` (no y: they stand on `surfaceY`; saved as b64 Int16 triples; `MAX_GRASS`; drawn by `grassMesh` as ONE InstancedMesh, shared geometry/material, so `dispose()` the mesh only). `buildLevel` merges all tree meshes per material (`mergeStatic`). `ENVS` (sky presets incl. light/wallColor), `KINDS` (all 9 terrain kinds). Editor: palette `TOOLS`/`BRUSHES`, terrain `layers` (playable + background) in `CHUNK` meshes (`touchTerrain` → `flushTerrain` rebuilds only brushed chunks live; `brushBackground`), foliage brush (`paintFoliage`: `PLANTS`, `spacingOf`, spatial hash `foliageIndex`/`folNear`, Shift erases; grass in `refreshGrass`, redrawn after terrain strokes), `drawBrush` (rings + cursor tag), `refreshProps` (property panel), `dialogBackground`. Selection: `selection` (all) + `sel` (primary, gizmo); `setSelection`/`toggleSelect`, box select `marquee`/`endMarquee` (`#ed-marquee`), group moves `groupStart`/`groupMove`/`groupEnd` (views shifted by `placeView`, rebuilt on release); `action` works on the whole selection. Live ground: `touchTerrain` records `live` bounds, `flushTerrain` → `followGround` moves grass instances and stroke-start `followers` (`restingObjects`, types in `FOLLOWS`). `removeBuriedSpawns` (top bar `data-ed="buried"`; ground = the cell top the game collides with). A new placeable = `OBJ_TYPES` + `DEFAULTS` + a `placeQuarter` case + a `TOOLS` entry. `rot` = quarter turns in 1° steps: `placeObject` builds at the nearest quarter (`quarterOf`) and turns the rest (meshes into a pivot group, boxes via `sliceTurned`); `NO_TURN` types skip that |
| `src/barrier.js` | 110 | `EdgeBarrier`: yellow holographic "DO NOT ENTER" panels at a level-editor level's edge (`world.edge`, set by `buildLevel`), faded in by the local player's distance; ShaderMaterial, no lights |
| `src/chat.js` | 110 | `Chat`: text chat box (`#chat` in index.html; Enter/T all, Y team; `tryOpen` from game.js keydown, releases pointer lock while typing, game.js skips `onUnlock`/`watchLock` while `chat.open`). Server `chat` case: `CHAT_MAX`/`CHAT_BURST`/`CHAT_EVERY`/`CHAT_STRIP`, relays `{t:'chat', id, name, tm, team, text}` to joined humans, `chatlimit` when rate-limited |
| `src/hud.js`, `effects.js`, `audio.js`, `projectiles.js`, `net.js` | small | as named |
| `src/vendor/` | n/a | three.js postprocessing (EffectComposer, UnrealBloomPass, OutputPass) with imports rewritten to `../../three.js` (the CSP blocks import maps). Don't edit |

## Where to tweak (grep these)
| Want to change | Where |
|---|---|
| A gun's stats | `weapons.js` → its key in `WEAPONS` (e.g. `  kv47: R({`). Check result with `npm run weapons -- kv47` |
| Global time-to-kill | `TTK_SCALE`, `SCALED_CATS`, `SMG_BOOST` in weapons.js (shotguns use `falloff`, unscaled) |
| Shotgun range | `falloff` + `spread` on the shotgun entries; verify with `npm run sim` |
| Grenades / lethals / tacticals | `GRENADES` in weapons.js (+ behaviour flags: `impact`, `cook`, `claymore`, `fire`, `bangs`, `effect`) |
| Attachments (stats, which guns get them) | `ATTACHMENTS` in attachments.js (`for` classes, `ok(base)`, `ids` whitelist, `apply(def)`). Visuals: `addAttachmentParts` / spec fields in models.js |
| Perks | `PERKS` (perks.js); effects are grep-able by perk id (e.g. `'quickload'`) |
| Specialist (perks instead of killstreaks) | perks.js `SPEC_KILLS`/`SPEC_ALL`/`fixSpec` (`loadout.sp = {on, perks}`, shared by all classes like `ks`); game.js `specialistKill`/`grantPerks`; killstreaks.js `onKill` + `renderHud`; server.js `perks` message with `sp:1` (checked against `pl.streak`, same `SPEC_*` constants) |
| Killstreaks | `STREAKS` (killstreaks.js); behaviour in `use()` + `tick_<kind>`; server: `KS_LETHAL` |
| Movement speeds | `SPEEDS` in player.js |
| Hitboxes | `playerHitboxes` in player.js (must match `buildSoldier` poses) |
| Arms / hands | models.js: `handSpots` (where hands go on a gun), `buildHand` (shared by both views), `poseSoldierArms` (third person: two-bone IK, once per gun from `RemotePlayer.setWeapon`), `buildArms` (first person) |
| Match rules | top of server.js (`MATCH_TIME`, `SCORE_LIMIT`, `REGEN_*`, `SPAWN_PROTECT`, `DROP_*`, `START_DELAY`, `RESTART_DELAY`); host defaults `HOST_DEFAULTS` in main.js. Team names `TEAM_NAMES` (server.js + game.js: Blue = team 0, Opfor = team 1) |
| Match start countdown / end banner | server phases `starting` → `playing` → `ended` (snapshot `startIn`); game.js `beginStart`, `goLive`, `updateBanners`, `END_BANNER`, `#match-banner` in style.css. Look-only input during `starting` (`gatherInput`); bots freeze in `Bot.update`. Weapon readying: `readyUp` (weapon.js) + `readyClip` (reloadanim.js) |
| Announcer voice | `tools/make-voice.js` builds `renderer/src/voicelines.js` (1.5 MB of base64: never Read it) from `SPEECH` (Windows speech) and `SAMPLES` (`tools/voice/*.wav`, Epic Stock Media announcer pack; `fx` none/dry). Played by `audio.voice(b64, FX[name])`; triggers in game.js: `beginStart` (TDM), `matchend` (VICTORY/DEFEAT), kill case (`multiKill`, `MULTI_KILL_GAP`: DOUBLE/TRIPLE_KILL), `onSnap` (`twoMinCalled`: TWO_MINUTES). New sample: copy into tools/voice, add to `SAMPLES`, rerun the tool |
| A building's look | its `model` / `style` where the map builds it (kit `house(..., {id, model, style})` or `world.beginBuilding`); styles in `STYLES`, cell patterns in `PATTERNS` (buildings.js). Visual only: check `C.hashAll()` is unchanged |
| Bot skill | `DIFF` in bots.js |
| Reload animations | reloadanim.js: `CANT` (gun tilt per type), clip builders, `CHARGE`, left-hand poses (`magGrip`, `baseHold`, `setupPoses`; segments say `pose: 'mag'`). Film one in the preview: `F = await import('/tools/reload-film.browser.js'); await F.film('kv47', {empty: true, force: {mag: 1}})` |
| Scope sway / glint | `updateScope` in weapon.js; constants at top of glint.js |
| Final killcam's best play | server.js `scorePlay`/`comparePlays` (ranking), `PLAY_GAP`/`PLAY_SPAN`, `notePlay` (kill message `kn` serial, `bp` = new team best), `finalPlay` (matchend `play`); killcam.js recorder `pending`/`clips`/`playFor`, `BEFORE_MULTI` |
| Bloom | `setupBloom` in game.js (strength/threshold); Settings toggle `bloom` |
| Thermal / night vision | `updateVision` in game.js (material swap, `nvOn`), `body.thermal` / `body.nvg` in style.css; thermal optic in `ATTACHMENTS`, `nvg` in `PERKS` |
| Explosion reach round corners | `blastProbe` in game.js (used by `explode` and killstreak blasts) |
| Burning | server.js `ignite` + burn loop in `tick`; fire patch numbers in `GRENADES.molotov.fire`, WP in `applyWP` |

## Architecture rules (easy to break)
- **Shooter decides hits, server owns health.** The shooting client traces bullets against `hittableTargets()` and sends `{t:'hit', target, dmg, w, head, burn?, dps?, bot?}`. The server validates (alive, teams, spawn protection, armor, banned weapons) in `applyDamage`. Never apply damage to players on a client.
- **Bots run on the host's client.** Their state goes in one batched `{t:'bstate', s:[...]}` per 20 Hz beat (`BotManager.outbox`); other messages carry `bot: id`; the server's `actorFor` maps that to the bot. Anything a bot does must be sent with `bot`. Careful: projectiles carry the Bot object as `bot`, killstreaks/fires the bot's id; `explode` accepts both (an id is looked up in `game.bots.bots`).
- **Things outliving their owner** (grenades, claymores, fire, killstreaks) need their weapon id in `EXPLOSIVES` or a `ks_` prefix, or the server drops the damage once the owner is dead.
- **Killstreaks / fire run on the owner's client** and are mirrored with `ks` / `ksu` / `ksfx` / `kshit` / `ksend` messages (relayed by the server, not echoed back). Scheduled things (mortar, airstrike, gunship orbit) are deterministic from their params.
- **Weapon defs:** always use `gunDef(id, att)` (attachments applied, cached), not `WEAPONS[id]`, for anything a player holds. Stock guns have iron sights (set in weapons.js at load); optics are attachments.
- **Snapshot fields** (server `tick` → `players[]`): `w` weapon, `at` attachment code, `a` ads, `pt` spawn-protected, `bn` burning, `ar` armored, `b` bot, `rl`/`rd` reloading (1 tactical, 2 empty, 3 shells) and its length (sent in `state` by net.js `sendState` and bots.js). Add new per-player state here and read it in `RemotePlayer.push` (targets.js). Snapshots are **deltas**: each entry is `id` plus the fields that changed since that client last got them (`p.sent`), with `full: 1` every `FULL_EVERY` s and on join; game.js `onSnap` merges them into `this.roster`. So always send a field explicitly (0 / '' rather than leaving it out). net.js skips an unchanged `state` for up to 1 s.
- **Maps** are rotationally symmetric: features placed for `s = ±1` with `(x, z) → (-x, -z)`; `meta.symmetry: 'rotate'`, bot `lanes` are written for team 0. Spawns: `world.addSpawn(0|1|'any', x, y, z, yaw)` (`'any'` = shared). `Game.chooseSpawn` picks the one furthest from enemies and out of their sight.
- **Adding a root-level file**: add it to `build.files` in package.json or the exe won't include it. If the main process loads it before/instead of the updater, add it to `SHELL` in tools/release.js (changes then ship as a new exe).
- **Auto-update kinds**: a file not matched by `ASSET` in tools/release.js is critical (restart + play lock). Only make a file an asset if no critical file depends on new exports from it. `.gitattributes` keeps files byte-exact (`-text`) so manifest hashes match the exe on every machine.
- **Never add/remove lights at runtime.** A change in the light count recompiles every lit material (0.5 s+ freeze). Flashes use the pool via `effects.light(pos, color, intensity, distance, life)`; fire patches share `Fires.lights`. Static map lights (lamps) are fine.
- **Build number**: `npm run dist` sets `BUILD` in `renderer/src/build.js` first (`predist` → tools/bump-build.js: 38 + commit count, +1 with uncommitted changes, so a release and a local build of the same commit agree). The server refuses a `join` whose `build` differs from its own (`reject` message), so a player must run the host's exe.
- **Secret streak (MOAB)**: `SECRET` in killstreaks.js, `MOAB_KILLS` in server.js: 75 kills without dying ends the match for the caller's team. The user wants players to have no hint of it: never add it to `STREAKS`, menus, the loadout screen, the README or any in-game text shown before it's earned.

## Checklists
- **New gun:** entry in `WEAPONS` (copy a sibling in the same class factory; `model.kind` must be a key of `BUILDERS`) → README class table. Optics only work if `model.kind` is in `OPTIC_KINDS` (attachments.js).
- **New grenade:** `GRENADES` entry → any new behaviour in projectiles.js (`detonate`) / game.js (`explode`, `throwGrenade`) → model branch in `buildGrenade` → if it hurts after the thrower dies, add to server `EXPLOSIVES`.
- **New map:** `src/map_<id>.js` exporting `build<Id>(world)` (use `map_kit.js`; copy a similar map) returning `{name, lanes, symmetry, sky, fog, sun, light?, dummies: []}` (`light` = per-map hemi/sun intensity and colours; terrain maps can set `T.wallColor`, kinds include snow/jungle/mud/ice) → register in `MAPS` (maps.js), `hostMaps()` (main.js), `BUILTIN_MAPS` (server.js) → wrap each building in `world.beginBuilding/endBuilding` with a model (or use kit `house`) → run the map check (below) → README Maps section.
- **New killstreak:** `STREAKS` entry → case in `Killstreaks.use` (+ `tick_<kind>` / entity build if it persists) → name in `KS_WEAPON_NAMES` if it deals damage → server `KS_LETHAL` if its explosions should one-shot.

## Testing in the browser preview
`preview_start {name: "renderer-static"}` then navigate to `http://localhost:8123/renderer/index.html`. Use the helpers:
```js
const P = await import('/tools/preview.browser.js?v=' + Date.now());
await P.range({ primary: 'kv47' }); P.step(60); P.aimAt(game.dummies[0].center()); P.shoot();
const sent = P.fakeMatch();   // fake match; inspect the messages the client would send
const M = await import('/tools/map-check.browser.js?v=' + Date.now()); await M.checkMap('kiln');   // re-imports map_<id>.js fresh; reload the page after editing map_kit.js / terrain.js
// key results: worstSpawnSeenPct, enemySpawnPairsInSight (want 0), unreachableSpawns, sightlines.over40mPctOfPairs, lanes
```
- Buildings: `V = await import('/tools/building-view.browser.js?v=' + Date.now()); await V.load('marrow'); V.list(); V.look(id); V.swap(id, 'blockout')` (show the pane to screenshot; `V.stop()` gives the game its loop back). After any building/map visual change, `C = await import('/tools/collision-hash.browser.js?v=' + Date.now()); await C.hashAll()` must give the same hashes as before (collision unchanged).
- The pane is usually hidden: **frames don't run**, so call `P.step(n)`. Screenshots of a hidden pane are stale. To check rendering, step, then copy `game.canvas` into a 2D canvas in the same JS call and read pixels.
- `window.game` is the Game. Pointer lock never works in the pane (the "Click to play" prompt shows); `P.range` sets `forceInput`.
- Server behaviour: `npm run test:server`, or a short node script that `require('./server.js')` and connects with `ws` (see tools/server-test.js).
- Map fairness targets used so far: everything reachable, all lanes walkable for both teams, spawn seen-from % similar for both teams (worst spawn ≤ ~15%), no enemy spawn pairs in sight, and few clear sightlines over 40 m on small maps (current: sirocco 2.4%, offices 3.5%, marrow 4%, docks 6%, ruins 8%, frost 12%).
