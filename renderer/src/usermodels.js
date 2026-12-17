// Custom 3D models (.obj / .fbx) that players import in the level editor and place in their levels.
//
// Import (editor only): readModelFiles() loads the picked files with three.js's loaders (vendor/loaders; an .obj can
// come with its .mtl and textures, an .fbx usually embeds them), then bakeModel() flattens the scene into a compact,
// self-contained model: meshes only (lights, cameras, bones and animation are dropped), merged per material, sized in
// metres, standing on y = 0 and centred on x/z.
//
// Model (JSON-safe; the same in memory, in a level file, in IndexedDB and in the LAN welcome message):
//   { name, bb: [x0, y0, z0, x1, y1, z1] (metres),
//     parts: [{ c: colour 0xRRGGBB, o?: opacity, a?: 1 alpha-cutout texture, s?: 1 double-sided, t?: texture data URL,
//               p: b64 Uint16 xyz quantised over bb, n: b64 Int8 normals, u?: b64 Uint16 uv quantised over ur
//               [u0, v0, u1, v1], k?: b64 Uint8 rgb vertex colours, i: b64 indices (Uint16, or Uint32 when w: 4) }] }
// A model's id is a hash of that JSON ('M…'), so the same model is the same id everywhere and is stored once.
//
// Models are registered (registerModel) before a level is built; placeObject (level.js) draws one with modelGroup()
// and collides with modelColliders(): 'shape' = the model's surfaces in small blocks (walls, floors and roofs you can
// walk on and shoot through doorways), 'box' = its bounding box, 'none' = decoration only.
import * as THREE from './three.js';

export const MODEL_LIMITS = { tris: 150000, levelTris: 400000, parts: 48, texSize: 1024, texChars: 3e6 };

// ------------------------------------------------------------------ base64 / hash
export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(str) {
  const s = atob(str), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
const view = (bytes, T) => new T(bytes.buffer, bytes.byteOffset, bytes.length / T.BYTES_PER_ELEMENT);
const aligned = (bytes) => (bytes.byteOffset % 4 ? bytes.slice() : bytes);

// cyrb53: a fast 53-bit string hash (not cryptographic: ids only need to tell models apart)
function hash53(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
export const modelId = (m) => 'M' + hash53(JSON.stringify(m)).toString(36);
export const MODEL_ID_RE = /^M[0-9a-z]{1,12}$/;

// ------------------------------------------------------------------ validation (models from files and LAN hosts)
const isB64 = (s, max = 64e6) => typeof s === 'string' && s.length <= max && /^[A-Za-z0-9+/]*={0,2}$/.test(s.slice(-4));
const fin = (v) => typeof v === 'number' && Number.isFinite(v);

// A clean copy of a model, or throws. Checks every array's length and every index, so decoding can't go wrong.
export function sanitizeModel(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.parts) || !Array.isArray(raw.bb)) throw new Error('Not a model');
  const bb = raw.bb.slice(0, 6).map(Number);
  if (bb.length !== 6 || !bb.every((v) => Number.isFinite(v) && Math.abs(v) <= 1000) || bb[3] < bb[0] || bb[4] < bb[1] || bb[5] < bb[2]) throw new Error('Model bounds are invalid');
  const out = { name: String(raw.name || 'Model').slice(0, 40), bb, parts: [] };
  let tris = 0;
  for (const p of raw.parts.slice(0, MODEL_LIMITS.parts)) {
    if (!p || typeof p !== 'object' || !isB64(p.p) || !isB64(p.n) || !isB64(p.i)) throw new Error('Model part is invalid');
    const pos = fromB64(p.p), nrm = fromB64(p.n), idx = fromB64(p.i);
    const n = pos.length / 6, w = p.w === 4 ? 4 : 2;
    if (!Number.isInteger(n) || n < 3 || nrm.length !== n * 3 || idx.length % (3 * w) || (w === 2 && n > 65536)) throw new Error('Model part has the wrong size');
    const ids = view(aligned(idx), w === 4 ? Uint32Array : Uint16Array);
    for (let k = 0; k < ids.length; k++) if (ids[k] >= n) throw new Error('Model part has a bad index');
    tris += ids.length / 3;
    if (tris > MODEL_LIMITS.tris) throw new Error('Model has too many triangles');
    const c = { c: (Math.round(+p.c) >>> 0) & 0xffffff, p: p.p, n: p.n, i: p.i };
    if (w === 4) c.w = 4;
    if (p.u !== undefined) {
      if (!isB64(p.u) || fromB64(p.u).length !== n * 4 || !Array.isArray(p.ur) || p.ur.length !== 4 || !p.ur.every((v) => fin(v) && Math.abs(v) < 1e5)) throw new Error('Model texture coordinates are invalid');
      c.u = p.u; c.ur = p.ur.slice();
    }
    if (p.k !== undefined) {
      if (!isB64(p.k) || fromB64(p.k).length !== n * 3) throw new Error('Model vertex colours are invalid');
      c.k = p.k;
    }
    if (p.t !== undefined) {
      if (typeof p.t !== 'string' || p.t.length > MODEL_LIMITS.texChars || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(p.t)) throw new Error('Model texture is invalid');
      if (c.u) c.t = p.t;
    }
    if (fin(p.o) && p.o < 1) c.o = Math.max(0.05, p.o);
    if (p.a) c.a = 1;
    if (p.s) c.s = 1;
    out.parts.push(c);
  }
  if (!out.parts.length) throw new Error('Model has no meshes');
  return out;
}
export const modelTris = (m) => Math.round(m.parts.reduce((t, p) => t + Math.floor(p.i.length * 3 / 4) / (p.w === 4 ? 12 : 6), 0));

