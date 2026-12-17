// Trench warfare set pieces (Ashfield Line, map_trench.js; written to be reused by other maps or the level editor):
// plank / corrugated-iron / wattle revetments on posts, sandbag parapets, duckboards, timber firing steps, dugout
// frames, linings and ceilings, ladders, barbed-wire belts, shattered trees, crater dressing, ammo crates and a
// derelict rhomboid tank ("landship").
//
// Same look as the terrain, buildings and vehicles: no textures, flat-shaded vertex colours with the terrain's soft
// noise. Everything goes into ONE TrenchArt batch, merged into one mesh per material (matte, metal, wire, water), so a
// whole map's dressing is four draw calls. No lights.
//
// Visual only. Collision comes from the terrain (trench walls are its cliffs, dugouts its roofed cells) and from the
// invisible boxes the trenchKit helpers add next to the art (sandbags, firing steps, trees, crates, the tank; barbed
// wire is a tall player clip, so bullets and sight go through it). Revetments sit 1-6 cm off the cliff faces, posts
// 4-15 cm.
//
//   const A = new TrenchArt();
//   dressTrenches(T, mask, A);            // from the terrain: revetments, duckboards, water, dugout linings / frames
//   const k = trenchKit(world, s, A, T);  // symmetric helpers adding collision + art: k.sandbags, k.step, k.wire ...
//   world.group.add(A.build());
import * as THREE from './three.js';
import { vnoise } from './terrain.js';

// ------------------------------------------------------------------ colours and materials
const lin = (c) => Math.pow(Math.min(1, Math.max(0, c)), 2.2);
export const rgb = (hex, k = 1) => [lin(((hex >> 16) & 255) / 255 * k), lin(((hex >> 8) & 255) / 255 * k), lin((hex & 255) / 255 * k)];
const soft = (x, y, z) => 0.86 + 0.22 * vnoise(x * 0.35, z * 0.35 + y * 0.2, 5) + 0.06 * vnoise(x * 2.1 + y * 0.7, z * 2.1, 9);
// a colour function: hex times k with the terrain's soft noise; darker (mud splash) within 0.6 m above wetY
export const tone = (hex, k = 1, wetY = null, wetK = 0.4) => (x, y, z) => {
  let f = k * soft(x, y, z);
  if (wetY !== null && y < wetY + 0.6) f *= 1 - wetK * Math.min(1, (wetY + 0.6 - y) / 0.6);
  return rgb(hex, f);
};
function ih(a, b = 0, c = 0) {
  let h = (Math.imul(Math.round(a) | 0, 374761393) + Math.imul(Math.round(b) | 0, 668265263) + Math.imul(Math.round(c) | 0, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
const clamp = (v, a, b) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));

export const PAL = {
  wood: 0x7d654a, woodDark: 0x54432f, woodPale: 0x9c8667, wattle: 0x6e5c3f,
  iron: 0x6d5544, ironGrey: 0x6f6a63, bag: 0x9a8a63, bagWet: 0x6f6249,
  wire: 0x3b3029, picket: 0x3a322b, mud: 0x4d3d2c, water: 0x37352c,
  bark: 0x433931, splinter: 0xa08b6c, tank: 0x5b5942, crate: 0x5f5a3c,
};

const MATS = new Map();
function mat(name) {
  let m = MATS.get(name);
  if (m) return m;
  const base = { vertexColors: true, flatShading: true, side: THREE.DoubleSide };
  m = {
    matte: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.95, metalness: 0 }),
    metal: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.62, metalness: 0.35 }),
    wire: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.55, metalness: 0.4 }),
    water: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.07, metalness: 0.15 }),
  }[name]();
  MATS.set(name, m);
  return m;
}

// ------------------------------------------------------------------ the batch
const GEO = new Map();
// a unit cylinder (radius 1 at the bottom, `top` at the top, height 1 centred), non-indexed, cached
function cylGeo(seg, top = 1) {
  const key = seg + '|' + top.toFixed(2);
  if (!GEO.has(key)) GEO.set(key, new THREE.CylinderGeometry(top, 1, 1, seg, 1).toNonIndexed());
  return GEO.get(key);
}
const rockGeo = () => GEO.get('rock') || (GEO.set('rock', new THREE.IcosahedronGeometry(1, 0).toNonIndexed()), GEO.get('rock'));
const _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

