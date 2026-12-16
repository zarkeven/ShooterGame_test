// Procedural blockout models: every gun is built from primitives following its `model` spec.
// Gun space: -Z is forward (muzzle), +Y up, origin at the top of the pistol grip (firing hand).
import * as THREE from './three.js';

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) {
    // No env map in the scene, so keep metalness low or surfaces render near-black.
    const metal = Math.min(0.25, (opts.metal ?? 0.35) * 0.35);
    matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.6, metalness: metal, ...opts.extra }));
  }
  return matCache.get(key);
}
// ---------------------------------------------------------------- Primitive helpers
// Everything is built from a few shared unit geometries scaled into place; static parts are
// merged per material at the end of buildGun, so detail is cheap in draw calls.
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const geoCache = new Map();
function cachedGeo(key, make) { let g = geoCache.get(key); if (!g) { g = make(); geoCache.set(key, g); } return g; }
function cylGeo(seg) { return cachedGeo('c' + seg, () => { const g = new THREE.CylinderGeometry(1, 1, 1, seg); g.rotateX(Math.PI / 2); return g; }); } // along Z
// material from a part's options (rotation keys must not split the material cache)
function pm(color, o) { return o.material || mat(color, { rough: o.rough, metal: o.metal, extra: o.extra }); }
function place(m, parent, x, y, z, o) {
  m.position.set(x, y, z);
  if (o.rx || o.ry || o.rz) m.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
  parent.add(m);
  return m;
}
function box(parent, w, h, d, x, y, z, color, o = {}) {
  const m = new THREE.Mesh(boxGeo, pm(color, o));
  m.scale.set(w, h, d);
  return place(m, parent, x, y, z, o);
}
// cylinder along Z (o.seg sides, o.sx/o.sy squash the cross-section)
function cyl(parent, r, len, x, y, z, color, o = {}) {
  const m = new THREE.Mesh(cylGeo(o.seg ?? 12), pm(color, o));
  m.scale.set(r * (o.sx ?? 1), r * (o.sy ?? 1), len);
  return place(m, parent, x, y, z, o);
}
// open-ended tube (scope bodies, rings): no end caps, so you can see through it while aiming
function tube(parent, r, len, x, y, z, color, o = {}) {
  const geo = cachedGeo('t' + (o.seg ?? 16), () => { const g = new THREE.CylinderGeometry(1, 1, 1, o.seg ?? 16, 1, true); g.rotateX(Math.PI / 2); return g; });
  const m = new THREE.Mesh(geo, mat(color, { rough: o.rough, metal: o.metal, extra: { side: THREE.DoubleSide } }));
  m.scale.set(r, r, len);
  return place(m, parent, x, y, z, o);
}
// frustum along Z: rf = radius at the front (-Z), rb = radius at the back (+Z)
function cone(parent, rf, rb, len, x, y, z, color, o = {}) {
  const k = Math.max(rf, rb), seg = o.seg ?? 14, a = (rb / k).toFixed(3), b = (rf / k).toFixed(3);
  const geo = cachedGeo(`k${a}_${b}_${seg}_${o.open ? 1 : 0}`, () => { const g = new THREE.CylinderGeometry(+a, +b, 1, seg, 1, !!o.open); g.rotateX(Math.PI / 2); return g; });
  const m = new THREE.Mesh(geo, o.open ? mat(color, { rough: o.rough, metal: o.metal, extra: { side: THREE.DoubleSide } }) : pm(color, o));
  m.scale.set(k * (o.sx ?? 1), k * (o.sy ?? 1), len);
  return place(m, parent, x, y, z, o);
}
// ring facing Z (apertures, sight hoods)
function torus(parent, r, t, x, y, z, color, o = {}) {
  const q = (t / r).toFixed(3);
  const geo = cachedGeo('r' + q, () => new THREE.TorusGeometry(1, +q, 6, 20));
  const m = new THREE.Mesh(geo, pm(color, o));
  m.scale.set(r, r, r);
  return place(m, parent, x, y, z, o);
}
function ball(parent, r, x, y, z, color, o = {}) {
  const geo = cachedGeo('s', () => new THREE.SphereGeometry(1, 10, 8));
  const m = new THREE.Mesh(geo, pm(color, o));
  m.scale.set(r * (o.sx ?? 1), r * (o.sy ?? 1), r * (o.sz ?? 1));
  return place(m, parent, x, y, z, o);
}
function sub(parent, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const s = new THREE.Group(); s.position.set(x, y, z); s.rotation.set(rx, ry, rz); parent.add(s); return s;
}
// tapered block (stocks): front face at zf spans y bf..tf (width wf), back face at zb spans bb..tb (width wb)
function slab(parent, wf, wb, zf, zb, tf, bf, tb, bb, color, o = {}) {
  const geo = new THREE.BoxGeometry(1, 1, 1), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const back = p.getZ(i) > 0, up = p.getY(i) > 0;
    p.setXYZ(i, p.getX(i) * (back ? wb : wf), back ? (up ? tb : bb) : (up ? tf : bf), back ? zb : zf);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, pm(color, o));
  parent.add(m);
  return m;
}
function shade(c, k) {
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return (f((c >> 16) & 255) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
}

// Merge every static mesh under `root` into one mesh per material. Objects in `keep` (animated
// parts, aim markers) are left alone; kept groups are merged internally on their own.
const _inv = new THREE.Matrix4(), _m = new THREE.Matrix4(), _n = new THREE.Matrix3(), _v = new THREE.Vector3();
function mergeStatic(root, keep) {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  const inv = _inv.clone();
  const buckets = new Map(), subRoots = [];
  const walk = (o) => {
    for (const c of o.children) {
      if (keep.has(c)) { if (!c.isMesh) subRoots.push(c); continue; }
      if (c.isMesh) {
        const mt = c.material;
        if (mt.isMeshStandardMaterial && !mt.transparent && c.geometry.index && !c.children.length) {
          let b = buckets.get(mt); if (!b) { b = []; buckets.set(mt, b); } b.push(c);
        }
      } else walk(c);
    }
  };
  walk(root);
  for (const [mt, list] of buckets) {
    if (list.length < 2) continue;
    let nv = 0, ni = 0;
    for (const o of list) { nv += o.geometry.attributes.position.count; ni += o.geometry.index.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const o of list) {
      _m.multiplyMatrices(inv, o.matrixWorld); _n.getNormalMatrix(_m);
      const p = o.geometry.attributes.position, n = o.geometry.attributes.normal, ix = o.geometry.index;
      for (let i = 0; i < p.count; i++) {
        _v.fromBufferAttribute(p, i).applyMatrix4(_m); pos[(vo + i) * 3] = _v.x; pos[(vo + i) * 3 + 1] = _v.y; pos[(vo + i) * 3 + 2] = _v.z;
        _v.fromBufferAttribute(n, i).applyMatrix3(_n).normalize(); nor[(vo + i) * 3] = _v.x; nor[(vo + i) * 3 + 1] = _v.y; nor[(vo + i) * 3 + 2] = _v.z;
      }
      for (let i = 0; i < ix.count; i++) idx[io + i] = ix.getX(i) + vo;
      vo += p.count; io += ix.count;
      o.parent.remove(o);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    root.add(new THREE.Mesh(geo, mt));
  }
  for (const s of subRoots) mergeStatic(s, keep);
}

// ---------------------------------------------------------------- Palette
const STEEL = 0x4a4f55;   // bare/parkerised steel
const POLY = 0x2e3033;    // black polymer
const BLK = 0x1c1d1f;     // anodised black (rails, optics, muzzle devices)
const DARK = 0x09090a;    // ports, slots, bores
const BRASS = 0xb08d3a;
const BRIGHT = 0x9a9ea3;  // exposed bolt / barrel hood
const WD = { rough: 0.72, metal: 0 };         // wood
const RUB = { rough: 0.95, metal: 0 };        // rubber / fabric
const BLUE = { rough: 0.36, metal: 0.6 };     // blued / polished steel
const BY = 0.012;                             // bore line height for long guns

// ---------------------------------------------------------------- Shared parts
// Picatinny rail: base sits on (x,y), runs along Z centred on z. rz rotates it onto a side.
function rail(p, len, x, y, z, o = {}) {
  const s = sub(p, x, y, z, 0, 0, o.rz || 0);
  const w = o.w ?? 0.021, col = o.color ?? BLK;
  box(s, w, 0.005, len, 0, 0.0025, 0, col);
  const n = Math.max(2, Math.floor(len / 0.0105));
  for (let i = 0; i < n; i++) box(s, w * 1.15, 0.004, 0.0052, 0, 0.007, -len / 2 + (i + 0.5) * len / n, col);
  return s;
}
// raked pistol grip hanging from (0, top, z); bottom rakes backwards
function grip(p, z, color, o = {}) {
  const rake = o.rake ?? 0.3, h = o.h ?? 0.1, w = o.w ?? 0.031, d = o.d ?? 0.045, top = o.top ?? -0.012;
  const mo = o.mo ?? { rough: 0.82, metal: 0 };
  const s = sub(p, 0, top, z, -rake);
  box(s, w, h, d, 0, -h / 2, 0, color, mo);
  box(s, w * 0.82, h * 0.72, 0.008, 0, -h * 0.47, d / 2 + 0.002, color, mo);                 // palm swell
  if (o.tex !== false) {
    const tc = o.texColor ?? shade(color, 0.62);
    for (const sx of [-1, 1]) box(s, o.panelW ?? 0.002, h * (o.panelH ?? 0.6), d * (o.panelD ?? 0.64), sx * (w / 2 + (o.panelW ?? 0.002) / 2 - 0.0004), -h * 0.52, 0.002, tc, o.panelMo ?? mo);
  }
  if (o.fingers !== false) for (let i = 0; i < 3; i++) box(s, w * 0.92, 0.0045, 0.006, 0, -h * (0.3 + i * 0.22), -d / 2 - 0.0012, shade(color, 0.72), mo);
  box(s, w + 0.003, 0.008, d + 0.004, 0, -h, 0.001, o.capColor ?? shade(color, 0.85), mo);   // base cap
  return { y: top - Math.cos(rake) * h, z: z + Math.sin(rake) * h, rake, h };
}
// trigger guard (bottom bar + front bow) and trigger blade
function guard(p, zf, zb, yb, ytop, color, o = {}) {
  const t = o.t ?? 0.005;
  box(p, o.w ?? 0.008, t, zb - zf, 0, yb, (zf + zb) / 2, color);
  box(p, o.w ?? 0.008, ytop - yb, t, 0, (ytop + yb) / 2, zf + t / 2, color, { rx: o.slant ?? 0 });
  if (o.trigger !== false) box(p, 0.0045, Math.min(0.024, (ytop - yb) * 0.72), 0.005, 0, ytop - Math.min(0.024, (ytop - yb) * 0.72) / 2 - 0.002, zf + (zb - zf) * 0.45, STEEL, { rx: 0.28 });
}
// ammunition / curved magazine built from segments along an arc that sweeps forward
function curvedMag(p, x, y, z, len, w, d, curve, color, o = {}) {
  const gm = sub(p, x, y, z);
  const segs = o.segs ?? 4, sl = len / segs, mo = o.mo ?? { rough: 0.55, metal: 0.25 };
  let cy = 0, cz = 0, a = 0;
  for (let i = 0; i < segs; i++) {
    a = (i + 0.5) * curve / segs;
    const dy = -Math.cos(a), dz = -Math.sin(a);
    const my = cy + dy * sl / 2, mz = cz + dz * sl / 2;
    box(gm, w, sl + 0.003, d, 0, my, mz, color, { rx: a, ...mo });
    if (o.ribs) for (const sx of [-1, 1]) box(gm, 0.002, sl + 0.002, d * 0.42, sx * (w / 2 + 0.0006), my, mz + Math.cos(a) * d * 0.05, shade(color, 0.8), { rx: a, ...mo });
    if (o.spine) box(gm, w * 0.7, sl + 0.002, 0.004, 0, my + Math.sin(a) * (d / 2 + 0.0015), mz - Math.cos(a) * (d / 2 + 0.0015), shade(color, 0.85), { rx: a, ...mo });
    cy += dy * sl; cz += dz * sl;
  }
  if (o.grips) for (let k = 0; k < 3; k++) {
    const t = 0.014 + k * 0.009;
    box(gm, w + 0.003, 0.0035, d * 0.78, 0, cy + Math.cos(curve) * t, cz + Math.sin(curve) * t, shade(color, 0.7), { rx: curve, ...mo });
  }
  box(gm, w + 0.006, 0.009, d + 0.008, 0, cy - 0.002, cz, o.base ?? shade(color, 0.78), { rx: curve, ...mo });
  return gm;
}
// muzzle devices; extend from the muzzle face F backwards. Returns their length.
function bore(g, z, r, y = BY) { cyl(g, r, 0.002, 0, y, z - 0.0005, DARK); }
function muzzleDevice(g, kind, F, y = BY) {
  if (kind === 'a2') {          // birdcage flash hider
    cyl(g, 0.0115, 0.05, 0, y, F + 0.025, BLK);
    for (const a of [-1.05, 0, 1.05]) box(g, 0.0032, 0.003, 0.03, Math.sin(a) * 0.0108, y + Math.cos(a) * 0.0108, F + 0.021, DARK, { rz: -a });
    cyl(g, 0.0125, 0.008, 0, y, F + 0.046, BLK);
    bore(g, F, 0.0065, y); return 0.05;
  }
  if (kind === 'slant') {       // AKM slant compensator
    cyl(g, 0.0125, 0.042, 0, y, F + 0.021, BLK);
    box(g, 0.014, 0.008, 0.022, -0.003, y + 0.0095, F + 0.01, DARK, { rx: -0.45, rz: 0.3 });
    bore(g, F, 0.006, y); return 0.042;
  }
  if (kind === 'ak74') {        // two-chamber AK-74 style brake
    cyl(g, 0.0135, 0.072, 0, y, F + 0.036, BLK);
    cyl(g, 0.0145, 0.012, 0, y, F + 0.006, BLK);
    for (const sx of [-1, 1]) { box(g, 0.003, 0.012, 0.02, sx * 0.0134, y, F + 0.028, DARK); box(g, 0.003, 0.008, 0.012, sx * 0.0134, y, F + 0.052, DARK); }
    box(g, 0.006, 0.003, 0.016, 0, y + 0.0134, F + 0.04, DARK);
    bore(g, F, 0.0065, y); return 0.072;
  }
  if (kind === 'brake') {       // big rifle brake with side ports
    cyl(g, 0.0165, 0.075, 0, y, F + 0.0375, BLK, { seg: 8, rz: Math.PI / 8 });
    for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) box(g, 0.003, 0.014, 0.013, sx * 0.0153, y, F + 0.014 + i * 0.02, DARK);
    bore(g, F, 0.008, y); return 0.075;
  }
  if (kind === 'prong') {       // open-prong flash hider
    cyl(g, 0.013, 0.022, 0, y, F + 0.06, BLK);
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; box(g, 0.0045, 0.0045, 0.05, Math.sin(a) * 0.0095, y + Math.cos(a) * 0.0095, F + 0.025, BLK); }
    return 0.071;
  }
  if (kind === 'cone') {        // conical slotted flash hider
    cone(g, 0.0155, 0.0115, 0.06, 0, y, F + 0.03, BLK);
    for (const sx of [-1, 1]) box(g, 0.003, 0.004, 0.035, sx * 0.0135, y, F + 0.02, DARK);
    bore(g, F, 0.0075, y); return 0.06;
  }
  if (kind === 'thread') {      // thread protector cap
    cyl(g, 0.0115, 0.022, 0, y, F + 0.011, BLK);
    bore(g, F, 0.005, y); return 0.022;
  }
  bore(g, F, 0.006, y); return 0;
}
// suppressor: mounts at F, extends 0.18 past it. Returns the new muzzle z.
function suppressor(g, F, accent = BLK, y = BY) {
  cone(g, 0.024, 0.016, 0.02, 0, y, F + 0.01, BLK);
  cyl(g, 0.0245, 0.18, 0, y, F - 0.09, 0x34352f, { seg: 16, rough: 0.8 });
  for (const zz of [F - 0.03, F - 0.09, F - 0.15]) cyl(g, 0.0252, 0.005, 0, y, zz, 0x24241f, { seg: 16 });
  cyl(g, 0.026, 0.014, 0, y, F - 0.173, accent, { seg: 16 });
  bore(g, F - 0.18, 0.006, y);
  return F - 0.18;
}
// folded bipod clamped at z, legs folded towards +z (dir 1) or -z (dir -1)
function bipod(g, z, y, len, dir = 1) {
  box(g, 0.036, 0.014, 0.026, 0, y, z, BLK);
  for (const sx of [-1, 1]) {
    box(g, 0.007, 0.008, len, sx * 0.013, y - 0.012, z + dir * len / 2, BLK);
    box(g, 0.004, 0.004, len * 0.5, sx * 0.013, y - 0.017, z + dir * len * 0.6, STEEL);
    box(g, 0.012, 0.011, 0.014, sx * 0.013, y - 0.014, z + dir * (len + 0.004), 0x111111, RUB);
  }
}
// vertical foregrip hanging from ytop
function vgrip(g, z, ytop, color = POLY, o = {}) {
  const h = o.h ?? 0.075;
  box(g, 0.022, 0.012, 0.03, 0, ytop - 0.006, z, BLK);
  box(g, 0.025, h, 0.028, 0, ytop - 0.012 - h / 2, z, color, { rx: o.rake ?? -0.08, rough: 0.85, metal: 0 });
  for (const sx of [-1, 1]) box(g, 0.002, h * 0.6, 0.02, sx * 0.0128, ytop - 0.012 - h * 0.5, z, shade(color, 0.6), { rx: o.rake ?? -0.08 });
  box(g, 0.028, 0.007, 0.031, 0, ytop - 0.012 - h, z + 0.003, shade(color, 0.85));
}
// quad-rail handguard from zr back to zf front, centred at yc, square size s
function quadRail(g, zr, zf, yc, s, color = BLK) {
  const len = zr - zf, zc = (zr + zf) / 2;
  box(g, s, s, len, 0, yc, zc, color);
  rail(g, len - 0.004, 0, yc + s / 2, zc, { color });
  rail(g, len - 0.04, s / 2, yc, zc + 0.012, { rz: -Math.PI / 2, color });
  rail(g, len - 0.04, -s / 2, yc, zc + 0.012, { rz: Math.PI / 2, color });
  rail(g, len - 0.04, 0, yc - s / 2, zc + 0.012, { rz: Math.PI, color });
  box(g, s + 0.006, s + 0.006, 0.01, 0, yc, zf + 0.005, color);
  box(g, s + 0.004, s + 0.004, 0.012, 0, yc, zr - 0.006, color);
}
// octagonal free-float M-LOK handguard with a full-length top rail
function mlokHG(g, zr, zf, yc, r, color, o = {}) {
  const len = zr - zf, zc = (zr + zf) / 2, flat = r * Math.cos(Math.PI / 8);
  cyl(g, r, len, 0, yc, zc, color, { seg: 8, rz: Math.PI / 8 });
  rail(g, len - 0.004, 0, yc + flat, zc, { color: o.railColor ?? color });
  const n = Math.floor((len - 0.05) / 0.036);
  for (let i = 0; i < n; i++) {
    const z = zr - 0.035 - i * 0.036;
    for (const sx of [-1, 1]) {
      box(g, 0.002, 0.0075, 0.021, sx * (flat + 0.0002), yc, z, DARK);
      box(g, 0.002, 0.0075, 0.021, sx * (flat * 0.7071 + 0.0002), yc - flat * 0.7071, z, DARK, { rz: -sx * Math.PI / 4 });
    }
  }
  cyl(g, r * 1.04, 0.008, 0, yc, zf + 0.004, shade(color, 0.8), { seg: 8, rz: Math.PI / 8 });
}
// M4-style telescoping stock on a buffer tube starting at z0
function stockM4(g, z0, color, o = {}) {
  const ty = o.y ?? 0.02, out = o.out ?? 0.13;
  cyl(g, 0.0145, out + 0.11, 0, ty, z0 + (out + 0.11) / 2, BLK);
  cyl(g, 0.0175, 0.008, 0, ty, z0 + 0.008, BLK);
  box(g, 0.006, 0.006, out, 0, ty - 0.016, z0 + out / 2 + 0.01, BLK);
  const s0 = z0 + out;
  box(g, 0.038, 0.036, 0.15, 0, ty + 0.002, s0 + 0.075, color);
  box(g, 0.034, 0.05, 0.12, 0, ty - 0.035, s0 + 0.085, color, { rx: 0.42 });
  box(g, 0.01, 0.012, 0.045, 0, ty - 0.024, s0 + 0.03, BLK);
  for (const sx of [-1, 1]) box(g, 0.002, 0.02, 0.1, sx * 0.0192, ty + 0.002, s0 + 0.08, shade(color, 0.7));
  if (o.riser) box(g, 0.032, 0.016, 0.1, 0, ty + 0.026, s0 + 0.08, color);
  box(g, 0.042, 0.105, 0.016, 0, ty - 0.03, s0 + 0.155, 0x141414, RUB);
}

