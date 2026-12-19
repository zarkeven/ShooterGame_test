# Clank War (prototype)

A semi-realistic, modern-military-style first-person shooter prototype. It's built on Three.js and packaged with Electron into a single Windows `.exe`. The same exe plays the firing range offline, hosts LAN matches (with a built-in server) and joins them.

## Running

| What | Command |
|---|---|
| Play from source | `npm start` |
| Build the standalone exe | `npm run dist` → `dist\ClankWar.exe` (portable, no installer) |
| Build an unpacked folder (faster) | `npm run dist:dir` → `dist\win-unpacked\Clank War.exe` |
| Dedicated server (no client) | `node server.js [port]` (default 27015) |

**F11** toggles fullscreen.

**No developer console.** DevTools is disabled for everyone, and the game blocks the other ways in:
- Its shortcuts (**F12**, **Ctrl+Shift+I**, **Ctrl+Shift+J**, **Ctrl+Shift+C**) kick you from the match, show "Nice try." and close the game. Everyone else sees "*name* was kicked: developer console" in the killfeed.
- Starting the exe with a debugging switch (`--remote-debugging-port`, which `chrome://inspect` needs, or `--inspect` / `--debug` and the like) only shows "Nice try.": the game never opens, so there's nothing to inspect.
- `NODE_OPTIONS`, the Node debugger and `ELECTRON_RUN_AS_NODE` are switched off inside the exe, and an edited copy of the game's files won't load.
- If DevTools, a debugger or any extra page shows up while the game runs anyway, you're kicked and the game closes.

If the game ever can't capture the mouse (Windows only allows it right after a click, and not for about a second after you release it with Esc), you get a **Click to play** prompt instead of a free cursor. Click anywhere to take control, or press Esc for the menu.

**During a match the mouse stays inside the game window**, menus included, so it can't drift onto another monitor. The window lets go whenever it loses focus (Alt+Tab, the Windows key, clicking another app), when it's minimized, and when you leave the match. It uses Windows' own cursor clipping through a small PowerShell helper (`cursorclip.js`), so there's nothing extra to install.

## Updates