// ------------------------------------------------------------------ registry (decoded, shared between instances)
const REG = new Map();          // id -> { m, built: null | [{geo, mat}], cols: Map }
export function registerModel(id, m) {
  if (!REG.has(id)) REG.set(id, { m, built: null, cols: new Map() });
  return REG.get(id).m;
}
export const getModel = (id) => REG.get(id)?.m || null;

function decodeParts(m) {
  return m.parts.map((p) => {
    const geo = new THREE.BufferGeometry();
    const q = view(aligned(fromB64(p.p)), Uint16Array), n = q.length / 3, [x0, y0, z0, x1, y1, z1] = m.bb;
    const pos = new Float32Array(q.length), sx = (x1 - x0) / 65535, sy = (y1 - y0) / 65535, sz = (z1 - z0) / 65535;
    for (let v = 0; v < n; v++) { pos[v * 3] = x0 + q[v * 3] * sx; pos[v * 3 + 1] = y0 + q[v * 3 + 1] * sy; pos[v * 3 + 2] = z0 + q[v * 3 + 2] * sz; }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(fromB64(p.n).buffer), 3, true));
    if (p.u) {
      const uq = view(aligned(fromB64(p.u)), Uint16Array), uv = new Float32Array(uq.length), [u0, v0, u1, v1] = p.ur;
      for (let v = 0; v < n; v++) { uv[v * 2] = u0 + uq[v * 2] / 65535 * (u1 - u0); uv[v * 2 + 1] = v0 + uq[v * 2 + 1] / 65535 * (v1 - v0); }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    if (p.k) geo.setAttribute('color', new THREE.BufferAttribute(fromB64(p.k), 3, true));
    const idx = aligned(fromB64(p.i));
    geo.setIndex(new THREE.BufferAttribute(cleanTris(pos, geo.attributes.normal.array, p.w === 4 ? view(idx, Uint32Array) : view(idx, Uint16Array)), 1));
    geo.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ color: p.c, roughness: 0.85, metalness: 0, vertexColors: !!p.k, side: p.s ? THREE.DoubleSide : THREE.FrontSide });
    if (p.t) {
      const tex = new THREE.TextureLoader().load(p.t);
      tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4;
      mat.map = tex;
      if (p.a) { mat.alphaTest = 0.5; mat.side = THREE.DoubleSide; }
    }
    if (p.o) { mat.transparent = true; mat.opacity = p.o; mat.depthWrite = false; }
    return { geo, mat, shadow: !p.o };
  });
}

// A zero-area triangle draws nothing, but it has no direction, so its normal is (0, 0, 0), and normalize(0) in the
// lighting shader is NaN. When rounding lets such a sliver touch a pixel (it depends on the view, so it flickers), the
// bloom pass smears that NaN into a black box, up to the whole screen (Redwater Crossing's satellite dish did it).
// bakeModel leaves them out; this does the same for models baked before it did (in saved levels and My models):
// returns the index without zero-area triangles, and gives any corner left without a normal its face's (nrm is the
// part's Int8 normals, changed in place).
function cleanTris(pos, nrm, idx) {
  const keep = [];
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz);
    if (!(L > 1e-6 * Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz))) continue;
    for (const k of [a, b, c]) if (!nrm[k] && !nrm[k + 1] && !nrm[k + 2]) { nrm[k] = Math.round(nx / L * 127); nrm[k + 1] = Math.round(ny / L * 127); nrm[k + 2] = Math.round(nz / L * 127); }
    keep.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  return keep.length === idx.length ? idx : new idx.constructor(keep);
}