// ---------------------------------------------------------------- Optics
// y = rail top, z = optic centre. Sets info.sightY / reticle / aim (aim parts sit on x = 0).
function addSight(g, type, y, z, info, o = {}) {
  if (type === 'iron') { ironSights(g, y, z, info, o); return; }
  if (type === 'dot') {
    // micro red dot: open tube housing on a low mount
    const cy = y + 0.036;
    box(g, 0.03, 0.01, 0.044, 0, y + 0.005, z, BLK);                        // rail clamp
    box(g, 0.005, 0.014, 0.03, -0.017, y + 0.006, z, BLK);                  // clamp jaw
    cyl(g, 0.0055, 0.006, -0.022, y + 0.007, z, STEEL, { ry: Math.PI / 2 }); // clamp nut
    box(g, 0.022, 0.012, 0.034, 0, y + 0.016, z, BLK);                      // riser
    tube(g, 0.0168, 0.05, 0, cy, z, BLK);
    tube(g, 0.0185, 0.01, 0, cy, z - 0.021, BLK);                           // front hood
    tube(g, 0.018, 0.006, 0, cy, z + 0.022, BLK);                           // rear rim
    cyl(g, 0.0075, 0.009, 0, cy + 0.0225, z + 0.003, BLK, { rx: Math.PI / 2 });   // elevation turret
    cyl(g, 0.0075, 0.009, 0.0225, cy, z + 0.003, BLK, { ry: Math.PI / 2 });       // windage/brightness turret
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.0165, 20), new THREE.MeshBasicMaterial({ color: 0x88aacc, transparent: true, opacity: 0.12, depthWrite: false }));
    glass.position.set(0, cy, z - 0.02); g.add(glass);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0009, 12), new THREE.MeshBasicMaterial({ color: 0xff2a1a }));
    dot.position.set(0, cy, z - 0.019); g.add(dot); dot.name = 'reticle';
    info.sightY = cy; info.reticle = dot; info.aim = { obj: dot };
    return;
  }
  if (type === 'holo') {
    // holographic sight: battery body, transverse battery cap, rectangular hood
    box(g, 0.04, 0.02, 0.1, 0, y + 0.01, z, BLK);
    box(g, 0.046, 0.007, 0.06, 0, y + 0.0035, z + 0.008, BLK);                  // rail clamp
    cyl(g, 0.0105, 0.05, 0, y + 0.013, z - 0.046, BLK, { ry: Math.PI / 2 });     // battery cap
    cyl(g, 0.006, 0.006, -0.026, y + 0.004, z + 0.02, STEEL, { ry: Math.PI / 2 }); // cross-bolt nut
    for (const sx of [-1, 1]) box(g, 0.009, 0.006, 0.006, sx * 0.009, y + 0.016, z + 0.051, POLY); // buttons
    const frame = sub(g, 0, y + 0.045, z - 0.018);
    for (const sx of [-1, 1]) box(frame, 0.005, 0.052, 0.064, sx * 0.0265, 0, 0, BLK);
    box(frame, 0.058, 0.006, 0.064, 0, 0.0275, 0, BLK);
    box(frame, 0.05, 0.004, 0.008, 0, 0.0235, -0.03, BLK);                     // hood lip
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.047, 0.046), new THREE.MeshBasicMaterial({ color: 0x99bbff, transparent: true, opacity: 0.1, depthWrite: false }));
    glass.position.z = -0.02; frame.add(glass);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.0085, 0.0095, 32), new THREE.MeshBasicMaterial({ color: 0xff3020 }));
    ring.position.z = -0.019; frame.add(ring);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0012, 10), new THREE.MeshBasicMaterial({ color: 0xff3020 }));
    dot.position.z = -0.019; frame.add(dot);
    info.sightY = y + 0.045; info.reticle = ring; info.aim = { obj: dot };
    return;
  }
  if (type === 'scope') {
    // low-power prism/variable optic; o.mount === 'carry' builds it into a carry handle
    const sy = y + 0.045, tc = o.tubeColor ?? 0x1a1a1a;
    if (o.mount === 'carry') {
      const hc = o.color ?? tc, base = y - 0.012;
      box(g, 0.028, sy - 0.017 - base, 0.04, 0, (sy - 0.017 + base) / 2, z + 0.045, hc);
      box(g, 0.028, sy - 0.017 - base, 0.05, 0, (sy - 0.017 + base) / 2, z - 0.09, hc);
      box(g, 0.034, 0.012, 0.2, 0, base + 0.006, z - 0.02, hc);
      for (const zz of [z + 0.045, z - 0.09]) box(g, 0.022, 0.01, 0.03, 0, sy - 0.02, zz, hc);
    } else {
      for (const zz of [z + 0.03, z - 0.08]) {
        box(g, 0.028, 0.026, 0.02, 0, y + 0.013, zz, BLK);
        tube(g, 0.0215, 0.016, 0, sy, zz, BLK);
        cyl(g, 0.004, 0.034, 0, y + 0.024, zz, STEEL, { ry: Math.PI / 2 });     // ring screws
      }
      box(g, 0.022, 0.008, 0.13, 0, y + 0.004, z - 0.025, BLK);                // cantilever base
    }
    tube(g, 0.019, 0.2, 0, sy, z - 0.025, tc);
    tube(g, 0.024, 0.032, 0, sy, z - 0.144, tc);                                // objective bell
    cone(g, 0.024, 0.019, 0.02, 0, sy, z - 0.119, tc, { open: true });
    tube(g, 0.022, 0.035, 0, sy, z + 0.085, tc);                                // eyepiece
    cone(g, 0.022, 0.019, 0.012, 0, sy, z + 0.0615, tc, { open: true });
    tube(g, 0.0228, 0.01, 0, sy, z + 0.07, 0x111111);                           // power ring
    box(g, 0.004, 0.012, 0.006, 0.017, sy + 0.017, z + 0.07, 0x111111, { rz: -0.78 }); // throw lever
    cyl(g, 0.0085, 0.014, 0, sy + 0.026, z - 0.03, tc, { rx: Math.PI / 2 });    // elevation turret
    cyl(g, 0.0085, 0.014, 0.026, sy, z - 0.03, tc, { ry: Math.PI / 2 });       // windage turret
    // front objective glass (faces forward, so it never covers the eye at the rear)
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.02, 24), new THREE.MeshBasicMaterial({ color: 0x3a5a70, transparent: true, opacity: 0.55 }));
    lens.position.set(0, sy, z - 0.159); lens.rotation.y = Math.PI; g.add(lens);
    // reticle drawn on the rear lens (chevron-ish)
    const ret = new THREE.Group(); ret.position.set(0, sy, z + 0.102); g.add(ret);
    const rm = new THREE.MeshBasicMaterial({ color: 0xff3a20 });
    const v1 = new THREE.Mesh(new THREE.PlaneGeometry(0.0008, 0.006), rm); v1.position.set(0, -0.003, 0); ret.add(v1);
    const h1 = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.0005), new THREE.MeshBasicMaterial({ color: 0x111111 })); ret.add(h1);
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.0009, 10), rm); d.position.z = 0.0002; ret.add(d);
    const lensBack = new THREE.Mesh(new THREE.CircleGeometry(0.017, 24), new THREE.MeshBasicMaterial({ color: 0x9ab0b8, transparent: true, opacity: 0.18, depthWrite: false }));
    lensBack.position.set(0, sy, z + 0.1015); g.add(lensBack);
    info.sightY = sy; info.scope = true; info.reticle = ret; info.aim = { obj: ret };
    return;
  }
  if (type === 'sniper') {
    // high-power scope: rings, long tube, big objective bell, turrets. The overlay in the HUD does the aiming.
    const sy = y + 0.065, tc = 0x161616;
    for (const zz of [z + 0.06, z - 0.12]) {
      box(g, 0.032, sy - 0.02 - y, 0.024, 0, y + (sy - 0.02 - y) / 2, zz, BLK);
      tube(g, 0.0245, 0.018, 0, sy, zz, BLK);
      box(g, 0.04, 0.008, 0.014, 0, y + 0.004, zz, BLK);
      cyl(g, 0.004, 0.044, 0, y + 0.012, zz, STEEL, { ry: Math.PI / 2 });
    }
    tube(g, 0.021, 0.34, 0, sy, z - 0.03, tc);
    cone(g, 0.034, 0.021, 0.04, 0, sy, z - 0.22, tc, { open: true });
    tube(g, 0.034, 0.055, 0, sy, z - 0.2675, tc);
    tube(g, 0.0355, 0.01, 0, sy, z - 0.29, 0x0e0e0e);
    cone(g, 0.028, 0.021, 0.025, 0, sy, z + 0.152, tc, { open: true });
    tube(g, 0.028, 0.06, 0, sy, z + 0.194, tc);
    tube(g, 0.0295, 0.012, 0, sy, z + 0.215, 0x0e0e0e);                       // diopter ring
    tube(g, 0.0225, 0.022, 0, sy, z + 0.12, 0x0e0e0e);                        // magnification ring
    box(g, 0.004, 0.012, 0.008, 0.016, sy + 0.017, z + 0.12, 0x0e0e0e, { rz: -0.78 });
    tube(g, 0.026, 0.05, 0, sy, z - 0.03, tc);                                // turret saddle
    cyl(g, 0.013, 0.02, 0, sy + 0.035, z - 0.03, tc, { rx: Math.PI / 2 });    // elevation turret
    cyl(g, 0.0135, 0.006, 0, sy + 0.047, z - 0.03, 0x2a2a2a, { rx: Math.PI / 2 });
    cyl(g, 0.012, 0.02, 0.035, sy, z - 0.03, tc, { ry: Math.PI / 2 });        // windage turret
    cyl(g, 0.0095, 0.014, -0.032, sy, z - 0.03, tc, { ry: Math.PI / 2 });     // parallax knob
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.031, 24), new THREE.MeshBasicMaterial({ color: 0x3a5a70, transparent: true, opacity: 0.6 }));
    glass.position.set(0, sy, z - 0.289); glass.rotation.y = Math.PI; g.add(glass);
    info.sightY = sy; info.scope = true;
  }
}
// Flip-up iron sights on the top rail: a rear aperture at z + 0.06 and a front post well forward (never past the
// muzzle). Used by gun families that otherwise carry an optic. Both bases sit on the top rail at height y, so a builder
// passes o.railFront, the z where that rail ends, and the front post never goes past it (it floated in mid-air on
// guns whose rail stops short). o.frontRailTop: the front rail is lower than y (a handguard below the receiver rail), so
// the front base reaches down to it (o.rearRailTop: same for the rear). info.ironBases = the two bases, for checks.
function ironSights(g, y, z, info, o = {}) {
  const top = y + 0.03, zr = z + 0.06;
  const rb = Math.min(y, o.rearRailTop ?? y);
  const rear = box(g, 0.026, y - rb + 0.009, 0.024, 0, (rb + y + 0.009) / 2, zr, BLK);   // rear base
  for (const sx of [-1, 1]) box(g, 0.005, top - y + 0.004, 0.008, sx * 0.0095, (top + y) / 2 + 0.004, zr, BLK);
  tube(g, 0.0058, 0.006, 0, top, zr, BLK);                                                // aperture ring
  const fz = Math.max((info.muzzleZ ?? -0.5) + 0.08, z - 0.32, (o.railFront ?? -Infinity) + 0.012);
  const fb = Math.min(y, o.frontRailTop ?? y);
  const front = box(g, 0.022, y - fb + 0.009, 0.02, 0, (fb + y + 0.009) / 2, fz, BLK);     // front base
  info.aim = { obj: frontPost(g, fz, y, top, BLK, { bw: 0.02, bd: 0.02 }), top: true };
  info.ironBases = [rear, front];
}
const GRIP_STYLE = { vert: {}, angled: { rake: -0.75, h: 0.05 }, stub: { h: 0.035 } };

// two-post rear notch (top at yTop) on a small base; posts sit off-centre so the front post shows
function rearNotch(g, z, yBase, yTop, color, w = 0.03) {
  box(g, w, 0.008, 0.02, 0, yBase + 0.004, z, color);
  for (const sx of [-1, 1]) box(g, 0.0075, yTop - yBase - 0.006, 0.006, sx * 0.0075, (yTop + yBase + 0.006) / 2, z - 0.004, color);
  box(g, 0.022, 0.005, 0.006, 0, yBase + 0.0105, z - 0.004, color);
}
// front post with protective ears; returns the post (aim part, top = sight line)
function frontPost(g, z, yBase, yTop, color, o = {}) {
  box(g, o.bw ?? 0.022, 0.012, o.bd ?? 0.03, 0, yBase + 0.006, z, color);
  if (o.ears !== false) for (const sx of [-1, 1]) box(g, 0.0035, yTop - yBase + 0.002, 0.012, sx * 0.0105, (yTop + yBase + 0.002) / 2, z, color);
  return box(g, 0.0035, yTop - yBase - 0.01, 0.004, 0, (yTop + yBase + 0.01) / 2, z, o.postColor ?? STEEL);
}