export class TrenchArt {
  constructor() { this.parts = new Map(); this.M = null; }      // M: an optional Matrix4 applied to everything added
  tri(m, col, a, b, c) {
    let p = this.parts.get(m);
    if (!p) this.parts.set(m, (p = { pos: [], col: [] }));
    for (let v of [a, b, c]) {
      if (this.M) { _v.set(v[0], v[1], v[2]).applyMatrix4(this.M); v = [_v.x, _v.y, _v.z]; }
      p.pos.push(v[0], v[1], v[2]);
      const k = typeof col === 'function' ? col(v[0], v[1], v[2]) : col;
      p.col.push(k[0], k[1], k[2]);
    }
  }
  quad(m, col, a, b, c, d) { this.tri(m, col, a, b, c); this.tri(m, col, a, c, d); }
  // six-sided solid from 8 corners: bottom face then top face, each in ring order
  hull(m, col, c, bottom = true) {
    const [b0, b1, b2, b3, t0, t1, t2, t3] = c;
    if (bottom) this.quad(m, col, b0, b1, b2, b3);
    this.quad(m, col, t0, t1, t2, t3);
    this.quad(m, col, b0, b1, t1, t0); this.quad(m, col, b1, b2, t2, t1);
    this.quad(m, col, b2, b3, t3, t2); this.quad(m, col, b3, b0, t0, t3);
  }
  box(m, col, x0, y0, z0, x1, y1, z1, bottom = true) {
    [x0, x1] = [Math.min(x0, x1), Math.max(x0, x1)]; [y0, y1] = [Math.min(y0, y1), Math.max(y0, y1)]; [z0, z1] = [Math.min(z0, z1), Math.max(z0, z1)];
    this.hull(m, col, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], bottom);
  }
  // a square-section beam from p0 to p1 (w across, d the other way)
  beam(m, col, p0, p1, w, d) {
    const u = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).normalize();
    const v = new THREE.Vector3().crossVectors(u, _up);
    if (v.lengthSq() < 1e-6) v.set(1, 0, 0); else v.normalize();
    const t = new THREE.Vector3().crossVectors(v, u);
    const ring = (p) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [p[0] + v.x * a * w / 2 + t.x * b * d / 2, p[1] + v.y * a * w / 2 + t.y * b * d / 2, p[2] + v.z * a * w / 2 + t.z * b * d / 2]);
    this.hull(m, col, [...ring(p0), ...ring(p1)]);
  }
  // a thin triangular strand (wire) from a to b, no caps
  strand(m, col, a, b, r) {
    const u = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const v = new THREE.Vector3().crossVectors(u, Math.abs(u.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : _up).normalize();
    const w = new THREE.Vector3().crossVectors(u, v);
    const off = [0, 2.094, 4.189].map((t) => [v.x * Math.cos(t) * r + w.x * Math.sin(t) * r, v.y * Math.cos(t) * r + w.y * Math.sin(t) * r, v.z * Math.cos(t) * r + w.z * Math.sin(t) * r]);
    for (let i = 0; i < 3; i++) {
      const o0 = off[i], o1 = off[(i + 1) % 3];
      this.quad(m, col, [a[0] + o0[0], a[1] + o0[1], a[2] + o0[2]], [b[0] + o0[0], b[1] + o0[1], b[2] + o0[2]], [b[0] + o1[0], b[1] + o1[1], b[2] + o1[2]], [a[0] + o1[0], a[1] + o1[1], a[2] + o1[2]]);
    }
  }
  // a non-indexed geometry placed by a matrix
  geo(m, col, g, mtx) {
    const p = g.attributes.position, pts = [];
    for (let i = 0; i < p.count; i++) { _v.fromBufferAttribute(p, i).applyMatrix4(mtx); pts.push([_v.x, _v.y, _v.z]); }
    for (let i = 0; i + 2 < pts.length; i += 3) this.tri(m, col, pts[i], pts[i + 1], pts[i + 2]);
  }
  // a (tapered) cylinder from p0 (radius r0) to p1 (radius r1)
  cyl(m, col, p0, p1, r0, r1 = r0, seg = 7) {
    const d = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), len = d.length();
    if (len < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(_up, d.clone().divideScalar(len));
    const mtx = new THREE.Matrix4().compose(new THREE.Vector3((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2), q, new THREE.Vector3(r0, len, r0));
    this.geo(m, col, cylGeo(seg, r1 / r0), mtx);
  }
  rock(m, col, x, y, z, sx, sy, sz, rot = 0) {
    this.geo(m, col, rockGeo(), new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot * 0.7, rot, rot * 0.4)), new THREE.Vector3(sx, sy, sz)));
  }
  // an extruded convex polygon: profile [[x, y]...] in the xy plane, from z0 to z1
  prism(m, col, prof, z0, z1) {
    const n = prof.length;
    for (let i = 1; i + 1 < n; i++) for (const z of [z0, z1]) this.tri(m, col, [prof[0][0], prof[0][1], z], [prof[i][0], prof[i][1], z], [prof[i + 1][0], prof[i + 1][1], z]);
    for (let i = 0; i < n; i++) {
      const a = prof[i], b = prof[(i + 1) % n];
      this.quad(m, col, [a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]);
    }
  }
  build() {
    const g = new THREE.Group();
    g.name = 'trench-art';
    for (const [m, p] of this.parts) {
      if (!p.pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3));
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat(m));
      mesh.castShadow = m === 'matte' || m === 'metal';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      g.add(mesh);
    }
    return g;
  }
}

// ------------------------------------------------------------------ revetments
// A revetted face: an axis-aligned run of wall segments. o: 'x' (the wall runs along x at z = c) or 'z' (along z at
// x = c); n: +1 / -1, the side the trench is on; segs: [{a0, a1, b0, b1, t0, t1}] contiguous along the run (a = the
// coordinate along the wall; bottom b and top t heights at a0 and a1, so ramps get sloping panels).
// style: 'planks' (horizontal boards), 'iron' (corrugated sheets on walers), 'wattle' (woven hurdles on stakes),
// 'lining' (a dugout's vertical boards and frame legs).
export function revetment(A, o, c, n, segs, style = 'planks', seed = 0) {
  if (!segs.length) return;
  const P = (a, y, off) => (o === 'x' ? [a, y, c + n * off] : [c + n * off, y, a]);
  const boxAO = (a0, a1, y0, y1, f0, f1, col) => (o === 'x' ? A.box('matte', col, a0, y0, c + n * f0, a1, y1, c + n * f1) : A.box('matte', col, c + n * f0, y0, a0, c + n * f1, y1, a1));
  const lerp = (p, q, f) => p + (q - p) * f;
  // split the segments at multiples of `step` so a board / sheet / rib keeps one colour along its length
  const pieces = (step) => {
    const out = [];
    for (const s of segs) {
      let a = s.a0;
      while (a < s.a1 - 1e-6) {
        const idx = Math.floor(a / step + 1e-6), nb = Math.min(s.a1, (idx + 1) * step);
        const f0 = (a - s.a0) / (s.a1 - s.a0), f1 = (nb - s.a0) / (s.a1 - s.a0);
        out.push({ a0: a, a1: nb, b0: lerp(s.b0, s.b1, f0), b1: lerp(s.b0, s.b1, f1), t0: lerp(s.t0, s.t1, f0), t1: lerp(s.t0, s.t1, f1), idx });
        a = nb;
      }
    }
    return out;
  };
  // a quad clamped between the piece's bottom and top lines; returns its corner heights or null
  const band = (m, col, q, ya, yb, off) => {
    const l0 = clamp(ya, q.b0, q.t0), h0 = clamp(yb, q.b0, q.t0), l1 = clamp(ya, q.b1, q.t1), h1 = clamp(yb, q.b1, q.t1);
    if (h0 - l0 < 0.006 && h1 - l1 < 0.006) return null;
    A.quad(m, col, P(q.a0, l0, off), P(q.a1, l1, off), P(q.a1, h1, off), P(q.a0, h0, off));
    return [l0, h0, l1, h1];
  };
  const at = (a) => {                // bottom / top at a along the run
    for (const s of segs) if (a >= s.a0 - 1e-6 && a <= s.a1 + 1e-6) { const f = (a - s.a0) / (s.a1 - s.a0); return [lerp(s.b0, s.b1, f), lerp(s.t0, s.t1, f)]; }
    return [segs[0].b0, segs[0].t0];
  };
  const A0 = segs[0].a0, A1 = segs[segs.length - 1].a1;
  const wet = Math.min(...segs.map((s) => Math.min(s.b0, s.b1)));
  const post = (a, w, f0, f1, extra, col) => { const [b, t] = at(a); if (t - b > 0.3) boxAO(a - w / 2, a + w / 2, b - 0.08, t + extra, f0, f1, col); };
  const postCol = tone(PAL.woodDark, 1, wet, 0.3);
  if (style === 'planks') {
    const PW = 1.8, RH = 0.22;
    for (const q of pieces(PW)) {
      for (let r = Math.floor(Math.min(q.b0, q.b1) / RH); r * RH < Math.max(q.t0, q.t1); r++) {
        const hh = ih(q.idx, r, seed);
        if (hh < 0.03) continue;                                     // a missing board: the mud wall shows
        const off = 0.03 + 0.025 * ih(q.idx, r, seed + 1);
        const col = tone(hh < 0.12 ? PAL.woodPale : PAL.wood, 0.75 + 0.4 * ih(q.idx, r, seed + 2), wet);
        const e = band('matte', col, q, r * RH + 0.014, (r + 1) * RH, off);
        if (e) A.quad('matte', col, P(q.a0, e[1], off), P(q.a1, e[3], off), P(q.a1, e[3], 0.004), P(q.a0, e[1], 0.004));   // board's top edge
      }
    }
    for (let a = Math.ceil((A0 + 0.5) / PW) * PW; a < A1 - 0.5; a += PW) post(a, 0.13, 0.045, 0.15, 0.16, postCol);
  } else if (style === 'iron') {
    const RW = 0.076, SW = 0.836;
    for (const q of pieces(RW)) {
      const sheet = Math.floor((q.a0 + 1e-4) / SW), hi = ((q.idx % 2) + 2) % 2;
      const k = (hi ? 1.0 : 0.8) * (0.78 + 0.35 * ih(sheet, 0, seed));
      band('metal', tone(ih(sheet, 1, seed) < 0.3 ? PAL.ironGrey : PAL.iron, k, wet, 0.3), q, -99, 99, hi ? 0.055 : 0.03);
    }
    // two walers along the run, over the sheets
    for (const s of segs) {
      if (Math.abs(s.b0 - s.b1) > 0.05 || Math.abs(s.t0 - s.t1) > 0.05) continue;
      for (const y of [s.b0 + 0.45, s.t0 - 0.38]) if (y > s.b0 + 0.2 && y < s.t0 - 0.1) boxAO(s.a0, s.a1, y - 0.07, y + 0.07, 0.06, 0.12, tone(PAL.woodDark, 0.95, wet));
    }
    for (let a = Math.ceil((A0 + 0.5) / 1.8) * 1.8; a < A1 - 0.5; a += 1.8) post(a, 0.14, 0.06, 0.16, 0.12, postCol);
  } else if (style === 'wattle') {
    const SW = 0.42, RH = 0.075;
    for (const q of pieces(SW)) {
      for (let r = Math.floor(Math.min(q.b0, q.b1) / RH); r * RH < Math.max(q.t0, q.t1); r++) {
        const odd = (((r + q.idx) % 2) + 2) % 2;
        band('matte', tone(PAL.wattle, 0.7 + 0.4 * ih(q.idx, r, seed), wet), q, r * RH + 0.008, (r + 1) * RH, odd ? 0.06 : 0.035);
      }
    }
    for (let a = Math.ceil((A0 + 0.1) / SW) * SW; a < A1 - 0.1; a += SW) post(a, 0.05, 0.07, 0.11, 0.22, postCol);
  } else {
    // lining: vertical boards and a frame leg every metre (where the ceiling beams land)
    for (const q of pieces(0.2)) band('matte', tone(PAL.wood, 0.62 + 0.3 * ih(q.idx, 7, seed), wet, 0.25), q, -99, 99, 0.02 + 0.015 * ih(q.idx, 3, seed));
    for (let a = Math.ceil(A0 - 0.5) + 0.5; a < A1 - 0.1; a += 1) if (a > A0 + 0.1) post(a, 0.14, 0.035, 0.15, -0.02, postCol);
  }
  // corner posts at the run's ends
  if (style !== 'lining') for (const a of [A0 + 0.075, A1 - 0.075]) post(a, 0.15, 0.04, 0.17, 0.18, postCol);
}

