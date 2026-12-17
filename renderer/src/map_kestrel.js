// Kestrel Canyon: a natural, multi-level canyon map for 6v6 TDM.
//
// The map is rotationally symmetric (every feature at (x, z) also exists at (-x, -z)), the usual way to make an
// organic map fair: both teams get the same mix of terrain, but each lane changes character halfway.
// Team 0 spawns on the west plateau, team 1 on the east plateau.
//
//                 north edge (cliffs)
//   +---------------------------------------------------------------+
//   |  .. riverbed (wadi) with bridges ......  cliff shelf + huts  |
//   |  village: house w/ roof, huts            ramp up to shelf     |
//   | spawn  ~~~~ ridge (gaps, low climb) ~~~~~~~~~~~~~~~~~~~~~~~~~  |
//   | plateau   birches   [ MESA: cave + chamber ]  boulders  spawn  |
//   |  ~~~~~~~~~~~~~~~~~~~~ ridge (rotated) ~~~~~~~~~~~~ plateau     |
//   |  shelf + huts (rotated)           village (rotated)           |
//   +---------------------------------------------------------------+
//
// Ground: 0.5 m cells, smooth (terrain.js smoothGround); mesa, shelves, ridges and outcrops keep sheer rock faces.
// Heights: valley 0, riverbed -0.8, spawn plateaus 2.4, cliff shelves 3.2, ridges 3-5.6 (one low climbable
// section at 2.0), mesa 4.8 with a cave through it (chamber floor -0.8), house roofs 6.7.
import * as THREE from './three.js';
import { makeSign } from './models.js';
import { Terrain, KIND, symNoise, fbm, boulder, tree, bush, lamp, rand01 } from './terrain.js';

const MESA = 4.8;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth01 = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

function sign(world, text, x, y, z, ry = 0, h = 0.5) {
  const s = makeSign(text, h);
  s.position.set(x, y, z); s.rotation.y = ry;
  world.group.add(s);
}

// Building with walls, doors, windows, optional upper floor + interior stairs, flat roof, optional exterior stairs
// to the roof. y0 = floor level. Callers wrap it in world.beginBuilding / endBuilding to pick its model (buildings.js).
function house(world, x1, z1, x2, z2, y0, opts = {}) {
  const t = 0.3, fh = 3.2, floors = opts.floors ?? 1, surf = opts.surface ?? 'sand';
  const w = x2 - x1, d = z2 - z1;
  const door = (len) => ({ at: len / 2, w: 1.8, bottom: 0, top: 2.3 });
  const win = (len, f) => ({ at: len * f, w: 1.4, bottom: 1.0, top: 2.1 });
  for (let f = 0; f < floors; f++) {
    const y = y0 + f * fh;
    const gx = f === 0 ? [door(w), win(w, 0.18), win(w, 0.82)] : [win(w, 0.25), win(w, 0.5), win(w, 0.75)];
    const gz = f === 0 ? (opts.sideDoors === false ? [win(d, 0.5)] : [door(d)]) : [win(d, 0.3), win(d, 0.7)];
    world.wall(x1, z1 + t / 2, x2, z1 + t / 2, y, fh, t, surf, gx);
    world.wall(x1, z2 - t / 2, x2, z2 - t / 2, y, fh, t, surf, gx);
    world.wall(x1 + t / 2, z1 + t, x1 + t / 2, z2 - t, y, fh, t, surf, gz.map((o) => ({ ...o, at: o.at - t })));
    world.wall(x2 - t / 2, z1 + t, x2 - t / 2, z2 - t, y, fh, t, surf, gz.map((o) => ({ ...o, at: o.at - t })));
  }
  world.boxMM(x1 + t, y0 - 0.05, z1 + t, x2 - t, y0 + 0.02, z2 - t, 'concrete', { noShadow: true, part: 'floor' });
  if (floors >= 2) {
    const run = 5.2, sw = 1.4;
    const sx = x1 + t + 0.1, sz = z1 + t + sw / 2;
    world.stairs(sx, y0, sz, sw, fh, run, 12, '+x', 'crate');
    const holeX2 = sx + run, holeZ2 = z1 + t + sw + 0.2;
    world.boxMM(x1 + t, y0 + fh - 0.25, holeZ2, x2 - t, y0 + fh, z2 - t, 'concrete', { part: 'floor' });
    world.boxMM(holeX2, y0 + fh - 0.25, z1 + t, x2 - t, y0 + fh, holeZ2, 'concrete', { part: 'floor' });
    world.boxMM(x1 + t, y0 + fh, holeZ2 - 0.08, holeX2 - 1.2, y0 + fh + 1.0, holeZ2, 'dark');
  }
  const roofY = y0 + floors * fh;
  world.boxMM(x1 - 0.2, roofY, z1 - 0.2, x2 + 0.2, roofY + 0.3, z2 + 0.2, 'roof');
  if (opts.roofStairs) {
    // exterior stairs up the east side to a parapet-walled roof
    const top = roofY + 0.3, steps = Math.ceil(top / 0.4), run = Math.min(steps * 0.42, z2 - z1 + 0.1);
    world.stairs(x2 + 1.0, y0, z1, 1.8, top, run, steps, '+z', 'crate');
    const py = roofY + 0.3;
    const pp = { part: 'parapet' };
    world.boxMM(x1 - 0.2, py, z1 - 0.2, x2 + 0.2, py + 0.8, z1 + 0.05, surf, pp);             // parapets
    world.boxMM(x1 - 0.2, py, z2 - 0.05, x2 + 0.2, py + 0.8, z2 + 0.2, surf, pp);
    world.boxMM(x1 - 0.2, py, z1 - 0.2, x1 + 0.05, py + 0.8, z2 + 0.2, surf, pp);
    world.boxMM(x2 - 0.05, py, z1 - 0.2, x2 + 0.2, py + 0.8, z2 - 2.2, surf, pp);            // gap where the stairs arrive
  }
}