// ---------------------------------------------------------------- Rifles
// AR-15 family: carbines, large-frame rifles (spec.big), DMRs, the dev gun.
function buildAR(spec, g, info) {
  const c = spec.color ?? POLY, lc = spec.lower ?? c, L = spec.len, F = 0.36 - L, big = !!spec.big;
  const W = big ? 0.054 : 0.05, UH = big ? 0.05 : 0.046;
  const recFront = big ? -0.23 : -0.21, recBack = 0.085;
  // upper receiver with flat-top rail, port door, forward assist, charging handle
  box(g, W, UH, recBack - recFront, 0, 0.002 + UH / 2, (recFront + recBack) / 2, c);
  const upTop = 0.002 + UH;
  rail(g, recBack - recFront - 0.02, 0, upTop, (recFront + recBack) / 2 - 0.006, { color: c === BLK ? BLK : shade(c, 0.9) });
  const recTop = upTop + 0.009;
  box(g, 0.002, 0.017, 0.06, W / 2 + 0.0004, 0.024, -0.03, DARK);
  box(g, 0.0015, 0.004, 0.06, W / 2 + 0.0008, 0.034, -0.03, shade(c, 0.7));
  box(g, 0.007, 0.014, 0.016, W / 2 + 0.003, 0.033, 0.012, c);
  cyl(g, 0.0075, 0.03, W / 2 - 0.001, 0.034, 0.055, c, { ry: -0.35 });
  box(g, 0.032, 0.007, 0.022, 0, upTop - 0.0055, recBack + 0.008, BLK);
  box(g, 0.05, 0.006, 0.008, 0, upTop - 0.0055, recBack + 0.018, BLK);
  // lower receiver, magwell, controls
  box(g, W - 0.004, 0.036, 0.25, 0, -0.016, -0.045, lc);
  box(g, W - 0.006, 0.045, 0.08, 0, -0.045, -0.1, lc);
  box(g, W - 0.001, 0.008, 0.086, 0, -0.064, -0.1, lc);
  box(g, 0.003, 0.009, 0.014, -(W / 2 - 0.001), -0.012, 0.038, STEEL);               // selector
  cyl(g, 0.0055, 0.004, W / 2 - 0.0015, -0.02, -0.052, STEEL, { ry: Math.PI / 2 }); // mag release
  info.boltCatch = box(g, 0.003, 0.012, 0.025, -(W / 2 - 0.001), -0.004, -0.06, shade(lc, 0.8));   // bolt catch (thumbed on empty reloads)
  guard(g, -0.058, 0.016, -0.054, -0.034, lc);
  grip(g, 0.036, spec.gripColor ?? POLY, { top: -0.03, rake: 0.32 });
  // stock
  if (spec.stock === 'precision') {
    cyl(g, 0.0145, 0.12, 0, 0.02, recBack + 0.06, BLK);
    box(g, 0.04, 0.034, 0.22, 0, 0.022, recBack + 0.16, POLY);
    box(g, 0.034, 0.02, 0.13, 0, 0.049, recBack + 0.19, POLY);                         // cheek riser
    for (const zz of [0.15, 0.23]) cyl(g, 0.006, 0.046, 0, 0.036, recBack + zz, STEEL, { ry: Math.PI / 2 });
    box(g, 0.036, 0.06, 0.17, 0, -0.027, recBack + 0.2, POLY, { rx: 0.25 });
    box(g, 0.012, 0.012, 0.1, 0, -0.07, recBack + 0.215, BLK);                         // monopod rail
    box(g, 0.046, 0.125, 0.022, 0, -0.018, recBack + 0.294, 0x141414, RUB);
  } else if (spec.stock === 'folding') {
    box(g, 0.034, 0.042, 0.03, 0, 0.018, recBack + 0.014, c);                          // folding hinge
    cyl(g, 0.006, 0.05, 0, 0.018, recBack + 0.014, STEEL, { rx: Math.PI / 2 });
    stockM4(g, recBack + 0.028, c, { out: 0.11, riser: true });
  } else stockM4(g, recBack, spec.stockColor ?? POLY);
  // handguard
  const hgFront = Math.max(F + (spec.hgGap ?? 0.09), recFront - (spec.hgLen ?? 0.2));
  if (spec.hand === 'mlok') mlokHG(g, recFront, hgFront, 0.02, 0.03, spec.hgColor ?? c);
  else quadRail(g, recFront, hgFront, 0.022, 0.052, spec.hgColor ?? BLK);
  cyl(g, 0.018, 0.012, 0, 0.02, recFront + 0.003, BLK);                                // barrel nut
  // barrel, gas block / front sight, muzzle
  const dev = spec.suppressor ? 0.035 : muzzleDevice(g, spec.muzzle ?? 'a2', F);
  const bEnd = F + dev;
  cyl(g, big ? 0.012 : 0.0105, recFront - bEnd, 0, BY, (recFront + bEnd) / 2, BLK);
  if (spec.fsp) {
    // A-frame front sight on the gas block
    const zf = hgFront - 0.03;
    box(g, 0.026, 0.03, 0.026, 0, 0.014, zf, BLK);
    for (const sx of [-1, 1]) box(g, 0.0045, 0.05, 0.014, sx * 0.0115, 0.045, zf, BLK, { rz: sx * 0.24 });
    box(g, 0.0035, 0.026, 0.0035, 0, 0.058, zf, STEEL);
    box(g, 0.01, 0.012, 0.018, 0, -0.008, zf, BLK);                                      // bayonet lug
  } else if (hgFront - bEnd > 0.04) box(g, 0.026, 0.028, 0.02, 0, BY + 0.005, hgFront - 0.016, BLK);
  if (spec.suppressor) info.muzzleZ = suppressor(g, F, spec.color ?? BLK);
  else info.muzzleZ = F;
  if (spec.grip2) vgrip(g, hgFront + 0.07, -0.004, POLY, GRIP_STYLE[spec.grip2] || {});
  // dev gun: glowing accent strips
  if (spec.glow) {
    const gm = { extra: { emissive: spec.glow, emissiveIntensity: 1.2 } };
    for (const sx of [-1, 1]) {
      box(g, 0.002, 0.004, 0.2, sx * (W / 2 + 0.0005), 0.04, -0.07, spec.glow, gm);
      box(g, 0.002, 0.004, recFront - hgFront - 0.04, sx * 0.0294, 0.022, (recFront + hgFront) / 2, spec.glow, gm);
    }
  }
  // magazine (STANAG / polymer)
  const ml = spec.magLen ?? 0.18;
  info.mag = curvedMag(g, 0, -0.03, -0.1, ml + 0.035, big ? 0.028 : 0.025, big ? 0.07 : 0.062, big ? 0.06 : 0.16, spec.magColor ?? 0x3a3c3e, { ribs: !big, grips: big, spine: true });
  if (spec.glow) box(info.mag, 0.0262, 0.004, 0.05, 0, -0.07, -0.006, spec.glow, { rx: 0.06, extra: { emissive: spec.glow, emissiveIntensity: 1.2 } });
  // optics + folded back-up sights
  const hgRailTop = spec.hand === 'mlok' ? 0.02 + 0.03 * Math.cos(Math.PI / 8) + 0.009 : 0.022 + 0.026 + 0.009;
  addSight(g, spec.sight, recTop, -0.06, info, { railFront: hgFront, frontRailTop: hgRailTop });
  if (spec.sight !== 'sniper') box(g, 0.022, 0.009, 0.03, 0, recTop + 0.0045, 0.058, BLK);
  if (spec.sight !== 'sniper' && !spec.fsp) box(g, 0.02, 0.009, 0.024, 0, recTop - 0.001, hgFront + 0.02, BLK);
}

// Kalashnikov family: spec.furn = 'wood' | 'plum' | 'modern'; spec.rpk for the light machine gun.
function buildAK(spec, g, info) {
  const c = spec.color ?? 0x2a2a2a, L = spec.len, F = 0.36 - L;
  const furn = spec.furn ?? 'wood', modern = furn === 'modern', rpk = !!spec.rpk;
  const fc = modern ? POLY : (spec.wood ?? 0x6b3e22);
  const fo = furn === 'wood' ? WD : { rough: 0.7, metal: 0 };
  // stamped receiver, trunnion, dust cover / rail
  box(g, 0.046, 0.05, 0.3, 0, 0.012, -0.05, c);
  box(g, 0.05, 0.056, 0.03, 0, 0.012, -0.188, c);
  let recTop;
  if (modern) {
    box(g, 0.044, 0.012, 0.26, 0, 0.043, -0.03, c);
    rail(g, 0.25, 0, 0.049, -0.03);
    recTop = 0.058;
  } else {
    cyl(g, 0.023, 0.235, 0, 0.036, -0.012, c, { sy: 0.5 });
    for (let i = 0; i < 4; i++) box(g, 0.036, 0.0015, 0.006, 0, 0.0472, 0.02 + i * 0.012, shade(c, 0.6)); // cover ribs
    box(g, 0.012, 0.007, 0.012, 0, 0.044, 0.106, STEEL);
    recTop = 0.047;
    // tangent rear sight on the trunnion
    box(g, 0.032, 0.02, 0.05, 0, 0.045, -0.165, c);
    box(g, 0.028, 0.004, 0.05, 0, 0.057, -0.158, c, { rx: -0.08 });
    for (const sx of [-1, 1]) box(g, 0.0075, 0.017, 0.005, sx * 0.0075, 0.0665, -0.137, c);
    box(g, 0.022, 0.006, 0.005, 0, 0.061, -0.137, c);
  }
  box(g, 0.002, 0.016, 0.075, 0.0236, 0.026, -0.045, DARK);                       // ejection port
  box(g, 0.003, 0.014, 0.1, 0.0248, 0.021, 0.022, STEEL, { rx: -0.05 });          // safety lever
  box(g, 0.022, 0.009, 0.012, 0.034, 0.027, -0.088, STEEL);                       // charging handle
  for (const z of [-0.17, -0.125, 0.065]) for (const sx of [-1, 1]) box(g, 0.002, 0.005, 0.005, sx * 0.0236, -0.004, z, shade(c, 0.6));
  box(g, 0.014, 0.024, 0.008, 0, -0.026, -0.058, STEEL);                          // mag catch
  // gas tube, handguards, retaining band
  cyl(g, 0.0105, 0.22, 0, 0.044, -0.3, c);
  const hgZr = -0.205, hgZf = rpk ? -0.37 : -0.35, hgL = hgZr - hgZf, hgC = (hgZr + hgZf) / 2;
  if (modern) quadRail(g, hgZr, hgZf - 0.03, 0.027, 0.056, BLK);
  else {
    cyl(g, 0.0158, hgL - 0.02, 0, 0.046, hgC - 0.01, fc, { seg: 10, sx: 1.25, ...fo });
    box(g, 0.05, 0.036, hgL, 0, 0.002, hgC, fc, fo);
    cyl(g, 0.025, hgL, 0, -0.014, hgC, fc, { sy: 0.45, ...fo });
    if (furn === 'plum') for (const sx of [-1, 1]) for (const yy of [-0.002, 0.01]) box(g, 0.0015, 0.004, hgL - 0.05, sx * 0.0252, yy, hgC, shade(fc, 0.6), fo);
    else for (const sx of [-1, 1]) box(g, 0.0015, 0.014, hgL - 0.06, sx * 0.0252, 0.004, hgC, shade(fc, 0.8), fo);
    box(g, 0.054, 0.05, 0.014, 0, 0.004, hgZf - 0.007, STEEL);
    box(g, 0.054, 0.032, 0.012, 0, 0.012, hgZr + 0.002, STEEL);
  }
  // gas block, barrel, front sight, cleaning rod, muzzle
  box(g, 0.024, 0.052, 0.026, 0, 0.028, -0.415, c);
  box(g, 0.01, 0.014, 0.02, 0, -0.008, -0.42, c);
  const dev = muzzleDevice(g, spec.muzzle ?? 'slant', F);
  cyl(g, rpk ? 0.0105 : 0.0095, -0.2 - (F + dev), 0, BY, (-0.2 + F + dev) / 2, c);
  const fz = F + dev + 0.022;
  box(g, 0.022, 0.03, 0.036, 0, 0.022, fz, c);
  cyl(g, 0.016, 0.03, 0, 0.042, fz + 0.002, c, { seg: 3, rz: Math.PI });
  for (const sx of [-1, 1]) box(g, 0.0035, 0.042, 0.012, sx * 0.0105, 0.058, fz, c);
  info.aim = { obj: box(g, 0.0035, 0.034, 0.0035, 0, 0.058, fz, STEEL), top: true };     // post top = 0.075, flush with the notch
  cyl(g, 0.003, -0.36 - (fz - 0.012), 0, -0.006, (-0.36 + fz - 0.012) / 2, STEEL);
  info.muzzleZ = F;
  if (rpk) bipod(g, fz + 0.035, -0.002, 0.2, 1);
  // trigger guard, grip, stock
  guard(g, -0.055, 0.014, -0.05, -0.013, c);
  grip(g, 0.036, fc, { top: -0.012, rake: 0.3, w: 0.028, d: 0.042, h: 0.1, mo: fo, tex: modern, fingers: modern || furn === 'plum' });
  const z0 = 0.1;
  if (modern) {
    box(g, 0.032, 0.038, 0.05, 0, 0.02, z0 + 0.024, c);
    box(g, 0.022, 0.022, 0.16, 0, 0.02, z0 + 0.12, BLK);
    box(g, 0.04, 0.04, 0.14, 0, 0.022, z0 + 0.22, POLY);
    box(g, 0.036, 0.05, 0.11, 0, -0.024, z0 + 0.235, POLY, { rx: 0.42 });
    box(g, 0.03, 0.014, 0.1, 0, 0.048, z0 + 0.22, POLY);
    for (const sx of [-1, 1]) box(g, 0.002, 0.016, 0.1, sx * 0.0202, 0.022, z0 + 0.22, shade(POLY, 0.6));
    box(g, 0.044, 0.112, 0.016, 0, -0.018, z0 + 0.295, 0x141414, RUB);
  } else {
    if (rpk) {   // club-foot stock
      slab(g, 0.034, 0.04, z0, z0 + 0.17, 0.031, -0.006, 0.024, -0.05, fc, fo);
      slab(g, 0.04, 0.042, z0 + 0.15, z0 + 0.285, 0.025, -0.112, 0.021, -0.093, fc, fo);
    } else slab(g, 0.034, 0.042, z0, z0 + 0.285, 0.031, -0.006, 0.021, -0.092, fc, fo);
    box(g, 0.012, 0.003, 0.2, 0, 0.0285, z0 + 0.13, shade(fc, 0.85), { rx: 0.035, ...fo });  // comb line
    if (furn === 'plum') for (const sx of [-1, 1]) box(g, 0.0015, 0.018, 0.15, sx * 0.0203, -0.02, z0 + 0.19, shade(fc, 0.55), { rx: 0.2 });
    box(g, 0.042, 0.112, 0.012, 0, -0.035, z0 + 0.285, STEEL, { rx: 0.08 });
    box(g, 0.012, 0.012, 0.03, 0, 0.0, z0 + 0.012, STEEL);
  }
  // magazine
  const ml = spec.magLen ?? 0.2;
  info.mag = curvedMag(g, 0, -0.005, -0.1, ml + 0.012, 0.026, 0.066, rpk ? 0.58 : 0.48, spec.magColor ?? 0x34322e, { ribs: true, spine: true, mo: furn === 'plum' ? { rough: 0.6, metal: 0 } : undefined });
  if (spec.sight === 'iron') return;
  addSight(g, spec.sight, recTop, -0.04, info);
}

// PKM-style general-purpose machine gun
function buildPK(spec, g, info) {
  const c = spec.color ?? 0x262626, F = 0.36 - spec.len;
  box(g, 0.05, 0.06, 0.34, 0, 0.012, -0.07, c);
  const cv = sub(g, 0, 0.042, -0.2); info.cover = cv; cv.userData.len = 0.2;                              // feed cover, hinged at the front
  box(cv, 0.054, 0.016, 0.2, 0, 0.008, 0.1, c);
  for (let i = 0; i < 3; i++) box(cv, 0.0545, 0.002, 0.004, 0, 0.0165, 0.03 + i * 0.07, shade(c, 0.6));
  box(cv, 0.02, 0.008, 0.012, 0, 0.018, 0.204, STEEL);                              // cover latch
  box(g, 0.012, 0.024, 0.045, 0.031, 0.03, -0.1, c);                              // feed tray (right)
  box(g, 0.002, 0.014, 0.05, -0.0255, 0.0, -0.02, DARK);                          // ejection port (left)
  box(g, 0.024, 0.01, 0.014, 0.036, 0.0, -0.05, STEEL);                           // charging handle
  rearNotch(g, -0.215, 0.042, 0.075, c);
  cyl(g, 0.02, 0.03, 0, BY, -0.255, c);
  const dev = muzzleDevice(g, spec.muzzle ?? 'cone', F);
  cyl(g, 0.0125, -0.24 - (F + dev), 0, BY, (-0.24 + F + dev) / 2, c, { seg: 8, rz: Math.PI / 8 });
  for (const sx of [-1, 1]) box(g, 0.002, 0.004, 0.26, sx * 0.0118, BY, -0.42, DARK);   // flutes
  // carry handle folded to the left
  cyl(g, 0.016, 0.02, 0, BY, -0.3, c);
  box(g, 0.04, 0.008, 0.01, -0.024, 0.022, -0.3, c, { rz: -0.2 });
  box(g, 0.013, 0.016, 0.1, -0.047, 0.028, -0.32, 0x5a4a36, WD);
  // gas tube under the barrel, gas block, bipod
  cyl(g, 0.0095, 0.32, 0, -0.012, -0.43, c);
  box(g, 0.022, 0.05, 0.03, 0, 0.0, -0.6, c);
  cyl(g, 0.007, 0.03, 0.014, -0.012, -0.6, STEEL, { ry: Math.PI / 2 });
  bipod(g, -0.62, -0.03, 0.24, 1);
  const fz = F + dev + 0.03;
  cyl(g, 0.016, 0.04, 0, BY, fz, c);
  info.aim = { obj: frontPost(g, fz, 0.028, 0.078, c), top: true };
  info.muzzleZ = F;
  guard(g, -0.055, 0.014, -0.052, -0.018, c);
  grip(g, 0.036, POLY, { top: -0.018 });
  // skeleton stock
  box(g, 0.036, 0.03, 0.27, 0, 0.01, 0.235, POLY, { rx: 0.06 });
  box(g, 0.032, 0.022, 0.265, 0, -0.085, 0.225, POLY, { rx: 0.115 });
  box(g, 0.03, 0.08, 0.022, 0, -0.04, 0.105, POLY);
  box(g, 0.04, 0.135, 0.03, 0, -0.04, 0.365, POLY);
  box(g, 0.042, 0.138, 0.01, 0, -0.04, 0.385, 0x141414, RUB);
  // ammo box under the receiver, belt feeding up into the right side
  const m = sub(g, 0.012, -0.03, -0.12); info.mag = m;
  box(m, 0.058, 0.105, 0.12, 0, -0.058, 0, 0x3d4a2e, { rough: 0.8 });
  box(m, 0.061, 0.008, 0.123, 0, -0.004, 0, 0x34402a, { rough: 0.8 });
  for (const sz of [-1, 1]) box(m, 0.04, 0.03, 0.004, 0, -0.06, sz * 0.061, 0x34402a);
  box(m, 0.004, 0.012, 0.05, 0.031, -0.03, 0, STEEL);
  for (let i = 0; i < 4; i++) cyl(m, 0.0045, 0.036, 0.022, 0.006 + i * 0.011, 0.02, BRASS, { metal: 0.6, rough: 0.35 });
  box(m, 0.004, 0.05, 0.03, 0.017, 0.022, 0.02, 0x2a2a2a);
}

