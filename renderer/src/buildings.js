// Building models: the art pass over the box-built maps.
//
// A map wraps a building's construction in world.beginBuilding({id, model, style?, roofAccess?, rot?}) ...
// world.endBuilding(). Everything built in between (box / boxMM / wall / stairs) collides exactly as before, but its
// plain grid meshes are never made: the World records the boxes (with a role: wall / roof / floor / stairs /
// parapet / misc) and the walls (line, thickness, openings), and endBuilding hands that record to a MODEL from the
// registry below, which lays a detailed visual over the same boxes. So a building's look can be replaced without
// touching cover, sightlines or spawns:
//
//   MODELS[name] = (b, world) => THREE.Object3D    add a model (b: the record, see World.beginBuilding)
//   OVERRIDES['marrow:corner.a'] = 'plasterhouse'  use another model for one building (id from the map; .a / .b
//                                                   are the two sides of the map's symmetry)
//   swapBuilding(world, id, model)                  replace a built building live (e.g. in the browser preview)
//   'blockout'                                      the old grid-textured boxes
//
// Most models are STYLES fed to `decorate`, which reads the walls and adds: facades (brick, plaster, adobe, stone,
// metal panels, corrugated sheet, concrete), interior plaster, floors and ceilings, window frames, sills, lintels,
// broken glass, shutters, door frames and open doors (or roller shutters), plinths, floor bands, cornices, quoins /
// corner trims, gutters and downpipes, roof decks with copings, rooftop AC units / vents / hatches, door lamps
// (emissive only: no lights are ever added), awnings and roof beams.
//
// Art style: the same as the terrain and rocks (Frostline's snow map is the reference): no image textures, flat
// shading, matte, colour per vertex with the terrain's soft noise. Bricks, blocks, planks and cladding ribs are
// world-aligned cells with a slight shade each (PATTERNS). All of a building's static detail is merged into one
// mesh per material, and there are only a handful of materials (matte, satin, glass, lamp, light panel).
//
// Visual-only additions stay small (a few cm off a face, sills 13 cm, rooftop kit only on roofs players can't reach)
// so what you see matches what blocks bullets.
import * as THREE from './three.js';
import { SURFACES } from './world.js';
import { vnoise } from './terrain.js';

// ------------------------------------------------------------ small helpers
const clamp255 = (v) => Math.max(0, Math.min(255, Math.round(v)));
const rgbOf = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function surfaceColor(surface) { const s = SURFACES[surface]; return s ? parseInt(s.base.slice(1), 16) : 0x8f9499; }
const lighten = (hex, k) => { const c = rgbOf(hex); return (clamp255(c[0] + (255 - c[0]) * k) << 16) | (clamp255(c[1] + (255 - c[1]) * k) << 8) | clamp255(c[2] + (255 - c[2]) * k); };

// ------------------------------------------------------------ finishes (the snow map's look: no image textures)
// Like the terrain and rocks, buildings are flat-shaded, matte and coloured per vertex: a finish is a base colour
// plus a cell pattern. A face is split on a world-aligned grid of cells (bricks, blocks, planks, ribs, tiles), each
// cell gets a slight shade of its own, and every vertex the terrain's soft large-scale noise, so neighbouring boxes
// line up and walls read like the rest of the map.
//   cw / ch: cell width (horizontal) / height (vertical, or the second floor axis) in metres; stagger: offset every
//   other row by half a cell; amp: random shade spread per cell; k(iu, row, h): custom per-cell shade;
//   alt(iu, row): a different finish for that cell (ceiling light panels)
const PATTERNS = {
  soft: { cw: 1, ch: 1, amp: 0.03 },
  brick: { cw: 0.5, ch: 0.25, stagger: true, amp: 0.16 },
  stone: { cw: 0.7, ch: 0.42, stagger: true, amp: 0.22 },
  temple: { cw: 1.2, ch: 0.5, stagger: true, amp: 0.16 },
  plaster: { cw: 1, ch: 1, amp: 0.04 },
  adobe: { cw: 1.2, ch: 0.8, amp: 0.06 },
  concrete: { cw: 1.2, ch: 1.2, amp: 0.07 },
  panel: { cw: 3, ch: 1, amp: 0.06, k: (iu, row, h) => 1 + (h - 0.5) * 0.06 - (row % 2) * 0.03 },
  corrugated: { cw: 0.15, ch: 1.2, amp: 0.04, k: (iu, row, h) => (iu % 2 ? 0.86 : 1.04) + (h - 0.5) * 0.03 },
  metalroof: { cw: 0.3, ch: 3, amp: 0.04, k: (iu, row, h) => (iu % 2 ? 0.88 : 1.03) + (h - 0.5) * 0.03 },
  wood: { cw: 0.15, ch: 1.2, stagger: true, amp: 0.16 },
  boards: { cw: 1.2, ch: 0.15, stagger: true, amp: 0.16 },
  tiles: { cw: 0.6, ch: 0.6, amp: 0.05, k: (iu, row, h) => ((iu + row) % 2 ? 0.95 : 1.03) + (h - 0.5) * 0.04 },
  carpet: { cw: 1, ch: 1, amp: 0.05 },
  screed: { cw: 1.5, ch: 1.5, amp: 0.04 },
  gravel: { cw: 0.5, ch: 0.5, amp: 0.1 },
  tar: { cw: 4, ch: 1, amp: 0.05 },
  snow: { cw: 1, ch: 1, amp: 0.025 },
  fabric: { cw: 1, ch: 1, amp: 0.03 },
  ceiling: { cw: 0.6, ch: 0.6, amp: 0.03, alt: (iu, row) => (((iu % 6) + 6) % 6 === 1 && ((row % 6) + 6) % 6 === 1) || (((iu % 6) + 6) % 6 === 4 && ((row % 6) + 6) % 6 === 4) },
  rack: { cw: 10, ch: 0.09, amp: 0.5 },
};

const lin = (c) => Math.pow(Math.min(1, Math.max(0, c)), 2.2);
const SHARED = new Map();
// the few real materials: everything opaque is one of these two, coloured by vertex
function shared(name) {
  let m = SHARED.get(name);
  if (m) return m;
  const base = { vertexColors: true, flatShading: true, metalness: 0 };
  m = {
    matte: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.96 }),
    satin: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.62 }),
    glass: () => new THREE.MeshStandardMaterial({ color: 0x9cc0d2, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }),
    lamp: () => new THREE.MeshStandardMaterial({ color: 0xfff3d6, roughness: 0.5, emissive: 0xffd9a0, emissiveIntensity: 2.2 }),
    panel: () => new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.5, emissive: 0xeef3ff, emissiveIntensity: 0.9 }),
  }[name]();
  SHARED.set(name, m);
  return m;
}