// Wooden shelter with a camo-net roof (decorative roof, solid posts).
function shelter(world, x1, z1, x2, z2, y0) {
  for (const [x, z] of [[x1, z1], [x2, z1], [x1, z2], [x2, z2]]) world.box(x, y0, z, 0.2, 2.6, 0.2, 'crate');
  const net = new THREE.Mesh(new THREE.PlaneGeometry(x2 - x1 + 0.8, z2 - z1 + 0.8, 6, 6), new THREE.MeshStandardMaterial({ color: 0x6b6a45, roughness: 1, side: THREE.DoubleSide, flatShading: true }));
  const p = net.geometry.attributes.position;
  for (let v = 0; v < p.count; v++) p.setZ(v, Math.sin(p.getX(v) * 1.7) * 0.18 + Math.cos(p.getY(v) * 1.3) * 0.12);
  net.geometry.computeVertexNormals();
  net.rotation.x = -Math.PI / 2; net.position.set((x1 + x2) / 2, y0 + 2.7, (z1 + z2) / 2);
  net.receiveShadow = true; net.castShadow = true;
  world.group.add(net);
}

function barrel(world, x, y, z, color = 0x2f5d8a) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.95, 12), new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
  m.position.set(x, y + 0.475, z); m.castShadow = true; m.receiveShadow = true;
  world.group.add(m);
  world.box(x, y, z, 0.6, 0.95, 0.6, 'dark', { invisible: true });
}