// M60-style general-purpose machine gun
function buildM60(spec, g, info) {
  const c = spec.color ?? 0x2b2d2a, F = 0.36 - spec.len;
  box(g, 0.05, 0.062, 0.32, 0, 0.01, -0.06, c);
  const cv = sub(g, 0, 0.041, -0.175); info.cover = cv; cv.userData.len = 0.17;                            // feed cover, hinged at the front
  box(cv, 0.054, 0.016, 0.17, 0, 0.008, 0.085, c);
  box(cv, 0.03, 0.01, 0.02, 0, 0.019, 0.17, STEEL);                                // cover latch
  box(g, 0.012, 0.02, 0.045, -0.031, 0.03, -0.1, c);                              // feed tray (left)
  box(g, 0.002, 0.014, 0.05, 0.0255, 0.0, -0.03, DARK);
  box(g, 0.024, 0.012, 0.02, 0.036, 0.005, -0.11, STEEL);                         // charging handle
  rearNotch(g, 0.06, 0.041, 0.078, c);
  // fixed buttstock with shoulder rest
  box(g, 0.044, 0.06, 0.27, 0, 0.0, 0.235, POLY);
  box(g, 0.04, 0.05, 0.18, 0, -0.04, 0.28, POLY, { rx: 0.28 });
  for (const sx of [-1, 1]) box(g, 0.002, 0.03, 0.2, sx * 0.0222, 0.0, 0.24, shade(POLY, 0.6));
  box(g, 0.035, 0.007, 0.07, 0, 0.033, 0.33, BLK);
  box(g, 0.046, 0.12, 0.014, 0, -0.025, 0.375, 0x141414, RUB);
  guard(g, -0.06, 0.016, -0.055, -0.021, c, { w: 0.01 });
  grip(g, 0.04, POLY, { top: -0.018 });
  // ribbed forend under the barrel
  box(g, 0.058, 0.055, 0.22, 0, -0.006, -0.335, POLY);
  for (let i = 0; i < 3; i++) box(g, 0.0595, 0.003, 0.2, 0, -0.024 + i * 0.012, -0.335, shade(POLY, 0.55));
  box(g, 0.04, 0.006, 0.2, 0, 0.022, -0.335, shade(POLY, 0.75));
  const dev = muzzleDevice(g, spec.muzzle ?? 'prong', F);
  cyl(g, 0.012, -0.22 - (F + dev), 0, BY, (-0.22 + F + dev) / 2, BLK);
  cyl(g, 0.011, 0.14, 0, -0.012, -0.515, c);
  box(g, 0.026, 0.05, 0.03, 0, 0.0, -0.585, c);
  bipod(g, -0.565, -0.03, 0.12, 1);
  // carry handle folded to the left
  cyl(g, 0.016, 0.02, 0, BY, -0.235, c);
  box(g, 0.04, 0.008, 0.01, -0.022, 0.025, -0.235, c, { rz: -0.25 });
  box(g, 0.012, 0.014, 0.09, -0.045, 0.03, -0.26, POLY);
  const fz = F + dev + 0.025;
  box(g, 0.02, 0.026, 0.03, 0, 0.025, fz, c);
  info.aim = { obj: box(g, 0.004, 0.04, 0.008, 0, 0.058, fz, c), top: true };
  info.muzzleZ = F;
  // ammo bag on the left, belt into the feed tray
  const m = sub(g, -0.055, -0.03, -0.09); info.mag = m;
  box(m, 0.065, 0.1, 0.13, 0, -0.05, 0, 0x3d4a2e, RUB);
  box(m, 0.068, 0.03, 0.133, 0, -0.012, 0, 0x34402a, RUB);
  box(m, 0.069, 0.012, 0.014, 0, -0.045, 0.04, 0x222222);
  for (let i = 0; i < 4; i++) cyl(m, 0.0045, 0.036, 0.008 + i * 0.004, 0.006 + i * 0.012, 0.0, BRASS, { metal: 0.6, rough: 0.35 });
}

// M249-style squad automatic weapon
function buildSAW(spec, g, info) {
  const c = spec.color ?? 0x2f2d27, F = 0.36 - spec.len;
  box(g, 0.052, 0.07, 0.3, 0, 0.006, -0.06, c);
  const cv = sub(g, 0, 0.041, -0.17); info.cover = cv; cv.userData.len = 0.2;                             // feed cover (with its rail), hinged at the front
  box(cv, 0.056, 0.014, 0.2, 0, 0.007, 0.1, c);
  rail(cv, 0.18, 0, 0.014, 0.1);
  const recTop = 0.064;
  box(cv, 0.03, 0.01, 0.02, 0, 0.009, 0.21, STEEL);                                // cover latch
  box(g, 0.022, 0.05, 0.07, -0.036, -0.018, -0.1, c);                             // STANAG well (left)
  box(g, 0.012, 0.022, 0.045, -0.031, 0.034, -0.08, c);                           // feed tray
  box(g, 0.024, 0.012, 0.02, 0.036, 0.0, -0.15, BLK);                             // charging handle
  box(g, 0.002, 0.018, 0.06, 0.0265, -0.01, -0.03, DARK);
  // heat shield, carry handle, barrel, gas system
  box(g, 0.034, 0.006, 0.2, 0, 0.03, -0.33, c);
  for (let i = 0; i < 4; i++) box(g, 0.02, 0.0015, 0.018, 0, 0.0335, -0.26 - i * 0.045, DARK);
  const dev = muzzleDevice(g, spec.muzzle ?? 'a2', F);
  cyl(g, 0.012, -0.21 - (F + dev), 0, BY, (-0.21 + F + dev) / 2, BLK);
  cyl(g, 0.016, 0.02, 0, BY, -0.25, c);
  box(g, 0.04, 0.008, 0.01, -0.022, 0.025, -0.25, c, { rz: -0.25 });
  box(g, 0.012, 0.014, 0.09, -0.045, 0.03, -0.275, POLY);
  cyl(g, 0.011, 0.24, 0, -0.016, -0.34, c);
  box(g, 0.026, 0.05, 0.03, 0, -0.004, -0.465, c);
  bipod(g, -0.48, -0.03, 0.2, 1);
  // handguard with lower rail
  box(g, 0.054, 0.04, 0.16, 0, -0.02, -0.3, POLY);
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) box(g, 0.002, 0.008, 0.03, sx * 0.0272, -0.016, -0.25 - i * 0.045, DARK);
  rail(g, 0.12, 0, -0.04, -0.3, { rz: Math.PI });
  const fz = F + dev + 0.03;
  box(g, 0.016, 0.028, 0.02, 0, 0.026, fz, c);
  for (const sx of [-1, 1]) box(g, 0.003, 0.03, 0.01, sx * 0.008, 0.05, fz, c);
  box(g, 0.0035, 0.026, 0.0035, 0, 0.05, fz, STEEL);
  info.muzzleZ = F;
  stockM4(g, 0.09, POLY, { y: 0.012 });
  guard(g, -0.058, 0.016, -0.054, -0.029, c);
  grip(g, 0.036, POLY, { top: -0.026 });
  // 200-round soft pouch, belt up into the left side
  const m = sub(g, -0.012, -0.03, -0.09); info.mag = m;
  box(m, 0.07, 0.11, 0.12, 0, -0.058, 0, 0x4f5440, RUB);
  box(m, 0.072, 0.03, 0.122, 0, -0.012, 0, 0x454a37, RUB);
  box(m, 0.073, 0.03, 0.012, 0, -0.03, -0.061, 0x2a2a2a);
  for (let i = 0; i < 4; i++) cyl(m, 0.0045, 0.036, -0.026, 0.004 + i * 0.012, 0.01, BRASS, { metal: 0.6, rough: 0.35 });
  addSight(g, spec.sight, recTop, -0.06, info, { railFront: -0.17 + 0.1 - 0.09 });
}

// Steyr AUG-style bullpup with an optic built into the carry handle
function buildAUG(spec, g, info) {
  const c = spec.color ?? 0x5d6b4e, F = 0.36 - spec.len, rc = 0x2a2b2d;
  // stock shell (two overlapping boxes read as a rounded moulding)
  box(g, 0.062, 0.08, 0.27, 0, -0.012, 0.2, c);
  box(g, 0.05, 0.1, 0.25, 0, -0.016, 0.205, c);
  box(g, 0.056, 0.112, 0.03, 0, -0.018, 0.333, c, { rx: -0.15 });
  box(g, 0.058, 0.114, 0.008, 0, -0.018, 0.35, 0x141414, { rx: -0.15, ...RUB });
  box(g, 0.054, 0.05, 0.2, 0, -0.022, -0.035, c);                                 // front lower body
  box(g, 0.05, 0.04, 0.06, 0, -0.026, -0.15, c, { rx: 0.6 });                     // sloped nose
  box(g, 0.002, 0.018, 0.06, 0.0312, 0.002, 0.17, DARK);                          // ejection port
  box(g, 0.002, 0.012, 0.16, -0.0312, -0.03, 0.2, shade(c, 0.75));               // moulding line
  // aluminium receiver
  box(g, 0.046, 0.036, 0.3, 0, 0.02, -0.02, rc);
  box(g, 0.012, 0.014, 0.024, -0.029, 0.024, -0.13, BLK);                         // charging handle
  cyl(g, 0.005, 0.066, 0, -0.03, -0.03, BLK, { ry: Math.PI / 2 });                // cross-bolt safety
  // grip inside the full-hand trigger guard
  grip(g, 0.035, c, { top: -0.045, rake: 0.18, h: 0.095 });
  box(g, 0.03, 0.012, 0.2, 0, -0.142, -0.02, c);
  box(g, 0.03, 0.105, 0.016, 0, -0.095, -0.12, c, { rx: 0.12 });
  box(g, 0.006, 0.03, 0.008, 0, -0.062, -0.035, STEEL, { rx: 0.2 });
  // barrel, gas cylinder, folding foregrip
  const dev = muzzleDevice(g, spec.muzzle ?? 'a2', F);
  cyl(g, 0.0115, -0.17 - (F + dev), 0, BY, (-0.17 + F + dev) / 2, BLK);
  cyl(g, 0.017, 0.035, 0, BY, -0.19, BLK);
  cyl(g, 0.007, 0.07, 0.012, 0.03, -0.205, BLK);
  for (let i = 0; i < 3; i++) box(g, 0.0245, 0.002, 0.08, 0, BY + Math.cos(i * 2.1) * 0.0005, -0.3, DARK, { rz: i * Math.PI / 3 }); // flutes
  if (spec.grip2) { box(g, 0.022, 0.016, 0.03, 0, -0.004, -0.205, BLK); vgrip(g, -0.2, -0.01, c, { rake: -0.12, ...(GRIP_STYLE[spec.grip2] || {}) }); }
  info.muzzleZ = F;
  // translucent magazine behind the grip, cartridges visible inside
  const ml = spec.magLen ?? 0.17;
  const m = sub(g, 0, -0.04, 0.13, 0.12); info.mag = m;
  box(m, 0.03, ml, 0.07, 0, -ml / 2, 0, 0x9aa08c, { extra: { transparent: true, opacity: 0.78 } });
  box(m, 0.014, ml - 0.03, 0.05, 0, -ml / 2 + 0.008, -0.002, BRASS, { metal: 0.6, rough: 0.35 });
  box(m, 0.034, 0.01, 0.076, 0, -ml - 0.003, 0, 0x3a4234);
  if (spec.sight === 'scope') addSight(g, 'scope', 0.05, -0.06, info, { mount: 'carry', color: c, tubeColor: shade(c, 0.85) });
  else {
    rail(g, 0.26, 0, 0.041, -0.03);                                                // receiver rail for irons / optics (A3-style)
    addSight(g, spec.sight, 0.05, -0.06, info, { railFront: -0.03 - 0.13 });
  }
}

// KSG-style dual-tube bullpup pump shotgun
function buildKSG(spec, g, info) {
  const c = spec.color ?? 0x262626, F = 0.36 - spec.len, SB = 0.016;
  box(g, 0.056, 0.085, 0.46, 0, -0.005, 0.11, c);
  box(g, 0.05, 0.014, 0.48, 0, 0.044, 0.1, c);
  rail(g, 0.42, 0, 0.051, 0.06);
  const recTop = 0.06;
  for (const sx of [-1, 1]) box(g, 0.002, 0.04, 0.3, sx * 0.0282, -0.01, 0.15, shade(c, 0.7));
  box(g, 0.058, 0.1, 0.016, 0, -0.01, 0.345, 0x141414, RUB);
  box(g, 0.04, 0.002, 0.08, 0, -0.0485, 0.2, DARK);                               // loading / ejection port
  box(g, 0.016, 0.012, 0.018, 0, -0.052, 0.12, STEEL);                            // tube selector
  grip(g, 0.035, POLY, { top: -0.045 });
  guard(g, -0.055, 0.015, -0.085, -0.048, c);
  // barrel above the two magazine tubes
  cyl(g, 0.0115, -0.12 - F, 0, SB, (-0.12 + F) / 2, BLK);
  bore(g, F, 0.009, SB);
  for (const sx of [-1, 1]) {
    cyl(g, 0.0105, -0.12 - (F + 0.03), sx * 0.014, -0.022, (-0.12 + F + 0.03) / 2, c);
    cyl(g, 0.0115, 0.014, sx * 0.014, -0.022, F + 0.033, BLK);
  }
  box(g, 0.05, 0.052, 0.014, 0, -0.004, F + 0.05, c);                             // barrel clamp
  box(g, 0.006, 0.006, 0.01, 0, SB + 0.0145, F + 0.01, 0xd8c890);
  // pump with vertical grip (moves as one)
  const pump = sub(g, 0, 0, -0.22); info.pump = pump;
  box(pump, 0.058, 0.05, 0.12, 0, -0.02, 0, POLY);
  for (let i = 0; i < 5; i++) box(pump, 0.0595, 0.004, 0.006, 0, -0.008, -0.045 + i * 0.022, shade(POLY, 0.6));
  vgrip(pump, 0.02, -0.045, POLY);
  info.muzzleZ = F;
  addSight(g, spec.sight, recTop, -0.06, info, { railFront: 0.06 - 0.21 });
}

// Barrett-style .50 anti-materiel rifle
function buildAMR(spec, g, info) {
  const c = spec.color ?? 0x4f4a3c, F = 0.36 - spec.len;
  box(g, 0.07, 0.056, 0.52, 0, 0.032, -0.15, c);                                  // upper
  box(g, 0.064, 0.05, 0.4, 0, -0.021, -0.09, c);                                  // lower
  box(g, 0.06, 0.04, 0.1, 0, -0.012, -0.32, c, { rx: -0.4 });
  rail(g, 0.48, 0, 0.06, -0.15, { w: 0.026 });
  const recTop = 0.069;
  for (const sx of [-1, 1]) box(g, 0.002, 0.006, 0.46, sx * 0.0351, 0.045, -0.15, shade(c, 0.7));
  for (const sx of [-1, 1]) box(g, 0.002, 0.006, 0.36, sx * 0.0321, -0.03, -0.08, shade(c, 0.7));
  box(g, 0.002, 0.024, 0.1, 0.0352, 0.03, -0.03, DARK);
  box(g, 0.024, 0.016, 0.022, 0.045, 0.03, -0.27, BLK);
  // barrel shroud with cooling windows
  box(g, 0.066, 0.064, 0.31, 0, 0.02, -0.565, c);
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) box(g, 0.002, 0.03, 0.045, sx * 0.0332, 0.022, -0.45 - i * 0.07, DARK);
  for (let i = 0; i < 3; i++) box(g, 0.03, 0.002, 0.05, 0, 0.0525, -0.48 - i * 0.08, DARK);
  box(g, 0.06, 0.06, 0.02, 0, 0.02, -0.722, c);
  bipod(g, -0.68, -0.016, 0.24, 1);
  // heavy barrel and dual-chamber arrowhead brake
  const dz = 0.13;
  cyl(g, 0.018, -0.73 - (F + dz), 0, BY, (-0.73 + F + dz) / 2, BLK);
  box(g, 0.034, 0.034, dz, 0, BY, F + dz / 2, BLK);
  for (const zz of [F + 0.025, F + 0.085]) cyl(g, 0.04, 0.038, 0, BY, zz, BLK, { seg: 3, rx: Math.PI / 2, sx: 1.25 });
  box(g, 0.06, 0.026, 0.014, 0, BY, F + 0.055, DARK);
  bore(g, F - 0.001, 0.01);
  info.muzzleZ = F;
  // 10-round box magazine, grip, guard
  box(g, 0.068, 0.02, 0.125, 0, -0.048, -0.17, c);
  const m = sub(g, 0, -0.04, -0.17); info.mag = m;
  box(m, 0.05, 0.11, 0.115, 0, -0.05, 0, 0x1e1e1e);
  for (const sx of [-1, 1]) box(m, 0.002, 0.08, 0.06, sx * 0.026, -0.05, 0.0, 0x2a2a2a);
  box(m, 0.054, 0.01, 0.12, 0, -0.105, 0, 0x151515);
  guard(g, -0.1, 0.02, -0.078, -0.046, c, { w: 0.012 });
  grip(g, 0.04, POLY, { top: -0.04 });
  // stock, cheek piece, recoil pad, monopod
  box(g, 0.064, 0.1, 0.24, 0, -0.012, 0.23, c);
  box(g, 0.05, 0.03, 0.18, 0, 0.052, 0.22, c);
  box(g, 0.06, 0.04, 0.18, 0, -0.07, 0.25, c, { rx: 0.25 });
  box(g, 0.07, 0.17, 0.035, 0, -0.03, 0.37, 0x151515, RUB);
  for (const yy of [-0.06, 0.0]) box(g, 0.071, 0.004, 0.036, 0, yy, 0.37, 0x0c0c0c);
  box(g, 0.016, 0.1, 0.016, 0, -0.13, 0.3, BLK);
  box(g, 0.03, 0.01, 0.03, 0, -0.18, 0.3, 0x111111, RUB);
  addSight(g, spec.sight ?? 'sniper', recTop, -0.08, info, { railFront: -0.15 - 0.24 });
}