// The model's meshes in a group (geometry and materials shared by every instance: dispose nothing), or null if the
// model isn't registered.
export function modelGroup(id) {
  const r = REG.get(id);
  if (!r) return null;
  r.built ||= decodeParts(r.m);
  const g = new THREE.Group();
  for (const { geo, mat, shadow } of r.built) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = shadow; mesh.receiveShadow = true;
    mesh.userData.shared = true;
    g.add(mesh);
  }
  return g;
}

// ------------------------------------------------------------------ collision
// Collision boxes [x0, y0, z0, x1, y1, z1] in the model's own frame at `scale` (metres, before the quarter turn).
// 'shape': the triangles are sampled (at most `step` apart) into a grid of cells (VOX m, coarser for very big models);
// in each column the occupied cells become solid runs, then equal runs side by side are merged into rectangles. Each
// box hugs its samples rather than filling whole cells: tops exactly where the surface is drawn (floors aren't raised),
// sides and bottoms reaching `step` past the samples (so neighbouring boxes on one surface always meet) but never past
// their cells. A doorway loses about a step (~11 cm) on each side. 'box': the bounding box. Cached.
const VOX = 0.25, MAX_CELLS = 160, MAX_BOXES = 6000, MIN_THICK = 0.15;
export function modelColliders(id, scale, mode) {
  const r = REG.get(id);
  if (!r || mode === 'none') return [];
  const key = `${mode}|${scale}`;
  if (r.cols.has(key)) return r.cols.get(key);
  const bb = r.m.bb.map((v) => v * scale);
  let out;
  if (mode === 'box') out = [bb];
  else if (mode === 'trunk') out = [trunkBox(r.m, scale)];
  else {
    let c = Math.max(VOX, Math.max(bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2]) / MAX_CELLS);
    for (let tries = 0; tries < 4; tries++, c *= 1.5) {
      out = voxelize(r.m, scale, c);
      if (out.length <= MAX_BOXES) break;
    }
  }
  r.cols.set(key, out);
  return out;
}

// 'trunk' (trees from the foliage brush): a thin post where the model meets the ground, like the built-in trees' trunk
// box, so the canopy neither blocks you nor stops bullets. Centred on the vertices in the bottom 12% of the model.
function trunkBox(m, scale) {
  const [bx0, by0, bz0, bx1, by1, bz1] = m.bb.map((v) => v * scale);
  const lim = by0 + (by1 - by0) * 0.12;
  let sx = 0, sz = 0, n = 0;
  for (const p of m.parts) {
    const q = view(aligned(fromB64(p.p)), Uint16Array);
    for (let v = 0; v < q.length; v += 3) {
      if (by0 + q[v + 1] * (by1 - by0) / 65535 > lim) continue;
      sx += bx0 + q[v] * (bx1 - bx0) / 65535; sz += bz0 + q[v + 2] * (bz1 - bz0) / 65535; n++;
    }
  }
  const cx = n ? sx / n : (bx0 + bx1) / 2, cz = n ? sz / n : (bz0 + bz1) / 2, w = Math.min(0.45, Math.max(0.25, 0.3 * scale));
  return [cx - w / 2, by0, cz - w / 2, cx + w / 2, by0 + (by1 - by0) * 0.85, cz + w / 2];
}

