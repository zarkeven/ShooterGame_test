// Vehicle models: six cars and a tank, drawn over the plain collision boxes that map_kit.js `car` / `tank` build (the
// same way buildings.js draws buildings: World.beginBuilding records the boxes and calls the model, collision is
// unchanged). Same look as the terrain and buildings: no textures, flat-shaded vertex colours with a little noise.
//
// Local frame of every model: front = +x, width along z, y = 0 the ground under the wheels. The collision a car
// model must sit in (map_kit.js car): body 4.2 x 1.8 from 0.3 to 1.05 m, a 3.4 x 1.6 base below it, and a cabin
// 2.2 x 1.6 from 1.05 to 1.65 m centred 0.3 m behind the middle. The tank: hull 6.6 x 3.3 x 1.25, turret 3.0 x 2.5
// to 2.0 m centred 0.4 m back, barrel to 5.1 m in front.
import * as THREE from './three.js';
import { vnoise } from './terrain.js';
import { SURFACES } from './world.js';

export const CAR_MODELS = ['sedan', 'hatchback', 'estate', 'pickup', 'suv', 'wreck'];
export const CAR_LABEL = { sedan: 'Saloon', hatchback: 'Hatchback', estate: 'Estate', pickup: 'Pickup', suv: '4x4', wreck: 'Burnt-out wreck' };

// ------------------------------------------------------------------ materials (shared, vertex coloured)
const MATS = new Map();
function mat(name) {
  let m = MATS.get(name);
  if (m) return m;
  const base = { vertexColors: true, flatShading: true, side: THREE.DoubleSide };
  m = {
    paint: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.42, metalness: 0.25 }),
    matte: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.92, metalness: 0 }),
    metal: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.45, metalness: 0.6 }),
    glass: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.12, metalness: 0.5 }),
    lamp: () => new THREE.MeshStandardMaterial({ ...base, roughness: 0.4, emissive: 0xfff0d0, emissiveIntensity: 0.35 }),
  }[name]();
  MATS.set(name, m);
  return m;
}
const lin = (c) => Math.pow(Math.min(1, Math.max(0, c)), 2.2);
const rgb = (hex, k = 1) => [lin(((hex >> 16) & 255) / 255 * k), lin(((hex >> 8) & 255) / 255 * k), lin((hex & 255) / 255 * k)];
const surfaceHex = (name) => parseInt((SURFACES[name]?.base || '#a8453c').slice(1), 16);

// ------------------------------------------------------------------ a tiny mesh batcher
// Parts are collected per material and merged into one mesh each. Colours: a [r,g,b] (linear) or fn(x, y, z) -> rgb.
class VB {
  constructor() { this.parts = new Map(); }
  tri(m, col, a, b, c) {
    let p = this.parts.get(m);
    if (!p) this.parts.set(m, p = { pos: [], col: [] });
    for (const v of [a, b, c]) {
      p.pos.push(v[0], v[1], v[2]);
      const k = typeof col === 'function' ? col(v[0], v[1], v[2]) : col;
      p.col.push(k[0], k[1], k[2]);
    }
  }
  quad(m, col, a, b, c, d) { this.tri(m, col, a, b, c); this.tri(m, col, a, c, d); }
  // A six-sided solid from its 8 corners: bottom face then top face, each (-x,-z) (+x,-z) (+x,+z) (-x,+z). Lets tops
  // be narrower or shorter than bottoms (raked windscreens, sloped armour).
  hull(m, col, c) {
    const [b0, b1, b2, b3, t0, t1, t2, t3] = c;
    this.quad(m, col, b0, b1, b2, b3); this.quad(m, col, t0, t1, t2, t3);
    this.quad(m, col, b0, b1, t1, t0); this.quad(m, col, b1, b2, t2, t1);
    this.quad(m, col, b2, b3, t3, t2); this.quad(m, col, b3, b0, t0, t3);
  }
  // hull from a bottom box and a top box: [x0, x1, z half-width] at y0 and at y1
  slab(m, col, y0, [ax0, ax1, aw], y1, [bx0, bx1, bw]) {
    this.hull(m, col, [[ax0, y0, -aw], [ax1, y0, -aw], [ax1, y0, aw], [ax0, y0, aw], [bx0, y1, -bw], [bx1, y1, -bw], [bx1, y1, bw], [bx0, y1, bw]]);
  }
  box(m, col, x0, y0, z0, x1, y1, z1) {
    [x0, x1] = [Math.min(x0, x1), Math.max(x0, x1)]; [y0, y1] = [Math.min(y0, y1), Math.max(y0, y1)]; [z0, z1] = [Math.min(z0, z1), Math.max(z0, z1)];
    this.hull(m, col, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]);
  }
  // any three.js geometry placed with a matrix
  geo(m, col, g, mtx) {
    const src = (g.index ? g.toNonIndexed() : g).clone().applyMatrix4(mtx), p = src.attributes.position;
    for (let i = 0; i < p.count; i += 3) this.tri(m, col, [p.getX(i), p.getY(i), p.getZ(i)], [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)], [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)]);
    src.dispose();
  }
  // a wheel: cylinder along z
  wheel(m, col, x, y, z, r, w, seg = 12) {
    this.geo(m, col, cylGeo(seg), new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), new THREE.Vector3(r, w, r)));
  }
  // a cylinder along x (barrels, exhausts)
  tube(m, col, x0, x1, y, z, r, seg = 10) {
    this.geo(m, col, cylGeo(seg), new THREE.Matrix4().compose(new THREE.Vector3((x0 + x1) / 2, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)), new THREE.Vector3(r, Math.abs(x1 - x0), r)));
  }
  build() {
    const g = new THREE.Group();
    for (const [m, p] of this.parts) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat(m));
      mesh.castShadow = true; mesh.receiveShadow = true;
      g.add(mesh);
    }
    return g;
  }
}
const CYL = new Map();
const cylGeo = (seg) => CYL.get(seg) || (CYL.set(seg, new THREE.CylinderGeometry(1, 1, 1, seg)), CYL.get(seg));

