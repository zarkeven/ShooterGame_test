// Ashfield Line: a Great War trench line (144 × 96 m) for 6v6–8v8. Heightfield terrain (mud), rotationally
// symmetric (s = 1 is team 0's west side; everything below is written for it and mirrored to (-x, -z)).
//
//   - Each side: a reserve trench at the back (the spawns), a crenellated fire trench (fire bays with timber firing
//     steps and a sandbag parapet; earth traverses that the trench steps round behind), three zig-zag communication
//     trenches between the two, two deep dugouts off the fire trench (each with a back way out up a ramp), and sally
//     ramps out of the front.
//   - Trenches are 2 m deep, cut into the terrain (their walls are its cliffs; dugouts are roofed cells) and dressed by
//     trench.js: revetments of planks, corrugated iron or wattle on posts, duckboards, standing water, dugout frames.
//     You can climb out anywhere a wall isn't topped with sandbags (2 m mantle), or over the parapet from a firing step.
//   - No man's land: a mine crater in the middle (3.2 m deep), shell craters, spoil heaps, shattered trees, a derelict
//     landship each side, and a barbed-wire belt in front of each fire trench (a player clip: bullets go through) with
//     gaps at the sally ramps and the sap.
//   - Crossing routes: a sunken lane along each flank (joining the two fire trenches' ends), a sap pushed out from each
//     fire trench towards the mine crater, and the sally ramps through the wire gaps.
//   - Support area between the trench lines: a ruined farmhouse, craters, trees.
//   Ground: 0.5 m cells, smooth (terrain.js smoothGround); trench and dugout walls stay sheer.
import { Terrain, KIND, symNoise } from './terrain.js';
import { kit, sign } from './map_kit.js';
import { TrenchArt, dressTrenches, trenchKit, craterDressing } from './trench.js';

const W = 72, D = 48, F = -2.0, FS = -1.6;            // trench floor, sap floor (the ground is 0)
const ROOF_B = F + 2.0, ROOF_T = F + 2.4;             // dugout ceiling and the ground over it
// Reverse slope: each fire trench runs along a low crest (ground 0 out to |x| = 40); behind it the ground falls 2.4 m
// (0.4 m a metre, a smooth slope) to the support area and the reserve trench, which no man's land can't see into. Trench floors are
// 2 m below the ground they're cut into.
const DIP = -2.4;
const g = (x) => -0.4 * Math.max(0, Math.min(6, Math.abs(x) - 40.5));
const smooth01 = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ layout (canonical: team 0, west)
const inR = (x, z, r) => x > r[0] && x < r[2] && z > r[1] && z < r[3];
// a trench through axis-aligned points, w wide
function path(pts, w = 2) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    out.push([Math.min(ax, bx) - w / 2, Math.min(az, bz) - w / 2, Math.max(ax, bx) + w / 2, Math.max(az, bz) + w / 2]);
  }
  return out;
}
// a crenellated trench: fire bays x0..x1 between the traverses (earth blocks t0..t1 along z); behind each traverse the
// trench steps back by `jog` (towards -x), overlapping the bays by 2 m either side
function crenel(x0, x1, z0, z1, travs, jog) {
  const out = [];
  let z = z0;
  for (const [t0, t1] of travs) { out.push([x0, z, x1, t0]); out.push([x0 - jog, t0 - 2, x0, t1 + 2]); z = t1; }
  out.push([x0, z, x1, z1]);
  return out;
}
const FT_X0 = -30, FT_X1 = -26, FT_Z = 42;            // fire trench
const FT_TRAV = [[-31, -28], [-16, -13], [-1, 2], [14, 17], [29, 32]];
const RT_X0 = -62, RT_X1 = -58, RT_Z = 34;            // reserve trench (spawns)
const RT_TRAV = [[-18, -15], [-2, 1], [14, 17]];
const TRENCH = [
  ...crenel(FT_X0, FT_X1, -FT_Z, FT_Z, FT_TRAV, 4),
  ...crenel(RT_X0, RT_X1, -RT_Z, RT_Z, RT_TRAV, 4),
  ...path([[-59, -24], [-52, -24], [-52, -19], [-45, -19], [-45, -24], [-38, -24], [-38, -21], [-29, -21]]),   // communication trenches
  ...path([[-59, 4], [-52, 4], [-52, 9], [-45, 9], [-45, 4], [-38, 4], [-38, 8], [-29, 8]]),
  ...path([[-59, 28], [-51, 28], [-51, 33], [-43, 33], [-43, 38], [-29, 38]]),
];
const SAP = path([[-27, 4], [-22, 4], [-22, 9], [-18, 9]]);
// dugouts: a tunnel from the fire trench's back wall into a room (roofed cells)
const ROOMS = [[-34, -9, -30, -7], [-39, -11, -34, -5], [-34, 21, -30, 23], [-39, 19, -34, 25]];
// ramps: rect, axis it rises along, direction, height at the low end (+0.4 a metre)
const RAMPS = [
  ...[-26, -6, 26].map((z) => ({ r: [-26, z, -22, z + 2], axis: 'x', dir: 1, h0: -1.6 })),   // sally ramps out of the fire trench
  ...[-29, 10].map((z) => ({ r: [-58, z, -54, z + 2], axis: 'x', dir: 1, h0: DIP + F + 0.4 })),   // out of the reserve trench
  { r: [-38, -5, -36, 0], axis: 'z', dir: 1, h0: F },                                        // dugout back exits
  { r: [-43, 21, -39, 23], axis: 'x', dir: -1, h0: F },
  { r: [-17, 8, -14, 10], axis: 'x', dir: 1, h0: -1.2 },                                     // out of the sap's head
];
// wire belt in front of the fire trench (x = -20), with gaps at the sally ramps and the sap
const WIRE_X = -20, WIRE = [[-35, -27.5], [-22.5, -7.5], [-2.5, 7], [11, 24.5], [29.5, 35]];

