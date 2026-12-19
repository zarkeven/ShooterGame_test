// Custom levels made in the level editor: data format, (de)serialisation, local storage and building a level into
// the game world.
//
// A level is a heightfield (1 m cells, the same Terrain the built-in maps use) plus a list of objects: basic shapes
// (box, ramp, stairs, pillar; boxes and stairs can be drawn by a building model), the map-kit cover the built-in maps
// use (crate, sandbags, barrier, container, car), buildings (map_kit.js `house`, drawn by any model in buildings.js
// MODELS), nature (boulder, tree in four styles, bush, water), props (barrel, lamp post, hanging lamp, sign) and
// gameplay markers (team spawns, target dummies), plus the player's own imported .obj / .fbx models (usermodels.js).
//
// In memory:   { v, name, w, d, env, h: Float32Array(w*d), kind: Uint8Array(w*d), objects: [...], bg, grass, models }
// bg (optional, null on older levels): background scenery around the playable area, see BACKGROUND below.
// grass ([] on older levels): tufts painted with the editor's foliage brush, see GRASS below.
// models ({} on older levels): id -> imported model (usermodels.js) for the level's 'model' objects, or null while a
//   saved level's model hasn't been fetched from IndexedDB yet (LevelStore.open does that). Serialised in full (only the
//   ones in use) for files and LAN; LevelStore keeps just {name, ref: 1} in localStorage.
// Serialised:  the same, with h stored as base64 Int16 decimetres, kind as base64 bytes and grass as base64 Int16
//              triples, so it fits in
//              localStorage, a .json file or the LAN welcome message.
//
// Every object has x, y (bottom), z and rot (quarter turns, 0 up to 4, in 1 degree steps: 0.5 = 45 degrees). Shapes keep their size in local terms:
// w = across, d = along their facing, h = height. Facing for rot r is (-sin, -cos)(r * 90°), the same convention as
// player yaw, so rot 0 faces -z. Ramps and stairs rise towards their facing.
import * as THREE from './three.js';
import { Terrain, boulder, tree, bush, lamp } from './terrain.js';
import { makeSign, buildSoldier } from './models.js';
import { SURFACES } from './world.js';
import { MODELS, surfaceColor } from './buildings.js';
import { kit, water } from './map_kit.js';
import { CAR_MODELS } from './vehicles.js';
import { sanitizeModel, modelId, registerModel, getModel, modelGroup, modelColliders, turnRect, modelTris, MODEL_ID_RE, MODEL_LIMITS, ModelStore } from './usermodels.js';

export const LEVEL_VERSION = 1;
// ------------------------------------------------------------------ BACKGROUND
// A heightfield (BG_CELL m cells, twice the playable ground's CELL; saves before build 46 had 4 m cells and are
// resampled on load, see BG_OLD_CELL) reaching mx / mz metres out from each side of the playable area (by default
// as far again as the level is wide / deep, so the whole thing is 3 x 3 = 9 times the playable area). It is scenery:
// drawn smooth (no terraces, no cliffs), no collision, and players stay inside the playable area's edge walls. Cells
// fully inside the playable area are not drawn; both terrains drop a rock skirt at the seam so it never shows a gap.
// { mx, mz, h: Float32Array(nx*nz), kind: Uint8Array(nx*nz) }, grid from bgGrid(L).
export const BG_CELL = 1, BG_OLD_CELL = 4, BG_H_MIN = -20, BG_H_MAX = 120, BG_STYLES = ['flat', 'hills', 'mountains'];
export const H_MIN = -6, H_MAX = 30;
// Playable terrain: CELL m cells (0.5 m: finer slopes and paint), L.h / L.kind are gridOf(L).nx * nz, row by row from
// the -x, -z corner. Saves record it as c; saves without it had 1 m cells and are upsampled on load (each old cell
// becomes four identical ones, so an old level collides exactly as before).
export const CELL = 0.5, OLD_CELL = 1;
// The ground is smooth (terrain.js smoothGround): drawn with no terraces or cliffs, colliding per cell at the drawn
// height in its middle, on GROUND_Q m steps.
export const GROUND_Q = 0.2;
export const gridOf = (L) => ({ nx: Math.round(L.w / CELL), nz: Math.round(L.d / CELL) });
// the cell index under world x, z (-1 outside the playable area)
export function cellAt(L, x, z) {
  const { nx, nz } = gridOf(L), i = Math.floor((x + L.w / 2) / CELL), j = Math.floor((z + L.d / 2) / CELL);
  return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i;
}
export const SIZE_MIN = 24, SIZE_MAX = 384;
export const MAX_OBJECTS = 4000;
const MAX_LAMPS = 24;

// Sky, fog, sun and (optionally) lighting and cliff colour. The last three are the built-in maps' looks (Docks,
// Frost, Ruins).
export const ENVS = {
  day: { label: 'Clear day', sky: 0xb9cfe0, fog: [0xd6cdb8, 60, 230], sun: [-40, 85, 30] },
  overcast: { label: 'Overcast', sky: 0x9aa4ad, fog: [0xa2a8ad, 35, 170], sun: [20, 90, 10] },
  dusk: { label: 'Dusk', sky: 0xd9a27c, fog: [0xc99c80, 50, 210], sun: [-80, 28, 20] },
  night: { label: 'Night', sky: 0x0e1626, fog: [0x101a2a, 30, 140], sun: [-30, 60, -40], light: { hemi: 0.55, sun: 0.6, sky: 0x5a6a92, ground: 0x1c1c26, sunColor: 0xa8bcff } },
  snow: { label: 'Snow', sky: 0xcfdbe6, fog: [0xdbe4ec, 40, 190], sun: [-50, 40, 30], light: { hemi: 1.45, sun: 2.0, sky: 0xe4eef8, ground: 0x8a96a2, sunColor: 0xfff2e2 }, wallColor: [0x8e, 0x95, 0x9b] },
  jungle: { label: 'Jungle', sky: 0x9fb99a, fog: [0x93ad8f, 30, 150], sun: [-40, 70, 30], light: { hemi: 1.3, sun: 2.1, sky: 0xd8ecd0, ground: 0x2f3b24, sunColor: 0xfff4d6 }, wallColor: [0x7d, 0x80, 0x6e] },
};

// terrain paint, in terrain.js KIND order (the stored byte is the index)
export const KINDS = ['dirt', 'sand', 'grass', 'rock', 'gravel', 'snow', 'jungle', 'mud', 'ice'];
export const SURFACE_NAMES = Object.keys(SURFACES);
export const MODEL_NAMES = Object.keys(MODELS);
export const TREE_STYLES = ['birch', 'pine', 'snowpine', 'jungle'];
export const WATER_TINTS = { sea: 0x23465a, swamp: 0x2f4a3a, murky: 0x3a3f33 };

