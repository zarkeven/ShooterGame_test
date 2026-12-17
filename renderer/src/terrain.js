// Heightfield terrain: a grid of columns. Every map and level-editor level now uses 0.5 m cells with smooth ground
// (smoothGround): drawn as smooth slopes, colliding per cell at the drawn height in steps the player controller walks
// up (step-up is 0.5 m), so only steep ground and real cliffs block you. (quantize, 0.4 m terraces, is the old way.)
// Cells can also carry a "roof" slab (a rock ceiling) to make caves and tunnels.
//
// Collision: merged invisible boxes (one per run of equal-height cells). Rendering: one mesh whose top surface is
// smoothed across small steps, with vertical faces only at cliffs, coloured per vertex (dirt / sand / grass / rock,
// blended between neighbouring cells) with some noise for a natural look.
import * as THREE from './three.js';

// ------------------------------------------------------------------ deterministic noise
function hash2(i, j, seed) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
export function vnoise(x, z, seed = 1) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j, seed), b = hash2(i + 1, j, seed), c = hash2(i, j + 1, seed), d = hash2(i + 1, j + 1, seed);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
export function fbm(x, z, seed = 1, oct = 3) {
  let s = 0, amp = 0.5, f = 1;
  for (let o = 0; o < oct; o++) { s += amp * vnoise(x * f, z * f, seed + o * 17); amp *= 0.5; f *= 2; }
  return s / (1 - Math.pow(0.5, oct));
}
// noise that is identical at (x, z) and (-x, -z), for rotationally symmetric maps
export const symNoise = (x, z, seed = 1, oct = 3) => (fbm(x, z, seed, oct) + fbm(-x, -z, seed, oct)) / 2;
export const rand01 = (a, b = 0, seed = 7) => hash2(Math.round(a * 97), Math.round(b * 89), seed);

export const KIND = { dirt: 0, sand: 1, grass: 2, rock: 3, gravel: 4, snow: 5, jungle: 6, mud: 7, ice: 8 };
const KIND_COLORS = [
  [0x7c, 0x64, 0x47], // dirt
  [0xb0, 0x90, 0x62], // sand
  [0x66, 0x6e, 0x3c], // dry grass
  [0x86, 0x7d, 0x70], // rock
  [0x7c, 0x75, 0x6b], // gravel (cave floor)
  [0xe4, 0xea, 0xee], // snow
  [0x3d, 0x66, 0x2c], // jungle grass
  [0x5a, 0x47, 0x32], // mud
  [0xb4, 0xcf, 0xdc], // ice
];
const ROCK_WALL = [0xa3, 0x8a, 0x68];   // warm sandstone

