// Kiln Yard: a small close-quarters map (64 × 48 m) for 4v4 to 6v6, in an old brickworks courtyard.
//
// Rotationally symmetric like the other maps (every feature at (x, z) also exists at (-x, -z)).
//
//                                north wall
//   +--------------------------------------------------------------+
//   | NW spawn [cont]   crates    N-mid spawn·   ═══ low wall   SE..|
//   |  ┐    [cont]  ═ sandbags                    [cont]  crates   |
//   | W  shield  ruin wall   ┌─ KILN HOUSE ─┐   ruin wall  shield E |
//   | spawn      │door       │  kiln  crates │       door│    spawn |
//   |  ┘    crates  [cont]    └──────────────┘   sandbags ═  [cont] |
//   |...    low wall ═══   ·S-mid spawn      crates   [cont]  SE    |
//   +--------------------------------------------------------------+
//
// Spawns: each team has two shielded spawn areas (west side: W and NW for team 0; the rotated E and SE for team 1),
// and there are two shared ones in the middle of the long walls that either team can get. The game picks the spawn
// point furthest from enemies and out of their sight (Game.chooseSpawn), so spawns move with the fight instead of
// being camped. Every spawn point has a wall or container between it and the open lanes.
// Sightlines: nothing longer than ~35 m without cover breaking it; the house in the middle splits the map.
import { makeSign } from './models.js';

const W = 32, D = 24;            // half sizes
function sign(world, text, x, y, z, ry = 0, h = 0.5) {
  const s = makeSign(text, h);
  s.position.set(x, y, z); s.rotation.y = ry;
  world.group.add(s);
}