// Editable fields per object type (beyond x/y/z/rot), with limits. ints: whole numbers. choice: a value from a list.
// flags: 0/1. doors: a subset of 'fblr' (front, back, left, right of the building as it faces). surfaceAuto: surface ''
// is allowed and means the building model's own colour.
const LOOKS = ['', ...MODEL_NAMES];        // '' = plain grid-textured surface
export const OBJ_TYPES = {
  box: { label: 'Box', fields: { w: [0.1, 64], h: [0.05, 40], d: [0.1, 64] }, surface: true, choice: { model: LOOKS } },
  ramp: { label: 'Ramp', fields: { w: [0.5, 32], h: [0.1, 16], d: [0.5, 48] }, surface: true },
  stairs: { label: 'Stairs', fields: { w: [0.5, 32], h: [0.2, 16], d: [0.5, 48] }, surface: true, choice: { model: LOOKS } },
  pillar: { label: 'Pillar', fields: { w: [0.2, 16], h: [0.2, 40] }, surface: true },
  barrel: { label: 'Barrel', fields: {} },
  crate: { label: 'Crates', fields: { w: [0.5, 2.4], stack: [1, 5] }, ints: ['stack'] },
  sandbags: { label: 'Sandbags', fields: { w: [1, 12] } },
  barrier: { label: 'Concrete barrier', fields: { w: [1, 12] } },
  container: { label: 'Shipping container', fields: {}, surface: true },
  car: { label: 'Car', fields: {}, surface: true, choice: { model: ['auto', ...CAR_MODELS] } },
  tank: { label: 'Tank', fields: {}, surface: true },
  house: { label: 'Building', fields: { w: [6, 48], d: [6, 48], floors: [1, 10] }, ints: ['floors'], surface: true, surfaceAuto: true, choice: { model: MODEL_NAMES }, flags: ['roof'], doors: true, design: true },
  boulder: { label: 'Boulder', fields: { w: [0.4, 16], h: [0.3, 12], d: [0.4, 16] } },
  tree: { label: 'Tree', fields: { h: [2, 20] }, choice: { style: TREE_STYLES } },
  bush: { label: 'Bush', fields: { w: [0.3, 4] } },
  water: { label: 'Water', fields: { w: [1, 384], d: [1, 384] }, choice: { tint: Object.keys(WATER_TINTS) } },
  lamp: { label: 'Lamp post', fields: { h: [1, 8] } },
  hlamp: { label: 'Hanging lamp', fields: { h: [0.3, 12] } },
  sign: { label: 'Sign', fields: { h: [0.2, 3] }, text: true },
  spawn: { label: 'Spawn', fields: {}, team: true },
  dummy: { label: 'Target dummy', fields: {} },
  iwall: { label: 'Invisible wall', fields: { w: [0.1, 384], h: [0.5, 80], d: [0.1, 384] }, flags: ['solid'] },
  // an imported model (o.model = its id in L.models); collide: 'shape' (its surfaces), 'box' (its bounds), 'none' or
  // 'trunk' (a thin post at its foot: library trees painted with the foliage brush)
  model: { label: 'Model', fields: { scale: [0.02, 50] }, choice: { collide: ['shape', 'box', 'none', 'trunk'] } },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// rot in quarter turns, wrapped into [0, 4) and kept to whole degrees
export function normRot(v) {
  v = Number.isFinite(+v) ? +v : 0;
  v = Math.round((((v % 4) + 4) % 4) * 90) / 90;
  return v >= 4 ? 0 : v;
}
// the nearest quarter turn (0..3), and what is left of rot past it in radians (-45..45 degrees)
export const quarterOf = (o) => Math.round(+o.rot || 0) & 3;
const restOf = (o) => ((+o.rot || 0) - Math.round(+o.rot || 0)) * Math.PI / 2;
const num = (v, a, b, def) => (Number.isFinite(+v) ? clamp(+v, a, b) : def);

// ------------------------------------------------------------------ creation
export function newLevel(w = 192, d = 192, opts = {}) {
  w = Math.round(clamp(w, SIZE_MIN, SIZE_MAX)); d = Math.round(clamp(d, SIZE_MIN, SIZE_MAX));
  const nx = Math.round(w / CELL), nz = Math.round(d / CELL);
  const L = { v: LEVEL_VERSION, name: opts.name || 'Untitled level', w, d, env: opts.env || 'day', h: new Float32Array(nx * nz), kind: new Uint8Array(nx * nz), objects: [] };
  L.bg = null; L.grass = []; L.models = {};
  if (opts.hills) {
    // noise sampled per metre (x, z from the corner), the same hills whatever the cell size
    const seed = (opts.seed ?? Math.floor(Math.random() * 1000)) | 0;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = (i + 0.5) * CELL - 0.5, z = (j + 0.5) * CELL - 0.5;
      const n = fbmLocal(x * 0.045, z * 0.045, seed, 4);
      L.h[k] = Math.max(0, (n - 0.45) * 9);
      L.kind[k] = fbmLocal(x * 0.09, z * 0.09, seed + 5, 2) > 0.55 ? 2 : 0;
    }
  }
  // a spawn for each team at opposite ends
  const ex = w / 2 - 5;
  L.objects.push({ type: 'spawn', team: 0, x: -ex, y: heightAt(L, -ex, 0), z: 0, rot: 3 });
  L.objects.push({ type: 'spawn', team: 1, x: ex, y: heightAt(L, ex, 0), z: 0, rot: 1 });
  if (opts.background) makeBackground(L, opts.background);
  return L;
}

// small value-noise fbm (kept local so this module has no hidden coupling to the Kestrel noise seeds)
function h2(i, j, s) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function vn(x, z, s) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = h2(i, j, s), b = h2(i + 1, j, s), c = h2(i, j + 1, s), e = h2(i + 1, j + 1, s);
  return (a + (b - a) * u) * (1 - v) + (c + (e - c) * u) * v;
}
function fbmLocal(x, z, s, oct) {
  let t = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { t += amp * vn(x * f, z * f, s + o * 31); norm += amp; amp *= 0.5; f *= 2; }
  return t / norm;
}

export function bgGrid(L, mx = L.bg.mx, mz = L.bg.mz, cell = BG_CELL) {
  const x0 = -L.w / 2 - mx, z0 = -L.d / 2 - mz;
  return { x0, z0, nx: Math.ceil((L.w + 2 * mx) / cell), nz: Math.ceil((L.d + 2 * mz) / cell) };
}
// an old save's coarse background (cell m cells, values per cell) resampled onto the 1 m grid: heights smoothly
// (bilinear between cell centres, as the old smooth mesh drew them), ground types from the nearest cell
function resampleBg(L, mx, mz, cell, h, kind) {
  const O = bgGrid(L, mx, mz, cell), G = bgGrid(L, mx, mz), n = G.nx * G.nz;
  const out = { mx, mz, h: new Float32Array(n), kind: new Uint8Array(n) };
  for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
    const x = G.x0 + (i + 0.5) * BG_CELL, z = G.z0 + (j + 0.5) * BG_CELL;
    const fx = clamp((x - O.x0) / cell - 0.5, 0, O.nx - 1), fz = clamp((z - O.z0) / cell - 0.5, 0, O.nz - 1);
    const a = Math.min(Math.floor(fx), O.nx - 2), b = Math.min(Math.floor(fz), O.nz - 2), u = fx - a, v = fz - b;
    const H = (p, q) => h[clamp(b + q, 0, O.nz - 1) * O.nx + clamp(a + p, 0, O.nx - 1)];
    const k = j * G.nx + i;
    out.h[k] = (H(0, 0) * (1 - u) + H(1, 0) * u) * (1 - v) + (H(0, 1) * (1 - u) + H(1, 1) * u) * v;
    out.kind[k] = kind[clamp(Math.round(fz), 0, O.nz - 1) * O.nx + clamp(Math.round(fx), 0, O.nx - 1)];
  }
  return out;
}
// is background cell (i, j) entirely inside the playable area (so not drawn)?
export function bgHole(L, G, i, j) {
  const ax = G.x0 + i * BG_CELL, az = G.z0 + j * BG_CELL;
  return ax >= -L.w / 2 - 1e-6 && ax + BG_CELL <= L.w / 2 + 1e-6 && az >= -L.d / 2 - 1e-6 && az + BG_CELL <= L.d / 2 + 1e-6;
}

// Fills L.bg: style 'flat', 'hills' or 'mountains' (or null to remove it). Near the playable area it starts at the
// height and ground type of the level's edge, so the two meet; further out it rises into the chosen landscape.
export function makeBackground(L, style = 'mountains', seed = 11) {
  if (!style || !BG_STYLES.includes(style)) { L.bg = null; return; }
  const mx = Math.ceil(L.w / BG_CELL) * BG_CELL, mz = Math.ceil(L.d / BG_CELL) * BG_CELL;
  const G = bgGrid(L, mx, mz), n = G.nx * G.nz;
  const bg = { mx, mz, h: new Float32Array(n), kind: new Uint8Array(n) };
  const hw = L.w / 2 - 0.5, hd = L.d / 2 - 0.5, reach = Math.max(mx, mz);
  for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
    const k = j * G.nx + i, x = G.x0 + (i + 0.5) * BG_CELL, z = G.z0 + (j + 0.5) * BG_CELL;
    const ex = clamp(x, -hw, hw), ez = clamp(z, -hd, hd), dist = Math.hypot(x - ex, z - ez);
    const edgeK = cellAt(L, ex, ez);
    const edgeH = L.h[edgeK] ?? 0, edgeKind = L.kind[edgeK] ?? 0;
    const n1 = fbmLocal(x * 0.012, z * 0.012, seed, 4), n2 = fbmLocal(x * 0.035, z * 0.035, seed + 9, 3);
    const far = Math.min(1, dist / reach);
    let target = 0;
    if (style === 'hills') target = (n1 - 0.35) * 22 + (n2 - 0.5) * 4;
    if (style === 'mountains') target = (n1 - 0.3) * 18 + Math.pow(far, 1.3) * (45 + n2 * 55) * (0.55 + n1 * 0.7);
    const t = dist < 6 ? 0 : Math.min(1, (dist - 6) / 40), blend = t * t * (3 - 2 * t);
    bg.h[k] = clamp(edgeH + (target - edgeH) * blend, BG_H_MIN, BG_H_MAX);
    const hk = bg.h[k];
    bg.kind[k] = dist < 14 ? edgeKind : hk > 60 && style === 'mountains' ? 5 : hk > 26 ? 3 : n2 > 0.55 ? 2 : n2 < 0.3 ? 4 : 0;
  }
  L.bg = bg;
}