export class Terrain {
  constructor(x0, z0, x1, z1, cell = 1, base = -8) {
    this.x0 = x0; this.z0 = z0; this.cell = cell; this.base = base;
    this.nx = Math.round((x1 - x0) / cell); this.nz = Math.round((z1 - z0) / cell);
    const n = this.n = this.nx * this.nz;
    this.h = new Float32Array(n);
    this.rb = new Float32Array(n).fill(NaN);     // roof bottom (cave ceiling)
    this.rt = new Float32Array(n).fill(NaN);     // roof top
    this.kind = new Uint8Array(n);
  }
  // Smooth ground (level-editor levels): drawn like a background, from the heights as they are, with no terraces or
  // cliffs, while collision stays one box column per cell at the drawn height in the cell's middle, on a q m step (so
  // feet stay within a few cm of the drawn ground except on the sides of very steep slopes, which can't be walked up).
  // drawH keeps the drawn heights; h becomes the collision heights. After changing drawH, refreshSmooth(range).
  // smooth: the biggest height step between neighbouring cells that is still smoothed over. Infinity (the editor) =
  // no cliffs at all; the built-in maps pass about 1 m, so their hills and banks are smooth but cliffs, ledges and
  // trench walls stay sheer rock faces. Cave / tunnel cells (rb set) keep their floor (on q steps) for collision.
  // low: collide at the lowest drawn corner of each cell instead of its middle. The player's 0.6 m body always
  // overlaps the next cell uphill and stands on the highest one, so on a slope the middle leaves feet up to ~0.3 m
  // above the drawn ground; the lowest corner keeps them within a few cm (the built-in maps use it).
  smoothGround(q = 0.2, smooth = Infinity, { low = false } = {}) {
    this.drawH = new Float32Array(this.h); this.drawSmooth = smooth; this.smoothQ = q; this.lowCollide = low;
    for (let k = 0; k < this.n; k++) if (!Number.isNaN(this.rb[k])) { const Q = (v) => Math.round(v / q) * q; this.drawH[k] = Q(this.drawH[k]); this.rb[k] = Q(this.rb[k]); this.rt[k] = Q(this.rt[k]); }
    this.refreshSmooth(0, 0, this.nx - 1, this.nz - 1);
  }
  // collision heights for an inclusive cell range whose drawn heights changed (and one cell round: a cell's middle
  // averages its corners, which take in the cells round them)
  refreshSmooth(i0, j0, i1, j1) {
    const q = this.smoothQ;
    for (let j = Math.max(0, j0 - 1); j <= Math.min(this.nz - 1, j1 + 1); j++) for (let i = Math.max(0, i0 - 1); i <= Math.min(this.nx - 1, i1 + 1); i++) {
      const k = j * this.nx + i;
      if (!Number.isNaN(this.rb[k])) { this.h[k] = this.drawH[k]; continue; }
      const x = this.cx(i), z = this.cz(j), e = this.cell * 0.49;
      const y = this.lowCollide ? Math.min(this.surfaceY(x - e, z - e), this.surfaceY(x + e, z - e), this.surfaceY(x + e, z + e), this.surfaceY(x - e, z + e)) : this.surfaceY(x, z);
      this.h[k] = Math.round(y / q) * q;
    }
  }
  // Lowest drawn ground under a w × d footprint centred on x, z (corners and middle): stand things on it so their
  // downhill side doesn't float.
  groundUnder(x, z, w = 0, d = 0) {
    let lo = Infinity;
    for (const [a, b] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const y = this.surfaceY(x + a * w / 2, z + b * d / 2);
      if (y !== null) lo = Math.min(lo, y);
    }
    return lo === Infinity ? this.heightAt(x, z) : lo;
  }
  cx(i) { return this.x0 + (i + 0.5) * this.cell; }
  cz(j) { return this.z0 + (j + 0.5) * this.cell; }
  at(x, z) {
    const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
  }
  heightAt(x, z) { const k = this.at(x, z); return k < 0 ? 0 : this.h[k]; }
  // Height of the drawn ground at x, z: the top surface buildMesh makes (corners averaged with neighbours within
  // `smooth`, each cell split along its (i,j)-(i+1,j+1) diagonal). null outside the grid or on a skipped cell.
  surfaceY(x, z, smooth = this.drawSmooth ?? 0.45) {
    const { nx, nz, cell, x0, z0, rt } = this, h = this.drawH || this.h;
    const fx = (x - x0) / cell, fz = (z - z0) / cell, i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= nx || j >= nz || this.skip?.(i, j)) return null;
    const top = (k) => (Number.isNaN(rt[k]) ? h[k] : rt[k]);
    const t = top(j * nx + i);
    const corner = (vi, vj) => {
      let s = 0, n = 0;
      for (let dj = -1; dj <= 0; dj++) for (let di = -1; di <= 0; di++) {
        const ii = vi + di, jj = vj + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= nz || this.skip?.(ii, jj)) continue;
        const tt = top(jj * nx + ii);
        if (Math.abs(tt - t) <= smooth) { s += tt; n++; }
      }
      return n ? s / n : t;
    };
    const u = fx - i, v = fz - j;
    const c0 = corner(i, j), c1 = corner(i + 1, j), c2 = corner(i + 1, j + 1), c3 = corner(i, j + 1);
    return u >= v ? c0 + (c1 - c0) * u + (c2 - c1) * v : c0 + (c2 - c3) * u + (c3 - c0) * v;
  }

  // Apply a layer. `fn(x, z, k)` works in canonical coordinates and returns {h?, kind?, rb?, rt?} or null.
  // With `sym`, it is evaluated at the cell and at its 180-degree rotation, so the map stays rotationally symmetric.
  layer(fn, sym = true) {
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const k = j * this.nx + i, x = this.cx(i), z = this.cz(j);
      let r = fn(x, z, k);
      if (sym) {
        const r2 = fn(-x, -z, k);
        if (!r || (r2 && (r2.h ?? -1e9) > (r.h ?? -1e9))) r = r2 || r;
      }
      if (!r) continue;
      if (r.h !== undefined) this.h[k] = r.h;
      if (r.kind !== undefined) this.kind[k] = r.kind;
      if (r.rb !== undefined) { this.rb[k] = r.rb; this.rt[k] = r.rt; }
    }
  }

  quantize(q = 0.4) {
    const Q = (v) => Math.round(v / q) * q;
    for (let k = 0; k < this.n; k++) {
      this.h[k] = Q(this.h[k]);
      if (!Number.isNaN(this.rb[k])) { this.rb[k] = Q(this.rb[k]); this.rt[k] = Q(this.rt[k]); }
    }
  }

  // ------------------------------------------------------------------ collision
  addColliders(world) {
    const { nx, nz, cell, x0, z0 } = this;
    const greedy = (keyOf, emit) => {
      const used = new Uint8Array(this.n);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (used[k]) continue;
        const key = keyOf(k);
        if (key === null) { used[k] = 1; continue; }
        let w = 1;
        while (i + w < nx && !used[k + w] && keyOf(k + w) === key) w++;
        let d = 1;
        grow: while (j + d < nz) {
          for (let a = 0; a < w; a++) { const kk = (j + d) * nx + i + a; if (used[kk] || keyOf(kk) !== key) break grow; }
          d++;
        }
        for (let b = 0; b < d; b++) for (let a = 0; a < w; a++) used[(j + b) * nx + i + a] = 1;
        emit(x0 + i * cell, z0 + j * cell, x0 + (i + w) * cell, z0 + (j + d) * cell, k);
      }
    };
    const push = (ax, ay, az, bx, by, bz) => world.boxes.push({ min: new THREE.Vector3(ax, ay, az), max: new THREE.Vector3(bx, by, bz), surface: 'rock', glass: false, terrain: true });
    greedy((k) => this.h[k].toFixed(2), (ax, az, bx, bz, k) => push(ax, this.base, az, bx, this.h[k], bz));
    greedy((k) => (Number.isNaN(this.rb[k]) ? null : this.rb[k].toFixed(2) + '/' + this.rt[k].toFixed(2)), (ax, az, bx, bz, k) => push(ax, this.rb[k], az, bx, this.rt[k], bz));
  }

  // ------------------------------------------------------------------ rendering
  // region (optional): {i0, j0, i1, j1} (cell range, i1/j1 exclusive) draws only those cells, so an editor can keep the
  // terrain in chunks and rebuild just the ones a brush touched. Each cell draws its own top and its east / south
  // edges, so chunks side by side join without gaps or overlaps. material: share one between chunks.
  // opts: skip(i, j) leaves cells out (a hole); smooth = height difference still smoothed across (default 0.45, the
  // walkable terraces; Infinity = no cliffs at all); skirt: true drops a rock face to the base along every edge whose
  // neighbour isn't drawn (grid edge or skipped), so two terrains meeting at a seam never show a gap.
  buildMesh(region = null, material = null, opts = {}) {
    const { nx, nz, cell, x0, z0, h, rb, rt } = this, D = this.drawH || h;
    const top = (k) => (Number.isNaN(rt[k]) ? D[k] : rt[k]);
    const SMOOTH = opts.smooth ?? this.drawSmooth ?? 0.45;
    const skipK = opts.skip ? (k) => opts.skip(k % nx, Math.floor(k / nx)) : () => false;
    const ri0 = region ? Math.max(0, region.i0) : 0, rj0 = region ? Math.max(0, region.j0) : 0;
    const ri1 = region ? Math.min(nx, region.i1) : nx, rj1 = region ? Math.min(nz, region.j1) : nz;
    // corners are needed for the region plus one cell east and south (the edges a cell draws use its neighbour's)
    const ci1 = Math.min(nx, ri1 + 1), cj1 = Math.min(nz, rj1 + 1), cw = ci1 - ri0;
    const cOf = (k) => { const i = k % nx, j = (k - i) / nx; return ((j - rj0) * cw + (i - ri0)) * 4; };
    // corner heights for each cell's top surface: average with neighbours on the same walkable slope
    const corner = new Float32Array(cw * (cj1 - rj0) * 4);   // order: (i,j) (i+1,j) (i+1,j+1) (i,j+1)
    // and the ground colour at each of those corners: the painted kinds of the same cells blended, so patches of
    // grass / dirt / snow fade into each other instead of showing every cell's square edge
    const cornerRGB = new Float32Array(cw * (cj1 - rj0) * 12);
    const cellsAt = (vi, vj) => {                  // cells touching grid vertex (vi, vj)
      const out = [];
      for (const [di, dj] of [[-1, -1], [0, -1], [0, 0], [-1, 0]]) {
        const i = vi + di, j = vj + dj;
        if (i >= 0 && j >= 0 && i < nx && j < nz && !skipK(j * nx + i)) out.push(j * nx + i);
      }
      return out;
    };
    for (let j = rj0; j < cj1; j++) for (let i = ri0; i < ci1; i++) {
      const k = j * nx + i, t = top(k), o = cOf(k);
      const vs = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      for (let c = 0; c < 4; c++) {
        let s = 0, n = 0, r = 0, g = 0, b = 0;
        for (const kk of cellsAt(vs[c][0], vs[c][1])) {
          const tt = top(kk); if (Math.abs(tt - t) > SMOOTH) continue;
          const kc = KIND_COLORS[this.kind[kk]];
          s += tt; n++; r += kc[0]; g += kc[1]; b += kc[2];
        }
        corner[o + c] = n ? s / n : t;
        const kc = KIND_COLORS[this.kind[k]], oc = (o + c) * 3;
        cornerRGB[oc] = n ? r / n : kc[0]; cornerRGB[oc + 1] = n ? g / n : kc[1]; cornerRGB[oc + 2] = n ? b / n : kc[2];
      }
    }
    const pos = [], col = [];
    const tint = (rgb, x, y, z, k = 1) => {
      const n = 0.82 + 0.3 * vnoise(x * 0.35, z * 0.35 + y * 0.2, 5) + 0.08 * vnoise(x * 2.1, z * 2.1, 9);
      // the palette is written as screen (sRGB) colours; vertex colours are linear, so convert
      const lin = (c) => Math.pow(Math.min(1, c), 2.2);
      return [lin(rgb[0] / 255 * n * k), lin(rgb[1] / 255 * n * k), lin(rgb[2] / 255 * n * k)];
    };
    const tri = (a, b, c, ca, cb, cc) => { pos.push(...a, ...b, ...c); col.push(...ca, ...cb, ...cc); };
    const quad = (a, b, c, d, rgbOf) => {
      const ca = rgbOf(a), cb = rgbOf(b), cc = rgbOf(c), cd = rgbOf(d);
      tri(a, b, c, ca, cb, cc); tri(a, c, d, ca, cc, cd);
    };
    // (tops use the painted kinds however steep the ground: smooth ground used to turn rock past 45 degrees, and the
    // rock's strata, sampled only at the cell corners, came out as dark zigzag stripes up tall hills)
    // sandstone faces: horizontal strata plus blotches
    const wallColor = (p) => {
      const strata = 0.86 + 0.14 * Math.sin(p[1] * 2.6 + 3 * vnoise(p[0] * 0.15, p[2] * 0.15, 4));
      return tint(this.wallColor || ROCK_WALL, p[0], p[1], p[2], strata * (0.78 + 0.3 * vnoise(p[0] * 0.5 + p[1], p[2] * 0.5, 6)));
    };
    for (let j = rj0; j < rj1; j++) for (let i = ri0; i < ri1; i++) {
      const k = j * nx + i;
      if (skipK(k)) continue;
      const ax = x0 + i * cell, az = z0 + j * cell, bx = ax + cell, bz = az + cell;
      const c = corner.subarray(cOf(k), cOf(k) + 4), cc = cornerRGB.subarray(cOf(k) * 3, cOf(k) * 3 + 12);
      const pa = [ax, c[0], az], pb = [bx, c[1], az], pc = [bx, c[2], bz], pd = [ax, c[3], bz];
      const ta = tint(cc.subarray(0, 3), ...pa), tb = tint(cc.subarray(3, 6), ...pb), tc = tint(cc.subarray(6, 9), ...pc), td = tint(cc.subarray(9, 12), ...pd);
      tri(pa, pb, pc, ta, tb, tc); tri(pa, pc, pd, ta, tc, td);
      if (!Number.isNaN(rb[k])) {
        // cave: floor and ceiling
        const gc = (p) => tint(KIND_COLORS[KIND.gravel], p[0], p[1], p[2], 0.55);
        quad([ax, h[k], az], [bx, h[k], az], [bx, h[k], bz], [ax, h[k], bz], gc);
        quad([ax, rb[k], az], [bx, rb[k], az], [bx, rb[k], bz], [ax, rb[k], bz], (p) => tint(this.wallColor || ROCK_WALL, p[0], p[1], p[2], 0.35));
      }
    }
    // vertical faces between neighbouring columns
    const solid = (k) => (Number.isNaN(rb[k]) ? [[this.base, D[k]]] : [[this.base, D[k]], [rb[k], rt[k]]]);
    const minus = (a, b) => {               // interval set a minus interval set b
      let out = a.map((s) => [...s]);
      for (const [b0, b1] of b) {
        const next = [];
        for (const [a0, a1] of out) {
          if (b1 <= a0 || b0 >= a1) { next.push([a0, a1]); continue; }
          if (b0 > a0) next.push([a0, b0]);
          if (b1 < a1) next.push([b1, a1]);
        }
        out = next;
      }
      return out.filter(([p, q]) => q - p > 0.01);
    };
    const edge = (kA, kB, p1, p2, cA1, cA2, cB1, cB2) => {
      // a cave or tunnel on either side: draw only the solid parts (floor step, rock above the opening). Joining the
      // tops like a cliff would cover the cave mouth with a wall you can walk through but not see through
      if (!Number.isNaN(rb[kA]) || !Number.isNaN(rb[kB])) {
        const caveWall = (p) => tint(this.wallColor || ROCK_WALL, p[0], p[1], p[2], 0.42 + 0.12 * vnoise(p[0] * 0.6, p[1] * 1.3 + p[2] * 0.6, 8));
        // where the two top surfaces were smoothed into one, nothing above it is a face (it would poke through)
        const joined = Math.abs(cA1 - cB1) < 0.01 && Math.abs(cA2 - cB2) < 0.01, cap = joined ? Math.min(cA1, cA2) : Infinity;
        for (let [y0, y1] of [...minus(solid(kA), solid(kB)), ...minus(solid(kB), solid(kA))]) {
          y1 = Math.min(y1, cap);
          if (y1 <= this.base + 0.01 || y1 - y0 < 0.01) continue;
          quad([p1[0], y0, p1[1]], [p2[0], y0, p2[1]], [p2[0], y1, p2[1]], [p1[0], y1, p1[1]], y1 >= Math.max(top(kA), top(kB)) - 0.01 ? wallColor : caveWall);   // rock face outside, darker inside
        }
        return;
      }
      // top surfaces: join the two edges where they don't meet (cliffs)
      if (Math.abs(cA1 - cB1) > 0.01 || Math.abs(cA2 - cB2) > 0.01) {
        quad([p1[0], cA1, p1[1]], [p2[0], cA2, p2[1]], [p2[0], cB2, p2[1]], [p1[0], cB1, p1[1]], wallColor);
      }
      // below the top: solid on one side, open (cave) on the other
      const tA = top(kA), tB = top(kB);
      const lo = Math.min(tA, tB);
      const clip = (iv) => iv.map(([p, q]) => [p, Math.min(q, lo)]).filter(([p, q]) => q - p > 0.01);
      const faces = [...clip(minus(solid(kA), solid(kB))), ...clip(minus(solid(kB), solid(kA)))];
      // faces below the top are cave walls: much darker rock
      const caveWall = (p) => tint(this.wallColor || ROCK_WALL, p[0], p[1], p[2], 0.42 + 0.12 * vnoise(p[0] * 0.6, p[1] * 1.3 + p[2] * 0.6, 8));
      for (const [y0, y1] of faces) {
        if (y1 <= this.base + 0.01) continue;
        quad([p1[0], y0, p1[1]], [p2[0], y0, p2[1]], [p2[0], y1, p2[1]], [p1[0], y1, p1[1]], caveWall);
      }
    };
    const base = this.base;
    const skirtFace = (p1, p2, y1, y2) => quad([p1[0], y1, p1[1]], [p2[0], y2, p2[1]], [p2[0], base, p2[1]], [p1[0], base, p1[1]], wallColor);
    const open = (i, j) => i < 0 || j < 0 || i >= nx || j >= nz || skipK(j * nx + i);   // neighbour not drawn here
    for (let j = rj0; j < rj1; j++) for (let i = ri0; i < ri1; i++) {
      const k = j * nx + i, c = corner.subarray(cOf(k), cOf(k) + 4);
      if (skipK(k)) continue;
      const ax = x0 + i * cell, az = z0 + j * cell, bx = ax + cell, bz = az + cell;
      if (opts.skirt) {
        if (open(i - 1, j)) skirtFace([ax, az], [ax, bz], c[0], c[3]);
        if (open(i, j - 1)) skirtFace([ax, az], [bx, az], c[0], c[1]);
        if (open(i + 1, j)) skirtFace([bx, az], [bx, bz], c[1], c[2]);
        if (open(i, j + 1)) skirtFace([ax, bz], [bx, bz], c[3], c[2]);
      }
      if (i + 1 < nx && !skipK(k + 1)) {                     // east edge, shared with (i+1, j): its corners 0 and 3
        const kB = k + 1, d = corner.subarray(cOf(kB), cOf(kB) + 4);
        edge(k, kB, [bx, az], [bx, bz], c[1], c[2], d[0], d[3]);
      }
      if (j + 1 < nz && !skipK(k + nx)) {   // south edge, shared with (i, j+1): its corners 0 and 1
        const kB = k + nx, d = corner.subarray(cOf(kB), cOf(kB) + 4);
        edge(k, kB, [ax, bz], [bx, bz], c[3], c[2], d[0], d[1]);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material || terrainMaterial());
    mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  }

  // small top-down image for the minimap (1 px per cell)
  minimapCanvas() {
    const c = document.createElement('canvas'); c.width = this.nx; c.height = this.nz;
    const ctx = c.getContext('2d'); const img = ctx.createImageData(this.nx, this.nz);
    for (let k = 0; k < this.n; k++) {
      const t = Number.isNaN(this.rt[k]) ? this.h[k] : this.rt[k];
      let v = Math.max(0, Math.min(1, (t + 2) / 10));
      const i = k % this.nx, j = Math.floor(k / this.nx);
      const nb = [k - 1, k + 1, k - this.nx, k + this.nx].filter((q) => q >= 0 && q < this.n && Math.abs((q % this.nx) - i) <= 1);
      const cliff = nb.some((q) => Math.abs((Number.isNaN(this.rt[q]) ? this.h[q] : this.rt[q]) - t) > 1.0);
      const g = cliff ? 40 : 70 + v * 150;
      const o = k * 4;
      img.data[o] = g; img.data[o + 1] = g * 0.97; img.data[o + 2] = g * 0.9; img.data[o + 3] = cliff ? 230 : 150;
      if (!Number.isNaN(this.rb[k])) { img.data[o] = 60; img.data[o + 1] = 52; img.data[o + 2] = 40; }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  build(world, meshOpts) {
    this.addColliders(world);
    const mesh = this.buildMesh(null, null, meshOpts);
    world.group.add(mesh);
    world.mapImage = { canvas: this.minimapCanvas(), x0: this.x0, z0: this.z0, w: this.nx * this.cell, h: this.nz * this.cell };
    world.terrain = this;
    return mesh;
  }
}

export const terrainMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.96, metalness: 0, side: THREE.DoubleSide });

