// Sirocco: a sun-baked desert town (116 × 84 m) for 5v5–6v6. Rotationally symmetric (s = 1 is team 0's west side).
//
//                                   north wall
//   +----------------------------------------------------------------------------+
//   | NW house   ║      [N1 house]     shared·      [N2 house]        [corner hs] |
//   |  yard      ║gate   ── LONG STREET ─────────────────────────   PLAZA ▄▄▄▄   |
//   |            ║doors   car   crates   stall   sandbags   car      (raised)    |
//   |  ┌───────┐  [A house]│[B1 house, roof]│▒│[hall]│[D1 house][D2] │alley│[E]    |
//   | W│ spawn │ ── MID ──────────────────  ▌doors▐  ─────────────────────    │E  |
//   |  │  court│    [E]│alley│[D2][D1 house]│[hall]│▒│[B1 house]│[A house]  spawn |
//   |  └───────┘  PLAZA ▄▄▄▄     ── SOUTH STREET ──────────────────   gate║      |
//   |   (raised)  car  sandbags  stall  crates  car                      doors║    |
//   +----------------------------------------------------------------------------+
//
//   - Three ways across: the long street (north for team 0, through its own gate doors), mid (a 14 m wide street
//     split in the middle by a wall with one open door), and the far street (south for team 0, ending at the
//     enemy's gate). Each side has a raised plaza by its spawn at the far end of the other team's long street.
//   - The blocks between mid and the streets: a through-house and a market hall (doors both ends) to flank mid; a
//     closed house with roof access over mid; an alley on the enemy's end.
//   Spawns: each team's walled courtyard (shield wall facing mid) and two points in its plaza corner; a shared pocket
//   on each long street's outer edge.
// Sightlines: mid's door gap is the one long line (the courtyard shields stop it); cover breaks the streets up.
import { ground, perimeter, kit, sign } from './map_kit.js';
import { tree } from './terrain.js';

const W = 58, D = 42;

