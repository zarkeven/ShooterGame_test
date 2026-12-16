// Saltmarsh Docks: a harbour at night (110 × 72 m) for 6v6. Rotationally symmetric (s = 1 is team 0's west side).
//
//   - Central warehouse with big doors on its short sides and a small door on each long side; crates inside.
//   - Container yard each side: rows of containers, some stacked two high, with crate steps up onto the stacks.
//   - Quays along the north and south edges with dark water beyond, crane gantries and bollards.
//   - Moonlit: low ambient light, blue sky, lamp posts on the quays and in the yard.
//   Spawns: west yard (behind containers) and the north-west quay corner for team 0; shared spawns on the quays.
import { ground, perimeter, kit, sign, water } from './map_kit.js';

const W = 55, D = 36, Q = 30;    // the quay edge is at |z| = Q; water beyond

export function buildDocks(world) {
  world.clear();
  world.bounds = { minX: -W, maxX: W, minZ: -D, maxZ: D };
  ground(world, W, D, 'concrete');
  // walls round three sides, and an invisible one along each quay edge (water beyond)
  world.boxMM(-W - 1, 0, -D - 1, -W, 6, D + 1, 'wall');
  world.boxMM(W, 0, -D - 1, W + 1, 6, D + 1, 'wall');
  world.boxMM(-W, -3, Q, W, 8, Q + 0.5, 'concrete', { invisible: true });
  world.boxMM(-W, -3, -Q - 0.5, W, 8, -Q, 'concrete', { invisible: true });
  world.boxMM(-W, 0, Q - 0.4, W, 0.35, Q, 'yellow');                 // quay edge curb (painted)
  world.boxMM(-W, 0, -Q, W, 0.35, -Q + 0.4, 'yellow');
  water(world, -W - 2, Q + 0.3, W + 2, D + 8, -1.2);
  water(world, -W - 2, -D - 8, W + 2, -Q - 0.3, -1.2);
  world.boxMM(-W - 2, -3, Q, W + 2, -1.2, D + 8, 'dark', { noCollide: true });   // quay walls under the water line
  world.boxMM(-W - 2, -3, -D - 8, W + 2, -1.2, -Q, 'dark', { noCollide: true });

  // ---- central warehouse (symmetric by itself): 24 × 16, 7 m tall
  const t = 0.4, h = 7;
  const big = (len) => [{ at: len / 2, w: 4.4, bottom: 0, top: 4.2 }];
  const small = (len, f) => [{ at: len * f, w: 1.8, bottom: 0, top: 2.3 }, { at: len * (1 - f), w: 1.6, bottom: 1.4, top: 2.4 }];
  world.beginBuilding({ id: 'docks:warehouse', model: 'warehouse', surface: 'blue' });
  world.wall(-12, -8 + t / 2, 12, -8 + t / 2, 0, h, t, 'blue', small(24, 0.3));
  world.wall(-12, 8 - t / 2, 12, 8 - t / 2, 0, h, t, 'blue', small(24, 0.7));
  world.wall(-12 + t / 2, -8 + t, -12 + t / 2, 8 - t, 0, h, t, 'blue', big(16 - 2 * t));
  world.wall(12 - t / 2, -8 + t, 12 - t / 2, 8 - t, 0, h, t, 'blue', big(16 - 2 * t));
  world.boxMM(-12.3, h, -8.3, 12.3, h + 0.3, 8.3, 'roof');
  world.endBuilding();
  world.box(0, 0, 0, 3, 2.4, 2.4, 'crate');                          // pallet stack in the middle

  for (const s of [1, -1]) {
    const k = kit(world, s);
    // warehouse interior cover
    k.crate(-7, 4.5, 2); k.crate(-5.8, 4.5, 1); k.crate(5, -4.6, 1);
    k.box(-4, 0, -5, 3.2, 1.1, 1.0, 'crate');
    // container yard (west for s = 1)
    k.container(-40, 12, false, 'red');
    k.container(-40, 12, false, 'blue', 2.6);                          // stacked
    k.crate(-38.2, 6.0, 1); k.crate(-38.2, 7.2, 2); k.crate(-38.2, 8.4, 3);   // steps 1.2 -> 2.4 -> 3.6 -> stack top 5.2
    k.container(-32, 15, true, 'green');
    k.container(-30, -12, false, 'orange');
    k.container(-30, -12, false, 'orange', 2.6);
    k.container(-22, -20, true, 'blue');
    k.container(-24, 6, false, 'red');
    k.container(-18, 22, true, 'green');
    k.crate(-20, -4, 2); k.crate(-26, -2, 1);
    k.barrier(-16, 12, 3, false);
    // quay: crane gantry legs, bollards, a forklift
    for (const x of [-36, -28]) { k.box(x, 0, 27.5, 1.0, 11, 1.0, 'yellow'); k.box(x, 0, 23, 1.0, 11, 1.0, 'yellow'); }
    k.box(-32, 11, 25.2, 9.0, 1.0, 5.6, 'yellow', { noCollide: true });   // gantry beam overhead
    for (const x of [-46, -14, 6, 24]) k.box(x, 0, 29, 0.6, 0.7, 0.6, 'dark');
    k.box(-6, 0, 24, 2.0, 1.6, 1.2, 'yellow'); k.box(-6.9, 1.6, 24, 0.2, 1.8, 1.0, 'dark');   // forklift
    k.crate(10, 25, 2); k.crate(11.2, 25, 1);
    // spawns: west yard behind the containers, and the north-west quay corner
    k.box(-46, 0, 0, 0.6, 2.6, 11, 'red');                             // shield
    for (const z of [-3, 0, 3]) k.spawn(0, -51, z, -Math.PI / 2);
    k.box(-49.5, 0, 22, 10, 2.6, 0.6, 'blue');                         // corner spawn: wall on its yard side
    for (const x of [-52, -49]) k.spawn(0, x, 26, -Math.PI / 2);
    k.box(-45.5, 0, 26.6, 0.6, 2.6, 5, 'blue');                       // corner spawn: shield toward the quay
    k.container(-14, 26.6, true, 'orange');                            // trailer and pallets break the quay sightline
    k.crate(22, 27.5, 2); k.crate(23.2, 27.5, 1);
    // shared spawn on the north quay: a pocket between a container and two short walls (way out to the south-west/east)
    k.container(2, 21, true, 'red');
    k.box(-2.4, 0, 27.2, 0.6, 2.6, 4.6, 'wall'); k.box(6.4, 0, 27.2, 0.6, 2.6, 4.6, 'wall');
    k.crate(-3.4, 23.5, 2); k.crate(8.4, 23.5, 2);                    // crates in the pocket's corridors
    k.container(-26, 27, true, 'blue');
    k.container(34, 27, true, 'green');                                // another quay container: no quay-long lines
    for (const x of [0, 4]) k.spawn('any', x, 26, 0);
    k.lampPost(-44, 18, 5); k.lampPost(-20, 27, 5); k.lampPost(-28, -2, 5);
  }
  sign(world, 'SALTMARSH', -W + 0.5, 4, 0, Math.PI / 2, 0.7);
  sign(world, 'SALTMARSH', W - 0.5, 4, 0, -Math.PI / 2, 0.7);
  sign(world, 'BERTH 2', 0, 7.6, 8.5, 0, 0.6);
  sign(world, 'BERTH 2', 0, 7.6, -8.5, Math.PI, 0.6);

  const lanes = [
    { name: 'warehouse', w: 0.3, pts: [[-48, 3], [-30, 0], [-12.5, 0], [0, 3], [12.5, 0], [30, 0], [48, -2]] },
    { name: 'north-quay', w: 0.25, pts: [[-48, 6], [-44, 24], [-20, 26], [0, 26], [20, 25], [40, 18], [48, 4]] },
    { name: 'south-yard', w: 0.25, pts: [[-48, -4], [-34, -18], [-16, -16], [0, -22], [16, -16], [34, -6], [48, -2]] },
    { name: 'stack', w: 0.1, pts: [[-48, 5], [-38.2, 5.0, 0], [-38.2, 8.4, 3.6], [-40, 12, 5.2]], hold: 12, face: [0, 0] },
  ];
  return {
    name: 'Saltmarsh Docks', dummies: [], lanes, symmetry: 'rotate',
    sky: 0x0e1626, fog: [0x101a2a, 30, 140], sun: [-30, 60, -40],
    light: { hemi: 0.55, sun: 0.6, sky: 0x5a6a92, ground: 0x1c1c26, sunColor: 0xa8bcff },
  };
}