// ------------------------------------------------------------------ natural props
const rockMats = new Map();
function rockMat(color) {
  if (!rockMats.has(color)) rockMats.set(color, new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 1, metalness: 0 }));
  return rockMats.get(color);
}
// An irregular boulder drawn over an axis-aligned collision box (box is a bit smaller than the visual).
export function boulder(world, x, y, z, w, h, d, seed = 1, color = 0x8f877b, collide = true) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const p = geo.attributes.position;
  for (let v = 0; v < p.count; v++) {
    const vx = p.getX(v), vy = p.getY(v), vz = p.getZ(v);
    const n = 0.78 + 0.4 * hash2(Math.round(vx * 50) + seed * 7, Math.round(vz * 50 + vy * 31), seed);
    p.setXYZ(v, vx * n, vy < -0.4 ? -0.9 : vy * n, vz * n);   // flattish bottom so it sits on the ground
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, rockMat(color));
  m.scale.set(w / 2 * 1.08, h / 2 * 1.08, d / 2 * 1.08);
  m.position.set(x, y + h / 2, z);
  m.rotation.y = hash2(seed, 3, 11) * Math.PI;
  m.castShadow = true; m.receiveShadow = true;
  world.group.add(m);
  if (collide) world.box(x, y, z, w * 0.9, h * 0.96, d * 0.9, 'rock', { invisible: true });
  return m;
}