// Timber frame round a dugout mouth: the opening runs a0..a1 along a wall (o, c, n as for revetment), from floor y0
// to y1 (the roof's underside); yTop = the ground over the dugout.
export function dugoutFrame(A, o, c, n, a0, a1, y0, y1, yTop) {
  const boxAO = (b0, b1, ya, yb, f0, f1, col) => (o === 'x' ? A.box('matte', col, b0, ya, c + n * f0, b1, yb, c + n * f1) : A.box('matte', col, c + n * f0, ya, b0, c + n * f1, yb, b1));
  const P = (a, y, off) => (o === 'x' ? [a, y, c + n * off] : [c + n * off, y, a]);
  const col = tone(PAL.woodDark, 1, y0), lint = tone(PAL.woodDark, 1.15);
  boxAO(a0 - 0.2, a0 - 0.01, y0 - 0.05, y1 + 0.24, 0, 0.2, col);          // jambs, on the wall face beside the opening
  boxAO(a1 + 0.01, a1 + 0.2, y0 - 0.05, y1 + 0.24, 0, 0.2, col);
  boxAO(a0 - 0.34, a1 + 0.34, y1 - 0.01, y1 + 0.24, 0, 0.23, lint);        // lintel
  // boards above the lintel, up to the roof top
  for (let y = y1 + 0.24, r = 0; y < yTop + 0.02; y += 0.2, r++) {
    const c2 = tone(PAL.wood, 0.75 + 0.3 * ih(a0 * 3, r, 5));
    A.quad('matte', c2, P(a0 - 0.3, y, 0.03), P(a1 + 0.3, y, 0.03), P(a1 + 0.3, Math.min(y + 0.19, yTop + 0.06), 0.03), P(a0 - 0.3, Math.min(y + 0.19, yTop + 0.06), 0.03));
  }
  // a rolled gas curtain over the opening
  A.cyl('matte', tone(0x6a6250, 0.9), P(a0 - 0.05, y1 + 0.38, 0.16), P(a1 + 0.05, y1 + 0.38, 0.16), 0.1, 0.1, 7);
}

