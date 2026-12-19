// AI soldiers that fill hosted LAN matches to 6v6. They run on the host's client (which has the map
// geometry for pathing and line-of-sight) and act through the server like any other player.
import * as THREE from './three.js';
import { Player, playerHitboxes } from './player.js';
import { WEAPONS, damageAt, isDevWeapon, isLongGun } from './weapons.js';
import { gunDef, randomAtt } from './attachments.js';
import { rayAABB } from './world.js';
import { applySpread } from './weapon.js';

const D2R = Math.PI / 180;
// react  - seconds after spotting you before the first shot (x0.8-1.3 random)
// err0   - aim error (deg) on first sight; settle = how fast it shrinks (x err0 per second); errMin = the floor it settles to
// turn   - max turn rate (rad/s); head = chance to aim for the head; fov/sight = awareness cone (deg) and range (m)
// burst/pause - rounds per auto burst and the gap between bursts; recoil = how much spraying knocks the aim off
// spread - multiplier on the extra long-range dispersion; dmg = damage multiplier on bot hits
const DIFF = {
  // easy: slow to notice you, slow to turn, sprays wide and lets go of the trigger a lot - you win most straight fights
  easy: { react: 1.3, err0: 16, settle: 0.45, errMin: 6, turn: 3, head: 0.02, fov: 45, sight: 38, burst: [2, 4], pause: [0.6, 1.0], recoil: 1.4, spread: 1.5, dmg: 0.7 },
  // normal: a fair fight - you need to aim, but a clean first shot usually wins
  normal: { react: 0.7, err0: 9, settle: 0.7, errMin: 3, turn: 5.5, head: 0.1, fov: 55, sight: 50, burst: [3, 5], pause: [0.35, 0.6], recoil: 1, spread: 1.2, dmg: 0.9 },
  // hard: punishes mistakes - quick reaction, tight aim, wide awareness
  hard: { react: 0.32, err0: 5, settle: 1.1, errMin: 1.4, turn: 9, head: 0.25, fov: 70, sight: 70, burst: [4, 7], pause: [0.18, 0.32], recoil: 0.7, spread: 0.8, dmg: 1 },
  // veteran: near-instant snap, almost no error, mostly headshots - "these bots have aimbot"
  veteran: { react: 0.1, err0: 1.5, settle: 2.5, errMin: 0.25, turn: 22, head: 0.6, fov: 90, sight: 100, burst: [6, 12], pause: [0.06, 0.12], recoil: 0.15, spread: 0.25, dmg: 1 },
};
// Bots can use every gun in the game. The host can turn categories off in the menu (`cats`).
// The developer class ('dev') is not in BOT_CATS, so bots only get it if the host ticks it explicitly,
// and never once another human is in the match.
export const BOT_CATS = ['rifle', 'marksman', 'sniper', 'lmg', 'smg', 'shotgun', 'pistol', 'launcher'];
const gunsFor = (cats) => Object.keys(WEAPONS).filter((id) => WEAPONS[id].cat !== 'melee' && cats.includes(WEAPONS[id].cat));
const PISTOLS = gunsFor(['pistol']);
// preferred fighting distance per class
const IDEAL = { shotgun: 6, smg: 12, pistol: 10, rifle: 22, lmg: 24, marksman: 30, sniper: 38, launcher: 25 };
const STANCE_ID = { stand: 0, crouch: 1, slide: 2, prone: 3, mantle: 4 };
const rand = (a, b) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ navigation: multi-level grid + A*
// Each grid column can hold several standable surfaces (ground, a crate top, an upper floor, a catwalk, a sunken
// floor). Surfaces in neighbouring columns link the way the player controller can move between them:
//   walk  - the body gets there stepping up at most STEP_UP at a time, nothing in the way (flat ground, stairs, slopes)
//   climb - up a ledge the controller can mantle (<= CLIMB_DY, a jump), orthogonal neighbours only
//   drop  - walk off an edge down to a lower surface (<= DROP_DY), with room to step off at your own height
// A surface with less than standing headroom (but enough to crouch) is a crouch node (e.g. the vent).
// So anywhere a player can get to by walking, climbing, dropping or crouching, a bot can path to as well.
const WALK_DY = 0.85, CLIMB_DY = 2.3, DROP_DY = 5.5;
const NAV_HALF = 0.3, STAND_H = 1.75, CROUCH_H = 1.15;
const STEP_UP = 0.5;                              // the player controller's step-up (player.js STEP): more is a jump
const MIN_SUP = 0.2;                              // a climb or drop lands on a surface holding at least this much of the body
const ARRIVE_DY = 0.65, ARRIVE_R = 0.35;          // see reached()
const LINE_SLACK = 0.06;                          // how far off a smoothed straight line a bot may stray (lineWalkable)
const DIRS8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const DIR_OF = [[0, 3, 5], [1, -1, 6], [2, 4, 7]];   // DIR_OF[dx + 1][dz + 1] = index in DIRS8