// Birch-like tree: thin pale trunk (collides) with a few clumps of autumn foliage (doesn't).
// style: 'birch' (default, autumn), 'pine' (dark cones, optional snow caps: snow = true), 'jungle' (broad canopy)
export function tree(world, x, y, z, height = 8, seed = 1, style = 'birch', snow = false) {
  if (style === 'pine' || style === 'jungle') return styledTree(world, x, y, z, height, seed, style, snow);
  const g = new THREE.Group(); g.position.set(x, y, z);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, height, 6), rockMat(0xe3ded3));
  trunk.position.y = height / 2; g.add(trunk);
  for (let b = 0; b < 4; b++) {             // dark bark marks
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.12, 6), rockMat(0x2f2c28));
    band.position.y = 1 + b * height / 5 + hash2(seed, b, 3); g.add(band);
  }
  const leaves = [0xc99a3a, 0xd8b04c, 0x93a248, 0xb7782c];
  for (let c = 0; c < 4; c++) {
    const r = 1.1 + hash2(seed, c, 5) * 0.9;
    const f = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), rockMat(leaves[(seed + c) % leaves.length]));
    f.position.set((hash2(seed, c, 7) - 0.5) * 1.8, height * (0.62 + c * 0.11), (hash2(seed, c, 9) - 0.5) * 1.8);
    f.scale.y = 1.3;
    g.add(f);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  world.group.add(g);
  world.box(x, y, z, 0.3, height * 0.85, 0.3, 'wall', { invisible: true });
}

