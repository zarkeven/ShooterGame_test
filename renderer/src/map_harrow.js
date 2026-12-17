// Harrow Peaks: a big highland map (196 × 124 m) built around height, for 6v6 up to 12v12 TDM.
//
// Rotationally symmetric like Kestrel Canyon: every feature at (x, z) also exists at (-x, -z), so both teams get the
// same terrain. Team 0 spawns on the west plateau, team 1 on the east plateau. Each flank changes height halfway:
// on your left you start high (your own ridge), on your right you start low (a gorge that ends under the enemy's
// ridge).
//
//                               north wall
//   +---------------------------------------------------------------------------+
//   |       GORGE (-4 m) ......... tunnel ... exit ↗ ramp ↗ WATCH RIDGE (8 m)    |
//   |  ⛰                        croft      ledges                          ↘ ramp |
//   | spawn ⛰  terraces (2 / 4 m) ══ causeway ══> ( CROWN 10.8 m )  terraces  spawn |
//   | plateau  (4.8 m)               ledges        <══ causeway ══         plateau |
//   |  ↗ ramp  WATCH RIDGE (8 m) ↙ ramp ↙ exit ... tunnel ......... GORGE (-4 m)    |
//   +---------------------------------------------------------------------------+
//
// Ground: 0.5 m cells, smooth (terrain.js smoothGround); terraces, ledges, the Crown, ridges and outcrops keep sheer
// rock faces.
// Heights: gorge floor -4 (a tunnel at its middle, under the valley), valley 0, terraces 2 and 4, spawn plateaus
// 4.8, watch ridges 8, the Crown's rim 10.8 around a sunken caldera at 9.6, rock walls 12 and the boundary 22+.
//
// Competitive rules followed:
// - Every high point has at least two ways up and is overlooked by another high point (Crown ↔ both ridges, ~45 m),
//   so nothing is a safe perch.
// - The Crown is reached by each team's own causeway (a long earth ramp) or by a ledge climb (2 m steps) on the
//   north / south faces. Its rim is 1.2 m: standing you shoot over it, crouching you're covered.
// - The gorge is the low, covered flank. Its middle runs through a tunnel so the ridges can't watch its whole length;
//   its exit trench is the contested spot under the enemy ridge.
// - Spawns sit behind a boulder screen with rock outcrops either side, so neither ridge nor the gorge mouth can see
//   into them.
import * as THREE from './three.js';
import { makeSign } from './models.js';
import { Terrain, KIND, symNoise, fbm, boulder, tree, bush, lamp, rand01 } from './terrain.js';

const CROWN = 10.8, CALDERA = 9.6, RIDGE = 8.0, PLATEAU = 4.8, GORGE = -4.0, WALL = 12.0;
const SLOPE = 0.27;                       // walkable ramps rise at most this much per metre
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth01 = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// Shapes, in canonical (team 0 side) coordinates. Rotated copies come from Terrain.layer's symmetry.
const crownR = (x, z) => { const th = Math.atan2(z, x); return 15 + 1.0 * Math.cos(2 * th) + 0.6 * Math.cos(4 * th) + 1.2 * (symNoise(x * 0.15, z * 0.15, 61) - 0.5); };
const gorgeZ = (x) => 44 + 2.5 * Math.sin(x / 11);                  // gorge centre line (north-west)
const gorgeHalf = (x, z) => 3.4 + 1.0 * (fbm(x * 0.2, z * 0.2, 71) - 0.5);
const gorgeFloor = (x) => (x < -56 ? GORGE + (-56 - x) * SLOPE : x > 8 ? GORGE + (x - 8) * SLOPE : GORGE);
const TUNNEL = [-4, 8];
const SIDE_GAP = [-92, -86.5];                                       // x range of the side exits through each spawn's flank rocks                                              // x range where the gorge runs underground
const spineZ = (x) => 46 + 1.5 * Math.sin(x / 9);                   // watch ridge (north-east)
const RIDGE_X = [24, 80];
// the ledge climb up the Crown's north face: discs stepping up 2 m at a time
const LEDGE_DIR = [Math.cos(2.0), Math.sin(2.0)];
const LEDGES = [[25.5, 2.0], [23, 4.0], [20.5, 6.0], [18, 8.0], [15.8, 10.0]];