export class NavGrid {   // exported for tools/map-check.browser.js
  constructor(world, cell = 0.75) {
    const b = world.bounds;
    this.cell = cell; this.x0 = b.minX; this.z0 = b.minZ;
    const nx = this.nx = Math.ceil((b.maxX - b.minX) / cell), nz = this.nz = Math.ceil((b.maxZ - b.minZ) / cell);
    // bucket boxes (grown by the body half-width) so a column only tests nearby boxes
    const BK = 4, pad = NAV_HALF + 0.05;
    const bnx = Math.ceil((b.maxX - b.minX) / BK) + 1, bnz = Math.ceil((b.maxZ - b.minZ) / BK) + 1;
    const buckets = Array.from({ length: bnx * bnz }, () => []);
    for (const q of world.boxes) {
      const ix1 = Math.max(0, Math.floor((q.min.x - pad - b.minX) / BK)), ix2 = Math.min(bnx - 1, Math.floor((q.max.x + pad - b.minX) / BK));
      const iz1 = Math.max(0, Math.floor((q.min.z - pad - b.minZ) / BK)), iz2 = Math.min(bnz - 1, Math.floor((q.max.z + pad - b.minZ) / BK));
      for (let iz = iz1; iz <= iz2; iz++) for (let ix = ix1; ix <= ix2; ix++) buckets[iz * bnx + ix].push(q);
    }
    const blocked = (list, x1, y1, z1, x2, y2, z2) => {
      for (const q of list) if (x1 < q.max.x && x2 > q.min.x && y1 < q.max.y && y2 > q.min.y && z1 < q.max.z && z2 > q.min.z) return true;
      return false;
    };
    const ys = [], cells = [], crouch = [], ceils = [], sups = [];
    const perCell = new Array(nx * nz);
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const cx = this.x0 + (ix + 0.5) * cell, cz = this.z0 + (iz + 0.5) * cell;
        const list = buckets[Math.floor((cz - b.minZ) / BK) * bnx + Math.floor((cx - b.minX) / BK)];
        // anything under the body footprint can hold you up (the player controller collides with its whole box)
        // (and how much of it: `ov` = the smaller side of the overlap, so a crate's corner or a fence top is a sliver)
        const tops = [];
        for (const q of list) {
          const ox = Math.min(cx + NAV_HALF, q.max.x) - Math.max(cx - NAV_HALF, q.min.x), oz = Math.min(cz + NAV_HALF, q.max.z) - Math.max(cz - NAV_HALF, q.min.z);
          if (ox > 0 && oz > 0) tops.push({ y: q.max.y, ov: Math.min(ox, oz) });
        }
        tops.sort((a, c) => a.y - c.y);
        let ids = null, lastY = -Infinity;
        for (const { y } of tops) {
          if (y - lastY < 0.05) continue;
          lastY = y;
          let ov = 0;
          for (const t of tops) if (Math.abs(t.y - y) < 0.05 && t.ov > ov) ov = t.ov;
          const x1 = cx - NAV_HALF, x2 = cx + NAV_HALF, z1 = cz - NAV_HALF, z2 = cz + NAV_HALF;
          let c = 0;
          if (blocked(list, x1, y + 0.05, z1, x2, y + STAND_H, z2)) {
            if (blocked(list, x1, y + 0.05, z1, x2, y + CROUCH_H, z2)) continue;
            c = 1;
          }
          // ceiling over this spot (lowest box bottom above us): a climb from here needs room to pull up
          let ceil = 999;
          for (const q of list) if (x1 < q.max.x && x2 > q.min.x && z1 < q.max.z && z2 > q.min.z && q.min.y > y + 0.05) ceil = Math.min(ceil, q.min.y);
          (ids ||= []).push(ys.length);
          ys.push(y); cells.push(iz * nx + ix); crouch.push(c); ceils.push(ceil); sups.push(ov);
        }
        perCell[iz * nx + ix] = ids;
      }
    }
    this.y = Float32Array.from(ys); this.cellOf = Int32Array.from(cells); this.crouch = Uint8Array.from(crouch);
    this.ceil = Float32Array.from(ceils);
    this.sup = Float32Array.from(sups);   // how much of the body's footprint the surface holds (see `ov`)
    this.count = ys.length;
    // CSR: nodes of cell i are cellNodes[cellStart[i] .. cellStart[i + 1])
    this.cellStart = new Int32Array(nx * nz + 1);
    const flat = [];
    for (let i = 0; i < nx * nz; i++) { this.cellStart[i] = flat.length; if (perCell[i]) flat.push(...perCell[i]); }
    this.cellStart[nx * nz] = flat.length;
    this.cellNodes = Int32Array.from(flat);
    // Walk links checked against the real boxes: the body is moved from one surface to the next in small steps the way
    // the player controller moves (up at most a step at a time, down at most WALK_DY), held up by what's under most of
    // the body, and nothing may stand in its way up to head height (crouch height for crouch nodes). The grid's columns are coarser than the terrain's (0.75 m vs 0.5 m), so a column-to-column height
    // change says little: two 0.4 m terrace steps pass, one 0.6 m step doesn't (that needs a jump: a climb link).
    // walk[n * 8 + d] = the node walked to in direction d, or -1 (DIRS order).
    // where the body ends up standing (feet y) with its footprint at x, z coming from feet height y, or null if it
    // can't be there (wall, step too high, nothing under it)
    // (blocked by what's in a `half` footprint, held up by what's in a `supHalf` one)
    const step = this.stepTo = (x, z, y, crouchH, half = NAV_HALF, supHalf = half) => {
      if (x < b.minX || z < b.minZ || x >= b.maxX || z >= b.maxZ) return null;
      const list = buckets[Math.floor((z - b.minZ) / BK) * bnx + Math.floor((x - b.minX) / BK)];
      if (!list) return null;
      const x1 = x - half, x2 = x + half, z1 = z - half, z2 = z + half;
      let sup = -Infinity;
      for (const q of list) {
        if (!(x1 < q.max.x && x2 > q.min.x && z1 < q.max.z && z2 > q.min.z)) continue;
        if (q.max.y <= y + STEP_UP + 0.02) {
          if (q.max.y > sup && x - supHalf < q.max.x && x + supHalf > q.min.x && z - supHalf < q.max.z && z + supHalf > q.min.z) sup = q.max.y;
        } else if (q.min.y < y + crouchH) return null;          // in the way: higher than a step, lower than the head
      }
      return sup === -Infinity ? null : sup;
    };
    this.walk = new Int32Array(this.count * 8).fill(-1);
    this.exit = new Uint8Array(this.count);   // bit d: can step off toward DIRS8[d] (orthogonal ones only)
    for (let n = 0; n < this.count; n++) {
      const c = this.cellOf[n], cx = c % nx, cz = (c - cx) / nx, yn = this.y[n];
      const ax = this.x0 + (cx + 0.5) * cell, az = this.z0 + (cz + 0.5) * cell;
      for (let d = 0; d < 8; d++) {
        const [dx, dz] = DIRS8[d], x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= nx || z >= nz) continue;
        const j = z * nx + x;
        for (let k = this.cellStart[j]; k < this.cellStart[j + 1]; k++) {
          const m = this.cellNodes[k];
          if (Math.abs(this.y[m] - yn) > WALK_DY) continue;
          const crouchH = (this.crouch[n] || this.crouch[m] ? CROUCH_H : STAND_H) - 0.1;
          let y = yn, ok = true;
          const S = dx && dz ? 4 : 3;
          for (let s = 1; s <= S && ok; s++) {
            // held up by what's under most of the body: a bot isn't exactly on the line, and a node can sit on a sliver
            // of floor at the edge of a hole
            const t = s / S, ny = step(ax + dx * cell * t, az + dz * cell * t, y, crouchH, NAV_HALF, NAV_HALF - LINE_SLACK * 1.5);
            if (ny === null || y - ny > WALK_DY) ok = false; else y = ny;   // falling further than a step isn't walking
          }
          if (ok && Math.abs(y - this.y[m]) <= 0.3) { this.walk[n * 8 + d] = m; break; }
        }
        // can the body walk out over the next column's edge at this height (to drop off it)? Nothing in the way between
        // a step and head height: a railing can sit in the gap between two columns' footprints, so look all the way
        if (!dx || !dz) {
          let ok = true;
          const h = (this.crouch[n] ? CROUCH_H : STAND_H) - 0.1;
          for (let s = 1; s <= 3 && ok; s++) ok = step(ax + dx * cell * s / 3, az + dz * cell * s / 3, yn, h) !== null;
          if (ok) this.exit[n] |= 1 << d;
        }
      }
    }
    // only surfaces you can reach from a spawn, and get back from (no traps), count as places to go
    const starts = world.spawns.any.map((s) => this.nodeAt(s.p));
    this.reach = this.flood(starts);
    const back = this.floodBack(starts, this.reach);
    for (let n = 0; n < this.count; n++) this.reach[n] &= back[n];
    this.reachList = [];
    for (let n = 0; n < this.count; n++) if (this.reach[n]) this.reachList.push(n);
  }

  idx(x, z) {
    const ix = Math.floor((x - this.x0) / this.cell), iz = Math.floor((z - this.z0) / this.cell);
    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return -1;
    return iz * this.nx + ix;
  }
  // world position of a node (centre of its column, on the surface)
  center(n, out = new THREE.Vector3()) {
    const c = this.cellOf[n];
    return out.set(this.x0 + ((c % this.nx) + 0.5) * this.cell, this.y[n], this.z0 + (Math.floor(c / this.nx) + 0.5) * this.cell);
  }
  // the surface a point is standing on (or the nearest one): in its own column prefer the highest surface at or
  // below the feet; otherwise search outward
  nodeAt(p) {
    const pick = (ci) => {
      let best = -1, bestScore = Infinity;
      for (let k = this.cellStart[ci]; k < this.cellStart[ci + 1]; k++) {
        const n = this.cellNodes[k], dy = this.y[n] - p.y;
        const score = dy > 0.6 ? 100 + dy : -dy;       // under the feet beats above the head
        if (this.reach && !this.reach[n]) continue;
        if (score < bestScore) { bestScore = score; best = n; }
      }
      return best;
    };
    const i = this.idx(p.x, p.z);
    if (i >= 0) { const n = pick(i); if (n >= 0) return n; }
    const ix = Math.floor((p.x - this.x0) / this.cell), iz = Math.floor((p.z - this.z0) / this.cell);
    for (let r = 1; r < 10; r++) {
      let best = -1, bd = Infinity;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = ix + dx, z = iz + dz;
        if (x < 0 || z < 0 || x >= this.nx || z >= this.nz) continue;
        const n = pick(z * this.nx + x);
        if (n >= 0 && Math.abs(this.y[n] - p.y) < bd) { bd = Math.abs(this.y[n] - p.y); best = n; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }
  random() { return this.reachList[Math.floor(Math.random() * this.reachList.length)]; }

  // Neighbour links of node n: calls fn(m, cost, kind) with kind 0 walk, 1 climb, 2 drop.
  links(n, fn) {
    const nx = this.nx, c = this.cellOf[n], cx = c % nx, cz = Math.floor(c / nx), yn = this.y[n];
    for (let d = 0; d < 8; d++) {
      const [dx, dz] = DIRS8[d], x = cx + dx, z = cz + dz;
      if (x < 0 || z < 0 || x >= nx || z >= this.nz) continue;
      const j = z * nx + x, diag = dx && dz, w = this.walk[n * 8 + d];
      if (w >= 0) {
        // diagonal steps can't cut a corner: both orthogonal neighbours must be walkable too
        if (!diag || (this.walk[n * 8 + DIR_OF[dx + 1][1]] >= 0 && this.walk[n * 8 + DIR_OF[1][dz + 1]] >= 0)) fn(w, (diag ? 1.414 : 1) + (this.crouch[w] ? 0.6 : 0), 0);
      }
      if (diag) continue;
      for (let k = this.cellStart[j]; k < this.cellStart[j + 1]; k++) {
        const m = this.cellNodes[k], dy = this.y[m] - yn;
        if (m === w) continue;
        // jumping up or dropping down only onto something with room to stand on (not a crate's corner or a fence top)
        if (this.sup[m] < MIN_SUP) continue;
        // up more than a step: jump and mantle, if there's room to pull up
        if (dy > STEP_UP && dy <= CLIMB_DY && this.ceil[n] >= this.y[m] + 1.0) fn(m, 1 + 1.5 + dy, 1);
        // down off an edge: only with nothing in that column between where we land and head height where we step off
        // (else it's a floor over it, or a wall)
        else if (dy < -WALK_DY && -dy <= DROP_DY && this.ceil[m] >= yn + CROUCH_H && this.exit[n] & (1 << d)) fn(m, 1 + 0.3 * -dy, 2);
      }
    }
  }

  // nodes (among `within`) from which one of `starts` can be reached: a flood over the links backwards
  floodBack(starts, within) {
    const N = this.count, deg = new Int32Array(N + 1);
    for (let n = 0; n < N; n++) if (within[n]) this.links(n, (m) => { deg[m + 1]++; });
    for (let n = 0; n < N; n++) deg[n + 1] += deg[n];
    const from = new Int32Array(deg[N]), fill = deg.slice(0, N);
    for (let n = 0; n < N; n++) if (within[n]) this.links(n, (m) => { from[fill[m]++] = n; });
    const seen = new Uint8Array(N), stack = starts.filter((n) => n >= 0);
    for (const n of stack) seen[n] = 1;
    while (stack.length) {
      const m = stack.pop();
      for (let k = deg[m]; k < deg[m + 1]; k++) { const n = from[k]; if (!seen[n]) { seen[n] = 1; stack.push(n); } }
    }
    return seen;
  }

  flood(starts) {
    const seen = new Uint8Array(this.count), stack = starts.filter((n) => n >= 0);
    for (const n of stack) seen[n] = 1;
    while (stack.length) {
      const n = stack.pop();
      this.links(n, (m) => { if (!seen[m]) { seen[m] = 1; stack.push(m); } });
    }
    return seen;
  }

  // Straight-line check used to smooth a walking stretch: the body is stepped along the line against the real boxes,
  // the way the player controller moves: up at most a step at a time, never down more than a step either (off a ledge
  // you couldn't step back up: a bot a little off the line would stay up there), standing headroom all the way. A bot
  // never walks a line exactly, so walls are tested a little wider than the body, and the height is followed twice:
  // held up by a narrower footprint and by a wider one. If those disagree (a staircase or a ledge right beside the
  // line: a bot a few cm off it would end up on it, or not) the line isn't safe.
  lineWalkable(a, b) {
    const pa = this.center(a), pb = this.center(b);
    const d = Math.hypot(pb.x - pa.x, pb.z - pa.z), n = Math.ceil(d / 0.25);
    if (d < 1e-3) return true;
    const wide = NAV_HALF + LINE_SLACK, narrow = NAV_HALF - LINE_SLACK;
    let yN = pa.y, yW = pa.y;
    for (let k = 1; k <= n; k++) {
      const t = k / n, x = pa.x + (pb.x - pa.x) * t, z = pa.z + (pb.z - pa.z) * t;
      const nN = this.stepTo(x, z, yN, STAND_H - 0.1, wide, narrow), nW = this.stepTo(x, z, yW, STAND_H - 0.1, wide, wide);
      if (nN === null || nW === null || yN - nN > STEP_UP || yW - nW > STEP_UP || Math.abs(nN - nW) > 0.3) return false;
      yN = nN; yW = nW;
    }
    return Math.abs(yN - pb.y) <= 0.3;
  }

  // A* from a world position to a world position. Returns waypoints (Vector3 on the surface) with flags:
  // .climb (mantle up onto it), .crouch (low ceiling), or [] if already there, or null if unreachable.
  path(from, to) {
    const s = this.nodeAt(from), g = this.nodeAt(to);
    if (s < 0 || g < 0) return null;
    if (s === g) return [];
    const N = this.count;
    const gScore = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1), how = new Uint8Array(N);
    const closed = new Uint8Array(N);
    const heap = [];
    const gc = this.cellOf[g], gx = gc % this.nx, gz = Math.floor(gc / this.nx), gy = this.y[g];
    const h = (n) => {
      const c = this.cellOf[n], dx = Math.abs((c % this.nx) - gx), dz = Math.abs(Math.floor(c / this.nx) - gz);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz) + Math.abs(this.y[n] - gy) * 0.3;
    };
    const push = (i, f) => { heap.push([f, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = c * 2 + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } }
      return top;
    };
    gScore[s] = 0; push(s, h(s));
    let iter = 0, cur = -1;
    while (heap.length && iter++ < 80000) {
      cur = pop()[1];
      if (cur === g) break;
      if (closed[cur]) continue;
      closed[cur] = 1;
      const base = gScore[cur];
      this.links(cur, (m, cost, kind) => {
        if (closed[m]) return;
        const ng = base + cost;
        if (ng < gScore[m]) { gScore[m] = ng; came[m] = cur; how[m] = kind; push(m, ng + h(m)); }
      });
    }
    if (came[g] < 0) return null;
    const nodes = [];
    for (let c = g; c !== -1 && c !== s; c = came[c]) nodes.push(c);
    nodes.reverse();
    // string-pull the walking stretches; always keep the nodes either side of a climb/drop and crouch nodes
    const out = [];
    let anchor = s;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], next = nodes[i + 1];
      const special = how[n] !== 0 || this.crouch[n] || (next !== undefined && (how[next] !== 0 || this.crouch[next]));
      if (!special && next !== undefined && this.lineWalkable(anchor, next)) continue;
      const p = this.center(n);
      p.climb = how[n] === 1; p.drop = how[n] === 2; p.crouch = !!this.crouch[n];
      if (p.drop) p.top = this.y[came[n]];   // the ledge it's a drop from
      out.push(p); anchor = n;
    }
    return out;
  }
}

