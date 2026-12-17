// Verdant Ruins: a jungle temple (140 × 100 m) for 6v6. Heightfield terrain, rotationally symmetric (s = 1 is team 0's
// west side).
//
//   - A four-tier stepped temple in the middle (tiers 2 m: climbable from any side) with stone stairs up the west and
//     east faces to a pillared shrine on top (8 m).
//   - A shallow moat round the temple (1.2 m down, sloping banks you can walk in and out of) and a river from it to the
//     north and south edges, with stone bridges over the moat (by the stairs) and over the river.
//   Ground: 0.5 m cells, smooth (terrain.js smoothGround); the temple tiers stay sheer stone.
//   - Ruined walls, broken pillars, dense jungle trees and bushes.
//   Spawns: behind ruin walls on the west edge and in the north-west for team 0; shared spawns south-west / north-east.
import { Terrain, KIND, symNoise, boulder, tree, bush, rand01 } from './terrain.js';
import { kit, sign, water } from './map_kit.js';

const W = 70, D = 50;
const smooth01 = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const tierH = (x, z) => { const r = Math.max(Math.abs(x), Math.abs(z)); return r < 3 ? 8 : r < 5.5 ? 6 : r < 8 ? 4 : r < 11 ? 2 : null; };

export function buildRuins(world) {
  world.clear();
  world.bounds = { minX: -W, maxX: W, minZ: -D, maxZ: D };
  const T = new Terrain(-W, -D, W, D, 0.5);
  T.wallColor = [0x7d, 0x80, 0x6e];                              // mossy stone
  T.layer((x, z) => {
    const n = symNoise(x * 0.04, z * 0.04, 41, 3);
    return { h: 0.6 * smooth01(0.55, 0.68, n), kind: symNoise(x * 0.12, z * 0.12, 42) > 0.62 ? KIND.mud : KIND.jungle };
  }, false);
  // moat ring and the river channel (north and south of the moat), 1.2 m down with sloping banks
  const bank = (d, half) => -1.2 * (1 - smooth01(half - 1.6, half, d));        // d = distance from the channel's middle
  T.layer((x, z) => {
    const r = Math.max(Math.abs(x), Math.abs(z));
    const m = r > 12.2 && r < 17.3 ? bank(Math.abs(r - 14.75), 2.55) : 0;
    const rx = Math.abs(x + 1.2 * Math.sin(z * 0.08));
    const v = Math.abs(z) >= 14.75 && rx < 3.8 ? bank(rx, 3.8) : 0;
    const h = Math.min(m, v);
    return h < -0.02 ? { h, kind: h < -0.5 ? KIND.mud : undefined } : null;
  });
  // overgrown rubble mounds (eye-level cover across the field)
  T.layer((x, z) => {
    for (const [cx, cz, r, h] of [[-40, 6, 3.6, 2.4], [-46, -10, 4, 2.8], [-30, 22, 3.2, 2.4], [-20, -34, 3.6, 2.4], [-52, 22, 3.4, 2.4], [-38, -36, 3.2, 2.0], [-24, 36, 3, 2.4], [-14, 22, 2.6, 2.0], [-34, -20, 3, 2.4], [-48, 44, 3, 2.4]]) {
      const q = Math.hypot(x - cx, z - cz) / (r + 1.2);
      if (q < 1) return { h: (h + 0.3 + 0.4 * symNoise(x * 0.5, z * 0.5, 45)) * smooth01(0, 0.4, 1 - q), kind: KIND.jungle };
    }
    return null;
  });
  // the temple tiers (stone)
  T.layer((x, z) => { const h = tierH(x, z); return h !== null ? { h, kind: KIND.rock } : null; });
  // boundary: jungle-covered bank
  T.layer((x, z) => {
    const v = Math.pow(Math.pow(Math.abs(x) / (W + 2), 6) + Math.pow(Math.abs(z) / (D + 2), 6), 1 / 6);
    if (v > 0.955 - 0.03 * symNoise(x * 0.05, z * 0.05, 43)) return { h: 7 + 2 * symNoise(x * 0.1, z * 0.1, 44), kind: KIND.jungle };
    return null;
  }, false);
  T.smoothGround(0.2, 1.0, { low: true });
  T.build(world);
  const gy = (x, z) => T.heightAt(x, z);                 // collision height (spawns)
  const sy = (x, z) => T.surfaceY(x, z) ?? gy(x, z);     // drawn ground (props)
  water(world, -16.5, -16.5, 16.5, 16.5, -0.6, 0x2f4a3a);                       // moat (the temple hides the middle)
  water(world, -4, 16.5, 4, D, -0.6, 0x2f4a3a);
  water(world, -4, -D, 4, -16.5, -0.6, 0x2f4a3a);

  // shrine on top (centre, symmetric): four pillars and a slab roof
  world.beginBuilding({ id: 'ruins:shrine', model: 'shrine' });
  for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) world.box(x, 8, z, 0.7, 2.6, 0.7, 'rubble');
  world.box(0, 10.6, 0, 5.4, 0.4, 5.4, 'rubble');
  world.box(0, 8, 0, 1.4, 1.0, 1.4, 'rubble');                                 // altar
  world.endBuilding();

  for (const s of [1, -1]) {
    const k = kit(world, s);
    const bld = (id, model) => world.beginBuilding({ id: id + (s > 0 ? '.a' : '.b'), model, rot: s > 0 ? 0 : Math.PI });
    bld('ruins:temple-stairs', 'shrine');
    // stairs up the west face (x -16.5 -> -3, rising 8 m) and the bridge over the moat to them
    k.box(-16.5, -0.1, 0, 4, 0.1, 3.2, 'rubble');
    world.stairs(k.X(-14.6), 0, 0, 3, 8, 11.6, 22, k.dir('+x'), 'rubble');
    // bridges over the river (north for s = 1)
    k.box(0, 0, 32, 9, 0.25, 3.4, 'rubble');
    k.box(-4.3, 0.25, 32, 0.4, 0.8, 3.4, 'rubble'); k.box(4.3, 0.25, 32, 0.4, 0.8, 3.4, 'rubble');
    world.endBuilding();
    bld('ruins:ruined-walls', 'ruin');
    // ruins: broken walls with gaps, pillars
    for (const [x, z, len, along, h] of [[-30, 10, 8, false, 2.6], [-24, -12, 7, true, 2.2], [-42, -24, 6, true, 2.6], [-16, 24, 6, true, 1.8], [-36, 28, 5, false, 2.4], [-22, 40, 6, true, 2.6]]) {
      const w = along ? len : 0.8, d = along ? 0.8 : len, y = T.groundUnder(k.X(x), k.Z(z), w, d), top = sy(k.X(x), k.Z(z)) + h;
      k.box(x, y, z, w, top - y, d, 'rubble');
    }
    for (const [x, z, h] of [[-26, 2, 4], [-26, -4, 2.2], [-12, -24, 3.5], [-34, -6, 3], [-8, 40, 2.8]]) { const y = T.groundUnder(k.X(x), k.Z(z), 1, 1); k.box(x, y, z, 1.0, h + sy(k.X(x), k.Z(z)) - y, 1.0, 'rubble'); }
    // spawns: west edge behind a ruin wall; north-west behind another
    k.box(-58, 0, 0, 0.8, 2.6, 9, 'rubble');
    k.box(-61.5, 0, 5.6, 6, 2.6, 0.8, 'rubble'); k.box(-61.5, 0, -5.6, 6, 2.6, 0.8, 'rubble');   // side walls
    for (const z of [-3, 0, 3]) k.spawn(0, -64, z, -Math.PI / 2, gy(k.X(-64), k.Z(z)) + 0.05);
    k.box(-52, 0, 36, 7, 2.6, 0.8, 'rubble');
    k.box(-48.3, 0, 40, 0.8, 2.6, 7, 'rubble');
    for (const x of [-56, -52]) k.spawn(0, x, 41, -Math.PI / 2, gy(k.X(x), k.Z(41)) + 0.05);
    // shared spawn south-west (the rotation puts one north-east)
    k.box(-30, 0, -38, 7, 2.6, 0.8, 'rubble');
    k.box(-25.6, 0, -42, 0.8, 2.6, 7, 'rubble');
    for (const x of [-32, -28]) k.spawn('any', x, -43, Math.PI, gy(k.X(x), k.Z(-43)) + 0.05);
    world.endBuilding();
    // jungle: trees and bushes on level ground away from the temple, water and spawns
    let n = 0;
    for (let i = 0; i < 600 && n < 70; i++) {
      const x = -66 + rand01(i, 51) * 64, z = -46 + rand01(i, 52) * 92;
      if (Math.max(Math.abs(x), Math.abs(z)) < 19 || Math.abs(x) < 5 || x < -56 || (x < -24 && Math.abs(z) < 3)) continue;
      if (Math.abs(sy(x, z) - sy(x + 1.5, z)) > 0.41 || Math.abs(sy(x, z) - sy(x, z + 1.5)) > 0.41 || sy(x, z) < -0.1) continue;
      const [tx, tz] = [k.X(x), k.Z(z)];
      const r = rand01(i, 53);
      if (r < 0.5) tree(world, tx, sy(tx, tz) - 0.1, tz, 9 + rand01(i, 54) * 5, s > 0 ? i : i + 700, 'jungle');
      else if (r < 0.8) bush(world, tx, sy(tx, tz) - 0.1, tz, 1 + rand01(i, 55) * 0.8, i + (s > 0 ? 0 : 300));
      else boulder(world, tx, T.groundUnder(tx, tz, 1.6, 1.5), tz, 1.6, 1.3, 1.5, s > 0 ? 1100 + i : 1600 + i, 0x6f735f);
      n++;
    }
  }
  sign(world, 'VERDANT RUINS', -W + 4, 3.5, 0, Math.PI / 2, 0.6);
  sign(world, 'VERDANT RUINS', W - 4, 3.5, 0, -Math.PI / 2, 0.6);

  const lanes = [
    { name: 'temple', w: 0.25, pts: [[-60, 4], [-30, 0], [-17, 0], [-14, 0, 0], [-4, 0, 8], [0, 0, 8]], hold: 12, face: [30, 0] },
    { name: 'north', w: 0.3, pts: [[-60, 6], [-40, 18], [-14, 30], [0, 32], [16, 28], [40, 14], [60, 4]] },
    { name: 'south', w: 0.3, pts: [[-60, -6], [-40, -18], [-18, -26], [0, -34], [16, -30], [40, -16], [60, -4]] },
    { name: 'moat', w: 0.15, pts: [[-60, -4], [-30, -8], [-16, -14], [0, -15], [15, -14], [30, -6], [60, 0]] },
  ];
  return {
    name: 'Verdant Ruins', dummies: [], lanes, symmetry: 'rotate',
    sky: 0x9fb99a, fog: [0x93ad8f, 30, 150], sun: [-40, 70, 30],
    light: { hemi: 1.3, sun: 2.1, sky: 0xd8ecd0, ground: 0x2f3b24, sunColor: 0xfff4d6 },
  };
}