// colour with the terrain's soft noise (dirt and wear), optionally darker towards the ground
const noisy = (c, amp = 0.12, grime = 0) => (x, y, z) => {
  const n = 1 - amp / 2 + amp * vnoise(x * 1.7 + 3, z * 1.7 + y * 1.3, 7) - grime * Math.max(0, 0.6 - y);
  return [c[0] * n, c[1] * n, c[2] * n];
};

// ------------------------------------------------------------------ cars
const TYRE = rgb(0x1e1e1f), RIM = rgb(0x8a8d90), TRIM = rgb(0x26282a), CHROME = rgb(0xb8bcc0);
const GLASS = rgb(0x1d2a33), HEAD = rgb(0xf2ead2), TAIL = rgb(0xb8241c), PLATE = rgb(0xe8e6dc);

function wheels(B, rimCol = RIM, tyreCol = TYRE, r = 0.33, wb = 1.35, track = 0.78) {
  for (const x of [-wb, wb]) for (const z of [-track, track]) {
    B.wheel('matte', tyreCol, x, r, z, r, 0.22, 14);
    B.wheel('metal', rimCol, x, r, z + Math.sign(z) * 0.02, r * 0.58, 0.2, 10);
  }
}
// lower body every car shares: sills, wheel-arch shading, bumpers, lights, plates
function lowerBody(B, paint, o = {}) {
  const f = o.front ?? 2.08, r = o.rear ?? -2.08, top = o.top ?? 0.98, w = 0.88;
  // main tub: tapered at the bottom, the bonnet sloping down to the nose
  B.hull('paint', paint, [[r + 0.08, 0.3, -w + 0.06], [f - 0.12, 0.3, -w + 0.06], [f - 0.12, 0.3, w - 0.06], [r + 0.08, 0.3, w - 0.06],
    [r, top - 0.04, -w], [f, top - (o.noseDrop ?? 0.12), -w], [f, top - (o.noseDrop ?? 0.12), w], [r, top - 0.04, w]]);
  // bonnet / boot lids
  B.slab('paint', paint, top - 0.04, [0.9, f - 0.04, w - 0.02], top + (o.hoodRise ?? 0.0), [0.95, f - 0.1, w - 0.08]);
  // dark sills and arches
  B.box('matte', TRIM, r + 0.25, 0.24, -w + 0.04, f - 0.3, 0.34, w - 0.04);
  for (const x of [-1.35, 1.35]) for (const s of [-1, 1]) B.box('matte', TRIM, x - 0.42, 0.3, s * (w + 0.005) - 0.03, x + 0.42, 0.72, s * (w + 0.005) + 0.03);
  // bumpers
  B.box('matte', TRIM, f - 0.06, 0.32, -w + 0.04, f + 0.06, 0.5, w - 0.04);
  B.box('matte', TRIM, r - 0.06, 0.32, -w + 0.04, r + 0.06, 0.5, w - 0.04);
  // lights, grille, plates
  for (const s of [-1, 1]) {
    B.box('lamp', HEAD, f - 0.02, 0.66, s * 0.62 - 0.16, f + 0.04, 0.78, s * 0.62 + 0.16);
    B.box('lamp', TAIL, r - 0.04, 0.68, s * 0.64 - 0.14, r + 0.02, 0.8, s * 0.64 + 0.14);
  }
  B.box('matte', TRIM, f - 0.01, 0.58, -0.36, f + 0.03, 0.76, 0.36);
  B.box('matte', PLATE, f + 0.06, 0.38, -0.22, f + 0.08, 0.48, 0.22);
  B.box('matte', PLATE, r - 0.08, 0.56, -0.22, r - 0.06, 0.66, 0.22);
  // mirrors
  for (const s of [-1, 1]) B.box('paint', paint, 0.55, 1.0, s * 0.9, 0.68, 1.1, s * 1.02);
}
// glasshouse: glass hull with a painted roof and pillars. b = [x0, x1] at the waist, t = [x0, x1] at the roof
function cabin(B, paint, y0, y1, b, t, wb = 0.83, wt = 0.66, opts = {}) {
  B.slab('glass', GLASS, y0, [b[0] + 0.03, b[1] - 0.03, wb - 0.03], y1 - 0.06, [t[0] + 0.03, t[1] - 0.03, wt - 0.03]);
  B.slab('paint', paint, y1 - 0.07, [t[0] - 0.02, t[1] + 0.02, wt + 0.01], y1, [t[0] + 0.05, t[1] - 0.05, wt - 0.04]);
  // A pillars (front), C pillars (rear) and a B pillar, as thin hulls along the glass edge
  const lerp = (a, c, k) => a + (c - a) * k;
  const pillar = (xb, xt, thick) => {
    for (const s of [-1, 1]) {
      const bi = s * (wb - 0.02), bo = s * (wb + 0.01), ti = s * (wt - 0.02), to = s * (wt + 0.01);
      B.hull('paint', paint, [[xb - thick, y0, bi], [xb + thick, y0, bi], [xb + thick, y0, bo], [xb - thick, y0, bo],
        [xt - thick, y1 - 0.06, ti], [xt + thick, y1 - 0.06, ti], [xt + thick, y1 - 0.06, to], [xt - thick, y1 - 0.06, to]]);
    }
  };
  pillar(b[1] - 0.05, t[1] - 0.04, 0.05);
  pillar(b[0] + 0.07, t[0] + 0.05, opts.cThick ?? 0.09);
  const bx = opts.bAt ?? lerp(b[0], b[1], 0.5);
  pillar(bx, lerp(t[0], t[1], (bx - b[0]) / (b[1] - b[0])), 0.045);
  if (opts.dPillar) pillar(opts.dPillar, opts.dPillar + (t[0] - b[0]) * 0.3, 0.05);
}