function ramp(ax, az, bx, bz, h0, h1, w, kind = KIND.dirt) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  return (x, z) => {
    const t = ((x - ax) * dx + (z - az) * dz) / L2;
    if (t < 0 || t > 1) return null;
    if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) > w / 2) return null;
    return { h: h0 + (h1 - h0) * t, kind };
  };
}
// all walkable ramps (canonical side); checked against SLOPE in the map's self-test
export const HARROW_RAMPS = [
  { name: 'causeway', a: [-38, -4], b: [-12, -4], h: [4.0, CROWN], w: 4.2 },
  { name: 'ridge ramp', a: [22, 34], b: [53, 44], h: [0, RIDGE], w: 4.5 },
  { name: 'ridge to plateau', a: [78, 45], b: [86, 27], h: [RIDGE, PLATEAU], w: 4.5 },
  { name: 'terrace cut north', a: [-61, 11], b: [-52, 11], h: [0, 2.0], w: 4 },
  { name: 'terrace cut south', a: [-61, -17], b: [-52, -17], h: [0, 2.0], w: 4 },
  { name: 'upper terrace cut', a: [-51, -9], b: [-42, -9], h: [2.0, 4.0], w: 4 },
];

function sign(world, text, x, y, z, ry = 0, h = 0.5) {
  const s = makeSign(text, h);
  s.position.set(x, y, z); s.rotation.y = ry;
  world.group.add(s);
}

// Roofless stone ruin: four walls with gaps. Cover, not a building.
function ruin(world, x1, z1, x2, z2, y0, h = 2.2) {
  const t = 0.45, w = x2 - x1, d = z2 - z1;
  const gap = (len, f, gw = 1.8) => ({ at: len * f, w: gw, bottom: 0, top: h });
  const win = (len, f) => ({ at: len * f, w: 1.2, bottom: 1.0, top: 1.8 });
  world.wall(x1, z1 + t / 2, x2, z1 + t / 2, y0, h, t, 'rubble', [gap(w, 0.3), win(w, 0.72)]);
  world.wall(x1, z2 - t / 2, x2, z2 - t / 2, y0, h * 0.7, t, 'rubble', [gap(w, 0.65)]);
  world.wall(x1 + t / 2, z1 + t, x1 + t / 2, z2 - t, y0, h, t, 'rubble', [win(d - 2 * t, 0.5)]);
  world.wall(x2 - t / 2, z1 + t, x2 - t / 2, z2 - t, y0, h * 0.8, t, 'rubble', [gap(d - 2 * t, 0.45)]);
}

// Small stone croft: one room, a door on each long side, windows on the ends, flat roof.
function croft(world, x1, z1, x2, z2, y0) {
  const t = 0.3, fh = 3.0, w = x2 - x1, d = z2 - z1;
  const door = (len) => ({ at: len / 2, w: 1.8, bottom: 0, top: 2.3 });
  const win = (len, f) => ({ at: len * f, w: 1.3, bottom: 1.0, top: 2.0 });
  world.wall(x1, z1 + t / 2, x2, z1 + t / 2, y0, fh, t, 'sand', [door(w), win(w, 0.2), win(w, 0.8)]);
  world.wall(x1, z2 - t / 2, x2, z2 - t / 2, y0, fh, t, 'sand', [door(w), win(w, 0.2), win(w, 0.8)]);
  world.wall(x1 + t / 2, z1 + t, x1 + t / 2, z2 - t, y0, fh, t, 'sand', [win(d - 2 * t, 0.5)]);
  world.wall(x2 - t / 2, z1 + t, x2 - t / 2, z2 - t, y0, fh, t, 'sand', [win(d - 2 * t, 0.5)]);
  world.boxMM(x1 + t, y0 - 0.05, z1 + t, x2 - t, y0 + 0.02, z2 - t, 'concrete', { noShadow: true, part: 'floor' });
  world.boxMM(x1 - 0.2, y0 + fh, z1 - 0.2, x2 + 0.2, y0 + fh + 0.3, z2 + 0.2, 'roof');
}