// A path waypoint is reached when we're over it and on its level (within ARRIVE_DY: not on a floor right over a stair).
// ARRIVE_R is tight because the stretch from here to the next waypoint was only checked from this waypoint: turning for
// it early cuts the corner (past the foot of a staircase: up we'd go). A drop's is reached once we're over it and falling,
// well below the ledge (at the very edge we're airborne for a frame): otherwise we'd turn back for it in mid-air, and
// pushing into the ledge we just left mantles us back up onto it.
export function reached(wp, pl) {
  const flat = Math.hypot(wp.x - pl.pos.x, wp.z - pl.pos.z);
  if (wp.drop && !pl.onGround && !pl.mantle && pl.pos.y < wp.top - 0.4) return flat < 0.9;
  return flat < ARRIVE_R && Math.abs(wp.y - pl.pos.y) < ARRIVE_DY;
}

export const dropping = (pl) => !pl.onGround && !pl.mantle && pl.lastGroundY !== undefined && pl.pos.y < pl.lastGroundY - 0.3;

// ------------------------------------------------------------------ one bot
class Bot {
  constructor(mgr, id, name, team) {
    this.mgr = mgr; this.g = mgr.g;
    this.id = id; this.name = name; this.team = team;
    this.player = new Player();
    this.player.alive = false;
    this.alive = false;
    this.respawnT = 0.5 + Math.random() * 1.5;
    this.pickWeapon();
    this.target = null; this.reactT = 0; this.aimErr = 6; this.errYaw = 0; this.errPitch = 0;
    this.lastSeen = null; this.lastSeenT = -99; this.heard = null; this.heardT = -99;
    this.path = null; this.goal = null; this.replanT = 0; this.stuckT = 0; this.lastPos = new THREE.Vector3();
    this.strafe = 1; this.strafeT = 0; this.crouchWant = false;
    this.fireCd = 0; this.burstLeft = 0; this.pauseT = 0; this.reloadT = 0; this.meleeCd = 0;
    this.perceiveT = Math.random() * 0.2;
    this.blindT = 0; this.slowT = 0;
    this.aimHead = false;
  }