const CARS = {
  sedan(B, p) {
    lowerBody(B, p);
    cabin(B, p, 0.98, 1.56, [-1.35, 0.85], [-0.95, 0.2]);
    B.slab('paint', p, 0.94, [-2.06, -1.3, 0.86], 1.0, [-2.02, -1.4, 0.8]);       // boot lid
    wheels(B);
  },
  hatchback(B, p) {
    lowerBody(B, p, { front: 1.95, rear: -1.95 });
    cabin(B, p, 0.98, 1.58, [-1.86, 0.78], [-1.66, 0.12], 0.83, 0.68, { cThick: 0.12 });
    B.box('matte', TRIM, -1.98, 1.0, -0.5, -1.92, 1.06, 0.5);                       // hatch spoiler lip
    wheels(B, RIM, TYRE, 0.32, 1.25);
  },
  estate(B, p) {
    lowerBody(B, p);
    cabin(B, p, 0.98, 1.6, [-2.02, 0.85], [-1.94, 0.18], 0.83, 0.7, { bAt: -0.25, dPillar: -1.3 });
    for (const s of [-1, 1]) B.box('metal', CHROME, -1.7, 1.6, s * 0.58 - 0.03, 0.0, 1.65, s * 0.58 + 0.03);   // roof rails
    wheels(B);
  },
  pickup(B, p) {
    // body up to the cab; open bed behind it
    lowerBody(B, p, { top: 1.04, noseDrop: 0.06, hoodRise: 0.02 });
    cabin(B, p, 1.04, 1.68, [-1.15, 0.82], [-1.1, 0.25], 0.85, 0.74, { cThick: 0.06 });
    // bed: floor, sides and tailgate (in paint), the inside darker
    B.box('matte', rgb(0x2b2b2b), -2.02, 0.9, -0.78, -1.2, 0.98, 0.78);
    for (const s of [-1, 1]) B.box('paint', p, -2.08, 0.98, s * 0.8, -1.15, 1.16, s * 0.88);
    B.box('paint', p, -2.1, 0.98, -0.86, -2.02, 1.14, 0.86);
    B.box('paint', p, -1.2, 0.98, -0.86, -1.12, 1.2, 0.86);
    // grille guard and bigger wheels
    B.box('metal', TRIM, 2.08, 0.4, -0.55, 2.16, 0.95, -0.47); B.box('metal', TRIM, 2.08, 0.4, 0.47, 2.16, 0.95, 0.55);
    B.box('metal', TRIM, 2.08, 0.86, -0.55, 2.16, 0.94, 0.55);
    wheels(B, rgb(0x5a5d60), TYRE, 0.37, 1.4, 0.8);
  },
  suv(B, p) {
    lowerBody(B, p, { top: 1.08, noseDrop: 0.05, front: 2.02 });
    cabin(B, p, 1.08, 1.74, [-2.0, 0.78], [-1.98, 0.3], 0.86, 0.78, { bAt: -0.35, dPillar: -1.35, cThick: 0.12 });
    // roof rack, spare wheel on the tailgate, side steps, bull bar
    for (const s of [-1, 1]) B.box('matte', TRIM, -1.6, 1.74, s * 0.66 - 0.03, 0.1, 1.8, s * 0.66 + 0.03);
    for (const x of [-1.3, -0.6, 0.0]) B.box('matte', TRIM, x - 0.02, 1.78, -0.66, x + 0.02, 1.81, 0.66);
    B.wheel('matte', TYRE, -2.16, 0.95, 0, 0.32, 0.2, 14); B.geo('metal', RIM, cylGeo(10), new THREE.Matrix4().compose(new THREE.Vector3(-2.25, 0.95, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)), new THREE.Vector3(0.18, 0.04, 0.18)));
    for (const s of [-1, 1]) B.box('matte', TRIM, -1.0, 0.36, s * 0.9 - 0.08, 0.9, 0.42, s * 0.9 + 0.08);
    B.box('metal', TRIM, 2.04, 0.45, -0.6, 2.14, 0.9, 0.6);
    wheels(B, rgb(0x6a6d70), TYRE, 0.37, 1.35, 0.8);
  },
  // burnt out: charred, rusty, no glass or tyres, sitting on its rims
  wreck(B, p) {
    const rust = noisy(rgb(0x6b3a22), 0.5), char = noisy(rgb(0x2a2420), 0.4);
    const faded = noisy(rgb((p[0] > p[2] ? 0x7a5a48 : 0x56606a)), 0.45);
    const body = (x, y, z) => (vnoise(x * 1.3, z * 1.3 + y * 2, 3) > 0.55 ? faded(x, y, z) : vnoise(x * 2.2 + 5, y * 3, 9) > 0.45 ? rust(x, y, z) : char(x, y, z));
    const w = 0.88, top = 0.93;
    B.hull('matte', body, [[-2.0, 0.22, -w + 0.06], [1.96, 0.22, -w + 0.06], [1.96, 0.22, w - 0.06], [-2.0, 0.22, w - 0.06], [-2.08, top, -w], [2.06, top - 0.16, -w], [2.06, top - 0.16, w], [-2.08, top, w]]);
    // bonnet bent up, boot lid gone
    B.hull('matte', body, [[0.95, top, -0.8], [2.0, top - 0.14, -0.8], [2.0, top - 0.14, 0.8], [0.95, top, 0.8], [1.0, top + 0.05, -0.78], [1.9, top + 0.12, -0.78], [1.9, top + 0.12, 0.78], [1.0, top + 0.05, 0.78]]);
    // roof sagging on bare pillars, black inside
    B.slab('matte', char, top, [-1.3, 0.8, 0.8], top + 0.05, [-1.3, 0.8, 0.8]);
    B.slab('matte', body, 1.36, [-0.92, 0.18, 0.64], 1.42, [-0.88, 0.12, 0.6]);
    for (const s of [-1, 1]) {
      B.hull('matte', body, [[0.76, top, s * 0.8 - 0.04], [0.84, top, s * 0.8 - 0.04], [0.84, top, s * 0.8 + 0.02], [0.76, top, s * 0.8 + 0.02], [0.16, 1.37, s * 0.64 - 0.04], [0.24, 1.37, s * 0.64 - 0.04], [0.24, 1.37, s * 0.64 + 0.02], [0.16, 1.37, s * 0.64 + 0.02]]);
      B.hull('matte', body, [[-1.36, top, s * 0.8 - 0.04], [-1.22, top, s * 0.8 - 0.04], [-1.22, top, s * 0.8 + 0.02], [-1.36, top, s * 0.8 + 0.02], [-0.94, 1.37, s * 0.64 - 0.04], [-0.82, 1.37, s * 0.64 - 0.04], [-0.82, 1.37, s * 0.64 + 0.02], [-0.94, 1.37, s * 0.64 + 0.02]]);
    }
    for (const x of [-1.35, 1.35]) for (const z of [-0.78, 0.78]) B.wheel('metal', rust, x, 0.22, z, 0.22, 0.16, 10);
  },
};