// ------------------------------------------------------------------ the terrain pass
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// Dress every dug cell of a Terrain. mask[k]: 0 = not dug, 1 = trench floor, 2 = ramp, 3 = dugout (a roofed cell),
// 4 = shallow trench (sap). Makes: revetments on every wall at least 0.7 m tall round a dug cell (style picked per
// 5.4 m stretch unless opts.style), dugout linings, plank floors, ceiling boards and beams, timber frames round dugout
// mouths, duckboards down the middle of narrow trench runs, standing water in places, tread logs on ramps.
export function dressTrenches(T, mask, A = new TrenchArt(), opts = {}) {
  const { nx, nz, cell, x0, z0, h, rb, rt } = T;
  const roof = (k) => !Number.isNaN(rb[k]);
  const sy = (x, z) => T.surfaceY(x, z) ?? 0;
  const walls = new Map(), doors = new Map();
  const push = (map, key, rec, seg) => { let r = map.get(key); if (!r) map.set(key, (r = { ...rec, segs: [] })); r.segs.push(seg); };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    if (!mask[k]) continue;
    const ax = x0 + i * cell, az = z0 + j * cell;
    for (const [di, dj] of DIRS) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
      const kk = jj * nx + ii;
      const o = di ? 'z' : 'x';
      const c = di ? (di > 0 ? ax + cell : ax) : (dj > 0 ? az + cell : az);
      const n = -(di || dj);
      const a0 = di ? az : ax, a1 = a0 + cell;
      const pt = (a, side) => (o === 'z' ? [c + n * side * 0.02, a] : [a, c + n * side * 0.02]);
      if (mask[kk]) {
        if (!roof(k) && roof(kk) && Math.abs(h[kk] - h[k]) < 0.1) push(doors, `${o}|${c}|${n}`, { o, c, n, y0: h[k], y1: rb[kk], top: rt[kk] }, { a0, a1 });
        continue;
      }
      let b0, b1, t0, t1;
      if (roof(k)) { b0 = b1 = h[k]; t0 = t1 = rb[k]; }
      else {
        b0 = sy(...pt(a0 + 0.02, 1)); b1 = sy(...pt(a1 - 0.02, 1));
        t0 = sy(...pt(a0 + 0.02, -1)); t1 = sy(...pt(a1 - 0.02, -1));
      }
      if (Math.max(t0 - b0, t1 - b1) < 0.7) continue;
      push(walls, `${roof(k) ? 'L' : 'W'}|${o}|${c}|${n}`, { o, c, n, lining: roof(k) }, { a0, a1, b0, b1, t0, t1 });
    }
  }
  // contiguous runs of a wall line
  const runsOf = (segs) => {
    segs.sort((p, q) => p.a0 - q.a0);
    const out = [];
    for (const s of segs) { const last = out[out.length - 1]; if (last && Math.abs(last[last.length - 1].a1 - s.a0) < 1e-6) last.push(s); else out.push([s]); }
    return out;
  };
  const STY = ['planks', 'planks', 'planks', 'planks', 'iron', 'iron', 'wattle'];
  for (const w of walls.values()) {
    for (const run of runsOf(w.segs)) {
      if (w.lining) { revetment(A, w.o, w.c, w.n, run, 'lining', 3); continue; }
      // split long runs into 5.4 m stretches (three panels), each with its own style
      const chunks = new Map();
      for (const s of run) { const id = Math.floor(s.a0 / 5.4 + 1e-6); if (!chunks.has(id)) chunks.set(id, []); chunks.get(id).push(s); }
      for (const [id, segs] of chunks) {
        const style = opts.style || STY[Math.floor(ih(w.c * 2, id, 41 + w.n) * STY.length)];
        revetment(A, w.o, w.c, w.n, segs, style, Math.round(w.c * 13 + id));
      }
    }
  }
  for (const d of doors.values()) for (const run of runsOf(d.segs)) dugoutFrame(A, d.o, d.c, d.n, run[0].a0, run[run.length - 1].a1, d.y0, d.y1, d.top);

  // dugout interiors: plank floor, ceiling boards and beams across the narrow way
  const runLen = (k, di, dj, pred) => {
    let len = 1, i = k % nx, j = (k - i) / nx;
    for (const sg of [1, -1]) for (let s = 1; ; s++) {
      const ii = i + di * s * sg, jj = j + dj * s * sg;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= nz || !pred(jj * nx + ii)) break;
      len++;
    }
    return len;
  };
  const cave = (k) => mask[k] && roof(k);
  const NP = Math.max(2, Math.round(cell / 0.2)), PW = cell / NP;          // planks across a cell (0.2 m each on 1 m cells)
  const BEAM_EVERY = Math.max(1, Math.round(1 / cell));                    // a ceiling beam every metre
  for (let k = 0; k < nx * nz; k++) {
    if (!cave(k)) continue;
    const i = k % nx, j = (k - i) / nx, ax = x0 + i * cell, az = z0 + j * cell, y = h[k], top = rb[k];
    const beamsAlongX = runLen(k, 1, 0, cave) <= runLen(k, 0, 1, cave);
    for (let p = 0; p < NP; p++) {
      const fk = tone(PAL.wood, 0.55 + 0.25 * ih(i, j * NP + p, 9), y, 0.2);
      A.quad('matte', fk, [ax, y + 0.015, az + p * PW], [ax + cell, y + 0.015, az + p * PW], [ax + cell, y + 0.015, az + p * PW + PW - 0.01], [ax, y + 0.015, az + p * PW + PW - 0.01]);
      const ck = tone(PAL.wood, 0.5 + 0.2 * ih(i * NP + p, j, 10));
      if (beamsAlongX) A.quad('matte', ck, [ax + p * PW, top - 0.025, az], [ax + p * PW + PW - 0.01, top - 0.025, az], [ax + p * PW + PW - 0.01, top - 0.025, az + cell], [ax + p * PW, top - 0.025, az + cell]);
      else A.quad('matte', ck, [ax, top - 0.025, az + p * PW], [ax + cell, top - 0.025, az + p * PW], [ax + cell, top - 0.025, az + p * PW + PW - 0.01], [ax, top - 0.025, az + p * PW + PW - 0.01]);
    }
    const bc = tone(PAL.woodDark, 0.9), m = cell / 2;
    if (beamsAlongX && j % BEAM_EVERY === 0) A.box('matte', bc, ax, top - 0.16, az + m - 0.07, ax + cell, top - 0.025, az + m + 0.07, false);
    else if (!beamsAlongX && i % BEAM_EVERY === 0) A.box('matte', bc, ax + m - 0.07, top - 0.16, az, ax + m + 0.07, top - 0.025, az + cell, false);
  }

  // duckboards: down the middle of every narrow (2-5 m) run of floor cells of one height
  const floorish = (k) => (mask[k] === 1 || mask[k] === 4) && !roof(k);
  const narrow = (n) => n * cell >= 2 - 1e-6 && n * cell <= 5 + 1e-6;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx;) {
      const k = j * nx + i;
      if (!floorish(k)) { i++; continue; }
      let e = i;
      while (e + 1 < nx && floorish(k + e + 1 - i) && Math.abs(h[k + e + 1 - i] - h[k]) < 0.01) e++;
      if (narrow(e - i + 1)) duckboard(A, 'z', x0 + (i + e + 1) / 2 * cell, z0 + j * cell, z0 + (j + 1) * cell, h[k] + 0.1, 1);
      i = e + 1;
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz;) {
      const k = j * nx + i;
      if (!floorish(k)) { j++; continue; }
      let e = j;
      while (e + 1 < nz && floorish((e + 1) * nx + i) && Math.abs(h[(e + 1) * nx + i] - h[k]) < 0.01) e++;
      if (narrow(e - j + 1)) duckboard(A, 'x', z0 + (j + e + 1) / 2 * cell, x0 + i * cell, x0 + (i + 1) * cell, h[k] + 0.105, 2);
      j = e + 1;
    }
  }
  // standing water in the low patches of floor; tread logs across ramps
  for (let k = 0; k < nx * nz; k++) {
    const i = k % nx, j = (k - i) / nx, ax = x0 + i * cell, az = z0 + j * cell;
    if (floorish(k) && vnoise(ax * 0.16 + 3, az * 0.16, 37) > 0.58) {
      // only on level floor (a sloping trench floor would show the flat water as steps)
      const ys = [[0.02, 0.02], [cell - 0.02, 0.02], [cell - 0.02, cell - 0.02], [0.02, cell - 0.02]].map(([a, b]) => sy(ax + a, az + b));
      if (Math.max(...ys) - Math.min(...ys) < 0.05) {
        const y = Math.max(...ys) + 0.03, wc = tone(PAL.water, 1);
        A.quad('water', wc, [ax, y, az], [ax + cell, y, az], [ax + cell, y, az + cell], [ax, y, az + cell]);
      }
    }
    if (mask[k] === 2 && !roof(k)) {
      const D = T.drawH || h;                                  // ramps rise smoothly: compare the drawn heights
      const dx = (i + 1 < nx && mask[k + 1] && Math.abs(D[k + 1] - D[k]) > 0.05) || (i > 0 && mask[k - 1] && Math.abs(D[k - 1] - D[k]) > 0.05);
      const cx = ax + cell / 2, cz = az + cell / 2, y = sy(cx, cz);
      const lc = tone(PAL.woodDark, 0.8 + 0.3 * ih(i, j, 12));
      if (dx) A.box('matte', lc, cx - 0.07, y - 0.05, az, cx + 0.07, y + 0.06, az + cell);
      else A.box('matte', lc, ax, y - 0.05, cz - 0.07, ax + cell, y + 0.06, cz + 0.07);
    }
  }
  return A;
}