export function buildKiln(world) {
  world.clear();
  world.bounds = { minX: -W, maxX: W, minZ: -D, maxZ: D };

  // ground and perimeter
  world.boxMM(-W - 2, -1, -D - 2, W + 2, 0, D + 2, 'concrete');
  world.boxMM(-W - 1, 0, -D - 1, W + 1, 5, -D, 'red');
  world.boxMM(-W - 1, 0, D, W + 1, 5, D + 1, 'red');
  world.boxMM(-W - 1, 0, -D, -W, 5, D, 'red');
  world.boxMM(W, 0, -D, W + 1, 5, D, 'red');
  const deco = { noCollide: true, noShadow: true };
  world.boxMM(-W, 0, -3, W, 0.02, 3, 'dark', deco);          // the cart track through the middle

  // ---------------------------------------------------------------- the kiln house (centre, symmetric by itself)
  const t = 0.3, fh = 3.2, x1 = -6, x2 = 6, z1 = -4.5, z2 = 4.5;
  const door = (len) => ({ at: len / 2, w: 1.8, bottom: 0, top: 2.3 });
  const win = (len, f) => ({ at: len * f, w: 1.4, bottom: 1.0, top: 2.1 });
  // one window per long wall, on opposite ends, so the line between them runs into the kiln
  world.beginBuilding({ id: 'kiln:house', model: 'brickworks', surface: 'red' });
  world.wall(x1, z1 + t / 2, x2, z1 + t / 2, 0, fh, t, 'red', [door(x2 - x1), win(x2 - x1, 0.82)]);
  world.wall(x1, z2 - t / 2, x2, z2 - t / 2, 0, fh, t, 'red', [door(x2 - x1), win(x2 - x1, 0.18)]);
  const dz = z2 - z1 - 2 * t;
  world.wall(x1 + t / 2, z1 + t, x1 + t / 2, z2 - t, 0, fh, t, 'red', [door(dz)]);
  world.wall(x2 - t / 2, z1 + t, x2 - t / 2, z2 - t, 0, fh, t, 'red', [door(dz)]);
  world.boxMM(x1 - 0.2, fh, z1 - 0.2, x2 + 0.2, fh + 0.3, z2 + 0.2, 'roof');
  world.boxMM(x1 + t, -0.05, z1 + t, x2 - t, 0.02, z2 - t, 'floor', { noShadow: true });
  world.box(0, 0, 0, 2.2, 1.9, 1.6, 'dark');                  // the kiln itself (cover in the middle)
  world.box(0, 1.9, 0, 0.7, 1.3, 0.7, 'dark');                 // its chimney stub
  world.endBuilding();
  sign(world, 'KILN', 0, 3.7, z2 + 0.25, 0, 0.5);
  sign(world, 'KILN', 0, 3.7, z1 - 0.25, Math.PI, 0.5);

  // ---------------------------------------------------------------- one side; the other is its rotation
  for (const s of [1, -1]) {
    const P = (x, z) => [s * x, s * z];
    const box = (x, y, z, w, h, d, surf) => { const [a, b] = P(x, z); world.box(a, y, b, w, h, d, surf); };
    const team = s > 0 ? 0 : 1;
    const face = (yaw) => (s > 0 ? yaw : yaw + Math.PI);

    // W spawn: three points along the west wall behind a full-height shield; you leave around its ends
    box(-24.5, 0, 0, 0.6, 2.6, 7.5, 'red');
    for (const z of [-2.5, 0, 2.5]) { const [x, zz] = P(-29, z); world.addSpawn(team, x, 0.05, zz, face(-Math.PI / 2)); }
    // NW spawn: tucked in the corner behind a container and a short wall
    box(-22.5, 0, 17.5, 6, 2.6, 2.4, 'blue');                  // container, along x
    box(-26.5, 0, 14.8, 4.5, 2.6, 0.6, 'red');
    for (const [x, z] of [[-29, 20.5], [-26, 21]]) { const [a, b] = P(x, z); world.addSpawn(team, a, 0.05, b, face(-Math.PI * 0.75)); }
    // shared spawn in the middle of the north wall (the rotation puts one on the south wall)
    box(-4, 0, 17.8, 7, 2.6, 0.6, 'red');
    for (const x of [-6, -2.5]) { const [a, b] = P(x, 21.5); world.addSpawn('any', a, 0.05, b, face(0)); }

    // ruin wall west of the house: a door gap and a window (cover line across mid)
    const [rx] = P(-12, 0);
    world.beginBuilding({ id: 'kiln:ruinwall' + (s > 0 ? '.a' : '.b'), model: 'ruin', rot: s > 0 ? 0 : Math.PI });
    world.wall(rx, -6, rx, 6, 0, 2.6, 0.4, 'rubble', [{ at: 6, w: 1.8, bottom: 0, top: 2.6 }, { at: 2, w: 1.2, bottom: 1.0, top: 1.9 }].map((o) => (s > 0 ? o : { ...o, at: 12 - o.at })));
    world.endBuilding();

    // containers breaking up the lanes
    box(-16, 0, 9.5, 2.4, 2.6, 6, 'orange');                   // north lane, along z
    box(-9, 0, -14, 6, 2.6, 2.4, 'green');                     // south lane, along x
    // crate stack you can climb onto the green container from (1.2 -> 2.6 m: two mantles)
    box(-13.2, 0, -14, 1.2, 1.2, 1.2, 'crate');
    box(-13.2, 0, -15.3, 1.2, 1.2, 1.2, 'crate');
    // crates and sandbags
    for (const [x, z] of [[-19, 4.5], [-19, -5], [-7, 11], [-8.3, 11], [-21, -12], [-3, -10], [16, 20]]) box(x, 0, z, 1.2, 1.2, 1.2, 'crate');
    box(-7.6, 1.2, 11, 1.2, 1.2, 1.2, 'crate');
    box(-17, 0, -2, 0.6, 1.0, 3.2, 'sandbag');
    box(-23, 0, -9, 3.2, 1.0, 0.6, 'sandbag');
    box(-3, 0, 9, 3.2, 1.0, 0.6, 'sandbag');
    // low wall along the north lane (crouch cover, see over it standing)
    box(-11, 0, 14.5, 8, 1.1, 0.5, 'concrete');
    // sightline breakers along the long edges and across the diagonals (no clear line much over 35 m)
    box(4, 0, 21, 2.4, 2.6, 6, 'orange');                      // container against the north wall (rotation: south wall)
    box(-14, 0, 18, 2.2, 1.7, 1.6, 'rubble');                  // brick pile outside the NW spawn
    box(-19, 1.2, -5, 1.2, 1.2, 1.2, 'crate');                 // the crate west of mid, now two high
    box(4.5, 0, 11.5, 1.2, 1.2, 1.2, 'crate');                 // crates by the house's north side
    box(4.5, 1.2, 11.5, 1.2, 1.2, 1.2, 'crate');
    box(-8.5, 0, 7, 1.2, 1.2, 1.2, 'crate');                   // two-high stack off the house's NW corner
    box(-8.5, 1.2, 7, 1.2, 1.2, 1.2, 'crate');
    box(-17, 0, 16.5, 1.2, 1.2, 1.2, 'crate');
    box(-17, 1.2, 16.5, 1.2, 1.2, 1.2, 'crate');
    box(-15, 0, -9.5, 0.5, 2.6, 7, 'red');                     // brick wall across the south-middle strip
    box(-3.5, 0, 2, 1.2, 1.2, 1.2, 'crate');                   // inside the house: a two-high stack in the corner
    box(-3.5, 1.2, 2, 1.2, 1.2, 1.2, 'crate');                 // (stops the north-door-to-west-door line)
    // pallets of bricks by the house
    box(-8, 0, -6.5, 1.6, 0.9, 1.0, 'rubble');
    box(-8, 0.9, -6.5, 1.2, 0.6, 0.8, 'rubble');
  }
  sign(world, 'KILN YARD', -W + 0.4, 3.2, 0, Math.PI / 2, 0.6);
  sign(world, 'KILN YARD', W - 0.4, 3.2, 0, -Math.PI / 2, 0.6);

  // ---------------------------------------------------------------- AI lanes (team 0; team 1 uses the rotation)
  const lanes = [
    { name: 'north', w: 0.3, pts: [[-27, 9], [-20, 12], [-11, 17], [0, 15.5], [12, 17], [20, 10], [27, 4]] },
    { name: 'house', w: 0.3, pts: [[-27, 4], [-18, 1.5], [-12, 0], [-6.8, 0], [0, 2.2], [6.8, 0], [12, 0], [20, 0], [27, 0]] },
    { name: 'south', w: 0.3, pts: [[-27, -5], [-20, -8], [-12, -11], [0, -17], [12, -12], [20, -8], [27, -4]] },
    { name: 'container', w: 0.1, pts: [[-27, -5], [-20, -11], [-13.2, -15.6, 0], [-9, -14, 2.6]], hold: 10, face: [10, -6] },
  ];
  return {
    name: 'Kiln Yard', dummies: [], lanes, symmetry: 'rotate',
    sky: 0xb4c3cf, fog: [0xc2c8cc, 50, 170], sun: [-35, 80, 25],
  };
}