export function buildSirocco(world) {
  world.clear();
  world.bounds = { minX: -W, maxX: W, minZ: -D, maxZ: D };
  ground(world, W, D, 'sand');
  perimeter(world, W, D, 7, 'sand');
  const deco = { noCollide: true, noShadow: true };
  world.boxMM(-W, 0, -1.6, W, 0.015, 1.6, 'dirt', deco);           // a cart track worn down the middle of mid

  // ---- mid doors: a wall across mid with one door gap (3.6 m) in the middle; each half is the other's rotation
  for (const s of [1, -1]) {
    const k = kit(world, s);
    world.beginBuilding({ id: 'sirocco:middoors' + (s > 0 ? '.a' : '.b'), model: 'adobe', rot: s > 0 ? 0 : Math.PI, surface: 'sand' });
    k.boxMM(-0.3, 0, 1.8, 0.3, 4, 7, 'sand');                         // wall from the gap to the block fronts
    k.boxMM(-0.3, 3, 0, 0.3, 4, 1.8, 'sand');                         // lintel over the gap
    world.endBuilding();
    k.boxMM(0.3, 0, 1.8, 2.1, 2.9, 2.0, 'crate');                      // a door leaf swung open (east side for s = 1)
  }

  for (const s of [1, -1]) {
    const k = kit(world, s);
    const rot = s > 0 ? 0 : Math.PI;
    // a wall (x1, z1) -> (x2, z2) as described for s = 1, openings measured from (x1, z1)'s end along it
    const wallK = (x1, z1, x2, z2, h, t, surf, ops = []) => {
      const len = Math.abs(x2 - x1) + Math.abs(z2 - z1);
      const lo = Math.min(x1, x2) === x1 && Math.min(z1, z2) === z1;      // (x1, z1) is the low end for s = 1
      const flipAt = s > 0 ? !lo : lo;                                    // after the rotation the low end swaps
      world.wall(k.X(x1), k.Z(z1), k.X(x2), k.Z(z2), 0, h, t, surf, ops.map((o) => (flipAt ? { ...o, at: len - o.at } : o)));
    };

    // ---------------------------------------------------------------- spawn courtyard (west for team 0)
    world.beginBuilding({ id: 'sirocco:court' + (s > 0 ? '.a' : '.b'), model: 'adobe', rot, surface: 'sand' });
    wallK(-58, 12, -45.7, 12, 4, 0.6, 'sand', [{ at: 7, w: 4, bottom: 0, top: 4 }]);          // north side, exit at x -51
    wallK(-58, -12, -45.7, -12, 4, 0.6, 'sand', [{ at: 7, w: 4, bottom: 0, top: 4 }]);        // south side, exit at x -51
    wallK(-46, -11.7, -46, 11.7, 4, 0.6, 'sand', [{ at: 11.7, w: 5, bottom: 0, top: 3.2 }]); // east side: arch to mid
    world.endBuilding();
    k.box(-50.5, 0, 0, 0.6, 2.6, 9, 'sand');                           // shield wall: mid can't see in
    for (const z of [-7.5, -3.5, 3.5, 7.5]) k.spawn(0, -55.5, z, -Math.PI / 2);
    k.crate(-56.6, 10.4, 1); k.crate(-56.6, -10.4, 2);
    tree(world, k.X(-48.5), 0, k.Z(-8.5), 7.5, s > 0 ? 21 : 22, 'jungle');   // date palm in the corner

    // ---------------------------------------------------------------- north-west yard and the gate doors
    k.house(-56, 32, -46, 41.7, { id: 'sirocco:nwhouse', model: 'adobe', surface: 'sand', floors: 2, doors: 's' });
    k.crate(-44, 31, 2); k.crate(-42.8, 31, 1);
    k.sandbags(-40, 25.5, 3.2, true);
    k.car(-52, 23, false, 'yellow');
    world.beginBuilding({ id: 'sirocco:gate' + (s > 0 ? '.a' : '.b'), model: 'adobe', rot, surface: 'sand' });
    wallK(-34, 22, -34, 41.7, 4.5, 0.6, 'sand', [{ at: 7, w: 4, bottom: 0, top: 3.4 }]);    // gate gap: z 27..31
    world.endBuilding();
    k.boxMM(-33.7, 0, 30.8, -31.9, 3.2, 31.0, 'crate');                // gate leaves, both swung open
    k.boxMM(-36.1, 0, 27.0, -34.3, 3.2, 27.2, 'crate');

    // ---------------------------------------------------------------- the blocks between mid and the long street
    k.house(-44, 7, -30, 22, { id: 'sirocco:through', model: 'adobe', surface: 'sand', floors: 2, doors: 'ns' });   // mid <-> yard
    k.house(-30, 7, -16, 22, { id: 'sirocco:roofhouse', model: 'adobe', surface: 'sand', doors: 'n', roof: true });  // windows on mid
    k.boxMM(-16, 0, 6.7, -12, 3.5, 7.0, 'sand');                       // closes the roof-stairs alley off from mid
    k.house(-12, 7, -2, 21, { id: 'sirocco:hall', model: 'shop', doors: 'ns' });                   // market hall
    k.crate(-8.6, 13, 2); k.crate(-5.2, 15.4, 1);                       // stock inside the hall
    k.house(-2, 7, 12, 22, { id: 'sirocco:d1', model: 'adobe', surface: 'sand', floors: 2, doors: 'n' });
    k.house(12, 7, 26, 22, { id: 'sirocco:d2', model: 'plasterhouse', style: { tint: 0xc9b48c }, doors: 'n' });
    k.crate(28, 14, 1);                                                // in the alley (x 26..30)
    k.house(30, 7, 44, 16, { id: 'sirocco:e', model: 'adobe', surface: 'sand', doors: 'nw' });

    // ---------------------------------------------------------------- mid cover
    k.crate(-30, 3.2, 2); k.crate(-28.8, 3.2, 1);
    k.crate(-16, 0.6, 1);                                              // half-blocks the line through the door gap
    k.crate(-5, 4.8, 1);
    k.crate(14, 4.6, 2);
    k.car(24, 3.6, true, 'grey', 'wreck');
    k.sandbags(36, 5.2, 3, true);

    // ---------------------------------------------------------------- the long street (z 22..33)
    k.house(-28, 33, -16, 41.7, { id: 'sirocco:n1', model: 'adobe', surface: 'sand', doors: 's' });
    k.house(6, 33, 18, 41.7, { id: 'sirocco:n2', model: 'adobe', surface: 'sand', floors: 2, doors: 's' });
    k.car(-22, 25.4, true, 'white');
    k.crate(-10, 28.4, 2); k.crate(-8.8, 28.4, 1); k.crate(-10, 29.6, 1);
    // market stall: counter of crates under a canvas awning (walk-under; the awning doesn't collide)
    k.box(-3, 0, 30.6, 3.6, 1.1, 1.0, 'crate');
    k.box(-3, 2.5, 30.6, 4.4, 0.12, 3.2, 'canvas', { noCollide: true });
    for (const x of [-5, -1]) k.box(x, 0, 29.2, 0.12, 2.5, 0.12, 'crate', { noCollide: true });
    k.sandbags(9, 26.4, 3.2, true);
    k.car(21, 29.6, false, 'blue');
    k.barrier(27, 25, 3, false);
    // shared spawn pocket on the outer edge between the two north houses, walled off from the street
    k.box(-6, 0, 35.2, 9, 2.6, 0.6, 'sand');
    for (const x of [-8.5, -3.5]) k.spawn('any', x, 39, 0);

    // ---------------------------------------------------------------- the plaza (team 1's end of this street)
    k.box(41, 0, 30, 10, 1.2, 8, 'sand');                              // raised flagstone platform
    world.stairs(k.X(33.6), 0, k.Z(30), 3, 1.2, 2.4, 4, k.dir('+x'), 'sand');
    world.stairs(k.X(42), 0, k.Z(23.6), 3, 1.2, 2.4, 4, k.dir('+z'), 'sand');
    world.box(k.X(38.5), 1.2, k.Z(32.5), 1.2, 1.2, 1.2, 'crate');
    k.box(44.5, 1.2, 27.8, 2.4, 1.0, 1.2, 'crate');
    k.box(43, 1.2, 33, 1.4, 0.9, 1.4, 'rubble');                       // well
    k.house(46, 34, 56, 41.7, { id: 'sirocco:corner', model: 'adobe', surface: 'sand', doors: 's' });
    k.box(49.5, 0, 24, 0.6, 2.6, 7, 'sand');                           // plaza spawn shield
    for (const z of [22, 26]) k.spawn(1, 53.5, z, Math.PI / 2);
    k.car(36, 19.5, true, 'red');
    tree(world, k.X(33), 0, k.Z(38), 8, s > 0 ? 31 : 32, 'jungle');
    tree(world, k.X(54), 0, k.Z(30), 7, s > 0 ? 41 : 42, 'jungle');
  }

  sign(world, 'SIROCCO', -W + 0.5, 4.5, 0, Math.PI / 2, 0.7);
  sign(world, 'SIROCCO', W - 0.5, 4.5, 0, -Math.PI / 2, 0.7);
  sign(world, 'SOUK', -7, 2.8, 6.75, Math.PI, 0.5);
  sign(world, 'SOUK', 7, 2.8, -6.75, 0, 0.5);

  // ---------------------------------------------------------------- AI lanes (team 0; team 1 uses the rotation)
  const lanes = [
    { name: 'long', w: 0.3, pts: [[-55, 3], [-51, 14], [-44, 26], [-34, 29], [-22, 29], [-6, 27.5], [10, 29], [30, 28], [40, 22], [51, 14], [52, 4]] },
    { name: 'mid', w: 0.3, pts: [[-55, 0], [-47, 0], [-36, 1], [-20, 3.5], [-4, 0], [6, -3.5], [24, -1], [40, -2], [47, 0], [52, 0]] },
    { name: 'hall', w: 0.15, pts: [[-55, 3], [-47, 0], [-32, 5.5], [-7, 5], [-7, 14], [-7, 24], [10, 30], [30, 28], [40, 22], [51, 14], [52, 4]] },
    { name: 'far', w: 0.25, pts: [[-55, -3], [-51, -14], [-44, -21], [-32, -26], [-10, -28], [10, -26], [22, -29], [34, -29], [44, -27], [51, -14], [52, -3]] },
    { name: 'roof', w: 0.1, pts: [[-55, 3], [-47, 0], [-40, 6], [-37, 23], [-26, 24], [-13, 24], [-13, 9], [-15, 9.5, 2.2], [-22, 14, 3.5]], hold: 12, face: [0, 2] },
  ];
  return {
    name: 'Sirocco', dummies: [], lanes, symmetry: 'rotate',
    sky: 0xb7cde0, fog: [0xdccdb0, 70, 240], sun: [-45, 85, 20],
    light: { hemi: 1.35, sun: 2.4, sky: 0xe8eef2, ground: 0xa08a64, sunColor: 0xfff0d6 },
  };
}