// ------------------------------------------------------------------ tank
function tank(B, paintHex) {
  const base = rgb(paintHex, 0.82), dark = rgb(paintHex, 0.55), brown = rgb(0x5c4a32, 0.9);
  // camouflage: paint with dark and brown blotches
  const camo = (x, y, z) => {
    const a = vnoise(x * 0.55 + 11, z * 0.55 + y * 0.8, 21), b = vnoise(x * 0.5 - 7, z * 0.5 - y * 0.7, 33);
    const c = a > 0.62 ? dark : b > 0.64 ? brown : base;
    const n = 0.92 + 0.12 * vnoise(x * 3, z * 3 + y * 2, 5) - 0.18 * Math.max(0, 0.7 - y);
    return [c[0] * n, c[1] * n, c[2] * n];
  };
  const steel = rgb(0x3a3c3a), rubber = rgb(0x1b1b1b), mud = noisy(rgb(0x4a3e30), 0.3);
  // tracks: rounded ends (narrow at the bottom), road wheels and sprockets on the outside
  for (const s of [-1, 1]) {
    const z0 = s * 1.0, z1 = s * 1.64, zl = Math.min(z0, z1), zh = Math.max(z0, z1);
    B.hull('matte', mud, [[-2.95, 0, zl], [2.95, 0, zl], [2.95, 0, zh], [-2.95, 0, zh], [-3.3, 0.85, zl], [3.3, 0.85, zl], [3.3, 0.85, zh], [-3.3, 0.85, zh]]);
    for (let i = 0; i < 6; i++) B.wheel('metal', steel, -2.35 + i * 0.94, 0.38, s * 1.66, 0.34, 0.06, 12);
    B.wheel('metal', steel, 3.0, 0.62, s * 1.66, 0.26, 0.06, 10); B.wheel('metal', steel, -3.0, 0.62, s * 1.66, 0.24, 0.06, 10);
    // track guard / side skirt over the top run
    B.box('paint', camo, -3.32, 0.85, zl - 0.02, 3.32, 0.95, zh + 0.02);
    B.box('paint', camo, -2.8, 0.55, s * 1.67 - 0.02, 2.4, 0.86, s * 1.67 + 0.03);
  }
  // hull: sloped glacis at the front, flat deck, engine deck at the back
  B.hull('paint', camo, [[-3.2, 0.3, -1.0], [3.25, 0.3, -1.0], [3.25, 0.3, 1.0], [-3.2, 0.3, 1.0], [-3.3, 0.9, -1.0], [3.3, 0.6, -1.0], [3.3, 0.6, 1.0], [-3.3, 0.9, 1.0]]);
  B.hull('paint', camo, [[-3.3, 0.9, -1.64], [3.3, 0.6, -1.64], [3.3, 0.6, 1.64], [-3.3, 0.9, 1.64], [-3.26, 1.25, -1.6], [2.4, 1.25, -1.6], [2.4, 1.25, 1.6], [-3.26, 1.25, 1.6]]);
  B.box('matte', rgb(0x2a2c2a), -3.1, 1.25, -1.2, -2.1, 1.28, 1.2);              // engine grille
  for (const s of [-1, 1]) B.tube('metal', steel, -3.4, -3.0, 1.0, s * 1.2, 0.08, 8);   // exhausts
  for (const s of [-1, 1]) B.box('lamp', HEAD, 3.0, 0.95, s * 1.35 - 0.08, 3.08, 1.05, s * 1.35 + 0.08);
  // turret: sloped all round, mantlet, barrel with fume extractor and muzzle brake
  B.hull('paint', camo, [[-1.9, 1.25, -1.25], [1.1, 1.25, -1.25], [1.1, 1.25, 1.25], [-1.9, 1.25, 1.25], [-1.65, 2.0, -1.0], [0.7, 2.0, -1.0], [0.7, 2.0, 1.0], [-1.65, 2.0, 1.0]]);
  B.box('paint', camo, 0.95, 1.36, -0.36, 1.38, 1.84, 0.36);
  B.tube('paint', camo, 1.3, 5.1, 1.59, 0, 0.085, 10);
  B.tube('paint', camo, 2.6, 3.3, 1.59, 0, 0.13, 10);
  B.tube('metal', steel, 4.75, 5.12, 1.59, 0, 0.13, 8);
  // commander's cupola and hatch, loader's hatch, stowage bins, antenna
  B.geo('paint', camo, cylGeo(12), new THREE.Matrix4().compose(new THREE.Vector3(-0.7, 2.12, 0.5), new THREE.Quaternion(), new THREE.Vector3(0.36, 0.25, 0.36)));
  B.geo('metal', steel, cylGeo(12), new THREE.Matrix4().compose(new THREE.Vector3(-0.7, 2.27, 0.5), new THREE.Quaternion(), new THREE.Vector3(0.3, 0.05, 0.3)));
  B.box('metal', steel, -0.9, 2.0, -0.75, -0.35, 2.05, -0.25);
  for (const s of [-1, 1]) B.box('matte', brown, -1.85, 1.35, s * 1.2 - 0.18, -0.6, 1.8, s * 1.2 + 0.18);
  B.box('matte', brown, -2.05, 1.4, -0.9, -1.8, 1.85, 0.9);
  B.box('metal', rubber, -1.3, 2.0, -0.85, -1.27, 3.4, -0.82);
}

