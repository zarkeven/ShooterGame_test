// Map builders. Coordinates: metres, Y up. yaw 0 looks toward -Z.
import * as THREE from './three.js';
import { makeSign } from './models.js';

function sign(world, text, x, y, z, ry = 0, h = 0.5, opts) {
  const s = makeSign(text, h, opts);
  s.position.set(x, y, z); s.rotation.y = ry;
  world.group.add(s);
  return s;
}

// Two-storey building with doors on all sides, windows, interior stairs and upper floor.
function building(world, x1, z1, x2, z2, opts = {}) {
  const t = 0.3, fh = 3.2;
  const floors = opts.floors ?? 2;
  const surf = opts.surface ?? 'wall';
  const w = x2 - x1, d = z2 - z1;
  const door = (len) => ({ at: len / 2, w: 1.8, bottom: 0, top: 2.3 });
  const win = (len, f) => ({ at: len * f, w: 1.6, bottom: 1.0, top: 2.2 });
  for (let f = 0; f < floors; f++) {
    const y = f * fh;
    const gx = f === 0 ? [door(w), win(w, 0.2), win(w, 0.8)] : [win(w, 0.25), win(w, 0.5), win(w, 0.75)];
    const gz = f === 0 ? [door(d), win(d, 0.2), win(d, 0.8)] : [win(d, 0.25), win(d, 0.75)];
    world.wall(x1, z1 + t / 2, x2, z1 + t / 2, y, fh, t, surf, gx);
    world.wall(x1, z2 - t / 2, x2, z2 - t / 2, y, fh, t, surf, gx);
    world.wall(x1 + t / 2, z1 + t, x1 + t / 2, z2 - t, y, fh, t, surf, gz.map((o) => ({ ...o, at: o.at - t })));
    world.wall(x2 - t / 2, z1 + t, x2 - t / 2, z2 - t, y, fh, t, surf, gz.map((o) => ({ ...o, at: o.at - t })));
  }
  // floor inside (slightly raised so it reads as interior)
  world.boxMM(x1 + t, -0.05, z1 + t, x2 - t, 0.02, z2 - t, 'concrete', { noShadow: true });
  if (floors >= 2) {
    // stairs along the z1 wall rising toward +x
    const run = 5.2, sw = 1.5;
    const sx = x1 + t + 0.1, sz = z1 + t + sw / 2;
    world.stairs(sx, 0, sz, sw, fh, run, 12, '+x', 'concrete');
    const holeX2 = sx + run, holeZ2 = z1 + t + sw + 0.2;
    // upper slab with stair hole
    world.boxMM(x1 + t, fh - 0.25, holeZ2, x2 - t, fh, z2 - t, 'concrete');
    world.boxMM(holeX2, fh - 0.25, z1 + t, x2 - t, fh, holeZ2, 'concrete');
    // railing on hole edge
    world.boxMM(x1 + t, fh, holeZ2 - 0.08, holeX2 - 1.2, fh + 1.0, holeZ2, 'dark');
  }
  // roof
  world.boxMM(x1 - 0.2, floors * fh, z1 - 0.2, x2 + 0.2, floors * fh + 0.3, z2 + 0.2, 'roof');
}

function container(world, x, z, alongX, color = 'blue') {
  if (alongX) world.box(x, 0, z, 6, 2.6, 2.4, color);
  else world.box(x, 0, z, 2.4, 2.6, 6, color);
}