  get diff() { return this.mgr.diff; }

  pickWeapon() {
    let guns = this.mgr.guns;
    if (this.g.devAllowed === false) guns = guns.filter((id) => !isDevWeapon(id));
    if (!guns.length) guns = gunsFor(BOT_CATS);
    this.primary = guns[Math.floor(Math.random() * guns.length)];
    this.att = randomAtt(this.primary);
    // launcher users carry a pistol for close range
    this.sidearm = WEAPONS[this.primary].cat === 'launcher' ? PISTOLS[Math.floor(Math.random() * PISTOLS.length)] : null;
    this.mags = {}; this.weapon = null;
    this.setActive(this.primary);
  }

  setActive(id) {
    if (this.weapon && this.def) this.mags[this.weapon] = this.mag;
    this.weapon = id;
    this.def = gunDef(id, id === this.primary ? this.att : null);
    this.mag = this.mags[id] ?? this.def.mag;
    this.reloadT = 0; this.burstLeft = 0;
    this.fireCd = Math.max(this.fireCd || 0, this.def.equip ?? 0.4);
  }

  eye() { return this.player.eyePos(); }

  spawn() {
    const sp = this.mgr.chooseSpawn(this.team);
    this.pickWeapon();
    this.player.spawn(sp.p, sp.yaw);
    this.alive = true;
    this.target = null; this.path = null; this.lastSeen = null; this.heard = null;
    this.reloadT = 0; this.burstLeft = 0; this.blindT = 0; this.slowT = 0;
    this.route = this.mgr.pickRoute(this.team); this.holdT = 0;
    this.g.net?.send({ t: 'respawn', bot: this.id, p: sp.p.toArray() });
  }

  // ---------------------------------------------------------------- perception
  canSee(e, wide) {
    const eye = this.eye();
    const head = e.head();
    const to = head.clone().sub(eye);
    const dist = to.length();
    if (dist > this.diff.sight * (isLongGun(this.def) ? 1.5 : 1)) return false;
    const fwd = this.player.forward();
    const flat = new THREE.Vector3(to.x, 0, to.z).normalize();
    if (!wide && fwd.dot(flat) < Math.cos(this.diff.fov * D2R)) return false;
    // smoke blocks vision
    for (let k = 1; k < 5; k++) if (this.g.effects.inSmoke(eye.clone().addScaledVector(to, k / 5))) return false;
    return this.g.world.lineOfSight(eye, head) || this.g.world.lineOfSight(eye, e.center());
  }