function styledTree(world, x, y, z, height, seed, style, snow) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  if (style === 'pine') {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, height * 0.5, 6), rockMat(0x4a3526));
    trunk.position.y = height * 0.25; g.add(trunk);
    for (let c = 0; c < 3; c++) {
      const r = (1.7 - c * 0.45) * (0.9 + hash2(seed, c, 4) * 0.3), h = height * 0.36;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), rockMat(snow && c === 2 ? 0xdfe7ea : [0x24452c, 0x2c5232, 0x1f3d27][c]));
      cone.position.y = height * (0.32 + c * 0.22); cone.rotation.y = seed + c; g.add(cone);
      if (snow && c < 2) { const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.75, h * 0.35, 7), rockMat(0xe6ecef)); cap.position.y = cone.position.y + h * 0.3; g.add(cap); }
    }
  } else {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.35, height, 7), rockMat(0x5a4a36));
    trunk.position.y = height / 2; g.add(trunk);
    const greens = [0x2f5a24, 0x3a6b2a, 0x284d20, 0x447a30];
    for (let c = 0; c < 5; c++) {
      const r = 1.6 + hash2(seed, c, 5) * 1.2;
      const f = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), rockMat(greens[(seed + c) % greens.length]));
      f.position.set((hash2(seed, c, 7) - 0.5) * 3, height * (0.82 + hash2(seed, c, 2) * 0.2), (hash2(seed, c, 9) - 0.5) * 3);
      f.scale.y = 0.6; g.add(f);
    }
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  world.group.add(g);
  world.box(x, y, z, style === 'jungle' ? 0.55 : 0.35, height * 0.85, style === 'jungle' ? 0.55 : 0.35, 'wall', { invisible: true });
}

// Low scrub bush (decoration only).
export function bush(world, x, y, z, s = 1, seed = 1) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7 * s, 0), rockMat([0x6f7a3c, 0x7d7a45, 0x5f6b38][seed % 3]));
  m.position.set(x, y + 0.35 * s, z); m.scale.set(1.3, 0.7, 1.1);
  m.rotation.y = seed;
  m.receiveShadow = true;
  world.group.add(m);
  // tracked so a bush someone camps in can be cleared away (see Game.updateBushes)
  (world.bushes ||= []).push({ obj: m, x, y, z, r: 0.84 * s, top: y + 0.84 * s, base: m.scale.clone(), occT: 0, leftT: 99, vis: 1 });
}

// Hanging cave lamp: warm point light + bulb.
export function lamp(world, x, y, z, intensity = 6) {
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe2a8 }));
  bulb.position.set(x, y, z); world.group.add(bulb);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.25, 10, 1, true), rockMat(0x2a2a2a));
  shade.material.side = THREE.DoubleSide;
  shade.position.set(x, y + 0.12, z); world.group.add(shade);
  const l = new THREE.PointLight(0xffc98a, intensity, 14, 1.6);
  l.position.set(x, y - 0.1, z); world.group.add(l);
}