function voxelize(m, scale, c) {
  const [bx0, by0, bz0, bx1, by1, bz1] = m.bb.map((v) => v * scale);
  const nx = Math.max(1, Math.ceil((bx1 - bx0) / c) + 1), ny = Math.max(1, Math.ceil((by1 - by0) / c) + 1), nz = Math.max(1, Math.ceil((bz1 - bz0) / c) + 1);
  const cells = new Map();      // cell index -> [ymin, ymax, xmin, xmax, zmin, zmax] of the samples in it
  // (clamped at both ends: a sample on a face at the very edge of the bounds can land a hair outside them in floating
  // point, and a cell index of -1 would wrap into a cell that doesn't exist)
  const cl = (v, n) => Math.max(0, Math.min(n - 1, v));
  const mark = (x, y, z) => {
    const i = cl(Math.floor((x - bx0) / c), nx), j = cl(Math.floor((y - by0) / c), ny), k = cl(Math.floor((z - bz0) / c), nz);
    const key = (k * nx + i) * ny + j, e = cells.get(key);
    if (!e) cells.set(key, [y, y, x, x, z, z]);
    else {
      if (y < e[0]) e[0] = y; if (y > e[1]) e[1] = y;
      if (x < e[2]) e[2] = x; if (x > e[3]) e[3] = x;
      if (z < e[4]) e[4] = z; if (z > e[5]) e[5] = z;
    }
  };
  const step = c * 0.45;
  for (const p of m.parts) {
    if (p.o && p.o < 0.5) continue;         // see-through glass doesn't block
    const q = view(aligned(fromB64(p.p)), Uint16Array), idx = view(aligned(fromB64(p.i)), p.w === 4 ? Uint32Array : Uint16Array);
    const sx = (bx1 - bx0) / 65535, sy = (by1 - by0) / 65535, sz = (bz1 - bz0) / 65535;
    const P = (v) => [bx0 + q[v * 3] * sx, by0 + q[v * 3 + 1] * sy, bz0 + q[v * 3 + 2] * sz];
    for (let t = 0; t < idx.length; t += 3) {
      const A = P(idx[t]), B = P(idx[t + 1]), C = P(idx[t + 2]);
      const len = Math.max(Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), Math.hypot(C[0] - A[0], C[1] - A[1], C[2] - A[2]), Math.hypot(C[0] - B[0], C[1] - B[1], C[2] - B[2]));
      const n = Math.min(600, Math.max(1, Math.ceil(len / step)));
      for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) {
        const u = a / n, v = b / n;
        mark(A[0] + (B[0] - A[0]) * u + (C[0] - A[0]) * v, A[1] + (B[1] - A[1]) * u + (C[1] - A[1]) * v, A[2] + (B[2] - A[2]) * u + (C[2] - A[2]) * v);
      }
    }
  }
  // columns -> runs of touching cells, each spanning its samples' heights (reaching a step below them)
  const runs = new Map();       // 'y0|y1' -> Map column index (k * nx + i) -> [xmin, xmax, zmin, zmax]
  const cols = new Map();
  for (const [key, e] of cells) {
    const col = Math.floor(key / ny);
    if (!cols.has(col)) cols.set(col, []);
    cols.get(col).push([key % ny, ...e]);
  }
  for (const [col, list] of cols) {
    list.sort((a, b) => a[0] - b[0]);
    let s = null;
    const flush = () => {
      const j0 = s[7];
      let y0 = Math.max(by0 + j0 * c, s[1] - step), y1 = s[2];
      y0 = Math.floor(y0 * 100) / 100; y1 = Math.ceil(y1 * 100) / 100;
      if (y1 - y0 < MIN_THICK) y0 = y1 - MIN_THICK;
      const k = `${y0}|${y1}`;
      if (!runs.has(k)) runs.set(k, new Map());
      runs.get(k).set(col, [s[3], s[4], s[5], s[6]]);
    };
    for (const [j, a, b, xa, xb, za, zb] of list) {
      if (s && j === s[0] + 1) {
        s[0] = j; s[1] = Math.min(s[1], a); s[2] = Math.max(s[2], b);
        s[3] = Math.min(s[3], xa); s[4] = Math.max(s[4], xb); s[5] = Math.min(s[5], za); s[6] = Math.max(s[6], zb);
      } else { if (s) flush(); s = [j, a, b, xa, xb, za, zb, j]; }
    }
    if (s) flush();
  }
  // a side reaches a step past the samples, stays inside the cells, and is at least MIN_THICK thick
  const side = (lo, hi, c0, c1) => {
    let a = Math.max(c0, lo - step), b = Math.min(c1, hi + step);
    if (b - a < MIN_THICK) { const m = (a + b) / 2; a = Math.max(c0, m - MIN_THICK / 2); b = Math.min(c1, a + MIN_THICK); a = Math.max(c0, b - MIN_THICK); }
    return [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000];
  };
  // equal runs side by side -> rectangles (greedy: along x, then as many whole rows along z as fit)
  const out = [];
  for (const [k, set] of runs) {
    const [y0, y1] = k.split('|').map(Number);
    const order = [...set.keys()].sort((a, b) => a - b);
    for (const start of order) {
      if (!set.has(start)) continue;
      const i0 = start % nx, k0 = Math.floor(start / nx);
      let i1 = i0;
      while (i1 + 1 < nx && set.has(k0 * nx + i1 + 1)) i1++;
      let k1 = k0;
      for (;;) {
        const kk = k1 + 1;
        if (kk >= nz) break;
        let full = true;
        for (let i = i0; i <= i1 && full; i++) full = set.has(kk * nx + i);
        if (!full) break;
        k1 = kk;
      }
      const ext = [Infinity, -Infinity, Infinity, -Infinity];
      for (let kk = k0; kk <= k1; kk++) for (let i = i0; i <= i1; i++) {
        const e = set.get(kk * nx + i);
        ext[0] = Math.min(ext[0], e[0]); ext[1] = Math.max(ext[1], e[1]); ext[2] = Math.min(ext[2], e[2]); ext[3] = Math.max(ext[3], e[3]);
        set.delete(kk * nx + i);
      }
      const [x0, x1] = side(ext[0], ext[1], bx0 + i0 * c, bx0 + (i1 + 1) * c);
      const [z0, z1] = side(ext[2], ext[3], bz0 + k0 * c, bz0 + (k1 + 1) * c);
      out.push([x0, y0, z0, x1, y1, z1]);
    }
  }
  return out;
}