  perceive() {
    if (this.blindT > 0) { this.target = null; return; }
    const now = this.g.time;
    const wide = now - (this.hurtT ?? -99) < 2.5;
    let best = null, bestD = Infinity;
    for (const e of this.mgr.entities()) {
      if (!e.alive || e.team === this.team) continue;
      const d = e.pos.distanceTo(this.player.pos);
      if (d >= bestD) continue;
      if (this.canSee(e, wide || d < 4)) { best = e; bestD = d; }
    }
    if (best && (!this.target || this.target.id !== best.id)) {
      this.reactT = this.diff.react * rand(0.8, 1.3);
      this.aimErr = this.diff.err0;
      this.aimHead = Math.random() < this.diff.head;
      this.burstLeft = 0;
    }
    this.target = best;
    if (best) { this.lastSeen = best.pos.clone(); this.lastSeenT = now; }
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    const g = this.g;
    if (!this.alive) {
      this.respawnT -= dt;
      if (this.respawnT <= 0 && g.phase !== 'ended') this.spawn();
      return;
    }
    const pl = this.player;
    if (g.phase === 'starting') {      // match start countdown: stand still (gravity only) until it goes live
      pl.update(dt, { fwd: 0, right: 0, sprint: false, sprintTapped: false, jump: false, jumpPressed: false, crouchPressed: false, crouchHeld: false, pronePressed: false },
        { world: g.world, moveMult: 1, canSprint: false, toggleCrouch: false });
      this.sendState(dt, null);
      return;
    }
    this.blindT = Math.max(0, this.blindT - dt);
    this.slowT = Math.max(0, this.slowT - dt);
    this.fireCd = Math.max(0, this.fireCd - dt);
    this.pauseT = Math.max(0, this.pauseT - dt);
    this.meleeCd = Math.max(0, this.meleeCd - dt);
    this.reactT -= dt;
    this.perceiveT -= dt;
    if (this.perceiveT <= 0) { this.perceiveT = 0.15; this.perceive(); }
    if (this.target && !this.target.alive) this.target = null;

    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) this.mag = this.def.mag; }

    const input = { fwd: 0, right: 0, sprint: false, sprintTapped: false, jump: false, jumpPressed: false, crouchPressed: false, crouchHeld: false, pronePressed: false };
    let lookYaw = pl.yaw, lookPitch = 0;
    let moveDir = null;
    const now = g.time;
    const t = this.target;

    if (t && this.blindT <= 0) {
      // ---------------- combat
      // launcher users switch to their pistol up close (and back when there's room)
      const tDist = t.pos.distanceTo(pl.pos);
      if (this.sidearm) {
        if (this.weapon === this.primary && tDist < 9) this.setActive(this.sidearm);
        else if (this.weapon === this.sidearm && tDist > 13) this.setActive(this.primary);
      }
      const launcher = !!this.def.projectile;
      // launchers aim at the feet for splash, everything else at the chest (or head)
      const aimPt = launcher ? t.pos.clone().add(new THREE.Vector3(0, 0.3, 0)) : this.aimHead ? t.head() : t.center();
      const eye = this.eye();
      const d = aimPt.clone().sub(eye);
      const dist = d.length();
      // slowly wandering aim error that tightens the longer we track
      // stunned: aim can't settle (shaky, wide wander) for as long as the stun lasts
      const errFloor = this.diff.errMin + (this.slowT > 0 ? 9 : 0);
      this.aimErr = Math.max(errFloor, this.aimErr - dt * this.diff.err0 * this.diff.settle);
      this.errYaw += (rand(-1, 1) * this.aimErr - this.errYaw) * Math.min(1, dt * 3);
      this.errPitch += (rand(-1, 1) * this.aimErr * 0.6 - this.errPitch) * Math.min(1, dt * 3);
      // scoped rifles settle much tighter once on target
      const errK = isLongGun(this.def) ? 0.45 : 1;
      lookYaw = Math.atan2(-d.x, -d.z) + this.errYaw * errK * D2R;
      lookPitch = Math.atan2(d.y, Math.hypot(d.x, d.z)) + this.errPitch * errK * D2R;
      if (launcher) {
        // lead the drop: the angle that lands a ballistic round at this range
        const pr = this.def.projectile, grav = pr.gravity ?? 9.8;
        const k = Math.min(1, grav * Math.hypot(d.x, d.z) / (pr.speed * pr.speed));
        lookPitch += 0.5 * Math.asin(k);
      }

      // movement: strafe, hold preferred range
      const ideal = IDEAL[this.def.cat] ?? 22;
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafe = Math.random() < 0.5 ? -1 : 1; this.strafeT = rand(0.5, 1.4); this.crouchWant = dist > 18 && Math.random() < 0.3; }
      input.right = this.strafe * (this.crouchWant ? 0 : 1);
      input.fwd = dist > ideal + 6 ? 0.8 : dist < ideal - 6 ? -0.6 : 0;
      if (this.crouchWant && pl.stance === 'stand') input.crouchPressed = true;
      input.crouchHeld = this.crouchWant;

      // knife if very close and behind them (one hit; from the front it takes three, so shoot instead)
      const tf = t.yaw === undefined ? 0 : -Math.sin(t.yaw) * (t.pos.x - pl.pos.x) - Math.cos(t.yaw) * (t.pos.z - pl.pos.z);
      if (dist < 2.2 && this.meleeCd <= 0 && this.reactT <= 0 && tf > 0.5 * Math.hypot(t.pos.x - pl.pos.x, t.pos.z - pl.pos.z)) {
        this.meleeCd = 0.9;
        g.net?.send({ t: 'hit', bot: this.id, target: t.id, dmg: WEAPONS.knife.melee.backstab, head: false, w: 'knife' });
        g.audio.footstep(eye, 1.5);
      } else this.tryFire(dt, lookYaw, lookPitch);
    } else {
      // ---------------- navigation
      if (this.crouchWant) { this.crouchWant = false; }
      let goal = null;
      // investigate where an enemy was last seen / heard; a spot counts as checked once we're on it
      const near = (v) => Math.hypot(v.x - pl.pos.x, v.z - pl.pos.z) < 2.5;
      if (this.lastSeen && (now - this.lastSeenT >= 5 || near(this.lastSeen))) this.lastSeen = null;
      if (this.heard && (now - this.heardT >= 8 || near(this.heard))) this.heard = null;
      if (this.lastSeen) goal = this.lastSeen;
      else if (this.heard) goal = this.heard;
      else if (this.route && this.route.length) {
        // push down the lane picked at spawn, one waypoint at a time (on its level: a perch is upstairs)
        const r0 = this.route[0], last = this.route.length === 1;
        if (Math.hypot(r0.x - pl.pos.x, r0.z - pl.pos.z) < (last && this.route.hold ? 1.5 : 3.5) && Math.abs(r0.y - pl.pos.y) < 1.0) {
          this.route.shift();
          if (!this.route.length && this.route.hold) { this.holdT = this.route.hold; this.holdFace = this.route.face; }
        }
        if (this.route.length) goal = this.route[0];
      }
      // perch routes end by holding an angle for a while (until something is seen or heard)
      const holding = !goal && this.holdT > 0;
      if (holding) {
        this.holdT -= dt;
        lookYaw = Math.atan2(-(this.holdFace.x - pl.pos.x), -(this.holdFace.z - pl.pos.z));
        this.path = [];
      }
      this.replanT -= dt;
      if (!holding && (!this.path || this.replanT <= 0 || (goal && (!this.goal || this.goal.distanceTo(goal) > 4)))) {
        if (!goal) goal = this.huntGoal();
        this.goal = goal.clone();
        this.path = this.mgr.nav.path(pl.pos, this.goal) || [];
        this.replanT = rand(3, 6);
        // can't get there (e.g. the other side of a wall we're standing at): drop it rather than wait on it
        if (!this.path.length) {
          if (goal === this.lastSeen) this.lastSeen = null;
          else if (goal === this.heard) this.heard = null;
          else if (this.route?.length && goal === this.route[0]) this.route.shift();
        }
      }
      // a waypoint is reached when we're over it and on its level
      while (this.path.length && reached(this.path[0], pl)) this.path.shift();
      if (this.path.length) {
        const wp = this.path[0];
        const flat = Math.hypot(wp.x - pl.pos.x, wp.z - pl.pos.z);
        moveDir = new THREE.Vector3(wp.x - pl.pos.x, 0, wp.z - pl.pos.z).normalize();
        lookYaw = Math.atan2(-moveDir.x, -moveDir.z);
        input.fwd = 1;
        const far = this.path.length > 2 || this.goal.distanceTo(pl.pos) > 12;
        input.sprint = far && this.reloadT <= 0;
        // climb: jump at the ledge and the controller mantles up (same as a player)
        if (wp.climb && wp.y - pl.pos.y > 0.5 && flat < 1.6) { input.jumpPressed = pl.onGround; input.sprint = false; }
        // low ceiling ahead (vent): crouch and stay crouched until we're out
        if (wp.crouch || (this.path[1]?.crouch && flat < 1.2)) {
          input.sprint = false; input.crouchHeld = true;
          if (pl.stance === 'stand') input.crouchPressed = true;
        }
      } else {
        this.replanT = 0;
      }
      if (this.sidearm && this.weapon !== this.primary) this.setActive(this.primary);
      if (this.mag < this.def.mag * 0.4 && this.reloadT <= 0) this.beginReload(false);
      // stuck: no headway toward the waypoint for a while (pushing into a wall, sliding along it, or circling right
      // over / under it on the wrong level). Standing still isn't the test: the side-steps below keep us moving a little.
      // Try a jump/vault and side-steps, then give up on this route.
      if (input.fwd && moveDir) {
        const wp = this.path[0], d = Math.hypot(wp.x - pl.pos.x, wp.z - pl.pos.z) + Math.abs(wp.y - pl.pos.y);
        if (wp !== this.progWp || d < this.progD - 0.3) { this.progWp = wp; this.progD = d; this.stuckT = 0; }
        else this.stuckT += dt;
        if (this.stuckT > 0.8) {
          // jump only for a waypoint above us: a jump at a window vaults us out through it (off the map)
          input.jumpPressed = wp.y - pl.pos.y > 0.3 && Math.random() < 0.2;
          // side-step off whatever we're snagged on
          if (!this.unstickSide || Math.random() < 0.02) this.unstickSide = Math.random() < 0.5 ? -1 : 1;
          moveDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.unstickSide * 0.9);
        }
        if (this.stuckT > 2.5) { this.path = null; this.goal = this.mgr.nav.center(this.mgr.nav.random()); this.stuckT = 0; this.progWp = null; }
      }
    }
    this.lastPos.copy(pl.pos);

    // turn toward look direction at a limited rate
    let dy = lookYaw - pl.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    const turn = this.diff.turn * (this.slowT > 0 ? 0.2 : 1) * dt;
    pl.yaw += Math.max(-turn, Math.min(turn, dy));
    pl.pitch += Math.max(-turn, Math.min(turn, lookPitch - pl.pitch));
    this.aimDelta = Math.abs(dy) + Math.abs(lookPitch - pl.pitch);

    // feed movement through the same controller players use (collision, vault, mantle)
    // Dropping (falling below where we last stood): let go of the stick until we land. The next waypoint may be under
    // the ledge we just left, and pushing into a ledge in mid-air grabs it (mantles us back up).
    if (!t && dropping(pl)) { input.fwd = 0; input.right = 0; input.sprint = false; }
    else if (moveDir && !t) {
      const f = pl.forward(), r = new THREE.Vector3(-f.z, 0, f.x);
      input.fwd = moveDir.dot(f); input.right = moveDir.dot(r);
      if (input.fwd < 0.7) input.sprint = false;
    }
    if (this.slowT > 0) { input.sprint = false; }
    pl.update(dt, input, { world: g.world, moveMult: this.def.move * (t ? 0.8 : 1), canSprint: true, toggleCrouch: false });
    // a vault carries us over the obstacle (e.g. through a window) in one go: skip the waypoints it covered
    if (pl.events.includes('vault') && this.path?.length) {
      if (this.path[0].climb) this.path.shift();
      while (this.path.length && this.path[0].drop && Math.hypot(this.path[0].x - pl.mantle.target.x, this.path[0].z - pl.mantle.target.z) < 1.6) this.path.shift();
    }
    if (pl.pos.y < g.world.killY) g.net?.send({ t: 'hit', bot: this.id, target: this.id, dmg: 500, head: false, w: 'fall' });

    this.sendState(dt, t);
  }

  // network state: on the manager's 20 Hz beat every bot queues its state, and the manager sends them all in one
  // 'bstate' message
  sendState(dt, t) {
    const pl = this.player;
    if (this.mgr.beat) {
      this.mgr.outbox.push({
        bot: this.id, p: [pl.pos.x, pl.pos.y, pl.pos.z].map((v) => Math.round(v * 100) / 100),
        yaw: Math.round(pl.yaw * 100) / 100, pitch: Math.round(pl.pitch * 100) / 100,
        stance: STANCE_ID[pl.stance] ?? 0, w: this.weapon, pr: this.weapon, at: this.def?.attCode || undefined, ads: t ? 1 : 0, sprint: pl.sprinting ? 1 : 0,
        ...(this.reloadT > 0 ? { rl: this.def.perShell ? 3 : this.reloadEmpty ? 2 : 1, rd: Math.round((this.def.perShell || this.reloadTotal) * 100) / 100 } : {}),
      });
    }
  }

  huntGoal() {
    // head toward a (fuzzy) enemy position most of the time, otherwise patrol
    const enemies = this.mgr.entities().filter((e) => e.alive && e.team !== this.team);
    if (enemies.length && Math.random() < 0.7) {
      const e = enemies[Math.floor(Math.random() * enemies.length)];
      return e.pos.clone().add(new THREE.Vector3(rand(-10, 10), 0, rand(-10, 10)));
    }
    return this.mgr.nav.center(this.mgr.nav.random());
  }

  beginReload(empty) {
    const d = this.def;
    this.reloadT = this.reloadTotal = (empty && d.reloadEmpty) || d.reload || (d.perShell || 0.5) * (d.mag - this.mag);
    this.reloadEmpty = empty;
  }

  tryFire(dt) {
    if (this.reactT > 0 || this.fireCd > 0 || this.pauseT > 0) return;
    if (this.reloadT > 0) return;
    if (this.mag <= 0) { this.beginReload(true); return; }
    const def = this.def;
    if (this.aimDelta > (isLongGun(def) ? 1.2 : 3 + this.aimErr) * D2R) return;
    // marksman: wait for the aim to settle (scope in) before taking the shot
    if (isLongGun(def) && this.aimErr > this.diff.errMin * 1.15) return;
    // launchers: never at point-blank range
    if (def.projectile && this.target && this.target.pos.distanceTo(this.player.pos) < 7) return;
    const mode = def.modes[0];
    if (this.burstLeft <= 0) this.burstLeft = mode === 'auto' ? Math.round(rand(...this.diff.burst)) : 1;
    this.fire();
    this.burstLeft--;
    this.fireCd = 60 / def.rpm * (mode === 'auto' ? 1 : rand(1.3, 2.2));
    if (def.pump) this.fireCd = Math.max(this.fireCd, def.pump + 0.1);
    if (def.bolt) this.fireCd = Math.max(this.fireCd, def.bolt + 0.15);
    if (isLongGun(def)) this.fireCd = Math.max(this.fireCd, rand(0.6, 1.1));
    if (def.projectile) this.fireCd = Math.max(this.fireCd, 1.2);
    if (this.burstLeft <= 0 && mode === 'auto') this.pauseT = rand(...this.diff.pause) * (this.slowT > 0 ? 2.5 : 1);
    this.aimErr += def.recoil.v * 0.5 * this.diff.recoil; // spray drifts
  }

  fire() {
    const g = this.g, def = this.def, pl = this.player;
    if (!def.infiniteAmmo) this.mag--;
    const eye = this.eye();
    const fwd = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(pl.pitch, pl.yaw, 0, 'YXZ'));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
    const muzzle = eye.clone().addScaledVector(fwd, 0.7).addScaledVector(right, 0.12).add(new THREE.Vector3(0, -0.12, 0));
    // bots get a little extra dispersion at range so long sightlines aren't laser duels (less for scoped rifles)
    const tdist = this.target ? this.target.pos.distanceTo(pl.pos) : 0;
    const spread = def.ads + (pl.speed > 1 ? def.moveSpread * 0.4 : 0) + Math.max(0, tdist - 20) * (isLongGun(def) ? 0.005 : 0.02) * this.diff.spread;
    if (def.projectile) {
      const dir = applySpread(fwd, spread * D2R * Math.sqrt(Math.random()));
      g.fireProjectile(def, this.weapon, eye.clone().addScaledVector(dir, 0.8), dir, this);
      g.effects.muzzle(muzzle, 1.2);
      g.audio.gunshot(def.sound, muzzle, true);
      if (this.team !== g.myTeam) g.hud.ping(pl.pos.x, pl.pos.z, 1.6);
      this.mgr.hear(eye, this.team, false, this);
      return;
    }
    const pellets = def.pellets || 1;
    const per = new Map();
    const ends = [];
    const enemies = this.mgr.entities().filter((e) => e.alive && e.team !== this.team);
    for (let i = 0; i < pellets; i++) {
      let dir = applySpread(fwd, spread * D2R * Math.sqrt(Math.random()));
      if (pellets > 1) dir = applySpread(dir, def.spread * D2R * Math.sqrt(Math.random()));
      const wh = g.world.raycast(eye, dir, 300);
      let maxT = wh ? wh.t : 300, hitE = null, part = null;
      for (const e of enemies) {
        for (const hb of e.hitboxes()) {
          const tt = rayAABB(eye, dir, hb.min, hb.max, maxT);
          if (tt >= 0 && tt < maxT) { maxT = tt; hitE = e; part = hb.part; }
        }
      }
      const end = eye.clone().addScaledVector(dir, maxT);
      ends.push(end);
      if (hitE) {
        let dmg = damageAt(def, maxT) * this.diff.dmg;
        if (part === 'head') dmg *= def.head; else if (part === 'legs') dmg *= def.limb;
        const acc = per.get(hitE) || { dmg: 0, head: false };
        acc.dmg += dmg; acc.head = acc.head || part === 'head';
        per.set(hitE, acc);
        g.effects.impact(end, dir.clone().negate(), true);
      } else if (wh) g.effects.impact(wh.point, wh.normal, false);
      if (pellets === 1 || i % 3 === 0) g.effects.tracer(muzzle, end, 0.05);
    }
    for (const [e, a] of per) g.net?.send({ t: 'hit', bot: this.id, target: e.id, dmg: Math.round(a.dmg), head: a.head, w: this.weapon, ...(def.incendiary ? { burn: def.incendiary.burn, dps: def.incendiary.dps } : {}) });
    g.net?.send({ t: 'shot', bot: this.id, w: this.weapon, o: eye.toArray().map((v) => Math.round(v * 100) / 100), e: ends.slice(0, 9).map((v) => v.toArray().map((x) => Math.round(x * 100) / 100)) });
    g.killcamRec?.shot(this.id, muzzle, ends, this.weapon);   // the server doesn't echo our own bots' shots back to us
    g.effects.muzzle(muzzle, def.sound?.suppressed ? 0.3 : 1);
    g.audio.gunshot(def.sound, muzzle, true);
    if (this.team !== g.myTeam && !def.sound?.suppressed) g.hud.ping(pl.pos.x, pl.pos.z, 1.6);
    this.mgr.hear(eye, this.team, def.sound?.suppressed, this);
    // near-miss whiz for the host
    const me = g.player.eyePos();
    for (const end of ends) {
      const seg = end.clone().sub(eye); const len = seg.length(); seg.divideScalar(len);
      const tt = Math.max(0, Math.min(len, me.clone().sub(eye).dot(seg)));
      const c = eye.clone().addScaledVector(seg, tt);
      if (c.distanceTo(me) < 1.5 && this.team !== g.myTeam) { g.audio.whiz(c); break; }
    }
  }

  hitboxes() { return this.alive ? playerHitboxes(this.player.pos, this.player.stance, this.player.yaw) : []; }
}