// ------------------------------------------------------------------------- Firing range
export function buildRange(world) {
  world.clear();
  world.bounds = { minX: -70, maxX: 70, minZ: -170, maxZ: 30 };
  const dummies = [];
  // ground + perimeter
  world.boxMM(-70, -1, -170, 70, 0, 30, 'floor');
  world.boxMM(-71, 0, -171, 71, 5, -170, 'wall');
  world.boxMM(-71, 0, 30, 71, 5, 31, 'wall');
  world.boxMM(-71, 0, -170, -70, 5, 30, 'wall');
  world.boxMM(70, 0, -170, 71, 5, 30, 'wall');

  // spawn pad
  world.boxMM(-4, 0, 6, 4, 0.05, 14, 'yellow', { noShadow: true });
  world.addSpawn('any', 0, 0.06, 10, 0);
  sign(world, 'FIRING RANGE\nB = loadout   ·   Tab = scoreboard\nInfinite reserve ammo · grenades refill', 0, 3.2, 16, Math.PI, 0.9);

  // ---- Shooting lane (x -12..12, z 0..-150)
  world.boxMM(-13, 0, -152, -12, 1.0, 0, 'dark');
  world.boxMM(12, 0, -152, 13, 1.0, 0, 'dark');
  world.boxMM(-12, 0, -160, 12, 8, -158, 'orange');               // backstop
  // firing-line benches with gaps
  world.boxMM(-11, 0, -0.6, -2.5, 0.95, 0.4, 'crate');
  world.boxMM(2.5, 0, -0.6, 11, 0.95, 0.4, 'crate');
  sign(world, 'SHOOTING LANE', 0, 3.5, 0.5, 0, 0.7);
  for (const dist of [10, 25, 50, 75, 100, 150]) {
    sign(world, `${dist} m`, -11.5, 1.8, -dist, 0, 0.8);
    sign(world, `${dist} m`, 11.5, 1.8, -dist, 0, 0.8);
    world.boxMM(-12, 0.001, -dist - 0.05, 12, 0.02, -dist + 0.05, 'yellow', { noCollide: true, noShadow: true });
  }
  dummies.push({ x: -5, z: -10, label: 'Standing' });
  dummies.push({ x: 0, z: -10, stance: 'crouch', label: 'Crouched' });
  dummies.push({ x: 5, z: -10, move: { axis: 'x', range: 3.5, speed: 3.2 }, label: 'Strafing' });
  dummies.push({ x: -4, z: -25, label: '25m' });
  dummies.push({ x: 4, z: -25, move: { axis: 'x', range: 4, speed: 4.5 }, label: 'Sprinting' });
  dummies.push({ x: 0, z: -50, label: '50m' });
  dummies.push({ x: -5, z: -75, label: '75m' });
  dummies.push({ x: 5, z: -100, label: '100m' });
  dummies.push({ x: 0, z: -150, label: '150m' });
  // cover pieces in lane for hit-registration around cover
  world.box(-6, 0, -40, 3, 1.1, 0.6, 'concrete');
  world.box(6, 0, -60, 0.6, 2.2, 3, 'concrete');

  // ---- Movement / vault course (west, x -18..-66)
  sign(world, 'MOVEMENT COURSE', -30, 3.6, 0.5, 0, 0.7);
  sign(world, 'Space = jump / vault / mantle\nShift (double-tap) = tactical sprint\nC while sprinting = slide · Z = prone', -30, 2.4, 0.5, 0, 0.42, { color: '#e8ecef' });
  const lanes = [
    { x: -20, label: 'Step 0.45m', build: (x) => world.box(x, 0, -10, 3, 0.45, 2, 'concrete') },
    { x: -25, label: 'Vault 0.9m', build: (x) => world.box(x, 0, -10, 3, 0.9, 0.4, 'orange') },
    { x: -30, label: 'Vault 1.2m', build: (x) => world.box(x, 0, -10, 3, 1.2, 0.5, 'orange') },
    { x: -35, label: 'Window vault', build: (x) => world.wall(x - 2, -10, x + 2, -10, 0, 3, 0.3, 'wall', [{ at: 2, w: 1.6, bottom: 1.0, top: 2.2 }]) },
    { x: -40, label: 'Mantle 1.6m', build: (x) => world.box(x, 0, -11, 3, 1.6, 3, 'blue') },
    { x: -45, label: 'Mantle 2.0m', build: (x) => world.box(x, 0, -11, 3, 2.0, 3, 'blue') },
    { x: -50, label: 'Mantle 2.3m (max)', build: (x) => world.box(x, 0, -11, 3, 2.3, 3, 'blue') },
    { x: -55, label: 'Too high 3.0m', build: (x) => world.box(x, 0, -11, 3, 3.0, 3, 'red') },
    { x: -60, label: 'Slide under 1.0m', build: (x) => { world.box(x - 1.4, 0, -12, 0.4, 1.0, 6, 'dark'); world.box(x + 1.4, 0, -12, 0.4, 1.0, 6, 'dark'); world.box(x, 1.0, -12, 3.2, 1.2, 6, 'dark'); } },
  ];
  for (const l of lanes) {
    l.build(l.x);
    sign(world, l.label, l.x, 2.2, -6.5, 0, 0.36, { color: '#ffffff' });
    world.boxMM(l.x - 1.5, 0.001, -6, l.x + 1.5, 0.02, -5.8, 'yellow', { noCollide: true, noShadow: true });
  }
  // tower with stairs and drop-off ledges
  world.stairs(-30, 0, -28, 2, 4, 6, 12, '-x', 'concrete');
  world.boxMM(-44, 0, -31, -36, 4, -25, 'concrete');
  world.boxMM(-44, 4, -31, -43.7, 5, -25, 'dark');
  world.boxMM(-56, 0, -31, -48, 4, -25, 'concrete');   // jump gap 4m (not makeable — test failure)
  world.boxMM(-47, 0, -31, -44, 2.6, -25, 'blue');     // stepped approach
  sign(world, 'Tower · stairs · mantle up from the 2.6m block', -40, 6, -25, 0, 0.4, { color: '#fff' });
  // sloped-ish staircase of crates
  for (let i = 0; i < 4; i++) world.box(-24 - i * 2.2, 0, -40, 2, 0.9 * (i + 1), 2, 'crate');
  sign(world, 'Crate climb (mantle chain)', -28, 4.8, -38.5, 0, 0.36, { color: '#fff' });

  // ---- Explosives yard (east, x 18..66)
  sign(world, 'EXPLOSIVES & GRENADES', 40, 3.6, 0.5, 0, 0.7);
  sign(world, 'E = lethal · Q = tactical · hold to cook\nTry the launchers in Secondary', 40, 2.4, 0.5, 0, 0.42, { color: '#e8ecef' });
  const cx = 40, cz = -30;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    dummies.push({ x: cx + Math.cos(a) * 3.5, z: cz + Math.sin(a) * 3.5, yaw: -a + Math.PI / 2, label: '' });
  }
  dummies.push({ x: cx, z: cz, label: 'Blast centre' });
  world.boxMM(cx - 8, 0.001, cz - 8, cx + 8, 0.02, cz + 8, 'sand', { noCollide: true, noShadow: true });
  // bounce walls + roof for stickies
  world.box(cx - 12, 0, cz - 2, 0.5, 3, 10, 'concrete');
  world.box(cx + 12, 0, cz - 2, 0.5, 3, 10, 'concrete');
  world.box(cx, 0, cz - 14, 10, 3, 0.5, 'concrete');
  // cover test: dummy behind wall should be protected from blast
  world.box(55, 0, -50, 4, 2.2, 0.5, 'concrete');
  dummies.push({ x: 55, z: -51.5, label: 'Behind cover' });
  dummies.push({ x: 55, z: -46, label: 'Exposed' });
  sign(world, 'Blast occlusion test', 55, 3.2, -49.7, 0, 0.36, { color: '#fff' });
  // long-range rocket targets
  container(world, 40, -80, true, 'red');
  container(world, 32, -95, false, 'green');
  dummies.push({ x: 40, z: -77.5, label: 'Rocket target' });

  // ---- CQB room (east, near spawn) for shotguns & knife
  const rx1 = 22, rx2 = 34, rz1 = -64, rz2 = -52;
  world.wall(rx1, rz1, rx2, rz1, 0, 3, 0.3, 'wall', [{ at: 6, w: 1.5, bottom: 0, top: 2.3 }]);
  world.wall(rx1, rz2, rx2, rz2, 0, 3, 0.3, 'wall', [{ at: 6, w: 1.5, bottom: 0, top: 2.3 }]);
  world.wall(rx1, rz1, rx1, rz2, 0, 3, 0.3, 'wall', [{ at: 6, w: 1.6, bottom: 1.0, top: 2.2 }]);
  world.wall(rx2, rz1, rx2, rz2, 0, 3, 0.3, 'wall');
  world.boxMM(rx1 - 0.2, 3, rz1 - 0.2, rx2 + 0.2, 3.3, rz2 + 0.2, 'roof');
  dummies.push({ x: 26, z: -60, label: 'CQB' });
  dummies.push({ x: 30, z: -56, move: { axis: 'z', range: 2.5, speed: 2.2 }, label: 'CQB moving' });
  sign(world, 'CQB ROOM', 28, 3.8, -51.8, 0, 0.5);

  world.addSpawn(0, 0, 0.06, 10, 0);
  world.addSpawn(1, 0, 0.06, 10, 0);
  return { name: 'Firing Range', dummies, sky: 0x9fb4c8, fog: [0x9fb4c8, 80, 320], sun: [40, 80, 30] };
}