// ------------------------------------------------------------------ pieces
// A duckboard along x (o = 'x', centred on z = c) or along z (centred on x = c), from a0 to a1, slats' top at y.
export function duckboard(A, o, c, a0, a1, y, seed = 0) {
  const HW = 0.32, PITCH = 0.16, SW = 0.1;
  const boxA = (b0, b1, ya, yb, w0, w1, col) => (o === 'x' ? A.box('matte', col, b0, ya, c + w0, b1, yb, c + w1, false) : A.box('matte', col, c + w0, ya, b0, c + w1, yb, b1, false));
  const rc = tone(PAL.woodDark, 0.8, y - 0.1, 0.3);
  boxA(a0, a1, y - 0.1, y - 0.035, -HW + 0.03, -HW + 0.09, rc);
  boxA(a0, a1, y - 0.1, y - 0.035, HW - 0.09, HW - 0.03, rc);
  for (let i = Math.ceil(a0 / PITCH - 1e-6); i * PITCH + SW <= a1 + 1e-6; i++) {
    const hh = ih(i, c * 7, seed);
    if (hh < 0.05) continue;                                   // a broken slat
    const dy = (ih(i, c * 3, seed + 1) - 0.5) * 0.016;
    boxA(i * PITCH, i * PITCH + SW, y - 0.035 + dy, y + dy, -HW, HW, tone(hh < 0.2 ? PAL.woodPale : PAL.wood, 0.7 + 0.35 * ih(i, c, seed + 2), y - 0.3, 0.25));
  }
}

// One sandbag: a soft block, fuller in the middle than at the bottom and top. (cx, y, cz) = bottom centre, hl / hd =
// half length / depth, (ux, uz) = the length direction.
function bag(A, cx, y, cz, hl, hd, H, ux, uz, col) {
  const P = (l, d, yy) => [cx + ux * l - uz * d, yy, cz + uz * l + ux * d];
  const lvl = (k, yy) => [P(-hl * k, -hd * k, yy), P(hl * k, -hd * k, yy), P(hl * k, hd * k, yy), P(-hl * k, hd * k, yy)];
  const b = lvl(0.9, y), m = lvl(1, y + H * 0.5), t = lvl(0.84, y + H);
  for (let i = 0; i < 4; i++) {
    const i2 = (i + 1) % 4;
    A.quad('matte', col, b[i], b[i2], m[i2], m[i]);
    A.quad('matte', col, m[i], m[i2], t[i2], t[i]);
  }
  A.quad('matte', col, t[0], t[1], t[2], t[3]);
}
// A sandbag wall from (x0, z0) to (x1, z1) (any direction): standing on y, h tall, d deep, staggered courses.
export function sandbagWall(A, x0, z0, x1, z1, y, h, d = 0.7, seed = 0) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.1) return;
  const ux = (x1 - x0) / len, uz = (z1 - z0) / len, vx = -uz, vz = ux;
  const L = 0.6, nd = Math.max(1, Math.round(d / 0.34)), D = d / nd, rows = Math.max(1, Math.round(h / 0.15)), H = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let q = 0; q < nd; q++) {
      const sh = ((r + q) % 2) * L / 2;
      for (let a = -sh; a < len - 0.05; a += L) {
        const a0 = Math.max(0, a), a1 = Math.min(len, a + L);
        if (a1 - a0 < 0.12) continue;
        const ca = (a0 + a1) / 2, cw = (q - (nd - 1) / 2) * D;
        const hh = ih(Math.round((x0 + ux * ca) * 10), Math.round((z0 + uz * ca) * 10) + r * 31 + q * 7, seed);
        const j = (ih(hh * 1000, 3) - 0.5) * 0.08, cu = Math.cos(j), su = Math.sin(j);
        const col = tone(hh < 0.22 ? PAL.bagWet : PAL.bag, 0.78 + 0.32 * ih(hh * 1000, 5), y, 0.25);
        bag(A, x0 + ux * ca + vx * cw, y + r * H, z0 + uz * ca + vz * cw, (a1 - a0) / 2 - 0.012, D / 2 - 0.008, H, ux * cu - uz * su, uz * cu + ux * su, col);
      }
    }
  }
}