// [x0, z0, x1, z1] turned by r quarter turns about the origin, the same way as mesh.rotation.y = r * 90°
export function turnRect(x0, z0, x1, z1, r) {
  switch (r & 3) {
    case 1: return [z0, -x1, z1, -x0];
    case 2: return [-x1, -z1, -x0, -z0];
    case 3: return [-z1, x0, -z0, x1];
    default: return [x0, z0, x1, z1];
  }
}

// ------------------------------------------------------------------ import (editor)
export const IMPORT_EXT = ['.obj', '.fbx', '.mtl', '.png', '.jpg', '.jpeg', '.tga', '.bmp', '.webp', '.gif'];
const ext = (name) => (name.match(/\.[^.]+$/)?.[0] || '').toLowerCase();
const baseName = (url) => decodeURIComponent(String(url).split(/[\\/]/).pop().split('?')[0]).toLowerCase();
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

// Loads the picked files: one .obj or .fbx plus (optionally) its .mtl and texture images. Returns
// { root, name, missing: [texture file names it asked for but weren't picked] }.
export async function readModelFiles(files) {
  files = [...files];
  const main = files.find((f) => ext(f.name) === '.fbx') || files.find((f) => ext(f.name) === '.obj');
  if (!main) throw new Error('Pick an .obj or .fbx file (with its .mtl and textures, if it has them)');
  const urls = new Map(), made = [], missing = new Set();
  for (const f of files) if (f !== main) { const u = URL.createObjectURL(f); made.push(u); urls.set(f.name.toLowerCase(), u); }
  const manager = new THREE.LoadingManager();
  // count what the loaders fetch (textures), to wait for all of it
  let pending = 0;
  const start = manager.itemStart.bind(manager), end = manager.itemEnd.bind(manager);
  manager.itemStart = (u) => { pending++; start(u); };
  manager.itemEnd = (u) => { pending--; end(u); };
  manager.setURLModifier((url) => {
    if (/^(blob|data):/.test(url)) return url;
    const u = urls.get(baseName(url));
    if (u) return u;
    missing.add(baseName(url));
    return BLANK;               // never fetch anything else (the model asked for a file that wasn't picked)
  });
  const { TGALoader } = await import('./vendor/loaders/TGALoader.js');
  manager.addHandler(/\.tga$/i, new TGALoader(manager));
  let root;
  try {
    if (ext(main.name) === '.fbx') {
      const { FBXLoader } = await import('./vendor/loaders/FBXLoader.js');
      root = new FBXLoader(manager).parse(await main.arrayBuffer(), '');
    } else {
      const { OBJLoader } = await import('./vendor/loaders/OBJLoader.js');
      const loader = new OBJLoader(manager);
      const text = await main.text();
      const lib = text.match(/^\s*mtllib\s+(.+?)\s*$/m)?.[1];
      const mtlFile = files.find((f) => ext(f.name) === '.mtl' && (!lib || f.name.toLowerCase() === baseName(lib))) || files.find((f) => ext(f.name) === '.mtl');
      if (mtlFile) {
        const { MTLLoader } = await import('./vendor/loaders/MTLLoader.js');
        const mats = new MTLLoader(manager).parse(await mtlFile.text(), '');
        mats.preload();
        loader.setMaterials(mats);
      } else if (lib) missing.add(baseName(lib));
      root = loader.parse(text);
    }
    const t0 = performance.now();
    while (pending > 0 && performance.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 50));
  } catch (e) {
    made.forEach((u) => URL.revokeObjectURL(u));
    throw new Error(`Could not read ${main.name}: ${e.message || e}`);
  }
  root.userData.revoke = () => made.forEach((u) => URL.revokeObjectURL(u));
  return { root, name: main.name.replace(/\.[^.]+$/, '').slice(0, 40), missing: [...missing] };
}