// ------------------------------------------------------------------------- Four Square
// Wall along X at `z` from xa to xb, with gaps [{c, w, lo, hi}] given in absolute x (lo > 0 = window sill).
function hwall(world, z, xa, xb, h, t, surf, gaps = []) {
  const x1 = Math.min(xa, xb), x2 = Math.max(xa, xb);
  let cur = x1;
  for (const g of [...gaps].sort((a, b) => a.c - b.c)) {
    const a = g.c - g.w / 2, b = g.c + g.w / 2, lo = g.lo ?? 0, hi = g.hi ?? 2.4;
    if (a > cur) world.boxMM(cur, 0, z - t / 2, a, h, z + t / 2, surf);
    if (lo > 0) world.boxMM(a, 0, z - t / 2, b, lo, z + t / 2, surf);
    if (hi < h) world.box((a + b) / 2, hi, z, b - a, h - hi, t, surf);
    cur = b;
  }
  if (x2 > cur) world.boxMM(cur, 0, z - t / 2, x2, h, z + t / 2, surf);
}
// Wall along Z at `x` from za to zb, gaps in absolute z.
function vwall(world, x, za, zb, h, t, surf, gaps = []) {
  const z1 = Math.min(za, zb), z2 = Math.max(za, zb);
  let cur = z1;
  for (const g of [...gaps].sort((a, b) => a.c - b.c)) {
    const a = g.c - g.w / 2, b = g.c + g.w / 2, lo = g.lo ?? 0, hi = g.hi ?? 2.4;
    if (a > cur) world.boxMM(x - t / 2, 0, cur, x + t / 2, h, a, surf);
    if (lo > 0) world.boxMM(x - t / 2, 0, a, x + t / 2, lo, b, surf);
    if (hi < h) world.box(x, hi, (a + b) / 2, t, h - hi, b - a, surf);
    cur = b;
  }
  if (z2 > cur) world.boxMM(x - t / 2, 0, cur, x + t / 2, h, z2, surf);
}

