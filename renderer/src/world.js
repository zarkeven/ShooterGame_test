// Static collision world built from axis-aligned boxes, plus rendering of those boxes.
import * as THREE from './three.js';
import { buildBuilding } from './buildings.js';

const _boxGeo = new THREE.BoxGeometry(1, 1, 1);

// Procedural grid texture for blockout surfaces (classic dev-texture look).
const texCache = new Map();
function gridTexture(base, line, cells = 4) {
  const key = base + '|' + line;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, 256, 256);
  x.strokeStyle = line; x.lineWidth = 2;
  for (let i = 0; i <= cells; i++) {
    const p = (i * 256) / cells;
    x.beginPath(); x.moveTo(p, 0); x.lineTo(p, 256); x.stroke();
    x.beginPath(); x.moveTo(0, p); x.lineTo(256, p); x.stroke();
  }
  x.lineWidth = 4; x.strokeRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  texCache.set(key, t);
  return t;
}

export const SURFACES = {
  floor: { base: '#5d6168', line: '#4a4e55' },
  wall: { base: '#8f9499', line: '#7a7f85' },
  dark: { base: '#4b4f55', line: '#3d4146' },
  orange: { base: '#c46a2b', line: '#a85520' },
  blue: { base: '#3c6ea8', line: '#2f5a8c' },
  red: { base: '#a8453c', line: '#8c3830' },
  green: { base: '#5c7a48', line: '#4a6639' },
  sand: { base: '#a89a7a', line: '#958867' },
  crate: { base: '#7a6545', line: '#5f4e34' },
  concrete: { base: '#7d7f80', line: '#6c6e6f' },
  yellow: { base: '#c9a63a', line: '#a88a2c' },
  grass: { base: '#4f6340', line: '#455837' },
  roof: { base: '#575c63', line: '#4a4f55' },
  dirt: { base: '#7a6a4f', line: '#6a5c44' },
  sandbag: { base: '#9a8a62', line: '#85774f' },
  rubble: { base: '#8a8478', line: '#77726a' },
  canvas: { base: '#5b6346', line: '#4f563c' },
};