export function buildKestrel(world) {
  world.clear();
  const X0 = -56, X1 = 56, Z0 = -44, Z1 = 44;
  world.bounds = { minX: X0, maxX: X1, minZ: Z0, maxZ: Z1 };
  const T = new Terrain(X0, Z0, X1, Z1, 0.5);

  // ---------------------------------------------------------------- terrain layers (canonical, auto-rotated)
  const mesaR = (x, z) => { const th = Math.atan2(z, x); return 11 + 1.3 * Math.cos(2 * th) + 0.6 * Math.cos(4 * th) + 1.4 * (symNoise(x * 0.18, z * 0.18, 3) - 0.5); };
  const zr = (x) => 20.5 + 1.4 * Math.sin(x / 6.5);                     // north ridge centre line
  const zc = (x) => 31.5 - 0.15 * x + 1.2 * Math.sin(x / 7);            // north riverbed centre line

  // ground: dirt with dry-grass patches and gentle rolls
  T.layer((x, z) => {
    const g = symNoise(x * 0.09, z * 0.09, 5);
    const roll = 0.6 * smooth01(0.6, 0.74, symNoise(x * 0.07, z * 0.07, 9));
    return { h: roll, kind: g > 0.56 ? KIND.grass : KIND.dirt };
  }, false);

  // spawn plateau (2.4 m), sloping down to the valley in front and to the lanes either side
  T.layer((x, z) => {
    const xr = -43 + 2.5 * (fbm(z * 0.12, 1, 21) - 0.5);
    if (x > xr + 6 || Math.abs(z) > 27) return null;
    const h = 2.4 * clamp01((xr + 6 - x) / 6) * clamp01((27 - Math.abs(z)) / 6);
    return h > 0 ? { h, kind: KIND.dirt } : null;
  });
  // rock outcrops at the plateau's lip: split it into three exits (centre, north, south) and block long sightlines
  T.layer((x, z) => {
    for (const cz of [12, -12]) {
      const dx = x + 37, dz = z - cz, r = 5.2 + 1.2 * (fbm(x * 0.3, z * 0.3, 44) - 0.5), q = Math.hypot(dx, dz) / r;
      if (q < 1) return { h: (5.6 + 2.8 * fbm(x * 0.45, z * 0.45, 46)) * smooth01(0, 0.22, 1 - q), kind: KIND.rock };
    }
    return null;
  });
  // central mesa
  T.layer((x, z) => {
    const r = Math.hypot(x, z), R = mesaR(x, z);
    if (r < R) return { h: MESA, kind: symNoise(x * 0.3, z * 0.3, 12) > 0.6 ? KIND.grass : KIND.rock };
    return null;
  });
  // ridges between mid and the outer lanes, with gaps, a low climbable section and tapered ends
  T.layer((x, z, k) => {
    if (x < -18 || x > 31) return null;
    if (x > 13 && x < 18) return null;                                              // gap
    const dz = Math.abs(z - zr(x));
    if (dz > 3.0) return null;
    let H = 4.4 + 2.4 * (fbm(x * 0.2, 3, 31) - 0.5) + 1.6 * (fbm(x * 0.6, z * 0.6, 33) - 0.5);   // jagged crest
    if (x > -7 && x < -2) H = 2.0;                                                  // climb over here
    if (Math.abs(x) > 27) H = 2.0;
    const foot = Math.min(H, 0.8 + 0.8 * fbm(x * 0.7, z * 0.7, 35));                 // rubble at the foot
    return { h: dz < 2.0 ? H : Math.max(T.h[k], foot * (1 - smooth01(2.2, 3.0, dz))), kind: KIND.rock };
  });
  // riverbed (wadi) along the north lane: 0.8 m deep, sandy, sloping banks
  T.layer((x, z, k) => {
    if (x < -32 || x > 35) return null;
    const d = Math.abs(z - zc(x));
    if (d > 3.0 || T.h[k] > 0.65) return null;
    const ends = smooth01(-32, -29, x) * (1 - smooth01(32, 35, x));
    const h = -0.8 * ends * (1 - smooth01(1.2, 3.0, d));
    return { h: Math.min(h, T.h[k]), kind: d < 2.4 ? KIND.sand : undefined };
  });
  // cliff shelf (3.2 m) along the north-east edge, with a ramp up from the west
  T.layer((x, z) => {
    if (x >= 14 && x <= 36 && z > 34 + 1.2 * Math.sin(x / 4)) return { h: 3.2, kind: KIND.dirt };
    if (x >= 6 && x < 14 && z > 34.5 && z < 38.5) return { h: 3.2 * (x - 6) / 8, kind: KIND.dirt };
    return null;
  });
  // cave through the mesa: north-south tunnel, side tunnel from the west, sunken chamber in the middle
  T.layer((x, z, k) => {
    const inMesa = T.h[k] >= MESA - 0.01;
    if (!inMesa) return null;
    const wob = symNoise(x * 0.35, z * 0.35, 52) - 0.5;
    const roof = (b) => Math.min(MESA - 1.2, b + 1.2 * (symNoise(x * 0.4, z * 0.4, 53) - 0.3));   // uneven ceiling
    // chamber: an irregular oval, sunk in two 0.4 m steps
    const e = (x / 7.4) ** 2 + (z / 5.4) ** 2;
    if (e < 1 + 0.5 * wob) {
      const inner = (x / 5.6) ** 2 + (z / 3.8) ** 2 < 1 + 0.4 * wob;
      return { h: inner ? -0.8 : -0.4, rb: roof(3.4), rt: MESA, kind: KIND.gravel };
    }
    // north-south tunnel that wanders and changes width
    const az = Math.abs(z), cxN = 0.8 * Math.sin(az * 0.45) * Math.sign(z || 1) * -1;
    if (Math.abs(x - (z >= 0 ? cxN : -cxN)) <= 2.2 + 0.9 * wob) return { h: 0, rb: roof(3.0), rt: MESA, kind: KIND.gravel };
    // side tunnel from the west, offset so there is no straight line through
    const czS = 3 + 0.7 * Math.sin(x * 0.5);
    if (x < -5.5 && Math.abs(z - czS) <= 1.5 + 0.5 * wob) return { h: 0, rb: roof(3.0), rt: MESA, kind: KIND.gravel };
    return null;
  });
  // boundary: a rounded, irregular canyon wall instead of a square fence, with a rocky ledge at its foot
  T.layer((x, z) => {
    const v = Math.pow(Math.pow(Math.abs(x) / 59, 5) + Math.pow(Math.abs(z) / 44.5, 5), 1 / 5);
    let thr = 0.95 - 0.1 * symNoise(x * 0.06, z * 0.06, 11);
    if (Math.abs(z) < 15 && Math.abs(x) > 40) thr = Math.max(thr, 0.915);       // room for the spawns
    if (v > thr) return { h: 9.6 + 2 * symNoise(x * 0.2, z * 0.2, 13), kind: KIND.rock };
    if (v > thr - 0.025) return { h: 3.6, kind: KIND.rock };
    return null;
  }, false);
  // flat pads under buildings
  const pads = [[-32, 23.5, -21.5, 31], [-17.5, 24.5, -11.5, 30.5], [17.5, 35, 23.5, 39.5], [26.5, 35, 32.5, 39.5]];
  T.layer((x, z, k) => {
    for (const [a, b, c, d] of pads) if (x > a && x < c && z > b && z < d) return { h: T.h[k] > 2 ? 3.2 : 0, kind: KIND.dirt };
    return null;
  });
  T.smoothGround(0.2, 1.0, { low: true });
  T.build(world);
  const gy = (x, z) => T.heightAt(x, z);                 // collision height (spawns, stair ends)
  const sy = (x, z) => T.surfaceY(x, z) ?? gy(x, z);     // drawn ground (props)

  // ---------------------------------------------------------------- objects (every one placed in rotated pairs)
  // R(x, z) gives the rotated copy; place(fn) runs fn for the canonical side (s = 1) and the rotated side (s = -1)
  const place = (fn) => { fn(1); fn(-1); };
  const dir = (d, s) => (s > 0 ? d : { '+x': '-x', '-x': '+x', '+z': '-z', '-z': '+z' }[d]);
  const rect = (s, a, b, c, d) => (s > 0 ? [a, b, c, d] : [-c, -d, -a, -b]);

  place((s) => {
    // ---- village (north-west of the canonical side)
    const [a1, b1, c1, d1] = rect(s, -31, 24, -24, 30.5);
    const bld = (id, model, roofAccess = false) => world.beginBuilding({ id: id + (s > 0 ? '.a' : '.b'), model, roofAccess, rot: s > 0 ? 0 : Math.PI });
    bld('kestrel:villa', 'adobe', true);
    house(world, a1, b1, c1, d1, 0, { floors: 2, roofStairs: s > 0, surface: 'sand' });
    if (s < 0) {
      // rotated copy: put its roof stairs on the rotated side too
      const top = 6.7, steps = Math.ceil(top / 0.4), run = Math.min(steps * 0.42, d1 - b1 + 0.1);
      world.stairs(a1 - 1.0, 0, d1, 1.8, top, run, steps, '-z', 'crate');
      const py = 6.7;
      const pp = { part: 'parapet' };
      world.boxMM(a1 - 0.2, py, b1 - 0.2, c1 + 0.2, py + 0.8, b1 + 0.05, 'sand', pp);
      world.boxMM(a1 - 0.2, py, d1 - 0.05, c1 + 0.2, py + 0.8, d1 + 0.2, 'sand', pp);
      world.boxMM(c1 - 0.05, py, b1 - 0.2, c1 + 0.2, py + 0.8, d1 + 0.2, 'sand', pp);
      world.boxMM(a1 - 0.2, py, b1 + 2.2, a1 + 0.05, py + 0.8, d1 + 0.2, 'sand', pp);
    }
    world.endBuilding();
    const [a2, b2, c2, d2] = rect(s, -17, 25, -12, 30);
    bld('kestrel:cottage', 'cottage');
    house(world, a2, b2, c2, d2, 0, { floors: 1, surface: 'rubble' });
    world.endBuilding();
    sign(world, 'VILLAGE', s * -27.5, 2.9, s * 24.3, s > 0 ? Math.PI : 0, 0.45);
    // market corner between the houses
    world.box(s * -20.5, 0, s * 27.5, 2.6, 1.0, 0.8, 'crate');
    shelter(world, ...(s > 0 ? [-22, 26, -19, 29] : [19, -29, 22, -26]), 0);
    barrel(world, s * -19.4, 0, s * 30.4); barrel(world, s * -18.7, 0, s * 30.9, 0x7a3b2a);
    // bridges over the riverbed
    for (const bx of [-8, 22]) {
      const c = zc(bx);
      world.box(s * bx, -0.25, s * c, 2.4, 0.25, 6.4, 'crate');
      world.box(s * (bx - 1.25), 0, s * c, 0.1, 0.9, 6.4, 'crate');
      world.box(s * (bx + 1.25), 0, s * c, 0.1, 0.9, 6.4, 'crate');
    }
    // ---- cliff shelf huts (north-east of the canonical side)
    const [a3, b3, c3, d3] = rect(s, 18, 35.4, 23, 39.2);
    bld('kestrel:shelfhut-w', 'cottage');
    house(world, a3, b3, c3, d3, 3.2, { floors: 1, surface: 'rubble', sideDoors: false });
    world.endBuilding();
    const [a4, b4, c4, d4] = rect(s, 27, 35.4, 32, 39.2);
    bld('kestrel:shelfhut-e', 'adobe');
    house(world, a4, b4, c4, d4, 3.2, { floors: 1, surface: 'sand', sideDoors: false });
    world.endBuilding();
    // wooden stairs from the riverbed up to the shelf
    let ze = 30; while (ze < 40 && gy(33.5, ze) < 3.2 - 0.01) ze += 0.25;
    world.stairs(s * 33.5, 0, s * (ze - 3.9), 2, 3.2, 3.9, 8, dir('+z', s), 'crate');
    world.box(s * 25, 3.2, s * 35.0, 3.0, 0.6, 0.45, 'sandbag');
    sign(world, 'SHELF', s * 25, 4.8, s * 39.6, s > 0 ? Math.PI : 0, 0.45);
    // ---- spawn plateau: a boulder screen in front of the spawn points (no line of sight into spawn from mid);
    // you leave around its ends
    for (const z of [-8.2, -4.9, -1.6, 1.6, 4.9, 8.2]) boulder(world, s * -46, sy(s * -46, s * z) - 0.15, s * z, 2.4, 3.2, 3.6, (s > 0 ? 300 : 340) + Math.round(z * 10));
    // ---- mesa access: wooden stairs on the north-west face, a boulder scramble on the south-west face
    let xe = -20; while (xe < 0 && gy(xe, 7.5) < MESA - 0.01) xe += 0.25;
    world.stairs(s * (xe - 6.2), 0, s * 7.5, 2.2, MESA, 6.2, 12, dir('+x', s), 'crate');
    const th = 3.55, er = mesaR(Math.cos(th) * 12, Math.sin(th) * 12);
    const bx1 = Math.cos(th) * (er + 3.6), bz1 = Math.sin(th) * (er + 3.6), bx2 = Math.cos(th) * (er + 1.4), bz2 = Math.sin(th) * (er + 1.4);
    boulder(world, s * bx1, 0, s * bz1, 2.6, 1.6, 2.6, s > 0 ? 3 : 4);
    boulder(world, s * bx2, 0, s * bz2, 2.4, 3.2, 2.4, s > 0 ? 5 : 6);
    // ---- cave: lamps, crates, sandbags
    for (const [lx, lz] of [[0, 8], [-9, 3], [-3, 1.5]]) lamp(world, s * lx, 2.7, s * lz, 5);
    world.box(s * -3.2, -0.8, s * 1.8, 1.4, 1.4, 1.4, 'crate');
    world.box(s * -3.2, 0.6, s * 1.8, 1.2, 1.0, 1.2, 'crate');
    world.box(s * 2.5, -0.8, s * 2.6, 2.6, 1.0, 0.5, 'sandbag');
    world.box(s * -5.6, -0.4, s * -2.6, 1.4, 1.2, 1.4, 'crate');
    barrel(world, s * 4.8, -0.4, s * -4.2, 0x3b4a2a);
    sign(world, 'CAVE', s * 0, 3.6, s * (mesaR(0, 12) + 0.6), s > 0 ? 0 : Math.PI, 0.5);
    // ---- mid valley: birches, boulders, bushes (canonical west half)
    const trees = [[-30, 6], [-27.5, -3], [-25, 10.5], [-23, -9], [-20.5, 3.5], [-17, -13], [-28.5, 14.5], [-15.5, 13.5], [-33, -8.5], [-24, -14.5]];
    trees.forEach(([x, z], i) => tree(world, s * x, sy(s * x, s * z) - 0.1, s * z, 7 + (i % 3) * 1.3, s > 0 ? i + 1 : i + 31));
    const rocks = [[-26, 1.5, 2.2, 1.4, 1.8], [-21.5, -4.5, 1.8, 1.2, 2.6], [-19.5, 11.5, 2.6, 1.6, 1.8], [-14.5, -9.5, 1.6, 1.3, 1.6], [-31, 11, 1.8, 1.1, 1.6], [-29.5, -12.5, 2.2, 1.5, 1.8], [-12.5, 15.5, 1.6, 1.2, 1.4]];
    rocks.forEach(([x, z, w, h, d], i) => boulder(world, s * x, sy(s * x, s * z) - 0.15, s * z, w, h, d, s > 0 ? 50 + i : 80 + i));
    for (let i = 0; i < 26; i++) {
      const x = -38 + rand01(i, 1) * 34, z = -18 + rand01(i, 2) * 36;
      if (Math.hypot(x, z) < 14) continue;
      bush(world, s * x, sy(s * x, s * z) - 0.1, s * z, 0.7 + rand01(i, 3) * 0.8, i);
    }
    // north lane dressing: riverbank rocks
    for (const [x, w] of [[-26, 1.6], [-14, 2.0], [4, 1.8], [14, 1.4], [30, 2.2]]) {
      const z = zc(x) + (x % 2 ? 3.6 : -3.4);
      boulder(world, s * x, sy(s * x, s * z) - 0.15, s * z, w, 1.1, w * 0.9, s > 0 ? 120 + x : 160 + x);
    }
    boulder(world, s * -36.5, sy(s * -36.5, s * 20.5) - 0.15, s * 20.5, 2.4, 1.6, 2.0, s > 0 ? 201 : 202);
  });
  sign(world, 'KESTREL CANYON', -49, 4.8, 0, -Math.PI / 2, 0.6);
  sign(world, 'KESTREL CANYON', 49, 4.8, 0, Math.PI / 2, 0.6);

  // ---------------------------------------------------------------- spawns
  for (const z of [-9, -6, -3, 0, 3, 6, 9]) {
    const x = -50.5, y = gy(x, z) + 0.05;
    world.addSpawn(0, x, y, z, -Math.PI / 2);
    world.addSpawn(1, -x, gy(-x, -z) + 0.05, -z, Math.PI / 2);
  }
  // more spawn areas: inside each team's village house (team 0 north-west, team 1 south-east), and shared spawns in
  // the cliff-shelf huts that either team can get (Game.chooseSpawn picks whichever is safest)
  for (const [x, z] of [[-29.5, 28.8], [-26, 29]]) {
    world.addSpawn(0, x, gy(x, z) + 0.05, z, -Math.PI / 2);
    world.addSpawn(1, -x, gy(-x, -z) + 0.05, -z, Math.PI / 2);
  }
  for (const [x, z] of [[19.4, 37.2], [21.8, 38.2]]) {   // (the western hut: the eastern one's door opens onto the cliff edge)
    world.addSpawn('any', x, gy(x, z) + 0.05, z, Math.PI);
    world.addSpawn('any', -x, gy(-x, -z) + 0.05, -z, 0);
  }

  // ---------------------------------------------------------------- AI lanes (team 0; team 1 uses the rotation)
  const lanes = [
    { name: 'north-village', w: 0.16, pts: [[-40, 22], [-27, 23.2], [-20, 28.3], [-8, zc(-8)], [8, 29.5], [22, zc(22)], [30, 24]] },
    { name: 'north-shelf', w: 0.07, pts: [[-40, 22], [-20, 28.3], [-8, zc(-8)], [4, 33], [10, 36.5, 1.6], [20, 34.2, 3.2]], hold: 12, face: [20, 20] },
    { name: 'village-roof', w: 0.05, pts: [[-40, 22], [-23.1, 25.5], [-27.5, 28, 6.7]], hold: 14, face: [10, 20] },
    { name: 'mid-north', w: 0.14, pts: [[-38, 3], [-24, 10], [-14, 15.5], [0, 15], [14, 13], [26, 6]] },
    { name: 'mid-south', w: 0.14, pts: [[-38, -3], [-24, -10], [-14, -15.5], [0, -15], [14, -13], [26, -6]] },
    { name: 'cave', w: 0.12, pts: [[-38, 0], [-16, 3], [-9, 3], [0, 0], [0, -8], [0, -14], [14, -12]] },
    { name: 'mesa-top', w: 0.07, pts: [[-38, 4], [-18, 7.5], [-8, 6.5, MESA], [-2, 4, MESA]], hold: 12, face: [30, 0] },
    // south lane: near half is the rotated shelf side, far half the rotated village
    { name: 'south-lane', w: 0.15, pts: [[-40, -22], [-30, -24], [-22, -zc(22)], [-8, -29.5], [8, -zc(-8)], [20, -28.3], [30, -24]] },
    { name: 'south-shelf', w: 0.06, pts: [[-40, -22], [-33.5, -28], [-33.5, -34, 3.2], [-24, -34.2, 3.2]], hold: 12, face: [0, -24] },
  ];
  return {
    name: 'Kestrel Canyon', dummies: [], lanes, symmetry: 'rotate',
    sky: 0xb9cfe0, fog: [0xd6cdb8, 60, 230], sun: [-40, 85, 30],
  };
}