// Ground slab over a rectangle with rectangular holes cut out (for sunken areas). Top at y = 0.
function groundWithHoles(world, x1, z1, x2, z2, y0, holes, surf) {
  let rects = [[x1, z1, x2, z2]];
  for (const [hx1, hz1, hx2, hz2] of holes) {
    const next = [];
    for (const [a, b, c, d] of rects) {
      if (hx2 <= a || hx1 >= c || hz2 <= b || hz1 >= d) { next.push([a, b, c, d]); continue; }
      if (hz1 > b) next.push([a, b, c, hz1]);
      if (hz2 < d) next.push([a, hz2, c, d]);
      const zb = Math.max(b, hz1), ze = Math.min(d, hz2);
      if (hx1 > a) next.push([a, zb, hx1, ze]);
      if (hx2 < c) next.push([hx2, zb, c, ze]);
    }
    rects = next;
  }
  for (const [a, b, c, d] of rects) world.boxMM(a, y0, b, c, 0, d, surf);
}
// Steps from ground level down into a sunken floor at -depth, starting at (x, z) and running along (dx, dz).
function stepsDown(world, x, z, dx, dz, width, depth = 1.6, steps = 4, run = 0.6) {
  for (let i = 0; i < steps - 1; i++) {
    const top = -depth * (i + 1) / steps, c = run * (i + 0.5);
    world.box(x + dx * c, -depth, z + dz * c, dx ? run : width, top + depth, dz ? run : width, 'concrete');
  }
}

// Stepped earth mound: tiers of h/tiers (keep <= 0.45 m so it can be walked up), shrinking toward the top.
function mound(world, cx, cz, hx, hz, h, tiers, surf = 'dirt') {
  for (let i = 0; i < tiers; i++) {
    const k = 1 - i / tiers;
    world.boxMM(cx - hx * k, h * i / tiers, cz - hz * k, cx + hx * k, h * (i + 1) / tiers, cz + hz * k, surf);
  }
}
// Covered military truck, long axis along z, cab toward +z when dir = 1.
function truck(world, x, z, dir = 1) {
  const z0 = z - dir * 4;
  world.boxMM(x - 1.2, 0, Math.min(z0, z0 + dir * 5.4), x + 1.2, 1.4, Math.max(z0, z0 + dir * 5.4), 'dark');       // chassis + bed
  world.boxMM(x - 1.15, 1.4, Math.min(z0 + dir * 0.2, z0 + dir * 5.2), x + 1.15, 2.9, Math.max(z0 + dir * 0.2, z0 + dir * 5.2), 'canvas'); // canvas cover
  world.boxMM(x - 1.15, 0, Math.min(z0 + dir * 5.6, z0 + dir * 7.6), x + 1.15, 2.4, Math.max(z0 + dir * 5.6, z0 + dir * 7.6), 'green'); // cab
}
// Market stall: counter on the lane side, awning on two posts.
function stall(world, x1, x2, zCounter, zBack, colour) {
  const front = zCounter, dz = Math.sign(zBack - zCounter);
  world.boxMM(x1, 0, Math.min(front, front + dz * 0.8), x2, 1.0, Math.max(front, front + dz * 0.8), 'crate');
  world.box(x1 + 0.1, 0, front - dz * 0.6, 0.15, 2.4, 0.15, 'dark');
  world.box(x2 - 0.1, 0, front - dz * 0.6, 0.15, 2.4, 0.15, 'dark');
  world.boxMM(x1 - 0.2, 2.4, Math.min(front - dz * 0.8, zBack), x2 + 0.2, 2.55, Math.max(front - dz * 0.8, zBack), colour);
}
// Burnt-out car, long axis along x.
function wreck(world, x, z) {
  world.boxMM(x - 2.1, 0, z - 0.9, x + 2.1, 1.0, z + 0.9, 'dark');
  world.boxMM(x - 1.0, 1.0, z - 0.8, x + 0.9, 1.5, z + 0.8, 'dark');
}

