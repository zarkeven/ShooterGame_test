// Hollow Farm: a Zombies map (made for Rounds; Endless runs on it too), 80 × 72 m, at night.
//
// A walled farm compound in the middle of fields. The survivors start inside; the horde comes in from the treeline
// all round the edge (meta.zspawns) and has to get through the yard wall (2.6 m: too high to climb) at its gaps:
//
//                         graveyard            north field
//   +------------------------------------------------------------------+
//   |   ~ headstones ~        ┌──── notch ── GATE ── notch ────┐        |
//   |                         │ FARMHOUSE        BARN (back door)│       |
//   | shed     W notch ──────>│ (2 floors + roof)  │             │<── E gap
//   |          W breach ─────>│   well   sandbags   pickup       │<── E notch
//   |                         └──── notch ──────── S GATE ───────┘       |
//   |                orchard                          wreck              |
//   +------------------------------------------------------------------+
//
// Choke points: three full gaps (north gate 3 m, south gate, west breach, east gap: 2.4 m) and four notches where
// the wall drops to 1.1 m (zombies climb over them: slower, and you see them coming). Sandbag lines a few metres
// inside each gap give cover to shoot from. The farmhouse is the last stand: stairs to the first floor and on up a
// hatch to a walled roof, one staircase in (a choke point of its own). Ammo comes back between rounds, so holding
// the house costs nothing but the risk of being cornered.
// No rotational symmetry (zombie maps don't need it); no AI lanes (the zombies hunt by path, zombies.js).
import { ground, perimeter, sign, kit } from './map_kit.js';
import { tree } from './terrain.js';

const W = 40, D = 36;                      // half sizes
const YX = 18, YZ = 14, WALL_H = 2.6, WALL_T = 0.5;   // the yard wall (half sizes, height, thickness)
const NOTCH = { bottom: 1.1, top: WALL_H };

