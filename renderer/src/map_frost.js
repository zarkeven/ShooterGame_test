// Frostline Station: an arctic research outpost (150 × 100 m) for 6v6 to 8v8. Heightfield terrain (snow), rotationally
// symmetric (s = 1 is team 0's west side).
//
//   - Rolling snow hills (all walkable) with grey rock outcrops; a frozen lake sunk 0.8 m in the middle.
//   - Ground: 0.5 m cells, smooth (terrain.js smoothGround); outcrops keep sheer rock faces.
//   - Station buildings each side: two huts (one two-storey), a radar dome on a platform, fuel tanks, an antenna mast.
//   - Snow-capped pines, boulders.
//   Spawns: behind the west huts for team 0 and in the south-west corner; shared spawns at the north-middle ridge.
import * as THREE from './three.js';
import { Terrain, KIND, symNoise, boulder, tree, rand01 } from './terrain.js';
import { kit, sign } from './map_kit.js';

const W = 75, D = 50, LAKE = 17;
const smooth01 = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// distance outside the rectangle x1..x2 × z1..z2 (0 inside)
const outside = (x, z, x1, z1, x2, z2) => Math.hypot(Math.max(x1 - x, 0, x - x2), Math.max(z1 - z, 0, z - z2));

export function buildFrost(world) {
  world.clear();
  world.bounds = { minX: -W, maxX: W, minZ: -D, maxZ: D };
  const T = new Terrain(-W, -D, W, D, 0.5);
  T.wallColor = [0x8e, 0x95, 0x9b];                             // grey rock cliffs instead of sandstone
  // snow hills (gentle, up to ~2.5 m), rock where it's highest
  T.layer((x, z) => {
    const n = symNoise(x * 0.03, z * 0.03, 21, 4);
    const h = Math.max(0, (n - 0.42) * 7);
    return { h, kind: h > 2.2 && symNoise(x * 0.2, z * 0.2, 22) > 0.55 ? KIND.rock : KIND.snow };
  }, false);
  // rock outcrops (cover, ~2-3 m) along each side's approach
  T.layer((x, z) => {
    for (const [cx, cz, r] of [[-38, -8, 3.5], [-22, 24, 3], [-48, 30, 4], [-14, -30, 3.2], [-10, 22, 2.8], [-27, 4, 3], [-6, -21, 2.6], [-44, -22, 3], [-58, 28, 3.2], [-34, 42, 3]]) {
      const q = Math.hypot(x - cx, z - cz) / (r + 0.6);
      if (q < 1) return { h: (2.6 + 1.2 * symNoise(x * 0.4, z * 0.4, 23)) * smooth01(0, 0.3, 1 - q), kind: KIND.rock };
    }
    return null;
  });
  // snowdrift ridges across the middle field (2 m crest: cover standing, climbable), rounded off over 1.4 m
  T.layer((x, z, k) => {
    let best = null;
    for (const [x1, z1, x2, z2] of [[-36, 12, -24, 16], [-30, -14, -20, -10], [-44, 0, -40, 8], [-16, 30, -4, 33], [-20, -40, -8, -37], [-52, -14, -46, -8], [-24, 38, -14, 41], [-40, -32, -30, -29], [-12, 8, -6, 12]]) {
      const m = Math.min(x2 - x1, z2 - z1) / 2, d = outside(x, z, x1 + m, z1 + m, x2 - m, z2 - m);   // from the crest line
      const h = 2.1 * (1 - smooth01(m - 0.6, m + 1.4, d)) + 0.15 * symNoise(x * 0.6, z * 0.6, 27);
      if (h > T.h[k] + 0.05 && (!best || h > best.h)) best = { h, kind: KIND.snow };
    }
    return best;
  });
  // frozen lake (sunk 0.8 m, flat ice) and its snowy shore
  T.layer((x, z) => {
    const r = Math.hypot(x / 1.3, z) + 2 * (symNoise(x * 0.1, z * 0.1, 24) - 0.5);
    if (r < LAKE) return { h: -0.8, kind: KIND.ice };
    if (r < LAKE + 3) return { h: -0.8 * (1 - smooth01(LAKE, LAKE + 3, r)), kind: KIND.snow };
    return null;
  });
  // flat pads for the buildings, blending into the ground round them over 2.5 m
  T.layer((x, z, k) => {
    let f = 1;
    for (const [a, b, c, d] of [[-52, 6, -34, 20], [-36, 26, -26, 34], [-30, -26, -18, -16], [-66, 4, -54, 22], [-66, -42, -54, -27], [-10, 36, 2, 46]]) f = Math.min(f, smooth01(0, 2.5, outside(x, z, a - 1, b - 1, c + 1, d + 1)));
    return f < 1 ? { h: T.h[k] * f, kind: f === 0 ? KIND.snow : undefined } : null;
  });
  // boundary: snowbank wall
  T.layer((x, z) => {
    const v = Math.pow(Math.pow(Math.abs(x) / (W + 2), 6) + Math.pow(Math.abs(z) / (D + 2), 6), 1 / 6);
    if (v > 0.955 - 0.03 * symNoise(x * 0.05, z * 0.05, 25)) return { h: 9 + 2 * symNoise(x * 0.1, z * 0.1, 26), kind: KIND.snow };
    return null;
  }, false);
  T.smoothGround(0.2, 1.0, { low: true });
  T.build(world);
  const gy = (x, z) => T.heightAt(x, z);                 // collision height (spawns)
  const sy = (x, z) => T.surfaceY(x, z) ?? gy(x, z);     // drawn ground (props)

  for (const s of [1, -1]) {
    const k = kit(world, s);
    k.house(-50, 8, -38, 18, { floors: 2, surface: 'orange', doors: 'nse', id: 'frost:lab', model: 'prefab' });          // main lab (two storeys)
    k.house(-36, 26, -26, 34, { floors: 1, surface: 'red', doors: 'sew', id: 'frost:bunkhut', model: 'prefab' });            // bunk hut
    // radar dome on a platform
    k.box(-24, 0, -21, 10, 1.2, 8, 'concrete');
    k.box(-28.4, 0, -21, 1.2, 0.6, 3, 'concrete');                                       // step up onto the platform
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe8ecef, roughness: 0.7 }));
    dome.position.set(k.X(-22), 1.2, k.Z(-21)); dome.castShadow = true; world.group.add(dome);
    k.box(-22, 1.2, -21, 4.4, 2.8, 4.4, 'wall', { invisible: true });                     // the dome's collision
    // fuel tanks and the mast
    for (const z of [-4, -1]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 4, 14), new THREE.MeshStandardMaterial({ color: 0x9a3a2a, roughness: 0.6 }));
      const ty = T.groundUnder(k.X(-30), k.Z(z), 2.2, 4);
      tank.rotation.x = Math.PI / 2; tank.position.set(k.X(-30), ty + 1.1, k.Z(z)); tank.castShadow = true; world.group.add(tank);
      k.box(-30, ty, z, 2.0, 2.2, 3.8, 'red', { invisible: true });
    }
    k.box(-44, T.groundUnder(k.X(-44), k.Z(22), 0.4, 0.4) - 0.1, 22, 0.4, 12, 0.4, 'dark');                                             // antenna mast
    // crates and sled at the station
    k.crate(-36, 12, 2); k.crate(-34.8, 12, 1);
    k.box(-18, T.groundUnder(k.X(-18), k.Z(8), 3, 1.6), 8, 3, 1.1, 1.6, 'crate');
    // spawns: behind the lab, and in the south-west corner behind a snow wall
    k.box(-56, 0, 13, 0.6, 2.6, 9, 'wall');
    k.box(-59.5, 0, 7.8, 7, 2.6, 0.6, 'wall'); k.box(-59.5, 0, 18.2, 7, 2.6, 0.6, 'wall');   // side walls
    for (const z of [10, 13, 16]) k.spawn(0, -62, z, -Math.PI / 2, gy(k.X(-62), k.Z(z)) + 0.05);
    k.box(-58, 0, -30, 7, 2.6, 0.6, 'wall');
    for (const x of [-62, -58]) k.spawn(0, x, -36, -Math.PI / 2, gy(k.X(x), k.Z(-36)) + 0.05);
    // shared spawn north-middle, behind a snow-buried hut wall
    k.box(-4, 0, 38, 8, 2.6, 0.6, 'wall');
    for (const x of [-6, -2]) k.spawn('any', x, 42, 0, gy(k.X(x), k.Z(42)) + 0.05);
    // pines and boulders (canonical west half), kept off the lake, paths and pads
    let n = 0;
    for (let i = 0; i < 500 && n < 60; i++) {
      const x = -70 + rand01(i, 31) * 66, z = -46 + rand01(i, 32) * 92;
      if (Math.hypot(x / 1.3, z) < LAKE + 6 || x < -54) continue;
      if (Math.abs(sy(x, z) - sy(x + 1.5, z)) > 0.41 || Math.abs(sy(x, z) - sy(x, z + 1.5)) > 0.41) continue;
      const [tx, tz] = [k.X(x), k.Z(z)];
      if (rand01(i, 33) < 0.7) tree(world, tx, sy(tx, tz) - 0.1, tz, 7 + rand01(i, 34) * 4, s > 0 ? i : i + 500, 'pine', true);
      else boulder(world, tx, T.groundUnder(tx, tz, 1.6, 1.6), tz, 1.6 + rand01(i, 35), 1.2 + rand01(i, 36) * 0.6, 1.6, s > 0 ? 900 + i : 1500 + i, 0x8e959b);
      n++;
    }
  }
  sign(world, 'FROSTLINE STATION', -W + 4, 4, 0, Math.PI / 2, 0.6);
  sign(world, 'FROSTLINE STATION', W - 4, 4, 0, -Math.PI / 2, 0.6);

  const lanes = [
    { name: 'lake', w: 0.3, pts: [[-60, 6], [-36, 4], [-18, 2], [0, 0], [18, -2], [36, -4], [60, -6]] },
    { name: 'north', w: 0.25, pts: [[-60, 18], [-40, 24], [-20, 30], [0, 34], [20, 30], [44, 14], [60, 4]] },
    { name: 'south', w: 0.25, pts: [[-60, -6], [-44, -18], [-24, -28], [0, -32], [24, -24], [44, -12], [60, -4]] },
    { name: 'lab-top', w: 0.1, pts: [[-60, 12], [-44, 13], [-48, 12, 3.2]], hold: 12, face: [0, 0] },
  ];
  return {
    name: 'Frostline Station', dummies: [], lanes, symmetry: 'rotate',
    sky: 0xcfdbe6, fog: [0xdbe4ec, 40, 190], sun: [-50, 40, 30],
    light: { hemi: 1.45, sun: 2.0, sky: 0xe4eef8, ground: 0x8a96a2, sunColor: 0xfff2e2 },
  };
}