// ------------------------------------------------------------------ manager
export class BotManager {
  constructor(game, difficulty = 'normal', cats = BOT_CATS) {
    this.g = game;
    this.diff = DIFF[difficulty] || DIFF.normal;
    this.guns = gunsFor(cats && cats.length ? cats : BOT_CATS);
    if (!this.guns.length) this.guns = gunsFor(BOT_CATS);
    this.bots = new Map();
    this.nav = new NavGrid(game.world);
    this.outbox = [];              // bots' states this frame, sent together (server 'bstate')
  }

  // A lane route from the map (team 1 is the mirror image of team 0), or null if the map has none. A lane with a
  // `team` (asymmetric maps) is written in world coordinates and only that team takes it.
  pickRoute(team) {
    const lanes = this.g.mapMeta?.lanes?.filter((l) => l.team === undefined || l.team === team);
    if (!lanes?.length) return null;
    let r = Math.random() * lanes.reduce((a, l) => a + l.w, 0), lane = lanes[0];
    for (const l of lanes) { r -= l.w; if (r <= 0) { lane = l; break; } }
    const own = lane.team !== undefined, m = team === 0 || own ? 1 : -1;
    // mirrored maps flip x for the other team; rotationally symmetric maps flip x and z
    const mz = this.g.mapMeta?.symmetry === 'rotate' ? m : 1;
    // points are [x, z] or [x, z, y] (y for upstairs / raised spots)
    // snap each point onto the surface there (plateau, sunken tunnels, upstairs) so arrival checks the right level
    const route = lane.pts.map(([x, z, y = 0]) => {
      const v = new THREE.Vector3(x * m, y, z * mz), n = this.nav.nodeAt(v);
      if (n >= 0) v.y = this.nav.y[n];
      return v;
    });
    if (lane.hold) { route.hold = lane.hold; route.face = new THREE.Vector3(lane.face[0] * m, 0, lane.face[1] * mz); }
    return route;
  }