// Bolt-action precision rifle in a folding chassis
function buildBolt(spec, g, info) {
  const c = spec.color ?? 0x55513f, F = 0.36 - spec.len, ac = 0x2c2d2f;
  box(g, 0.058, 0.05, 0.34, 0, -0.012, -0.07, c);                                 // chassis
  cyl(g, 0.024, 0.3, 0, 0.022, -0.08, ac, BLUE);                                  // round action
  rail(g, 0.3, 0, 0.046, -0.07);
  const recTop = 0.055;
  box(g, 0.003, 0.016, 0.06, 0.0225, 0.026, -0.03, DARK);
  cyl(g, 0.016, 0.04, 0, 0.022, 0.085, ac, BLUE);                                 // bolt shroud
  const bolt = sub(g, 0, 0.022, 0.03); info.pump = bolt;
  cyl(bolt, 0.012, 0.05, 0, 0, -0.06, BRIGHT, BLUE);
  box(bolt, 0.05, 0.008, 0.008, 0.035, -0.008, 0, STEEL, { rz: -0.45 });
  ball(bolt, 0.011, 0.06, -0.02, 0.002, 0x151515);
  // free-float forend, tapered heavy barrel, brake, bipod
  mlokHG(g, -0.24, -0.62, 0.016, 0.031, c, { railColor: BLK });
  const dev = muzzleDevice(g, spec.muzzle ?? 'brake', F);
  cone(g, 0.0115, 0.014, -0.24 - (F + dev), 0, BY, (-0.24 + F + dev) / 2, BLK);
  if (spec.bipod !== false) bipod(g, -0.58, -0.016, 0.2, 1);
  info.muzzleZ = F;
  // magazine, guard, grip
  box(g, 0.05, 0.03, 0.1, 0, -0.045, -0.09, c);
  const m = sub(g, 0, -0.035, -0.09); info.mag = m;
  box(m, 0.032, 0.085, 0.085, 0, -0.035, 0, 0x1e1e1e);
  box(m, 0.036, 0.008, 0.09, 0, -0.08, 0, 0x151515);
  guard(g, -0.035, 0.018, -0.072, -0.037, c, { w: 0.012, t: 0.008 });
  grip(g, 0.042, POLY, { top: -0.035, rake: 0.22 });
  // folding skeleton stock with adjustable cheek piece and butt
  box(g, 0.04, 0.05, 0.04, 0, -0.002, 0.12, c);
  box(g, 0.03, 0.03, 0.22, 0, 0.012, 0.25, c);
  box(g, 0.036, 0.022, 0.14, 0, 0.054, 0.25, c);
  for (const zz of [0.2, 0.3]) box(g, 0.006, 0.016, 0.006, 0, 0.035, zz, STEEL);
  box(g, 0.026, 0.024, 0.2, 0, -0.058, 0.235, c, { rx: 0.28 });
  box(g, 0.044, 0.14, 0.03, 0, -0.025, 0.36, BLK);
  box(g, 0.046, 0.142, 0.012, 0, -0.025, 0.381, 0x141414, RUB);
  box(g, 0.014, 0.06, 0.014, 0, -0.1, 0.3, BLK);
  addSight(g, spec.sight ?? 'sniper', recTop, -0.07, info);
}

// ---------------------------------------------------------------- Shotguns
// Remington 870-style pump: blued receiver, vent rib + bead, walnut stock and forend
function buildPump870(spec, g, info) {
  const c = spec.color ?? 0x2c2c2c, F = 0.36 - spec.len, wood = spec.wood ?? 0x6e4021, SB = 0.016;
  box(g, 0.046, 0.062, 0.24, 0, 0.008, -0.05, c, BLUE);
  cyl(g, 0.023, 0.24, 0, 0.034, -0.05, c, { sy: 0.3, ...BLUE });
  box(g, 0.002, 0.022, 0.06, 0.0235, 0.012, -0.07, DARK);
  box(g, 0.03, 0.002, 0.07, 0, -0.0235, -0.07, DARK);
  box(g, 0.003, 0.008, 0.014, -0.0235, -0.012, -0.02, STEEL);                     // action release
  cyl(g, 0.004, 0.05, 0, -0.03, 0.012, STEEL, { ry: Math.PI / 2 });              // cross-bolt safety
  // barrel, raised vent rib and bead, magazine tube
  cyl(g, 0.0115, -0.17 - F, 0, SB, (-0.17 + F) / 2, c, BLUE);
  bore(g, F, 0.009, SB);
  box(g, 0.008, 0.003, -0.17 - F, 0, 0.0395, (-0.17 + F) / 2, c, BLUE);
  for (let z = -0.19; z > F + 0.01; z -= 0.06) box(g, 0.004, 0.011, 0.006, 0, 0.033, z, c);
  info.aim = { obj: box(g, 0.0045, 0.005, 0.0045, 0, 0.0435, F + 0.012, 0xd8c890, { extra: { emissive: 0x332a10 } }), top: true };
  cyl(g, 0.0105, -0.17 - (F + 0.05), 0, -0.012, (-0.17 + F + 0.05) / 2, c, BLUE);
  cyl(g, 0.0115, 0.02, 0, -0.012, F + 0.06, c);
  box(g, 0.012, 0.04, 0.012, 0, 0.002, F + 0.078, c);
  // corncob pump with action bars
  const pump = sub(g, 0, 0, -0.3); info.pump = pump;
  cyl(pump, 0.022, 0.17, 0, -0.01, 0, wood, { seg: 12, sx: 1.06, ...WD });
  for (let i = 0; i < 7; i++) cyl(pump, 0.0228, 0.004, 0, -0.01, -0.069 + i * 0.023, shade(wood, 0.55), { seg: 12, ...WD });
  for (const sx of [-1, 1]) box(pump, 0.003, 0.006, 0.12, sx * 0.016, -0.004, 0.14, STEEL);
  info.muzzleZ = F;
  guard(g, -0.062, 0.012, -0.05, -0.023, c);
  // walnut stock: wrist/grip, comb, belly, pad with spacer
  grip(g, 0.035, wood, { top: -0.018, rake: 0.5, w: 0.034, d: 0.05, h: 0.09, mo: WD, texColor: shade(wood, 0.72), fingers: false });
  slab(g, 0.036, 0.042, 0.065, 0.368, 0.026, -0.024, -0.01, -0.106, wood, WD);
  slab(g, 0.034, 0.038, 0.06, 0.17, -0.01, -0.098, -0.02, -0.062, wood, WD);
  box(g, 0.042, 0.098, 0.003, 0, -0.058, 0.365, 0xd8d2c4);
  box(g, 0.042, 0.098, 0.018, 0, -0.058, 0.376, 0x141414, RUB);
}

// Benelli M4-style semi-auto: ghost-ring sights, telescoping stock, fixed forend
function buildSemi12(spec, g, info) {
  const c = spec.color ?? 0x1e1e1e, F = 0.36 - spec.len, SB = 0.016;
  box(g, 0.046, 0.06, 0.24, 0, 0.01, -0.05, c);
  rail(g, 0.2, 0, 0.04, -0.06);
  box(g, 0.002, 0.02, 0.06, 0.0235, 0.012, -0.075, DARK);
  box(g, 0.03, 0.012, 0.016, 0.034, 0.012, -0.09, BLK);                           // charging handle
  cyl(g, 0.0065, 0.012, 0.052, 0.012, -0.09, BLK, { ry: Math.PI / 2 });
  box(g, 0.03, 0.002, 0.07, 0, -0.0205, -0.07, DARK);
  // ghost-ring rear sight
  for (const sx of [-1, 1]) box(g, 0.005, 0.03, 0.02, sx * 0.013, 0.064, 0.045, BLK);
  box(g, 0.032, 0.008, 0.024, 0, 0.053, 0.045, BLK);
  box(g, 0.003, 0.007, 0.004, 0, 0.0602, 0.045, BLK);
  torus(g, 0.0055, 0.0016, 0, 0.07, 0.045, BLK);
  // barrel, front blade, tube, forend with gas pistons
  cyl(g, 0.0115, -0.17 - F, 0, SB, (-0.17 + F) / 2, BLK);
  bore(g, F, 0.009, SB);
  const fz = F + 0.05;
  info.aim = { obj: frontPost(g, fz, 0.026, 0.07, BLK, { bw: 0.02, bd: 0.028 }), top: true };
  cyl(g, 0.0105, -0.17 - (F + 0.06), 0, -0.012, (-0.17 + F + 0.06) / 2, c);
  cyl(g, 0.0115, 0.022, 0, -0.012, F + 0.07, c);
  box(g, 0.014, 0.042, 0.014, 0, 0.002, F + 0.095, c);
  box(g, 0.05, 0.05, 0.2, 0, -0.002, -0.28, POLY);
  for (let i = 0; i < 4; i++) box(g, 0.0505, 0.004, 0.012, 0, -0.012, -0.21 - i * 0.04, shade(POLY, 0.55));
  for (const sx of [-1, 1]) cyl(g, 0.006, 0.05, sx * 0.016, -0.004, -0.405, STEEL);
  box(g, 0.044, 0.036, 0.022, 0, -0.004, -0.435, c);
  info.muzzleZ = F;
  guard(g, -0.06, 0.014, -0.05, -0.021, c);
  grip(g, 0.036, POLY, { top: -0.02 });
  stockM4(g, 0.07, POLY, { y: 0.018 });
}

// side-by-side double: the barrels group hinges open at the action
function buildSxS(spec, g, info) {
  const c = spec.color ?? 0x3a3a3a, wood = spec.wood ?? 0x5a3018, M = -0.72;
  box(g, 0.054, 0.056, 0.13, 0, 0.0, -0.01, c, BLUE);
  for (const sx of [-1, 1]) box(g, 0.0015, 0.04, 0.09, sx * 0.0272, -0.004, 0.0, 0x8d9298, BLUE);  // engraved side plates
  box(g, 0.012, 0.006, 0.04, 0.006, 0.031, 0.04, c, { ry: 0.4 });                  // top lever
  box(g, 0.008, 0.004, 0.016, 0, 0.03, 0.065, STEEL);                               // tang safety
  cyl(g, 0.006, 0.058, 0, -0.02, -0.075, STEEL, { ry: Math.PI / 2 });              // hinge pin
  const br = sub(g, 0, -0.02, -0.075); info.pump = br; info.breakBarrels = br;
  const bl = -(M + 0.075);
  for (const sx of [-1, 1]) {
    cyl(br, 0.0125, bl, sx * 0.0125, 0.036, -bl / 2, c, BLUE);
    cyl(br, 0.0088, 0.002, sx * 0.0125, 0.036, -bl - 0.0005, DARK);
  }
  box(br, 0.05, 0.03, 0.06, 0, 0.02, -0.03, c, BLUE);                               // lumps
  box(br, 0.008, 0.004, bl - 0.02, 0, 0.0465, -bl / 2 - 0.01, c);                   // top rib
  box(br, 0.008, 0.004, bl - 0.15, 0, 0.0255, -bl / 2 - 0.07, c);
  info.aim = { obj: box(br, 0.0045, 0.005, 0.0045, 0, 0.051, -bl + 0.01, 0xd8c890, { extra: { emissive: 0x332a10 } }), top: true };
  box(br, 0.044, 0.03, 0.2, 0, 0.006, -0.13, wood, WD);                             // splinter forend
  cyl(br, 0.022, 0.2, 0, -0.006, -0.13, wood, { sy: 0.45, ...WD });
  box(br, 0.03, 0.006, 0.05, 0, -0.012, -0.04, c);
  info.muzzleZ = M;
  // muzzle attachments go on the barrels (they swing open on reload): one per barrel, in the barrel group's space
  info.barrels = { parent: br, xs: [-0.0125, 0.0125], y: 0.036, front: -bl };
  info.chamber = { parent: br, at: new THREE.Vector3(0, 0.036, 0.0), xs: [-0.0125, 0.0125], r: 0.0088 };
  guard(g, -0.045, 0.03, -0.055, -0.028, c, { trigger: false });
  for (const zz of [-0.025, 0.0]) box(g, 0.004, 0.02, 0.004, 0, -0.04, zz, STEEL, { rx: 0.25 });
  grip(g, 0.06, wood, { top: -0.02, rake: 0.55, h: 0.085, w: 0.034, d: 0.05, mo: WD, texColor: shade(wood, 0.72), fingers: false });
  slab(g, 0.036, 0.042, 0.05, 0.352, 0.026, -0.025, -0.002, -0.104, wood, WD);
  slab(g, 0.034, 0.038, 0.08, 0.17, -0.02, -0.09, -0.03, -0.06, wood, WD);
  box(g, 0.042, 0.104, 0.016, 0, -0.053, 0.36, 0x141414, RUB);
}