const FIN = new Map();
// A finish: pattern kind from PATTERNS, tint 0xRRGGBB (screen colour, like the terrain palette). Cached.
export function material(kind, tint) {
  const key = kind + ':' + tint;
  let d = FIN.get(key);
  if (!d) {
    const c = rgbOf(tint);
    d = { mat: shared('matte'), rgb: [c[0] / 255, c[1] / 255, c[2] / 255], pat: PATTERNS[kind] || PATTERNS.soft, seed: hashStr(kind) % 997 };
    if (PATTERNS[kind]?.alt) d.alt = { mat: shared('panel'), raw: true };
    FIN.set(key, d);
  }
  return d;
}
// plain colour (trim, frames, metal); rough < 0.7 gets the satin material
function flat(color, rough = 0.9) {
  const key = 'flat:' + color + ':' + (rough < 0.7 ? 's' : 'm');
  let d = FIN.get(key);
  if (!d) { const c = rgbOf(color); d = { mat: shared(rough < 0.7 ? 'satin' : 'matte'), rgb: [c[0] / 255, c[1] / 255, c[2] / 255], pat: PATTERNS.soft, seed: 5 }; FIN.set(key, d); }
  return d;
}
const glassMat = () => FIN.get('glass') || (FIN.set('glass', { mat: shared('glass'), raw: true }), FIN.get('glass'));
const lampMat = () => FIN.get('lamp') || (FIN.set('lamp', { mat: shared('lamp'), raw: true }), FIN.get('lamp'));

// the terrain's colour noise (terrain.js Terrain.build `tint`), a touch softer
const softNoise = (x, y, z) => 0.86 + 0.22 * vnoise(x * 0.35, z * 0.35 + y * 0.2, 5) + 0.06 * vnoise(x * 2.1 + y * 0.7, z * 2.1, 9);
function ihash(a, b, c) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

// ------------------------------------------------------------ merged geometry
const _cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
const _rock = new THREE.IcosahedronGeometry(1, 0);
// horizontal / vertical axis of each face orientation (the pattern grid), and whether (H, V) winds the wrong way
const FACE_HV = [[2, 1], [0, 2], [0, 1]], HV_SIGN = [-1, -1, 1];
const MAX_CELLS = 3000;      // per face: bigger faces get proportionally bigger cells
// Collects faces per material and builds one mesh per material (per shadow setting).
class Batch {
  constructor() { this.parts = new Map(); }
  part(m, ns) {
    const k = m.uuid + (ns ? '|n' : '');
    let p = this.parts.get(k);
    if (!p) this.parts.set(k, (p = { m, ns, pos: [], nor: [], col: [], idx: [] }));
    return p;
  }
  colour(d, x, y, z, cellK, sh) {
    if (d.raw) return [1, 1, 1];
    const n = softNoise(x, y, z) * cellK;
    return [lin(d.rgb[0] * n * (sh ? sh[0] : 1)), lin(d.rgb[1] * n * (sh ? sh[1] : 1)), lin(d.rgb[2] * n * (sh ? sh[2] : 1))];
  }
  // axis-aligned box A = [x0, y0, z0, x1, y1, z1]; fin is a finish or (axis, sign) => finish | null (skip face);
  // shade(x, y, z, finish) => [r, g, b] multiplier (grime, moss) or null
  box(A, fin, ns = false, shade = null) {
    if (A[3] - A[0] < 1e-4 || A[4] - A[1] < 1e-4 || A[5] - A[2] < 1e-4) return;
    for (let a = 0; a < 3; a++) for (const sg of [1, -1]) {
      const d = typeof fin === 'function' ? fin(a, sg) : fin;
      if (d) this.face(A, a, sg, d, ns, shade);
    }
  }
  face(A, a, sg, d, ns, shade) {
    const [H, V] = FACE_HV[a], pl = sg > 0 ? A[a + 3] : A[a], flipW = HV_SIGN[a] !== sg;
    const h0 = A[H], h1 = A[H + 3], v0 = A[V], v1 = A[V + 3], P = d.raw ? { cw: 1e9, ch: 1e9 } : d.pat;
    let cw = P.cw, ch = P.ch;
    const est = ((h1 - h0) / cw + 1) * ((v1 - v0) / ch + 1);
    if (est > MAX_CELLS) { const f = Math.sqrt(est / MAX_CELLS); cw *= f; ch *= f; }
    const nrm = [a === 0 ? sg : 0, a === 1 ? sg : 0, a === 2 ? sg : 0], salt = d.seed + a * 2 + (sg > 0 ? 1 : 0);
    for (let row = Math.floor(v0 / ch + 1e-6); row * ch < v1 - 1e-6; row++) {
      const va = Math.max(v0, row * ch), vb = Math.min(v1, (row + 1) * ch), off = P.stagger && row % 2 ? cw / 2 : 0;
      for (let iu = Math.floor((h0 - off) / cw + 1e-6); iu * cw + off < h1 - 1e-6; iu++) {
        const ha = Math.max(h0, iu * cw + off), hb = Math.min(h1, (iu + 1) * cw + off);
        if (hb - ha < 1e-5 || vb - va < 1e-5) continue;
        const hh = ihash(iu, row, salt);
        const alt = P.alt?.(iu, row) ? d.alt : null, dd = alt || d;
        const k = P.k ? P.k(((iu % 1e6) + 1e6) % 1e6, ((row % 1e6) + 1e6) % 1e6, hh) : 1 + (hh - 0.5) * (P.amp ?? 0);
        const p = this.part(dd.mat, ns), i0 = p.pos.length / 3;
        const pts = [[ha, va], [hb, va], [hb, vb], [ha, vb]];
        if (flipW) pts.reverse();
        for (const [hc, vc] of pts) {
          const q = [0, 0, 0]; q[a] = pl; q[H] = hc; q[V] = vc;
          p.pos.push(q[0], q[1], q[2]); p.nor.push(nrm[0], nrm[1], nrm[2]);
          const c = this.colour(dd, q[0], q[1], q[2], k, shade ? shade(q[0], q[1], q[2], d) : null);
          p.col.push(c[0], c[1], c[2]);
        }
        p.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
      }
    }
  }
  tri(d, ns, a, b, c) {
    const p = this.part(d.mat, ns), i0 = p.pos.length / 3;
    const n = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a)).cross(new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a))).normalize();
    for (const q of [a, b, c]) { p.pos.push(q[0], q[1], q[2]); p.nor.push(n.x, n.y, n.z); const cc = this.colour(d, q[0], q[1], q[2], 1, null); p.col.push(cc[0], cc[1], cc[2]); }
    p.idx.push(i0, i0 + 1, i0 + 2);
  }
  // any BufferGeometry placed by matrix (cylinders, rocks)
  geo(d, ns, g, mtx, shade = null) {
    const p = this.part(d.mat, ns), P = g.attributes.position, N = g.attributes.normal, i0 = p.pos.length / 3;
    const nm = new THREE.Matrix3().getNormalMatrix(mtx), v = new THREE.Vector3(), w = new THREE.Vector3(), k = 1 + (ihash(mtx.elements[12] * 10, mtx.elements[14] * 10, 3) - 0.5) * (d.pat?.amp ?? 0);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(mtx); w.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      p.pos.push(v.x, v.y, v.z); p.nor.push(w.x, w.y, w.z);
      const c = this.colour(d, v.x, v.y, v.z, k, shade ? shade(v.x, v.y, v.z, d) : null);
      p.col.push(c[0], c[1], c[2]);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) p.idx.push(i0 + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) p.idx.push(i0 + i);
  }
  cyl(d, ns, x, y0, z, r, h) { this.geo(d, ns, _cyl, new THREE.Matrix4().compose(new THREE.Vector3(x, y0 + h / 2, z), new THREE.Quaternion(), new THREE.Vector3(r, h, r))); }
  build() {
    const g = new THREE.Group();
    for (const p of this.parts.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3));
      geo.setIndex(p.idx);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, p.m);
      mesh.castShadow = !p.ns && !p.m.transparent;
      mesh.receiveShadow = !p.m.transparent;
      mesh.matrixAutoUpdate = false;
      g.add(mesh);
    }
    return g;
  }
}