// The background as a Terrain (for drawing). Cells straddling the playable area's edge (levels whose size isn't a
// multiple of BG_CELL) are kept below the playable ground there, so they never poke through it.
export function backgroundTerrain(L) {
  const G = bgGrid(L);
  const T = new Terrain(G.x0, G.z0, G.x0 + G.nx * BG_CELL, G.z0 + G.nz * BG_CELL, BG_CELL, BG_H_MIN - 10);
  T.h.set(L.bg.h); T.kind.set(L.bg.kind);
  const env = ENVS[L.env] || ENVS.day;
  if (env.wallColor) T.wallColor = env.wallColor;
  for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) {
    if (bgHole(L, G, i, j)) continue;
    const ax = G.x0 + i * BG_CELL, az = G.z0 + j * BG_CELL;
    if (ax + BG_CELL <= -L.w / 2 || ax >= L.w / 2 || az + BG_CELL <= -L.d / 2 || az >= L.d / 2) continue;
    let lo = Infinity;
    for (let z = Math.max(az, -L.d / 2); z < Math.min(az + BG_CELL, L.d / 2) - 1e-6; z += CELL) for (let x = Math.max(ax, -L.w / 2); x < Math.min(ax + BG_CELL, L.w / 2) - 1e-6; x += CELL) lo = Math.min(lo, heightAt(L, x + 0.01, z + 0.01));
    if (lo < Infinity) T.h[j * G.nx + i] = Math.min(T.h[j * G.nx + i], lo - 0.3);
  }
  T.skip = (i, j) => bgHole(L, G, i, j);
  return T;
}
export const BG_MESH = { smooth: Infinity, skirt: true };

// Terrain height near world x, z, close to what the game collides with (the cell's height on GROUND_Q steps).
export function heightAt(L, x, z) {
  const k = cellAt(L, x, z);
  return k < 0 ? 0 : Math.round(L.h[k] / GROUND_Q) * GROUND_Q;
}

export function cloneLevel(L) {
  return { ...L, h: new Float32Array(L.h), kind: new Uint8Array(L.kind), objects: L.objects.map(({ _view, ...o }) => o), bg: cloneBg(L.bg), grass: (L.grass || []).map((g) => ({ ...g })), models: { ...(L.models || {}) } };
}

export const cloneBg = (bg) => (bg ? { mx: bg.mx, mz: bg.mz, h: new Float32Array(bg.h), kind: new Uint8Array(bg.kind) } : null);

// ------------------------------------------------------------------ GRASS
// Grass tufts painted with the editor's foliage brush: L.grass = [{x, z, s, t}] (s = size, t = GRASS_TINTS index).
// They have no height of their own: a tuft stands on the drawn ground wherever it is, so it follows sculpting.
// Decoration only (no collision, casts no shadow), all drawn as ONE InstancedMesh (grassMesh).
export const GRASS_TINTS = ['dry', 'green', 'lush', 'frost'];
const GRASS_COLORS = [0xaaa25a, 0x7f9e48, 0x55933b, 0xd6ddd2];
export const MAX_GRASS = 20000, GRASS_S_MIN = 0.3, GRASS_S_MAX = 1.5;
// the tint that suits a ground kind (KINDS order)
export const GRASS_TINT_OF_KIND = [0, 0, 0, 0, 0, 3, 2, 1, 3];
// the playable area plus the background ring: where scenery may stand
const sceneryBounds = (L) => [L.w / 2 + (L.bg ? L.bg.mx : 0), L.d / 2 + (L.bg ? L.bg.mz : 0)];
const hash01 = (x, z, s = 1) => { const v = Math.sin(x * 12.9898 + z * 78.233 + s * 37.719) * 43758.5453; return v - Math.floor(v); };

let _grassGeo = null, _grassMat = null;
function grassGeometry() {
  if (_grassGeo) return _grassGeo;
  // nine blades fanned round the centre, each a thin triangle leaning outwards, dark at the root and light at the tip;
  // normals point up so a tuft is lit like the ground it stands on
  const pos = [], col = [], nrm = [];
  for (let b = 0; b < 9; b++) {
    const a = (b / 9) * Math.PI * 2 + (b % 2) * 0.5, r = b === 0 ? 0.02 : 0.08 + (b % 3) * 0.07;
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    const h = 0.4 + ((b * 37) % 5) * 0.06, lean = 0.1 + (b % 2) * 0.12, wd = 0.06;
    const px = -Math.sin(a) * wd, pz = Math.cos(a) * wd;
    const A = [cx - px, 0, cz - pz], B = [cx + px, 0, cz + pz], T = [cx + Math.cos(a) * lean, h, cz + Math.sin(a) * lean];
    pos.push(...A, ...B, ...T, ...B, ...A, ...T);          // both windings (a DoubleSide back face would be lit as facing down)
    for (let v = 0; v < 2; v++) col.push(0.62, 0.62, 0.62, 0.62, 0.62, 0.62, 1.1, 1.1, 1.1);
    for (let v = 0; v < 6; v++) nrm.push(0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return (_grassGeo = g);
}
const grassMaterial = () => (_grassMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));

// One InstancedMesh with every tuft of L.grass standing on groundY(x, z) (null when there's no grass). The
// geometry and material are shared: dispose() the mesh, never its geometry.
export function grassMesh(L, groundY) {
  const list = L.grass || [];
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(grassGeometry(), grassMaterial(), list.length);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  const UP = new THREE.Vector3(0, 1, 0);
  list.forEach((g, i) => {
    q.setFromAxisAngle(UP, hash01(g.x, g.z) * Math.PI * 2);
    sc.set(g.s, g.s * (0.75 + 0.5 * hash01(g.z, g.x, 2)), g.s);
    M.compose(p.set(g.x, (groundY(g.x, g.z) ?? 0) - 0.04, g.z), q, sc);
    m.setMatrixAt(i, M);
    m.setColorAt(i, c.set(GRASS_COLORS[g.t] ?? GRASS_COLORS[0]).multiplyScalar(0.8 + 0.35 * hash01(g.x, g.z, 3)));
  });
  m.frustumCulled = false;
  m.castShadow = false; m.receiveShadow = true;
  m.userData.grass = true;
  return m;
}

// x, z in decimetres and (t << 8 | size in cm), three Int16 per tuft
function encodeGrass(list) {
  const a = new Int16Array(list.length * 3);
  list.forEach((g, i) => { a[i * 3] = Math.round(g.x * 10); a[i * 3 + 1] = Math.round(g.z * 10); a[i * 3 + 2] = (g.t << 8) | Math.round(g.s * 100); });
  return toB64(new Uint8Array(a.buffer));
}
function decodeGrass(str, L) {
  const bytes = fromB64(str), n = Math.min(MAX_GRASS, Math.floor(bytes.length / 6));
  const a = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + n * 6));
  const [hw, hd] = sceneryBounds(L), out = [];
  for (let i = 0; i < n; i++) {
    const x = a[i * 3] / 10, z = a[i * 3 + 1] / 10, t = a[i * 3 + 2] >> 8, s = (a[i * 3 + 2] & 255) / 100;
    if (Math.abs(x) > hw || Math.abs(z) > hd || !(t >= 0 && t < GRASS_TINTS.length) || s < GRASS_S_MIN - 0.01 || s > GRASS_S_MAX + 0.01) continue;
    out.push({ x, z, s, t });
  }
  return out;
}