// no man's land and support area
const MINE_R = 16;
const CRATERS = [
  [-15, -9, 3.2, 1.2], [-9, 21, 3.8, 1.6], [-15, 30, 3, 1.2], [-8, -27, 3.6, 1.6], [-4, 31, 2.6, 0.8], [-14, -33, 3, 1.2],
  [-17, 0, 2.4, 0.8], [-3, -21, 2.6, 1.2], [-41, -31, 3, 1.2], [-38, 30, 2, 0.8],
];
const MOUNDS = [[-17, -25, 2.8, 1.6], [-12, 14, 3, 2.0], [-6, -36, 2.8, 1.6], [-16, 24, 2.6, 1.6], [-23, -15, 2.2, 1.2], [-23, 16, 2.2, 1.2]];
const TANK = [-11, -19];
const FARM = [-54, -16, -46, -8], BARN = [-53, 13, -46, 20];
const inPad = (x, z) => [FARM, BARN].some((r) => x > r[0] - 2 && x < r[2] + 2 && z > r[1] - 2 && z < r[3] + 2) || (Math.abs(x - TANK[0]) < 5.5 && Math.abs(z - TANK[1]) < 3.5);
const laneZ = (x) => 40 + 2.5 * Math.sin(0.2 * x + 0.6);      // the sunken lane's centre line (north flank)

function dig(x, z) {
  for (const r of ROOMS) if (inR(x, z, r)) return { h: F, rb: ROOF_B, rt: ROOF_T, kind: KIND.mud, m: 3 };
  for (const p of RAMPS) {
    if (!inR(x, z, p.r)) continue;
    const c = p.axis === 'x' ? x : z, lo = p.axis === 'x' ? p.r[0] : p.r[1], hi = p.axis === 'x' ? p.r[2] : p.r[3];
    return { h: p.h0 + 0.4 * Math.max(0, (p.dir > 0 ? c - lo : hi - c) - 0.25), kind: KIND.mud, m: 2 };
  }
  for (const r of TRENCH) if (inR(x, z, r)) return { h: g(x) + F, kind: KIND.mud, m: 1 };
  for (const r of SAP) if (inR(x, z, r)) return { h: FS, kind: KIND.mud, m: 4 };
  return null;
}