// ------------------------------------------------------------ the generic detailer
const FW = 0.09;   // window / door architrave width
const overlap = (A, q) => A[0] < q.max.x && A[3] > q.min.x && A[1] < q.max.y && A[4] > q.min.y && A[2] < q.max.z && A[5] > q.min.z;

export function decorate(b, st) {
  const B = new Batch(), walls = b.walls, boxes = b.boxes;
  const wallBoxes = boxes.filter((q) => q.role === 'wall');
  const src = wallBoxes.length ? wallBoxes : boxes;
  let fx0 = Infinity, fx1 = -Infinity, fz0 = Infinity, fz1 = -Infinity, base = Infinity, top = -Infinity;
  for (const q of src) {
    fx0 = Math.min(fx0, q.min.x); fx1 = Math.max(fx1, q.max.x); fz0 = Math.min(fz0, q.min.z); fz1 = Math.max(fz1, q.max.z);
    base = Math.min(base, q.min.y); top = Math.max(top, q.max.y);
  }
  const cx = (fx0 + fx1) / 2, cz = (fz0 + fz1) / 2, flip = !!b.rot;
  const L = (lx, lz) => (flip ? [cx - lx, cz - lz] : [cx + lx, cz + lz]);            // building-local -> world
  const seedOf = (x, y, z) => { const lx = flip ? cx - x : x - cx, lz = flip ? cz - z : z - cz; return hashStr(`${b.id}|${lx.toFixed(1)}|${y.toFixed(1)}|${lz.toFixed(1)}`); };
  const tint = st.tint ?? surfaceColor(b.surface || walls[0]?.surface || src[0]?.surface);
  const M = {
    ext: material(st.ext ?? 'plaster', tint),
    int: material(st.int ?? 'plaster', st.intTint ?? 0xd8d2c4),
    floor: material(st.floor ?? 'boards', st.floorTint ?? 0x8a6a48),
    ceil: material(st.ceil ?? 'plaster', st.ceilTint ?? 0xe4e0d8),
    roof: material(st.roof ?? 'tar', st.roofTint ?? 0x3e4044),
    trim: flat(st.trim ?? 0xd8d0bf, 0.8),
    frame: flat(st.frame ?? 0xe9e4d8, 0.6),
    plinth: st.plinth ? material(st.plinthKind ?? 'concrete', st.plinth) : null,
    lintel: st.lintel === 'wood' ? material('wood', st.woodTint ?? 0x6a4a2e) : st.lintel === 'brick' ? material('brick', lighten(tint, 0.12)) : flat(st.trim ?? 0xd8d0bf, 0.85),
    door: material(st.doorKind ?? 'wood', st.door ?? 0x5b3d27),
    metal: flat(st.metal ?? 0x50555c, 0.6),
    wood: material('wood', st.woodTint ?? 0x6a4a2e),
    stairs: material(st.stairKind ?? 'concrete', st.stairTint ?? 0x8a8b8c),
    skirt: flat(st.skirt ?? 0x4a4643, 0.6),
    glass: glassMat(),
  };
  if (st.ruin) M.int = M.ext;
  // ground grime (and moss on ruins) towards the foot of exterior faces
  const g0 = st.grime ?? 0.32;
  const ground = (by) => (x, y, z, m) => {
    if (m !== M.ext && m !== M.plinth) return null;
    const k = clamp01((y - by) / 1.6), d = g0 * (1 - k);
    return st.moss ? [1 - d, 1 - d * 0.75, 1 - d * 1.05] : [1 - d, 1 - d * 0.97, 1 - d * 0.93];
  };
  const shadeExt = ground(base);
  const misc = (q) => {
    const custom = st.misc?.(q, M);
    if (custom) return custom;
    return { dark: M.metal, crate: M.wood, concrete: material('concrete', 0x8a8b8c), canvas: material('fabric', surfaceColor('canvas')), roof: M.roof, floor: M.floor }[q.surface] ?? material(st.ext ?? 'plaster', surfaceColor(q.surface));
  };

  // which side of each wall faces outside (0: an interior partition)
  for (const w of walls) {
    const e = 0.06, lo = w.c - w.t / 2, hi = w.c + w.t / 2;
    w.out = st.allInterior ? 0 : w.alongX ? (Math.abs(lo - fz0) < e ? -1 : Math.abs(hi - fz1) < e ? 1 : 0) : (Math.abs(lo - fx0) < e ? -1 : Math.abs(hi - fx1) < e ? 1 : 0);
  }
  // a box in a wall's own frame: s along the wall, y up, o out from its centre line on `side`
  const WB = (w, side, s0, s1, y0, y1, o0, o1) => {
    const a = w.c + side * o0, c = w.c + side * o1, lo = Math.min(a, c), hi = Math.max(a, c);
    return w.alongX ? [s0, y0, lo, s1, y1, hi] : [lo, y0, s0, hi, y1, s1];
  };
  const WP = (w, side, s, y, o) => (w.alongX ? [s, y, w.c + side * o] : [w.c + side * o, y, s]);
  const solidAt = (A) => boxes.some((q) => q.role !== 'wall' && q.role !== 'floor' && q.role !== 'roof' && overlap(A, q));

  // ---- the recorded boxes, re-skinned
  let roofTop = null, parapet = false;
  for (const q of boxes) {
    const ns = !!q.opts.noShadow, A = [q.min.x, q.min.y, q.min.z, q.max.x, q.max.y, q.max.z];
    if (q.role === 'wall') {
      const w = walls[q.wall], ta = w.alongX ? 2 : 0;
      const part = st.partition ? material(st.partition, lighten(surfaceColor(w.surface), 0.35)) : M.int;
      B.box(A, (a, sg) => (w.out ? (a === ta && sg !== w.out ? M.int : M.ext) : st.ruin ? M.ext : part), ns, w.out || st.ruin ? shadeExt : null);
    } else if (q.role === 'roof') {
      B.box(A, (a, sg) => (a === 1 ? (sg > 0 ? M.roof : M.ceil) : M.trim), ns);
      if (!roofTop || q.max.y > roofTop.max.y) roofTop = q;
    } else if (q.role === 'floor') {
      const fm = st.floorFor?.(q) ?? M.floor;
      B.box(A, (a, sg) => (a === 1 ? (sg > 0 ? fm : M.ceil) : M.int), ns);
    } else if (q.role === 'stairs') {
      B.box(A, q.surface === 'crate' ? M.wood : M.stairs, ns);
    } else if (q.role === 'parapet') {
      parapet = true;
      B.box(A, (a, sg) => (a === 1 && sg > 0 ? M.trim : M.ext), ns, shadeExt);
      B.box([A[0] - 0.04, A[4] - 0.06, A[2] - 0.04, A[3] + 0.04, A[4] + 0.03, A[5] + 0.04], M.trim, ns);     // coping
    } else {
      const m = misc(q);
      B.box(A, m, ns, st.ruin ? ground(q.min.y) : null);
      if (st.rubble && q.max.y - q.min.y > 0.9) rubbleAround(q);
    }
  }

  // ---- walls: openings, bands, skirting
  for (const w of walls) {
    const f = w.t / 2, sides = w.out ? [w.out, -w.out] : [1, -1];
    const ops = w.openings.map((o) => ({ ...o, s0: w.a0 + o.at - o.w / 2, s1: w.a0 + o.at + o.w / 2, yb: w.y + o.bottom, yt: w.y + o.top, door: o.bottom < 0.05, topless: o.top >= w.h - 0.01 }));
    const free = (s0, s1, self) => s0 >= w.a0 + 0.05 && s1 <= w.a1 - 0.05 && !ops.some((o) => o !== self && s1 > o.s0 - 0.15 && s0 < o.s1 + 0.15);
    for (const o of ops) {
      const { s0, s1, yb, yt } = o;
      if (st.frames !== false && !st.ruin) for (const side of sides) {
        const ext = w.out && side === w.out, p = ext ? 0.045 : 0.025, fm = ext ? M.frame : st.intFrame ? flat(st.intFrame, 0.9) : M.frame;
        const head = o.topless ? 0 : FW;
        B.box(WB(w, side, s0 - FW, s0, o.door ? w.y : yb, yt + head, f - 0.01, f + p), fm);
        B.box(WB(w, side, s1, s1 + FW, o.door ? w.y : yb, yt + head, f - 0.01, f + p), fm);
        if (head) B.box(WB(w, side, s0 - FW, s1 + FW, yt, yt + FW, f - 0.01, f + p), fm);
        if (!o.door && !ext) B.box(WB(w, side, s0 - 0.05, s1 + 0.05, yb - 0.03, yb + 0.02, f - 0.05, f + 0.06), fm);   // inside stool
      }
      const es = w.out || 1;      // exterior side (or either side of a partition)
      if (!o.door) {
        if (w.out && st.sill !== false) B.box(WB(w, es, s0 - 0.1, s1 + 0.1, yb - 0.07, yb, f - 0.05, f + 0.13), st.ruin ? M.ext : M.trim, false, st.ruin ? shadeExt : null);
        if (st.lintel && !o.topless && yt + 0.2 <= w.y + w.h + 0.01 && w.out) {
          const wd = st.lintel === 'wood';
          B.box(WB(w, es, s0 - (wd ? 0.25 : 0.16), s1 + (wd ? 0.25 : 0.16), yt + (st.frames === false || st.ruin ? 0 : FW), yt + (wd ? 0.18 : 0.2) + (st.frames === false || st.ruin ? 0 : FW * 0.4), f - 0.02, f + (wd ? 0.07 : 0.035)), M.lintel);
        }
        if (st.glass !== false && !st.ruin) windowGlass(w, es, o, f);
        if (st.shutters && w.out) {
          const lw = o.w / 2, col = flat(st.shutters, 0.75);
          for (const [a0, a1] of [[s0 - FW - lw - 0.02, s0 - FW - 0.02], [s1 + FW + 0.02, s1 + FW + lw + 0.02]]) {
            if (!free(a0, a1, o)) continue;
            B.box(WB(w, es, a0, a1, yb, yt, f, f + 0.035), col);
            for (let y = yb + 0.12; y < yt - 0.05; y += 0.14) B.box(WB(w, es, a0 + 0.04, a1 - 0.04, y, y + 0.03, f + 0.035, f + 0.05), col);
          }
        }
      } else {
        if (st.doors !== false && !st.ruin) doorLeaves(w, o, f, free);
        if (w.out && Math.abs(w.y - base) < 0.05) {
          if (st.awning) {
            const aw = material('fabric', st.awning);
            B.box(WB(w, es, s0 - 0.4, s1 + 0.4, yt + 0.32, yt + 0.4, f, f + 1.0), aw);
            B.box(WB(w, es, s0 - 0.4, s1 + 0.4, yt + 0.14, yt + 0.4, f + 0.97, f + 1.0), aw);
            for (const s of [s0 - 0.35, s1 + 0.3]) B.box(WB(w, es, s, s + 0.05, yt + 0.12, yt + 0.32, f, f + 0.9), M.metal);
          }
          if (st.lamp && yt + 0.55 < w.y + w.h) {
            const sm = (s0 + s1) / 2;
            B.box(WB(w, es, sm - 0.16, sm + 0.16, yt + 0.12 + (st.awning ? 0.4 : 0), yt + 0.2 + (st.awning ? 0.4 : 0), f, f + 0.2), M.metal);
            B.box(WB(w, es, sm - 0.11, sm + 0.11, yt + 0.02 + (st.awning ? 0.4 : 0), yt + 0.12 + (st.awning ? 0.4 : 0), f + 0.02, f + 0.17), lampMat());
          }
        }
      }
    }
    // horizontal bands on the outside (they wrap round the corners: the range is the whole footprint)
    const band = (side, y0, y1, p, m, r0, r1, o0 = f - 0.01) => {
      let segs = [[r0, r1]];
      for (const o of ops) {
        if (o.yt <= y0 || o.yb >= y1) continue;
        segs = segs.flatMap(([a, c]) => (o.s1 <= a || o.s0 >= c ? [[a, c]] : [[a, o.s0 - (o.door ? 0 : FW)], [o.s1 + (o.door ? 0 : FW), c]].filter(([u, v]) => v - u > 0.02)));
      }
      for (const [a, c] of segs) B.box(WB(w, side, a, c, y0, y1, o0, f + p), m, false, m === M.plinth ? shadeExt : null);
    };
    if (w.out) {
      const p = 0.05, [r0, r1] = w.alongX ? [fx0 - p, fx1 + p] : [fz0 - p, fz1 + p];
      if (M.plinth && Math.abs(w.y - base) < 0.05) band(w.out, w.y, w.y + (st.plinthH ?? 0.4), p, M.plinth, r0, r1);
      if (st.band && w.y - base > 0.5) band(w.out, w.y - 0.1, w.y + 0.1, 0.04, M.trim, r0, r1);
      if (st.cornice && Math.abs(w.y + w.h - top) < 0.05) {
        band(w.out, top - 0.26, top, 0.05, M.trim, r0, r1);
        band(w.out, top - 0.14, top, 0.1, M.trim, r0 - 0.05, r1 + 0.05);
      }
      if (st.beams && Math.abs(w.y + w.h - top) < 0.05) {
        for (let s = w.a0 + 0.6; s < w.a1 - 0.4; s += 0.9) B.box(WB(w, w.out, s - 0.08, s + 0.08, top - 0.34, top - 0.18, f - 0.01, f + 0.38), M.wood);
      }
    }
    if (!st.ruin && st.skirting !== false) for (const side of (w.out ? [-w.out] : [1, -1])) band(side, w.y, w.y + 0.1, 0.015, M.skirt, w.a0, w.a1);
    if (st.rubble) rubbleAlong(w, ops);
  }

  // ---- corners: quoins or metal corner trims
  if (walls.some((w) => w.out) && (st.quoins || st.corners)) {
    const y0 = base + (M.plinth ? st.plinthH ?? 0.4 : 0), y1 = top - (st.cornice ? 0.26 : 0), p = 0.035;
    for (const x of [fx0, fx1]) for (const z of [fz0, fz1]) {
      const sx = x === fx1 ? 1 : -1, sz = z === fz1 ? 1 : -1;
      const xs = (a, c) => [Math.min(x + sx * a, x + sx * c), Math.max(x + sx * a, x + sx * c)];
      const zs = (a, c) => [Math.min(z + sz * a, z + sz * c), Math.max(z + sz * a, z + sz * c)];
      if (st.quoins) {
        const qm = st.quoins === true ? M.trim : material(st.quoinKind ?? 'stone', st.quoins);
        let i = 0;
        for (let y = y0 + 0.02; y + 0.28 <= y1; y += 0.34, i++) {
          const la = i % 2 ? 0.26 : 0.46, lb = i % 2 ? 0.46 : 0.26;
          const [ax0, ax1] = xs(-la, p), [az0, az1] = zs(-0.01, p);
          B.box([ax0, y, az0, ax1, y + 0.3, az1], qm);
          const [bx0, bx1] = xs(-0.01, p), [bz0, bz1] = zs(-lb, p);
          B.box([bx0, y, bz0, bx1, y + 0.3, bz1], qm);
        }
      } else {
        const [ax0, ax1] = xs(-0.16, 0.05), [az0, az1] = zs(-0.01, 0.05), [bx0, bx1] = xs(-0.01, 0.05), [bz0, bz1] = zs(-0.16, 0.05);
        B.box([ax0, y0, az0, ax1, top, az1], M.metal); B.box([bx0, y0, bz0, bx1, top, bz1], M.metal);
      }
    }
  }

  // ---- roof edge: coping round a bare roof, gutters and downpipes
  if (roofTop && !parapet) {
    const r = roofTop, y = r.max.y;
    if (st.coping !== false) for (const A of [[r.min.x - 0.03, y - 0.08, r.min.z - 0.03, r.max.x + 0.03, y + 0.03, r.min.z + 0.08], [r.min.x - 0.03, y - 0.08, r.max.z - 0.08, r.max.x + 0.03, y + 0.03, r.max.z + 0.03], [r.min.x - 0.03, y - 0.08, r.min.z, r.min.x + 0.08, y + 0.03, r.max.z], [r.max.x - 0.08, y - 0.08, r.min.z, r.max.x + 0.03, y + 0.03, r.max.z]]) B.box(A, st.copingMat?.(M) ?? M.metal);
    if (st.gutters) {
      const alongX = fx1 - fx0 >= fz1 - fz0, ry0 = r.min.y;
      for (const sd of [1, -1]) {
        // gutter along the long side, and a downpipe at its end (diagonally opposite ends: keeps the symmetry)
        const face = alongX ? (sd > 0 ? fz1 : fz0) : (sd > 0 ? fx1 : fx0), edge = alongX ? (sd > 0 ? r.max.z : r.min.z) : (sd > 0 ? r.max.x : r.min.x);
        if (alongX) B.box([r.min.x, ry0 - 0.02, Math.min(edge, edge + sd * 0.15), r.max.x, ry0 + 0.14, Math.max(edge, edge + sd * 0.15)], M.metal);
        else B.box([Math.min(edge, edge + sd * 0.15), ry0 - 0.02, r.min.z, Math.max(edge, edge + sd * 0.15), ry0 + 0.14, r.max.z], M.metal);
        const along = alongX ? (sd > 0 ? fx1 - 0.3 : fx0 + 0.3) : (sd > 0 ? fz0 + 0.3 : fz1 - 0.3);
        const blocked = walls.some((w) => w.out === sd && w.alongX === alongX && w.openings.some((o) => Math.abs(w.a0 + o.at - along) < o.w / 2 + 0.25));
        if (blocked) continue;
        const o0 = face + sd * 0.03, o1 = face + sd * 0.13, e1 = edge + sd * 0.08, P = (a, b, y0, y1, c, d) => (alongX ? [a, y0, Math.min(c, d), b, y1, Math.max(c, d)] : [Math.min(c, d), y0, a, Math.max(c, d), y1, b]);
        B.box(P(along - 0.05, along + 0.05, base + 0.12, ry0 - 0.1, o0, o1), M.metal);
        B.box(P(along - 0.05, along + 0.05, ry0 - 0.16, ry0 + 0.02, o0, e1), M.metal);
        B.box(P(along - 0.06, along + 0.06, base, base + 0.14, o0, face + sd * 0.3), M.metal);
        for (let yy = base + 1.2; yy < ry0 - 0.4; yy += 1.4) B.box(P(along - 0.07, along + 0.07, yy, yy + 0.05, face, o1 + 0.01), M.metal);
      }
    }
  }

  // ---- rooftop kit (only on roofs nobody stands on)
  if (roofTop && !b.roofAccess && st.clutter) {
    const r = roofTop, y = r.max.y, w = r.max.x - r.min.x, d = r.max.z - r.min.z;
    const alongX = w >= d, Lw = alongX ? w : d, Ld = alongX ? d : w;
    const at = (u, v) => L(alongX ? u : v, alongX ? v : u);      // u along the long axis
    const ac = flat(st.acColor ?? 0xb9bdc0, 0.6), dark = flat(0x2c2f33, 0.6);
    if (Lw > 4 && Ld > 3.4) {
      for (const [u, v] of (Lw > 9 ? [[-Lw * 0.22, -Ld * 0.12], [Lw * 0.26, Ld * 0.1]] : [[-Lw * 0.15, -Ld * 0.1]])) {
        const [x, z] = at(u, v), hx = alongX ? 0.55 : 0.4, hz = alongX ? 0.4 : 0.55;
        B.box([x - hx, y, z - hz, x + hx, y + 0.08, z + hz], dark);
        B.box([x - hx + 0.03, y + 0.08, z - hz + 0.03, x + hx - 0.03, y + 0.74, z + hz - 0.03], ac);
        B.cyl(dark, false, x, y + 0.74, z, 0.27, 0.02);
        B.box([x - 0.3, y + 0.76, z - 0.015, x + 0.3, y + 0.78, z + 0.015], ac); B.box([x - 0.015, y + 0.76, z - 0.3, x + 0.015, y + 0.78, z + 0.3], ac);
        for (let k = 0; k < 5; k++) {
          const yy = y + 0.18 + k * 0.1;
          if (alongX) B.box([x - hx + 0.1, yy, z + hz - 0.03, x + hx - 0.1, yy + 0.03, z + hz + 0.01], dark);
          else B.box([x + hx - 0.03, yy, z - hz + 0.1, x + hx + 0.01, yy + 0.03, z + hz - 0.1], dark);
        }
        // pipe run from the unit along the roof
        const [px, pz] = at(u + 1.2, v);
        B.box([Math.min(px, x) - 0.04, y, Math.min(pz, z) - 0.04, Math.max(px, x) + 0.04, y + 0.08, Math.max(pz, z) + 0.04], dark);
      }
    }
    if (Lw > 3 && Ld > 2.5) {
      for (const [u, v] of [[Lw * 0.3, -Ld * 0.28], [Lw * 0.36, -Ld * 0.2]]) {
        const [x, z] = at(u, v);
        B.cyl(dark, false, x, y, z, 0.07, 0.55); B.cyl(dark, false, x, y + 0.55, z, 0.11, 0.05);
      }
      const [hx, hz] = at(-Lw * 0.02, Ld * 0.26);
      B.box([hx - 0.45, y, hz - 0.45, hx + 0.45, y + 0.16, hz + 0.45], ac);
      B.box([hx - 0.2, y + 0.16, hz - 0.03, hx + 0.2, y + 0.2, hz + 0.03], dark);
    }
    st.roofExtra?.({ B, M, y, at, Lw, Ld, flat });
  }

  // ---- doors: open leaves folded flat against the inside wall, or a roller shutter
  function doorLeaves(w, o, f, free) {
    const side = w.out ? -w.out : 1, { s0, s1, yt } = o;
    if (o.w >= 3) {
      B.box(WB(w, side, s0 - 0.12, s1 + 0.12, yt + 0.02, yt + 0.5, f, f + 0.42), M.metal);
      for (const s of [s0 - 0.1, s1]) B.box(WB(w, side, s, s + 0.1, w.y, yt + 0.02, f, f + 0.1), M.metal);
      B.box(WB(w, -side, s0 - 0.05, s1 + 0.05, yt, yt + 0.06, f - 0.01, f + 0.08), M.metal);
      return;
    }
    const n = o.w > 1.2 ? 2 : 1, lw = o.w / n;
    for (const [a0, a1] of (n === 2 ? [[s0 - FW - lw, s0 - FW], [s1 + FW, s1 + FW + lw]] : [[s0 - FW - lw, s0 - FW]])) {
      const A = WB(w, side, a0, a1, w.y + 0.03, yt - 0.04, f + 0.03, f + 0.08);
      if (!free(a0, a1, o) || solidAt(A)) continue;
      B.box(A, M.door);
      const hs = a0 + (a0 < s0 ? 0.1 : lw - 0.14);
      B.box(WB(w, side, hs, hs + 0.04, w.y + 0.98, w.y + 1.1, f + 0.08, f + 0.13), M.metal);
    }
  }
  // ---- window: casement frame in the reveal and a few broken panes in its corners
  function windowGlass(w, side, o, f) {
    const { s0, s1, yb, yt } = o, k = 0.045, o0 = f - 0.12, o1 = f - 0.07;
    B.box(WB(w, side, s0, s0 + k, yb, yt, o0, o1), M.frame); B.box(WB(w, side, s1 - k, s1, yb, yt, o0, o1), M.frame);
    B.box(WB(w, side, s0, s1, yt - k, yt, o0, o1), M.frame); B.box(WB(w, side, s0, s1, yb, yb + k, o0, o1), M.frame);
    const R = rng(seedOf(...WP(w, side, (s0 + s1) / 2, yb, 0))), og = f - 0.095;
    const u0 = s0 + k, u1 = s1 - k, v0 = yb + k, v1 = yt - k;
    for (const [cu, cv, du, dv] of [[u0, v0, 1, 1], [u1, v0, -1, 1], [u0, v1, 1, -1], [u1, v1, -1, -1]]) {
      if (R() > 0.55) continue;
      const ru = (0.12 + R() * 0.3) * (u1 - u0), rv = (0.15 + R() * 0.35) * (v1 - v0);
      const c = WP(w, side, cu, cv, og), pu = WP(w, side, cu + du * ru, cv, og), pv = WP(w, side, cu, cv + dv * rv, og);
      const m = WP(w, side, cu + du * ru * (0.25 + R() * 0.3), cv + dv * rv * (0.25 + R() * 0.3), og);
      B.tri(M.glass, false, c, pu, m); B.tri(M.glass, false, c, m, pv);
    }
  }
  // ---- ruins: loose stones at the foot of walls
  function rubbleAlong(w, ops) {
    const R = rng(seedOf(...WP(w, 1, (w.a0 + w.a1) / 2, w.y, 0)));
    const n = Math.round((w.a1 - w.a0) * 1.4);
    for (let i = 0; i < n; i++) {
      const s = w.a0 + R() * (w.a1 - w.a0), side = R() < 0.5 ? 1 : -1;
      if (ops.some((o) => o.door && s > o.s0 - 0.3 && s < o.s1 + 0.3)) continue;
      rock(...WP(w, side, s, w.y, w.t / 2 + 0.08 + R() * 0.45), w.y, R);
    }
  }
  function rubbleAround(q) {
    const R = rng(seedOf(q.min.x, q.min.y, q.min.z) ^ hashStr(b.id));
    const per = (q.max.x - q.min.x + q.max.z - q.min.z) * 1.2;
    for (let i = 0; i < per; i++) {
      const alongX = R() < 0.5, side = R() < 0.5;
      const x = alongX ? q.min.x + R() * (q.max.x - q.min.x) : side ? q.max.x + 0.08 + R() * 0.4 : q.min.x - 0.08 - R() * 0.4;
      const z = alongX ? (side ? q.max.z + 0.08 + R() * 0.4 : q.min.z - 0.08 - R() * 0.4) : q.min.z + R() * (q.max.z - q.min.z);
      rock(x, q.min.y, z, q.min.y, R);
    }
  }
  function rock(x, y, z, by, R) {
    const s = 0.08 + R() * 0.12;
    const mtx = new THREE.Matrix4().compose(new THREE.Vector3(x, y + s * 0.25, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(R() * 3, R() * 3, R() * 3)), new THREE.Vector3(s * (1 + R() * 0.6), s * 0.55, s * (1 + R() * 0.4)));
    B.geo(M.ext, false, _rock, mtx, ground(by));
  }

  st.extra?.({ B, M, b, fx0, fx1, fz0, fz1, base, top, L, flat, material, roofTop });
  return B.build();
}