// Trees are a group of ~9 meshes each (library models one or two): merge every mesh in `roots` (direct children of
// `parent`) into one mesh per material, so a painted forest costs a handful of draw calls. Collision boxes are separate
// and untouched. Keeps position, normal, uv and colour (read through the attribute, so packed model data works).
const MERGE_ATTRS = [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]];
const MERGE_MODEL_TRIS = 5000;                   // models up to this size are merged too (trees, bushes, props)
export function mergeStatic(parent, roots) {
  if (roots.length < 2) return;
  const byMat = new Map();
  for (const r of roots) {
    r.traverse((c) => {
      if (!c.isMesh) return;
      const M = new THREE.Matrix4();
      for (let n = c; n && n !== parent; n = n.parent) { n.updateMatrix(); M.premultiply(n.matrix); }
      const g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
      // packed (normalised integer) attributes to floats first, or the transform would be rounded back into them
      for (const [name] of MERGE_ATTRS) {
        const a = g.attributes[name];
        if (!a || a.array instanceof Float32Array) continue;
        const f = new Float32Array(a.count * a.itemSize);
        for (let v = 0; v < a.count; v++) for (let e = 0; e < a.itemSize; e++) f[v * a.itemSize + e] = a.getComponent(v, e);
        g.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
      }
      g.applyMatrix4(M);
      if (!byMat.has(c.material)) byMat.set(c.material, []);
      byMat.get(c.material).push(g);
      if (!c.userData.shared) c.geometry.dispose();          // (model meshes share their geometry: leave it)
    });
    parent.remove(r);
  }
  for (const [mat, geos] of byMat) {
    const total = geos.reduce((n, g) => n + g.attributes.position.count, 0);
    const geo = new THREE.BufferGeometry();
    for (const [name, size] of MERGE_ATTRS) {
      if (!geos.every((g) => g.attributes[name])) continue;
      const arr = new Float32Array(total * size);
      let o = 0;
      for (const g of geos) { arr.set(g.attributes[name].array, o * size); o += g.attributes.position.count; }
      geo.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    for (const g of geos) g.dispose();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
  }
}

// ------------------------------------------------------------------ (de)serialisation
function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(str) {
  const s = atob(str), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// opts.refs: models by name only (LevelStore: the models themselves are in IndexedDB)
export function serializeLevel(L, opts = {}) {
  const dm = new Int16Array(L.h.length);
  for (let k = 0; k < L.h.length; k++) dm[k] = Math.round(L.h[k] * 10);
  return {
    v: LEVEL_VERSION, name: L.name, w: L.w, d: L.d, c: CELL, env: L.env,
    h: toB64(new Uint8Array(dm.buffer)), kind: toB64(L.kind),
    bg: L.bg ? (() => { const b = new Int16Array(L.bg.h.length); for (let k = 0; k < b.length; k++) b[k] = Math.round(L.bg.h[k] * 10); return { mx: L.bg.mx, mz: L.bg.mz, c: BG_CELL, h: toB64(new Uint8Array(b.buffer)), kind: toB64(L.bg.kind) }; })() : undefined,
    grass: L.grass?.length ? encodeGrass(L.grass) : undefined,
    models: usedModels(L, opts.refs),
    objects: L.objects.map((o) => {
      const c = {};
      for (const [key, val] of Object.entries(o)) {
        if (key[0] === '_') continue;                       // editor-only state (the object's view)
        c[key] = typeof val === 'number' ? Math.round(val * 1000) / 1000 : val;
      }
      return c;
    }),
  };
}

// the models the level's objects use (in full, or {name, ref: 1}), or undefined if none
function usedModels(L, refs) {
  const out = {};
  for (const o of L.objects) {
    if (o.type !== 'model' || out[o.model] || !L.models || !(o.model in L.models)) continue;
    const m = L.models[o.model];
    // (a model that couldn't be fetched keeps its reference in a saved level, in case it turns up again)
    if (refs) out[o.model] = { name: m?.name || L.refNames?.[o.model] || 'Model', ref: 1 };
    else if (m) out[o.model] = m;
  }
  return Object.keys(out).length ? out : undefined;
}

// Turns serialised (possibly untrusted: a file or a LAN host) data into a clean in-memory level. Throws on garbage.
export function deserializeLevel(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Not a level file');
  const w = Math.round(+raw.w), d = Math.round(+raw.d);
  if (!(w >= SIZE_MIN && w <= SIZE_MAX && d >= SIZE_MIN && d <= SIZE_MAX)) throw new Error('Level size is out of range');
  // c: the cell size the terrain was saved with (missing = an old save's 1 m cells, upsampled to CELL)
  const cell = raw.c === CELL ? CELL : OLD_CELL, up = Math.round(cell / CELL);
  const sx = Math.round(w / cell), sz = Math.round(d / cell), n = sx * sz;
  const L = { v: LEVEL_VERSION, name: String(raw.name || 'Untitled level').slice(0, 40), w, d, env: ENVS[raw.env] ? raw.env : 'day', h: null, kind: null, objects: [] };
  const sh = new Float32Array(n), sk = new Uint8Array(n);
  if (typeof raw.h === 'string') {
    const bytes = fromB64(raw.h);
    if (bytes.length !== n * 2) throw new Error('Terrain data is the wrong size');
    const dm = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + n * 2));
    for (let k = 0; k < n; k++) sh[k] = clamp(dm[k] / 10, H_MIN, H_MAX);
  }
  if (typeof raw.kind === 'string') {
    const bytes = fromB64(raw.kind);
    if (bytes.length !== n) throw new Error('Terrain paint data is the wrong size');
    for (let k = 0; k < n; k++) sk[k] = bytes[k] < KINDS.length ? bytes[k] : 0;
  }
  if (up === 1) { L.h = sh; L.kind = sk; } else {
    const nx = sx * up, nz = sz * up;
    L.h = new Float32Array(nx * nz); L.kind = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const s = Math.floor(j / up) * sx + Math.floor(i / up), k = j * nx + i;
      L.h[k] = sh[s]; L.kind[k] = sk[s];
    }
  }
  L.bg = null;
  if (raw.bg && typeof raw.bg === 'object' && typeof raw.bg.h === 'string' && typeof raw.bg.kind === 'string') {
    const mx = Math.round(+raw.bg.mx), mz = Math.round(+raw.bg.mz);
    if (!(mx >= 0 && mx <= 2 * SIZE_MAX && mz >= 0 && mz <= 2 * SIZE_MAX)) throw new Error('Background size is out of range');
    // c: cell size the data was saved with (missing = an old save's 4 m cells, resampled to 1 m)
    const cell = raw.bg.c === BG_CELL ? BG_CELL : BG_OLD_CELL;
    const G = bgGrid(L, mx, mz, cell), m = G.nx * G.nz;
    const hb = fromB64(raw.bg.h), kb = fromB64(raw.bg.kind);
    if (hb.length !== m * 2 || kb.length !== m) throw new Error('Background data is the wrong size');
    const dm = new Int16Array(hb.buffer.slice(hb.byteOffset, hb.byteOffset + m * 2));
    const bg = { mx, mz, h: new Float32Array(m), kind: new Uint8Array(m) };
    for (let k = 0; k < m; k++) { bg.h[k] = clamp(dm[k] / 10, BG_H_MIN, BG_H_MAX); bg.kind[k] = kb[k] < KINDS.length ? kb[k] : 0; }
    L.bg = cell === BG_CELL ? bg : resampleBg(L, mx, mz, cell, bg.h, bg.kind);
  }
  // models: each checked and re-hashed (its id is what its content hashes to, whatever the file called it)
  L.models = {};
  const remap = new Map();
  let tris = 0;
  if (raw.models && typeof raw.models === 'object' && !Array.isArray(raw.models)) {
    for (const [key, m] of Object.entries(raw.models).slice(0, 64)) {
      if (!MODEL_ID_RE.test(key) || !m || typeof m !== 'object') continue;
      if (m.ref) {                          // fetched by LevelStore.open
        L.models[key] = getModel(key); remap.set(key, key);
        (L.refNames ||= {})[key] = String(m.name || 'Model').slice(0, 40);
        continue;
      }
      let clean;
      try { clean = sanitizeModel(m); } catch (_) { continue; }
      if ((tris += modelTris(clean)) > MODEL_LIMITS.levelTris) break;
      const id = modelId(clean);
      L.models[id] = registerModel(id, clean);
      remap.set(key, id);
    }
  }
  const list = Array.isArray(raw.objects) ? raw.objects.slice(0, MAX_OBJECTS) : [];
  for (const o of list) {
    const c = sanitizeObject(o, L);
    if (!c) continue;
    if (c.type === 'model') { if (!remap.has(c.model)) continue; c.model = remap.get(c.model); }
    L.objects.push(c);
  }
  L.grass = typeof raw.grass === 'string' ? decodeGrass(raw.grass, L) : [];
  return L;
}

export function sanitizeObject(o, L) {
  if (!o || typeof o !== 'object') return null;
  const T = OBJ_TYPES[o.type];
  if (!T) return null;
  // scenery may stand out in the background; spawns and dummies stay in the playable area
  const inPlay = o.type === 'spawn' || o.type === 'dummy' || !L.bg;
  const hw = L.w / 2 + (inPlay ? 2 : L.bg.mx), hd = L.d / 2 + (inPlay ? 2 : L.bg.mz);
  const c = { type: o.type, x: num(o.x, -hw, hw, 0), y: num(o.y, (L.bg ? BG_H_MIN : H_MIN) - 2, (L.bg ? BG_H_MAX : H_MAX) + 40, 0), z: num(o.z, -hd, hd, 0), rot: normRot(o.rot) };
  const def = defaultsFor(o.type);
  for (const [key, [a, b]] of Object.entries(T.fields)) {
    c[key] = num(o[key], a, b, def[key] ?? a);
    if (T.ints?.includes(key)) c[key] = Math.round(c[key]);
  }
  if (T.surface) c.surface = SURFACES[o.surface] || (T.surfaceAuto && o.surface === '') ? o.surface : (def.surface ?? 'concrete');
  for (const [key, list] of Object.entries(T.choice || {})) c[key] = list.includes(o[key]) ? o[key] : (def[key] ?? list[0]);
  for (const key of T.flags || []) c[key] = (o[key] ?? def[key]) ? 1 : 0;
  if (T.doors) c.doors = [...'fblr'].filter((ch) => String(o.doors ?? def.doors).includes(ch)).join('');
  // a custom layout (building designer) decides the doors: a side has one if any ground-floor opening reaches the floor
  if (T.design && o.design) {
    c.design = sanitizeDesign(o.design);
    if (c.design) c.doors = [...'fblr'].filter((ch) => c.design.s[ch][0].some((q) => q.b < 0.05)).join('');
  }
  if (T.team) c.team = o.team === 1 || o.team === 2 ? o.team : 0;     // 2 = neutral (spawn: anyone, once the match is live)
  if (T.text) c.text = String(o.text ?? 'SIGN').slice(0, 40);
  if (o.type === 'boulder' || o.type === 'tree' || o.type === 'bush') c.seed = Math.round(num(o.seed, 0, 1e6, 1));
  if (o.type === 'model') {
    if (typeof o.model !== 'string' || !MODEL_ID_RE.test(o.model)) return null;
    c.model = o.model;
  }
  return c;
}

