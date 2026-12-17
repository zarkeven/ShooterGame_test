// Redwater Crossing: a river crossing (124 × 84 m) for 5v5 to 6v6. Heightfield terrain. ASYMMETRIC by design: the
// two halves are built differently, and each side has its own strengths in its own places, not copies of the
// other's.
//
//   Blue (team 0, west): a firebase on a raised terrace (+2.5 m) behind a hesco wall with three gates (concrete T-walls
//     inside each gate, so no gate looks into the spawn), then a gentle slope down to the river with a checkpoint,
//     sandbag nests and rock outcrops. Strengths: height over the centre and the south ford.
//   Opfor (team 1, east): a farm hamlet on the flat: a two-storey farmhouse by the road, a two-storey mill and its
//     silo by the north bridge, a barn, an orchard, hedgerows and stone walls. Strengths: hard cover, indoor angles
//     and the north bridge (the mill's upper windows).
//   The river (2 m deep, sheer banks you can mantle out of, knee-deep water) meanders north–south just east of the
//     middle, with three crossings:
//       north: an old stone bridge (4 m, parapets; you can walk under it): the mill watches it, so Opfor's.
//       centre: the road bridge, a chicane of wrecks; solid to the riverbed, so it splits the river in two.
//       south: a shallow ford (gravel bar, open): the terrace's south corner watches it, so Blue's.
//   Spawns: Blue behind the HQ on the terrace and in the firebase's corners; Opfor behind the farm's walls and sheds;
//   shared spawns in the far south-west and north-east corners.
//   Balance is checked with tools/map-check.browser.js (both teams: walk time from spawn to each crossing, how much of
//   each side the other side can see, spawn exposure): see the README's Maps section for the numbers aimed at.
//
// Props are library models (map_props.js; npm run maplib after adding one).
import { Terrain, KIND, fbm, rand01 } from './terrain.js';
import { kit, sign, water } from './map_kit.js';
import { props } from './map_props.js';

const W = 62, D = 42, RIVER = 4.5, BED = -2.0, TERRACE = 2.2;
const smooth01 = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const outside = (x, z, x1, z1, x2, z2) => Math.hypot(Math.max(x1 - x, 0, x - x2), Math.max(z1 - z, 0, z - z2));
// the river's middle line (x) at z
export const riverX = (z) => 0.5 + 3.2 * Math.sin(z * 0.07 + 0.4);
// buildings' flat pads [x1, z1, x2, z2] (east side, ground level 0)
const PADS = [[25, 5, 37, 15], [14, 28, 24, 38], [21, -29, 37, -17], [45, -12, 51, -4]];
// rock outcrops [x, z, radius, height]
const ROCKS = [[-16, 18, 3.4, 1.8], [-17, -11, 3, 1.5], [-25, 33, 3, 1.0], [-27, -34, 2.6, 1.6], [19, 18, 2.6, 2.0], [41, 24, 3, 2.2], [17, -36, 2.6, 1.8]];