// Temple stone: every box in carved, mossy blocks; pillars get a base and a capital, the shrine roof a cornice, the
// altar a top slab.
function shrine(b) {
  const B = new Batch(), st = b.style || {}, m = material('temple', st.tint ?? 0x9a957f), trim = material('temple', st.trimTint ?? 0xaaa58f);
  const moss = (by) => (x, y) => { const k = clamp01((y - by) / 1.4), d = 0.35 * (1 - k); return [1 - d * 1.1, 1 - d * 0.5, 1 - d * 1.2]; };
  const ring = (q, y0, y1, p, mt = trim) => B.box([q.min.x - p, y0, q.min.z - p, q.max.x + p, y1, q.max.z + p], mt, false, moss(q.min.y));
  for (const q of b.boxes) {
    const A = [q.min.x, q.min.y, q.min.z, q.max.x, q.max.y, q.max.z], w = q.max.x - q.min.x, d = q.max.z - q.min.z, h = q.max.y - q.min.y;
    B.box(A, m, !!q.opts.noShadow, moss(q.min.y));
    if (q.role === 'stairs') continue;
    if (h > 1.5 * Math.max(w, d)) {
      ring(q, q.min.y, q.min.y + 0.22, 0.09); ring(q, q.min.y + 0.22, q.min.y + 0.3, 0.05);
      ring(q, q.max.y - 0.36, q.max.y - 0.28, 0.04); ring(q, q.max.y - 0.28, q.max.y, 0.11);
      for (const k of [0.3, 0.7]) {             // fluting
        B.box([q.min.x + w * k - 0.02, q.min.y + 0.3, q.min.z - 0.015, q.min.x + w * k + 0.02, q.max.y - 0.36, q.max.z + 0.015], trim);
        B.box([q.min.x - 0.015, q.min.y + 0.3, q.min.z + d * k - 0.02, q.max.x + 0.015, q.max.y - 0.36, q.min.z + d * k + 0.02], trim);
      }
    } else if (w > 3 && d > 3 && h < 0.8 && q.min.y > 3) {
      ring(q, q.max.y - 0.1, q.max.y + 0.04, 0.08); ring(q, q.min.y, q.min.y + 0.12, 0.03);
    } else if (h <= 1.2 && w < 3 && d < 3) {
      ring(q, q.max.y - 0.12, q.max.y + 0.02, 0.07); ring(q, q.min.y, q.min.y + 0.12, 0.05);
    }
  }
  return B.build();
}