  // Everyone who can be seen/shot, in one shape.
  entities() {
    const g = this.g, out = [];
    const p = g.player;
    out.push({
      id: g.myId, team: g.myTeam, alive: p.alive, pos: p.pos, get yaw() { return p.yaw; },
      head: () => p.pos.clone().add(new THREE.Vector3(0, p.eye, 0)),
      center: () => p.pos.clone().add(new THREE.Vector3(0, p.height * 0.6, 0)),
      hitboxes: () => (p.alive ? p.hitboxes() : []),
    });
    for (const r of g.remotes.values()) {
      if (r.isBot) continue;
      out.push({ id: r.id, team: r.team, alive: r.alive, pos: r.pos, get yaw() { return r.yaw; }, head: () => r.head(), center: () => r.center(), hitboxes: () => r.hitboxes() });
    }
    for (const b of this.bots.values()) {
      const bp = b.player;
      out.push({
        id: b.id, team: b.team, alive: b.alive, pos: bp.pos, get yaw() { return bp.yaw; },
        head: () => bp.pos.clone().add(new THREE.Vector3(0, bp.eye, 0)),
        center: () => bp.pos.clone().add(new THREE.Vector3(0, bp.height * 0.6, 0)),
        hitboxes: () => b.hitboxes(),
      });
    }
    return out;
  }