const DEFAULTS = {
  box: { w: 2, h: 1, d: 2, surface: 'concrete', model: '' },
  ramp: { w: 3, h: 2, d: 6, surface: 'concrete' },
  stairs: { w: 2, h: 3, d: 4.5, surface: 'crate', model: '' },
  pillar: { w: 1, h: 4, surface: 'concrete' },
  barrel: {},
  crate: { w: 1.2, stack: 1 },
  sandbags: { w: 2.6 },
  barrier: { w: 3 },
  container: { surface: 'blue' },
  car: { surface: 'red', model: 'auto' },
  tank: { surface: 'green' },
  house: { w: 10, d: 8, floors: 1, surface: '', model: 'townhouse', roof: 0, doors: 'fb' },
  boulder: { w: 2.4, h: 1.6, d: 2.2 },
  tree: { h: 8, style: 'birch' },
  bush: { w: 1 },
  water: { w: 16, d: 16, tint: 'sea' },
  lamp: { h: 3 },
  hlamp: { h: 2.6 },
  sign: { h: 0.6, text: 'SIGN' },
  spawn: { team: 0 },
  dummy: {},
  iwall: { w: 8, h: 6, d: 0.4, solid: 0 },
  model: { scale: 1, collide: 'shape' },
};
export const defaultsFor = (type) => DEFAULTS[type] || {};

// ------------------------------------------------------------------ geometry helpers
// Footprint size in world axes (quarter turns swap across/along).
export function extents(o) {
  const odd = quarterOf(o) & 1;
  if (o.type === 'model') {
    const m = getModel(o.model), s = o.scale ?? 1;
    const w = m ? (m.bb[3] - m.bb[0]) * s : 1, d = m ? (m.bb[5] - m.bb[2]) * s : 1;
    return odd ? [d, w] : [w, d];
  }
  const w = o.w ?? 1, d = o.d ?? o.w ?? 1;
  return odd ? [d, w] : [w, d];
}
const FWD = [[0, -1], [-1, 0], [0, 1], [1, 0]];   // facing per rot
const DIRS = ['-z', '-x', '+z', '+x'];

// project UVs per triangle onto its dominant axis so the grid texture matches world.box (2 m per texture repeat)
function planarUV(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let v = 0; v < p.count; v++) {
    const ax = Math.abs(n.getX(v)), ay = Math.abs(n.getY(v)), az = Math.abs(n.getZ(v));
    let u, w;
    if (ay >= ax && ay >= az) { u = p.getX(v); w = p.getZ(v); } else if (ax >= az) { u = p.getZ(v); w = p.getY(v); } else { u = p.getX(v); w = p.getY(v); }
    uv[v * 2] = u / 2; uv[v * 2 + 1] = w / 2;
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
}

// wedge in local space: across x, rising towards -z (the facing for rot 0)
function wedgeGeometry(w, h, d) {
  const a = w / 2, b = d / 2;
  const P = {
    bl0: [-a, 0, b], br0: [a, 0, b], bl1: [-a, 0, -b], br1: [a, 0, -b],   // bottom (0 = low end, 1 = high end)
    tl1: [-a, h, -b], tr1: [a, h, -b],
  };
  const tris = [
    [P.bl0, P.br0, P.tr1], [P.bl0, P.tr1, P.tl1],          // slope
    [P.bl1, P.tl1, P.tr1], [P.bl1, P.tr1, P.br1],          // tall back face
    [P.bl0, P.tl1, P.bl1], [P.br0, P.br1, P.tr1],          // sides
    [P.bl0, P.bl1, P.br1], [P.bl0, P.br1, P.br0],          // bottom
  ];
  const pos = [];
  for (const t of tris) for (const v of t) pos.push(...v);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  planarUV(geo);
  return geo;
}

function barrel(world, x, y, z) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.95, 12), barrelMat());
  m.position.set(x, y + 0.475, z); m.castShadow = true; m.receiveShadow = true;
  world.group.add(m);
  world.box(x, y, z, 0.6, 0.95, 0.6, 'dark', { invisible: true });
}
let _barrelMat = null;
const barrelMat = () => (_barrelMat ||= new THREE.MeshStandardMaterial({ color: 0x2f5d8a, roughness: 0.7 }));

// ------------------------------------------------------------------ placing objects
// Adds one object's meshes and collision to `world`. `opts.editor` also draws the editor-only markers (spawns,
// dummies) that are invisible in the game. Returns the gameplay info the object contributes, if any.
// A level object's id for its building model (decorate seeds its details from it): stable while it stays put.
const bldId = (o) => `lvl:${o.type}:${o.x.toFixed(2)},${o.z.toFixed(2)}`;
// A picked surface colours a building model's walls (most models have their own colour, which the tint replaces).
const tintStyle = (surface) => (surface ? { tint: surfaceColor(surface) } : undefined);
// shapes with a `model` are drawn by that building model (collision unchanged)
function modelled(world, o, fn) {
  if (!o.model) return fn();
  world.beginBuilding({ id: bldId(o), model: o.model, surface: o.surface, style: tintStyle(o.surface), rot: 0 });
  fn();
  world.endBuilding();
}
// Map-kit pieces are written for s = ±1 (a half turn) and alongX (a quarter turn) at ground level 0: map a level
// object's rot and y onto that. fn(k, x, z, alongX) with x, z already in the kit's mirrored coordinates.
function withKit(world, o, fn) {
  const r = quarterOf(o), s = r >= 2 ? -1 : 1;
  world.buildAt(o.y, () => fn(kit(world, s), s * o.x, s * o.z, (r & 1) === 0));
}
const SIDES = ['s', 'w', 'n', 'e'];          // kit wall sides (s = -z, w = -x ...) in quarter-turn order from rot 0's facing
const LOCAL_SIDE = { f: 0, l: 1, b: 2, r: 3 };
const FLIP_SIDE = { n: 's', s: 'n', e: 'w', w: 'e' };