// A timber firing step over its collision box; (nx, nz) = the side facing the trench floor (the riser).
export function timberStep(A, x0, y0, z0, x1, y1, z1, nx, nz) {
  const alongZ = nx !== 0;
  const [l0, l1] = alongZ ? [z0, z1] : [x0, x1], [w0, w1] = alongZ ? [x0, x1] : [z0, z1], n = alongZ ? nx : nz;
  const P = (a, y, w) => (alongZ ? [w, y, a] : [a, y, w]);
  const face = n > 0 ? w1 : w0;
  for (let w = w0, r = 0; w < w1 - 0.01; w += 0.2, r++) {
    const wb = Math.min(w1, w + 0.185);
    for (let a = l0; a < l1 - 1e-6;) {
      const b = Math.min(l1, (Math.floor(a / 2.4 + 1e-6) + 1) * 2.4);
      const col = tone(PAL.wood, 0.72 + 0.35 * ih(a * 3, r, 21), y1 - 1.4, 0.2);
      A.quad('matte', col, P(a, y1, w), P(b, y1, w), P(b, y1, wb), P(a, y1, wb));
      a = b;
    }
  }
  for (let i = Math.floor(l0 / 0.22); i * 0.22 < l1; i++) {
    const a = Math.max(l0, i * 0.22), b = Math.min(l1, (i + 1) * 0.22 - 0.012);
    if (b - a < 0.02) continue;
    A.quad('matte', tone(PAL.wood, 0.6 + 0.3 * ih(i, w0 * 5, 22), y0, 0.35), P(a, y0, face + n * 0.012), P(b, y0, face + n * 0.012), P(b, y1, face + n * 0.012), P(a, y1, face + n * 0.012));
  }
  const pc = tone(PAL.woodDark, 0.9, y0, 0.3);
  for (let a = Math.ceil((l0 + 0.4) / 1.2) * 1.2; a < l1 - 0.4; a += 1.2) {
    const f0 = face + n * 0.012, f1 = face + n * 0.08;
    if (alongZ) A.box('matte', pc, Math.min(f0, f1), y0 - 0.05, a - 0.05, Math.max(f0, f1), y1 + 0.02, a + 0.05);
    else A.box('matte', pc, a - 0.05, y0 - 0.05, Math.min(f0, f1), a + 0.05, y1 + 0.02, Math.max(f0, f1));
  }
  for (const a of [l0, l1]) A.quad('matte', tone(PAL.woodDark, 0.8), P(a, y0, w0), P(a, y0, w1), P(a, y1, w1), P(a, y1, w0));
}

// A wooden ladder leaning on a wall: (x, z) on the wall face at the foot, (nx, nz) = out of the wall, y0 floor, y1 lip.
export function ladder(A, x, z, y0, y1, nx, nz) {
  const lx = -nz, lz = nx;
  const foot = (s) => [x + nx * 0.6 + lx * s, y0, z + nz * 0.6 + lz * s];
  const tip = (s) => [x + nx * 0.07 + lx * s, y1 + 0.55, z + nz * 0.07 + lz * s];
  const col = tone(PAL.woodPale, 0.85, y0);
  for (const s of [-0.22, 0.22]) A.beam('matte', col, foot(s), tip(s), 0.06, 0.05);
  const L = Math.hypot(y1 + 0.55 - y0, 0.53);
  for (let t = 0.3 / L; t < 0.97; t += 0.3 / L) {
    const p = foot(-0.22).map((v, i) => v + (tip(-0.22)[i] - v) * t), q = foot(0.22).map((v, i) => v + (tip(0.22)[i] - v) * t);
    A.beam('matte', col, p, q, 0.035, 0.035);
  }
}

// A barbed-wire belt along (x0, z0)-(x1, z1): two rows of iron pickets 1.2 m apart with three strands each, crossed
// strands between the rows and a concertina coil down the middle. gy(x, z) = ground height there.
export function wireBelt(A, gy, x0, z0, x1, z1, seed = 0) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.5) return;
  const ux = (x1 - x0) / len, uz = (z1 - z0) / len, vx = -uz, vz = ux;
  const at = (a, w, y) => { const x = x0 + ux * a + vx * w, z = z0 + uz * a + vz * w; return [x, gy(x, z) + y, z]; };
  const n = Math.max(1, Math.round(len / 2.4)), step = len / n;
  const wc = rgb(PAL.wire), pc = tone(PAL.picket, 1);
  const posts = {};
  for (const w of [-0.6, 0.6]) {
    const ps = posts[w] = [];
    for (let i = 0; i <= n; i++) {
      const a = clamp(i * step + (ih(i, w * 10, seed) - 0.5) * 0.4, 0.05, len - 0.05), ht = 1.05 + 0.2 * ih(i, w * 10, seed + 1);
      const lean = (ih(i, w * 10, seed + 2) - 0.5) * 0.25;
      const base = at(a, w, -0.15), top = at(a + lean, w + lean * 0.5, ht);
      A.beam('metal', pc, base, top, 0.045, 0.045);
      ps.push({ a: a + lean * 0.5, w: w + lean * 0.25, ht });
    }
    for (let i = 0; i < n; i++) for (const f of [0.28, 0.62, 0.95]) {
      const p0 = at(ps[i].a, ps[i].w, ps[i].ht * f), p1 = at(ps[i + 1].a, ps[i + 1].w, ps[i + 1].ht * f);
      const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2 - 0.07, (p0[2] + p1[2]) / 2];
      A.strand('wire', wc, p0, mid, 0.011); A.strand('wire', wc, mid, p1, 0.011);
    }
  }
  for (let i = 0; i < n; i++) {
    const a = posts[-0.6], b = posts[0.6];
    A.strand('wire', wc, at(a[i].a, a[i].w, a[i].ht * 0.9), at(b[i + 1].a, b[i + 1].w, b[i + 1].ht * 0.25), 0.011);
    A.strand('wire', wc, at(b[i].a, b[i].w, b[i].ht * 0.9), at(a[i + 1].a, a[i + 1].w, a[i + 1].ht * 0.25), 0.011);
  }
  // concertina: a loose helix
  const R = 0.42, PER = 9, PITCH = 0.32;
  let prev = null;
  for (let k = 0; k * PITCH / PER < len; k++) {
    const t = k * 2 * Math.PI / PER, j = 0.9 + 0.2 * ih(k, 1, seed);
    const p = at(clamp(k * PITCH / PER + R * 0.3 * Math.sin(t), 0, len), R * Math.cos(t) * j, R + R * Math.sin(t) * j);
    if (prev) A.strand('wire', wc, prev, p, 0.012);
    prev = p;
  }
}