export function buildCrossing(world) {
  world.clear();
  world.bounds = { minX: -W, maxX: W, minZ: -D, maxZ: D };
  const T = new Terrain(-W, -D, W, D, 0.5);
  T.wallColor = [0x7a, 0x6a, 0x58];                                // reddish river clay
  const terrace = (x, z) => TERRACE * smooth01(-27.5, -31.5 + 1.2 * Math.sin(z * 0.11), x);   // a short, steep bank
  // ground: gentle meadow (flat near the river so its banks stay low enough to climb out), the firebase terrace
  T.layer((x, z) => {
    const dc = Math.abs(x - riverX(z)), n = fbm(x * 0.05, z * 0.05, 61, 3);
    const t = terrace(x, z);
    const h = Math.max(t, 0.5 * smooth01(0.45, 0.75, n) * smooth01(7, 14, dc) * (1 - smooth01(-22, -30, x)));
    const kind = t > TERRACE - 0.05 ? KIND.gravel : fbm(x * 0.15, z * 0.15, 62) > 0.64 ? KIND.dirt : KIND.grass;
    return { h, kind };
  }, false);
  // the farm lane and the road: packed dirt (east), gravel (west, up to the firebase gate)
  T.layer((x, z) => {
    if (Math.abs(z) < 3.2 && x > -33 && x < 46) return { kind: x < 0 ? KIND.gravel : KIND.dirt };
    if (x > 36 && x < 40 && z > -20 && z < 3) return { kind: KIND.dirt };
    return null;
  }, false);
  // Opfor's knoll in the north-east field (2 m, gentle: its answer to the terrace over the north bridge and the road)
  T.layer((x, z, k) => {
    const q = Math.hypot((x - 37) / 9, (z - 22) / 7);
    return q < 1 ? { h: Math.max(T.h[k], 2.0 * smooth01(1, 0.25, q)), kind: KIND.grass } : null;
  }, false);
  // rock outcrops (head-high cover you can climb)
  T.layer((x, z, k) => {
    for (const [cx, cz, r, h] of ROCKS) {
      const q = Math.hypot(x - cx, z - cz) / (r + 0.6);
      if (q < 1) return { h: Math.max(T.h[k], T.h[k] + (h + 0.5 * fbm(x * 0.4, z * 0.4, 63)) * smooth01(0, 0.35, 1 - q)), kind: KIND.rock };
    }
    return null;
  }, false);
  // flat pads for the buildings (the farm is at ground level 0)
  T.layer((x, z, k) => {
    let f = 1;
    for (const [a, b, c, d] of PADS) f = Math.min(f, smooth01(0, 2.5, outside(x, z, a, b, c, d)));
    return f < 1 ? { h: T.h[k] * f, kind: f === 0 ? KIND.dirt : undefined } : null;
  }, false);
  // the river: sheer clay banks 2 m down to a muddy bed; at the ford (z -25) the banks slope to a gravel bar
  T.layer((x, z) => {
    const dc = Math.abs(x - riverX(z)), f = 1 - smooth01(3.5, 7, Math.abs(z + 25));
    const deep = dc < RIVER ? BED : null, ford = -1.25 * (1 - smooth01(2.5, 8.5, dc));
    const h = f <= 0 ? deep : deep === null ? ford * f : BED * (1 - f) + ford * f;
    if (h === null || h > -0.02) return null;
    return { h, kind: h < -1.15 ? KIND.mud : KIND.gravel };
  }, false);
  // boundary: a grassy bank all round
  T.layer((x, z) => {
    const v = Math.pow(Math.pow(Math.abs(x) / (W + 2), 6) + Math.pow(Math.abs(z) / (D + 2), 6), 1 / 6);
    if (v > 0.955 - 0.03 * fbm(x * 0.05, z * 0.05, 64)) return { h: 8 + 2 * fbm(x * 0.1, z * 0.1, 65), kind: KIND.grass };
    return null;
  }, false);
  T.smoothGround(0.2, 1.0, { low: true });
  T.build(world);
  const gy = (x, z) => T.heightAt(x, z);                 // collision height (spawns)
  const sy = (x, z) => T.surfaceY(x, z) ?? gy(x, z);     // drawn ground (props)
  water(world, -9, -D, 10, D, -1.1, 0x4a4a36);           // the banks hide it everywhere but the river

  const k = kit(world, 1);
  const P = props(world, T);
  const put = (key, x, z, o) => P.put(key, x, z, o);
  const tree = (key, x, z, s = 1) => put(key, x, z, { collide: 'trunk', s, sink: 0.1 });
  // a hedgerow 2 m tall (too tall to see over or climb), one 3.3 m piece at each centre; r 0 runs along z, 1 along x
  const hedge = (r, ...at) => { for (const [x, z] of at) put('plants/hedge_tall', x, z, { r, s: 1.25 }); };

  // ------------------------------------------------------------------ the crossings
  // north: old stone bridge, deck 0.35 m over the banks (2.35 m clear underneath), parapets you can crouch behind
  {
    const z0 = 25, z1 = 29, x0 = riverX(27) - 7.4, x1 = riverX(27) + 7.4;
    world.beginBuilding({ id: 'crossing:stone-bridge', model: 'shrine', style: { tint: 0x9a8f7c } });
    world.boxMM(x0, 0.0, z0, x1, 0.35, z1, 'rubble');
    world.boxMM(x0 + 1.2, 0.35, z0, x1 - 1.2, 1.15, z0 + 0.4, 'rubble');
    world.boxMM(x0 + 1.2, 0.35, z1 - 0.4, x1 - 1.2, 1.15, z1, 'rubble');
    // abutments down the banks (the arch springs from them)
    for (const s of [-1, 1]) { const bx = riverX(27) + s * (RIVER - 0.4); world.boxMM(bx - 0.4, BED, z0, bx + 0.4, 0.0, z0 + 0.6, 'rubble'); world.boxMM(bx - 0.4, BED, z1 - 0.6, bx + 0.4, 0.0, z1, 'rubble'); }
    world.endBuilding();
  }
  // centre: the road bridge, solid down to the riverbed (the river can't be walked under it), and the wrecked convoy
  {
    const x0 = riverX(0) - 7.6, x1 = riverX(0) + 7.6;
    world.beginBuilding({ id: 'crossing:road-bridge', model: 'shrine', style: { tint: 0x8c8b86, trimTint: 0x7d7c78 } });
    world.boxMM(x0, BED, -3.6, x1, 0.25, 3.6, 'concrete');
    for (const zz of [-3.9, 3.9]) world.boxMM(x0, BED, zz - 0.3, x1, 1.05, zz + 0.3, 'concrete');     // kerbs / low walls
    world.endBuilding();
    // a chicane: the lorry blocks the north lane at the west end, a flipped car the south lane at the east end, so
    // nobody looks straight along the road across the river
    put('debris/wreck_truck', riverX(0) - 1.2, 1.6, { y: 0.25 });
    put('debris/wreck_car_flipped', riverX(0) + 4.6, -2.1, { y: 0.25 });
    put('military/jersey_barrier_damaged', riverX(0) + 0.8, -2.6, { y: 0.25 });
    put('military/jersey_barrier_damaged', riverX(0) - 5.0, -2.4, { y: 0.25, r: 1 });
  }
  // south: the ford is terrain; reeds and a few stones in the water
  for (const [x, z] of [[-5.5, -21], [-6, -29], [3.5, -30.5], [4.2, -20], [-4.8, -31], [2.8, -19]]) put('plants/reeds', x, z, { yaw: x * z });
  put('rocks/boulder_grey_c', -1.5, -27.5); put('rocks/boulder_grey_c', 0.8, -22.5, { r: 1 });

  // ------------------------------------------------------------------ Blue: the firebase (west, on the terrace)
  // hesco wall along the terrace edge, gates at z -12, 0, 12; a T-wall chicane inside each gate. Head-high (2.1 m)
  // except a low firing step (1.4 m) beside each gate, so the terrace can only be fought over from a few places
  for (let z = -27; z <= 27; z += 3) {
    if (Math.abs(z) < 3 || Math.abs(Math.abs(z) - 12) < 3) continue;
    if (Math.abs(z) === 3 || Math.abs(z) === 9 || Math.abs(z) === 15 || Math.abs(z) === 24) put('military/hesco_row', -33.5, z, { r: 1, climb: false });
    else for (const dz of [-1, 0, 1]) put('military/hesco_tall', -33.5, z + dz);
  }
  for (const z of [-12, 0, 12]) { put('military/t_wall', -36.5, z - 1.1); put('military/t_wall', -36.5, z + 0.4); put('military/t_wall', -36.5, z + 1.9); }
  // the wall carries on (head-high) round the terrace's corners, leaving a 4 m gap at each end by the map's edge
  for (let z = 28.5; z <= 35.5; z += 1) { put('military/hesco_tall', -33.5, z); put('military/hesco_tall', -33.5, -z); }
  // HQ (one storey, so the terrace is the only height Blue has)
  world.buildAt(TERRACE, () => k.house(-47, 3, -39, 11, { floors: 1, surface: 'green', doors: 'nse', id: 'crossing:hq', model: 'prefab', style: { roof: 'tar', roofTint: 0x4d524f } }));
  put('military/satellite_dish', -44, 14.2);
  put('military/radio_mast_unit', -41.2, 12.6);
  put('military/quonset_hut', -48, 24, { collide: 'box' });
  put('military/tent_military', -46, -7);
  put('military/tent_military', -45, 33, { r: 1 });
  put('military/watchtower', -36, 22.5);
  // motor pool (south)
  put('vehicles/truck_military', -44, -18.5);
  put('vehicles/jeep_military', -38.5, -23, { r: 1 });
  put('vehicles/apc', -48, -27);
  put('industrial/fuel_tank', -54, -20, { r: 1 });
  put('industrial/generator_trailer', -40, -3.5, { r: 1 });
  for (const [x, z, r] of [[-41, -12, 0], [-42.2, -12, 0], [-51, 16, 1], [-38, 17, 0], [-50, -12.5, 1]]) put('military/supply_crate', x, z, { r });
  put('military/ammo_crate_stack', -38.6, 16.8);
  put('industrial/drums_pallet', -52.5, -14);
  // the terrace's south corner: a sandbag nest over the ford
  put('military/sandbag_curve', -30, -27, { r: 3 });
  put('military/sandbag_curve', -30.5, -21.5, { r: 3 });
  // Blue spawns: behind the HQ, and in the firebase's north-west and south-west corners
  world.boxMM(-51.2, TERRACE, -6, -50.6, TERRACE + 2.4, 8, 'sandbag');                          // spawn screen (sandbagged wall)
  for (const z of [-3, 1, 5]) k.spawn(0, -54.5, z, -Math.PI / 2, gy(-54.5, z) + 0.05);
  put('military/hesco_row', -51, 31, { r: 1 }); put('military/hesco_row', -51, 28, { r: 1 });
  for (const z of [27, 31]) k.spawn(0, -55, z, -Math.PI / 2, gy(-55, z) + 0.05);
  put('military/hesco_row', -51, -30, { r: 1 }); put('military/hesco_row', -51, -33, { r: 1 });
  for (const z of [-29, -33]) k.spawn(0, -55, z, -Math.PI / 2, gy(-55, z) + 0.05);

  // ------------------------------------------------------------------ the west bank (Blue's slope down to the river)
  // checkpoint on the road
  put('military/guard_booth', -21.5, -4.8);
  put('military/boom_barrier', -21.5, -1.5, { r: 1 });
  put('military/concrete_block', -24, 4.5, { r: 1 });
  put('military/concrete_block', -18.5, 4.8);
  put('debris/wreck_van', -11.5, 5.2);
  // sandbag nests along the bank
  put('military/sandbag_wall', -9.5, -9, { r: 1 });
  put('military/sandbag_wall', -8.4, 14.5, { r: 1 });
  put('military/sandbag_ring', -13, -26.5);
  put('military/sandbag_wall', -22, 22.5);
  put('debris/wreck_car_flipped', -12, 31.5);
  put('rocks/rock_large_b', -8.5, -17.5);
  put('rocks/rock_mossy', -10, -35);
  put('rocks/rock_large_b', -6.5, 22, { r: 1 });
  // forward supply dump: containers either side of the road (they break up the long looks across the middle)
  put('industrial/container_20_red', -15.5, 10.5, { r: 1, collide: 'box' });
  put('industrial/container_20_blue', -14, -15.5, { collide: 'box' });
  put('military/supply_crate', -11.6, -14.6); put('industrial/pallet_wrapped', -17.6, 13.4);
  put('debris/wall_brick_broken', -4.5, 18, { r: 1 });
  put('debris/wall_brick_broken', -6.5, -13, { r: 1 });
  // fallen trees in the river (over the water; they break up the looks along it, and you can climb over them)
  put('trees/tree_fallen', riverX(-12), -12, { y: BED });
  put('trees/tree_fallen', riverX(14), 14, { y: BED, r: 2 });
  put('debris/dirt_mound', -26, -18);
  put('debris/dirt_mound', -27, 11);
  // trees: poplars along the road, a few pines
  for (const [x, z] of [[-27, -5], [-16, -6], [-27, 6.5], [-14, 7]]) tree('trees/tree_poplar', x, z);
  for (const [x, z, s] of [[-21, 36, 1.1], [-8, 38, 1], [-33, -37, 1.1], [-20, -38, 0.9], [-24, 13, 0.9]]) tree('trees/tree_pine', x, z, s);

  // ------------------------------------------------------------------ Opfor: the farm (east)
  k.house(26, 6, 36, 14, { floors: 2, doors: 'sw', id: 'crossing:farmhouse', model: 'cottage' });
  k.house(15, 29, 23, 37, { floors: 2, doors: 'sw', id: 'crossing:mill', model: 'cottage', style: { quoins: 0xa79d8a } });
  k.house(22, -28, 36, -18, { floors: 1, fh: 4.2, doors: 'nsw', id: 'crossing:barn', model: 'warehouse', surface: 'red', style: { tint: 0x8a4434 } });
  put('rural/silo', 28.5, 33, { collide: 'box' });
  put('structures/shed_garden', 48, -8, { r: 1 });
  put('rural/chicken_coop', 45.8, -5.2);
  // farmyard
  put('vehicles/tractor', 31, -6.5);
  put('rural/hay_bale_round', 23.5, -10); put('rural/hay_bale_round', 25, -11, { r: 1 });
  put('rural/water_trough', 41, 6, { r: 1 });
  put('rural/well_stone', 40.5, -11);
  put('rural/hand_cart', 12.8, 21.5, { r: 1 });
  put('rural/log_stack_large', 25, 25, { r: 1 });
  put('rural/firewood_rack', 37.4, 10, { r: 1 });
  put('rural/trough_feed', 29, -15);
  // hedgerow along the east bank (gap at the lane), stone walls round the farmyard
  hedge(0, [12.5, 17], [12.5, 20.3]);
  // the old pump house on the east bank: roofless stone walls, doorways east and west, windows to the river
  world.beginBuilding({ id: 'crossing:pumphouse', model: 'ruin' });
  {
    const x0 = 13, x1 = 19, z0 = 8, z1 = 14, h = 2.6, t = 0.4, win = (at) => ({ at, w: 1.2, bottom: 1.0, top: 2.0 }), door = (at) => ({ at, w: 1.4, bottom: 0, top: 2.2 });
    world.wall(x0, z0 + t / 2, x1, z0 + t / 2, 0, h, t, 'rubble', [win(3)]);
    world.wall(x0, z1 - t / 2, x1, z1 - t / 2, 0, 2.0, t, 'rubble', [win(2)]);
    world.wall(x0 + t / 2, z0 + t, x0 + t / 2, z1 - t, 0, h, t, 'rubble', [door(1.6), win(4)]);
    world.wall(x1 - t / 2, z0 + t, x1 - t / 2, z1 - t, 0, h, t, 'rubble', [door(3.2)]);
  }
  world.endBuilding();
  hedge(0, [11.8, -8.2], [11.8, -11.5]);
  // Opfor's firing line: low stone walls along the top of the east bank (shoot over them standing, hide crouched),
  // with gaps; the match for Blue's sandbag nests across the river
  for (const z of [-18, -16, -14, -9.5, -7.5, 6.5, 8.5, 15, 17, 21, 23]) put(z === -14 || z === 17 ? 'fences/wall_stone_damaged' : 'fences/wall_stone', riverX(z) + 6.2, z, { r: 1 });
  // field hedgerows: the farm side is a maze of small fields (its cover against the terrace's height)
  hedge(1, [39.5, 15.8], [42.8, 15.8], [46.1, 15.8]);          // the knoll field's south side
  hedge(0, [44, 27.5], [44, 30.8], [44, 37]);                   // between the knoll field and the north-east spawn
  hedge(0, [25.5, 19.5], [25.5, 22.8]);                         // the lane from the farmhouse to the mill
  hedge(1, [27, -32.5], [30.3, -32.5], [33.6, -32.5]);          // south of the barn
  hedge(0, [42, -19.5], [42, -22.8], [42, -26.1]);              // east of the barn
  // the farm road: hedged both sides past the orchard, then a broken-down lorry across it (no look from the bridge
  // down the road into the farmyard and the spawn; walk round it either side)
  hedge(1, [16, 5.2], [19.3, 5.2]); hedge(1, [16, -5.2], [19.3, -5.2]);
  put('vehicles/truck_box', 24, 0, { r: 1 });
  put('fences/wall_stone_damaged', 22.2, 5.4);
  // orchard (south of the road), walled on its south side, hedged on its west
  for (const x of [14.5, 16.4, 20.2]) put('fences/wall_stone', x, -20.2);
  put('fences/wall_stone_damaged', 18.3, -20.2);
  hedge(0, [12.6, -16.5]);
  put('rural/hay_bale_wrapped', 22.5, -14); put('trees/log_pile_cut', 33.5, -12.5);
  for (const x of [15.5, 19.5]) for (const z of [-9, -13, -17]) tree('trees/tree_round', x, z, 0.9 + 0.2 * rand01(x, z));
  // the ford's east side: open pasture with hay bales
  for (const [x, z, r] of [[9.5, -19.5, 0], [12.5, -30, 1], [15.5, -24, 0], [10.5, -34.5, 1]]) put('rural/hay_bale_round', x, z, { r });
  put('rural/scarecrow', 19, -28);
  put('rocks/rock_mossy', 8.5, 35);
  for (const [x, z, s] of [[44, 32, 1], [36, 38, 0.9], [50, 20, 1.1], [33, -35, 1], [46, -33, 1]]) tree('trees/tree_oak', x, z, s);
  for (const [x, z] of [[11.5, 3.9], [10, -5]]) tree('trees/tree_leafy', x, z);
  // Opfor spawns: behind a stone wall at the farm's east end, and the north-east / south-east fields
  for (let z = -7; z <= 9; z += 1.9) put('fences/wall_stone', 51.5, z, { r: 1 });
  put('rural/hay_bale', 51.5, 10.6, { r: 1 });
  for (const x of [53.4, 55.3, 57.2]) { put('fences/wall_stone', x, -8.4); put('fences/wall_stone', x, 10.4); }
  for (const z of [-3, 1, 5]) k.spawn(1, 56, z, Math.PI / 2, gy(56, z) + 0.05);
  for (const z of [26.5, 28.4, 30.3, 32.2]) put('fences/wall_stone', 51, z, { r: 1 });
  for (const x of [52.9, 54.8]) put('fences/wall_stone', x, 25.6);
  for (const z of [27, 31]) k.spawn(1, 55, z, Math.PI / 2, gy(55, z) + 0.05);
  for (const z of [-26.5, -28.4, -30.3, -32.2]) put('fences/wall_stone', 51, z, { r: 1 });
  for (const x of [52.9, 54.8]) put('fences/wall_stone', x, -25.6);
  put('rural/hay_bale_wrapped', 53.5, -33.6);
  for (const z of [-27, -31]) k.spawn(1, 55, z, Math.PI / 2, gy(55, z) + 0.05);

  // shared spawns: far south-west and far north-east
  for (const x of [-41.5, -38.5, -35.5]) put('military/hesco_row', x, -33.6);
  put('military/hesco_row', -33.5, -35.6, { r: 1 });
  for (const x of [-40, -36]) k.spawn('any', x, -36.5, Math.PI, gy(x, -36.5) + 0.05);
  for (const x of [35.1, 37, 38.9, 40.8]) put('fences/wall_stone', x, 33.8);
  for (const x of [36, 40]) k.spawn('any', x, 36.5, 0, gy(x, 36.5) + 0.05);
  P.done();

  sign(world, 'REDWATER CROSSING', -W + 4, 5.5, 0, Math.PI / 2, 0.6);
  sign(world, 'REDWATER CROSSING', W - 4, 3.5, 0, -Math.PI / 2, 0.6);

  // bot lanes, one set per team (world coordinates: the map isn't symmetric). [x, z] or [x, z, y] for upstairs
  const lanes = [
    { team: 0, name: 'road', w: 0.3, pts: [[-56, 1], [-40, 0], [-30, 0], [-18, 0], [-6, 0], [9, 0], [20, 0], [38, -2], [55, 1]] },
    { team: 0, name: 'north bridge', w: 0.25, pts: [[-56, 3], [-40, 12], [-30, 12], [-18, 25], [-6, 27], [10, 27], [18, 25], [34, 20], [55, 4]] },
    { team: 0, name: 'ford', w: 0.3, pts: [[-56, -2], [-40, -12], [-30, -12], [-18, -22], [-6, -25], [6, -25], [16, -20], [38, -12], [55, -1]] },
    { team: 0, name: 'terrace', w: 0.15, pts: [[-56, 0], [-38, -6], [-31, -24]], hold: 14, face: [0, -25] },
    { team: 1, name: 'road', w: 0.3, pts: [[56, 1], [40, 0], [20, 0], [9, 0], [-6, 0], [-18, 0], [-30, 0], [-40, 0], [-56, 1]] },
    { team: 1, name: 'north bridge', w: 0.3, pts: [[56, 3], [40, 18], [26, 24], [12, 27], [-6, 27], [-18, 24], [-30, 12], [-40, 12], [-56, 3]] },
    { team: 1, name: 'ford', w: 0.25, pts: [[56, -1], [40, -12], [18, -22], [6, -25], [-6, -25], [-18, -22], [-30, -12], [-40, -12], [-56, -2]] },
    { team: 1, name: 'mill', w: 0.15, pts: [[56, 3], [30, 24], [14, 30], [20, 34, 3.2]], hold: 14, face: [0, 27] },
  ];
  return {
    name: 'Redwater Crossing', dummies: [], lanes, symmetry: 'none',
    // the crossings (map-check.browser.js compares the two teams' walk to them and how well each side covers them)
    poi: [{ name: 'north bridge', x: riverX(27), z: 27 }, { name: 'road bridge', x: riverX(0), z: 0 }, { name: 'ford', x: riverX(-25), z: -25 }],
    sky: 0xb9c3c9, fog: [0xc4c3b8, 45, 180], sun: [10, 75, -45],
    light: { hemi: 1.3, sun: 2.2, sky: 0xe2e6e4, ground: 0x4a4636, sunColor: 0xffefd2 },
  };
}