// ------------------------------------------------------------------ building designs
// A building (house) may carry o.design: its floor height and every opening on every side, floor by floor:
//   { fh, s: { f: [floor0, floor1, ...], b, l, r } }, a floor = [{p, w, b, t}, ...]
// Sides are the building's own (f front: the way it faces, b back, l / r its left and right). p = where the opening's
// middle is along the side, 0..1 from the left end as you look at that side from outside, so a layout keeps its place
// when the building is resized; w = width, b / t = bottom / top above that floor (b = 0: a doorway). Floors past the
// end of a side's list repeat its last one. Without a design a building has the classic layout (DEFAULT_DESIGN).
// Interior walls: iw = [floor0, floor1, ...] (floors past the end repeat the last), a floor = [{x1, z1, x2, z2, ops}].
// x runs across the building from its left to its right, z from its front to its back, both 0..1 of the outside size
// (so walls keep their place when it is resized); each wall runs along x or along z. ops are openings as on the sides,
// p from (x1, z1) towards (x2, z2); doorways (b = 0) on any floor. The kit clamps them inside the outer walls and
// keeps them out of the stairs.
export const DESIGN_SIDES = ['f', 'b', 'l', 'r'];
export const DESIGN_LIMITS = { fh: [2.8, 4], ops: 12, w: [0.5, 12], b: [0, 3.3], minH: 0.5, iw: 24, iwOps: 4 };
export function sanitizeDesign(d) {
  if (!d || typeof d !== 'object' || !d.s) return null;
  const fh = r2(num(d.fh, ...DESIGN_LIMITS.fh, 3.2));
  const op = (q) => {
    const b = r2(num(q?.b, 0, Math.min(DESIGN_LIMITS.b[1], fh - 0.6), 1));
    return { p: Math.round(num(q?.p, 0, 1, 0.5) * 1000) / 1000, w: r2(num(q?.w, ...DESIGN_LIMITS.w, 1.4)), b: b < 0.05 ? 0 : b, t: r2(num(q?.t, b + DESIGN_LIMITS.minH, fh - 0.1, Math.min(fh - 0.1, b + 1.1))) };
  };
  const s = {};
  for (const k of DESIGN_SIDES) {
    const floors = Array.isArray(d.s[k]) && d.s[k].length ? d.s[k].slice(0, 10) : [[]];
    s[k] = floors.map((f) => (Array.isArray(f) ? f.slice(0, DESIGN_LIMITS.ops).map(op) : []));
  }
  const out = { fh, s };
  if (Array.isArray(d.iw) && d.iw.length) {
    const f4 = (v) => Math.round(num(v, 0, 1, 0.5) * 10000) / 10000;
    const wall = (q) => {
      if (!q || typeof q !== 'object') return null;
      let x1 = f4(q.x1), z1 = f4(q.z1), x2 = f4(q.x2), z2 = f4(q.z2);
      if (Math.abs(x2 - x1) >= Math.abs(z2 - z1)) z2 = z1; else x2 = x1;
      if (x1 === x2 && z1 === z2) return null;
      return { x1, z1, x2, z2, ops: Array.isArray(q.ops) ? q.ops.slice(0, DESIGN_LIMITS.iwOps).map(op) : [] };
    };
    out.iw = d.iw.slice(0, 10).map((f) => (Array.isArray(f) ? f.slice(0, DESIGN_LIMITS.iw).map(wall).filter(Boolean) : []));
  }
  return out;
}
const r2 = (v) => Math.round(v * 100) / 100;
// the classic layout as a design (what the designer starts from): a door or window in the middle of the ground floor and
// windows near the ends, three windows a floor above
export function defaultDesign(o) {
  // (a fresh object per opening: sides sharing one door would all move when one is dragged)
  const win = (p) => ({ p, w: 1.4, b: 1, t: 2.1 }), door = () => ({ p: 0.5, w: 1.8, b: 0, t: 2.3 });
  const s = {};
  for (const k of DESIGN_SIDES) s[k] = [[String(o.doors ?? '').includes(k) ? door() : win(0.5), win(0.18), win(0.82)], [win(0.25), win(0.5), win(0.75)]];
  return { fh: 3.2, s };
}
// Building codes: everything about a building but where it stands, as text to copy into another building or send to
// someone. "CWB1." + base64url(JSON).
const CODE_KEYS = ['w', 'd', 'floors', 'model', 'surface', 'roof'];
export function buildingCode(o) {
  const j = { v: 1, design: o.design || defaultDesign(o) };
  for (const k of CODE_KEYS) j[k] = o[k];
  const bytes = new TextEncoder().encode(JSON.stringify(j));
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return 'CWB1.' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// -> the fields to copy onto a building (sanitized by the caller), or null if it isn't a building code
export function parseBuildingCode(text) {
  const m = /CWB1\.([A-Za-z0-9_-]+)/.exec(String(text || ''));
  if (!m) return null;
  try {
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
    const design = sanitizeDesign(j.design);
    if (!design) return null;
    const out = { design };
    for (const k of CODE_KEYS) if (j[k] !== undefined) out[k] = j[k];
    return out;
  } catch { return null; }
}

// Free rotation: an object is built at its nearest quarter turn (the map kit, stairs and buildings only know those),
// then turned the rest of the way about its centre: its meshes go into a pivot group, and its collision boxes, which
// must stay axis-aligned, are replaced by thin slices covering the turned box (sliceTurned). Things that look the same
// any way round (trees, bushes, barrels, pillars, hanging lamps) are not turned; spawns and dummies just face rot.
const NO_TURN = new Set(['tree', 'bush', 'barrel', 'pillar', 'hlamp', 'spawn', 'dummy']);
export function placeObject(world, o, opts = {}) {
  const rest = restOf(o);
  if (Math.abs(rest) < 1e-6 || NO_TURN.has(o.type)) return placeQuarter(world, o, opts);
  const b0 = world.boxes.length, c0 = world.group.children.length;
  const out = placeQuarter(world, { ...o, rot: quarterOf(o) }, opts);
  const pivot = new THREE.Group();
  pivot.position.set(o.x, 0, o.z); pivot.rotation.y = rest;
  for (const k of world.group.children.slice(c0)) { k.position.x -= o.x; k.position.z -= o.z; pivot.add(k); }
  world.group.add(pivot);
  for (const b of world.boxes.splice(b0)) sliceTurned(b, o.x, o.z, rest, world.boxes);
  return out;
}

// Covers box b turned by a (radians about y, |a| <= 45 degrees) round (cx, cz) with axis-aligned slices across its longer
// world extent. Each slice spans the turned footprint over its width, so the cover is gap-free and sticks out at most
// SLICE_OVER past the true face (thinner slices the steeper the turn).
const SLICE_OVER = 0.06, SLICE_MAX = 300;
export function sliceTurned(b, cx, cz, a, out) {
  const c = Math.cos(a), s = Math.sin(a);
  const P = [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.max.x, b.max.z], [b.min.x, b.max.z]]
    .map(([x, z]) => { const dx = x - cx, dz = z - cz; return [cx + dx * c + dz * s, cz - dx * s + dz * c]; });
  const ext = [0, 1].map((k) => [Math.min(...P.map((p) => p[k])), Math.max(...P.map((p) => p[k]))]);
  const u = ext[0][1] - ext[0][0] >= ext[1][1] - ext[1][0] ? 0 : 1, v = 1 - u;
  const lo = ext[u][0], len = ext[u][1] - ext[u][0];
  const slope = Math.abs(Math.tan(a));
  const step = slope < 1e-4 ? len : Math.min(2, Math.max(0.08, SLICE_OVER / slope));
  const n = Math.min(SLICE_MAX, Math.max(1, Math.ceil(len / step - 1e-6)));
  for (let i = 0; i < n; i++) {
    const a0 = lo + len * i / n, a1 = lo + len * (i + 1) / n;
    let mn = Infinity, mx = -Infinity;
    for (let k = 0; k < 4; k++) {
      const p = P[k], q = P[(k + 1) % 4];
      if (p[u] >= a0 - 1e-9 && p[u] <= a1 + 1e-9) { mn = Math.min(mn, p[v]); mx = Math.max(mx, p[v]); }
      for (const t of [a0, a1]) {
        if ((p[u] - t) * (q[u] - t) < 0) {
          const w = p[v] + (t - p[u]) / (q[u] - p[u]) * (q[v] - p[v]);
          mn = Math.min(mn, w); mx = Math.max(mx, w);
        }
      }
    }
    if (!(mx - mn > 1e-4)) continue;
    const min = new THREE.Vector3(), max = new THREE.Vector3();
    min.y = b.min.y; max.y = b.max.y;
    if (u === 0) { min.x = a0; max.x = a1; min.z = mn; max.z = mx; } else { min.z = a0; max.z = a1; min.x = mn; max.x = mx; }
    const nb = { ...b, min, max }; delete nb._stamp;
    out.push(nb);
  }
}