// ------------------------------------------------------------------------- Four Square (LAN TDM)
// Three-lane layout, mirrored across x = 0 so both teams get the same map. Team 0 spawns west, team 1 east.
//
//   z -50  +-------+------------------------------------------------------------+
//          | spawn | LONG: gate choke, uphill to a raised centre plateau + platform |
//   z -30  | yard  | HOUSE (2 floors) | alley | VENT (crouch duct climbing to Long)  |
//   z -12  |       | MID: door + window choke, courtyard, central monument         |
//   z  13  |       | TUNNELS (sunken lower hall) | alley | TOWER (2 floors, centre) |
//   z  28  |       | YARD: catwalk above, gatehouse choke, containers              |
//   z  50  +-------+------------------------------------------------------------+
//
// Heights (ground = 0): Long climbs to a 1.2 m plateau with a 2.4 m platform on it; the Vent rises from Mid (0)
// up to the plateau; the Tunnels hall is sunk 1.6 m below ground; a 2.6 m catwalk runs along the north edge of
// the Yard and links to the container tops; the House and Tower upper floors are at 3.2 m.
// Long favours rifles and marksman rifles, Mid is the contested middle, Tunnels and the Yard are close quarters.
export function buildFourSquare(world) {
  world.clear();
  const H = 50;
  world.bounds = { minX: -H, maxX: H, minZ: -H, maxZ: H };
  // ground, with the sunken Tunnels halls cut out
  const tunnelHoles = [[-37.8, 14.2, -14.2, 26.8], [14.2, 14.2, 37.8, 26.8]];
  groundWithHoles(world, -H - 2, -H - 2, H + 2, H + 2, -3, tunnelHoles, 'grass');
  for (const [a, b, c, d] of tunnelHoles) {
    world.boxMM(a, -3, b, c, -1.6, d, 'concrete');                       // lower floor
    world.boxMM(a, -1.6, b, c, 0, b + 0.1, 'sand');                      // lining
    world.boxMM(a, -1.6, d - 0.1, c, 0, d, 'sand');
    world.boxMM(a, -1.6, b, a + 0.1, 0, d, 'sand');
    world.boxMM(c - 0.1, -1.6, b, c, 0, d, 'sand');
  }
  // perimeter
  world.boxMM(-H - 1, 0, -H - 1, H + 1, 7, -H, 'concrete');
  world.boxMM(-H - 1, 0, H, H + 1, 7, H + 1, 'concrete');
  world.boxMM(-H - 1, 0, -H, -H, 7, H, 'concrete');
  world.boxMM(H, 0, -H, H + 1, 7, H, 'concrete');
  // lane ground (decals) so each lane reads differently
  const deco = { noCollide: true, noShadow: true };
  world.boxMM(-40, 0, -H, 40, 0.03, -30, 'sand', deco);
  world.boxMM(-40, 0, -12, 40, 0.03, 12, 'dark', deco);
  world.boxMM(-40, 0, 28, 40, 0.03, H, 'concrete', deco);

  for (const sx of [-1, 1]) {
    const X = (v) => sx * v;
    const lo = (a, b) => Math.min(X(a), X(b)), hi = (a, b) => Math.max(X(a), X(b));
    const mine = sx < 0 ? 'blue' : 'red';
    const faceIn = sx < 0 ? Math.PI / 2 : -Math.PI / 2;   // sign facing toward the centre

    // ------------------------------------------------ spawn yard (|x| 40..50)
    world.box(X(44), 0, -6, 0.6, 1.2, 4, 'concrete');
    world.box(X(44), 0, 6, 0.6, 1.2, 4, 'concrete');
    world.box(X(42.5), 0, 0, 1.4, 1.4, 1.4, 'crate');
    world.box(X(46), 0, -24, 4, 2.2, 0.6, 'concrete');
    world.box(X(46), 0, 23, 4, 2.2, 0.6, 'concrete');
    // MOTOR POOL: a covered truck and a sandbagged earth mound (1.2 m) in the spawn yard
    truck(world, X(44.8), 13, -1);
    mound(world, X(43.5), -13, 2.8, 2.8, 1.2, 3);
    world.box(X(43.5), 1.2, -14.4, 2.2, 0.6, 0.45, 'sandbag');
    world.box(X(42.3), 1.2, -13, 0.45, 0.6, 2.2, 'sandbag');
    // walls across the lane mouths so nothing sees straight into spawn from LONG / YARD
    world.box(X(45), 0, -36, 6, 3, 0.8, mine);
    world.box(X(45), 0, 36, 6, 3, 0.8, mine);

    // ------------------------------------------------ LONG (north lane, z -50..-30)
    // gate: wall across the lane with one door
    vwall(world, X(30), -H, -30, 4.5, 0.6, 'sand', [{ c: -40, w: 3.2, hi: 3.2 }]);
    world.box(X(33), 0, -43.5, 1.4, 1.4, 1.4, 'crate');
    world.box(X(33), 0, -36.5, 1.4, 2.4, 1.4, 'crate');
    world.box(X(36), 0, -46.5, 4, 1.1, 0.5, 'concrete');
    // between the gate and the centre: a car, crates, a low wall
    world.box(X(20), 0, -33.5, 4.4, 1.4, 2, 'red');
    world.box(X(20), 1.4, -33.5, 2.4, 0.6, 1.8, 'dark');
    // RIDGE: terraced earth berm along the north wall, climbing 0.4 / 0.8 / 1.2 m up to the plateau (a flank onto it)
    world.boxMM(lo(27, 12), 0, -H, hi(27, 12), 0.4, -45.2, 'dirt');
    world.boxMM(lo(24, 12), 0.4, -H, hi(24, 12), 0.8, -46.4, 'dirt');
    world.boxMM(lo(21, 12), 0.8, -H, hi(21, 12), 1.2, -47.6, 'dirt');
    world.box(X(17.5), 1.2, -49, 1.4, 1.2, 1.4, 'crate');
    world.box(X(25.5), 0.4, -47.5, 0.45, 0.6, 2.2, 'sandbag');
    sign(world, 'RIDGE', X(20), 2.6, -49.9, 0, 0.45);
    // up onto the centre plateau (1.2 m): steps in the middle, a climbable ledge everywhere else
    world.stairs(X(14.4), 0, -40, 6, 1.2, 2.4, 3, sx < 0 ? '+x' : '-x');
    world.box(X(9), 1.2, -35, 0.5, 1.1, 4, 'concrete');
    // stairs from the plateau up onto the platform (2.4 m)
    world.stairs(X(6.4), 1.2, -41, 4, 1.2, 2.4, 3, sx < 0 ? '+x' : '-x');

    // ------------------------------------------------ north block (z -30..-13)
    // HOUSE: two floors; doors to spawn, LONG, MID and the alley; upper windows overlook LONG and MID
    building(world, lo(38, 24), -30, hi(38, 24), -13, { surface: mine });
    sign(world, 'HOUSE', X(31), 2.75, -30.2, 0, 0.45);
    // alley (|x| 20..24) between the house and the vent block, with a box to vault
    world.box(X(22), 0, -21.5, 3.6, 1.0, 1.0, 'crate');
    // vent block (|x| 0.8..20) - solid; the crouch duct runs down the middle (built below)
    world.boxMM(lo(20, 0.8), 0, -29, hi(20, 0.8), 5, -14, 'concrete');

    // ------------------------------------------------ MID (z -12..12)
    // door + window choke across the lane (the alley exits on the spawn side of it)
    vwall(world, X(18), -14, 13.8, 4.2, 0.6, 'wall', [{ c: -3, w: 3.2, hi: 3.0 }, { c: 6.5, w: 2.0, lo: 1.0, hi: 2.2 }]);
    sign(world, 'MID', X(18) - sx * 0.35, 3.5, -3, faceIn, 0.5);
    world.box(X(25), 0, 2, 1.4, 1.4, 1.4, 'crate');
    world.box(X(32), 0, -8, 3, 1.1, 0.6, 'yellow');
    world.box(X(33), 0, 8, 3, 1.1, 0.6, 'yellow');
    // courtyard cover
    world.box(X(12), 0, -8.5, 0.5, 1.1, 4, 'concrete');
    world.box(X(13), 0, 9.6, 1.4, 1.4, 1.4, 'crate');
    world.box(X(13), 0, 8.2, 1.4, 1.4, 1.4, 'crate');
    world.box(X(14), 0, 1.5, 0.6, 1.1, 3, 'yellow');
    // MARKET: stalls along both edges of the courtyard and a burnt-out car
    stall(world, lo(11, 7), hi(11, 7), -12.1, -14, 'orange');
    stall(world, lo(11, 7), hi(11, 7), 12.1, 13.8, 'yellow');
    wreck(world, X(7), 4);
    sign(world, 'MARKET', X(9), 3.1, -13.95, 0, 0.45);
    // baffles just inside the mid door and window (spawn side): you walk round them, and they stop anyone in the
    // middle seeing diagonally through the opening into the spawn yard
    world.boxMM(lo(21, 21.8), 0, -6.5, hi(21, 21.8), 3.0, 1.5, 'concrete');
    world.boxMM(lo(21, 21.8), 0, 3.2, hi(21, 21.8), 3.0, 10, 'concrete');
    // rubble heap on the spawn side of the choke
    mound(world, X(25.5), -9.5, 2.0, 1.8, 0.8, 2, 'rubble');

    // ------------------------------------------------ south block (z 13..28)
    // TUNNELS: one-storey hall with a zig-zag inside (enter from MID near spawn, leave to the YARD near centre)
    {
      const xa = lo(38, 14), xb = hi(38, 14), th = 2.8, t = 0.4;
      hwall(world, 14, xa, xb, th, t, 'sand', [{ c: X(34), w: 1.8 }]);                         // to MID
      hwall(world, 27, xa, xb, th, t, 'sand', [{ c: X(30), w: 1.8 }, { c: X(18), w: 1.8 }]);   // to YARD
      vwall(world, X(38), 14, 27, th, t, 'sand', [{ c: 17.5, w: 1.6 }]);                       // to spawn
      vwall(world, X(14), 14, 27, th, t, 'sand', [{ c: 24, w: 1.6 }]);                         // to the alley
      // the hall floor is sunk 1.6 m: steps down inside every door
      stepsDown(world, X(34), 14.2, 0, 1, 2.0);
      stepsDown(world, X(37.8), 17.5, -sx, 0, 1.8);
      stepsDown(world, X(30), 26.8, 0, -1, 2.0);
      stepsDown(world, X(18), 26.8, 0, -1, 2.0);
      stepsDown(world, X(14.2), 24, sx, 0, 1.8);
      // inner wall splitting the hall, open at the centre end -> S-shaped route
      world.boxMM(lo(37.8, 19), -1.6, 20.35, hi(37.8, 19), th, 20.65, 'dark');
      world.boxMM(xa - 0.2, th, 13.6, xb + 0.2, th + 0.3, 27.4, 'roof');
      world.box(X(26), -1.6, 17.6, 1.4, 1.4, 1.4, 'crate');
      world.box(X(23), -1.6, 23.6, 1.2, 1.2, 2.6, 'crate');
      world.box(X(33), -1.6, 23, 1.4, 1.4, 1.4, 'crate');
      sign(world, 'TUNNELS', X(34), 2.75, 13.75, Math.PI, 0.45);
    }

    // ------------------------------------------------ YARD (south lane, z 28..50)
    // gatehouse choke: a door by the perimeter and a vaultable window by the tunnels
    vwall(world, X(28), 27.2, H, 4.2, 0.6, 'wall', [{ c: 44.5, w: 3.0, hi: 3.0 }, { c: 33, w: 2.0, lo: 1.0, hi: 2.2 }]);
    sign(world, 'YARD', X(28) - sx * 0.35, 3.5, 44.5, faceIn, 0.5);
    world.box(X(31), 0, 41, 1.4, 1.4, 1.4, 'crate');
    world.box(X(36), 0, 31, 4, 1.1, 0.5, 'concrete');
    // containers
    container(world, X(16), 32.1, true, 'green');            // top level with the catwalk
    // stairs up to the catwalk (2.6 m) by the gatehouse
    world.stairs(X(27.7), 0, 29.9, 2.0, 2.6, 3.7, 7, sx < 0 ? '+x' : '-x');
    // CONSTRUCTION: two-level scaffold (decks at 1.6 m and 3.2 m) where a container used to be
    world.boxMM(lo(15, 9), 1.45, 44, hi(15, 9), 1.6, 49.5, 'dark');
    for (const [px, pz] of [[9.1, 44.1], [14.9, 44.1], [9.1, 49.4], [14.9, 49.4]]) world.box(X(px), 0, pz, 0.2, 1.45, 0.2, 'dark');
    world.stairs(X(5.8), 0, 44.9, 1.8, 1.6, 3.2, 4, sx < 0 ? '-x' : '+x');
    world.boxMM(lo(15, 12), 3.05, 46.5, hi(15, 12), 3.2, 49.5, 'dark');
    for (const [px, pz] of [[12.1, 46.6], [14.9, 46.6], [12.1, 49.4], [14.9, 49.4]]) world.box(X(px), 1.6, pz, 0.2, 1.45, 0.2, 'dark');
    world.stairs(X(13.5), 1.6, 44.4, 1.6, 1.6, 2.0, 4, '+z');
    world.box(X(14.7), 3.2, 48, 0.45, 0.6, 2.6, 'sandbag');
    sign(world, 'CONSTRUCTION', X(12), 4.2, 49.9, Math.PI, 0.4);
    // spoil heap by the gatehouse
    mound(world, X(21), 47.6, 2.6, 2.2, 0.9, 2, 'dirt');
    container(world, X(21), 39, false, 'orange');
    world.box(X(9), 0, 37, 1.4, 1.4, 1.4, 'crate');
    world.box(X(5), 0, 31, 1.4, 1.4, 1.4, 'crate');
    // crate step up onto the centre container (high ground)
    world.box(X(2.1), 0, 42.5, 1.4, 1.3, 1.4, 'crate');
  }

  // ---- centre pieces (on the mirror line)
  // VENT: crouch-only duct through the north block; climbs from MID (ground) up to the LONG plateau (1.2 m)
  world.stairs(0, 0, -19, 1.6, 1.2, 3, 3, '-z');
  world.boxMM(-0.8, 0, -29, 0.8, 1.2, -22, 'concrete');
  world.boxMM(-0.8, 1.3, -17.5, 0.8, 5, -14, 'concrete');            // 1.3 m ceiling at the MID end
  world.boxMM(-0.8, 2.5, -29, 0.8, 5, -17.5, 'concrete');            // ceiling follows the rising floor
  sign(world, 'VENT', 0, 2.0, -13.9, Math.PI, 0.45);
  sign(world, 'VENT', 0, 3.2, -29.1, 0, 0.45);
  // LONG: raised centre plateau (1.2 m) with a platform (2.4 m) and waist-high cover on top
  world.boxMM(-12, 0, -H, 12, 1.2, -29, 'sand');
  world.boxMM(-4, 1.2, -43, 4, 2.4, -39, 'concrete');
  world.box(0, 2.4, -42.6, 3, 1.0, 0.5, 'concrete');
  sign(world, 'LONG', 0, 3.8, -30.6, 0, 0.6);
  // MID: central monument splits the lane and breaks the door-to-door and window-to-window sightlines
  world.boxMM(-2, 0, -6, 2, 3.2, 8, 'concrete');
  world.boxMM(-2.6, 0, -6.6, 2.6, 0.6, 8.6, 'concrete');
  // TOWER: two floors in the centre of the south block; doors to MID, YARD and both alleys
  building(world, -10, 14, 10, 27, { surface: 'concrete' });
  sign(world, 'TOWER', 0, 2.75, 13.75, Math.PI, 0.45);
  // YARD: centre container (climb from the crates on either side)
  container(world, 0, 41, false, 'blue');
  // YARD catwalk: 2.6 m walkway along the north edge of the yard; railing on the yard side with gaps onto the
  // side containers; posts underneath
  world.boxMM(-24, 2.4, 28.9, 24, 2.6, 30.9, 'dark');
  for (const [a, b] of [[-24, -19], [-13, 13], [19, 24]]) world.boxMM(a, 2.6, 30.8, b, 3.6, 30.9, 'dark');
  for (const x of [-21, -8, 8, 21]) world.box(x, 0, 29.9, 0.3, 2.4, 0.3, 'dark');

  const teamOf = (sx) => (sx < 0 ? 0 : 1);
  for (const sx of [-1, 1]) {
    const yaw = sx < 0 ? -Math.PI / 2 : Math.PI / 2;
    for (const z of [-20, -14, -9, -3, 3, 9, 14, 19]) world.addSpawn(teamOf(sx), sx * 47.5, 0.05, z, yaw);
  }
  // Lane routes for the AI, written for the west team (from its spawn toward the enemy); the east team mirrors x.
  // Each bot commits to one per life so fights spread over the whole map instead of all piling into MID.
  const lanes = [
    { name: 'long', w: 0.28, pts: [[-36, -40], [-22, -42], [0, -46], [22, -40]] },
    { name: 'mid-north', w: 0.16, pts: [[-30, -3], [-10, -9], [10, -9]] },
    { name: 'mid-south', w: 0.14, pts: [[-30, 6], [-10, 10], [10, 10]] },
    { name: 'tunnels', w: 0.16, pts: [[-34, 12], [-34, 17], [-16, 18], [-18, 24], [-18, 31], [0, 34], [20, 36]] },
    { name: 'yard', w: 0.2, pts: [[-34, 44.5], [-20, 44], [-5, 37], [20, 36]] },
    { name: 'alley-flank', w: 0.06, pts: [[-22, -12], [-22, -28], [-10, -36], [0, -32], [10, -36], [22, -40]] },
    { name: 'vent', w: 0.05, pts: [[-17, -3], [0, -12], [0, -24, 1.2], [0, -34, 1.2], [22, -40]] },
    // perches: go up and hold an angle for a while ([x, z, y]; face = where to look)
    { name: 'house-window', w: 0.06, pts: [[-36, -8], [-31, -26, 3.2]], hold: 15, face: [0, -40] },
    { name: 'long-platform', w: 0.05, pts: [[-36, -40], [-18, -41, 1.2], [-2, -41, 2.4]], hold: 12, face: [30, -40] },
    { name: 'tower-upstairs', w: 0.05, pts: [[-12, 10], [3, 24, 3.2]], hold: 15, face: [0, 40] },
    { name: 'catwalk', w: 0.07, pts: [[-34, 44.5], [-22, 29.9, 2.6], [-6, 29.9, 2.6]], hold: 10, face: [10, 42] },
    { name: 'construction', w: 0.05, pts: [[-34, 44.5], [-20, 43], [-7, 45], [-13.5, 48, 3.2]], hold: 12, face: [10, 38] },
    { name: 'ridge', w: 0.05, pts: [[-36, -40], [-25, -48, 0.4], [-16, -48.5, 1.2]], hold: 10, face: [30, -40] },
  ];
  return { name: 'Four Square', dummies: [], lanes, sky: 0xa9bccf, fog: [0xa9bccf, 70, 260], sun: [-50, 90, 35] };
}

import { buildKestrel } from './map_kestrel.js';
import { buildHarrow } from './map_harrow.js';
import { buildKiln } from './map_kiln.js';
import { buildMarrow } from './map_marrow.js';
import { buildDocks } from './map_docks.js';
import { buildSirocco } from './map_sirocco.js';
import { buildFrost } from './map_frost.js';
import { buildRuins } from './map_ruins.js';
import { buildOffices } from './map_offices.js';
import { buildTrench } from './map_trench.js';
import { buildHollow } from './map_hollow.js';
import { buildCrossing } from './map_crossing.js';
export const MAPS = { range: buildRange, foursquare: buildFourSquare, kestrel: buildKestrel, harrow: buildHarrow, kiln: buildKiln, marrow: buildMarrow, docks: buildDocks, sirocco: buildSirocco, frost: buildFrost, ruins: buildRuins, offices: buildOffices, trench: buildTrench, hollow: buildHollow, crossing: buildCrossing };
export { THREE };