// ------------------------------------------------------------ the registry
// Styles for `decorate` (any field can be overridden per building with `style` in beginBuilding).
export const STYLES = {
  // red-brick town house: stone plinth, floor bands, cornice, stone lintels, gutters, rooftop AC
  townhouse: { ext: 'brick', plinth: 0x6a6660, plinthKind: 'stone', band: true, cornice: true, lintel: 'stone', trim: 0xd2c9b6, frame: 0xe8e2d4, gutters: true, clutter: true, lamp: true, floor: 'boards', roof: 'tar' },
  // rendered (plastered) house: quoins, shutters
  plasterhouse: { ext: 'plaster', tint: 0xc2b9a5, plinth: 0x77736c, band: true, cornice: true, quoins: true, lintel: 'stone', trim: 0xe0d8c6, frame: 0xf0ece2, shutters: 0x3e5c4a, gutters: true, clutter: true, lamp: true, floor: 'tiles', floorTint: 0x9a8f80, roof: 'gravel', roofTint: 0x7a7670 },
  // corner shop: plaster, awning over the doors, tiled floor
  shop: { ext: 'plaster', tint: 0xc9b48c, plinth: 0x5b4f44, cornice: true, quoins: 0xb9a888, lintel: 'stone', trim: 0xe6dcc6, frame: 0x3a4a3e, awning: 0x2f5c44, gutters: true, clutter: true, lamp: true, floor: 'tiles', floorTint: 0xa89a84, roof: 'tar' },
  // the brickworks' kiln house: brick lintels, dark plinth, soot-black kiln
  brickworks: { ext: 'brick', plinth: 0x4b3a33, plinthKind: 'brick', cornice: true, lintel: 'brick', quoins: true, trim: 0xb89a80, frame: 0x4a3a30, gutters: true, floor: 'screed', floorTint: 0x7b736a, grime: 0.42, misc: (q) => (q.surface === 'dark' ? material('brick', 0x4a3029) : null) },
  // sand-plaster adobe: wooden lintels and roof beams, mud plinth, tiled floors
  adobe: { ext: 'adobe', plinth: 0x8a7458, plinthKind: 'plaster', plinthH: 0.5, lintel: 'wood', frame: 0x6b4a2e, intFrame: 0x6b4a2e, beams: true, shutters: 0x4d6f7a, door: 0x6e4a2c, floor: 'tiles', floorTint: 0xa0644a, roof: 'gravel', roofTint: 0x9a8a6e, clutter: true, grime: 0.4, copingMat: (M) => M.trim, trim: 0xb9a582 },
  // rough stone cottage: big quoins, wooden lintels
  cottage: { ext: 'stone', quoins: 0xb3aa98, lintel: 'wood', frame: 0x5a4430, intFrame: 0x5a4430, door: 0x4f3a28, floor: 'boards', roof: 'tar', clutter: true, gutters: true, grime: 0.45, trim: 0x8f8778 },
  // insulated prefab (research station): metal panels, corner trims, snow on the roof, metal doors
  prefab: { ext: 'panel', corners: true, plinth: 0x3c4044, plinthKind: 'concrete', plinthH: 0.5, band: true, trim: 0x5a6068, frame: 0xd8dde2, doorKind: 'panel', door: 0x8c9399, metal: 0x6a7077, floor: 'screed', floorTint: 0x6e7276, roof: 'snow', roofTint: 0xe8eef4, clutter: true, lamp: true, acColor: 0xd5d9dc, grime: 0.25 },
  // corrugated warehouse: concrete plinth, steel corners, roller shutters, metal roof, door lamps
  warehouse: { ext: 'corrugated', int: 'corrugated', intTint: 0x7e8c99, corners: true, plinth: 0x77797a, plinthH: 0.9, cornice: true, trim: 0x2f4f72, frame: 0x2c2f33, doorKind: 'panel', door: 0x55626e, metal: 0x3d434a, gutters: true, clutter: true, lamp: true, floor: 'screed', floorTint: 0x67696b, roof: 'metalroof', roofTint: 0x6d7a86, ceil: 'corrugated', ceilTint: 0x7e8c99, grime: 0.4 },
  // office interior: painted walls, aluminium frames, tiled lobby, carpet upstairs, ceiling tiles with light panels
  office: {
    ext: 'concrete', tint: 0xa3a5a6, int: 'plaster', intTint: 0xdcdad4, partition: 'plaster', frame: 0x50565c5, intFrame: 0x50565c,
    floor: 'carpet', floorTint: 0x4a5560, ceil: 'ceiling', ceilTint: 0xe8e8e4, roof: 'gravel', roofTint: 0x77777a, stairTint: 0x9a9b9c, door: 0x8a6a4a, skirt: 0x3a3d40, trim: 0xbfc2c4,
    floorFor: (q) => (q.max.y < 0.5 ? material('tiles', 0xb8b4aa) : null),
    misc: (q, M) => (q.surface === 'dark' && q.max.y - q.min.y > 1.8 ? (a) => (a === 1 ? M.metal : material('rack', 0x24272b))
      : q.surface === 'wall' ? M.int : q.surface === 'blue' ? material('plaster', 0x8fa6bf) : q.surface === 'green' ? flat(0x4f6b3e, 0.8) : q.surface === 'crate' ? material('wood', 0x9a7a55) : null),
  },
  // roofless ruin: stone both sides, rubble, moss, no frames / doors
  ruin: { ext: 'stone', ruin: true, lintel: 'wood', moss: true, grime: 0.4, rubble: true, frames: false, glass: false },
};