function placeQuarter(world, o, opts) {
  const r = quarterOf(o), yaw = (+o.rot || 0) * Math.PI / 2;
  const [W, D] = extents(o);
  switch (o.type) {
    case 'box':
      modelled(world, o, () => world.box(o.x, o.y, o.z, W, o.h, D, o.surface));
      break;
    case 'stairs': {
      const run = o.d, [fx, fz] = FWD[r];
      const steps = Math.max(2, Math.ceil(o.h / 0.25));
      modelled(world, o, () => world.stairs(o.x - fx * run / 2, o.y, o.z - fz * run / 2, o.w, o.h, run, steps, DIRS[r], o.surface));
      break;
    }
    case 'crate': withKit(world, o, (k, x, z) => k.crate(x, z, o.stack, o.w)); break;
    case 'sandbags': withKit(world, o, (k, x, z, ax) => k.sandbags(x, z, o.w, ax)); break;
    case 'barrier': withKit(world, o, (k, x, z, ax) => k.barrier(x, z, o.w, ax)); break;
    case 'container': withKit(world, o, (k, x, z, ax) => k.container(x, z, ax, o.surface)); break;
    case 'car': withKit(world, o, (k, x, z, ax) => k.car(x, z, ax, o.surface, o.model === 'auto' ? null : o.model)); break;
    case 'tank': withKit(world, o, (k, x, z, ax) => k.tank(x, z, ax, o.surface)); break;
    case 'house': {
      // the kit house in world sides; for a half turn (s = -1) the kit turns door sides and coordinates itself
      const s = r >= 2 ? -1 : 1;
      const a = o.x - W / 2, b = o.z - D / 2, c = o.x + W / 2, d = o.z + D / 2;
      let sides = [...o.doors].map((ch) => SIDES[(r + LOCAL_SIDE[ch]) % 4]);
      if (s < 0) sides = sides.map((x) => FLIP_SIDE[x]);
      const rect = s > 0 ? [a, b, c, d] : [-c, -d, -a, -b];
      // a custom layout: the kit asks per wall (world side) and floor; hand it the building side that ends up there
      let openings = null;
      if (o.design) {
        const local = {};
        for (const ch of DESIGN_SIDES) local[SIDES[(r + LOCAL_SIDE[ch]) % 4]] = o.design.s[ch];
        openings = (side, f) => { const fl = local[side]; return fl[Math.min(f, fl.length - 1)]; };
      }
      // interior walls: building-local fractions -> world, turned by the quarter turn (right = (cos, -sin), back = (sin, cos))
      let inner = null;
      if (o.design?.iw?.length) {
        const C = [1, 0, -1, 0][r], S = [0, 1, 0, -1][r], iw = o.design.iw;
        const P = (fx, fz) => { const lx = (fx - 0.5) * o.w, lz = (fz - 0.5) * o.d; return [o.x + lx * C + lz * S, o.z - lx * S + lz * C]; };
        inner = (f) => iw[Math.min(f, iw.length - 1)].map((q) => {
          const [x1, z1] = P(q.x1, q.z1), [x2, z2] = P(q.x2, q.z2), ax = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
          const m = (p) => (ax ? x1 + (x2 - x1) * p : z1 + (z2 - z1) * p);
          return { x1, z1, x2, z2, ops: q.ops.map((op) => ({ m: m(op.p), w: op.w, b: op.b, t: op.t })) };
        });
      }
      world.buildAt(o.y, () => kit(world, s).house(...rect, { floors: o.floors, doors: sides.join(''), roof: !!o.roof, surface: o.surface || 'wall', style: tintStyle(o.surface), model: o.model, id: bldId(o), fh: o.design?.fh, openings, inner }));
      break;
    }
    case 'water': water(world, o.x - W / 2, o.z - D / 2, o.x + W / 2, o.z + D / 2, o.y, WATER_TINTS[o.tint] ?? WATER_TINTS.sea); break;
    case 'hlamp':
      // cord up from the shade, then the bulb (its light counts towards the level's lamp budget)
      world.box(o.x, o.y + o.h + 0.2, o.z, 0.03, 1.2, 0.03, 'dark', { noCollide: true });
      if (opts.lampBudget === undefined || opts.lampBudget.n-- > 0) lamp(world, o.x, o.y + o.h, o.z, 6);
      break;
    case 'ramp': {
      const run = o.d, [fx, fz] = FWD[r];
      const geo = wedgeGeometry(o.w, o.h, o.d);
      const m = new THREE.Mesh(geo, world.material(o.surface));
      m.position.set(o.x, o.y, o.z); m.rotation.y = yaw;
      m.castShadow = true; m.receiveShadow = true;
      world.group.add(m);
      // collision: invisible terraces of 0.2 m or less, which the controller (and bots) walk straight up
      const n = Math.max(1, Math.ceil(o.h / 0.2));
      for (let i = 0; i < n; i++) {
        const mid = -run / 2 + (i + 0.5) * run / n;          // along the facing, from the low end
        const hh = o.h * (i + 1) / n;
        const cx = o.x + fx * mid, cz = o.z + fz * mid;
        const segW = fx ? run / n : o.w, segD = fx ? o.w : run / n;
        world.box(cx, o.y, cz, segW, hh, segD, o.surface, { invisible: true });
      }
      break;
    }
    case 'pillar': {
      const rad = o.w / 2;
      const geo = new THREE.CylinderGeometry(rad, rad, o.h, 16);
      const uv = geo.attributes.uv;
      for (let v = 0; v < uv.count; v++) uv.setXY(v, uv.getX(v) * Math.PI * o.w / 2, uv.getY(v) * o.h / 2);
      const m = new THREE.Mesh(geo, world.material(o.surface));
      m.position.set(o.x, o.y + o.h / 2, o.z); m.castShadow = true; m.receiveShadow = true;
      world.group.add(m);
      world.box(o.x, o.y, o.z, o.w * 0.82, o.h, o.w * 0.82, o.surface, { invisible: true });
      break;
    }
    case 'barrel': barrel(world, o.x, o.y, o.z); break;
    case 'boulder': {
      const m = boulder(world, o.x, o.y, o.z, W, o.h, D, o.seed || 1);
      m.rotation.y += yaw;
      break;
    }
    case 'tree': tree(world, o.x, o.y, o.z, o.h, o.seed || 1, o.style === 'snowpine' ? 'pine' : o.style || 'birch', o.style === 'snowpine'); break;
    case 'bush': bush(world, o.x, o.y, o.z, o.w, o.seed || 1); break;
    case 'lamp': {
      world.box(o.x, o.y, o.z, 0.14, o.h, 0.14, 'dark');
      const [fx, fz] = FWD[r];
      world.box(o.x + fx * 0.3, o.y + o.h - 0.08, o.z + fz * 0.3, fx ? 0.6 : 0.08, 0.08, fz ? 0.6 : 0.08, 'dark', { noCollide: true });
      if (opts.lampBudget === undefined || opts.lampBudget.n-- > 0) lamp(world, o.x + fx * 0.55, o.y + o.h - 0.25, o.z + fz * 0.55, 6);
      break;
    }
    case 'sign': {
      const s = makeSign(o.text || ' ', o.h);
      s.position.set(o.x, o.y + 1.4 + o.h / 2, o.z); s.rotation.y = yaw;
      world.group.add(s);
      // two posts under it
      const half = Math.min(1.2, (s.geometry.parameters.width || 1) / 2 - 0.1);
      const [fx, fz] = FWD[r];
      for (const sgn of [-1, 1]) world.box(o.x + fz * half * sgn, o.y, o.z - fx * half * sgn, 0.08, 1.4 + o.h * 0.5, 0.08, 'crate');
      break;
    }
    case 'iwall':
      // invisible in the game. Player clip unless `solid` (then bullets and grenades stop on it too)
      world.box(o.x, o.y, o.z, W, o.h, D, 'wall', { invisible: true, clip: !o.solid });
      if (opts.editor) world.group.add(iwallMarker(o, W, D));
      break;
    case 'model': {
      // drawn by the model's shared meshes; collides as its blocks / its box (the same on every client: the boxes
      // come from the model's data alone). Not registered (a saved level whose model is gone): nothing, or in the
      // editor a red box
      const g = modelGroup(o.model), s = o.scale || 1;
      if (!g) { if (opts.editor) world.group.add(missingMarker(o)); break; }
      g.position.set(o.x, o.y, o.z); g.rotation.y = yaw; g.scale.setScalar(s);
      g.userData.model = o.model;
      world.group.add(g);
      if (opts.editor) break;               // the editor never collides with anything
      for (const [x0, y0, z0, x1, y1, z1] of modelColliders(o.model, s, o.collide)) {
        const [a, b, c, d] = turnRect(x0, z0, x1, z1, r);
        world.boxMM(o.x + a, o.y + y0, o.z + b, o.x + c, o.y + y1, o.z + d, 'concrete', { invisible: true });
      }
      break;
    }
    case 'spawn':
      if (opts.editor) world.group.add(spawnMarker(o, yaw));
      return { spawn: { team: o.team, x: o.x, y: o.y + 0.05, z: o.z, yaw } };
    case 'dummy':
      return { dummy: { x: o.x, y: o.y, z: o.z, yaw } };
  }
  return null;
}

// editor-only view of an invisible wall: see-through tinted box with bright edges (magenta = blocks bullets too)
let _iwMats = null;
function iwallMarker(o, W, D) {
  _iwMats ||= [0x4fd8ff, 0xff4fd8].map((c) => ({
    fill: new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    line: new THREE.LineBasicMaterial({ color: c, fog: false }),
  }));
  const M = _iwMats[o.solid ? 1 : 0], geo = new THREE.BoxGeometry(W, o.h, D);
  const g = new THREE.Mesh(geo, M.fill);
  g.position.set(o.x, o.y + o.h / 2, o.z);
  g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), M.line));
  return g;
}

// editor-only stand-in for a model the level names but doesn't have
let _missMat = null;
function missingMarker(o) {
  _missMat ||= new THREE.MeshBasicMaterial({ color: 0xff3040, wireframe: true, fog: false });
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), _missMat);
  m.position.set(o.x, o.y + 0.5, o.z);
  return m;
}

