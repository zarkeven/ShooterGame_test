// Building blocks for box-built maps, with the rotational symmetry built in.
//
//   for (const s of [1, -1]) { const k = kit(world, s); k.house(...); k.container(...); k.spawn(0, x, z, yaw); }
//
// Describe one side (s = 1, team 0); s = -1 places the same thing at (-x, -z), turned 180°, for team 1.
// Things on the centre line (symmetric by themselves) go outside the loop. All sizes are metres; y = 0 is the ground.
import * as THREE from './three.js';
import { makeSign } from './models.js';
import { lamp } from './terrain.js';
import { carModel, tankModel, carAt } from './vehicles.js';

export function ground(world, W, D, surf = 'concrete') { world.boxMM(-W - 2, -1, -D - 2, W + 2, 0, D + 2, surf); }

// solid walls around the play area (invisible: true for maps whose edge is drawn by something else)
export function perimeter(world, W, D, h = 6, surf = 'wall', opts = {}) {
  world.boxMM(-W - 1, 0, -D - 1, W + 1, h, -D, surf, opts);
  world.boxMM(-W - 1, 0, D, W + 1, h, D + 1, surf, opts);
  world.boxMM(-W - 1, 0, -D, -W, h, D, surf, opts);
  world.boxMM(W, 0, -D, W + 1, h, D, surf, opts);
}

export function sign(world, text, x, y, z, ry = 0, h = 0.5) {
  const s = makeSign(text, h); s.position.set(x, y, z); s.rotation.y = ry; world.group.add(s);
}

// flat water surface (visual only; keep players out with walls)
export function water(world, x1, z1, x2, z2, y = -0.8, color = 0x23465a) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(x2 - x1), Math.abs(z2 - z1)),
    new THREE.MeshStandardMaterial({ color, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.88 }));
  m.rotation.x = -Math.PI / 2; m.position.set((x1 + x2) / 2, y, (z1 + z2) / 2); m.receiveShadow = true;
  world.group.add(m);
}