// Measures what was loaded: { tris, meshes, textures, size: [x, y, z] in file units with the chosen up axis }.
export function measureModel(root, upZ) {
  const box = new THREE.Box3(), M = upMatrix(upZ), v = new THREE.Vector3();
  let tris = 0, meshes = 0;
  const texs = new Set();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes.position) return;
    meshes++;
    const g = o.geometry, p = g.attributes.position;
    tris += (g.index ? g.index.count : p.count) / 3;
    const W = new THREE.Matrix4().multiplyMatrices(M, o.matrixWorld);
    for (let i = 0; i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(W));
    for (const m of [].concat(o.material)) if (m?.map?.image) texs.add(m.map.image);
  });
  const s = box.isEmpty() ? [0, 0, 0] : [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];
  return { tris: Math.round(tris), meshes, textures: texs.size, size: s };
}
const upMatrix = (upZ) => (upZ ? new THREE.Matrix4().makeRotationX(-Math.PI / 2) : new THREE.Matrix4());

// Flattens a loaded scene into a model (see the top of the file). opts: { name, upZ, height (metres, the model is
// scaled so it is this tall) }.
export function bakeModel(root, opts) {
  const U = upMatrix(opts.upZ);
  root.updateMatrixWorld(true);
  const parts = new Map();      // material key -> { mat, pos: [], nrm: [], uv: [], col: [] }
  const texCache = new Map();
  const v = new THREE.Vector3(), nm = new THREE.Matrix3(), corner = [0, 1, 2].map(() => new THREE.Vector3());
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), face = new THREE.Vector3();
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes.position || o.visible === false) return;
    let g = o.geometry;
    if (!g.attributes.normal) { g = g.clone(); g.computeVertexNormals(); }
    const W = new THREE.Matrix4().multiplyMatrices(U, o.matrixWorld);
    nm.getNormalMatrix(W);
    const flip = W.determinant() < 0;          // mirrored: keep the faces' winding outward
    const P = g.attributes.position, N = g.attributes.normal, T = g.attributes.uv, K = g.attributes.color;
    const mats = [].concat(o.material);
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : P.count, materialIndex: 0 }];
    for (const grp of groups) {
      const m = mats[grp.materialIndex] || mats[0];
      if (!m) continue;
      const tex = m.map && T ? textureData(m.map, texCache) : null;
      const vc = !!(K && m.vertexColors);
      const opacity = m.transparent && m.opacity < 0.95 ? Math.round(Math.max(0.05, m.opacity) * 100) / 100 : 1;
      const color = m.color ? m.color.getHex(THREE.SRGBColorSpace) : 0xcccccc;
      const key = `${color}|${tex?.url || ''}|${vc}|${opacity}|${m.side === THREE.DoubleSide}`;
      if (!parts.has(key)) parts.set(key, { c: color, tex, vc, opacity, ds: m.side === THREE.DoubleSide, pos: [], nrm: [], uv: [], col: [], rep: m.map ? [m.map.repeat.x, m.map.repeat.y, m.map.offset.x, m.map.offset.y] : null });
      const part = parts.get(key);
      const end = Math.min(grp.start + grp.count, g.index ? g.index.count : P.count);
      for (let t = grp.start; t + 2 < end; t += 3) {
        const tri = [0, 1, 2].map((k) => (g.index ? g.index.getX(t + k) : t + k));
        if (flip) tri.reverse();
        // a zero-area triangle draws nothing and has no normal: leave it out (see cleanTris); a corner with no
        // normal of its own takes the face's
        tri.forEach((i, k) => corner[k].fromBufferAttribute(P, i).applyMatrix4(W));
        e1.subVectors(corner[1], corner[0]); e2.subVectors(corner[2], corner[0]);
        face.crossVectors(e1, e2);
        if (!(face.length() > 1e-6 * Math.max(e1.lengthSq(), e2.lengthSq()))) continue;
        face.normalize();
        for (const [k, i] of tri.entries()) {
          part.pos.push(corner[k].x, corner[k].y, corner[k].z);
          v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
          if (!(v.lengthSq() > 0.25)) v.copy(face);
          part.nrm.push(v.x, v.y, v.z);
          if (part.tex) { const [rx, ry, ox, oy] = part.rep; part.uv.push(T.getX(i) * rx + ox, T.getY(i) * ry + oy); }
          if (vc) part.col.push(K.getX(i), K.getY(i), K.getZ(i));
        }
        tris++;
      }
      if (tris > MODEL_LIMITS.tris) throw new Error(`The model has more than ${MODEL_LIMITS.tris.toLocaleString()} triangles. Simplify it in a 3D editor first (in Blender: the Decimate modifier)`);
    }
  });
  if (!tris) throw new Error('The file has no meshes');
  // size and place it: stood on y = 0, centred on x/z, `height` metres tall
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts.values()) for (let i = 0; i < p.pos.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p.pos[i + a]); hi[a] = Math.max(hi[a], p.pos[i + a]); }
  const span = Math.max(hi[1] - lo[1], 1e-6);
  const s = (opts.height > 0 ? opts.height : span) / span;
  const off = [-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2];
  const bb = [0, 1, 2].map((a) => r4((lo[a] + off[a]) * s)).concat([0, 1, 2].map((a) => r4((hi[a] + off[a]) * s)));
  for (let a = 0; a < 3; a++) if (bb[a + 3] - bb[a] < 0.001) { bb[a] -= 0.0005; bb[a + 3] += 0.0005; }
  const out = { name: String(opts.name || 'Model').slice(0, 40), bb, parts: [] };
  for (const p of parts.values()) {
    if (!p.pos.length) continue;
    out.parts.push(encodePart(p, (x, a) => (x + off[a]) * s, bb));
    if (out.parts.length >= MODEL_LIMITS.parts) break;
  }
  return out;
}
const r4 = (v) => Math.round(v * 10000) / 10000;