// ------------------------------------------------------------------ the models World.endBuilding calls
// b.vehicle = {kind, paint (a SURFACES name), dir (+1 / -1: front towards + or - along the axis), alongX}
function place(b, g) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity;
  const v = b.vehicle;
  // the footprint of the body / hull box (the biggest one), not the cabin or barrel
  const main = b.boxes.reduce((a, q) => ((q.max.x - q.min.x) * (q.max.z - q.min.z) > (a.max.x - a.min.x) * (a.max.z - a.min.z) ? q : a), b.boxes[0]);
  x0 = main.min.x; x1 = main.max.x; z0 = main.min.z; z1 = main.max.z;
  for (const q of b.boxes) y0 = Math.min(y0, q.min.y);
  g.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
  g.rotation.y = v.alongX ? (v.dir > 0 ? 0 : Math.PI) : (v.dir > 0 ? -Math.PI / 2 : Math.PI / 2);
  return g;
}
export function carModel(b) {
  const B = new VB(), kind = CARS[b.vehicle.kind] ? b.vehicle.kind : 'sedan';
  CARS[kind](B, noisy(rgb(surfaceHex(b.vehicle.paint)), 0.08, 0.15));
  return place(b, B.build());
}
export function tankModel(b) {
  const B = new VB();
  tank(B, surfaceHex(b.vehicle.paint));
  return place(b, B.build());
}
// which model a car with no model given gets: fixed by where it stands, so every player sees the same one
export function carAt(x, z) {
  const h = (Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663)) >>> 0;
  return CAR_MODELS[h % CAR_MODELS.length];
}
