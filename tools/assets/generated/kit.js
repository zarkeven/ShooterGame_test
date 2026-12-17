// Building blocks for the procedural library models (tools/assets/generated/*.js). Low poly by construction:
// cylinders 6-12 sides, spheres at most 8 x 6, lathes with few steps. Units are metres, y up, the model stands on
// y = 0 (bake-assets.js re-centres it on x/z). Colours are sRGB hex; each face gets a little brightness noise.
//
// Each generator file exports default [{ id, name, cat, tags: 'space separated', collide, tier?, build: () => Group }].
import * as THREE from '../../../renderer/src/three.js';

// muted palette (matches the game's terrain/buildings look)
export const C = {
  wood: 0x8a6a48, woodDark: 0x5e4630, woodLight: 0xb08d62, plank: 0x9c7b55, bark: 0x5b4636,
  steel: 0x8c9298, steelDark: 0x4d5257, iron: 0x3a3d40, rust: 0x8a4f2e, alu: 0xb9bec2, chrome: 0xc8ccd0,
  concrete: 0xa3a19b, concreteDark: 0x7c7a75, brick: 0x9a5240, stone: 0x8f8a80, asphalt: 0x3c3d3f, tar: 0x26272a,
  olive: 0x5b6142, oliveDark: 0x434832, khaki: 0x9a8a62, sand: 0xc2ab7c, tan: 0xb59d74, camo: 0x6b6a45,
  red: 0xa8362c, orange: 0xd0702a, yellow: 0xd9b23a, green: 0x4f7a43, blue: 0x3d5f8a, navy: 0x2b3a55, teal: 0x3f7a78,
  white: 0xe6e4dc, offwhite: 0xd4cfc2, cream: 0xe0d5b8, grey: 0x7f8284, greyDark: 0x45484b, black: 0x1f2022,
  rubber: 0x232425, glass: 0x5f7f8f, glassDark: 0x24343e, screen: 0x1a2228, fabric: 0x6d7f8c, fabricRed: 0x8c3d36,
  leather: 0x6a4630, leaf: 0x4f7037, leafDark: 0x3c5a2c, leafLight: 0x6f8d45, grass: 0x6b8a3e, hay: 0xcfb366,
  dirt: 0x6e5a42, mud: 0x54473a, ceramic: 0xece9e2, copper: 0xa8673d, gold: 0xb89540, canvas: 0xb9ad8c, snow: 0xeef0f2,
};

const MATS = new Map();
const mat = (hex, opacity = 1, ds = false) => {
  const k = hex + '|' + opacity + '|' + ds;
  if (!MATS.has(k)) {
    const m = new THREE.MeshBasicMaterial({ color: hex, side: ds ? THREE.DoubleSide : THREE.FrontSide });
    if (opacity < 1) { m.transparent = true; m.opacity = opacity; }
    MATS.set(k, m);
  }
  return MATS.get(k);
};

