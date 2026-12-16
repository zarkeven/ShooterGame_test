// Glasshouse Offices: an indoor two-floor office (64 × 40 m) for 4v4 to 6v6. Rotationally symmetric (s = 1 is team 0's
// west side). Upper floor at 3.6 m, ceiling at 7.4 m.
//
//   - Central atrium open through both floors, railed upstairs, with stairs up its north side (the rotation puts a
//     second flight up its south side). Corner stairwells give a second way up on each side.
//   - Ground floor: reception lobby (team spawn), meeting room, cubicle block, kitchen counters.
//   - Upper floor: corner office (team spawn), cubicles, server room with racks.
//   - Cubicle partitions are 1.3 m: cover when crouched, see over standing.
//   Spawns: ground-floor lobby and the upstairs corner office for team 0; shared spawns by the kitchens.
import { kit, sign } from './map_kit.js';
import { lamp } from './terrain.js';

const W = 32, D = 20, F2 = 3.6, CEIL = 7.4;

// a slab from y0 to y1 over a rectangle, minus rectangular holes
function slab(world, x1, z1, x2, z2, y0, y1, holes, surf) {
  let rects = [[x1, z1, x2, z2]];
  for (const [hx1, hz1, hx2, hz2] of holes) {
    const next = [];
    for (const [a, b, c, d] of rects) {
      if (hx2 <= a || hx1 >= c || hz2 <= b || hz1 >= d) { next.push([a, b, c, d]); continue; }
      if (hz1 > b) next.push([a, b, c, hz1]);
      if (hz2 < d) next.push([a, hz2, c, d]);
      const zb = Math.max(b, hz1), ze = Math.min(d, hz2);
      if (hx1 > a) next.push([a, zb, hx1, ze]);
      if (hx2 < c) next.push([hx2, zb, c, ze]);
    }
    rects = next;
  }
  for (const [a, b, c, d] of rects) world.boxMM(a, y0, b, c, y1, d, surf, { noShadow: true });
}