export function kit(world, s) {
  const X = (x) => s * x, Z = (z) => s * z;
  const box = (x, y, z, w, h, d, surf, opts) => world.box(X(x), y, Z(z), w, h, d, surf, opts);
  const boxMM = (x1, y1, z1, x2, y2, z2, surf, opts) => world.boxMM(X(x1), y1, Z(z1), X(x2), y2, Z(z2), surf, opts);
  const rect = (x1, z1, x2, z2) => (s > 0 ? [x1, z1, x2, z2] : [-x2, -z2, -x1, -z1]);
  const flip = { '+x': '-x', '-x': '+x', '+z': '-z', '-z': '+z' };
  const dir = (d) => (s > 0 ? d : flip[d]);
  // Boxes written for s = 1 inside the rect a..c x b..d (flipZ: mirrored across it, so "south" becomes "north"),
  // turned half round it for s = -1 like the rest of house().
  const local = (a, b, c, d, flipZ = false) => (x1, y1, z1, x2, y2, z2, surface, opts) => {
    if (flipZ) [z1, z2] = [b + d - z2, b + d - z1];
    return s > 0 ? world.boxMM(x1, y1, z1, x2, y2, z2, surface, opts)
      : world.boxMM(a + c - x2, y1, b + d - z2, a + c - x1, y2, b + d - z1, surface, opts);
  };
  let roofHole = null, keepOut = [];
  // world xz rect [x0, z0, x1, z1] from a rect in the same local frame as local() (interior walls keep out of it)
  const keep = (a, b, c, d, flipZ = false) => (x1, z1, x2, z2) => {
    if (flipZ) [z1, z2] = [b + d - z2, b + d - z1];
    keepOut.push(s > 0 ? [x1, z1, x2, z2] : [a + c - x2, b + d - z2, a + c - x1, b + d - z1]);
  };
  // A switchback stairwell along a long wall (floors >= 3, roof access, or where the old single flight would block a
  // door). It goes by the "south" wall (s = 1) unless that has a door and the north one doesn't; with doors in both it
  // stands 1.2 m in from the south wall, leaving a corridor from the door. Odd flights climb +x in the lane by the
  // wall, even flights -x in the lane beside it, with a landing at each end and a wall between the lanes from the first
  // floor up. Each floor's slab has a hole over the flight arriving at it (railed where you could walk into it), and
  // the flight leaving it stands on the slab, so the way up is never under a ceiling. withRoof: one more flight up
  // through a hatch in the roof (house() builds the roof round roofHole, in the same local frame).
  function stairwell(a, b, c, d, t, fh, floors, withRoof, doorS, doorN) {
    const flipZ = doorS && !doorN, gap = doorS && doorN ? 1.2 : 0;
    const R = local(a, b, c, d, flipZ), sw = 1.5, x0 = a + t, xe = c - t, wallZ = b + t, zw = wallZ + gap;
    // landings roomy enough for the bots' 0.75 m path grid; narrow buildings shorten them (down to 1 m) before the
    // flights, so the treads stay deep enough to walk
    const land = Math.max(1.0, Math.min(1.4, (xe - x0 - 3.6) / 2)), run = Math.min(5.2, xe - x0 - 2 * land), h0 = x0 + land, h1 = h0 + run;
    const lane = [[zw, zw + sw], [zw + sw + 0.2, zw + 2 * sw + 0.2]];   // by the wall, then the inner lane
    const flight = (k, y, rise, steps) => {     // flight k (1-based) climbs from floor k-1
      const odd = k % 2 === 1, [z0, z1] = lane[odd ? 0 : 1];
      let zc = (z0 + z1) / 2;
      if (flipZ) zc = b + d - zc;
      if (s > 0) world.stairs(odd ? h0 : h1, y, zc, sw, rise, run, steps, odd ? '+x' : '-x', 'concrete');
      else world.stairs(a + c - (odd ? h0 : h1), y, b + d - zc, sw, rise, run, steps, odd ? '-x' : '+x', 'concrete');
    };
    // the hole a floor needs over flight k: the lane plus the divider beside it
    const hole = (k) => (k % 2 === 1 ? [zw, lane[1][0]] : [lane[0][1], lane[1][1]]);
    const railH = 1.0, top = withRoof ? floors * fh + 0.3 : (floors - 1) * fh;
    // interior walls stay out of the whole stairwell band (flights, landings, the corridor by the wall)
    keep(a, b, c, d, flipZ)(x0, wallZ, xe, lane[1][1] + 0.1);
    for (let k = 1; k < floors; k++) flight(k, (k - 1) * fh, fh, 12);
    if (withRoof) flight(floors, (floors - 1) * fh, fh + 0.3, 13);
    // wall between the lanes from the first floor's slab up (on the ground you can step onto the first flight from the side)
    R(h0, fh - 0.25, lane[0][1], h1, top + railH, lane[1][0], 'concrete');
    for (let f = 1; f < floors; f++) {
      const y = f * fh, [z0, z1] = hole(f);
      R(x0, y - 0.25, wallZ, h0, y, d - t, 'floor');
      R(h1, y - 0.25, wallZ, xe, y, d - t, 'floor');
      if (z0 > wallZ) R(h0, y - 0.25, wallZ, h1, y, z0, 'floor');
      R(h0, y - 0.25, z1, h1, y, d - t, 'floor');
      railsFor(R, f, y, h0, h1, z0, z1, railH, gap > 0);
    }
    if (withRoof) roofHole = { R, hole: [h0, h1, ...hole(floors)], gap: gap > 0 };
  }
  // rails round the hole for flight k on the floor at y: across its low end (the end the flight starts from, where
  // the landing above is a dead end), along the inner lane's open side, and along the wall side if there's a corridor
  function railsFor(R, k, y, h0, h1, z0, z1, railH, corridor) {
    const odd = k % 2 === 1;
    if (odd) R(h0 - 0.08, y, z0, h0, y + railH, z1, 'dark');
    else R(h1, y, z0, h1 + 0.08, y + railH, z1, 'dark');
    if (!odd) R(h0, y, z1, h1, y + railH, z1 + 0.08, 'dark');
    else if (corridor) R(h0, y, z0 - 0.08, h1, y + railH, z0, 'dark');
  }
  // Interior walls (level editor designs): inner(f) -> [{x1, z1, x2, z2, ops: [{m, w, b, t}]}] in world coordinates
  // (m: an opening's middle as a world coordinate along the wall). Each runs along one axis, is clamped to the
  // inside of the outer walls and is cut where it would cross the stairs (keepOut); a piece keeps the openings that
  // fit in it whole, and pieces under 0.3 m go.
  const IW_T = 0.15;
  // openings that overlap one already kept are left out (doors first): world.wall cuts them out one after another, so
  // two over each other would make a broken wall (level editor designs from old saves, codes or a shrunk building)
  const apart = (ops) => {
    const kept = [];
    for (const q of [...ops.filter((o) => !o.bottom), ...ops.filter((o) => o.bottom)]) {
      if (!kept.some((k) => Math.abs(k.at - q.at) < (k.w + q.w) / 2 - 1e-3)) kept.push(q);
    }
    return kept;
  };
  function innerWalls(a, b, c, d, t, floors, fh, surf, inner) {
    const lo = [a + t, b + t], hi = [c - t, d - t];
    for (let f = 0; f < floors; f++) {
      for (const q of inner(f) || []) {
        const alongX = Math.abs(q.x2 - q.x1) >= Math.abs(q.z2 - q.z1), u = alongX ? 0 : 1, v = 1 - u;
        const P = [[q.x1, q.z1], [q.x2, q.z2]];
        const cv = Math.max(lo[v] + IW_T / 2, Math.min(hi[v] - IW_T / 2, P[0][v]));
        let s0 = Math.max(lo[u], Math.min(P[0][u], P[1][u])), s1 = Math.min(hi[u], Math.max(P[0][u], P[1][u]));
        // ends within 0.25 m of an outer wall meet it
        if (s0 - lo[u] < 0.25) s0 = lo[u];
        if (hi[u] - s1 < 0.25) s1 = hi[u];
        let pieces = [[s0, s1]];
        for (const r of keepOut) {
          const [ru0, ru1, rv0, rv1] = u === 0 ? [r[0], r[2], r[1], r[3]] : [r[1], r[3], r[0], r[2]];
          if (cv + IW_T / 2 <= rv0 || cv - IW_T / 2 >= rv1) continue;
          pieces = pieces.flatMap(([p0, p1]) => (ru1 <= p0 || ru0 >= p1 ? [[p0, p1]] : [[p0, ru0], [ru1, p1]]));
        }
        for (const [p0, p1] of pieces) {
          if (p1 - p0 < 0.3) continue;
          const ops = (q.ops || []).filter((o) => o.m - o.w / 2 >= p0 + 0.05 && o.m + o.w / 2 <= p1 - 0.05)
            .map((o) => ({ at: o.m - p0, w: o.w, bottom: o.b, top: Math.min(o.t, fh - 0.05) }));
          const kept = apart(ops);
          if (alongX) world.wall(p0, cv, p1, cv, f * fh, fh, IW_T, surf, kept);
          else world.wall(cv, p0, cv, p1, f * fh, fh, IW_T, surf, kept);
        }
      }
    }
  }
  const k = {
    s, X, Z, box, boxMM, rect, dir,
    // team 0 on the s = 1 side becomes team 1 on the other; 'any' stays shared. yaw: facing for s = 1.
    spawn(team, x, z, yaw, y = 0.05) { world.addSpawn(team === 'any' ? 'any' : s > 0 ? team : 1 - team, X(x), y, Z(z), s > 0 ? yaw : yaw + Math.PI); },
    container(x, z, alongX, color = 'blue', y = 0) { if (alongX) box(x, y, z, 6, 2.6, 2.4, color); else box(x, y, z, 2.4, 2.6, 6, color); },
    crate(x, z, stack = 1, size = 1.2) { for (let i = 0; i < stack; i++) box(x, i * size, z, size, size, size, 'crate'); },
    sandbags(x, z, len = 2.6, alongX = true) { box(x, 0, z, alongX ? len : 0.6, 1.0, alongX ? 0.6 : len, 'sandbag'); },
    barrier(x, z, len = 3, alongX = true) { box(x, 0, z, alongX ? len : 0.5, 1.1, alongX ? 0.5 : len, 'concrete'); },
    // a parked / wrecked car: body + cabin (~1.95 m tall, good waist-to-head cover). Drawn by a car model from
    // vehicles.js (model: a CAR_MODELS name; none = picked by where it stands); the collision is the same for all.
    car(x, z, alongX = true, color = 'red', model = null) {
      world.beginBuilding({ id: `car@${X(x).toFixed(2)},${Z(z).toFixed(2)}`, model: carModel, vehicle: { kind: model || carAt(X(x), Z(z)), paint: color, alongX, dir: s } });
      const [w, d] = alongX ? [4.2, 1.8] : [1.8, 4.2];
      box(x, 0.3, z, w, 0.75, d, color);
      box(x, 0, z, alongX ? 3.4 : 1.6, 0.3, alongX ? 1.6 : 3.4, 'dark');
      const cx = alongX ? x - 0.3 : x, cz = alongX ? z : z - 0.3;
      box(cx, 1.05, cz, alongX ? 2.2 : 1.6, 0.6, alongX ? 1.6 : 2.2, 'dark');
      world.endBuilding();
    },
    // a tank (front towards +x / +z for s = 1): hull 6.6 x 3.3 x 1.25, turret to 2 m, a barrel reaching 5.1 m out front
    tank(x, z, alongX = true, color = 'green') {
      world.beginBuilding({ id: `tank@${X(x).toFixed(2)},${Z(z).toFixed(2)}`, model: tankModel, vehicle: { kind: 'tank', paint: color, alongX, dir: s } });
      const L = (a, b) => (alongX ? [a, b] : [b, a]);            // along / across -> x / z sizes
      const at = (along, across = 0) => (alongX ? [x + along, z + across] : [x + across, z + along]);
      { const [w, d] = L(6.6, 3.3); box(x, 0, z, w, 1.25, d, color); }
      { const [w, d] = L(3.0, 2.5), [px, pz] = at(-0.4); box(px, 1.25, pz, w, 0.75, d, color); }
      { const [w, d] = L(4.0, 0.18), [px, pz] = at(3.1); box(px, 1.5, pz, w, 0.18, d, color); }
      world.endBuilding();
    },
    lampPost(x, z, h = 4) {
      box(x, 0, z, 0.15, h, 0.15, 'dark');
      lamp(world, X(x), h - 0.2, Z(z), 6);
    },
    // A building: walls with doors (ground floor, sides in `doors`: n/s/e/w for s = 1) and windows, floors of 3.2 m
    // (any number; the editor allows 1-10), interior stairs up every floor, a flat roof. roof: true adds a parapet and
    // carries the stairs on up through a hatch in the roof (no outside stairs).
    // Drawn by a building model (buildings.js): o.model (a MODELS key, default 'townhouse'), o.style (overrides),
    // o.id (the map's name for it; '.a' / '.b' is added for the two sides). Collision is the same whatever the model.
    // Level editor designs: o.fh (floor height) and o.openings(worldSide, floor) -> [{p, w, b, t}] in place of the usual
    // doors and windows (p: 0..1 along the side from the left as seen from outside; see level.js sanitizeDesign).
    house(x1, z1, x2, z2, o = {}) {
      roofHole = null; keepOut = [];
      const [a, b, c, d] = rect(x1, z1, x2, z2);
      const floors = o.floors ?? 1, surf = o.surface ?? 'wall', t = 0.3, fh = o.fh ?? 3.2, w = c - a, dd = d - b;
      world.beginBuilding({ id: (o.id ?? 'house') + (s > 0 ? '.a' : '.b'), model: o.model ?? 'townhouse', style: o.style, roofAccess: !!o.roof, rot: s > 0 ? 0 : Math.PI, surface: surf });
      const sides = o.doors ?? 'nsew';
      // which world side each of n/s/e/w (as described for s = 1) ends up on
      const has = (side) => sides.includes(s > 0 ? side : { n: 's', s: 'n', e: 'w', w: 'e' }[side]);
      const door = (len) => ({ at: len / 2, w: 1.8, bottom: 0, top: 2.3 });
      const win = (len, f) => ({ at: len * f, w: 1.4, bottom: 1.0, top: 2.1 });
      for (let f = 0; f < floors; f++) {
        const y = f * fh;
        if (o.openings) {
          // custom: p runs left to right seen from outside (south wall: +x is on the viewer's left, and so on round)
          const ops = (side, len, atOf) => apart(o.openings(side, f).filter((q) => q.w < len - 0.1).map((q) => ({ at: Math.max(q.w / 2 + 0.05, Math.min(len - q.w / 2 - 0.05, atOf(q.p))), w: q.w, bottom: q.b, top: q.t })));
          world.wall(a, b + t / 2, c, b + t / 2, y, fh, t, surf, ops('s', w, (p) => w * (1 - p)));
          world.wall(a, d - t / 2, c, d - t / 2, y, fh, t, surf, ops('n', w, (p) => w * p));
          world.wall(a + t / 2, b + t, a + t / 2, d - t, y, fh, t, surf, ops('w', dd - 2 * t, (p) => dd * p - t));
          world.wall(c - t / 2, b + t, c - t / 2, d - t, y, fh, t, surf, ops('e', dd - 2 * t, (p) => dd * (1 - p) - t));
          continue;
        }
        const along = (len, isDoor) => (f === 0 ? [isDoor ? door(len) : win(len, 0.5), win(len, 0.18), win(len, 0.82)] : [win(len, 0.25), win(len, 0.5), win(len, 0.75)]);
        world.wall(a, b + t / 2, c, b + t / 2, y, fh, t, surf, along(w, has('s')));                 // z1 side ("south" for s = 1)
        world.wall(a, d - t / 2, c, d - t / 2, y, fh, t, surf, along(w, has('n')));
        world.wall(a + t / 2, b + t, a + t / 2, d - t, y, fh, t, surf, along(dd - 2 * t, has('w')).map((q) => ({ ...q, at: q.at - t })));
        world.wall(c - t / 2, b + t, c - t / 2, d - t, y, fh, t, surf, along(dd - 2 * t, has('e')).map((q) => ({ ...q, at: q.at - t })));
      }
      world.boxMM(a + t, -0.05, b + t, c - t, 0.02, d - t, 'floor', { noShadow: true });
      // 3+ floors, or a way onto the roof: a switchback stairwell (the roof is reached from inside, never outside)
      // the old single flight (two floors, no roof access) runs from 0.4 to 5.6 m along the "south" wall; that wall's door
      // is the middle 1.8 m. Kept where it leaves at least 1.2 m of the door clear (w >= 11.8), so most built-in
      // buildings stay as they were; narrower ones get the stairwell, which keeps doors clear
      const oldBlocks = has('s') && w < 11.8;
      const tall = floors >= 3 || !!o.roof || (floors === 2 && oldBlocks);
      if (tall) stairwell(a, b, c, d, t, fh, floors, !!o.roof, has('s'), has('n'));
      else if (floors >= 2) {
        // stairs along one long wall (rotated with the side), then the upper slab with a hole over them
        const run = 5.2, sw = 1.5;
        keep(a, b, c, d)(a + t, b + t, a + t + 0.1 + run + 1.2, b + t + sw + 0.6);
        if (s > 0) {
          const sx = a + t + 0.1, sz = b + t + sw / 2;
          world.stairs(sx, 0, sz, sw, fh, run, 12, '+x', 'concrete');
          world.boxMM(a + t, fh - 0.25, b + t + sw + 0.2, c - t, fh, d - t, 'floor');
          world.boxMM(sx + run, fh - 0.25, b + t, c - t, fh, b + t + sw + 0.2, 'floor');
          world.boxMM(a + t, fh, b + t + sw + 0.12, sx + run - 1.2, fh + 1.0, b + t + sw + 0.2, 'dark');
        } else {
          const sx = c - t - 0.1, sz = d - t - sw / 2;
          world.stairs(sx, 0, sz, sw, fh, run, 12, '-x', 'concrete');
          world.boxMM(a + t, fh - 0.25, b + t, c - t, fh, d - t - sw - 0.2, 'floor');
          world.boxMM(a + t, fh - 0.25, d - t - sw - 0.2, sx - run, fh, d - t, 'floor');
          world.boxMM(sx - run + 1.2, fh, d - t - sw - 0.2, c - t, fh + 1.0, d - t - sw - 0.12, 'dark');
        }
      }
      if (o.inner) innerWalls(a, b, c, d, t, floors, fh, surf, o.inner);
      const top = floors * fh;
      if (o.roof) {
        // the stairwell carries on through a hatch in the roof, so the roof has a hole and a closed parapet
        const py = top + 0.3, { R, hole: [h0, h1, z0, z1], gap } = roofHole;
        R(a - 0.2, top, b - 0.2, h0, py, d + 0.2, 'roof');
        R(h1, top, b - 0.2, c + 0.2, py, d + 0.2, 'roof');
        R(h0, top, b - 0.2, h1, py, z0, 'roof');
        R(h0, top, z1, h1, py, d + 0.2, 'roof');
        railsFor(R, floors, py, h0, h1, z0, z1, 1.0, gap);
        world.boxMM(a - 0.2, py, b - 0.2, c + 0.2, py + 0.8, b + 0.05, surf, { part: 'parapet' });
        world.boxMM(a - 0.2, py, d - 0.05, c + 0.2, py + 0.8, d + 0.2, surf, { part: 'parapet' });
        world.boxMM(a - 0.2, py, b + 0.05, a + 0.05, py + 0.8, d - 0.05, surf, { part: 'parapet' });
        world.boxMM(c - 0.05, py, b + 0.05, c + 0.2, py + 0.8, d - 0.05, surf, { part: 'parapet' });
      } else world.boxMM(a - 0.2, top, b - 0.2, c + 0.2, top + 0.3, d + 0.2, 'roof');
      const rec = world.endBuilding();
      if (rec) rec.keepOut = keepOut;      // (the level editor's building designer shows where the stairs keep walls out)
    },
  };
  return k;
}