export const MODELS = {
  blockout,
  shrine,
  ...Object.fromEntries(Object.entries(STYLES).map(([k, st]) => [k, (b) => decorate(b, { ...st, ...(b.style || {}) })])),
};
export const OVERRIDES = {};
export function registerModel(name, fn) { MODELS[name] = fn; }

// the old look: one grid-textured mesh per box
function blockout(b, world) {
  const g = new THREE.Group();
  for (const q of b.boxes) world.boxMesh((q.min.x + q.max.x) / 2, q.min.y, (q.min.z + q.max.z) / 2, q.max.x - q.min.x, q.max.y - q.min.y, q.max.z - q.min.z, q.surface, q.opts, g);
  return g;
}

// Called by World.endBuilding: build the record's model and add it to the world.
export function buildBuilding(world, b) {
  const pick = OVERRIDES[b.id] ?? b.model ?? 'blockout';
  const fn = typeof pick === 'function' ? pick : MODELS[pick] || MODELS.blockout;
  let g;
  try { g = fn(b, world); } catch (e) { console.error('building model failed:', b.id, e); g = blockout(b, world); }
  g.name = 'building:' + b.id;
  g.userData.building = b.id;
  b.group = g;
  b.modelUsed = typeof pick === 'function' ? 'custom' : MODELS[pick] ? pick : 'blockout';
  world.group.add(g);
  return g;
}

// Replace a built building's visual (collision is untouched). model: a MODELS key or a function.
export function swapBuilding(world, id, model) {
  const b = world.buildings.find((x) => x.id === id);
  if (!b) return false;
  if (b.group) { world.group.remove(b.group); b.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
  const keep = OVERRIDES[id];
  OVERRIDES[id] = model;
  buildBuilding(world, b);
  if (keep === undefined) delete OVERRIDES[id]; else OVERRIDES[id] = keep;
  return true;
}