// quantises a part and welds identical vertices (OBJ files come unindexed)
function encodePart(p, place, bb) {
  const n = p.pos.length / 3;
  let ur = null;
  if (p.tex) {
    ur = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.uv.length; i += 2) { ur[0] = Math.min(ur[0], p.uv[i]); ur[1] = Math.min(ur[1], p.uv[i + 1]); ur[2] = Math.max(ur[2], p.uv[i]); ur[3] = Math.max(ur[3], p.uv[i + 1]); }
    ur = ur.map(r4);
    if (ur[2] - ur[0] < 1e-4) ur[2] = ur[0] + 1e-4;
    if (ur[3] - ur[1] < 1e-4) ur[3] = ur[1] + 1e-4;
  }
  const q = (x, a) => Math.max(0, Math.min(65535, Math.round((place(x, a) - bb[a]) / (bb[a + 3] - bb[a]) * 65535)));
  const map = new Map(), P = [], N = [], UV = [], K = [], I = [];
  const vert = new Array(n);
  for (let v = 0; v < n; v++) {
    const qx = q(p.pos[v * 3], 0), qy = q(p.pos[v * 3 + 1], 1), qz = q(p.pos[v * 3 + 2], 2);
    const nx = Math.round(p.nrm[v * 3] * 127), ny = Math.round(p.nrm[v * 3 + 1] * 127), nz = Math.round(p.nrm[v * 3 + 2] * 127);
    let key = `${qx},${qy},${qz},${nx},${ny},${nz}`, uu = 0, vv = 0, r = 0, g = 0, b = 0;
    if (ur) {
      uu = Math.max(0, Math.min(65535, Math.round((p.uv[v * 2] - ur[0]) / (ur[2] - ur[0]) * 65535)));
      vv = Math.max(0, Math.min(65535, Math.round((p.uv[v * 2 + 1] - ur[1]) / (ur[3] - ur[1]) * 65535)));
      key += `,${uu},${vv}`;
    }
    if (p.vc) {
      r = Math.round(Math.min(1, Math.max(0, p.col[v * 3])) * 255); g = Math.round(Math.min(1, Math.max(0, p.col[v * 3 + 1])) * 255); b = Math.round(Math.min(1, Math.max(0, p.col[v * 3 + 2])) * 255);
      key += `,${r},${g},${b}`;
    }
    let id = map.get(key);
    if (id === undefined) {
      id = P.length / 3; map.set(key, id);
      P.push(qx, qy, qz); N.push(nx, ny, nz);
      if (ur) UV.push(uu, vv);
      if (p.vc) K.push(r, g, b);
    }
    vert[v] = id;
  }
  for (let t = 0; t < n; t += 3) {
    const a = vert[t], b = vert[t + 1], c = vert[t + 2];
    if (a !== b && b !== c && a !== c) I.push(a, b, c);
  }
  const wide = P.length / 3 > 65536;
  const part = {
    c: p.c, p: toB64(new Uint8Array(new Uint16Array(P).buffer)), n: toB64(new Uint8Array(new Int8Array(N).buffer)),
    i: toB64(new Uint8Array((wide ? new Uint32Array(I) : new Uint16Array(I)).buffer)),
  };
  if (wide) part.w = 4;
  if (ur) { part.u = toB64(new Uint8Array(new Uint16Array(UV).buffer)); part.ur = ur; part.t = p.tex.url; if (p.tex.alpha) part.a = 1; }
  if (p.vc) part.k = toB64(new Uint8Array(K));
  if (p.opacity < 1) part.o = p.opacity;
  if (p.ds) part.s = 1;
  return part;
}