export function buildTrench(world) {
  world.clear();
  world.bounds = { minX: -W, maxX: W, minZ: -D, maxZ: D };
  const T = new Terrain(-W, -D, W, D, 0.5);
  T.wallColor = [0x5a, 0x48, 0x36];                    // dark mud cliffs
  // how far (metres) each cell is from the nearest trench / dugout / ramp, so the rolling ground leaves the trench lips
  // level (and the trenches 2 m deep)
  const near = new Float32Array(T.n).fill(9), R = Math.round(8 / T.cell);
  for (let j = 0; j < T.nz; j++) for (let i = 0; i < T.nx; i++) {
    const x = T.cx(i), z = T.cz(j);
    if (!dig(x, z) && !dig(-x, -z)) continue;
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
      const ii = i + di, jj = j + dj;
      if (ii >= 0 && jj >= 0 && ii < T.nx && jj < T.nz) { const kk = jj * T.nx + ii; near[kk] = Math.min(near[kk], Math.max(Math.abs(di), Math.abs(dj)) * T.cell); }
    }
  }
  const fade = (k, a, b) => Math.max(0, Math.min(1, (near[k] - a) / (b - a)));
  // ground: churned mud in no man's land (swells up to 1.2 m), rolling mud / dirt / dead grass behind the lines (up to
  // 2.4 m, which hides one side of the support area from the other); level round the trenches and the ruins
  T.layer((x, z, k) => {
    const ax = Math.abs(x), pad = inPad(x, z) || inPad(-x, -z);
    let h = g(x);
    if (ax < 18 && !pad) h += Math.min(1.2, Math.max(0, (symNoise(x * 0.08, z * 0.08, 61, 2) - 0.5) * 5)) * Math.min(1, (18 - ax) / 3) * fade(k, 1, 3);
    else if (ax > 30 && !pad) h += Math.min(2.0, Math.max(0, (symNoise(x * 0.055, z * 0.055, 66, 2) - 0.47) * 8)) * fade(k, 2, 6);
    const kind = ax < 40 || pad ? KIND.mud : symNoise(x * 0.07, z * 0.07, 62) > 0.64 ? KIND.grass : symNoise(x * 0.15, z * 0.15, 63) > 0.45 ? KIND.mud : KIND.dirt;
    return { h, kind };
  }, false);
  // the mine crater in the middle: a 3.2 m deep bowl, walkable slopes, a raised lip
  T.layer((x, z) => {
    const r = Math.hypot(x, z);
    if (r >= MINE_R) return null;
    const h = r < 5 ? -3.2 : r < 13 ? -3.2 + 3.2 * smooth01(5, 13, r) : 0.8 * Math.sin(Math.PI * (r - 13) / 3) ** 2 + 0.3 * (r - 13) / 3;
    return { h, kind: KIND.mud };
  }, false);
  // shell craters (bowl and a low rim) and spoil heaps
  T.layer((x, z) => {
    for (const [cx, cz, r, d] of CRATERS) {
      const q = Math.hypot(x - cx, z - cz) / r;
      if (q < 1) return { h: g(x) - d * (1 - q * q), kind: KIND.mud };
      if (q < 1.4) return { h: g(x) + 0.5 * Math.sin(Math.PI * (q - 1) / 0.4), kind: KIND.mud };
    }
    for (const [cx, cz, r, hh] of MOUNDS) {
      const q = Math.hypot(x - cx, z - cz) / r;
      if (q < 1) return { h: g(x) + hh * (1 - q * q) + 0.2, kind: KIND.dirt };
    }
    return null;
  });
  // the sunken lane: 1.6 m down with sloping banks
  T.layer((x, z) => {
    if (x < -27 || x > 27) return null;
    const d = Math.abs(z - laneZ(x));
    if (d >= 4.5) return null;
    return { h: -1.6 * (1 - smooth01(1.3, 4.5, d)), kind: KIND.mud };
  });
  // the trenches, dugouts and ramps (mask: what trench.js dresses)
  const mask = new Uint8Array(T.n);
  T.layer((x, z, k) => { const r = dig(x, z); if (r) mask[k] = r.m; return r; });
  // boundary: a grassy bank
  T.layer((x, z) => {
    const v = Math.pow(Math.pow(Math.abs(x) / (W + 2), 6) + Math.pow(Math.abs(z) / (D + 2), 6), 1 / 6);
    if (v > 0.955 - 0.03 * symNoise(x * 0.05, z * 0.05, 64) || Math.abs(x) > 67 + 1.5 * symNoise(x * 0.1, z * 0.1, 67)) return { h: 4.4 + 2 * symNoise(x * 0.1, z * 0.1, 65), kind: symNoise(x * 0.2, z * 0.2, 68) > 0.5 ? KIND.grass : KIND.dirt };
    return null;
  }, false);
  T.smoothGround(0.2, 1.0, { low: true });
  T.build(world);
  const H = (x, z) => T.heightAt(x, z);
  const dug = (x, z) => mask[T.at(x, z)] > 0;
  const floor = (x, z) => dug(x, z) && Math.abs(H(x, z) - g(x) - F) < 0.11;
  const ground = (x, z) => !dug(x, z) && H(x, z) > g(x) - 0.05;
  // runs of whole-metre z cells where pred(z + 0.5) holds
  const runsZ = (pred, z0, z1) => {
    const out = []; let s = null;
    for (let z = z0; z < z1; z++) {
      const ok = pred(z + 0.5);
      if (ok && s === null) s = z;
      if (!ok && s !== null) { out.push([s, z]); s = null; }
    }
    if (s !== null) out.push([s, z1]);
    return out;
  };

  const A = new TrenchArt();
  dressTrenches(T, mask, A);
  for (const sg of [1, -1]) for (const [cx, cz, r, d] of CRATERS) craterDressing(A, T, sg * cx, sg * cz, r, d, Math.round(cx * 7 + cz + (sg > 0 ? 0 : 500)));
  craterDressing(A, T, 0, 0, 12, 3.2, 99);

  // canonical runs (worked out on team 0's side, which is the same terrain mirrored)
  const stepRuns = runsZ((z) => floor(FT_X1 - 0.5, z) && ground(FT_X1 + 0.5, z), -FT_Z, FT_Z);
  const parapetRuns = runsZ((z) => ground(FT_X1 + 0.5, z), -FT_Z, FT_Z);
  const rtParapet = runsZ((z) => floor(RT_X1 - 0.5, z) && ground(RT_X1 + 0.5, z), -RT_Z, RT_Z);
  const ladders = runsZ((z) => floor(FT_X0 + 0.5, z) && ground(FT_X0 - 0.5, z), -FT_Z, FT_Z).filter(([a, b]) => b - a >= 4).map(([a, b]) => Math.floor((a + b) / 2) + 0.5);

  for (const s of [1, -1]) {
    const k = kit(world, s), t = trenchKit(world, s, A, T);
    // fire trench: firing steps (three treads) and the sandbag parapet on the front lip
    for (const [z0, z1] of stepRuns) {
      t.step(FT_X1 - 0.8, z0, FT_X1, z1, F, -0.8, '-x');
      t.step(FT_X1 - 1.2, z0, FT_X1 - 0.8, z1, F, -1.2, '-x');
      t.step(FT_X1 - 1.6, z0, FT_X1 - 1.2, z1, F, -1.6, '-x');
    }
    for (const [z0, z1] of parapetRuns) t.sandbags(FT_X1, z0, FT_X1 + 0.7, z1, 0, 0.6, z0 + 3);
    for (const [z0, z1] of rtParapet) t.sandbags(RT_X1, z0, RT_X1 + 0.6, z1, DIP, 0.5, z0 + 9);
    for (const z of ladders) t.ladder(FT_X0, z, F, 0, '+x');
    // barbed wire
    for (const [z0, z1] of WIRE) t.wire(WIRE_X, z0, WIRE_X, z1, Math.round(z0));
    // sandbag barricades in the sunken lane and in the sap
    t.sandbags(-14.35, laneZ(-14) - 1.6, -13.65, laneZ(-14) + 0.5, -1.6, 1.0, 11);
    t.sandbags(7.65, laneZ(8) - 0.4, 8.35, laneZ(8) + 1.6, -1.6, 1.0, 12);
    t.sandbags(-22, 6.5, -21, 7.2, FS, 0.9, 13);
    // the landship, shattered trees
    t.landship(TANK[0], TANK[1], 1);
    for (const [x, z, h, sd] of [[-6, 24, 5.5, 1], [-17, -17, 4.5, 2], [-13, 6, 6.5, 3], [-6, -13, 3.5, 4], [-17, 33, 5, 5],
      [-45, 30, 7, 6], [-48, -2, 6, 7], [-40, 13, 4, 8], [-36, -38, 6.5, 9], [-54, 40, 5.5, 10], [-50, -28, 4.5, 11], [-24, 15, 3.5, 12]]) {
      t.tree(x, z, h, sd + (s > 0 ? 0 : 50));
    }
    // dugout stores
    t.crate(-38.5, -10.5, F, 0.8, 0.6, 0.8, 1); t.crate(-38.5, -10.5, F + 0.6, 0.7, 0.5, 0.7, 2);
    t.crate(-38.5, 24.4, F, 0.8, 0.6, 0.8, 3); t.crate(-37.6, 24.5, F, 0.7, 0.5, 0.6, 4);
    t.crate(-65.2, -3.3, DIP + F, 0.9, 0.6, 0.7, 5); t.crate(-65.2, 15.3, DIP + F, 0.9, 0.6, 0.7, 6);
    // ruined farmhouse behind the lines (stone, roofless)
    world.buildAt(DIP, () => {
    world.beginBuilding({ id: 'trench:farm' + (s > 0 ? '.a' : '.b'), model: 'ruin', rot: s > 0 ? 0 : Math.PI });
    const [fx0, fz0, fx1, fz1] = FARM;
    k.box((fx0 + fx1) / 2, 0, fz0 + 0.25, 3.5, 2.6, 0.5, 'rubble'); k.box(fx0 + 5, 0, fz0 + 0.25, 1.5, 1.2, 0.5, 'rubble');   // south wall, collapsed at the east end
    k.box(fx0 + 0.25, 0, fz0 + 2, 0.5, 3.2, 3.5, 'rubble'); k.box(fx0 + 0.25, 0, fz1 - 1.5, 0.5, 3.2, 2.5, 'rubble');         // west wall with a window gap
    k.box(fx0 + 0.25, 2.1, fz0 + 4.5, 0.5, 1.1, 1.5, 'rubble');
    k.box(fx1 - 0.25, 0, fz0 + 1.75, 0.5, 2.4, 3.5, 'rubble'); k.box(fx1 - 0.25, 0, fz1 - 1.2, 0.5, 1.8, 2.4, 'rubble');        // east wall with a door gap
    k.box(fx0 + 2.2, 0, fz1 - 0.25, 4.4, 1.6, 0.5, 'rubble'); k.box(fx1 - 1, 0, fz1 - 0.25, 2, 2.8, 0.5, 'rubble');             // north wall, broken
    k.box(fx0 + 0.9, 0, fz1 - 0.9, 1.2, 5, 1.2, 'rubble');                                                                     // chimney stack
    k.box(fx0 + 4.5, 0, fz0 + 4, 2.2, 0.6, 1.6, 'rubble');                                                                     // fallen masonry
    world.endBuilding();
    // a ruined barn on the other flank, and broken walls out in no man's land
    world.beginBuilding({ id: 'trench:barn' + (s > 0 ? '.a' : '.b'), model: 'ruin', rot: s > 0 ? 0 : Math.PI });
    const [bx0, bz0, bx1, bz1] = BARN;
    k.box(bx0 + 0.25, 0, (bz0 + bz1) / 2, 0.5, 3.4, bz1 - bz0, 'rubble');
    k.box(bx0 + 1.8, 0, bz1 - 0.25, 2.6, 2.6, 0.5, 'rubble'); k.box(bx1 - 1.2, 0, bz1 - 0.25, 2.4, 1.4, 0.5, 'rubble');
    k.box(bx1 - 0.25, 0, bz0 + 1.5, 0.5, 2.8, 3, 'rubble'); k.box(bx1 - 0.25, 2.2, bz0 + 4.3, 0.5, 0.6, 2.6, 'rubble'); k.box(bx1 - 0.25, 0, bz1 - 0.8, 0.5, 2.8, 1.6, 'rubble');
    k.box(bx0 + 2.5, 0, bz0 + 0.25, 5, 2.2, 0.5, 'rubble');
    k.box(bx0 + 3.6, 0, bz0 + 3.5, 1.6, 0.9, 2.4, 'rubble');
    world.endBuilding();
    });
    world.beginBuilding({ id: 'trench:walls' + (s > 0 ? '.a' : '.b'), model: 'ruin', rot: s > 0 ? 0 : Math.PI });
    k.box(-4.8, H(k.X(-4.8), k.Z(26.5)), 26.5, 2.4, 2.2, 0.6, 'rubble'); k.box(-1.8, H(k.X(-1.8), k.Z(26.5)), 26.5, 1.6, 1.6, 0.6, 'rubble');
    k.box(-2, H(k.X(-2), k.Z(-30.7)), -30.7, 0.6, 2.0, 2.6, 'rubble'); k.box(-2, H(k.X(-2), k.Z(-27.8)), -27.8, 0.6, 1.4, 1.6, 'rubble');
    world.endBuilding();
    // spawns along the reserve trench floor, facing the enemy
    for (const z of [-31, -21, -9, 7, 21, 31]) k.spawn(0, -60, z, -Math.PI / 2, H(k.X(-60), k.Z(z)) + 0.05);
  }
  world.group.add(A.build());
  sign(world, 'ASHFIELD LINE', -66.4, DIP + 2.4, -26, Math.PI / 2, 0.6);
  sign(world, 'ASHFIELD LINE', 66.4, DIP + 2.4, 26, -Math.PI / 2, 0.6);

  // bot lanes (team 0; points [x, z, y?])
  const lanes = [
    { name: 'north-lane', w: 0.3, pts: [[-60, 26], [-47, 33], [-31, 38], [-24, 41], [-10, laneZ(-10)], [10, laneZ(10)], [24, 39], [40, 30], [60, 20]] },
    { name: 'sap', w: 0.3, pts: [[-60, 6], [-46, 9], [-31, 8], [-27, 4], [-20, 9], [-13, 9], [-6, 4], [0, 0], [14, -9], [20, -9], [22, -4], [28, -4], [45, -6], [60, -6]] },
    { name: 'south', w: 0.25, pts: [[-60, -22], [-45, -19], [-31, -21], [-28, -25], [-20, -25], [-8, -32], [6, -32], [20, -27], [28, -27], [45, -20], [60, -22]] },
    { name: 'firestep', w: 0.15, pts: [[-60, -8], [-45, -9], [-31, -10], [-26.4, -10]], hold: 12, face: [20, -8] },
  ];
  return {
    name: 'Ashfield Line', dummies: [], lanes, symmetry: 'rotate',
    sky: 0x8e9497, fog: [0x8b908f, 28, 170], sun: [-35, 50, 55],
    light: { hemi: 1.5, sun: 1.2, sky: 0xc6cbce, ground: 0x3d3428, sunColor: 0xe9e3d6 },
  };
}
