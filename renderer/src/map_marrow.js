// Marrow Street: an urban block (100 × 64 m) for 6v6. Rotationally symmetric (s = 1 is team 0's west side).
//
//   - Main street runs west-east through the middle, past a plaza with a fountain; wrecked cars and barriers in it.
//   - Two-storey buildings line both sides (enterable, upper floors with windows; two have roof access).
//   - Alleys between the buildings connect the street to the back lanes along the north and south walls.
//   Spawns: each team has a barricaded street-end spawn and a spawn inside its corner building; two shared spawns
//   in the alley mouths on the back lanes.
import { ground, perimeter, kit, sign } from './map_kit.js';

const W = 50, D = 32;

export function buildMarrow(world) {
  world.clear();
  world.bounds = { minX: -W, maxX: W, minZ: -D, maxZ: D };
  ground(world, W, D, 'concrete');
  perimeter(world, W, D, 8, 'wall');
  const deco = { noCollide: true, noShadow: true };
  world.boxMM(-W, 0, -6, W, 0.02, 6, 'dark', deco);              // asphalt
  world.boxMM(-W, 0, 6, W, 0.12, 8, 'concrete', deco);           // kerbs / pavement
  world.boxMM(-W, 0, -8, W, 0.12, -6, 'concrete', deco);
  // plaza fountain (centre, symmetric)
  world.box(0, 0, 0, 4, 0.7, 4, 'concrete');
  world.box(0, 0.7, 0, 1.0, 1.6, 1.0, 'concrete');

  for (const s of [1, -1]) {
    const k = kit(world, s);
    // ---- buildings north of the street (s = 1; the rotation puts the same south of it)
    k.house(-44, 10, -32, 22, { floors: 2, surface: 'red', doors: 'se', id: 'marrow:corner', model: 'townhouse' });          // corner building (team spawn inside)
    k.house(-26, 12, -12, 24, { floors: 2, surface: 'wall', doors: 'snw', roof: true, id: 'marrow:roofhouse', model: 'plasterhouse' });
    k.house(-4, 14, 8, 24, { floors: 1, surface: 'sand', doors: 'sew', id: 'marrow:shop', model: 'shop' });           // corner shop by the plaza
    k.house(16, 10, 30, 22, { floors: 2, surface: 'red', doors: 'sw', id: 'marrow:terrace', model: 'townhouse', style: { tint: 0x8e4636, shutters: 0x2f4a5c, quoins: true } });
    // back lane cover (between buildings and the north wall)
    k.crate(-29, 27, 2); k.crate(-27.8, 27, 1);
    k.box(6, 0, 28, 0.5, 2.4, 4, 'wall');                        // low dividing wall in the back lane
    k.box(-17, 0, 28.5, 2.6, 2.2, 1.6, 'green'); k.box(24, 0, 25.6, 1.6, 2.2, 2.6, 'green');   // skips
    k.box(-9, 0, 9.2, 2.4, 2.6, 2.4, 'dark');                    // kiosk spanning the pavement to the shop fronts
    // street: cars, barriers
    k.car(-34, 2.6, true, 'blue');
    k.car(-16, -3.2, true, 'red');
    k.car(14, 3.2, true, 'green');
    k.car(-6.5, -4.4, true, 'blue');                              // wreck by the plaza
    k.barrier(-24, 0, 3); k.barrier(-6, 4.2, 2.6);
    // pavement clutter and a box truck: nothing sees the whole length of the street
    k.box(-28, 0, 8.8, 2.2, 2.4, 1.8, 'yellow');                 // newsstand against the shop fronts
    k.box(4, 0, 7.2, 1.4, 2.3, 1.2, 'blue');                     // phone box
    k.box(28, 0, -2.4, 5.6, 2.7, 2.3, 'orange');                 // box truck
    k.box(31.4, 0, -2.4, 1.4, 2.0, 2.2, 'dark');                 // its cab
    // street-end spawn barricade (team 0 west end)
    k.box(-42, 0, 0, 0.6, 2.4, 9.5, 'concrete');
    k.sandbags(-40, 5, 2.6, false); k.sandbags(-40, -5, 2.6, false);
    for (const z of [-3, 0, 3]) k.spawn(0, -47, z, -Math.PI / 2);
    for (const [x, z] of [[-40, 14], [-36, 18]]) k.spawn(0, x, z, -Math.PI / 2);    // inside the corner building
    // shared spawn in the north alley mouth (behind a wall from the street)
    k.box(-8, 0, 27.4, 6, 2.6, 0.5, 'wall');
    for (const x of [-10, -6]) k.spawn('any', x, 30, 0);
    k.lampPost(-20, 7.2); k.lampPost(22, 7.2);
  }
  sign(world, 'MARROW ST', -W + 0.5, 3.5, 0, Math.PI / 2, 0.6);
  sign(world, 'MARROW ST', W - 0.5, 3.5, 0, -Math.PI / 2, 0.6);

  const lanes = [
    { name: 'street', w: 0.35, pts: [[-44, 4], [-30, -4], [-12, 0], [-4, -5], [10, 2], [28, -2], [44, 0]] },
    { name: 'north-back', w: 0.25, pts: [[-44, 6], [-30, 27], [-10, 26], [10, 26], [30, 25], [44, 8]] },
    { name: 'south-back', w: 0.25, pts: [[-44, -6], [-36, -27], [-14, -27], [10, -27], [30, -26], [44, -6]] },
    { name: 'roof', w: 0.1, pts: [[-44, 6], [-12, 9], [-10.2, 12.6, 0], [-14, 23, 6.7]], hold: 12, face: [20, -10] },
  ];
  return { name: 'Marrow Street', dummies: [], lanes, symmetry: 'rotate', sky: 0xa9b8c6, fog: [0xb4bec8, 50, 190], sun: [-40, 75, 30] };
}