// A shell-shattered tree: a charred trunk with a splintered top and broken branch stubs.
export function shatteredTree(A, x, y, z, h, seed = 0) {
  const r0 = 0.17 + 0.03 * h / 6, lean = 0.08 * (ih(seed, 1) - 0.5), ang = ih(seed, 2) * 6.283;
  const base = [x, y - 0.25, z], top = [x + Math.cos(ang) * lean * h, y + h, z + Math.sin(ang) * lean * h];
  const lerp3 = (p, q, f) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
  const bark = tone(PAL.bark, 0.9 + 0.2 * ih(seed, 3), y, 0.25), pale = tone(PAL.splinter, 0.9);
  A.cyl('matte', bark, base, top, r0, r0 * 0.55, 7);
  for (let i = 0; i < 5; i++) {
    const a = ang + i * 1.26 + ih(seed, 10 + i) * 0.6, rr = r0 * 0.4;
    const p0 = lerp3(base, top, 0.94), b = [p0[0] + Math.cos(a) * rr, p0[1], p0[2] + Math.sin(a) * rr];
    const l = 0.3 + 0.9 * ih(seed, 20 + i);
    A.beam('matte', i % 2 ? pale : bark, b, [b[0] + Math.cos(a) * 0.12, b[1] + l, b[2] + Math.sin(a) * 0.12], 0.07, 0.05);
  }
  for (let i = 0; i < 3; i++) {
    const a = ang + 2.1 * i + ih(seed, 30 + i), p0 = lerp3(base, top, 0.4 + 0.4 * ih(seed, 40 + i)), l = 0.5 + 1.1 * ih(seed, 50 + i);
    A.cyl('matte', bark, p0, [p0[0] + Math.cos(a) * l, p0[1] + l * 0.55, p0[2] + Math.sin(a) * l], 0.07, 0.03, 5);
  }
  for (let i = 0; i < 4; i++) {
    const a = ang + i * 1.57 + 0.4;
    A.beam('matte', bark, [x, y + 0.35, z], [x + Math.cos(a) * 0.6, y - 0.05, z + Math.sin(a) * 0.6], 0.12, 0.09);
  }
}

// Shell-crater dressing: a puddle in the bottom (if it's deep enough), earth clods and splintered boards on the rim.
export function craterDressing(A, T, x, z, r, depth, seed = 0) {
  const sy = (px, pz) => T.surfaceY(px, pz) ?? 0;
  if (depth >= 0.8) {
    const y = sy(x, z) + 0.07, R = Math.min(r * 0.42, 1.5), wc = rgb(PAL.water, 1);
    for (let i = 0; i < 12; i++) {
      const a0 = i / 12 * 6.283, a1 = (i + 1) / 12 * 6.283, k0 = 0.85 + 0.3 * ih(i, seed, 1), k1 = 0.85 + 0.3 * ih((i + 1) % 12, seed, 1);
      A.tri('water', wc, [x, y, z], [x + Math.cos(a1) * R * k1, y, z + Math.sin(a1) * R * k1], [x + Math.cos(a0) * R * k0, y, z + Math.sin(a0) * R * k0]);
    }
  }
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * 6.283 + ih(i, seed, 2), rr = r * (0.95 + 0.35 * ih(i, seed, 3)), px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr, s = 0.14 + 0.22 * ih(i, seed, 4);
    A.rock('matte', tone(PAL.mud, 0.8 + 0.3 * ih(i, seed, 5)), px, sy(px, pz) + s * 0.3, pz, s * 1.3, s, s * 1.1, a);
  }
  for (let i = 0; i < 2; i++) {
    const a = ih(i, seed, 6) * 6.283, rr = r * (0.7 + 0.4 * ih(i, seed, 7)), px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr, b = a + 1.2;
    const y0 = sy(px, pz) + 0.04, qx = px + Math.cos(b) * 1.1, qz = pz + Math.sin(b) * 1.1;
    A.beam('matte', tone(PAL.woodPale, 0.8), [px, y0, pz], [qx, sy(qx, qz) + 0.04, qz], 0.18, 0.03);
  }
}

// An ammo crate (axis-aligned, bottom centre at x, y, z) with corner battens and a rope handle stripe.
export function crate(A, x, y, z, w, hh, d, seed = 0) {
  const c = tone(PAL.crate, 0.85 + 0.25 * ih(seed, 1)), e = tone(PAL.woodDark, 0.9);
  A.box('matte', c, x - w / 2, y, z - d / 2, x + w / 2, y + hh, z + d / 2, false);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) A.box('matte', e, x + sx * w / 2 - 0.035, y, z + sz * d / 2 - 0.035, x + sx * w / 2 + 0.01 * sx, y + hh + 0.005, z + sz * d / 2 + 0.01 * sz, false);
  A.box('matte', tone(0xb8b09a, 0.8), x - w / 2 - 0.005, y + hh * 0.62, z - d * 0.3, x + w / 2 + 0.005, y + hh * 0.7, z + d * 0.3, false);
}

// A derelict rhomboid tank, local frame: front +x, width along z, y = 0 the ground under the tracks. 8.1 m long, 4.3 m
// wide over the sponsons, 2.62 m tall. A.M places it; the caller adds the collision boxes (trenchKit.landship).
export function landship(A, M, seed = 0) {
  const prev = A.M;
  A.M = M;
  const body = (k = 1) => tone(PAL.tank, k, 0.15, 0.45), dk = rgb(0x2a2722), rust = tone(0x6b4630, 0.95);
  const prof = [[-2.8, 0], [2.2, 0], [4.0, 1.9], [3.6, 2.45], [-3.4, 2.45], [-4.1, 1.0]];
  for (const sz of [1, -1]) {
    A.prism('matte', body(0.95), prof, sz * 1.05, sz * 1.6);
    // a riveted side plate, a little proud of the frame
    const inner = prof.map(([px, py]) => [px * 0.8 - 0.1, 0.3 + py * 0.78]);
    for (let i = 1; i + 1 < inner.length; i++) A.tri('matte', body(1.08), [inner[0][0], inner[0][1], sz * 1.615], [inner[i][0], inner[i][1], sz * 1.615], [inner[i + 1][0], inner[i + 1][1], sz * 1.615]);
    // track plates round the frame (a broken run on one side)
    for (let e = 0; e < prof.length; e++) {
      const [ax, ay] = prof[e], [bx, by] = prof[(e + 1) % prof.length];
      const len = Math.hypot(bx - ax, by - ay), ex = (by - ay) / len, ey = -(bx - ax) / len, n = Math.max(1, Math.round(len / 0.28));
      for (let i = 0; i < n; i++) {
        if (sz < 0 && e === 0 && i > 5 && i < 11) continue;
        const f0 = i / n, f1 = (i + 0.82) / n;
        const p0 = [ax + (bx - ax) * f0 + ex * 0.06, ay + (by - ay) * f0 + ey * 0.06], p1 = [ax + (bx - ax) * f1 + ex * 0.06, ay + (by - ay) * f1 + ey * 0.06];
        const c = tone(i % 2 ? 0x3d3730 : 0x4b4136, 1);
        A.quad('metal', c, [p0[0], p0[1], sz * 1.03], [p1[0], p1[1], sz * 1.03], [p1[0], p1[1], sz * 1.63], [p0[0], p0[1], sz * 1.63]);
      }
    }
    // sponson with its gun
    A.hull('matte', body(1.02), [[-0.8, 0.7, sz * 1.6], [0.8, 0.7, sz * 1.6], [0.8, 0.7, sz * 2.1], [-0.8, 0.7, sz * 2.1], [-1.1, 1.8, sz * 1.6], [1.1, 1.8, sz * 1.6], [1.1, 1.8, sz * 1.95], [-1.1, 1.8, sz * 1.95]]);
    A.cyl('metal', dk, [0.75, 1.3, sz * 1.92], [2.4, 1.3, sz * 1.92], 0.075, 0.07, 8);
    A.cyl('metal', body(0.8), [0.6, 1.3, sz * 1.92], [1.05, 1.3, sz * 1.92], 0.2, 0.2, 8);
    // rust streaks down the frame
    for (let i = 0; i < 4; i++) { const rx = -3 + i * 1.7 + ih(i, sz, seed); A.quad('matte', rust, [rx, 0.6, sz * 1.62], [rx + 0.25, 0.6, sz * 1.62], [rx + 0.2, 2.3, sz * 1.62], [rx + 0.1, 2.3, sz * 1.62]); }
  }
  A.box('matte', body(0.9), -3.1, 0.45, -1.05, 2.8, 2.2, 1.05);                 // hull between the tracks
  A.box('matte', body(1.05), 1.1, 2.2, -0.75, 2.7, 2.62, 0.75);                 // cab
  A.box('matte', dk, 2.7, 2.36, -0.55, 2.72, 2.44, 0.55);                       // vision slit
  A.cyl('metal', dk, [-2.6, 2.55, 0.45], [0.6, 2.55, 0.45], 0.07, 0.07, 6);    // exhaust
  for (const z of [-0.95, 0.95]) A.box('matte', body(0.85), -3.4, 2.45, z - 0.04, 1.0, 2.58, z + 0.04);   // roof rails
  A.cyl('matte', tone(PAL.bark, 1), [-2.9, 2.75, -1.75], [-2.9, 2.75, 1.75], 0.17, 0.17, 7);              // unditching beam
  // a shell hole in the cab side (dark patch) and a blown-open hatch
  A.quad('matte', dk, [1.6, 2.28, 0.76], [2.1, 2.28, 0.76], [2.1, 2.55, 0.76], [1.6, 2.55, 0.76]);
  A.hull('matte', body(1.1), [[-1.4, 2.2, -0.5], [-0.6, 2.2, -0.5], [-0.6, 2.2, 0.3], [-1.4, 2.2, 0.3], [-1.45, 2.95, -0.52], [-1.38, 2.95, -0.52], [-1.38, 2.95, 0.3], [-1.45, 2.95, 0.3]]);
  A.M = prev;
}