Download **ClankWar.exe** from the [releases page](https://github.com/zarkeven/ShooterGame_test/releases/latest). Every change to the game is published there as a new build, and your copy updates itself **when you open it** (it never checks again until the next launch). The main menu shows what's happening under the title.

- **Models, maps, buildings, sounds, animations and menu styling** update on the spot. Usually they're in before the menu appears; if they take longer, the menu refreshes itself for a second once you're on it (it waits if you're already in a match).
- **Weapon balance, match rules, netcode and the rest of the game** download in the background, then the menu says **Restart the game to apply it**. Until you restart, the Firing Range, hosting, joining and the Level Editor are locked. **Restart now** does it for you.
- Changes to the **game program itself** download a whole new ClankWar.exe (about 70 MB, saved next to yours as `ClankWar-update.exe`) and ask for a restart the same way. **Restart now** starts the new one, which then replaces your ClankWar.exe (same name, same folder) and tidies up after itself on the next launch. If you close the game instead, the download is kept and the next launch asks again. If the folder can't be written to, the menu offers a link to download the exe yourself.

Everyone in a match needs the same build: the host turns away anyone on a different one, so all players should open the game (and restart if asked) before playing. Updates are signed, so the game only installs builds published from this repository, and the downloaded files are checked every time the game starts. Copies older than build 39 don't have the updater: download the exe once by hand. Downloaded files live in `%APPDATA%\Frontline Protocol\updates` (log: `update.log`); deleting that folder just makes the game download them again.

## LAN play

1. One player clicks **Host LAN Match**. The menu shows their LAN IP(s).
2. Everyone else types that IP and clicks **Join**.
3. The first time the host runs it, Windows Firewall asks whether to allow the app. Allow it on **Private networks**. The server uses TCP **27015**.
4. Everyone must run the **same build** as the host. The build number is under the title on the main menu, and every new exe gets a new one. Joining a host on a different build is refused with both build numbers shown: get the host's `ClankWar.exe`.

**Host screen.** **Host LAN Match** opens a setup screen. **Select Game Mode** (Team Deathmatch, **Zombies · Rounds** or **Zombies · Endless**, see [Zombies](#zombies)) and **Select Map** (Kestrel Canyon or any saved custom level) each open a list. Set **# of players** (2–24, always even, so 12 = 6v6), **Victory score** (kills to win) and **Time limit** (minutes), the AI fill and difficulty, and the **Allowed weapons** classes. Allowed weapons apply to everyone: a gun from a class that's off is swapped for an allowed one when you spawn, it's marked "not allowed in this match" in the loadout, and the server ignores its hits. At least one primary class other than Dev must be allowed. **Start Game** (bottom right) starts the server and drops you in. Everything is remembered for next time.

**AI fill:** with **Fill empty slots with AI** ticked (the default), every hosted match is filled to the **# of players** you picked (6v6 by default). Bots take the empty slots, and one bot leaves whenever a human joins that team. Pick **Easy / Normal / Hard** next to the checkbox. The host's game runs the bots, because it has the map geometry for pathfinding and line of sight. They go through the server like real players, so they score, die, show on the scoreboard as `BOT` and appear in the killfeed. Bots path around the map on a nav grid built from the map itself. Every step, ledge and drop on it is checked against the real walls and floors the way your own movement works, so they take only stairs, climbs and drops a player could, don't route onto crate corners or past the foot of a staircase they'd stumble up, and don't drop through railings. A bot that stops getting closer to where it's going for 2.5 s gives up on that route and picks another. Bots hunt and investigate gunfire, react to damage, strafe and burst-fire with aim that tightens the longer they track you, reload, knife you if they get behind you at close range (otherwise they shoot), and are blinded by flashbangs and can't see through smoke. A stun grenade hits them like a player: 45% movement speed, very slow turning and aim that can't settle for the whole stun, plus a delayed reaction and longer pauses between bursts. **Hard** bots react faster and notice more than Normal, but they no longer snap-aim. In a 20 m duel test their median time to kill went from 1.30 s to 1.57 s (Normal is 1.88 s). Bots spawn with a random gun from **every class in the game** (rifles, marksman and sniper rifles, SMGs, shotguns, pistols and launchers) and re-roll on each respawn. Bots only get guns from the **Allowed weapons** classes on the host screen. **Dev** is unticked by default, so nobody gets the developer gun unless you tick it. Each class fights its own way. Shotgun and SMG bots push in close. Marksman bots hold back, see further and wait for their aim to settle before a shot (working the bolt on the Warden). Launcher bots aim at your feet, lead the arc of the grenade launcher, never fire point-blank, and switch to a pistol when you get within about 9 m. If the host leaves, their bots leave with them. A standalone `node server.js` has no bots. Tune them in `renderer/src/bots.js` (`DIFF`).

Mode: **Team Deathmatch** on any of eleven maps, picked on the host screen: **Glasshouse Offices**, **Kiln Yard**, **Redwater Crossing**, **Marrow Street**, **Saltmarsh Docks**, **Sirocco**, **Kestrel Canyon**, **Verdant Ruins**, **Ashfield Line**, **Frostline Station** and **Harrow Peaks**. By default the match ends at **75 kills or 15:00** (set on the host screen), and a new match starts automatically 19 seconds later. The two teams are **Blue** and **Opfor** (orange). Teams auto-balance, there's no friendly fire, health regenerates after 4 s, and you respawn after 3.5 s at the spawn farthest from enemies. You can switch teams from the pause menu.

**Match start.** Every match opens with a **6-second countdown**. Everyone is already spawned but frozen: you can look around and change class (B), but you can't move, shoot or throw, and nobody can take damage. A banner shows the mode, map, score limit, time limit and your team, and the announcer calls out "Team Deathmatch" while you ready your weapon (charging handle, bolt, slide or pump). The last three seconds beep, then **GO**. Your spawn protection starts at GO, not when you spawned. Players who join mid-countdown get the rest of it. Bots stand still until GO.

**Announcer.** Besides "Team Deathmatch" at the start, the announcer calls **"Two minutes remaining"** as the clock passes 2:00, **"Double kill"** and **"Triple kill"** when you chain kills (each within 4 s of the last), and **"Victory"** or **"Defeat"** at the end (a draw has no call). Multi-kills also show a DOUBLE KILL / TRIPLE KILL toast.

**Match end.** The result (**VICTORY**, **DEFEAT** or **DRAW** with the score) fills the screen for 3.5 s. Nobody can do anything. Then the final killcam plays, then the result and scoreboard until the next match.

**Final killcam.** When a match ends, the **winning team's best play** of the whole match is replayed from the killer's eyes after the result banner, under a "BEST PLAY" banner. Bots count. On a draw, it's the better of the two teams' best plays. Everyone sees the same play because the server picks it. A play is one player's run of kills, each within 4 s of the one before (like the announcer's double and triple kills), spanning at most 6 s from first kill to last. Plays are ranked like this:
1. **Most kills** in the run (a triple kill beats any double, and a double beats any single kill).
2. **Most kills from one explosion.** A two-kill grenade beats a two-kill gun streak. With no multi-kill in the match, a lone explosive kill beats a lone gun kill.
3. **Tightest**: the shortest time from first kill to last.
4. **Most headshots.**
5. **Most recent.**

Killstreak kills (mortar, airstrike, gunship and so on) never count as a play.

The replay starts a little before the first kill (about 4 s for a single kill, 2.5 s for a multi-kill) and plays for **2 s after the last**. It slows to 35% speed around the last kill and dips briefly around the others. It shows the killer's gun, aim, shots and each victim going down. The banner names the killer and the weapon, and the victim for a single kill, or **DOUBLE KILL**, **TRIPLE KILL** and so on for a multi-kill. **Explosive kills** (Pike RL, Thumper, frag, sticky and impact grenades) follow the projectile instead: the camera rides behind it from launch to impact, then holds on the blast, and goes back to the killer's eyes if more kills follow.

Every client records the last 15 s of what it saw and keeps a copy of each team's best play so far, so a play from early in the match still replays at the end. If the play ended the match, the game keeps recording for 2 s past it, and everyone stays as they were except the last victim. If there's nothing to show (no kills, or you joined after the play happened), it goes straight to the results.

**Chat.** In any match (Team Deathmatch, both Zombies modes, hosted custom levels) press **Enter** or **T** to chat to everyone, or **Y** to chat to your team only (in Zombies that's every survivor). **Tab** in the box flips between All and Team, **Enter** sends, **Esc** cancels. While the box is open the game ignores your keys and releases the mouse, and it takes the mouse back when you send or cancel (Esc in the box doesn't open the pause menu). Messages appear bottom left with the sender's name in their team colour (Blue, Opfor orange, Survivors green) and team messages marked **[Team]**; they fade after about 9 s, and opening the box shows the recent history. Joins and leaves show there too (as well as in the killfeed). A message is at most 120 characters, and you can send 4 in a row, then one every 1.5 s; send faster and the box says how long to wait. Bots never chat.

## Zombies

Co-op against a horde. Pick **Zombies · Rounds** or **Zombies · Endless** as the game mode on the host screen. Everyone who joins is a **Survivor** on the same team; the zombies are AI run by the host's game (the zombie count follows the number of survivors, so the player count, score, time and AI fill settings are hidden). It works solo too: host it and play alone.

- **Rounds** runs only on maps made for it (**Hollow Farm**). Each round sends a wave that grows every round (10 zombies in round 1 for one survivor, half as many again per extra survivor), and zombies get tougher each round (100 HP in round 1, +40 a round up to round 10, then +10% a round). Clear the wave to get a **12-second break**. If you go down, you stay down until your team clears the round, then everyone comes back. The HUD shows the round, zombies killed and zombies left.
- **Endless** runs on Hollow Farm and every other map. One stream of zombies that never stops and gets bigger, faster and tougher every 45 s. If you go down, you're back after **20 s** as long as a teammate is still standing. Grenades are restocked every 90 s. The HUD shows how long you've lasted.
- The match ends when **every survivor is down at once** (OVERRUN: how far you got, then the scoreboard), and a new one starts automatically. There's no score or time limit.

**Zombies.** They hunt the nearest survivor along real paths (through gates and gaps, over low walls and up stairs) and claw you at arm's length: a short wind-up, then 30–35 damage, so three or four swipes put you down (health still regenerates). Some shamble, some jog, some **run**, and from round 4 some **tactical sprint**, faster than you can run. Runners appear from round 2, and every round has more of the fast ones. Zombie deaths stay out of the kill feed, and zombies have no spawn protection.

**Points** are the currency, shown bottom left and as your Score on the scoreboard. You start with **500**. Every hit on a zombie gives **+10**, and a kill gives **+60** more (+100 for a headshot kill, +130 with the knife). Spend them by holding **G**:
- **Wall guns**: a chalk outline of a gun on a wall with its name and price. Shotguns cost 750, SMGs 1000, rifles 1200, marksman rifles 1400, sniper rifles 1500, machine guns 1700. Buying a gun you're already carrying buys a full load of its ammo for half the price.
- **The mystery box** (the glowing crate with question marks): **950 points** for a random gun from every class (never the developer gun, and never a class the host turned off). It spins for a moment, then you have 8 s to hold G and take the gun before the box keeps it.

A bought gun goes into your empty slot, or replaces the gun in your hands if both slots are full. You **start with a pistol** (the pistol from your class, or the default one) and a knife, and you get the same again when you come back from being down. Your grenades come back between rounds; ammo doesn't, so buy it at the walls. **Killstreaks are off** in Zombies (and Specialist perks with them). On maps not made for Zombies (Endless), a box and four gun boards stand by the survivors' spawn.

## Movement

Each gun's mobility multiplies these speeds (for example, an AR-4 is 92%):

| Movement | Speed (m/s) |
|---|---|
| Walk, weapon ready | 5.0 |
| Backward | 65% of walk |
| Pure strafe | 85% of walk |
| Aim down sights | walk × the gun's ADS mobility (about 2.8–3.0) |
| Sprint | 7.8 |
| Tactical sprint (a few seconds) | 10.0 |
| Crouch | 2.5 |
| Prone | 1.0 |

On the ground you reach full speed and stop instantly, with no acceleration ramp. The heaviest guns (like the .50 AMR) are too slow to slide with. The numbers live in `SPEEDS` in `renderer/src/player.js`.

## Controls

| Key | Action |
|---|---|
| WASD | Move |
| Shift | Sprint. Double-tap for tactical sprint (faster, gun up, slower sprint-to-fire). **While aiming a marksman or sniper rifle: hold breath** (steadies scope sway for ~4 s) |
| Space | Jump. Vault low walls and windows (≤1.3 m). Mantle ledges up to 2.3 m (also automatic in the air while holding W), including a rock you're only touching with a shoulder, and ledges where the ground keeps rising past the edge (you land on the higher ground) |
| C / Ctrl | Crouch. Slide while sprinting |
| Z | Prone |
| Mouse 1 / Mouse 2 | Fire / Aim down sights |
| R | Reload (tactical vs empty reload, shell-by-shell for tube shotguns) |
| X | Toggle fire mode (auto / burst / semi where available) |
| 1 / 2 / Mouse wheel | Primary / Secondary |
| 3 | Knife |
| V (or F) | Quick melee |
| Q (hold) | Tactical grenade (Stim: use) |
| E (hold) | Lethal grenade. Hold to cook the frag (it *will* go off in your hand) |
| G (hold) | Pick up a dropped gun: swap it for the one in your hands (ammo from the same gun is picked up just by walking over it) |
| N | Night vision on/off (needs the Night Vision perk) |
| 4 | Use your earned killstreak (for strikes: aim, click to call it in, 4 to cancel) |
| B | Loadout and classes (applies instantly in the range, on next spawn in a match; while testing a Gunsmith build, back to the Gunsmith) |
| Tab (hold) | Scoreboard |
| Enter or T / Y | Chat to everyone / to your team (in a match; **Chat** under [LAN play](#lan-play)) |
| Esc | Pause |

**Graphics.** Lights, muzzle flashes, explosions, fire and tracers glow with **bloom**. Turn it off under Settings → Bloom if it costs too much frame rate.

## Maps

**Firing Range** (offline)
- Shooting lane with dummies at 10/25/50/75/100/150 m, including standing, crouched, strafing and sprinting dummies. Every dummy shows its HP, last damage, shots-to-kill and measured TTK, and it respawns and regenerates.
- Hitmarkers: white for a hit, yellow for a headshot, red for a kill, blue when a tactical affects someone. Each has its own sound: a hard tick for a hit, the tick with a high "tink" for a headshot, and a heavy thump with a bright two-note chime for a kill. Floating damage numbers appear too.
- Movement course: 0.45 m step, 0.9 m and 1.2 m vaults, a window vault, 1.6/2.0/2.3 m mantles, a 3.0 m wall that's too high, a 1 m slide-under tunnel, a tower with stairs, and a crate mantle-chain.
- Explosives yard: a ring of dummies around a blast centre, bounce walls, a cover-occlusion test and long-range rocket targets.
- CQB room for shotguns and the knife.
- Infinite reserve ammo, and grenades refill after 3 s.

**Kestrel Canyon** (LAN). A natural canyon map: a heightfield of rock, dirt, sand and dry grass with birches, scrub and boulders, inside an irregular canyon wall instead of a square fence. It's **rotationally symmetric** (everything at one point also exists at the opposite point), the usual way to make an organic map fair. Both teams get the same mix of terrain, but each outer lane changes character halfway.

- **Spawns**: raised plateaus (2.4 m) at the west and east ends. A boulder screen shields the spawn points, and rock outcrops split the lip into three exits (centre, north, south). Each team also has a second spawn in its village house, and two shared spawns sit in the shelf huts. The game picks the one furthest from enemies and out of their sight. No spawn is seen from more than 16% of the map.
- **Mesa** (centre, 4.8 m): high ground reached by wooden stairs on one face or a boulder scramble (climb from rock to rock) on another.
- **Cave**: runs through the mesa: a winding north–south tunnel, an offset side tunnel from each team's side, and a sunken, lamp-lit chamber in the middle (floor −0.8 m) with crates and sandbags.
- **Mid valley**: open ground around the mesa with birch groves, boulders and scrub.
- **Ridges**: jagged rock ridges (3–6 m) separate mid from the outer lanes. Each has a gap and a low section (2 m) you can climb over.
- **Outer lanes**: a meandering dry riverbed (−0.8 m, with sloped banks) crossed by two wooden bridges. One half has a **village**: a two-storey house whose roof (6.7 m) is reached by exterior stairs, a hut, and a market shelter. The other half has a **cliff shelf** (3.2 m) with two huts, reached by a ramp or wooden stairs from the riverbed.

All the terrain maps (Kestrel Canyon, Harrow Peaks, Frostline Station, Verdant Ruins and Ashfield Line) use the same ground as the Level Editor: 0.5 m squares, smooth slopes with no terraces, and ground colours that fade into each other. You walk on the drawn ground to within a few centimetres. Hills, banks, drifts and mounds are smooth; cliffs, ledges, the mesa, trench walls and temple tiers are still sheer rock you have to climb or mantle. A few spots changed with it: the moat and river on Verdant Ruins have sloping banks you can walk in and out of, Kestrel's riverbed and Ashfield's sunken lane have smooth banks instead of steps, and rock outcrops and snowdrifts are rounded.

**Competitive checks**
- **Timing:** shortest sprint from a spawn to the centre line is 8.6 s through mid, 8.7 s to the cave or mesa top, and 9.1 s through either outer lane. The outer lanes are the slightly longer flanks, and both teams get identical numbers.
- **Spawn safety:** no spawn can see the other, and no reachable point on a team's own half can see into the enemy spawn.

**Kiln Yard** (LAN). A small close-quarters map, 64 × 48 m, in an old brickworks courtyard. Best for 4v4 to 6v6. Rotationally symmetric like the others.
- **Kiln house** in the middle: brick walls with a door on every side, one window per long wall, and the kiln, its chimney and crates inside as cover.
- **Lanes**: north and south lanes broken up by shipping containers, a low wall, sandbags, brick piles and crate stacks. You can climb crates onto one container on each side for a raised spot.
- **Multiple spawns**: each team has two shielded spawn areas (a west or east one, and a corner one), and two shared spawns in the middle of the long walls can go to either team. The game picks the spawn point furthest from enemies and out of their sight, so spawns move with the fight. Every spawn point has a wall or container between it and the open lanes.
- **Checks**: everything is reachable on foot, and all bot routes are walkable for both teams. The average clear sightline is 18 m, and only about 1% of random pairs of standing spots can see each other more than 40 m apart (thin lines through doorways). Spawn points can be seen from 7–21% of the map, the same for both teams.

**Glasshouse Offices** (LAN). An indoor two-floor office, 64 × 40 m, best for 4v4 to 6v6.
- A central atrium is open through both floors, with stairs up its north and south sides and corner stairwells as a second way up.
- Downstairs: reception, a meeting room, cubicles and kitchens. Upstairs: corner offices, cubicles and a server room full of racks.
- Cubicle partitions are 1.3 m, so they cover you when crouched and you can see over them standing.
- Spawns: each team has the ground-floor lobby and its upstairs corner office, and the shared spawns sit behind the kitchens.
- Checks: average sightline 25 m. Spawns are seen from at most 11% of the map, about 3.5% of random sightlines are over 40 m, and atrium columns and a longer lobby shield break up the long floor lines.

**Marrow Street** (LAN). A city block, 100 × 64 m, mid range, best for 6v6.
- A main street runs past a plaza with a fountain, lined with wrecked cars, barriers, a box truck and street furniture.
- Two-storey buildings line both sides, all enterable, and two have roof access. Alleys lead to back lanes along the walls.
- Spawns: each team has a barricaded street end and the inside of its corner building, and the shared spawns sit in the alley mouths.
- Checks: average sightline 28 m. The main street is the long lane, and the alleys and back lanes are the close routes. Spawns are seen from at most 12%. A longer street barricade and a wreck by the plaza cut the street sightlines.

**Saltmarsh Docks** (LAN). A harbour at night, 110 × 72 m, best for 6v6.
- It's moonlit with lamp posts. A central warehouse has big doors at each end and crates inside.
- The container yards include two-high stacks you can climb with crate steps. The quays have crane gantries, a forklift and dark water beyond.
- Spawns: each team has a container-shielded yard and a quay corner, and the shared spawns sit in pockets on the quays.
- Checks: average sightline 28 m. The quays and the yard diagonals are the long lines, broken by extra quay containers and crates. Spawns are seen from at most 15%.

**Sirocco** (LAN). A sun-baked desert town, 116 × 84 m, of sandstone streets and adobe houses. Best for 5v5 to 6v6. Rotationally symmetric like the others.
- **Three ways across**: your **long street** (through your own gate, whose double doors stand open), **mid** (a wide street split down the middle by a wall with one open door), and the **far street**, which ends at the enemy's gate.
- **Plazas**: each team has a raised plaza (1.2 m, stairs on two sides) by its spawn, at the far end of the enemy's long street. It has crates, a well, palms and a corner house.
- **Between the streets**:
  - a two-storey through-house and a market hall (doors at both ends) let you flank mid;
  - a closed house has windows over mid and stairs inside up to a roof hatch, entered from a dead-end alley;
  - an alley at the enemy's end links mid to the plaza.
- **Spawns**: each team has a walled courtyard (a shield wall blocks the view in from mid) and two points in its plaza corner. Two shared spawns sit in pockets on the outer edge of the streets.
- **Checks**: everything is reachable, all bot routes are walkable for both teams, no spawn is seen from more than 7% of the map, and no enemy spawns can see each other. Only about 2.4% of random sightlines are over 40 m, mostly the line through the mid door.

**Verdant Ruins** (LAN). A jungle temple, 140 × 100 m, best for 6v6 to 8v8.
- A four-tier stepped temple (2 m tiers you can climb anywhere) has stone stairs up the east and west faces to a pillared shrine 8 m up.
- A walkable moat and a river split the field, with bridges over both. Ruined walls, pillars, rubble mounds and dense jungle fill the rest.
- Spawns: each team has a walled west/east edge and a corner, plus shared spawns in two other corners.
- Checks: average sightline 36 m. Spawns are seen from at most 5%.

**Frostline Station** (LAN). An arctic research outpost, 150 × 100 m, the long-range map, best for 6v6 to 8v8.
- Rolling snow hills surround a frozen lake in the middle (open ice: cross it quickly).
- Each side has a two-storey lab, a bunk hut, a radar dome on a platform, fuel tanks and an antenna mast.
- Grey rock outcrops and snow-capped pines break up the field.
- Spawns: each team has the area behind its lab and a corner, and the shared spawns sit on the north and south edges.
- - Snowdrift ridges (2 m, climbable) cross the middle field as cover.
- Checks: average sightline 43 m, like Harrow Peaks. Spawns are seen from at most 9%.

**Ashfield Line** (LAN). A Great War trench line in the mud, 144 × 96 m, under an overcast sky. Best for 6v6 to 8v8.
- **Your side**: you spawn in the reserve trench at the back. Three zig-zag communication trenches lead forward to the fire trench, which runs along a low crest. Behind the crest the ground falls away to the support area and the reserve trench, so no man's land can't see into them.
- **Fire trench**: fire bays with timber firing steps and a sandbag parapet. Stand on the top step to shoot over the parapet, or climb over it. Earth traverses split the bays, and the trench steps round behind them, so one grenade or one burst can't sweep the whole line. Two dugouts open off its back wall. Each is timber-framed and plank-lined with a beamed ceiling, and each has a back way out up a ramp. Three sally ramps lead out of the front.
- **The look**: every trench wall is held back by revetments of planks, corrugated iron or woven wattle on posts. There are duckboards on the floors, standing water in the low spots and ladders on the back walls.
- **Getting out**: trench walls are 2 m, so you can mantle out anywhere except over sandbags. From a firing step you can climb over the parapet. Ramps lead out at the sally ports, the dugouts and the reserve trench.
- **No man's land**: a mine crater in the middle (3.2 m deep), shell craters with water in the bottom, spoil heaps, shattered trees, broken walls and a derelict tank on each side.
- **Barbed wire**: a wire belt runs in front of each fire trench. You can't climb or walk through it, but bullets and grenades pass through. There are gaps at the sally ramps and the sap.
- **Crossing routes**: a sunken lane along each flank joins the two fire trenches' ends, with sandbag barricades along it. A sap (a shallow trench) runs from each fire trench out towards the mine crater. The sally ramps lead through the wire gaps.
- **Support area**: a ruined farmhouse and a ruined barn, craters and dead trees.
- **Checks**: everything is reachable and all bot routes are walkable for both teams. No spawn is seen from more than 3% of the map, and no enemy spawns can see each other. About 14% of random sightlines are over 40 m, a little more than Frostline (12%): it's open ground, but the crests, craters and heaps break it up.

**Redwater Crossing** (LAN). A river crossing at the edge of farmland, 124 × 84 m, best for 5v5 to 6v6. The only **asymmetric** map: the two sides are built differently on purpose, and each has its own strengths instead of a copy of the other's. Its props (vehicles, hesco, tents, hay bales, hedges, trees and so on) come from the Level Editor's model library.
- **Blue: the firebase** (west). A camp on a raised terrace (2.2 m) behind a hesco wall, with an HQ hut, tents, a Quonset hut, a watchtower and a motor pool. Three gates lead out, each with concrete T-walls inside so nobody can see in through it. The wall is head-high except for low firing steps beside the gates. Below the terrace a short bank leads down to the west bank: a checkpoint on the road, a forward supply dump (two containers), sandbag nests and rock outcrops. **Blue's strengths:** height over the centre, and the south ford. **Its cost:** its side of the river is the more open one.
- **Opfor: the farm** (east). A two-storey farmhouse on the road, a two-storey mill and its silo by the north bridge, a barn, an orchard, a roofless pump house on the bank, and small fields boxed in by 2 m hedgerows you can't see over. A broken-down lorry blocks the farm road, so nobody on the bridge can look straight down it. A grassy knoll in the north-east field gives Opfor some height. **Opfor's strengths:** hard cover, rooms to fight from, the north bridge (watched from the mill's upper windows), and a shorter walk to both bridges.
- **The river** runs north to south just east of the middle. It's 2 m down with sheer clay banks (you can mantle out anywhere) and knee-deep water. Fallen trees lie across it, and it has three crossings:
  - **North: an old stone bridge.** It has parapets you can crouch behind, and you can walk underneath it. The mill covers it, so it favours Opfor.
  - **Centre: the road bridge.** A wrecked convoy lorry and barriers sit on it. It's solid down to the riverbed, so the river can't be walked under it. Neutral.
  - **South: a shallow ford.** An open gravel bar with reeds. The terrace's south corner covers it, so it favours Blue.
- **Spawns**: Blue behind the HQ and in the firebase's north-west and south-west corners. Opfor behind stone walls at the farm's east end and in the north-east and south-east fields. Shared spawns sit in the far south-west and north-east corners, each behind its own screen.
- **You can't climb tall props.** Anything over 1.6 m (vehicles, containers, tents, the hesco wall, hedges) can't be mantled onto. Low cover (sandbags, crates, hay bales) and the rock outcrops can.
- **Balance checks** (map check with a per-team section, plus bot matches):
  - Everything is reachable and every bot route is walkable for its team. No enemy spawns can see each other. Spawns are seen from 4.4% of the map on average for Blue and 3.7% for Opfor (worst single spawn 7%).
  - Walking from spawn: to the north bridge, Blue 72 m and Opfor 66 m. To the road bridge, Blue 66 m and Opfor 62 m. To the ford, Blue 67 m and Opfor 69 m.
  - **High ground**: of the clear sightlines between the two halves, Blue is the one 1 m or more higher in 34% and Opfor in 18%. **Openness**: near the crossings, 50% of pairs of spots on Blue's side can see each other, against 24% on Opfor's. Height for Blue, cover for Opfor.
  - About 7.4% of random sightlines are over 40 m, between Verdant Ruins (8%) and Saltmarsh Docks (6%).
  - **Bot matches** (5v5, hard bots): the last version finished 56–47 for Blue (54%). The same test on Verdant Ruins, which is perfectly symmetric, finished 76–60 for Blue (56%), so the test itself leans towards Blue by about that much. Redwater Crossing plays as evenly as a symmetric map. Earlier versions lost the opening to Blue: Blue could look straight down the farm road from the bridge, and Opfor had nothing to shoot from on its bank. The lorry, the chicane on the bridge and Opfor's bank wall came out of those matches.

All the new maps passed the same checks: everything is reachable on foot, all bot routes are walkable for both teams, and spawn exposure is the same for both teams.

**Harrow Peaks** (LAN). A big highland map, 196 × 124 m (about 2.5× Kestrel), built around height: from a gorge 4 m below the valley to a peak 10.8 m above it. Best for 8v8 to 12v12. Rotationally symmetric like Kestrel, and each flank changes height halfway: on your left you start high (your own ridge), on your right you start low (a gorge that ends under the enemy's ridge).

- **Spawns**: plateaus (4.8 m) at the west and east ends, behind an overlapping boulder screen with rock outcrops on both flanks. Two rock outcrops on the slope in front split the way out into three exits, and a gap through the flank rocks on each side (behind a boulder) gives two more side exits toward the north and south valleys. Each team also has a second spawn by its croft, and shared spawns sit in the ruins on the watch ridges.
- **Terraces** (2 m and 4 m): stepped ground between your spawn and the centre, with rubble walls and a ruin for cover. Mantle any edge, or walk up the cuts.
- **The Crown** (centre, rim 10.8 m): a cliff-sided peak with a sunken caldera (9.6 m) and boulders on top. The 1.2 m rim covers you crouched and lets you shoot over it standing. Each team has its own **causeway**, a long earth ramp from its upper terrace. There's also a **ledge climb** of 2 m steps up the north face, and the same climb on the south face.
- **Watch ridges** (8 m): a long ridge along each team's side (north-east for Opfor, south-west for Blue), with boulders and a roofless ruin on top. Reach it from your own spawn, or from the valley by a ramp. A rock face behind it stops anyone getting round the back.
- **Gorges** (−4 m): a sunken lane along the other side, with boulders. In the middle it runs through a lamp-lit **tunnel** under the valley, so the ridge can't watch its whole length. Its exit trench rises right under the enemy's ridge, and that's the fight.
- **North and south valleys**: open lanes around the Crown with trees, boulders and a stone croft.

**Competitive checks (Harrow Peaks)**
- **Spawn safety:** a line-of-sight sweep over every reachable standing spot outside the spawn areas found none that can see a spawn point.
- **Counterplay:** every high point has at least two ways up and is overlooked by another one. The Crown and both ridges are about 45 m apart.
- **Walking:** every ramp rises 0.27 m per metre or less, so it's walkable. All 8 AI lanes are walkable end to end for both teams, and the routes measure the same length for both teams. Spawn to the Crown is about 106 m, and spawn to the enemy spawn about 195 m.

**AI movement.** Bots navigate on a multi-level grid built from the map itself, using the same limits as the player controller: walking and stairs, climbing ledges up to 2.3 m, dropping off edges, crouching through low spaces and vaulting through windows. So anywhere a player can reach, a bot can too: the cave, the mesa top (stairs and scramble), the cliff shelves, the village roof and upper floors. Each life a bot pushes a lane (north, mid north, mid south, cave, south) or takes a perch to hold for 10–15 s (mesa top, village roof, cliff shelf).

**Hollow Farm** (Zombies). A walled farm compound at night, 80 × 72 m, made for Zombies · Rounds. The survivors start inside a stone yard wall too high to climb; the horde comes out of the treeline all round the edge and has to get in through the north gate, the south gate, the west breach, the east gap, or four low notches where the wall drops to 1.1 m (zombies climb over them, slowly). Sandbag lines sit a few metres inside each gap. Inside: a two-storey **farmhouse** with stairs up to a walled roof (one way up, the last stand), a big **barn** with a back door, a well, the farm truck and hay bales. Five wall guns are chalked on the inside of the yard wall, and the mystery box is in the barn. Outside: a graveyard and a ruined chapel, a shed, an orchard, wrecks and a container in the fields.

The old **Four Square** map is still in the code (`renderer/src/maps.js`) but is no longer used for matches.

**Buildings.** Every map's buildings are detailed models in the same low-poly, flat-shaded style as the terrain (Frostline's snow is the reference): no image textures, just matte colours with soft variation and blocky brick, stone, plank and cladding courses. They have window frames, sills and lintels, broken glass in the corners of the panes, shutters, door frames with open doors (roller shutters on the warehouse), plinths, floor bands, cornices, quoins or metal corner trims, gutters and downpipes, roof copings, plaster interiors, floors and ceilings (the offices get ceiling light panels and server racks), and lamps over the doors. Each map has its own look: brick town houses, a plastered house and a corner shop with an awning on Marrow Street, the brick kiln house and stone ruin walls on Kiln Yard, a corrugated warehouse on Saltmarsh Docks, insulated prefab huts with snow on the roofs at Frostline, adobe and stone houses on Kestrel Canyon, a stone croft and ruins on Harrow Peaks, a carved, mossy shrine and temple stairs on Verdant Ruins.

The models are only paint: cover, walls, windows and doorways block exactly what they blocked before, so sightlines and spawns haven't changed. The extra detail stands at most a few centimetres off a wall (sills 13 cm). Rooftop air-conditioning units and vents only go on roofs nobody can reach, and the Kiln Yard house (whose roof you look across from the containers) has none.

## Level editor

**Level Editor** on the main menu builds your own maps on the same heightfield terrain Kestrel Canyon uses. New levels start at 192 × 192 m and can be anything from 24 to 384 m a side.

- **Background terrain**: around the playable area there can be a background landscape reaching out as far again on every side (so 9 × the area in all): mountains, hills or flat ground, chosen in **New** or with the **Background** button (which also regenerates or removes it). It is scenery: players can't walk out onto it (the level's edge walls stay where they were), but they see it, and the fog is pushed back so they can. Walk up to the edge in a game and a yellow holographic barrier saying **DO NOT ENTER** fades in along it (from about 5 m away). The terrain brushes work on it too, in 1 m squares, twice the size of the playable ground's (backgrounds saved before build 46 had 4 m squares and are smoothed onto 1 m when opened), and trees, rocks, buildings and anything else except spawns and dummies can be placed on it. It meets the playable ground at the edge.

- **Terrain**: pick a mode at the top of the left panel: Raise (1), Lower (2), Flatten (3), Smooth (4), Paint (5) or Foliage (6). Hold the left mouse button to brush; the ground changes under the brush as you hold it. Hold Shift to lower with Raise (or raise with Lower). The ring on the ground shows the brush: the outer ring is its reach, the inner ring where it works at half strength, and the post in the middle grows with the strength. A tag next to the cursor shows the mode, size, strength and ground height. Size: the slider, Ctrl + mouse wheel, or `[` and `]` (1–48 m). Strength: the slider, Shift + mouse wheel, or `-` and `=`. Flatten levels to the height where you start the stroke, or to a height you set (Alt-click the ground to pick one); a blue ring shows that height. Paint has every ground type the maps use: dirt, sand, dry grass, rock, gravel, snow, jungle grass, mud and ice. Ctrl+Z undoes a whole stroke. The playable ground is made of 0.5 m squares and is smooth, like the background: no terraces or cliff faces. Steep slopes keep the ground type you painted (paint them Rock if you want rock), and very steep ones can't be walked up. You walk on the drawn ground to within a few centimetres. Levels saved before this build had 1 m squares: they open split into 0.5 m squares and smoothed, so their hills may play a little differently. A level saved now can't be opened by an older build. What stands on the ground moves with it while you brush: grass, and small pieces resting on the ground (trees, bushes, boulders, cover, cars, the tank, lamp posts, signs, spawns and dummies) rise and sink with the terrain under them as the stroke goes. Buildings, shapes, water and invisible walls stay where you put them, and so does anything stacked on top of another piece.
- **Foliage (6)**: hold the left mouse button to scatter **Grass**, **Bushes**, **Trees** or a **Mix** of all three under the brush. Strength is the density: higher packs plants closer together, and a brush that's full stops adding. Plants keep off cliffs and out of buildings, cover, rocks, water and spawns. The brush uses the model library's trees and plants as well as the classic ones. **Trees**: **Auto** suits the ground: snowy pines and firs on snow and ice (or under a Snow sky), jungle trees, palms and leafy trees on jungle grass and mud (or under a Jungle sky), palms and flat-topped savanna trees on sand, a mix of birches, pines, oaks, poplars, firs and autumn trees on grass, and pines, firs and dead trees elsewhere. Or pick one look: Leafy, Pine and fir, Autumn, Palms, Dead and bare, Snowy firs, or the classic trees only. **Bushes**: Auto (shrubs and the occasional flowers or mushrooms on grass, ferns and palm shrubs in the jungle, dry scrub and cacti on sand), or pick Shrubs, Ferns and jungle plants, Desert scrub and cacti, Flowers and tall grass, or the classic bushes only. Library trees and cacti block you at the trunk like the classic trees (their branches and leaves don't stop you or bullets); the other library plants are decoration you walk through. Each look you use is copied into the level, like any library model. Grass takes its colour from the ground it's painted on. Hold Shift to clear the picked kind (Mix clears all three) inside the brush. Grass tufts always stand on the ground, so they follow later sculpting; they can only be painted or cleared (up to 20,000 per level). Bushes and trees are ordinary pieces you can select, move or delete. Grass is decoration only: it doesn't stop bullets or block movement. Painted trees, bushes and small models are merged when the level loads, so a forest stays cheap to draw.
- **Build with everything the maps use**: **Browse assets…** (or B) opens the asset browser, every piece with a picture, sorted into categories (Shapes, Cover, Buildings, Nature, Lights & signs, Gameplay, My models, and the model library), with a search box that matches names, kinds and tags. Point at a piece to see it turning in the large preview with its size in metres (drag to turn it, wheel to zoom); click it to place it. The arrow keys move through the grid and Enter picks; **Recent** lists what you picked last. The **model library** adds 665 low-poly models in 20 categories (furniture, kitchen and bath, office, decor, food, industrial, military, street, signs, fences and walls, structures, vehicles, debris, trees, rocks, plants, rural, graveyard, docks and more), placed like any piece; each has a sensible collision (its shape, its box, or none for decoration), changeable in its properties along with its size. Many come from Kenney's free CC0 packs (kenney.nl), the rest were made for the game; see tools/assets/CREDITS.md. **Import .obj / .fbx…** in the browser adds your own model to **My models** (× on its card removes it there; levels that use it keep it). Pieces can stand on the background as well as in the level. Click to place; the piece follows the cursor first, stacks on top of whatever you click, and R turns the next one. The button under **Place** names the piece you're placing; Esc goes back to Select.
  - **Shapes**: box, platform, wall, ramp, stairs, pillar, ruined wall and stone column. Any box or stairs can be drawn by a building model (the **Look** setting), e.g. ruin stone or temple stone.
  - **Cover**: crate, crate stack, sandbags, concrete barrier, shipping container, cars, tank, barrel. Cars come as a saloon, hatchback, estate, pickup, 4x4 or burnt-out wreck; **Car (any)** picks one at random (the preview under the cursor shows which), and a car's **Model** can be changed afterwards (or set to "Any", which picks by position the way the built-in maps' cars do, so the same spot always has the same car). The tank is a hull, turret and gun barrel you can take cover behind. Both take a colour.
  - **Buildings**: Townhouse, Plaster house, Shop, Brickworks, Adobe, Cottage, Prefab, Warehouse, Office, Ruin, Temple stone and Blockout, the same houses the built-in maps are made of. Set the size, 1–10 floors (3.2 m each; a switchback stairwell inside climbs to the top floor, kept clear of the doors), which sides have ground-floor doorways, roof access (parapet, with the stairs carried on up through a hatch in the roof; there are no outside stairs), colour and model. Changing the model changes only the look; the walls, doors and stairs stay the same. **Level the ground under it** (L) flattens the terrain under a building to its floor.
    - **Design building…** (in its properties) opens the **building designer** at the top of the screen, and the building updates live behind it. Pick a side (Front, Back, Left, Right: the building's own) and a floor. You see that wall from outside. Drag a door or window to move it (windows also move up and down; openings never overlap: a dragged one stops 0.1 m short of its neighbour, or hops past it if you drag far enough and there's room on the other side), double-click the wall to add a window, or click one to type its distance from the left end, width, bottom and top. An opening that overlaps another (from an older level, a pasted code or after shrinking the building) shows red and is left out of the building; **Tidy up** moves it to the nearest free spot. **Windows** sets how many windows the floor has, evenly spaced around its doors; **Space evenly** re-spaces them. **Add door** works on the ground floor; anything that starts at floor level is a doorway. A new floor starts as a copy of the one below; changing a floor never changes the others. **Same on all floors above** copies the floor upwards, and **Copy to all sides** gives every side this layout. The **Plan** tab shows each floor from above, front at the bottom, for **interior walls**. Drag across the floor to draw a wall (it snaps to a 0.25 m grid, and runs across or front to back). Drag a wall to slide it, or drag its round ends to stretch it. Double-click a wall to add a doorway. Select a wall to see it from the side, where you can move, size or delete its doorways and add windows (up to 4 openings a wall, 24 walls a floor). Walls stop short of the shaded stairs. Floor area nobody can reach is shown in red, with a warning when the stairs can't be reached from the outside doors, and doorways narrower than 1.4 m get a warning because bots may not fit through. **Delete wall** and **Clear floor** remove walls. You can also set the floor height (2.8–4 m), size and floor count there. **Building code** is the whole building (size, floors, floor height, model, colour, roof access, every door and window, and the interior walls) as text: **Copy** it and **Paste a code** into another building, or send it to someone. **Classic layout** goes back to the standard doors and windows with no interior walls; **Cancel** undoes everything since you opened the designer, and Ctrl+Z undoes a whole designer session. The stairs inside don't move, so check in Test Play that no door opens onto them.
  - **Nature**: boulder, bush, birch, pine, snowy pine, jungle tree and water (a surface only: dig the ground under it).
  - **Lights & signs**: lamp post, hanging lamp, sign. Up to 24 lamps light up in the game.
  - **Gameplay**: Blue, Opfor and **Neutral** spawns (shown in the editor as a soldier in the team's colours, grey for Neutral, standing where and facing the way the player will appear), target dummies, and **invisible walls**: seen only in the editor (a see-through cyan box) and invisible in the game. They stop players and bots but let bullets and grenades through, for fencing off part of the map. A **bulletproof wall** (magenta) stops shots and grenades too; the setting is on the wall's properties.
  - A **Neutral spawn** is open to both teams, but only once the match is live: at the start (and in the countdown) everyone spawns at their own team's spawns, and after GO a respawn can come up at a neutral one when it's the safest spot. The built-in maps' shared spawns work the same way.
  - **Surfaces**: every block texture (concrete, wall, crate, sandbag, rubble, the container colours...). Click one to recolour the selected shape and the next shapes you place. They are put away while a terrain brush is picked, since Paint has its own ground types. Buildings take a colour too (their walls are tinted with it); **A** is the model's own colour.
- **Sky**: Clear day, Overcast, Dusk, plus Night, Snow and Jungle (the lighting of Saltmarsh Docks, Frost and the Ruins; Snow and Jungle also recolour the cliffs).
- **Select / move (V)**: click to select (a click never moves the piece), drag to move (snaps to the grid picked in **Snap** on the top bar, Off, 0.1, 0.5, 1, 5 or 10 m, 0.5 m by default and remembered; it follows the ground unless you switch that off). Drag across empty ground to draw a selection box: every piece inside it is selected. Shift-drag adds a box to the selection, and Shift-click adds or removes a single piece. A group moves together (drag any of its pieces, or the gizmo), and R (turns the group round its middle), G, PgUp/PgDn, Ctrl+D, Del and the surface swatches work on all of it. Esc clears the selection. The selection also gets a **move gizmo**: drag the red, green or blue arrow to move it along X, Y (height) or Z only, or the yellow square to slide it across the ground at its current height. Gizmo moves snap to the same grid across and 0.1 m in height. Edit position, turn (in degrees), size, surface, model, team or text on the right. R turns the selection by the **Turn** step on the top bar (1°, 5°, 15°, 45° or 90°, 15° by default, remembered) and Shift+R turns it back; a piece being placed turns the same way. Everything turns to any angle, buildings included. Collision of a piece that isn't square to the map is built from thin slices, so its walls stop players and bullets within about 5 cm of the drawn face. Trees, bushes, barrels, pillars and hanging lamps look the same any way round, so turning them does nothing. G drops to the ground, L levels the ground under it, PgUp/PgDn raises or lowers (Shift for 1 m), Ctrl+D duplicates, Del deletes.
- **Camera**: right-drag orbits, middle-drag (or Shift + right-drag) pans, wheel zooms, WASD moves, Q/E turns.
- **Remove buried spawns** (top bar) deletes every spawn that sits below the ground, which can happen after sculpting over spawns, and says how many it removed. Ctrl+Z puts them back.
- **Undo / redo**: Ctrl+Z, Ctrl+Y. **Save**: Ctrl+S keeps levels in the game's own storage (a level with a background is a few MB; there's room for plenty). A big level with a background (384 m) takes a couple of seconds to load. **Export / Import** writes and reads `.fplevel.json` files to share them.
- **Test Play** drops you into the level offline with firing-range rules (dummies, infinite reserve ammo). Esc → **Back to Level Editor**.
- **Hosting**: pick the level in the **Map** dropdown under Host LAN Match. The host sends it to everyone who joins, and bots path around it on the same nav grid as the built-in maps (there are no scripted lanes on custom levels, so they hunt and investigate instead). A team with no spawns gets three at its end of the map (Blue west, Opfor east). Ramps are walkable slopes, built from 0.2 m collision steps under the visible incline.

The code lives in `renderer/src/level.js` (format, validation, building a level into the world, storage) and `renderer/src/editor.js` (the editor). Levels from files or a LAN host are validated and clamped before anything is built from them.

## Weapons

The names are invented. Each gun's in-game **outline** describes its silhouette and mechanism, and the loadout screen shows a rotating 3D model plus its stats (damage, range, RPM, shots-to-kill and close TTK, recoil, mag, reload, ADS time, mobility).

**Reloads** are fully animated in first person, and each gun is reloaded the way its real-world counterpart is. The magazine actually comes out of the gun and a fresh one goes in, and the ammo arrives when the new magazine seats, not when the animation ends. The moves are quick and snappy, with a kick of the gun on every slap, seat and rack. Each family has its own technique:

- **Rifles and SMGs**: the left hand pulls the magazine, or strips it out by knocking it with the new one, or lets it drop free. The hand closes around each magazine it carries, with the palm on its side and the fingers wrapped around the front, then goes back to cupping the handguard. An empty reload also charges the gun in that design's own way: on the AR-pattern rifles the hand slides up the fresh magazine and the thumb presses the bolt catch, AK rock-in plus a rack under the gun, HK slap on MP5/UMP-style guns, side charging handle on the bullpups and the Vector. Bullpups tip sideways so you can see the magazine go in behind the grip.
- **Pistols** drop the magazine. The new one comes up held by its base plate. An empty pistol reload grabs the slide to rack it or thumbs the slide release.
- **Revolvers** swing out the cylinder, dump the brass and use a speedloader.
- **Tube shotguns** load shell by shell, then rack the pump if they were empty. When you fire a pump gun, your left hand rides the pump.
- **Break actions** (Twin Oak, Thumper) open, eject or pluck the shells, load and snap shut.
- **Belt-fed machine guns** open the feed cover, swap the box, lay the belt and slam the cover shut.
- **Rockets** are loaded into the muzzle.

Most actions have two or three variants that are picked at random, never the same twice in a row, so reloads don't look identical every time.

**Other players and bots reload visibly too.** Their soldier tilts the gun, pulls the magazine, takes it to the belt and seats a fresh one, then racks the gun if it was empty. Shotgunners feed shells one by one from the belt, break actions open, belt-feds lift the cover and rockets go in the muzzle. A player in the middle of a reload is a good target.

### Assault rifles
| Name | Outline |
|---|---|
| KV-47 Ironwood | 7.62 long-stroke piston rifle, wood furniture, deep curved mag. 4-hit close, heavy kick |
| AR-4 Sentinel | 5.56 flat-top carbine, collapsible stock, quad rail, holo sight. Auto / 3-burst / semi |
| Bergmann B77 | 5.56 bullpup, one-piece polymer shell, integral low-power optic |
| **M7** | 6.8 mm next-gen rifle, folding stock, M-LOK rail, 20-rd mag, big suppressor, optic |
| KV-74 Ironwood | 5.45 small-calibre descendant of the KV-47, plum polymer, two-chamber brake |
| KV-12 Volkov | Modernised 5.45 with top rail and red dot, 2-round burst mode |

### Marksman rifles
**Semi-automatic, medium damage**: two body shots up close, quick follow-ups, and better handling than a sniper rifle (faster ADS, less hip-fire spread, more mobile).

| Name | Outline |
|---|---|
| Harrier 300 | Semi-auto .300 Win Mag, 8 rounds. The hardest hitter: two to the body at any range, one to the head |
| Vanguard 10 | AR-10-style 7.62 DMR, 20 rounds, the fastest follow-ups. Two body shots to about 35 m, three beyond |
| KV-D Dragun | Dragunov-style 7.62×54R on a long Kalashnikov action, wood furniture, 10 rounds. Two body shots out to about 85 m, slower to fire |

### Sniper rifles
**Bolt action, one-shot damage**: poor hip-fire, slow ADS, heavy to move with. The exception is the Goliath .50, a semi-automatic anti-materiel rifle that hits like a sniper because of its huge calibre.

| Name | Outline |
|---|---|
| Warden .338 | Bolt-action .338 magnum, chassis stock, 5 rounds. One body shot kills at any range; cycle the bolt between shots |
| Vigil .308 | Lighter bolt-action .308, shorter barrel, no bipod, 5 rounds. One body shot to about 75 m (a headshot beyond), faster bolt and handling than the Warden |
| Goliath .50 AMR | Semi-auto .50 BMG anti-materiel rifle, arrowhead brake, bipod, 10 rounds. One body hit kills out to about 120 m. Beyond that damage falls off (88 at 140 m, 60 at 200 m), so across Harrow Peaks it takes two hits or a headshot |

Both classes come with iron sights; the scopes are attachments. With a scope (the Sniper Scope gives the full-screen overlay) the reticle sways. Hold **Shift** to hold your breath (about 4 s, shown by the bar under the scope). If you run out you're winded and the sway gets worse until you recover. Crouch or go prone to reduce sway. Moving while scoped makes it much worse. Marksman and sniper rounds keep full damage through every body they pass through.

The M7 and Bergmann B77 low-power optics also use a scope overlay when fully aimed.

### Shotguns
| Name | Outline |
|---|---|
| Ranchhand 12 | Pump action, wood fore-end, tube mag, shell-by-shell reload |
| Twin Oak SxS | Side-by-side break action, 2 shots, break-open reload |
| Lancer S4 | Gas semi-auto, pistol-grip telescoping stock |
| Hydra TS-15 | Tactical bullpup pump, twin tubes (14 shells), red dot, fore-grip |

Shotguns are effective out to about **20 m**. Their pellets spread in a fairly tight pattern (2.3–2.8°), and each pellet's damage falls off smoothly with distance, following a curve (`falloff` in `renderer/src/weapons.js`) rather than dropping in steps. Aiming down sights, the pumps and the Twin Oak kill in one shot almost every time out to about 10 m, and usually at 12 m. They take two shots at 15–20 m. The Lancer kills in one shot to about 8 m, two at 10–12 m, and three fast ones at 20 m. Past about 25 m the pellets do little. The loadout screen shows each shotgun's damage at 10 m and 20 m.

### Pistols
| Name | Outline |
|---|---|
| Colonel .45 | Single-action .45, steel slide, wood grips, 7 rounds |
| Kessler P32 | Modular striker 9 mm. **Has a chance of uncommanded discharge while sprinting, tac-sprinting, sliding, jumping, vaulting or landing.** It sometimes hits your leg |
| Bravo C2 Compact | Budget compact 9 mm, 12 rounds, fastest ADS |
| Halvorsen 17 | Full-size modern polymer striker 9 mm, 17 rounds |
| Bastion .357 | Six-shot revolver, 3-hit body kill |
| Juggernaut .50 | Gas-operated .50 hand-cannon |
| Hornet MP-18 | Full-auto machine pistol, 33-round stick mag |

### Machine guns
Big belts and drums, long reloads, slow to aim and heavy to move with. They're built for holding a lane and sustained fire.

| Name | Outline |
|---|---|
| KV-47S Steppe | **Versatile.** RPK-pattern squad gun: heavy barrel, bipod, club-foot stock, 45-round magazine. Handles closest to a rifle, auto/semi, 3 s reload |
| Hammerlink M6 | **Fast firing.** M60-pattern belt-fed, 900 RPM, 100 rounds. Shreds up close but climbs |
| Deluge M250 | **Area suppression.** 250-round belt, 780 RPM, but very inaccurate: 10° hip spread and 1.6° even when aimed (other machine guns are about 0.2° aimed). Hold a doorway or a lane rather than pick targets. 8.4 s belt change |
| Sparrow SAW-49 | **Portable.** M249-pattern light SAW with a red dot and 100-round box. The best mobility and ADS speed of the four |
| Tundra PK-V | **Heavy hitter.** PKM-pattern 7.62 belt-fed: 3-hit kill up close, but the slowest to aim, move and reload |

### SMGs
| Name | Outline |
|---|---|
| Wasp PDW-7 | 4.6 mm PDW, mag in grip, fold-down fore-grip |
| Hexen 9 | Roller-delayed 9 mm, slim handguard, curved mag. Auto / burst / semi |
| Talon 9C | Ultra-compact 9 mm, side-folding stock, highest mobility |
| Vortex .45 | Angular .45, 1,200 RPM, recoil pushed downward |
| Bulwark 45 | Polymer .45, slow and hard-hitting |
| Spindle 57 | Bullpup PDW, 50-round top-mounted mag |

### Developer
| Name | Outline |
|---|---|
| DEV-0 Eraser | Test tool: every hit kills (20,000 damage, through armor) at any range, no spread, recoil or falloff, infinite ammo |

It's always usable in the firing range. In a LAN match it only works while the host is the only human. As soon as another player joins, it's disabled for everyone (bots included). Anyone carrying it is switched to the default rifle, and the server ignores its damage. It comes back if everyone else leaves.

### Launchers, melee, grenades
- **Pike RL**: unguided rocket. A direct hit kills, with a big splash.
- **Thumper GL-40**: break-open 40 mm with an arcing round that arms after 8 m (hits closer than that are duds, doing impact damage only). 7 m blast radius.
- **Combat Knife**: 40 damage, so three hits kill from the front; one hit from behind (a backstab) kills. Lunges up to 4 m. You move **30% slower** with it out (70% speed). It's always on **3**. Quick melee with **V** works the same with any gun out: same damage (three from the front, one from behind) and the same 4 m lunge. It's a little quicker to swing (0.6 s vs 0.75 s), and the kill shows as Melee in the killfeed.
- **Lethal (E)**: Molotov Cocktail (shatters on whatever it hits and leaves a 3.5 m patch of fire for 7 s. Anyone in it takes about 25 damage a second and keeps burning briefly after getting out. It burns you too), Claymore (set down facing where you look; arms after 1 s and fires forward when an enemy walks within about 3.5 m in front of it. The blast is lethal in front and harmless behind. Two out at once, and they stay after you die), Frag (4 s cookable fuse, 13.5 m blast radius), Sticky Charge (sticks to surfaces or players, 2.5 s), Impact Grenade (goes off on contact, 10 m blast radius: 75% of the frag's).
- **Tactical (Q)**: Flashbang (depends on facing and distance; up to about 7 s of white-out for a close, direct look), 9-Bang (after its fuse it goes off nine times, once every 1.5 s, as it lies or rolls; each bang blinds anyone looking at it, 14 m radius), Stun (slows movement and aim), Smoke (18 s screen), Decoy (fake gunfire plus fake minimap pings for the enemy), Stim (not thrown: Q puts the tab in your mouth and you are back to full health about half a second later; your gun is lowered for just under a second; one per life, two with Bandolier, plus one every 30 s with Scavenger; does nothing at full health).

The models are stylised low-poly builds (receivers, rails, sights, muzzle devices, wood/steel/polymer contrast), with each gun's static parts merged into a few meshes so they stay cheap on remote players. Weapon data lives in `renderer/src/weapons.js` and is tuned against 100 HP. Rifle, SMG, pistol and shotgun damage is multiplied by `TTK_SCALE` (0.75) for a slower time to kill: about 250–370 ms up close for automatics. Marksman rifles, launchers and the knife aren't scaled. Change that one number to retune the pace.

## Classes

The loadout screen holds **five custom classes** (Assault, Close Quarters, Marksman, Support and Breacher to start with). Each class saves its own primary, secondary, lethal, tactical, three perks, and its own attachments for every gun you set up in it. So two classes can carry the same rifle built two different ways. Pick a class along the top to equip it and edit it (the equipped one is tagged EQUIPPED), and type in the box under it to rename it. Killstreaks are shared by every class. **Done** saves everything. The new class applies straight away in the range. In a match it applies on your next spawn, or **straight away if you open the loadout (B) while you still have spawn protection** and haven't fired yet: you swap to fresh guns, grenades and perks where you stand, without respawning. Your old single loadout became the first class.

## Attachments

Every gun starts **stock, with iron sights only**. That includes the marksman and sniper rifles: their scopes are attachments. On the loadout screen, pick a gun on the Primary or Secondary tab and press **Gunsmith** under its stats.

**The Gunsmith** shows the gun as a 3D model. Drag to turn it and scroll to zoom. Its eight slots sit around it: Muzzle, Laser, Optic and Stock above, Underbarrel, Light, Magazine and Ammunition below. Click a slot to list what fits. **Hovering an option shows it on the model**, and the bars on the right show how it changes Accuracy, Damage, Range, Fire Rate, Mobility and Control. Green is better, red is worse. The numbers under the bars show the exact damage, range, magazine, reload, ADS time, hip spread, recoil, movement and fire modes. With no option hovered, the bars compare your build with the stock gun.

**At most 5 attachments per gun**, so you have to choose. With five on, the other options are greyed out until you take one off. **Remove All** strips the gun back to stock. **Test in Firing Range** equips the class, takes you to the firing range (or stays there) holding that gun, and **B** brings you straight back to the Gunsmith. It isn't available during a match.

Attachments change how the gun handles and how it looks, both to you and to other players.

| Category | Options |
|---|---|
| **Muzzle** | Suppressor (no enemy minimap ping, quieter; −15% range) · Compensator (−20% vertical recoil) · Muzzle Brake (−30% horizontal recoil) · Flash Hider (hides most of the flash, −8% recoil) · Choke (shotguns: 25% tighter pellets) |
| **Optic** | Red Dot (1.25×) · Holographic (1.3×) · Combat Scope 2.5× (rifles, marksman, sniper, MGs) · Sniper Scope (marksman and sniper rifles only: full scope overlay, sway, hold breath, and it glints) · Thermal Scope (rifles, marksman, sniper, MGs: 3× scope that shows every player and dummy glowing white on a dark grey world, and sees through smoke; it sways and glints like the sniper scope) |
| **Underbarrel** | Vertical (−15% vertical recoil) · Angled (12% faster ADS) · Stubby (tighter hip fire, faster sprint-to-fire) |
| **Magazine** | Extended (+50%, +25% on MGs; slower reload) · Fast Mag (25% faster reloads) · Extended Tube (tube shotguns: +2 shells) |
| **Ammunition** | Hollow Point (+12% damage, −20% range) · Match Grade (+20% headshot damage, +10% range) · High Velocity (+30% range, −5% damage) · Incendiary Rounds (KV-47, KV-74, KV-47S, Tundra, Hammerlink, Deluge and Goliath only: −10% damage, every hit sets the target burning for 2 s) · .300 Blackout (AR-4 Sentinel and Bergmann B77 only: double damage, but a 10-round magazine whatever the mag, and semi-auto only) · Slugs (shotguns: one heavy slug that reaches much further) · Dragon's Breath (shotguns: flaming pellets, −25% damage, anyone hit burns for 3 s) |
| **Stock** | Lightweight (faster movement, more recoil) · Heavy (−15% recoil, slower ADS) · No Stock (fastest handling, +30% recoil) |
| **Laser** | Tac Laser (hip fire 22% tighter, faster sprint-to-fire; the red beam is always on, so enemies see where you aim) · Aim Laser (10% faster ADS and sprint-to-fire; the beam shows only while you aim) · IR Laser (hip fire 12% tighter; the beam only shows through night vision) |
| **Light** | Weapon Light (a bright beam lights up what you point at; enemies who look into it are dazzled, but they can see it from far away) · Low-Glare Light (a softer, shorter beam that doesn't dazzle anyone and is harder to spot) |

Only options that fit a gun are offered:
- Pistols take a muzzle, magazine, ammo, laser and light.
- Shotguns take a choke, a red dot or holo (on the Hydra), slugs, an extended tube and stocks.
- Optics need a gun with a top rail. The PK, M60, MP5, pump shotguns and pistols keep their fixed sights.
- A gun with a built-in suppressor (the M7) takes no muzzle device.

Bots roll random attachments each life (within the same 5-attachment limit), and marksman and sniper bots usually take the sniper scope, so they glint. A dropped gun keeps its attachments. The rules and numbers are in `renderer/src/attachments.js`.

## Fire

The Molotov, Dragon's Breath, Incendiary Rounds and White Phosphorus all set people **burning**. A burning player takes 12–16 damage a second for 2–3 s (Incendiary 12, Dragon's Breath 16, fire patches 14, Molotov pool 25), and flames show on them. If it's you, the screen edge glows orange and says BURNING. Whoever set you alight gets a hitmarker for every burn tick. A Molotov pool burns for **12 s**, and a **smoke grenade puts out** any fire patch inside its cloud. Getting hit again refreshes the burn; it doesn't stack. Burning stops health regenerating, and a burn kill is credited to whoever set the fire ("Burning" in the killfeed). The server runs the burning. Spawn-protected players can't be set alight, and Blast Padding halves fire damage. Fire patches are drawn the same for everyone, and the player who started one works out who is standing in it. The code is in `renderer/src/fire.js`.

## Spawn protection

In a match you're protected for **4 seconds** after you spawn (at the start of a match, 4 seconds from GO), or until you **fire, throw anything or use the knife**, whichever comes first. Nothing can damage you during it: bullets, explosives and killstreaks are all ignored. You see a "SPAWN PROTECTION" countdown. Everyone else sees a faint blue shell around you, and shooting you gives a blue marker instead of damage. Bots get the same protection. The server enforces it. Opening the loadout while it's up lets you change class without respawning (see Classes).

## Ragdolls

Soldiers who die (other players, bots, and the range dummies) go limp as ragdolls. They fall from the pose they were in, keep the speed they were moving at, and take the killing hit: bullets knock the upper body back away from the shooter (big guns like snipers and shotguns knock harder, and a headshot snaps the head back), the knife shoves, and explosives (grenades, launchers, killstreak blasts) throw the whole body. Bodies tumble down stairs and slopes and stop against walls. They're only visual: everyone sees their own version, and they don't block bullets or movement. A body lies there for 8 s, then sinks into the ground (at most 14 at once). The final killcam replays the victim's fall in slow motion.

## Hits and collaterals

Hitboxes follow the soldier model in every stance:
- **Crouched, sliding and mantling:** the head is where it's drawn in the crouch pose.
- **Prone:** the body lies along the facing, with the head about 0.9 m in front of the feet.
- **Turned sideways:** the shoulders are covered too.

Bullets go **through bodies** up to the next wall, so one shot can hit up to four players. Marksman and sniper rifles keep full damage through each body; other guns lose 30% for each body after the first. A shot that hits more than one enemy shows **COLLATERAL**.

## Dropped guns

When anyone dies (players and bots), the gun in their hands falls where they died. If they had the knife out, their primary drops instead. Stand next to it and the prompt names the gun, with a white side-on picture of it (attachments included) underneath, so you can tell what it is at a glance. **Hold G** to swap:
- **A gun you don't carry**: it replaces the gun in your hands, and yours drops in its place with whatever ammo it had. With the knife out, it replaces the matching slot (primary or secondary).
- **A gun you already carry**: just walk over it. You take its ammo automatically, a green magazine and "+" pops up over your ammo counter with the number of rounds, and the drop is used up.
- **Scavenger perk**: walking over *any* other gun tops up the gun in your hands as if it were the same gun. The ammo is converted by magazines: a drop holding two of its magazines gives you two of yours. Each drop gives this once, and it stays there for anyone to swap.

A gun dropped by a death comes with a full magazine and two spare. Drops stay for **60 seconds**, and after that one only disappears once nobody alive is within **10 m** of it. In a match the server keeps the list, so everyone sees the same guns and only one player can grab each. Guns the host turned off don't drop. In the Firing Range, dummies drop their AR-4 so you can try it. The code is in `renderer/src/drops.js`.

## Scope glint

When an enemy aims down a **sniper scope** or **combat scope** roughly at you, a lens flare shows on the front of their scope. It gets brighter and bigger the more directly they're aimed at you, from about 14° off down to dead on. Cover hides it, and teammates don't glint. The code is in `renderer/src/glint.js`.

Both magnified scopes also **sway**. The sniper scope sways a lot; the combat scope sways about a third as much. With a **bolt-action** (the Warden), every shot takes you off the scope while you work the bolt. Keep holding aim and you go back in once it's racked. Hold **Shift** while aimed to hold your breath and steady it for about 4 s.

## Bushes

Bushes are cover to hide behind, not somewhere to camp. If anyone stays inside a bush for **2 seconds**, it shrinks away, so they're in the open. It grows back **3 seconds** after they leave. Walking through one quickly doesn't trigger it. Every player's game sees the same positions, so everyone agrees on which bushes are gone.

## Killstreaks

Kills in a row without dying earn killstreaks. Pick **three** on the **Killstreaks** tab of the loadout screen. Picking a fourth swaps out the one you picked longest ago. When you reach a streak's kill count, it's ready, and **4** uses it. Earned streaks wait through death until you use them. Kills made *by* killstreaks don't count towards the next one.

| Kills | Streak | What it does |
|---|---|---|
| 3 | **Recon Sweep** | Your whole team sees every enemy on the minimap for 30 s |
| 4 | **Signal Jammer** | The enemy team's minimaps are scrambled for 20 s |
| 5 | **Supply Drop** | A crate parachutes down next to you. Hold G at it for full ammo, grenades and a random killstreak |
| 5 | **Mortar Barrage** | Aim at a spot and click: three volleys of four shells land around it over about 5 s. Each shell kills anyone within 6 m |
| 6 | **Sentry Turret** | An automatic turret in front of you for 45 s (300 HP, enemies can destroy it) |
| 7 | **Precision Airstrike** | Aim at a spot and click: a jet drops seven bombs in a line through it, along the way you're facing. Each bomb kills anyone within 7.5 m |
| 8 | **Attack Drone** | An armed drone hunts the nearest enemies for 40 s (220 HP, can be shot down) |
| 9 | **39 9-Bangs** | 39 9-bang canisters fall from the sky all over the map, each at least 3 m from the others, landing over about 4 s. Each goes off nine times, 1.5 s apart. Only enemies are blinded |
| 10 | **White Phosphorus** | Thick white smoke over the whole map and fires at 16 random spots for 30 s. The fires burn your enemies |
| 11 | **Gunship** | You fire a gunship's cannon from above for 30 s. Each round kills anyone within 4.5 m. Your body stays where you stood, so find cover first. The gunship has 800 HP, and enemies can shoot it down with guns, rockets and grenades, which ends it early |
| 13 | **39 9-Nades** | 39 frag grenades fall from the sky all over the map, landing over about 4 s. Each blows up just after it lands, nine times over: after every blast the next grenade falls on a new random spot (351 blasts in about 20 s). Ordinary frag blasts (not one-shot), and only enemies are hurt |
| 15 | **Heavy Armor** | Armor soaks up 75% of incoming damage (250 points) and survives one killstreak explosion (which destroys it), plus a machine gun with an extended belt. You move 15% slower. Lasts until you die |

**Explosions wrap around corners.** A blast that has no straight line to you can still reach you round a wall or through a doorway, if the way round is short enough (the detour counts 25% longer than its length). Solid cover in the way with no gap still protects you.

### Specialist (perks instead of killstreaks)
At the top of the **Killstreaks** tab you can switch from **Killstreaks** to **Specialist**. Instead of killstreaks, you pick **three bonus perks** from any slot. You earn them, in the order you picked them, at **2, 4 and 6 kills** in one life. At **8 kills** you get the **Specialist Bonus: every perk**. Bonus perks work as soon as you earn them (Bandolier hands over its extra magazines and grenades on the spot) and last until you die. Then you're back to your class's three. Like the killstreaks, the choice is shared by every class. Perks your class already has are marked "already in this class", since earning one of those adds nothing. The server checks your streak before it accepts the extra perks it applies (Blast Padding, Second Wind).

Killstreak explosions kill outright anywhere inside their radius. Heavy Armor takes the first one and is destroyed by it, so an armored player dies to the second. Solid cover between you and the blast still protects you. Bots get three random streaks and use them as soon as they earn them, aiming strikes at the nearest enemy. A killstreak runs on its owner's game (the host's, for bots) and is mirrored to everyone else. The owner works out the damage, so streak kills still count after the owner dies. The code is in `renderer/src/killstreaks.js`.

## Perks

Pick one perk for each of three slots on the **Perks** tab of the loadout screen. Like the rest of the loadout, they apply on your next spawn (straight away in the range).

| Slot | Perk | Effect |
|---|---|---|
| Perk 1 · Gear | **Bandolier** | Two extra magazines for each gun, and one more of each grenade |
| | **Scavenger** | Walk over any dropped gun to take its ammo for the gun in your hands, as if it were the same gun (see Dropped guns). Also, once you've used a lethal or tactical, you get one back every **30 seconds** (each slot on its own timer) until you're back to what you spawned with |
| | **Fleetfoot** | Move 8% faster. Tactical sprint lasts 8 s instead of 4 |
| | **Blast Padding** | Half damage from explosives, your own included |
| Perk 2 · Weapon | **Quick Loader** | Reloads about 35% faster (magazines and shell-by-shell) |
| | **Ready Up** | ADS 35% faster, and fire 40% sooner after sprinting |
| | **Hipfire Drill** | Hip-fire spread 40% tighter (not shotgun pellet spread) |
| | **Packhorse** | Carry two primaries. The Secondary tab becomes **Primary 2** and lists every primary as well as the pistols and launchers (any gun but the one already in your primary slot), each with its own attachments. Pick a primary that's already in Primary 2 and the two slots swap. Take the perk off and a primary in that slot goes back to the default pistol. It only works from your class, so Specialist can't pick it |
| Perk 3 · Field | **Second Wind** | Health starts regenerating after 2 s instead of 4, and 50% faster |
| | **Low Profile** | Your gunfire doesn't show you on the enemy minimap (bots still hear it) |
| | **Shaded Optics** | Flashbangs and stun grenades wear off 60% sooner |
| | **Night Vision** | Press N for green night-vision goggles: dark maps (Saltmarsh Docks, the offices) light up, with a vignette and an NVG label |

The defaults are Bandolier, Quick Loader and Second Wind. With **Specialist** picked on the Killstreaks tab you earn up to three more during a life, and all of them at 8 kills (see Specialist; Packhorse isn't one of them, since it only changes the guns you spawn with). In matches the server applies Blast Padding and Second Wind, because it owns health. The rest run in your own game. Bots don't use perks. The code is in `renderer/src/perks.js`.

## Project layout

```
main.js            Electron main process (window + hosting the LAN server)
preload.js         Bridges host/quit calls to the renderer
server.js          Authoritative server (health, kills, score, timer, regen; Zombies rounds, spawn orders and points)
renderer/
  index.html, style.css
  src/game.js      Game loop, combat resolution, networking glue
  src/player.js    Movement: sprint/tac-sprint, crouch/prone/slide, step-up, vault, mantle
  src/killcam.js   Final killcam: rolling recording of the match + saved clips of each team's best play + first-person replay of the winners' best play
  src/ragdoll.js   Ragdolls for the dead (verlet points and sticks colliding with the world's boxes)
  src/voicelines.js  Announcer lines (base64 WAVs, made by tools/make-voice.js from tools/voice/*.wav + Windows speech)
  src/weapon.js    Fire modes, spread, recoil, reloads, ADS, viewmodel animation
  src/reloadanim.js  First-person reload animations: magazine swaps, charging, shells, belts, variants
  src/reload3p.js    Third-person reload animations (other players and bots)
  src/weapons.js   All weapon & grenade data
  src/models.js    Procedural blockout models (guns, soldiers, signs)
  src/maps.js      Firing Range (+ the retired Four Square)
  src/vehicles.js  Car models (six kinds) and the tank, drawn over the cars' collision boxes
  src/buildings.js Building models laid over the maps' collision boxes (registry of styles; swap one without touching gameplay)
  src/map_kestrel.js  Kestrel Canyon (LAN map)
  src/map_harrow.js   Harrow Peaks (LAN map)
  src/map_kiln.js     Kiln Yard (LAN map, close quarters)
  src/map_offices.js  Glasshouse Offices · map_marrow.js Marrow Street · map_docks.js Saltmarsh Docks
  src/map_ruins.js    Verdant Ruins · map_frost.js Frostline Station · map_kit.js shared map building blocks
  src/map_crossing.js Redwater Crossing (LAN map, asymmetric) · map_props.js library models in built-in maps · maplib.js the models they use (made by npm run maplib)
  src/map_hollow.js   Hollow Farm (Zombies map)
  src/zombies.js   Zombies mode: the zombie AI (chasing, swipes, sprinting) and the host's zombie manager
  src/zombiemodel.js  Zombie model and its animation
  src/zshop.js     Zombies points shop: chalk wall guns, their ammo and the mystery box
  src/map_trench.js   Ashfield Line (LAN map) · trench.js trench set pieces: revetments, sandbags, duckboards, firing steps, dugouts, wire, shattered trees, the derelict tank
  src/attachments.js  Weapon attachments: options, stat changes, the 5-attachment cap, network codes
  src/classes.js   The five custom classes (validation, migration)
  src/gunsmith.js  Gunsmith screen: 3D gun you can turn, attachment slots, stat bars
  src/tacgear.js   Laser beams, weapon lights and their dazzle
  src/killstreaks.js  Killstreaks: earning, the nine streaks, their AI, HUD and networking
  src/terrain.js   Heightfield terrain: smooth 0.5 m ground, collision, caves, boulders, trees, lamps
  src/level.js     Custom levels: format, validation, storage, building into the world
  src/editor.js    Level editor (live terrain brushes, the palette of every map piece, spawns, undo, test play)
  src/projectiles.js, effects.js, audio.js (procedural sound), hud.js, targets.js, net.js
```

**ADS accuracy.** Each gun's aim point is the actual sight part (front post, bead, red dot, holo dot or scope reticle). Aiming in puts that part exactly on the screen centre, where bullets go, and the gun doesn't bob or sway once fully aimed. Rate of fire is exact at any frame rate.

Netcode is LAN-grade: each client simulates its own movement and reports hits (shooter-favoured, like most LAN shooters). The server owns health, deaths, scoring and the match clock.