// ---------------------------------------------------------------- SMGs / PDWs
// magazine inserted through the pistol grip; `out` = how far it protrudes below the grip
function gripMag(g, gb, out, color, o = {}) {
  const m = sub(g, 0, gb.y, gb.z, -gb.rake);
  box(m, o.w ?? 0.022, gb.h * 0.85 + out, o.d ?? 0.034, 0, (gb.h * 0.85 - out) / 2, -0.002, color);
  if (out > 0.02) for (const sx of [-1, 1]) box(m, 0.002, out * 0.7, (o.d ?? 0.034) * 0.5, sx * ((o.w ?? 0.022) / 2 + 0.0006), -out * 0.5, 0, shade(color, 0.7));
  box(m, (o.w ?? 0.022) + 0.005, 0.009, (o.d ?? 0.034) + 0.008, 0, -out - 0.003, -0.002, o.base ?? 0x141414);
  return m;
}
function buildMP7(spec, g, info) {
  const c = spec.color ?? 0x1f1f1f, F = 0.36 - spec.len;
  box(g, 0.046, 0.044, 0.29, 0, 0.026, -0.035, c);
  rail(g, 0.27, 0, 0.048, -0.04);
  const recTop = 0.057;
  box(g, 0.044, 0.05, 0.05, 0, 0.0, -0.165, c, { rx: 0.5 });                        // slanted nose
  box(g, 0.044, 0.04, 0.2, 0, -0.016, -0.03, c);
  box(g, 0.002, 0.012, 0.04, 0.0235, 0.026, -0.03, DARK);
  for (const sx of [-1, 1]) box(g, 0.002, 0.008, 0.1, sx * 0.0232, 0.012, -0.09, shade(c, 0.65));
  box(g, 0.003, 0.01, 0.014, -0.0235, -0.004, 0.03, STEEL);                        // selector
  box(g, 0.02, 0.01, 0.075, 0, -0.07, -0.025, c);                                   // integral guard
  box(g, 0.02, 0.04, 0.012, 0, -0.052, -0.062, c);
  box(g, 0.0045, 0.022, 0.005, 0, -0.048, -0.03, STEEL, { rx: 0.28 });
  const gb = grip(g, 0.035, c, { top: -0.03, rake: 0.18, h: 0.095, d: 0.05, w: 0.033 });
  info.mag = gripMag(g, gb, (spec.magLen ?? 0.16) - 0.1, 0x1a1a1a);
  vgrip(g, -0.145, -0.036, c, { h: 0.065 });
  cyl(g, 0.0095, 0.07, 0, BY, -0.2, BLK);
  muzzleDevice(g, 'thread', F);
  info.muzzleZ = F;
  box(g, 0.036, 0.008, 0.012, 0, 0.044, 0.115, BLK);                               // charging handle
  for (const sx of [-1, 1]) box(g, 0.006, 0.01, 0.2, sx * 0.02, -0.012, 0.19, BLK); // stock rods
  box(g, 0.05, 0.075, 0.016, 0, -0.018, 0.295, c);
  box(g, 0.052, 0.077, 0.006, 0, -0.018, 0.305, 0x141414, RUB);
  box(g, 0.02, 0.009, 0.026, 0, recTop + 0.0045, -0.15, BLK);                       // folded irons
  box(g, 0.02, 0.009, 0.026, 0, recTop + 0.0045, 0.075, BLK);
  addSight(g, spec.sight, recTop, -0.05, info);
}
function buildMP9(spec, g, info) {
  const c = spec.color ?? 0x262626, F = 0.36 - spec.len;
  box(g, 0.044, 0.042, 0.205, 0, 0.025, -0.0125, c);
  rail(g, 0.2, 0, 0.046, -0.015);
  const recTop = 0.055;
  box(g, 0.042, 0.04, 0.12, 0, -0.016, -0.05, c);
  box(g, 0.002, 0.012, 0.035, 0.0225, 0.025, -0.02, DARK);
  vgrip(g, -0.095, -0.03, c, { h: 0.06, rake: -0.12 });
  guard(g, -0.08, 0.012, -0.07, -0.036, c, { w: 0.014, t: 0.007 });
  const gb = grip(g, 0.035, c, { top: -0.03, rake: 0.22, h: 0.095 });
  info.mag = gripMag(g, gb, (spec.magLen ?? 0.2) - 0.1, 0x1a1a1a);
  cyl(g, 0.0095, 0.03, 0, BY, -0.12, BLK);
  muzzleDevice(g, 'thread', F);
  info.muzzleZ = F;
  box(g, 0.036, 0.008, 0.012, 0, 0.042, 0.095, BLK);
  box(g, 0.03, 0.034, 0.02, 0, 0.01, 0.1, c);                                       // stock hinge
  box(g, 0.01, 0.012, 0.22, 0, 0.022, 0.2, BLK);
  box(g, 0.01, 0.012, 0.22, 0, -0.04, 0.2, BLK, { rx: 0.1 });
  box(g, 0.035, 0.09, 0.016, 0, -0.012, 0.315, BLK);
  addSight(g, spec.sight, recTop, -0.04, info);
}
function buildMP5(spec, g, info) {
  const c = spec.color ?? 0x1c1c1c, F = 0.36 - spec.len, SY = 0.07;
  box(g, 0.042, 0.04, 0.32, 0, 0.018, -0.05, c);
  cyl(g, 0.021, 0.32, 0, 0.036, -0.05, c, { sy: 0.55 });
  box(g, 0.002, 0.012, 0.045, 0.0212, 0.024, -0.05, DARK);
  box(g, 0.044, 0.046, 0.012, 0, 0.02, 0.112, c);                                    // end cap
  // rotary diopter drum (aperture on the sight line) and hooded front post
  box(g, 0.03, 0.014, 0.03, 0, 0.052, 0.085, c);
  for (const sx of [-1, 1]) cyl(g, 0.012, 0.006, sx * 0.011, 0.062, 0.085, c, { ry: Math.PI / 2 });
  cyl(g, 0.006, 0.016, 0, 0.057, 0.085, c, { ry: Math.PI / 2 });
  torus(g, 0.0035, 0.0012, 0, SY, 0.085, c);
  box(g, 0.02, 0.025, 0.025, 0, 0.044, -0.295, c);
  torus(g, 0.011, 0.0022, 0, SY, -0.295, c);
  info.aim = { obj: box(g, 0.003, 0.024, 0.004, 0, SY - 0.012, -0.295, STEEL), top: true };
  // cocking tube + handle, slim handguard, barrel with 3-lug nub
  cyl(g, 0.0105, 0.1, 0, 0.032, -0.26, c);
  box(g, 0.028, 0.007, 0.008, -0.017, 0.036, -0.232, BLK, { ry: 0.5 });
  box(g, 0.044, 0.04, 0.09, 0, -0.002, -0.255, POLY);
  cyl(g, 0.022, 0.09, 0, -0.018, -0.255, POLY, { sy: 0.5 });
  for (const sx of [-1, 1]) box(g, 0.0015, 0.004, 0.07, sx * 0.0222, -0.004, -0.255, shade(POLY, 0.55));
  cyl(g, 0.0095, -0.21 - F, 0, BY, (-0.21 + F) / 2, BLK);
  cyl(g, 0.012, 0.018, 0, BY, F + 0.009, BLK);
  for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; box(g, 0.005, 0.005, 0.012, Math.sin(a) * 0.012, BY + Math.cos(a) * 0.012, F + 0.024, BLK); }
  bore(g, F, 0.005);
  info.muzzleZ = F;
  // trigger group, grip, magwell, curved mag
  box(g, 0.04, 0.026, 0.15, 0, -0.012, 0.035, POLY);
  box(g, 0.016, 0.01, 0.065, 0, -0.054, -0.012, POLY);
  box(g, 0.016, 0.042, 0.01, 0, -0.035, -0.044, POLY);
  box(g, 0.0045, 0.02, 0.005, 0, -0.036, -0.02, STEEL, { rx: 0.28 });
  box(g, 0.003, 0.012, 0.012, -0.0215, -0.008, 0.06, STEEL);
  grip(g, 0.04, POLY, { top: -0.024, rake: 0.3 });
  box(g, 0.036, 0.03, 0.06, 0, -0.012, -0.1, c);
  info.mag = curvedMag(g, 0, -0.01, -0.1, (spec.magLen ?? 0.17) + 0.015, 0.022, 0.05, 0.36, 0x1c1c1c, { ribs: true });
  // fixed A2-style stock
  box(g, 0.036, 0.035, 0.24, 0, 0.022, 0.225, POLY, { rx: 0.04 });
  box(g, 0.038, 0.06, 0.2, 0, -0.022, 0.25, POLY, { rx: 0.3 });
  for (const sx of [-1, 1]) box(g, 0.002, 0.02, 0.12, sx * 0.0192, 0.0, 0.25, shade(POLY, 0.6), { rx: 0.15 });
  box(g, 0.042, 0.1, 0.014, 0, -0.025, 0.35, 0x141414, RUB);
}
function buildVector(spec, g, info) {
  const c = spec.color ?? 0x2e2e2e, F = 0.36 - spec.len;
  box(g, 0.046, 0.042, 0.33, 0, 0.03, -0.045, c);
  rail(g, 0.31, 0, 0.051, -0.045);
  const recTop = 0.06;
  box(g, 0.05, 0.12, 0.11, 0, -0.045, -0.13, c, { rx: -0.38 });                     // angled lower housing
  for (const sx of [-1, 1]) box(g, 0.002, 0.08, 0.06, sx * 0.0252, -0.05, -0.13, shade(c, 0.7), { rx: -0.38 });
  box(g, 0.044, 0.03, 0.12, 0, -0.006, -0.04, c);
  box(g, 0.002, 0.012, 0.04, 0.0235, 0.028, -0.05, DARK);
  box(g, 0.012, 0.012, 0.025, -0.029, 0.03, -0.17, BLK);                           // charging handle
  box(g, 0.003, 0.012, 0.014, -0.0235, 0.0, 0.0, STEEL);
  const m = sub(g, 0, -0.085, -0.105, -0.38); info.mag = m;
  const ml = spec.magLen ?? 0.2;
  box(m, 0.022, ml, 0.032, 0, -ml / 2 + 0.04, 0, 0x1a1a1a);
  box(m, 0.027, 0.01, 0.04, 0, -ml + 0.036, 0.0, 0x141414);
  box(g, 0.016, 0.01, 0.075, 0, -0.07, -0.035, c);
  box(g, 0.0045, 0.022, 0.005, 0, -0.04, -0.035, STEEL, { rx: 0.28 });
  grip(g, 0.035, c, { top: -0.02, rake: 0.25 });
  box(g, 0.032, 0.032, 0.04, 0, BY, -0.225, c);
  cyl(g, 0.0095, 0.03, 0, BY, -0.255, BLK);
  muzzleDevice(g, 'thread', F);
  info.muzzleZ = F;
  box(g, 0.032, 0.036, 0.03, 0, 0.024, 0.135, c);
  cyl(g, 0.005, 0.042, 0, 0.024, 0.135, STEEL, { rx: Math.PI / 2 });
  stockM4(g, 0.15, POLY, { y: 0.026, out: 0.07 });
  box(g, 0.02, 0.009, 0.024, 0, recTop + 0.0045, -0.19, BLK);
  box(g, 0.02, 0.009, 0.024, 0, recTop + 0.0045, 0.09, BLK);
  addSight(g, spec.sight, recTop, -0.06, info);
}
function buildUMP(spec, g, info) {
  const c = spec.color ?? 0x2a2a2a, F = 0.36 - spec.len;
  box(g, 0.05, 0.062, 0.33, 0, 0.012, -0.055, c);
  rail(g, 0.31, 0, 0.043, -0.055);
  const recTop = 0.052;
  rail(g, 0.08, 0.025, 0.004, -0.17, { rz: -Math.PI / 2 });
  rail(g, 0.08, -0.025, 0.004, -0.17, { rz: Math.PI / 2 });
  rail(g, 0.08, 0, -0.019, -0.17, { rz: Math.PI });
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) box(g, 0.002, 0.008, 0.025, sx * 0.0252, 0.028, -0.115 - i * 0.033, DARK);
  box(g, 0.002, 0.016, 0.05, 0.0252, 0.022, 0.0, DARK);
  box(g, 0.02, 0.01, 0.012, -0.033, 0.03, -0.185, BLK);
  box(g, 0.003, 0.01, 0.014, -0.0255, -0.008, 0.04, STEEL);
  cyl(g, 0.0095, 0.06, 0, BY, -0.25, BLK);
  muzzleDevice(g, 'thread', F);
  info.muzzleZ = F;
  box(g, 0.044, 0.025, 0.07, 0, -0.03, -0.1, c);
  box(g, 0.016, 0.05, 0.012, 0, -0.045, -0.06, c);
  box(g, 0.02, 0.012, 0.095, 0, -0.07, -0.015, c);
  box(g, 0.0045, 0.022, 0.005, 0, -0.038, -0.035, STEEL, { rx: 0.28 });
  grip(g, 0.035, c, { top: -0.019, rake: 0.25 });
  info.mag = curvedMag(g, 0, -0.02, -0.1, (spec.magLen ?? 0.19) + 0.02, 0.028, 0.068, 0.06, 0x1e1e1e, { segs: 2, grips: true, spine: true });
  // folding skeleton stock
  box(g, 0.036, 0.04, 0.025, 0, 0.012, 0.12, c);
  box(g, 0.022, 0.024, 0.2, 0, 0.018, 0.23, c);
  box(g, 0.02, 0.02, 0.2, 0, -0.052, 0.235, c, { rx: 0.24 });
  box(g, 0.04, 0.12, 0.02, 0, -0.02, 0.34, c);
  box(g, 0.042, 0.122, 0.008, 0, -0.02, 0.353, 0x141414, RUB);
  addSight(g, spec.sight, recTop, -0.06, info, { railFront: -0.055 - 0.155 });
}
function buildP90(spec, g, info) {
  const c = spec.color ?? 0x3a3d33;
  box(g, 0.058, 0.06, 0.36, 0, 0.012, 0.11, c);
  box(g, 0.064, 0.045, 0.34, 0, 0.012, 0.11, c);
  box(g, 0.05, 0.05, 0.05, 0, 0.006, -0.085, c, { rx: 0.3 });
  box(g, 0.056, 0.1, 0.17, 0, -0.06, 0.215, c);
  box(g, 0.054, 0.12, 0.03, 0, -0.035, 0.3, c);
  box(g, 0.056, 0.13, 0.008, 0, -0.03, 0.318, 0x141414, RUB);
  grip(g, 0.035, c, { top: -0.015, rake: 0.12, h: 0.09, w: 0.034, d: 0.04 });
  box(g, 0.036, 0.095, 0.025, 0, -0.06, -0.06, c);                                 // front of trigger hole
  box(g, 0.036, 0.016, 0.21, 0, -0.112, 0.035, c);                                 // lower frame
  box(g, 0.0045, 0.03, 0.006, 0, -0.04, -0.015, STEEL, { rx: 0.2 });
  cyl(g, 0.012, 0.004, 0, -0.1025, -0.01, BLK, { rx: Math.PI / 2 });              // selector disc
  for (const sx of [-1, 1]) box(g, 0.002, 0.03, 0.2, sx * 0.0322, 0.0, 0.14, shade(c, 0.7));
  for (const sx of [-1, 1]) box(g, 0.01, 0.008, 0.014, sx * 0.034, 0.0, -0.04, BLK);
  cyl(g, 0.0095, 0.05, 0, BY, -0.115, BLK);
  cyl(g, 0.012, 0.03, 0, BY, -0.14, BLK);
  bore(g, -0.155, 0.005);
  info.muzzleZ = -0.155;
  // translucent top magazine with the rounds showing through
  const m = sub(g, 0, 0.042, 0.11); info.mag = m;
  box(m, 0.054, 0.028, 0.32, 0, 0.014, 0, 0x8c8c6e, { extra: { transparent: true, opacity: 0.55 } });
  box(m, 0.03, 0.012, 0.29, 0, 0.012, 0.0, BRASS, { metal: 0.6, rough: 0.35 });
  box(m, 0.03, 0.01, 0.02, 0, 0.016, 0.165, BLK);
  box(g, 0.04, 0.032, 0.05, 0, 0.057, -0.065, c);
  addSight(g, spec.sight ?? 'dot', 0.072, -0.07, info, { rearRailTop: 0.07 });   // rear sits on the top magazine
}

// ---------------------------------------------------------------- Launchers
function buildRPG(spec, g, info) {
  const c = spec.color ?? 0x3b4632, wood = spec.wood ?? 0x6e4021, F = 0.36 - spec.len, TY = 0.03;
  cyl(g, 0.03, 0.2 - F, 0, TY, (0.2 + F) / 2, c, { seg: 16 });
  cyl(g, 0.033, 0.02, 0, TY, F + 0.01, c, { seg: 16 });
  cyl(g, 0.02, 0.002, 0, TY, F - 0.0005, DARK);
  cyl(g, 0.04, 0.22, 0, TY, -0.11, wood, { seg: 16, ...WD });
  for (const z of [-0.215, -0.11, -0.005]) cyl(g, 0.0415, 0.012, 0, TY, z, STEEL, { seg: 16 });
  cone(g, 0.031, 0.055, 0.14, 0, TY, 0.27, c, { open: true, seg: 16 });          // venturi flare
  cyl(g, 0.0305, 0.003, 0, TY, 0.2005, DARK, { seg: 16 });
  tube(g, 0.056, 0.012, 0, TY, 0.336, c);
  // grips and trigger housing
  box(g, 0.022, 0.022, 0.07, 0, -0.004, 0.0, STEEL);
  grip(g, 0.03, POLY, { top: -0.008, rake: 0.25, h: 0.09 });
  guard(g, -0.035, 0.012, -0.045, -0.012, STEEL);
  grip(g, -0.2, POLY, { top: -0.008, rake: 0.2, h: 0.09 });
  // PGO-7-style optic on the left
  box(g, 0.012, 0.03, 0.04, -0.036, 0.05, -0.1, BLK);
  box(g, 0.03, 0.045, 0.08, -0.058, 0.075, -0.1, 0x2a2d2a);
  cyl(g, 0.016, 0.03, -0.058, 0.08, -0.155, 0x2a2d2a);
  cyl(g, 0.012, 0.04, -0.058, 0.08, -0.04, BLK);
  cone(g, 0.013, 0.018, 0.02, -0.058, 0.08, -0.012, 0x111111, RUB);
  box(g, 0.012, 0.012, 0.02, -0.058, 0.103, -0.11, BLK);
  // folding iron sights (front post, rear notch)
  const fz = F + 0.07;
  box(g, 0.016, 0.012, 0.02, 0, TY + 0.036, fz, c);
  box(g, 0.006, 0.04, 0.006, 0, 0.092, fz, c);
  for (const sx of [-1, 1]) box(g, 0.003, 0.03, 0.01, sx * 0.009, 0.1, fz, c);
  info.aim = { obj: box(g, 0.004, 0.004, 0.004, 0, 0.114, fz, STEEL), top: true };
  box(g, 0.026, 0.02, 0.02, 0, 0.07, 0.0, c);
  for (const sx of [-1, 1]) box(g, 0.007, 0.036, 0.006, sx * 0.0075, 0.098, 0.005, c);
  // PG-7-style warhead (shown/hidden by the reload)
  const war = sub(g, 0, TY, F); info.mag = war;
  const wc = 0x4b5a3a;
  cyl(war, 0.022, 0.06, 0, 0, -0.02, wc);
  cone(war, 0.045, 0.024, 0.05, 0, 0, -0.075, wc);
  cyl(war, 0.045, 0.05, 0, 0, -0.125, wc, { seg: 16 });
  cyl(war, 0.0455, 0.008, 0, 0, -0.105, 0x2b3322, { seg: 16 });
  cone(war, 0.014, 0.045, 0.13, 0, 0, -0.215, wc, { seg: 16 });
  cyl(war, 0.0145, 0.01, 0, 0, -0.285, 0x9a9a8a);
  cone(war, 0.004, 0.008, 0.035, 0, 0, -0.3075, 0x9a9a8a);
  info.muzzleZ = F; info.backblast = 0.38;
}
function buildM79(spec, g, info) {
  const c = 0x34383c, wood = spec.wood ?? 0x6e4021, BYg = 0.03;
  // barrel, forend and sights hinge open at the pin for reloads (info.breakBarrels, like the double barrel)
  const PY = -0.008, PZ = -0.055;
  const br = sub(g, 0, PY, PZ); info.pump = br; info.breakBarrels = br;
  const y = (v) => v - PY, z = (v) => v - PZ;
  cyl(br, 0.03, 0.34, 0, y(BYg), z(-0.23), c, { seg: 16 });
  cyl(br, 0.0315, 0.012, 0, y(BYg), z(-0.394), c, { seg: 16 });
  cyl(br, 0.021, 0.002, 0, y(BYg), z(-0.4005), DARK, { seg: 16 });
  cyl(br, 0.021, 0.002, 0, y(BYg), z(-0.0595), DARK, { seg: 16 });                  // chamber mouth (seen when open)
  for (const sx of [-1, 1]) box(br, 0.002, 0.004, 0.28, sx * 0.03, y(BYg), z(-0.23), shade(c, 0.7));
  box(g, 0.058, 0.066, 0.12, 0, 0.018, 0.0, STEEL);
  box(g, 0.014, 0.008, 0.04, 0, 0.055, 0.04, STEEL);                               // barrel latch
  cyl(g, 0.006, 0.062, 0, -0.008, -0.055, STEEL, { ry: Math.PI / 2 });
  box(br, 0.05, 0.035, 0.18, 0, y(-0.008), z(-0.17), wood, WD);
  cyl(br, 0.025, 0.18, 0, y(-0.022), z(-0.17), wood, { sy: 0.45, ...WD });
  // folded ladder sight, front blade
  box(br, 0.026, 0.008, 0.022, 0, y(0.062), z(-0.07), STEEL);
  for (const sx of [-1, 1]) box(br, 0.004, 0.004, 0.07, sx * 0.01, y(0.066), z(-0.105), STEEL);
  box(br, 0.024, 0.004, 0.006, 0, y(0.066), z(-0.138), STEEL);
  box(br, 0.012, 0.012, 0.02, 0, y(0.064), z(-0.375), STEEL);
  info.aim = { obj: box(br, 0.003, 0.016, 0.012, 0, y(0.078), z(-0.375), STEEL), top: true };
  info.chamber = { parent: br, at: new THREE.Vector3(0, y(BYg), z(-0.06)), r: 0.02 };
  info.muzzleZ = -0.4;
  guard(g, -0.04, 0.02, -0.042, -0.015, STEEL);
  grip(g, 0.045, wood, { top: -0.012, rake: 0.65, h: 0.08, w: 0.036, d: 0.05, mo: WD, tex: false, fingers: false });
  slab(g, 0.038, 0.046, 0.055, 0.352, 0.045, -0.02, 0.022, -0.11, wood, WD);
  slab(g, 0.036, 0.04, 0.07, 0.17, -0.01, -0.08, -0.02, -0.07, wood, WD);
  box(g, 0.05, 0.13, 0.03, 0, -0.045, 0.365, 0x141414, RUB);
}