export function buildHollow(world) {
  world.clear();
  world.bounds = { minX: -W, maxX: W, minZ: -D, maxZ: D };
  ground(world, W, D, 'grass');
  perimeter(world, W, D, 6, 'wall', { invisible: true });
  const deco = { noCollide: true, noShadow: true };
  world.boxMM(-YX, 0, -YZ, YX, 0.02, YZ, 'dirt', deco);            // the trodden yard
  world.boxMM(-1.5, 0, -D, 1.5, 0.02, -YZ, 'dirt', deco);          // track out of the north gate
  world.boxMM(4.8, 0, YZ, 7.2, 0.02, D, 'dirt', deco);             // ...and the south one
  const k = kit(world, 1);

  // ---------------------------------------------------------------- the yard wall and its gaps
  const gap = (at, w = 2.4) => ({ at, w, bottom: 0, top: WALL_H });
  const notch = (at, w = 2) => ({ at, w, ...NOTCH });
  const L = YX + WALL_T / 2;              // the north / south walls run from -L to L (x); openings are measured from -L
  world.beginBuilding({ id: 'hollow:yardwall', model: 'ruin' });
  world.wall(-L, -YZ, L, -YZ, 0, WALL_H, WALL_T, 'rubble', [notch(L - 10), gap(L, 3), notch(L + 10)]);          // north
  world.wall(-L, YZ, L, YZ, 0, WALL_H, WALL_T, 'rubble', [notch(L - 9), gap(L + 6)]);                         // south
  const Lz = YZ - WALL_T / 2;             // west / east walls run between the other two (z from -Lz)
  world.wall(-YX, -Lz, -YX, Lz, 0, WALL_H, WALL_T, 'rubble', [notch(Lz - 8), gap(Lz + 3)]);                  // west
  world.wall(YX, -Lz, YX, Lz, 0, WALL_H, WALL_T, 'rubble', [gap(Lz - 6), notch(Lz + 8)]);                     // east
  world.endBuilding();
  sign(world, 'HOLLOW FARM', 0, 3.3, -YZ + 0.3, 0, 0.55);          // over the north gate, read from the yard

  // ---------------------------------------------------------------- buildings in the yard
  // farmhouse: doors to the yard (north side = +z here and east), two floors and a walled roof up a hatch
  k.house(-15, -11.5, -5, -3.5, { id: 'hollow:farmhouse', model: 'cottage', floors: 2, roof: true, doors: 'ne' });
  // barn: big and single-storey, a back door onto the gap behind it (the north notch at x = 10 leads in)
  k.house(5, -11.5, 15.5, -2.5, { id: 'hollow:barn', model: 'warehouse', floors: 1, doors: 'nsw' });
  k.crate(8, -7, 2); k.crate(12.5, -5, 1); k.box(13.5, 0, -9.5, 2, 1, 1.2, 'sand');   // inside the barn: hay and crates
  k.box(6.6, 0, -10.8, 1.6, 0.8, 0.7, 'crate');                   // the mystery box (zshop.js draws its lid, glow and the guns)

  // ---------------------------------------------------------------- cover and choke defences inside the wall
  k.sandbags(0, -9.6, 3.4, true);        // behind the north gate (between the house and the barn)
  k.sandbags(6, 10.4, 3.4, true);        // behind the south gate
  k.sandbags(-14.4, 3, 3.4, false);      // behind the west breach
  k.sandbags(14.6, -6, 3.2, false);      // behind the east gap
  k.box(-2, 0, 4.5, 1.8, 1.0, 1.8, 'rubble');                     // the well
  k.box(-2, 1.0, 4.5, 0.2, 1.4, 0.2, 'dark'); k.box(-2, 2.3, 4.5, 1.6, 0.15, 0.2, 'dark');
  k.car(9, 5.5, true, 'red', 'pickup');                           // the farm truck
  for (const [x, z, a] of [[-9, 6.5, true], [3, 0.5, false], [-6, 11.5, true], [14.5, 11, false]]) k.box(x, 0, z, a ? 2.2 : 1.2, 1.0, a ? 1.2 : 2.2, 'sand');   // hay bales
  k.box(-9, 1.0, 6.5, 1.2, 1.0, 1.2, 'sand');
  k.crate(-15.5, 11.5, 2); k.crate(-14.3, 11.5, 1); k.crate(16, -12, 2); k.crate(1, 12, 1);
  k.barrier(-1, -1.5, 2.6, true);                                  // concrete blocks in the middle of the yard
  k.lampPost(-2, -1.8, 4); k.lampPost(11, 1.5, 4); k.lampPost(-11, 9, 4); k.lampPost(4, 12, 4);

  // ---------------------------------------------------------------- outside: graveyard (NW), shed (W), fields, orchard
  for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) {
    const x = -31 + j * 3.4 + (i % 2) * 0.8, z = -31 + i * 3.2;
    k.box(x, 0, z, 0.55, 0.7 + ((i * 5 + j * 3) % 4) * 0.12, 0.16, 'rubble');
  }
  world.beginBuilding({ id: 'hollow:chapel', model: 'ruin' });
  world.wall(-14, -28, -14, -20, 0, 3.2, 0.5, 'rubble', [{ at: 3, w: 1.4, bottom: 1.0, top: 2.2 }]);
  world.wall(-20, -20, -14, -20, 0, 2.4, 0.5, 'rubble', [{ at: 2.5, w: 1.6, bottom: 0, top: 2.4 }]);
  world.endBuilding();
  k.house(-35, -5, -28, 2, { id: 'hollow:shed', model: 'cottage', floors: 1, doors: 'e' });
  for (const [x, z] of [[26, -22], [30, -14], [24, 0], [31, 9], [-26, 14], [-30, 24], [20, 24]]) { k.box(x, 0, z, 2.2, 1.0, 1.2, 'sand'); if ((x + z) % 3 === 0) k.box(x, 1.0, z, 1.2, 1.0, 1.2, 'sand'); }
  k.car(28, 18, false, 'dark', 'wreck');
  k.car(-25, -10, true, 'blue', 'wreck');
  k.container(27, -6, false, 'green');                            // a rusting container in the east field
  world.boxMM(33, 0, -30, 34, 1.1, -12, 'crate');                // a broken fence line along the east field
  world.boxMM(33, 0, -8, 34, 1.1, 6, 'crate');
  for (let i = 0; i < 8; i++) {                                    // the orchard (south)
    const x = -32 + (i % 4) * 7 + (i > 3 ? 3.5 : 0), z = 20 + (i > 3 ? 7 : 0);
    tree(world, x, 0, z, 5.5 + (i % 3), 40 + i, 'jungle');
  }
  k.lampPost(-24, -24, 4); k.lampPost(26, 26, 4);
  // the treeline round the edge (outside the play area: scenery)
  for (let i = 0; i < 26; i++) {
    const t = i / 26 * Math.PI * 2, r = 1.03 + (i % 3) * 0.02;
    const x = Math.max(-W - 3, Math.min(W + 3, Math.cos(t) * W * 1.5 * r)), z = Math.max(-D - 3, Math.min(D + 3, Math.sin(t) * D * 1.5 * r));
    tree(world, x, 0, z, 9 + (i % 4), 70 + i, 'pine');
  }

  // ---------------------------------------------------------------- spawns
  // survivors: inside the yard and the farmhouse
  for (const [x, z, yaw] of [[-2, 1.5, 0], [2, 3, Math.PI / 2], [-6, 2, Math.PI], [7, -0.5, -Math.PI / 2], [-1, 8, 0], [-10, -7, 0], [10, -6, Math.PI]]) world.addSpawn(0, x, 0.05, z, yaw);
  // the horde: all round the treeline (zombies.js picks one out of every survivor's sight)
  const zspawns = [];
  for (const x of [-30, -15, 0, 15, 30]) { zspawns.push([x, 0.05, -D + 2.5]); zspawns.push([x, 0.05, D - 2.5]); }
  for (const z of [-20, 0, 20]) { zspawns.push([-W + 2.5, 0.05, z]); zspawns.push([W - 2.5, 0.05, z]); }

  // wall guns (chalk outlines, zshop.js) on the inside of the yard wall, between its gaps: {w, x, y, z, ry = facing}
  const zbuys = [
    { w: 'talon', x: -3.2, y: 1.5, z: -YZ + WALL_T / 2, ry: 0 },                   // north wall, by the gate
    { w: 'ranchhand', x: -3, y: 1.5, z: YZ - WALL_T / 2, ry: Math.PI },             // south wall
    { w: 'kv47', x: 12, y: 1.5, z: YZ - WALL_T / 2, ry: Math.PI },
    { w: 'harrier', x: -YX + WALL_T / 2, y: 1.5, z: 9, ry: Math.PI / 2 },           // west wall
    { w: 'deluge', x: YX - WALL_T / 2, y: 1.5, z: 2, ry: -Math.PI / 2 },            // east wall
  ];
  return {
    name: 'Hollow Farm', dummies: [], lanes: [], symmetry: 'none', zombies: true, zspawns, zbuys, zbox: [6.6, 0.8, -10.8, 0],
    sky: 0x0c1222, fog: [0x10172a, 26, 120], sun: [-30, 70, -40],
    light: { hemi: 1.0, sun: 1.0, sky: 0x6a7aa6, ground: 0x2a2630, sunColor: 0xb8caff },
  };
}