const TEAM_HEX = [0x3d9bff, 0xff6a3d, 0xe8e8e8];  // Blue, Opfor, neutral
const TEAM_VEST = [0x2f6fb8, 0xb8552f, 0x8a8a8a];  // the soldiers' vest colours (targets.js TEAM_COLORS; neutral grey)
// Editor-only view of a spawn: a soldier in the team's colours standing where (and facing the way) the player will
// appear, on a team-coloured ring with an arrow pointing the way they face.
function spawnMarker(o, yaw) {
  const g = new THREE.Group();
  g.position.set(o.x, o.y, o.z); g.rotation.y = yaw;
  const mat = new THREE.MeshBasicMaterial({ color: TEAM_HEX[o.team] });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 24), mat);
  ring.material.side = THREE.DoubleSide; ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; g.add(ring);
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 10), mat);
  arrow.rotation.x = -Math.PI / 2; arrow.position.set(0, 0.06, -0.85); g.add(arrow);
  const soldier = buildSoldier(TEAM_VEST[o.team] ?? 0x888888);
  soldier.position.y = 0.05;
  g.add(soldier);
  return g;
}

// ------------------------------------------------------------------ building into the game world
export function buildLevel(world, L) {
  world.clear();
  for (const [id, m] of Object.entries(L.models || {})) if (m) registerModel(id, m);
  const x0 = -L.w / 2, z0 = -L.d / 2, x1 = L.w / 2, z1 = L.d / 2;
  world.bounds = { minX: x0, maxX: x1, minZ: z0, maxZ: z1 };
  const env = ENVS[L.env] || ENVS.day;
  const T = new Terrain(x0, z0, x1, z1, CELL);
  T.h.set(L.h); T.kind.set(L.kind);
  T.smoothGround(GROUND_Q);
  if (env.wallColor) T.wallColor = env.wallColor;
  T.build(world, L.bg ? { skirt: true } : undefined);
  let B = null;
  if (L.bg) {
    // background scenery: drawn only (no collision), no shadows cast
    B = backgroundTerrain(L);
    const m = B.buildMesh(null, null, { ...BG_MESH, skip: B.skip });
    m.castShadow = false;
    world.group.add(m);
  }
  // invisible walls around the edge so nobody walks off the world (the game shows a barrier there: barrier.js)
  world.edge = { x0, z0, x1, z1 };
  const top = H_MAX + 60, b = T.base;
  world.boxMM(x0 - 1, b, z0 - 1, x1 + 1, top, z0, 'rock', { invisible: true });
  world.boxMM(x0 - 1, b, z1, x1 + 1, top, z1 + 1, 'rock', { invisible: true });
  world.boxMM(x0 - 1, b, z0, x0, top, z1, 'rock', { invisible: true });
  world.boxMM(x1, b, z0, x1 + 1, top, z1, 'rock', { invisible: true });

  const dummies = [], spawns = [[], [], []];   // Blue, Opfor, neutral
  const lampBudget = { n: MAX_LAMPS };
  const trees = [];
  for (const o of L.objects) {
    const n0 = world.group.children.length;
    const info = placeObject(world, o, { lampBudget });
    if (o.type === 'tree' || (o.type === 'model' && L.models?.[o.model] && modelTris(L.models[o.model]) <= MERGE_MODEL_TRIS)) trees.push(...world.group.children.slice(n0));
    if (info?.spawn) spawns[info.spawn.team].push(info.spawn);
    if (info?.dummy) dummies.push(info.dummy);
  }
  mergeStatic(world.group, trees);
  const grass = grassMesh(L, (x, z) => T.surfaceY(x, z) ?? B?.surfaceY(x, z, Infinity) ?? null);
  if (grass) world.group.add(grass);
  // a team without spawns gets some at its end of the map (team 0 west, team 1 east)
  for (const team of [0, 1]) {
    if (!spawns[team].length) {
      const x = (team === 0 ? -1 : 1) * (L.w / 2 - 4);
      for (const z of [-3, 0, 3]) spawns[team].push({ team, x, y: T.heightAt(x, z) + 0.05, z, yaw: team === 0 ? -Math.PI / 2 : Math.PI / 2 });
    }
  }
  for (const team of [0, 1]) for (const s of spawns[team]) world.addSpawn(team, s.x, s.y, s.z, s.yaw);
  for (const s of spawns[2]) world.addSpawn('any', s.x, s.y, s.z, s.yaw);
  // with a background, push the fog out so it can be seen (up to the camera's 900 m reach)
  let fog = env.fog;
  if (L.bg) {
    const far = Math.min(850, Math.max(env.fog[2], 1.1 * (Math.max(L.w / 2 + L.bg.mx, L.d / 2 + L.bg.mz))));
    fog = [env.fog[0], env.fog[1] * far / env.fog[2], far];
  }
  return { name: L.name, dummies, lanes: [], custom: true, sky: env.sky, fog, sun: env.sun, light: env.light };
}

// ------------------------------------------------------------------ local storage
// Fills in a level's models that are null (saved levels name them; the data is in IndexedDB) and registers them.
// L.missing = names of the ones that couldn't be found.
export async function fetchModels(L) {
  L.missing = [];
  for (const [id, m] of Object.entries(L.models || {})) {
    if (m) continue;
    let got = null;
    try { got = await ModelStore.get(id); } catch (_) { got = null; }
    if (got) L.models[id] = registerModel(id, got);
    else L.missing.push(L.refNames?.[id] || id);
  }
  return L;
}

// Saved levels: the list (INDEX_KEY: id, name, size, date) stays in localStorage so menus can read it at once; each
// level's data lives in IndexedDB ('fp-levels'), since a 1 m background makes a level a few MB and localStorage holds
// about 5 MB in all. Saves from before build 46 kept the data in localStorage too (keyOf): migrate() moves them over,
// and load() still finds one that hasn't moved yet.
const INDEX_KEY = 'fp.levels';
const keyOf = (id) => 'fp.level.' + id;
let _ldb = null;
function levelDb() {
  return (_ldb ||= new Promise((res, rej) => {
    const r = indexedDB.open('fp-levels', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('levels');
    r.onsuccess = () => res(r.result);
    r.onerror = () => { _ldb = null; rej(r.error); };
  }));
}
async function levelTx(mode, fn) {
  const db = await levelDb();
  return new Promise((res, rej) => {
    const t = db.transaction('levels', mode), q = fn(t.objectStore('levels'));
    t.oncomplete = () => res(q?.result);
    t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Storage is full'));
  });
}
export const LevelStore = {
  list() {
    try { const v = JSON.parse(localStorage.getItem(INDEX_KEY)); return Array.isArray(v) ? v : []; } catch (_) { return []; }
  },
  // the level as saved: its models may still be null (not fetched yet), see open()
  async load(id) {
    let raw = await levelTx('readonly', (s) => s.get(id));
    if (!raw) raw = JSON.parse(localStorage.getItem(keyOf(id)) || 'null');
    if (!raw) throw new Error('its saved data is missing');
    return deserializeLevel(typeof raw === 'string' ? JSON.parse(raw) : raw);
  },
  // load() plus its models from IndexedDB. Returns the level; L.missing = names of models that couldn't be found
  async open(id) {
    const L = await this.load(id);
    await fetchModels(L);
    return L;
  },
  // resolves to the id; rejects if storage is full. Models go to IndexedDB too (await saveModels(L) first)
  async save(L, id) {
    id = id || 'L' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    await levelTx('readwrite', (s) => s.put(JSON.stringify(serializeLevel(L, { refs: true })), id));
    localStorage.removeItem(keyOf(id));
    const list = this.list().filter((e) => e.id !== id);
    list.unshift({ id, name: L.name, w: L.w, d: L.d, updated: Date.now(), objects: L.objects.length });
    localStorage.setItem(INDEX_KEY, JSON.stringify(list));
    return id;
  },
  // moves old saves' data out of localStorage (once per launch; a level stays put if moving it fails)
  async migrate() {
    for (const e of this.list()) {
      const old = localStorage.getItem(keyOf(e.id));
      if (old === null) continue;
      try { await levelTx('readwrite', (s) => s.put(old, e.id)); localStorage.removeItem(keyOf(e.id)); } catch (err) { console.warn('Level not moved to IndexedDB', e.id, err); }
    }
  },
  async saveModels(L) {
    for (const o of L.objects) {
      const m = o.type === 'model' && L.models?.[o.model];
      if (m && !(await ModelStore.has(o.model))) await ModelStore.put(o.model, m, false);
    }
  },
  remove(id) {
    levelTx('readwrite', (s) => s.delete(id)).catch(() => {});
    localStorage.removeItem(keyOf(id));
    localStorage.setItem(INDEX_KEY, JSON.stringify(this.list().filter((e) => e.id !== id)));
  },
};