export function buildHarrow(world) {
  world.clear();
  const X0 = -98, X1 = 98, Z0 = -62, Z1 = 62;
  world.bounds = { minX: X0, maxX: X1, minZ: Z0, maxZ: Z1 };
  const T = new Terrain(X0, Z0, X1, Z1, 0.5, -10);

  // ---------------------------------------------------------------- terrain layers (canonical, auto-rotated)
  // ground: grass and dirt with low rolls (always walkable)
  T.layer((x, z) => {
    const g = symNoise(x * 0.07, z * 0.07, 5);
    return { h: 0.6 * smooth01(0.58, 0.72, symNoise(x * 0.05, z * 0.05, 9)), kind: g > 0.5 ? KIND.grass : KIND.dirt };
  }, false);

  // spawn plateau: flat behind x = -80, sloping down to the valley in front and to the sides
  T.layer((x, z) => {
    const fx = clamp01((-62 - x) / 18), fz = clamp01((44 - Math.abs(z)) / 18);
    const h = PLATEAU * Math.min(fx, fz);
    return h > 0 ? { h, kind: fx >= 1 && fz >= 1 ? KIND.dirt : KIND.grass } : null;
  });

  // terraces between spawn and the Crown: 2 m and 4 m, edges you can mantle anywhere
  T.layer((x, z) => {
    const e = 1.5 * (fbm(z * 0.18, x * 0.05, 81) - 0.5), az = Math.abs(z);
    if (x > -44 + e && x < -27 + e && az < 13 + 1.5 * (fbm(x * 0.2, 3, 82) - 0.5)) return { h: 4.0, kind: KIND.grass };
    if (x > -54 + e && x < -24 + e && az < 22 + 2 * (fbm(x * 0.15, 5, 83) - 0.5)) return { h: 2.0, kind: symNoise(x * 0.2, z * 0.2, 84) > 0.55 ? KIND.dirt : KIND.grass };
    return null;
  });

  // the Crown: a cliff-sided peak with a 1.2 m rim around a sunken caldera
  T.layer((x, z) => {
    const r = Math.hypot(x, z), R = crownR(x, z);
    if (r >= R) return null;
    if (r > R - 3.2) return { h: CROWN, kind: KIND.rock };
    return { h: CALDERA, kind: symNoise(x * 0.3, z * 0.3, 62) > 0.55 ? KIND.grass : KIND.gravel };
  });

  // watch ridge along the north-east, with a higher rock face behind it; and rock behind the gorge, so the whole
  // north edge is wall (nobody walks around behind the ridge or above the gorge)
  T.layer((x, z) => {
    if (x >= RIDGE_X[0]) {
      const s = spineZ(x);
      if (z > s + 4 + 0.8 * (fbm(x * 0.3, 1, 91) - 0.5)) return { h: WALL + 2 * fbm(x * 0.2, z * 0.2, 92), kind: KIND.rock };
      if (x <= RIDGE_X[1] && z > s - 3.5 + 0.8 * (fbm(x * 0.25, 2, 93) - 0.5)) return { h: RIDGE, kind: symNoise(x * 0.25, z * 0.25, 94) > 0.6 ? KIND.grass : KIND.rock };
      return null;
    }
    const gx = Math.max(x, -74);
    if (z > gorgeZ(gx) + gorgeHalf(gx, z) + 0.1) return { h: WALL + 2 * fbm(x * 0.2, z * 0.2, 95), kind: KIND.rock };
    return null;
  });

  // the gorge: a -4 m channel along the north-west, rising out at both ends; underground for TUNNEL
  T.layer((x, z, k) => {
    if (x < -76 || x > 24) return null;
    if (Math.abs(z - gorgeZ(x)) > gorgeHalf(x, z)) return null;
    const f = gorgeFloor(x);
    if (f >= T.h[k]) return null;
    const kind = Math.abs(z - gorgeZ(x)) < 1.6 ? KIND.sand : KIND.gravel;
    if (x > TUNNEL[0] && x < TUNNEL[1]) {
      const roofTop = Math.max(T.h[k], 0);
      return { h: f, rb: Math.min(f + 3.2 + 0.4 * (symNoise(x * 0.5, z * 0.5, 72) - 0.5), roofTop - 0.6), rt: roofTop, kind };
    }
    return { h: f, kind };
  });

  // rock outcrops: two at each spawn's flanks (block the ridge and the gorge mouth from seeing in) and two on the
  // plateau's front slope (split it into three exits). Each flank has a gap (SIDE_GAP) as a side exit
  T.layer((x, z) => {
    if (x > -96 && x < -76 && !(x > SIDE_GAP[0] && x < SIDE_GAP[1]) && Math.abs(z) > 15.5 && Math.abs(z) < 24.5) return { h: PLATEAU + 4.4 + 2 * fbm(x * 0.4, z * 0.4, 101), kind: KIND.rock };
    for (const cz of [12, -12]) {
      const dx = x + 73, dz = z - cz, r = 4.8 + 1.0 * (fbm(x * 0.3, z * 0.3, 102) - 0.5), q = Math.hypot(dx, dz) / r;
      if (q < 1) return { h: (8.4 + 2.4 * fbm(x * 0.45, z * 0.45, 103)) * smooth01(0, 0.2, 1 - q), kind: KIND.rock };
    }
    return null;
  });

  // ramps (applied over everything else: they cut through rock and terraces where they need to)
  for (const r of HARROW_RAMPS) T.layer(ramp(r.a[0], r.a[1], r.b[0], r.b[1], r.h[0], r.h[1], r.w, r.name === 'causeway' ? KIND.rock : KIND.dirt));

  // ledge climb on the Crown's north face (rotated: south face)
  T.layer((x, z) => {
    let best = null;
    for (const [d, h] of LEDGES) {
      const cx = LEDGE_DIR[0] * d, cz = LEDGE_DIR[1] * d;
      if ((x - cx) ** 2 + (z - cz) ** 2 < 1.9 * 1.9 && (!best || h > best.h)) best = { h, kind: KIND.rock };
    }
    return best;
  });

  // level pad under the croft, blending into the rolls round it
  T.layer((x, z, k) => {
    const d = Math.hypot(Math.max(-27 - x, 0, x + 17), Math.max(28 - z, 0, z - 36));
    return d < 2.5 && T.h[k] < 1 ? { h: T.h[k] * smooth01(0, 2.5, d) } : null;
  });

  // boundary: rounded, irregular mountain wall
  T.layer((x, z) => {
    const v = Math.pow(Math.pow(Math.abs(x) / 101, 5) + Math.pow(Math.abs(z) / 64, 5), 1 / 5);
    let thr = 0.95 - 0.08 * symNoise(x * 0.05, z * 0.05, 11);
    if (Math.abs(z) < 27 && Math.abs(x) > 78) thr = Math.max(thr, 0.968);       // room for the spawns
    // always a wall at the very edge of the terrain
    if (v > thr || Math.abs(x) > 95.5 || Math.abs(z) > 59.5) return { h: 22 + 4 * symNoise(x * 0.12, z * 0.12, 13), kind: KIND.rock };
    return null;
  }, false);

  T.smoothGround(0.2, 1.0, { low: true });
  T.build(world);
  // invisible backstop just outside the terrain: nobody walks or jumps off the map
  world.boxMM(X0 - 1, -20, Z0 - 1, X0, 60, Z1 + 1, 'rock', { invisible: true });
  world.boxMM(X1, -20, Z0 - 1, X1 + 1, 60, Z1 + 1, 'rock', { invisible: true });
  world.boxMM(X0, -20, Z0 - 1, X1, 60, Z0, 'rock', { invisible: true });
  world.boxMM(X0, -20, Z1, X1, 60, Z1 + 1, 'rock', { invisible: true });
  const gy = (x, z) => T.heightAt(x, z);                 // collision height (spawns, flat-ground tests)
  const sy = (x, z) => T.surfaceY(x, z) ?? gy(x, z);     // drawn ground (props)
  const under = (x, z, w, d) => T.groundUnder(x, z, w, d);

  // ---------------------------------------------------------------- objects (each placed for both sides)
  const place = (fn) => { fn(1); fn(-1); };
  const rect = (s, a, b, c, d) => (s > 0 ? [a, b, c, d] : [-c, -d, -a, -b]);
  const flat = (x, z, r = 1.2) => {                 // is the ground level around here (no cliff edge, no ramp)?
    const h = gy(x, z);
    for (const [a, b] of [[r, 0], [-r, 0], [0, r], [0, -r]]) if (Math.abs(gy(x + a, z + b) - h) > 0.41) return false;
    return true;
  };

  place((s) => {
    const P = (x, z) => [s * x, s * z];
    // ---- spawn: boulder screen in front of the spawn rows
    // (overlapping, so there's no slit to see through)
    for (const z of [-11.6, -8.7, -5.8, -2.9, 0, 2.9, 5.8, 8.7, 11.6]) {
      const [x, zz] = P(-84, z);
      boulder(world, x, sy(x, zz) - 0.15, zz, 2.6, 3.4, 3.6, (s > 0 ? 300 : 340) + Math.round(z * 10));
    }
    // side exits: a boulder just outside each flank gap, so nobody sees straight through it into the spawn
    for (const zs of [1, -1]) {
      const [x, zz] = P((SIDE_GAP[0] + SIDE_GAP[1]) / 2, zs * 27.6);
      boulder(world, x, sy(x, zz) - 0.15, zz, 3.4, 3.4, 2.4, (s > 0 ? 380 : 390) + zs);
    }
    // ---- the Crown: boulders in the caldera, a cairn in the middle
    for (const [x, z, w, h, i] of [[-5.5, 2.5, 2.6, 1.5, 1], [3.5, 6, 2.2, 1.3, 2], [-1.5, -5.5, 1.8, 1.4, 3], [6.5, -1, 2.0, 1.2, 4]]) {
      const [bx, bz] = P(x, z);
      boulder(world, bx, sy(bx, bz) - 0.15, bz, w, h, w * 0.9, s > 0 ? 400 + i : 420 + i);
    }
    // ---- causeway: sandbags halfway up for cover
    {
      const [x, z] = P(-24, -2.3);
      world.box(x, under(x, z, 2.4, 0.6), z, 2.4, 1.0, 0.6, 'sandbag');
    }
    // ---- terraces: rubble walls along the 4 m edge, a ruin on the 2 m terrace
    for (const [x, z, len] of [[-43, 6, 3], [-43, -3, 2.4], [-30, 9, 2.6], [-50, 16, 2.4], [-49, -12, 2.8], [-34, -16, 3]]) {
      const [wx, wz] = P(x, z);
      world.box(wx, under(wx, wz, 0.6, len), wz, 0.6, 1.1, len, 'rubble');
    }
    const bld = (id, model) => world.beginBuilding({ id: id + (s > 0 ? '.a' : '.b'), model, rot: s > 0 ? 0 : Math.PI });
    bld('harrow:terrace-ruin', 'ruin');
    ruin(world, ...rect(s, -38, 14.5, -32, 19.5), gy(s * -35, s * 17), 2.0);
    world.endBuilding();
    // ---- the croft in the north valley, between the gorge rim and the Crown's ledges
    bld('harrow:croft', 'cottage');
    croft(world, ...rect(s, -26, 29, -18, 35), sy(s * -22, s * 32));
    world.endBuilding();
    world.box(s * -14.5, under(s * -14.5, s * 31, 2.6, 0.7), s * 31, 2.6, 1.0, 0.7, 'sandbag');
    // ---- the gorge: boulders along it, lamps in the tunnel, a sign over the mouth
    for (const [x, off, w] of [[-62, 1.2, 1.6], [-50, -1.6, 2.0], [-38, 1.4, 1.8], [-27, -1.2, 2.2], [-15, 1.5, 1.7], [-7, -1.3, 1.6], [13, 1.2, 1.8], [19, -1.4, 1.5]]) {
      const z = gorgeZ(x) + off, [bx, bz] = P(x, z);
      boulder(world, bx, sy(bx, bz) - 0.15, bz, w, 1.3, w * 0.9, s > 0 ? 500 + x : 560 + x);
    }
    for (const x of [-2, 2, 6]) {
      const [lx, lz] = P(x, gorgeZ(x) + 1.5);
      lamp(world, lx, T.heightAt(lx, lz) + 2.6, lz, 5);
    }
    sign(world, 'GORGE', s * -70, 4.2, s * (gorgeZ(-70) - 3.6), s > 0 ? 0 : Math.PI, 0.45);
    // ---- watch ridge: cover boulders along the top and a ruin in the middle
    for (const [x, off, i] of [[30, -1.2, 1], [38, 0.8, 2], [58, -1.5, 3], [66, 0.6, 4], [74, -1.0, 5]]) {
      const z = spineZ(x) + off, [bx, bz] = P(x, z);
      boulder(world, bx, sy(bx, bz) - 0.15, bz, 2.0, 1.4, 1.8, s > 0 ? 600 + i : 620 + i);
    }
    bld('harrow:ridge-ruin', 'ruin');
    ruin(world, ...rect(s, 45, spineZ(48.5) - 2.5, 52, spineZ(48.5) + 2.5), RIDGE, 2.4);
    world.endBuilding();
    sign(world, 'WATCH', s * 26, RIDGE + 1.7, s * (spineZ(26) - 3.4), s > 0 ? 0 : Math.PI, 0.45);
    sign(world, 'CROWN', s * -14, 4.4, s * -6.6, s > 0 ? -Math.PI / 2 : Math.PI / 2, 0.45);
    // ---- valleys: trees, boulders and bushes on level, open ground (canonical: west half)
    let placed = 0;
    for (let i = 0; i < 400 && placed < 34; i++) {
      const x = -76 + rand01(i, 11) * 74, z = -40 + rand01(i, 12) * 80;
      if (Math.hypot(x, z) < 24) continue;                                  // keep the Crown's base clear
      if (x < -55 && Math.abs(z) < 30) continue;                            // and the spawn exits
      if (Math.abs(z + 4) < 4 && x > -40) continue;                         // and the causeway
      if (!flat(x, z, 2.2) || gy(x, z) < -0.1 || gy(x, z) > 4.1) continue;
      const [tx, tz] = P(x, z);
      if (rand01(i, 13) < 0.55) tree(world, tx, sy(tx, tz) - 0.1, tz, 7 + rand01(i, 14) * 3, s > 0 ? 700 + i : 1200 + i);
      else boulder(world, tx, sy(tx, tz) - 0.15, tz, 1.6 + rand01(i, 15) * 1.2, 1.1 + rand01(i, 16) * 0.8, 1.6 + rand01(i, 17), s > 0 ? 800 + i : 1300 + i);
      placed++;
    }
    for (let i = 0; i < 60; i++) {
      const x = -80 + rand01(i, 21) * 80, z = -44 + rand01(i, 22) * 88;
      if (!flat(x, z, 1) || Math.hypot(x, z) < 18) continue;
      const [bx, bz] = P(x, z);
      bush(world, bx, sy(bx, bz) - 0.1, bz, 0.7 + rand01(i, 23) * 0.8, i + (s > 0 ? 0 : 100));
    }
  });
  sign(world, 'HARROW PEAKS', -86, PLATEAU + 2.6, 26.5, Math.PI, 0.6);
  sign(world, 'HARROW PEAKS', 86, PLATEAU + 2.6, -26.5, 0, 0.6);

  // ---------------------------------------------------------------- spawns: two rows behind each screen
  for (const x of [-89.5, -92.5]) for (const z of [-9, -6, -3, 0, 3, 6, 9]) {
    world.addSpawn(0, x, gy(x, z) + 0.05, z, -Math.PI / 2);
    world.addSpawn(1, -x, gy(-x, -z) + 0.05, -z, Math.PI / 2);
  }
  // more spawn areas: inside each team's stone croft, and shared spawns in the ruins on the two watch ridges
  for (const [x, z] of [[-24, 31.2], [-20, 33]]) {
    world.addSpawn(0, x, gy(x, z) + 0.05, z, -Math.PI / 2);
    world.addSpawn(1, -x, gy(-x, -z) + 0.05, -z, Math.PI / 2);
  }
  for (const [x, dz] of [[47, -0.6], [50.4, 0.8]]) {
    const z = spineZ(48.5) + dz;
    world.addSpawn('any', x, RIDGE + 0.05, z, Math.PI / 2);
    world.addSpawn('any', -x, RIDGE + 0.05, -z, -Math.PI / 2);
  }

  // ---------------------------------------------------------------- AI lanes (team 0; team 1 uses the rotation)
  const lx = (d) => LEDGE_DIR[0] * d, lz = (d) => LEDGE_DIR[1] * d;
  const lanes = [
    { name: 'gorge', w: 0.14, pts: [[-78, 16], [-68, 34], [-62, gorgeZ(-62)], [-40, gorgeZ(-40)], [-15, gorgeZ(-15)], [2, gorgeZ(2), GORGE], [17, gorgeZ(17)], [28, 30], [50, 18], [72, 8]] },
    { name: 'gorge-to-ridge', w: 0.07, pts: [[-78, 16], [-62, gorgeZ(-62)], [-20, gorgeZ(-20)], [12, gorgeZ(12)], [22, 34], [53, 44, RIDGE], [62, spineZ(62), RIDGE]], hold: 12, face: [10, 10] },
    { name: 'mid-north', w: 0.14, pts: [[-74, 16], [-58, 28], [-34, 30], [-12, 30], [14, 26], [38, 14], [66, 10]] },
    { name: 'crown-causeway', w: 0.1, pts: [[-74, 4], [-56, -4], [-46, -9, 2], [-38, -6, 4], [-26, -4, 7], [-12, -4, CROWN], [-2, 0, CALDERA]], hold: 12, face: [40, 0] },
    { name: 'crown-ledges', w: 0.05, pts: [[-74, 14], [-40, 28], [lx(27.5), lz(27.5)], [lx(15.8), lz(15.8), 10], [0, 4, CALDERA]], hold: 10, face: [30, -10] },
    { name: 'mid-south', w: 0.14, pts: [[-74, -16], [-58, -28], [-34, -30], [-12, -30], [14, -26], [38, -14], [66, -10]] },
    // own ridge (south-west): up from the spawn and hold over the south valley
    { name: 'own-ridge', w: 0.08, pts: [[-84, -14], [-86, -27, PLATEAU], [-78, -45, RIDGE], [-56, -spineZ(56), RIDGE]], hold: 14, face: [-10, -22] },
    // the enemy's gorge (south-east), entered at its exit trench under our ridge
    { name: 'south-gorge', w: 0.1, pts: [[-70, -26], [-40, -34], [-26, -38], [-18, -gorgeZ(18)], [-2, -gorgeZ(2), GORGE], [20, -gorgeZ(-20)], [50, -gorgeZ(-50)], [66, -gorgeZ(-66)], [78, -24]] },
  ];
  return {
    name: 'Harrow Peaks', dummies: [], lanes, symmetry: 'rotate',
    sky: 0xaec7dc, fog: [0xc9d0d4, 80, 320], sun: [-50, 80, -25],
  };
}