// ---------------------------------------------------------------- Pistols
function pistol(spec, g, info) {
  if (spec.body === 'revolver') { revolver(spec, g, info); return; }
  const L = spec.len, c = spec.color, gc = spec.grip ?? POLY, st = spec.slide;
  const deagle = st === 'deagle', m1911 = st === 'steel', glock = st === 'boxy' || st === 'comp';
  const SW = deagle ? 0.032 : m1911 ? 0.024 : 0.027;
  const SH = deagle ? 0.04 : glock ? 0.031 : 0.032;
  const sm = deagle || m1911 ? { metal: 0.7, rough: 0.32 } : { metal: 0.35, rough: 0.45 };
  const fc = m1911 ? c : gc, fm = m1911 ? sm : { rough: 0.75, metal: 0 };
  const zR = 0.045, zF = zR - L, sl = deagle ? 0.13 : L;
  const slide = sub(g, 0, 0.022, 0); info.slide = slide;
  box(slide, SW, SH, sl, 0, 0, zR - sl / 2, c, sm);
  if (!m1911 && !deagle) box(slide, SW * 0.62, 0.003, sl - 0.01, 0, SH / 2 + 0.001, zR - sl / 2, c, sm);   // flat-top bevel
  const nser = deagle ? 8 : 6;
  for (let i = 0; i < nser; i++) for (const sx of [-1, 1]) box(slide, 0.0015, SH * 0.72, 0.0022, sx * (SW / 2 + 0.0003), -SH * 0.06, zR - 0.01 - i * 0.0055, DARK);
  if (st === 'modern') for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) box(slide, 0.0015, SH * 0.55, 0.0022, sx * (SW / 2 + 0.0003), -SH * 0.1, zF + 0.03 + i * 0.0055, DARK);
  box(slide, 0.002, SH * 0.55, 0.042, SW / 2 + 0.0004, SH * 0.12, zR - 0.072, deagle ? DARK : 0x6a6e73, BLUE);   // port / barrel hood
  box(slide, 0.003, 0.004, 0.044, SW / 2 + 0.0006, SH * 0.42, zR - 0.072, DARK);
  if (st === 'comp') for (let i = 0; i < 2; i++) box(slide, 0.008, 0.002, 0.006, 0, SH / 2 + 0.0005, zF + 0.024 + i * 0.01, DARK);
  if (m1911) { cyl(slide, 0.0095, 0.008, 0, -0.004, zF + 0.002, c, sm); cyl(slide, 0.005, 0.004, 0, -0.012, zF + 0.001, STEEL); }
  if (st === 'comp') box(slide, 0.006, 0.008, 0.012, -(SW / 2 + 0.002), -0.002, zR - 0.008, STEEL);    // selector switch
  if (!deagle) cyl(slide, 0.0042, 0.002, 0, -0.002, zF - 0.0005, DARK);
  // rear notch on the slide (white dots), front post
  for (const sx of [-1, 1]) {
    box(slide, 0.0058, 0.008, 0.006, sx * 0.0052, SH / 2 + 0.004, zR - 0.012, BLK);
    box(slide, 0.002, 0.002, 0.001, sx * 0.0052, SH / 2 + 0.0045, zR - 0.0088, 0xffffff, { extra: { emissive: 0x335533 } });
  }
  // fixed Desert-Eagle-style barrel with top rail; otherwise the front post rides on the slide
  if (deagle) {
    const bz0 = zR - sl, bl = bz0 - zF, bm = (bz0 + zF) / 2;
    box(g, 0.028, 0.022, bl, 0, 0.019, bm, c, sm);
    box(g, 0.018, 0.012, bl, 0, 0.034, bm, c, sm);
    for (const sx of [-1, 1]) box(g, 0.006, 0.012, bl, sx * 0.0115, 0.031, bm, c, { rz: sx * 0.7, ...sm });
    box(g, 0.012, 0.005, bl, 0, 0.0425, bm, c, sm);
    for (let i = 0; i < 5; i++) box(g, 0.0125, 0.002, 0.003, 0, 0.0445, bz0 - 0.015 - i * 0.022, DARK);
    cyl(g, 0.0055, 0.002, 0, 0.022, zF - 0.0005, DARK);
    info.aim = { obj: box(g, 0.0035, 0.007, 0.005, 0, 0.0465, zF + 0.01, BLK), top: true };
    box(g, 0.002, 0.002, 0.001, 0, 0.0475, zF + 0.0126, 0xffffff, { extra: { emissive: 0x44ff66 } });
    box(g, 0.01, 0.026, 0.026, 0, 0.044, 0.056, STEEL, { rx: -0.5 });              // hammer
  } else {
    info.aim = { obj: box(slide, 0.0035, 0.008, 0.005, 0, SH / 2 + 0.004, zF + 0.012, BLK), top: true };
    box(slide, 0.002, 0.002, 0.001, 0, SH / 2 + 0.0045, zF + 0.0146, 0xffffff, { extra: { emissive: 0x44ff66 } });
  }
  // frame / dust cover, accessory rail, controls
  const fLen = deagle ? L * 0.86 : m1911 ? L * 0.68 : L * 0.78;
  box(g, SW - 0.003, 0.02, fLen, 0, -0.004, 0.035 - fLen / 2, fc, fm);
  if (!m1911) { box(g, SW - 0.002, 0.005, 0.045, 0, -0.0155, 0.035 - fLen + 0.03, fc, fm); for (let i = 0; i < 3; i++) box(g, SW - 0.001, 0.002, 0.004, 0, -0.0175, 0.035 - fLen + 0.015 + i * 0.013, DARK); }
  box(g, 0.002, 0.005, 0.022, -(SW / 2), 0.001, -0.022, STEEL);                     // slide stop
  if (m1911) {
    box(g, 0.003, 0.006, 0.016, -(SW / 2 + 0.001), 0.006, 0.038, STEEL);           // thumb safety
    box(g, 0.009, 0.02, 0.012, 0, 0.036, 0.054, STEEL, { rx: -0.55 });              // hammer spur
    box(g, 0.022, 0.008, 0.028, 0, -0.002, 0.066, c, { rx: -0.45, ...sm });         // beavertail
  } else if (!deagle) box(g, 0.022, 0.008, 0.02, 0, -0.004, 0.06, fc, { rx: -0.4, ...fm });
  guard(g, -0.052, 0.006, -0.038, -0.014, fc, { w: 0.008, slant: glock ? 0 : -0.15 });
  if (deagle) box(g, 0.008, 0.008, 0.006, 0, -0.038, -0.056, fc);                  // guard hook
  const compact = st === 'compact';
  const gb = m1911
    ? grip(g, 0.03, c, { top: -0.006, rake: 0.27, w: 0.026, d: 0.042, h: 0.092, mo: sm, texColor: gc, panelW: 0.005, panelH: 0.82, panelD: 0.8, panelMo: WD, fingers: false })
    : grip(g, 0.03, gc, { top: -0.006, rake: 0.27, w: deagle ? 0.031 : 0.028, d: deagle ? 0.047 : 0.043, h: compact ? 0.078 : 0.092, mo: fm, fingers: glock || deagle });
  // magazine: hidden body inside the grip, base pad (and extension) below
  const m = sub(g, 0, gb.y, gb.z, -gb.rake); info.mag = m;
  box(m, 0.02, gb.h * 0.85, 0.032, 0, gb.h * 0.43, -0.002, 0x2a2a2a);
  if (spec.extMag) {
    box(m, 0.022, 0.07, 0.034, 0, -0.035, -0.002, 0x111111);
    for (const sx of [-1, 1]) box(m, 0.002, 0.05, 0.016, sx * 0.0116, -0.035, 0, 0x262626);
  }
  box(m, 0.027, 0.008, 0.046, 0, -(spec.extMag ? 0.073 : 0.002), -0.002, m1911 ? STEEL : 0x141414);
  info.muzzleZ = zF;
}
function revolver(spec, g, info) {
  const c = spec.color, gc = spec.grip ?? POLY, sm = { metal: 0.7, rough: 0.3 };
  box(g, 0.022, 0.012, 0.075, 0, 0.044, -0.005, c, sm);                            // top strap
  box(g, 0.022, 0.016, 0.09, 0, -0.004, 0.0, c, sm);                               // frame bottom
  box(g, 0.024, 0.05, 0.018, 0, 0.02, 0.036, c, sm);                               // recoil shield
  box(g, 0.022, 0.05, 0.012, 0, 0.022, -0.042, c, sm);                             // frame front
  // fluted cylinder (swings out during reloads)
  const cg = sub(g, 0, 0.019, -0.004); info.mag = cg;
  cyl(cg, 0.024, 0.058, 0, 0, 0, c, { seg: 18, ...sm });
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6; box(cg, 0.006, 0.003, 0.036, Math.sin(a) * 0.0232, Math.cos(a) * 0.0232, -0.004, shade(c, 0.5), { rz: -a }); }
  cyl(cg, 0.007, 0.004, 0, 0, -0.03, STEEL);
  // barrel with full underlug and vent rib
  cyl(g, 0.0095, 0.142, 0, 0.03, -0.119, c, sm);
  box(g, 0.016, 0.026, 0.142, 0, 0.012, -0.119, c, sm);
  box(g, 0.01, 0.007, 0.142, 0, 0.0425, -0.119, c, sm);
  for (let i = 0; i < 4; i++) box(g, 0.0102, 0.003, 0.012, 0, 0.0445, -0.07 - i * 0.03, shade(c, 0.45));
  cyl(g, 0.005, 0.002, 0, 0.03, -0.1905, DARK);
  box(g, 0.004, 0.012, 0.016, 0, 0.049, -0.177, c, { rx: 0.4, ...sm });
  info.aim = { obj: box(g, 0.0035, 0.008, 0.006, 0, 0.05, -0.183, c, sm), top: true };
  box(g, 0.0037, 0.004, 0.003, 0, 0.051, -0.18, 0xd02a1a, { extra: { emissive: 0x401008 } });
  for (const sx of [-1, 1]) box(g, 0.006, 0.006, 0.008, sx * 0.0045, 0.051, 0.025, 0x151515);
  // hammer, latch, trigger guard, rubber grip
  box(g, 0.008, 0.024, 0.012, 0, 0.046, 0.05, STEEL, { rx: -0.6 });
  box(g, 0.012, 0.004, 0.014, 0, 0.058, 0.06, STEEL, { rx: -0.2 });
  box(g, 0.003, 0.008, 0.012, -0.0125, 0.03, 0.03, STEEL);
  guard(g, -0.035, 0.012, -0.04, -0.012, c);
  grip(g, 0.035, gc, { top: -0.006, rake: 0.42, w: 0.03, d: 0.046, h: 0.1, tex: false, mo: RUB });
  info.muzzleZ = -0.19;
}

// ---------------------------------------------------------------- Knife
function knife(spec, g, info) {
  // held in a hammer grip, handle through the fist, blade forward
  const k = sub(g, 0, -0.05, 0.04, 0.12);
  const hc = 0x1b1b1b, steel = { metal: 0.9, rough: 0.22 };
  box(k, 0.026, 0.03, 0.11, 0, 0, 0.0, hc, RUB);
  for (let i = 0; i < 5; i++) box(k, 0.028, 0.032, 0.006, 0, 0, -0.04 + i * 0.02, 0x2a2a2a, RUB);
  box(k, 0.03, 0.032, 0.014, 0, 0.0, 0.061, 0x3a3a3a, steel);                        // pommel
  box(k, 0.03, 0.06, 0.008, 0, 0.004, -0.058, 0x3a3a3a, steel);                      // guard
  box(k, 0.006, 0.032, 0.17, 0, 0.004, -0.146, 0x9aa0a6, steel);                     // blade
  box(k, 0.0068, 0.006, 0.17, 0, 0.018, -0.146, 0x7c8288, steel);                    // spine
  box(k, 0.0035, 0.006, 0.15, 0, -0.0135, -0.15, 0xc4c9ce, steel);                   // edge bevel
  box(k, 0.0066, 0.004, 0.09, 0, 0.008, -0.12, 0x5f656b, steel);                     // fuller
  for (let i = 0; i < 5; i++) box(k, 0.0068, 0.004, 0.004, 0, 0.022, -0.075 - i * 0.007, 0x5f656b, steel); // spine serrations
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.05, 4), mat(0x9aa0a6, steel));
  tip.rotation.x = -Math.PI / 2; tip.position.set(0, 0.004, -0.255); tip.scale.set(0.375, 1, 1.03);
  k.add(tip);
  info.sightY = 0.05; info.muzzleZ = -0.2;
}

// ---------------------------------------------------------------- Assembly
const BUILDERS = {
  ar: buildAR, ak: buildAK, pk: buildPK, m60: buildM60, saw: buildSAW, aug: buildAUG, ksg: buildKSG,
  amr: buildAMR, bolt: buildBolt, pump870: buildPump870, semi12: buildSemi12, sxs: buildSxS,
  mp7: buildMP7, mp9: buildMP9, mp5: buildMP5, vector: buildVector, ump: buildUMP, p90: buildP90,
  rpg: buildRPG, m79: buildM79,
};
// Muzzle devices, suppressors and foregrips for gun families whose builders don't read them from the spec.
const MUZZLE_NATIVE = new Set(['ar', 'ak', 'pk', 'm60', 'saw', 'aug', 'bolt']);
const GRIP_NATIVE = new Set(['ar', 'aug']);
const DEVICE_LEN = { a2: 0.05, slant: 0.042, ak74: 0.072, brake: 0.075, prong: 0.071, cone: 0.06, thread: 0.022 };
function addAttachmentParts(def, spec, g, info) {
  const kind = def.cat === 'pistol' ? 'pistol' : spec.kind, yb = def.cat === 'pistol' ? 0.022 : BY;
  // laser (left of the handguard) and light (right; under the barrel on a pistol), placed before a muzzle device
  // moves the muzzle. Their emitter points become info.laserAt / info.lightAt in buildGun.
  const front = info.muzzleZ;
  if (spec.laser) {
    const pistolGun = def.cat === 'pistol';
    const x = pistolGun ? -0.016 : -0.031, y = pistolGun ? yb - 0.03 : yb - 0.004, z = front * (pistolGun ? 0.62 : 0.5);
    box(g, 0.012, 0.006, 0.03, x * 0.55, y, z, BLK);                                     // rail clamp
    box(g, 0.016, 0.02, 0.046, x, y, z, BLK);                                             // housing
    box(g, 0.004, 0.009, 0.012, x - Math.sign(x) * 0.009, y + 0.002, z + 0.006, STEEL);   // switch
    const lens = spec.laser === 'ir' ? 0x2a2f35 : 0xff2a1a;
    box(g, 0.009, 0.009, 0.003, x, y + 0.003, z - 0.0235, lens, spec.laser === 'ir' ? {} : { extra: { emissive: 0xff1a0a } });
    info.laserPos = new THREE.Vector3(x, y + 0.003, z - 0.026);
  }
  if (spec.light) {
    const pistolGun = def.cat === 'pistol';
    const x = pistolGun ? 0 : 0.032, y = pistolGun ? yb - 0.042 : yb, z = front * (pistolGun ? 0.55 : 0.58);
    box(g, pistolGun ? 0.02 : 0.012, 0.008, 0.03, pistolGun ? 0 : x * 0.55, y + (pistolGun ? 0.012 : 0), z + 0.01, BLK);   // mount
    cyl(g, 0.012, 0.075, x, y, z, BLK, { seg: 14 });
    cyl(g, 0.0155, 0.02, x, y, z - 0.042, BLK, { seg: 14 });                              // bezel
    cyl(g, 0.0125, 0.003, x, y, z - 0.052, spec.light === 'low' ? 0xd8d2b0 : 0xfff6d8, { seg: 14, extra: { emissive: spec.light === 'low' ? 0x6a6450 : 0xfff0c0 } });
    box(g, 0.006, 0.006, 0.012, x + (pistolGun ? 0.012 : 0.009), y, z + 0.03, STEEL);      // tail switch
    info.lightPos = new THREE.Vector3(x, y, z - 0.055);
  }
  if (info.barrels && def.att.muzzle && DEVICE_LEN[spec.muzzle]) {
    // break-action: a device on each barrel, inside the hinged barrel group so it moves with them
    const b = info.barrels, L = DEVICE_LEN[spec.muzzle];
    for (const x of b.xs) {
      const s = sub(b.parent, x, b.y, 0);
      s.scale.set(0.78, 0.78, 1);                  // slimmer, so the two sit side by side without overlapping
      muzzleDevice(s, spec.muzzle, b.front - L, 0);
    }
    info.muzzleZ -= L;
  } else if (spec.suppressor && kind !== 'ar') info.muzzleZ = suppressor(g, info.muzzleZ, BLK, yb);
  else if (def.att.muzzle && !spec.suppressor && !MUZZLE_NATIVE.has(kind) && DEVICE_LEN[spec.muzzle]) {
    const F = info.muzzleZ - DEVICE_LEN[spec.muzzle];
    muzzleDevice(g, spec.muzzle, F, yb);
    info.muzzleZ = F;
  }
  if (spec.grip2 && def.att.grip && !GRIP_NATIVE.has(kind)) vgrip(g, info.muzzleZ * 0.6, -0.012, POLY, GRIP_STYLE[spec.grip2] || {});
}

export function buildGun(def) {
  const g = new THREE.Group();
  const info = { sightY: 0.05, muzzleZ: -0.5, mag: null, pump: null, slide: null, reticle: null, scope: false };
  const spec = def.model;
  if (def.cat === 'pistol') pistol(spec, g, info);
  else if (def.cat === 'melee') knife(spec, g, info);
  else (BUILDERS[spec.kind] || buildAR)(spec, g, info);
  if (def.att) addAttachmentParts(def, spec, g, info);
  if (info.aim) {
    g.updateMatrixWorld(true);
    const p = info.aim.obj.localToWorld(new THREE.Vector3(0, info.aim.top ? 0.5 : 0, 0));
    info.sightX = p.x; info.sightY = p.y;
  }
  if (info.mag) info.magHome = info.mag.position.clone();
  if (info.pump) info.pumpHome = info.pump.position.clone();
  mergeStatic(g, new Set([info.mag, info.pump, info.slide, info.breakBarrels, info.reticle, info.aim?.obj].filter(Boolean)));
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, def.cat === 'pistol' ? 0.022 : (def.model.body === 'rpg' ? 0.03 : 0.012), info.muzzleZ);
  g.add(muzzle); info.muzzle = muzzle;
  // laser / light emitters (tacgear.js draws the beams from these)
  for (const [pos, key] of [[info.laserPos, 'laserAt'], [info.lightPos, 'lightAt']]) {
    if (!pos) continue;
    const o = new THREE.Object3D(); o.position.copy(pos); g.add(o); info[key] = o;
  }
  g.userData.info = info;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}