export class World {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.boxes = [];            // {min, max, surface}
    this.spawns = { 0: [], 1: [], any: [] };
    this.bounds = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
    this.killY = -30;
    this.dynamic = [];          // non-collision decoration that should be cleared
    this.buildings = [];        // building records (see beginBuilding / buildings.js)
    this._bld = null;
  }

  clear() {
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.boxes = [];
    this.bushes = [];
    this.buildings = [];
    this._bld = null;
    this.spawns = { 0: [], 1: [], any: [] };
    this.edge = null;           // a level-editor level's playable area {x0, z0, x1, z1} (its edge barrier, barrier.js)
    this._idx = null;
    this.mapImage = null;
  }

  material(surface) {
    if (!this._mats) this._mats = new Map();
    if (this._mats.has(surface)) return this._mats.get(surface);
    const s = SURFACES[surface] || SURFACES.wall;
    const m = new THREE.MeshStandardMaterial({ map: gridTexture(s.base, s.line), roughness: 0.92, metalness: 0.02 });
    this._mats.set(surface, m);
    return m;
  }

  // Box by centre-x, bottom-y, centre-z and size.
  box(x, y, z, w, h, d, surface = 'wall', opts = {}) {
    if (this.yOff) y += this.yOff;      // see buildAt
    const min = new THREE.Vector3(x - w / 2, y, z - d / 2);
    const max = new THREE.Vector3(x + w / 2, y + h, z + d / 2);
    // clip: a player clip (level editor's invisible walls): blocks movement and bots, but rays (bullets, grenades,
    // sight) go through
    if (!opts.noCollide) this.boxes.push(opts.clip ? { min, max, surface, glass: !!opts.glass, clip: true } : { min, max, surface, glass: !!opts.glass });
    if (opts.invisible) return;
    // inside beginBuilding/endBuilding the box is drawn by the building's model instead (collision is unchanged)
    if (this._bld) {
      this._bld.boxes.push({ min: min.clone(), max: max.clone(), surface, opts, role: this._role || opts.part || (surface === 'roof' ? 'roof' : surface === 'floor' ? 'floor' : 'misc'), wall: this._role === 'wall' ? this._bld.walls.length - 1 : -1 });
      return;
    }
    return this.boxMesh(x, y, z, w, h, d, surface, opts);
  }

  // The plain grid-textured mesh of a box (no collision).
  boxMesh(x, y, z, w, h, d, surface = 'wall', opts = {}, parent = this.group) {
    // Per-face UV scale so the grid is 1 cell = 0.5m on every surface.
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv;
    const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) {
      for (let v = 0; v < 4; v++) {
        const i = f * 4 + v;
        uv.setXY(i, uv.getX(i) * faces[f][0] / 2, uv.getY(i) * faces[f][1] / 2);
      }
    }
    const mesh = new THREE.Mesh(geo, opts.material || this.material(surface));
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = !opts.noShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  // ------------------------------------------------------------ buildings
  // Everything built between beginBuilding and endBuilding (box / boxMM / wall / stairs) collides exactly as usual,
  // but is drawn by a named model from buildings.js (MODELS) laid over the collision boxes, so a building's look can be
  // swapped without touching gameplay. def: {id, model, style?, roofAccess?, rot?} (rot: 0 or PI, the map symmetry).
  beginBuilding(def) {
    this._bld = { ...def, boxes: [], walls: [], group: null };
  }

  endBuilding() {
    const b = this._bld;
    this._bld = null; this._role = null;
    if (!b) return null;
    this.buildings.push(b);
    buildBuilding(this, b);
    return b;
  }

  // Runs fn() with every box / boxMM / wall / stairs it builds raised by dy, so a piece written for ground level
  // (map_kit.js: y = 0 is the ground) can stand on terrain (the level editor's buildings and cover).
  buildAt(dy, fn) {
    const keep = this.yOff || 0;
    this.yOff = keep + dy;
    try { return fn(); } finally { this.yOff = keep; }
  }

  // Box from min/max corners.
  boxMM(x1, y1, z1, x2, y2, z2, surface, opts) {
    return this.box((x1 + x2) / 2, Math.min(y1, y2), (z1 + z2) / 2, Math.abs(x2 - x1), Math.abs(y2 - y1), Math.abs(z2 - z1), surface, opts);
  }

  // Axis-aligned wall from (x1,z1) to (x2,z2) with openings [{at, w, bottom, top}] measured along the wall.
  wall(x1, z1, x2, z2, y, h, t, surface, openings = []) {
    const alongX = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
    const len = alongX ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    const sx = Math.min(x1, x2), sz = Math.min(z1, z2);
    const seg = (a, b, yb, yt) => {
      if (b - a < 0.01 || yt - yb < 0.01) return;
      if (alongX) this.box(sx + (a + b) / 2, y + yb, z1, b - a, yt - yb, t, surface);
      else this.box(x1, y + yb, sz + (a + b) / 2, t, yt - yb, b - a, surface);
    };
    const ops = [...openings].sort((a, b) => a.at - b.at);
    if (this._bld) {
      this._bld.walls.push({ alongX, c: alongX ? z1 : x1, a0: alongX ? sx : sz, a1: (alongX ? sx : sz) + len, y: y + (this.yOff || 0), h, t, surface, openings: ops.map((o) => ({ at: o.at, w: o.w, bottom: o.bottom ?? 0, top: o.top ?? 2.2 })) });
      this._role = 'wall';
    }
    let cursor = 0;
    for (const o of ops) {
      const a = o.at - o.w / 2, b = o.at + o.w / 2;
      seg(cursor, a, 0, h);
      seg(a, b, 0, o.bottom ?? 0);           // below window
      seg(a, b, o.top ?? 2.2, h);            // above opening
      cursor = b;
    }
    seg(cursor, len, 0, h);
    if (this._bld) this._role = null;
  }

  // Stairs rising along +x/-x/+z/-z.
  stairs(x, y, z, width, rise, run, steps, dir, surface = 'concrete') {
    const sh = rise / steps, sd = run / steps;
    if (this._bld) this._role = 'stairs';
    for (let i = 0; i < steps; i++) {
      const h = sh * (i + 1);
      const off = sd * (i + 0.5);
      if (dir === '+x') this.box(x + off, y, z, sd, h, width, surface);
      if (dir === '-x') this.box(x - off, y, z, sd, h, width, surface);
      if (dir === '+z') this.box(x, y, z + off, width, h, sd, surface);
      if (dir === '-z') this.box(x, y, z - off, width, h, sd, surface);
    }
    if (this._bld) this._role = null;
  }

  addSpawn(team, x, y, z, yaw) {
    // shared spawns ('any') are for anyone, but only once the match is live (game.js / bots.js chooseSpawn)
    const s = { p: new THREE.Vector3(x, y, z), yaw, shared: !(team === 0 || team === 1) };
    if (team === 0 || team === 1) this.spawns[team].push(s);
    this.spawns.any.push(s);
  }

  // ------------------------------------------------------------ queries
  // ------------------------------------------------------------ spatial index
  // Boxes are bucketed into a uniform xz grid so queries and rays only test nearby boxes. Built lazily and
  // rebuilt whenever the box list changes length (maps push boxes while building).
  index() {
    if (this._idx && this._idx.count === this.boxes.length) return this._idx;
    const C = 4, b = this.bounds;
    const x0 = b.minX - 8, z0 = b.minZ - 8;
    const nx = Math.ceil((b.maxX - b.minX + 16) / C), nz = Math.ceil((b.maxZ - b.minZ + 16) / C);
    const cells = Array.from({ length: nx * nz }, () => []);
    const big = [];
    const cl = (v, n) => Math.max(0, Math.min(n - 1, v));
    for (const q of this.boxes) {
      const i1 = Math.floor((q.min.x - x0) / C), i2 = Math.floor((q.max.x - x0) / C);
      const j1 = Math.floor((q.min.z - z0) / C), j2 = Math.floor((q.max.z - z0) / C);
      if ((i2 - i1 + 1) * (j2 - j1 + 1) > 400) { big.push(q); continue; }   // huge boxes (ground slabs) are always tested
      for (let j = cl(j1, nz); j <= cl(j2, nz); j++) for (let i = cl(i1, nx); i <= cl(i2, nx); i++) cells[j * nx + i].push(q);
    }
    this._idx = { count: this.boxes.length, C, x0, z0, nx, nz, cells, big, stamp: 1, marks: new Map() };
    return this._idx;
  }

  // calls fn(box) once for every box whose cell range overlaps the xz rectangle
  _visit(minX, minZ, maxX, maxZ, fn) {
    const I = this.index();
    const stamp = ++I.stamp;
    for (const q of I.big) if (fn(q)) return true;
    const i1 = Math.max(0, Math.floor((minX - I.x0) / I.C)), i2 = Math.min(I.nx - 1, Math.floor((maxX - I.x0) / I.C));
    const j1 = Math.max(0, Math.floor((minZ - I.z0) / I.C)), j2 = Math.min(I.nz - 1, Math.floor((maxZ - I.z0) / I.C));
    for (let j = j1; j <= j2; j++) for (let i = i1; i <= i2; i++) {
      for (const q of I.cells[j * I.nx + i]) {
        if (q._stamp === stamp) continue;
        q._stamp = stamp;
        if (fn(q)) return true;
      }
    }
    return false;
  }

  // Ray vs boxes (slab method), walking the grid cells the ray crosses. Returns {t, point, normal, box} or null.
  raycast(origin, dir, maxDist, ignoreGlass = false) {
    const I = this.index();
    let best = null, bestT = maxDist;
    const ox = origin.x, oy = origin.y, oz = origin.z;
    const ix = 1 / dir.x, iy = 1 / dir.y, iz = 1 / dir.z;
    const stamp = ++I.stamp;
    const test = (b) => {
      if (b._stamp === stamp) return;
      b._stamp = stamp;
      if (b.clip || (ignoreGlass && b.glass)) return;
      let t1 = (b.min.x - ox) * ix, t2 = (b.max.x - ox) * ix;
      let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
      t1 = (b.min.y - oy) * iy; t2 = (b.max.y - oy) * iy;
      tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
      t1 = (b.min.z - oz) * iz; t2 = (b.max.z - oz) * iz;
      tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
      if (tmax >= Math.max(tmin, 0) && tmin < bestT && tmin >= 0) { bestT = tmin; best = b; }
    };
    for (const b of I.big) test(b);
    // 2D DDA over the xz grid
    const C = I.C;
    let ci = Math.floor((ox - I.x0) / C), cj = Math.floor((oz - I.z0) / C);
    const stepI = dir.x > 0 ? 1 : -1, stepJ = dir.z > 0 ? 1 : -1;
    const nextX = I.x0 + (ci + (stepI > 0 ? 1 : 0)) * C, nextZ = I.z0 + (cj + (stepJ > 0 ? 1 : 0)) * C;
    let tMaxX = dir.x !== 0 ? (nextX - ox) * ix : Infinity, tMaxZ = dir.z !== 0 ? (nextZ - oz) * iz : Infinity;
    const tDX = dir.x !== 0 ? Math.abs(C * ix) : Infinity, tDZ = dir.z !== 0 ? Math.abs(C * iz) : Infinity;
    let tEnter = 0;
    for (let guard = 0; guard < 4096; guard++) {
      if (ci >= 0 && cj >= 0 && ci < I.nx && cj < I.nz) for (const b of I.cells[cj * I.nx + ci]) test(b);
      else if ((ci < 0 && stepI < 0) || (ci >= I.nx && stepI > 0) || (cj < 0 && stepJ < 0) || (cj >= I.nz && stepJ > 0)) break;
      if (tEnter > bestT || tEnter > maxDist) break;
      if (tMaxX < tMaxZ) { tEnter = tMaxX; tMaxX += tDX; ci += stepI; } else { tEnter = tMaxZ; tMaxZ += tDZ; cj += stepJ; }
      if (tEnter > bestT || tEnter > maxDist) break;
    }
    if (!best) return null;
    const point = new THREE.Vector3(ox + dir.x * bestT, oy + dir.y * bestT, oz + dir.z * bestT);
    return { t: bestT, point, normal: boxNormal(best, point), box: best };
  }

  // Does an AABB (min/max) overlap any world box?
  overlaps(min, max, eps = 0) {
    let hit = null;
    this._visit(min.x, min.z, max.x, max.z, (b) => {
      if (min.x < b.max.x - eps && max.x > b.min.x + eps &&
          min.y < b.max.y - eps && max.y > b.min.y + eps &&
          min.z < b.max.z - eps && max.z > b.min.z + eps) { hit = b; return true; }
      return false;
    });
    return hit;
  }

  // All boxes overlapping AABB.
  query(min, max) {
    const out = [];
    this._visit(min.x, min.z, max.x, max.z, (b) => {
      if (min.x < b.max.x && max.x > b.min.x && min.y < b.max.y && max.y > b.min.y && min.z < b.max.z && max.z > b.min.z) out.push(b);
      return false;
    });
    return out;
  }

  lineOfSight(a, b) {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    if (len < 1e-4) return true;
    d.divideScalar(len);
    const h = this.raycast(a, d, len - 0.05, true);
    return !h;
  }
}

function boxNormal(b, p) {
  const e = 1e-3;
  if (Math.abs(p.x - b.min.x) < e) return new THREE.Vector3(-1, 0, 0);
  if (Math.abs(p.x - b.max.x) < e) return new THREE.Vector3(1, 0, 0);
  if (Math.abs(p.y - b.min.y) < e) return new THREE.Vector3(0, -1, 0);
  if (Math.abs(p.y - b.max.y) < e) return new THREE.Vector3(0, 1, 0);
  if (Math.abs(p.z - b.min.z) < e) return new THREE.Vector3(0, 0, -1);
  return new THREE.Vector3(0, 0, 1);
}

// Ray vs AABB helper for hitboxes; returns t or -1.
export function rayAABB(o, d, min, max, maxT) {
  let t1 = (min.x - o.x) / d.x, t2 = (max.x - o.x) / d.x;
  let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
  t1 = (min.y - o.y) / d.y; t2 = (max.y - o.y) / d.y;
  tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  t1 = (min.z - o.z) / d.z; t2 = (max.z - o.z) / d.z;
  tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  if (tmax >= Math.max(tmin, 0) && tmin <= maxT) return Math.max(tmin, 0);
  return -1;
}