// deterministic random numbers
export function rng(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const shade = (hex, k) => {
  const f = (s) => Math.max(0, Math.min(255, Math.round(((hex >> s) & 255) * k)));
  return (f(16) << 16) | (f(8) << 8) | f(0);
};
export const mix = (a, b, t) => {
  const f = (s) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (f(16) << 16) | (f(8) << 8) | f(0);
};

// A model under construction. Every primitive takes (..., colour, x, y, z, opts) where y is the BOTTOM of the
// primitive (so things stack: a table top at y = 0.72) and opts = { rx, ry, rz, sx, sy, sz, o (opacity), ds (both sides) }.
export class B {
  constructor(group) { this.g = group || new THREE.Group(); if (!group) this.g.userData.noise = 0.1; }
  _add(geo, col, x, y, z, o = {}, yOff = 0) {
    const m = new THREE.Mesh(geo, mat(col, o.o ?? 1, !!(o.ds || o.open)));
    m.position.set(x, y + yOff, z);
    m.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
    if (o.sx || o.sy || o.sz) m.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
    this.g.add(m);
    return m;
  }
  // a child builder: its own origin (x, y, z) and turn (ry, plus optional rx/rz)
  sub(x = 0, y = 0, z = 0, ry = 0, o = {}) {
    const g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.set(o.rx || 0, ry, o.rz || 0);
    if (o.s) g.scale.setScalar(o.s);
    this.g.add(g);
    return new B(g);
  }
  box(w, h, d, col, x = 0, y = 0, z = 0, o) { return this._add(new THREE.BoxGeometry(w, h, d), col, x, y, z, o, h / 2); }
  // box centred on (x, y, z) instead of standing on y
  cbox(w, h, d, col, x = 0, y = 0, z = 0, o) { return this._add(new THREE.BoxGeometry(w, h, d), col, x, y, z, o); }
  cyl(r, h, col, x = 0, y = 0, z = 0, o = {}) {
    return this._add(new THREE.CylinderGeometry(o.r2 ?? r, r, h, o.seg || 8, 1, !!o.open), col, x, y, z, o, o.centre ? 0 : h / 2);
  }
  // horizontal cylinder along x (axis 'x') or z, centred on (x, y, z)
  hcyl(r, len, col, x = 0, y = 0, z = 0, o = {}) {
    const rot = o.axis === 'z' ? { rx: Math.PI / 2 } : { rz: Math.PI / 2 };
    return this._add(new THREE.CylinderGeometry(o.r2 ?? r, r, len, o.seg || 8, 1, !!o.open), col, x, y, z, { ...rot, ...o, rx: (rot.rx || 0) + (o.rx || 0), rz: (rot.rz || 0) + (o.rz || 0) });
  }
  cone(r, h, col, x = 0, y = 0, z = 0, o = {}) { return this._add(new THREE.ConeGeometry(r, h, o.seg || 8), col, x, y, z, o, h / 2); }
  sphere(r, col, x = 0, y = 0, z = 0, o = {}) { return this._add(new THREE.SphereGeometry(r, o.w || 8, o.h || 6), col, x, y, z, o); }
  // lathe profile [[radius, y], ...] bottom to top (double-sided when the profile is open at either end)
  lathe(pts, col, x = 0, y = 0, z = 0, o = {}) {
    if (pts[0][0] > 0.001 || pts[pts.length - 1][0] > 0.001) o = { ds: true, ...o };
    return this._add(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(Math.max(r, 0.0001), h)), o.seg || 8), col, x, y, z, o);
  }
  // a 2D outline [[x, y], ...] in the XY plane extruded `depth` along z (centred on z)
  extrude(pts, depth, col, x = 0, y = 0, z = 0, o = {}) {
    const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
    const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 4 });
    geo.translate(0, 0, -depth / 2);
    return this._add(geo, col, x, y, z, o);
  }
  // lumpy rock: an icosahedron with its corners pushed in/out (deterministic), scaled
  rock(r, col, x = 0, y = 0, z = 0, o = {}) {
    const geo = new THREE.IcosahedronGeometry(r, o.detail || 0);
    const P = geo.attributes.position, R = new Map(), rnd = rng(o.seed || 1);
    for (let i = 0; i < P.count; i++) {
      const k = `${P.getX(i).toFixed(4)},${P.getY(i).toFixed(4)},${P.getZ(i).toFixed(4)}`;
      if (!R.has(k)) R.set(k, 1 + (rnd() - 0.5) * (o.jitter ?? 0.45));
      const f = R.get(k);
      P.setXYZ(i, P.getX(i) * f * (o.sx || 1), P.getY(i) * f * (o.sy || 1), P.getZ(i) * f * (o.sz || 1));
    }
    if (o.flat !== undefined) for (let i = 0; i < P.count; i++) P.setY(i, Math.max(P.getY(i), -o.flat));
    geo.computeBoundingBox();
    const m = this._add(geo, col, x, y - geo.boundingBox.min.y, z, { ...o, sx: 0, sy: 0, sz: 0 });
    return m;
  }
  // a beam from point a to point b (square section t)
  beam(a, b, t, col, o = {}) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
    const geo = o.round ? new THREE.CylinderGeometry(t / 2, t / 2, len, o.seg || 6) : new THREE.BoxGeometry(t, len, t);
    const m = new THREE.Mesh(geo, mat(col));
    m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    this.g.add(m);
    return m;
  }
  pipe(a, b, r, col, seg = 6) { return this.beam(a, b, r * 2, col, { round: true, seg }); }
}

export const model = (fn) => () => { const b = new B(); fn(b); return b.g; };
export const TAU = Math.PI * 2;