// ------------------------------------------------------------------ the kit: collision + art, symmetric
// Like map_kit.js kit(world, s): describe one side (s = 1); s = -1 places the same thing at (-x, -z). T (a Terrain)
// gives ground heights. Returns helpers that add the invisible collision box(es) AND the art.
export function trenchKit(world, s, A, T = null) {
  const X = (x) => s * x, Z = (z) => s * z;
  const ground = (x, z) => (T ? T.heightAt(x, z) : 0);                     // world coords: the collision ground
  const surf = (x, z) => (T ? T.surfaceY(x, z) ?? T.heightAt(x, z) : 0);  // the drawn ground
  const mm = (x0, z0, x1, z1) => [Math.min(X(x0), X(x1)), Math.min(Z(z0), Z(z1)), Math.max(X(x0), X(x1)), Math.max(Z(z0), Z(z1))];
  const faceDir = (f) => { const d = { '+x': [1, 0], '-x': [-1, 0], '+z': [0, 1], '-z': [0, -1] }[f]; return [d[0] * s, d[1] * s]; };
  return {
    s, X, Z,
    // sandbag wall filling the canonical rect, from y, h tall
    sandbags(x0, z0, x1, z1, y, h, seed = 0) {
      const [a, b, c, d] = mm(x0, z0, x1, z1);
      world.boxMM(a, y, b, c, y + h, d, 'sandbag', { invisible: true });
      if (c - a >= d - b) sandbagWall(A, a, (b + d) / 2, c, (b + d) / 2, y, h, d - b, seed);
      else sandbagWall(A, (a + c) / 2, b, (a + c) / 2, d, y, h, c - a, seed);
    },
    // timber firing step / tread filling the canonical rect from y0 to y1; face = its riser side ('+x' ... for s = 1)
    step(x0, z0, x1, z1, y0, y1, face) {
      const [a, b, c, d] = mm(x0, z0, x1, z1), [nx, nz] = faceDir(face);
      world.boxMM(a, y0, b, c, y1, d, 'crate', { invisible: true });
      timberStep(A, a, y0, b, c, y1, d, nx, nz);
    },
    // barbed-wire belt along a canonical axis line: art + a 1.6 m wide player clip, too tall to climb (bullets pass)
    wire(x0, z0, x1, z1, seed = 0) {
      const [a, b, c, d] = mm(x0, z0, x1, z1), alongZ = d - b >= c - a;
      if (alongZ) world.boxMM(a - 0.8, -0.6, b, c + 0.8, 3.2, d, 'dirt', { clip: true, invisible: true });
      else world.boxMM(a, -0.6, b - 0.8, c, 3.2, d + 0.8, 'dirt', { clip: true, invisible: true });
      wireBelt(A, surf, X(x0), Z(z0), X(x1), Z(z1), seed);
    },
    tree(x, z, h, seed = 0) {
      const wx = X(x), wz = Z(z);
      world.box(wx, ground(wx, wz), wz, 0.42, h * 0.9, 0.42, 'wall', { invisible: true });
      shatteredTree(A, wx, surf(wx, wz), wz, h, seed);
    },
    crate(x, z, y, w, hh, d, seed = 0) {
      world.box(X(x), y, Z(z), w, hh, d, 'crate', { invisible: true });
      crate(A, X(x), y, Z(z), w, hh, d, seed);
    },
    ladder(x, z, y0, y1, face) { const [nx, nz] = faceDir(face); ladder(A, X(x), Z(z), y0, y1, nx, nz); },
    // derelict tank at canonical (x, z), front towards +x for s = 1, sunk 0.25 m into the mud
    landship(x, z, seed = 0) {
      const wx = X(x), wz = Z(z), g = ground(wx, wz);
      const B = (bx0, by0, bz0, bx1, by1, bz1) => { const [a, b, c, d] = mm(x + bx0, z + bz0, x + bx1, z + bz1); world.boxMM(a, g + by0, b, c, g + by1, d, 'dark', { invisible: true }); };
      B(-4.1, 0, -1.6, 4.0, 2.2, 1.6);                     // hull and tracks
      B(-1.1, 0.45, 1.6, 1.1, 1.55, 2.15); B(-1.1, 0.45, -2.15, 1.1, 1.55, -1.6);   // sponsons
      B(1.1, 2.2, -0.75, 2.7, 2.37, 0.75);                 // cab
      const M = new THREE.Matrix4().compose(new THREE.Vector3(wx, g - 0.25, wz), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, s > 0 ? 0 : Math.PI, 0)), new THREE.Vector3(1, 1, 1));
      landship(A, M, seed);
    },
  };
}