export function buildOffices(world) {
  world.clear();
  world.bounds = { minX: -W, maxX: W, minZ: -D, maxZ: D };
  // the shell (floor, outer walls, roof, upper slab) and each side's fit-out are building models (buildings.js 'office')
  world.beginBuilding({ id: 'offices:shell', model: 'office', surface: 'wall' });
  world.boxMM(-W - 2, -1, -D - 2, W + 2, 0, D + 2, 'floor');
  // outer walls with windows on both floors
  const wins = (len, f0) => [0.15, 0.32, 0.5, 0.68, 0.85].map((f) => ({ at: len * f, w: 2.2, bottom: f0 + 1.0, top: f0 + 2.6 }));
  for (const y of [0, F2]) {
    const h = y === 0 ? F2 : CEIL - F2;
    world.wall(-W, -D, W, -D, y, h, 0.4, 'wall', wins(2 * W, 0));
    world.wall(-W, D, W, D, y, h, 0.4, 'wall', wins(2 * W, 0));
    world.wall(-W, -D, -W, D, y, h, 0.4, 'wall', wins(2 * D, 0).slice(1, 4));
    world.wall(W, -D, W, D, y, h, 0.4, 'wall', wins(2 * D, 0).slice(1, 4));
  }
  // roof and upper slab don't cast shadows: daylight reads as coming in through the windows and skylights
  world.boxMM(-W - 1, CEIL, -D - 1, W + 1, CEIL + 0.4, D + 1, 'roof', { noShadow: true });
  // upper floor, with the atrium and the two corner stairwells cut out
  const holes = [[-10, -6, 10, 6], [-28.6, -19.8, -21.4, -15.6], [21.4, 15.6, 28.6, 19.8]];
  slab(world, -W, -D, W, D, F2 - 0.3, F2, holes, 'floor');
  world.endBuilding();
  sign(world, 'GLASSHOUSE', 0, F2 + 2.4, -6.2, Math.PI, 0.5);
  sign(world, 'GLASSHOUSE', 0, F2 + 2.4, 6.2, 0, 0.5);

  for (const s of [1, -1]) {
    const k = kit(world, s);
    world.beginBuilding({ id: 'offices:fitout' + (s > 0 ? '.a' : '.b'), model: 'office', style: { allInterior: true }, rot: s > 0 ? 0 : Math.PI });
    // atrium stairs (north side for s = 1): from x -2 up to the floor edge at x -10
    world.stairs(k.X(-2), 0, k.Z(4.6), 2.4, F2, 8, 12, k.dir('-x'), 'concrete');
    // atrium railings (gap where the stairs arrive)
    k.box(-4, F2, -6.1, 12, 1.0, 0.15, 'dark');                       // south edge, west half
    k.box(-10.1, F2, -1.2, 0.15, 1.0, 9.6, 'dark');                   // west edge (stairs arrive at its north end)
    k.box(5, F2, 6.1, 10, 1.0, 0.15, 'dark');                         // north edge, east half
    // corner stairwell (south-west): up along the south wall into the slab hole
    world.stairs(k.X(-28.2), 0, k.Z(-17.6), 2.6, F2, 6.4, 12, k.dir('+x'), 'concrete');
    k.box(-25, F2, -15.5, 7.2, 1.0, 0.15, 'dark');                    // rail round the stairwell
    // ---- ground floor
    k.box(-26, 0, 0, 1.0, 1.15, 6, 'crate');                          // reception desk
    k.box(-24, 0, 0, 0.4, 2.6, 10.5, 'wall');                         // spawn shield behind it
    for (const z of [-3, 0, 3]) k.spawn(0, -30, z, -Math.PI / 2);
    // meeting room (north-west): walls with a door and an interior window
    world.wall(k.X(-21), k.Z(10), k.X(-13), k.Z(10), 0, F2 - 0.3, 0.2, 'blue', [{ at: 2, w: 1.6, bottom: 0, top: 2.3 }, { at: 6, w: 2, bottom: 1.0, top: 2.2 }].map((o) => (s > 0 ? o : { ...o, at: 8 - o.at })));
    world.wall(k.X(-13), k.Z(10.1), k.X(-13), k.Z(16), 0, F2 - 0.3, 0.2, 'blue', [{ at: 3, w: 1.6, bottom: 1.0, top: 2.2 }]);
    k.box(-17, 0, 14, 4.4, 0.8, 1.8, 'crate');                        // table
    // cubicle block (south-west)
    for (const z of [-15, -11]) k.box(-16, 0, z, 9, 1.3, 0.15, 'canvas');
    for (const x of [-20, -16, -12]) k.box(x, 0, -13, 0.15, 1.3, 8, 'canvas');
    // kitchen counters and a shared spawn behind them (north middle)
    k.box(-3, 0, 13.2, 6, 1.1, 0.9, 'wall');                          // counter (waist high)
    k.box(-3, 0, 14.6, 6.8, 2.6, 0.5, 'wall');                        // tall kitchen units behind it
    k.box(-6.4, 0, 17.3, 0.4, 2.6, 5.4, 'wall');
    k.box(0.6, 0, 18.7, 0.4, 2.6, 2.4, 'wall');                       // short return: the way out is east, past it
    for (const x of [-4, -1]) k.spawn('any', x, 18, 0);
    k.crate(-8, -10, 2); k.crate(8, -14, 1);
    // structural columns at the atrium corners, both floors (break the long lines across each floor)
    for (const [x, z] of [[-10.6, 6.6], [-10.6, -6.6]]) { k.box(x, 0, z, 0.8, F2 - 0.3, 0.8, 'concrete'); k.box(x, F2, z, 0.8, CEIL - F2, 0.8, 'concrete'); }
    k.box(-22, 0, 9, 1.0, 1.6, 1.0, 'green');                        // planter
    // ---- upper floor
    world.wall(k.X(-30), k.Z(8), k.X(-21), k.Z(8), F2, CEIL - F2, 0.2, 'blue', [{ at: 6, w: 1.6, bottom: 0, top: 2.3 }].map((o) => (s > 0 ? o : { ...o, at: 9 - o.at })));
    world.wall(k.X(-21), k.Z(8.1), k.X(-21), k.Z(19.6), F2, CEIL - F2, 0.2, 'blue', [{ at: 4, w: 2, bottom: 1.0, top: 2.2 }]);
    for (const [x, z] of [[-27, 12], [-24, 15]]) k.spawn(0, x, z, -Math.PI / 2, F2 + 0.05);
    k.box(-26, F2, 17.5, 3, 0.8, 1.4, 'crate');                       // desk in the corner office
    for (const z of [10, 14]) k.box(-15, F2, z, 9, 1.3, 0.15, 'canvas');
    for (const x of [-18, -12]) k.box(x, F2, 12, 0.15, 1.3, 7, 'canvas');
    // server room (south, upstairs): racks in rows
    world.wall(k.X(-20), k.Z(-10), k.X(-12), k.Z(-10), F2, CEIL - F2, 0.2, 'dark', [{ at: 4, w: 1.6, bottom: 0, top: 2.3 }]);
    for (const x of [-18.5, -15.5]) k.box(x, F2, -15, 1.0, 2.2, 6, 'dark');
    k.box(-4, F2, -14, 2.4, 1.2, 1.2, 'crate');
    world.endBuilding();
    // lights: one per floor per side
    lamp(world, k.X(-16), F2 - 0.5, k.Z(0), 5);
    lamp(world, k.X(-16), CEIL - 0.5, k.Z(0), 5);
  }

  const lanes = [
    { name: 'ground', w: 0.3, pts: [[-28, 4], [-20, 4], [-12, 0], [0, -2], [12, 0], [20, -4], [28, -4]] },
    { name: 'up-atrium', w: 0.25, pts: [[-28, 4], [-12, 6], [-1.6, 4.6, 0], [-11, 4.6, F2], [-18, -4, F2], [0, -8, F2], [18, 4, F2], [26, 12, F2]] },
    { name: 'stairwell', w: 0.2, pts: [[-28, -4], [-29, -12], [-28.4, -17.6, 0], [-21, -17.6, F2], [-10, -12, F2], [10, -10, F2], [20, 0, F2]] },
    { name: 'north', w: 0.25, pts: [[-28, 6], [-18, 8], [-8, 11], [6, 12], [18, 8], [28, 4]] },
  ];
  return {
    name: 'Glasshouse Offices', dummies: [], lanes, symmetry: 'rotate',
    sky: 0xb9c9d6, fog: [0xc4cfd8, 60, 200], sun: [-40, 70, 25],
    light: { hemi: 2.3, sun: 1.8, sky: 0xeef2f6, ground: 0x7a7670 },
  };
}