// A texture as a data URL (at most texSize px a side; PNG if it has see-through pixels, else JPEG), cached per image.
function textureData(tex, cache) {
  const img = tex.image;
  if (!img) return null;
  if (cache.has(img)) return cache.get(img);
  let out = null;
  try {
    const w = img.width, h = img.height;
    if (w > 0 && h > 0) {
      const k = Math.min(1, MODEL_LIMITS.texSize / Math.max(w, h));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
      const ctx = cv.getContext('2d');
      let src = img;
      if (img.data) {           // raw pixels (TGA)
        const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
        const rgba = img.data.length === w * h * 4 ? new Uint8ClampedArray(img.data) : null;
        if (!rgba) return null;
        c2.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
        src = c2;
      }
      // textures loaded flipped are stored the way the GPU sees them; others (raw data) are flipped here so every
      // stored image loads the same way (an <img>, flipY on)
      if (tex.flipY === false) { ctx.translate(0, cv.height); ctx.scale(1, -1); }
      ctx.drawImage(src, 0, 0, cv.width, cv.height);
      const px = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let clear = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] < 128) clear++;
      const alpha = clear > px.length / 4 * 0.005;
      const url = alpha ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.85);
      if (url.length <= MODEL_LIMITS.texChars) out = { url, alpha };
    }
  } catch (_) { out = null; }
  cache.set(img, out);
  return out;
}

// ------------------------------------------------------------------ storage (IndexedDB)
// Two stores: 'meta' {id, name, tris, lib, added} (lib: shown in the editor's My models) and 'data' {id, m}. Saved
// levels in localStorage only name the models they use; the models themselves live here (they're too big for
// localStorage). Levels exported to a file or sent to LAN players carry their models in full.
let _db = null;
function db() {
  return (_db ||= new Promise((res, rej) => {
    const r = indexedDB.open('fp-models', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('data', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { _db = null; rej(r.error); };
  }));
}
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function tx(stores, mode, fn) {
  const d = await db(), t = d.transaction(stores, mode);
  const done = new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Storage aborted')); });
  const out = await fn(...stores.map((s) => t.objectStore(s)));
  await done;
  return out;
}
export const ModelStore = {
  // the editor's library, newest first
  async list() {
    const all = await tx(['meta'], 'readonly', (m) => req(m.getAll()));
    return all.filter((e) => e.lib).sort((a, b) => b.added - a.added);
  },
  async get(id) {
    const r = await tx(['data'], 'readonly', (d) => req(d.get(id)));
    return r?.m || null;
  },
  async has(id) { return !!(await tx(['meta'], 'readonly', (m) => req(m.get(id)))); },
  // stores a model (lib: also list it in My models)
  async put(id, m, lib) {
    await tx(['meta', 'data'], 'readwrite', async (meta, data) => {
      const old = await req(meta.get(id));
      meta.put({ id, name: m.name, tris: modelTris(m), lib: !!(lib || old?.lib), added: old?.added || Date.now() });
      if (!old) data.put({ id, m });
    });
  },
  // hides it from My models (saved levels that use it still find it)
  async unlist(id) {
    await tx(['meta'], 'readwrite', async (meta) => { const e = await req(meta.get(id)); if (e) { e.lib = false; meta.put(e); } });
  },
  async rename(id, name) {
    await tx(['meta'], 'readwrite', async (meta) => { const e = await req(meta.get(id)); if (e) { e.name = String(name).slice(0, 40); meta.put(e); } });
  },
};