export function buildGrenade(def) {
  const g = new THREE.Group();
  if (def.stim) {
    // a flat rectangular tab (long axis along y), white band and printed cross near one end
    box(g, 0.026, 0.085, 0.01, 0, 0, 0, def.color, { rough: 0.5, metal: 0 });
    box(g, 0.0265, 0.018, 0.0105, 0, 0.022, 0, 0xb4bcc0, { rough: 0.8, metal: 0 });
    box(g, 0.012, 0.004, 0.011, 0, 0.022, 0, 0xc23b3b, { rough: 0.6, metal: 0 });
    box(g, 0.004, 0.012, 0.011, 0, 0.022, 0, 0xc23b3b, { rough: 0.6, metal: 0 });
    return g;
  }
  if (def.fire) {
    // bottle with a burning rag in the neck
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.15, 10), new THREE.MeshStandardMaterial({ color: def.color, transparent: true, opacity: 0.75, roughness: 0.15, metalness: 0.1 }));
    g.add(glass);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.03, 0.06, 8), glass.material); neck.position.y = 0.1; g.add(neck);
    box(g, 0.03, 0.05, 0.03, 0, 0.145, 0, 0xc9a26a, { rough: 1, metal: 0 });
    box(g, 0.02, 0.02, 0.02, 0, 0.18, 0, 0xff8a2a, { extra: { emissive: 0xff5a00 } });
    return g;
  }
  if (def.claymore) {
    // curved face toward -z (its front), on four splayed legs, with a red arming light
    box(g, 0.23, 0.13, 0.04, 0, 0.12, 0, def.color, { rough: 0.9, metal: 0 });
    box(g, 0.2, 0.11, 0.03, 0, 0.12, -0.022, shade(def.color, 0.85));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.008, 0.07, 0.008, sx * 0.08, 0.03, sz * 0.02, 0x222222, { rz: sx * 0.35, rx: sz * 0.3 });
    box(g, 0.012, 0.012, 0.012, 0.06, 0.2, 0.012, 0xff2222, { extra: { emissive: 0xff0000 } });
    return g;
  }
  if (def.sticky) {
    box(g, 0.08, 0.05, 0.11, 0, 0, 0, def.color, { rough: 0.9, metal: 0 });
    box(g, 0.02, 0.02, 0.02, 0, 0.035, 0.03, 0x111111);
    box(g, 0.006, 0.006, 0.006, 0.01, 0.048, 0.03, 0xff2222, { extra: { emissive: 0xff0000 } });
  } else if (def.effect === 'smoke' || def.effect === 'flash' || def.effect === 'decoy') {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 10), mat(def.color));
    g.add(c);
    box(g, 0.02, 0.03, 0.04, 0.0, 0.07, 0.0, 0x666666);
  } else {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), mat(def.color, { rough: 0.7 }));
    s.scale.y = 1.25; g.add(s);
    box(g, 0.02, 0.03, 0.06, 0, 0.05, 0.01, 0x777777);
  }
  return g;
}

// ---------------------------------------------------------------- Characters
const SKIN = 0xc9a07e;
export function buildSoldier(teamColor, opts = {}) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const pants = opts.dummy ? 0xb08850 : 0x4a4d45;
  const shirt = opts.dummy ? 0xc8a060 : 0x5b604f;
  const legs = new THREE.Group(); body.add(legs);
  const legL = box(legs, 0.16, 0.86, 0.2, -0.1, 0.43, 0, pants, { rough: 0.9, metal: 0 });
  const legR = box(legs, 0.16, 0.86, 0.2, 0.1, 0.43, 0, pants, { rough: 0.9, metal: 0 });
  box(legs, 0.17, 0.08, 0.26, -0.1, 0.04, -0.03, 0x222222);
  box(legs, 0.17, 0.08, 0.26, 0.1, 0.04, -0.03, 0x222222);
  const torso = new THREE.Group(); torso.position.y = 0.86; body.add(torso);
  box(torso, 0.44, 0.58, 0.26, 0, 0.29, 0, shirt, { rough: 0.9, metal: 0 });
  const vest = box(torso, 0.46, 0.42, 0.3, 0, 0.3, 0, opts.dummy ? 0xb87d3c : teamColor, { rough: 0.85, metal: 0 });
  const head = new THREE.Group(); head.position.y = 0.6; torso.add(head);
  box(head, 0.2, 0.24, 0.22, 0, 0.14, 0, SKIN, { rough: 0.9, metal: 0 });
  if (!opts.dummy) {
    box(head, 0.24, 0.12, 0.26, 0, 0.27, 0, 0x3d4135, { rough: 0.8, metal: 0 }); // helmet
    box(head, 0.18, 0.05, 0.02, 0, 0.16, -0.115, 0x111111);                         // goggles/eyes
  } else {
    box(head, 0.16, 0.03, 0.02, 0, 0.16, -0.115, 0x222222);
  }
  // arms: shoulders, upper arms, forearms and hands, posed onto the gun by poseSoldierArms. The `arms` group turns
  // with the aim pitch and carries the gun (gunMount), so the hands stay on it.
  const arms = new THREE.Group(); arms.position.set(0, 0.48, 0); torso.add(arms);
  box(arms, 0.13, 0.13, 0.15, 0.205, -0.02, 0.01, shirt, { rough: 0.9, metal: 0 });
  box(arms, 0.13, 0.13, 0.15, -0.205, -0.02, 0.01, shirt, { rough: 0.9, metal: 0 });
  const gunMount = new THREE.Group(); gunMount.position.set(0.09, -0.13, -0.33); arms.add(gunMount);
  root.userData = { body, legs, torso, head, arms, gunMount, legL, legR, vest, shirt, dummy: !!opts.dummy };
  poseSoldierArms(root, null);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  return root;
}

// Where the hands go on a gun, in the gun's own space (the same spots the first-person hands use): the right hand on
// the pistol grip, the left on the handguard / pump / second grip (both hands together on a pistol). Knives: left = null.
function handSpots(def) {
  const right = new THREE.Vector3(0, -0.07, 0.06);
  let lz = -0.3, lx = 0.0, ly = -0.07;
  const body = def?.model?.body;
  if (def?.cat === 'pistol') { lz = 0.04; lx = -0.025; ly = -0.1; }
  else if (def?.cat === 'melee') return { right, left: null };
  else if (body === 'bullpup') lz = -0.2;
  else if (body === 'p90') lz = -0.12;
  else if (body === 'rpg') { lz = -0.22; ly = -0.1; }
  else if (body === 'pdw' || body === 'vector') lz = -0.15;
  return { right, left: new THREE.Vector3(lx - 0.01, ly, lz) };
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);
// a box stretched from a to b
function limb(parent, a, b, t, color) {
  const d = b.clone().sub(a), len = d.length();
  const m = box(parent, t, t * 0.95, len + t * 0.4, 0, 0, 0, color, { rough: 0.9, metal: 0 });
  m.userData.t = t;
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(Z_AXIS, d.normalize());
  m.castShadow = true;
  return m;
}

// A low-poly hand (palm, four fingers, thumb) built round the spot it holds, axis-aligned with the gun (which the
// `arms` group carries unrotated). Returns {group, wrist} with the wrist point for the forearm, both in arms space.
//  'grip'  : round a pistol grip. Palm on side `sd` (+1 = right hand, on the grip's right), fingers wrapped round the
//            front, thumb over the top on the far side; `trigger` lays the index finger along the trigger guard.
//  'under' : cupping a handguard / pump from below, fingers up its right side, thumb along its left.
//  'rest'  : a loose hanging fist (the free hand while holding a knife).
function buildHand(at, kind, sd, color, trigger) {
  const g = new THREE.Group(); g.position.copy(at);
  const o = { rough: 0.85, metal: 0 };
  const k = color, dark = 0xa88466;          // knuckle / fingertip shade, so the fingers read as separate
  let wrist;
  if (kind === 'under') {
    box(g, 0.056, 0.02, 0.072, 0, -0.008, 0.004, k, o);                                      // palm
    for (let i = 0; i < 4; i++) {
      const z = -0.03 + i * 0.019, len = i === 3 ? 0.036 : 0.046;                           // little finger shorter
      box(g, 0.017, len, 0.016, 0.031, -0.004 + len / 2, z, k, o);
      box(g, 0.015, 0.012, 0.0145, 0.026, -0.004 + len + 0.004, z, dark, o);                // fingertip curling over
    }
    box(g, 0.017, 0.018, 0.05, -0.031, 0.012, -0.016, k, { ...o, ry: 0.15 });                // thumb along the left
    box(g, 0.045, 0.03, 0.04, -0.006, -0.02, 0.045, k, o);                                   // heel of the hand
    wrist = new THREE.Vector3(-0.01, -0.03, 0.06);
  } else {
    const rest = kind === 'rest';
    box(g, 0.024, 0.078, 0.07, sd * 0.03, -0.004, 0.008, k, o);                              // palm on the grip's side
    for (let i = 0; i < 4; i++) {
      const y = 0.028 - i * 0.0195;
      if (i === 0 && trigger) {                                                                  // trigger finger
        box(g, 0.016, 0.016, 0.05, sd * 0.021, y + 0.012, -0.036, k, o);
        box(g, 0.0145, 0.0145, 0.016, sd * 0.012, y + 0.012, -0.062, dark, o);
        continue;
      }
      const len = i === 3 ? 0.04 : 0.05;
      box(g, len, 0.016, 0.019, sd * (0.03 - len / 2), y, -0.034, k, o);                     // round the front
      box(g, 0.017, 0.016, rest ? 0.02 : 0.03, -sd * (len - 0.034), y, rest ? -0.02 : -0.016, dark, o); // tips on the far side
    }
    box(g, 0.019, 0.019, 0.052, -sd * 0.02, 0.04, -0.008, k, { ...o, rz: sd * 0.3 });        // thumb over the top
    box(g, 0.03, 0.04, 0.04, sd * 0.03, -0.03, 0.045, k, o);                                  // heel of the hand
    wrist = new THREE.Vector3(sd * 0.03, -0.045, 0.06);
  }
  return { group: g, wrist: wrist.add(at) };
}

// Third-person arms (Ravenfield-style): a two-bone arm from each shoulder whose hand holds the gun, elbows bent
// down and out. All in the `arms` group's space, so it's worked out once per gun (RemotePlayer.setWeapon), nothing
// per frame. `scale` = the gun's scale on the mount; `gun` (the built model, on the mount) lets the support hand
// find the underside of this gun's handguard so the palm sits against it.
const _ray = new THREE.Raycaster();
export function underside(gun, x, z, fallback) {
  if (!gun) return fallback;
  gun.updateWorldMatrix(true, true);
  const from = gun.localToWorld(new THREE.Vector3(x, -0.6, z)), to = gun.localToWorld(new THREE.Vector3(x, 0.3, z));
  _ray.set(from, to.sub(from).normalize()); _ray.far = 0.9;
  const hit = _ray.intersectObject(gun, true).find((h) => h.object.isMesh && h.object.visible);
  if (!hit) return fallback;
  const y = gun.worldToLocal(hit.point.clone()).y;
  return y > fallback - 0.08 && y < fallback + 0.1 ? y : fallback;   // ignore a magazine or a stray part
}
export function poseSoldierArms(soldier, def, scale = 1, gun = null) {
  const u = soldier.userData, arms = u.arms;
  for (const o of u.armParts || []) arms.remove(o);
  u.armParts = [];
  const sleeve = u.shirt ?? 0x5b604f;
  const spots = handSpots(def), mount = u.gunMount.position;
  const onGun = (v) => v.clone().multiplyScalar(scale).add(mount);
  const pistol = def?.cat === 'pistol', melee = def?.cat === 'melee';
  if (spots.left && !pistol) spots.left.y = underside(gun, spots.left.x, spots.left.z, spots.left.y + 0.01) - 0.003;
  const hands = [
    { s: new THREE.Vector3(0.2, -0.03, 0.02), hand: buildHand(onGun(spots.right), 'grip', 1, SKIN, !melee), pole: new THREE.Vector3(0.9, -1, 0.3) },
    { s: new THREE.Vector3(-0.2, -0.03, 0.02),
      hand: spots.left ? buildHand(onGun(spots.left), pistol ? 'grip' : 'under', -1, SKIN, false) : buildHand(new THREE.Vector3(-0.24, -0.5, 0.02), 'rest', -1, SKIN, false),
      pole: new THREE.Vector3(-0.9, -1, spots.left ? 0 : 0.4) },
  ];
  u.leftArm = null;
  hands.forEach(({ s, hand, pole }, i) => {
    const t = hand.wrist;
    const dir = t.clone().sub(s), d = dir.length();
    // segments a little longer than needed for a soft bend; long reaches (a rifle's handguard) just get longer arms
    const L = Math.max(0.27, d * 0.53);
    const elbow = elbowFor(s, t, L, pole);
    arms.add(hand.group);
    hand.group.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    const upper = limb(arms, s, elbow, 0.105, sleeve), fore = limb(arms, elbow, t, 0.088, sleeve);
    u.armParts.push(upper, fore, hand.group);
    // the support arm can be re-posed every frame (reload3p.js: reachLeft)
    if (i === 1 && spots.left) u.leftArm = { s, pole, L, hand: hand.group, at0: hand.group.position.clone(), wrist0: t.clone(), upper, fore, home: onGun(spots.left), scale, mount: mount.clone() };
  });
}
function elbowFor(s, t, L, pole) {
  const dir = t.clone().sub(s), d = dir.length();
  dir.normalize();
  const h = Math.sqrt(Math.max(0, L * L - (d / 2) ** 2));
  const side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  return s.clone().addScaledVector(dir, d / 2).addScaledVector(side, h);
}
// move a limb() box so it runs from a to b
function setLimb(m, a, b) {
  const d = b.clone().sub(a), len = d.length(), t = m.userData.t;
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(Z_AXIS, d.normalize());
  m.scale.z = len + t * 0.4;                  // box() meshes are unit cubes scaled to size
}
// Third-person support hand to `target` (arms space; null = back on the gun), with `q` an optional extra rotation of the
// hand. The wrist can't go further than the arm reaches.
export function reachLeft(soldier, target, q = null) {
  const A = soldier.userData.leftArm;
  if (!A) return;
  let w = A.wrist0.clone().add((target || A.home).clone().sub(A.home));
  const off = w.clone().sub(A.s), max = A.L * 1.96;
  if (off.length() > max) w = A.s.clone().add(off.setLength(max));
  A.hand.position.copy(A.at0).add(w).sub(A.wrist0);
  if (q) A.hand.quaternion.copy(q); else A.hand.quaternion.identity();
  const e = elbowFor(A.s, w, A.L, A.pole);
  setLimb(A.upper, A.s, e); setLimb(A.fore, e, w);
}

// Viewmodel arms that attach to the gun group: the same hands as the third-person soldiers (buildHand: palm, fingers,
// thumb, trigger finger), on the same spots (handSpots), with forearms and sleeves running back out of view.
// `model` (the built gun) lets the support hand find the underside of the handguard.
export function buildArms(def, info, model = null) {
  const g = new THREE.Group();
  const sleeve = 0x4c5244, cuff = 0x40463a;
  const spots = handSpots(def);
  const pistol = def.cat === 'pistol', melee = def.cat === 'melee';
  if (spots.left && !pistol) spots.left.y = underside(model, spots.left.x, spots.left.z, spots.left.y + 0.01) - 0.003;
  const right = buildHand(spots.right, 'grip', 1, SKIN, !melee);
  const left = spots.left ? buildHand(spots.left, pistol ? 'grip' : 'under', -1, SKIN, false)
    : buildHand(new THREE.Vector3(-0.25, -0.15, 0.15), 'rest', -1, SKIN, false);
  // forearm from the wrist back towards the camera and out of view, with a sleeve cuff over it
  const arm = (parent, hand, back) => {
    parent.add(hand.group);
    const w = hand.wrist, elbow = w.clone().add(back), far = elbow.clone().add(back.clone().multiplyScalar(0.8));
    const cuffAt = w.clone().addScaledVector(back.clone().normalize(), 0.07);
    return [limb(parent, w, elbow, 0.062, SKIN), limb(parent, cuffAt, elbow, 0.082, cuff), limb(parent, elbow, far, 0.09, sleeve)];
  };
  arm(g, right, new THREE.Vector3(0.07, -0.09, 0.3));
  // the whole left arm is one group, so it can ride a shotgun's pump (weapon.js animate)
  const leftArm = new THREE.Group(); g.add(leftArm);
  const leftBack = melee ? new THREE.Vector3(-0.05, -0.12, 0.3) : new THREE.Vector3(-0.1, -0.13, 0.3);
  const leftLimbs = arm(leftArm, left, leftBack);
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  g.userData.left = leftArm;
  // what reloadanim.js needs to re-pose the left hand (hold a magazine, thumb a bolt catch): its 11 parts (palm,
  // finger + tip ×4, thumb, heel), the wrist (leftArm space) and the forearm limbs that hang off it
  g.userData.leftHand = { group: left.group, wrist: left.wrist.clone(), back: leftBack, limbs: leftLimbs };
  g.userData.leftSpot = spots.left ? spots.left.clone() : new THREE.Vector3(-0.25, -0.15, 0.15);   // reloadanim.js moves the arm by this point
  g.userData.leftKind = !spots.left ? 'rest' : pistol ? 'grip' : 'under';
  return g;
}

// Text sprite helper (signs, labels)
export function textTexture(text, opts = {}) {
  const c = document.createElement('canvas');
  const fs = opts.size || 64;
  const ctx = c.getContext('2d');
  ctx.font = `bold ${fs}px Segoe UI, sans-serif`;
  const lines = String(text).split('\n');
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + fs;
  c.width = Math.ceil(w); c.height = Math.ceil(fs * 1.3 * lines.length + fs * 0.4);
  ctx.font = `bold ${fs}px Segoe UI, sans-serif`;
  ctx.fillStyle = opts.bg || 'rgba(20,24,28,0.85)';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = opts.color || '#ffd23a';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, c.width / 2, fs * 0.85 + i * fs * 1.3));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { tex: t, aspect: c.width / c.height };
}

export function makeSign(text, height = 0.6, opts = {}) {
  const { tex, aspect } = textTexture(text, opts);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(height * aspect, height), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }));
  return m;
}