  // Server snapshot: create/remove bots we own, sync life state.
  sync(players) {
    const seen = new Set();
    for (const s of players) {
      if (!s.b) continue;
      seen.add(s.id);
      let b = this.bots.get(s.id);
      if (!b) { b = new Bot(this, s.id, s.n, s.tm); this.bots.set(s.id, b); }
      b.team = s.tm;
      if (!s.al && b.alive && this.g.time - (b.spawnedAt ?? 0) > 1) this.markDead(b);
    }
    for (const id of [...this.bots.keys()]) if (!seen.has(id)) this.bots.delete(id);
  }

  markDead(b) {
    b.alive = false; b.player.alive = false;
    b.respawnT = 3.5 + Math.random() * 0.8;
    b.target = null;
  }

  onKill(m) {
    const b = this.bots.get(m.victim);
    if (b) this.markDead(b);
    // killer bot forgets the target
    const k = this.bots.get(m.killer);
    if (k && k.target && k.target.id === m.victim) k.target = null;
  }

  onDamaged(m) {
    const b = this.bots.get(m.bot);
    if (!b || !b.alive) return;
    b.hurtT = this.g.time;
    if (m.fp && !b.target) {
      b.heard = new THREE.Vector3(m.fp[0], m.fp[1], m.fp[2]); b.heardT = this.g.time;
      // snap attention toward the attacker
      const d = b.heard.clone().sub(b.player.pos);
      b.player.yaw += Math.max(-0.6, Math.min(0.6, (Math.atan2(-d.x, -d.z) - b.player.yaw)));
      b.perceiveT = 0;
    }
  }

  hear(pos, team, suppressed, source) {
    // ~one lane's reach, so a fight in MID doesn't drag everyone out of LONG and the YARD
    const r = suppressed ? 10 : 28;
    for (const b of this.bots.values()) {
      if (b === source || !b.alive || b.team === team || b.target) continue;
      if (b.player.pos.distanceTo(pos) < r) { b.heard = pos.clone(); b.heardT = this.g.time; }
    }
  }

  onExplosion(kind, pos, radius, team) {
    for (const b of this.bots.values()) {
      if (!b.alive || (team !== undefined && b.team === team)) continue;   // a killstreak's flashes spare its team
      const eye = b.eye();
      const d = eye.distanceTo(pos);
      if (d > radius || !this.g.world.lineOfSight(pos.clone().add(new THREE.Vector3(0, 0.15, 0)), eye)) continue;
      if (kind === 'flash') {
        const toF = pos.clone().sub(eye).normalize();
        const facing = Math.max(0, b.player.forward().dot(new THREE.Vector3(toF.x, 0, toF.z).normalize()));
        b.blindT = Math.max(b.blindT, 2 * ((0.6 + 3 * facing) * (1 - d / radius) + 0.4));
        b.target = null;
      } else if (kind === 'stun') {
        // same as a stunned player: slowed to 45% (via the movement controller), sluggish turning and aim
        const dur = 1.5 + 3 * (1 - d / radius);
        b.slowT = Math.max(b.slowT, dur);
        b.player.stun = Math.max(b.player.stun, dur);
        b.aimErr += 10;
        b.reactT = Math.max(b.reactT, 0.5);
      }
    }
  }

  chooseSpawn(team) {
    const w = this.g.world;
    // shared spawns only once the match is live, like the player's (game.js chooseSpawn)
    let list = [...w.spawns[team], ...(this.g.phase === 'playing' ? w.spawns.any.filter((s) => s.shared) : [])];
    if (!list.length) list = w.spawns.any;
    const enemies = this.entities().filter((e) => e.alive && e.team !== team);
    let best = list[0], bestScore = -Infinity;
    for (const s of list) {
      let minD = 999;
      for (const e of enemies) minD = Math.min(minD, e.pos.distanceTo(s.p));
      const score = Math.min(minD, 60) + Math.random() * 15;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    return best;
  }

  update(dt) {
    this.stateT = (this.stateT ?? 0) - dt;
    this.beat = this.stateT <= 0;
    if (this.beat) this.stateT = 0.05;
    // Update in a fresh random order every frame. The server adds one team's bots first, so map order is team order:
    // the first bots' hits reach the server first, and when two bots kill each other in the same frame the later
    // one's hit is dropped (its shooter is already dead). A fixed order gave team 0 every such trade.
    const order = this.order || (this.order = []);
    order.length = 0;
    for (const b of this.bots.values()) order.push(b);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
    for (const b of order) {
      // another human joined: bots drop developer guns immediately
      if (this.g.devAllowed === false && isDevWeapon(b.primary)) b.pickWeapon();
      const wasAlive = b.alive;
      b.update(dt);
      if (!wasAlive && b.alive) b.spawnedAt = this.g.time;
    }
    if (this.outbox.length) { this.g.net?.send({ t: 'bstate', s: this.outbox }); this.outbox = []; }
  }

  reset() {
    for (const b of this.bots.values()) { b.alive = false; b.player.alive = false; b.respawnT = 0.3 + Math.random(); }
  }
}
