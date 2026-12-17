// Shared helpers for tools/bake-assets.js: a tiny PNG decoder, an OBJ + MTL reader that turns a model into a three.js
// mesh with flat normals and per-face vertex colours (palette textures sampled per face, MTL Kd colours, OBJ vertex
// colours), and the colour/geometry helpers the procedural generators use (tools/assets/generated/*.js).
// Node only, no DOM. Everything is deterministic: same files in -> same geometry out.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as THREE from '../../renderer/src/three.js';

// ------------------------------------------------------------------ PNG (8-bit gray/rgb/rgba/palette, 1-8 bit palette)
export function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8, w = 0, h = 0, depth = 0, type = 0, inter = 0, pal = null, trns = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), kind = buf.toString('latin1', off + 4, off + 8), d = buf.subarray(off + 8, off + 8 + len);
    if (kind === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; type = d[9]; inter = d[12]; }
    else if (kind === 'PLTE') pal = d;
    else if (kind === 'tRNS') trns = d;
    else if (kind === 'IDAT') idat.push(d);
    else if (kind === 'IEND') break;
    off += 12 + len;
  }
  if (inter) throw new Error('interlaced PNG not supported');
  const chans = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (type !== 3 && depth !== 8) throw new Error('PNG bit depth ' + depth + ' not supported');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = Math.max(1, (chans * depth) >> 3), stride = (w * chans * depth + 7) >> 3;
  const img = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = img.subarray(y * stride, (y + 1) * stride), up = y ? img.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp] : 0, b = up ? up[x] : 0, c = up && x >= bpp ? up[x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      row[x] = v & 255;
    }
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, r = y * stride;
    if (type === 3) {
      const bit = x * depth, idx = (img[r + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
      rgba[o] = pal[idx * 3]; rgba[o + 1] = pal[idx * 3 + 1]; rgba[o + 2] = pal[idx * 3 + 2]; rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
    } else {
      const p = r + x * chans;
      if (chans <= 2) { rgba[o] = rgba[o + 1] = rgba[o + 2] = img[p]; rgba[o + 3] = chans === 2 ? img[p + 1] : 255; }
      else { rgba[o] = img[p]; rgba[o + 1] = img[p + 1]; rgba[o + 2] = img[p + 2]; rgba[o + 3] = chans === 4 ? img[p + 3] : 255; }
    }
  }
  return { w, h, rgba };
}

// ------------------------------------------------------------------ colour helpers (sRGB 0..1 in, linear out)
export const toLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const hexRGB = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

const texCache = new Map();
function texture(file) {
  if (!texCache.has(file)) {
    const t = decodePNG(fs.readFileSync(file));
    // average colour of the opaque pixels, for tiled (non-palette) textures
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < t.rgba.length; i += 4) if (t.rgba[i + 3] > 127) { r += t.rgba[i]; g += t.rgba[i + 1]; b += t.rgba[i + 2]; n++; }
    t.avg = n ? [r / n / 255, g / n / 255, b / n / 255] : [0.8, 0.8, 0.8];
    texCache.set(file, t);
  }
  return texCache.get(file);
}
function sample(t, u, v) {
  u -= Math.floor(u); v -= Math.floor(v);
  const x = Math.min(t.w - 1, Math.floor(u * t.w)), y = Math.min(t.h - 1, Math.floor((1 - v) * t.h)), o = (y * t.w + x) * 4;
  return [t.rgba[o] / 255, t.rgba[o + 1] / 255, t.rgba[o + 2] / 255];
}

// ------------------------------------------------------------------ MTL / OBJ
function readMTL(file) {
  const mats = {};
  if (!fs.existsSync(file)) return mats;
  let cur = null;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'newmtl') mats[cur = t.slice(1).join(' ')] = { kd: [1, 1, 1], map: null, d: 1 };
    else if (!cur) continue;
    else if (t[0] === 'Kd') mats[cur].kd = t.slice(1, 4).map(Number);
    else if (t[0] === 'map_Kd') mats[cur].map = path.resolve(path.dirname(file), t.slice(1).join(' ').trim());
    else if (t[0] === 'd') mats[cur].d = Number(t[1]);
    else if (t[0] === 'Tr') mats[cur].d = 1 - Number(t[1]);
  }
  return mats;
}

// Reads an .obj (and its .mtl / textures) into { tris: [{p: [9 floats], c: [r,g,b] sRGB, o: opacity}] }.
// Palette textures (colormap*.png) are sampled at each face's centre; other textures give their average colour.
export function readOBJ(file) {
  const text = fs.readFileSync(file, 'utf8');
  let mats = {};
  const V = [], VC = [], VT = [], tris = [];
  let mat = null;
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'v') { V.push([+t[1], +t[2], +t[3]]); VC.push(t.length >= 7 ? [+t[4], +t[5], +t[6]] : null); }
    else if (t[0] === 'vt') VT.push([+t[1], +t[2]]);
    else if (t[0] === 'mtllib') mats = { ...mats, ...readMTL(path.resolve(path.dirname(file), t.slice(1).join(' '))) };
    else if (t[0] === 'usemtl') mat = mats[t.slice(1).join(' ')] || null;
    else if (t[0] === 'f') {
      const idx = t.slice(1).map((s) => s.split('/').map((x) => (x === '' ? NaN : parseInt(x, 10))));
      const fix = (i, n) => (i < 0 ? n + i : i - 1);
      const vs = idx.map(([a, b]) => ({ v: fix(a, V.length), t: Number.isNaN(b) || b === undefined ? -1 : fix(b, VT.length) }));
      for (let k = 1; k + 1 < vs.length; k++) {
        const f = [vs[0], vs[k], vs[k + 1]];
        const p = f.flatMap((x) => V[x.v]);
        let c = mat ? mat.kd.slice() : [0.8, 0.8, 0.8];
        if (mat?.map && fs.existsSync(mat.map)) {
          const tex = texture(mat.map);
          let tc;
          if (/colormap/i.test(path.basename(mat.map)) && f.every((x) => x.t >= 0)) {
            const u = (VT[f[0].t][0] + VT[f[1].t][0] + VT[f[2].t][0]) / 3, v = (VT[f[0].t][1] + VT[f[1].t][1] + VT[f[2].t][1]) / 3;
            tc = sample(tex, u, v);
          } else tc = tex.avg;
          c = c.map((x, i) => x * tc[i]);
        }
        if (f.every((x) => VC[x.v])) { for (let i = 0; i < 3; i++) c[i] *= (VC[f[0].v][i] + VC[f[1].v][i] + VC[f[2].v][i]) / 3; }
        tris.push({ p, c, o: mat && mat.d < 0.95 ? Math.max(0.2, mat.d) : 1 });
      }
    }
  }
  return { tris };
}

// The files an .obj uses (itself, its .mtl files, their textures), absolute paths.
export function objFiles(file) {
  const out = new Set([file]);
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    if (t[0] !== 'mtllib') continue;
    const mtl = path.resolve(path.dirname(file), t.slice(1).join(' '));
    if (!fs.existsSync(mtl)) continue;
    out.add(mtl);
    for (const m of Object.values(readMTL(mtl))) if (m.map && fs.existsSync(m.map)) out.add(m.map);
  }
  return [...out];
}

// Triangles -> a three.js Group: one mesh per opacity, flat normals, linear vertex colours, white material.
export function trisToGroup(tris) {
  const byO = new Map();
  for (const t of tris) { if (!byO.has(t.o)) byO.set(t.o, []); byO.get(t.o).push(t); }
  const g = new THREE.Group();
  for (const [o, list] of [...byO.entries()].sort((a, b) => b[0] - a[0])) {
    const pos = new Float32Array(list.length * 9), col = new Float32Array(list.length * 9);
    list.forEach((t, i) => {
      pos.set(t.p, i * 9);
      const lc = t.c.map((x) => toLin(Math.min(1, Math.max(0, x))));
      for (let k = 0; k < 3; k++) col.set(lc, i * 9 + k * 3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();      // non-indexed: face normals = flat shading
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true });
    if (o < 1) { mat.transparent = true; mat.opacity = o; }
    g.add(new THREE.Mesh(geo, mat));
  }
  return g;
}

// A three.js scene (any meshes, any materials with flat .color, optional vertex colours) -> triangles, so generated
// models go through exactly the same path as files. Double-sided materials emit each face twice (once per side). Material colours are sRGB hex; userData.noise (0..1) on a mesh
// or a parent varies each facet's brightness a little (the game's vnoise look) from a deterministic hash.
export function sceneToTris(root) {
  root.updateMatrixWorld(true);
  const tris = [], v = new THREE.Vector3();
  let meshNo = 0;
  root.traverse((o) => {
    if (!o.isMesh || o.visible === false) return;
    meshNo++;
    let noise = 0;
    for (let p = o; p; p = p.parent) if (p.userData.noise !== undefined) { noise = p.userData.noise; break; }
    const g = o.geometry, P = g.attributes.position, K = g.attributes.color;
    const mats = [].concat(o.material);
    const flip = o.matrixWorld.determinant() < 0;
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : P.count, materialIndex: 0 }];
    for (const grp of groups) {
      const m = mats[grp.materialIndex] || mats[0];
      const base = m.userData.srgb || hexRGB(m.color.getHex(THREE.SRGBColorSpace));
      const end = Math.min(grp.start + grp.count, g.index ? g.index.count : P.count);
      for (let t = grp.start; t + 2 < end; t += 3) {
        const ids = [0, 1, 2].map((k) => (g.index ? g.index.getX(t + k) : t + k));
        if (flip) ids.reverse();
        const p = [];
        for (const i of ids) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); p.push(v.x, v.y, v.z); }
        // skip degenerate faces
        const ax = p[3] - p[0], ay = p[4] - p[1], az = p[5] - p[2], bx = p[6] - p[0], by = p[7] - p[1], bz = p[8] - p[2];
        const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
        if (cx * cx + cy * cy + cz * cz < 1e-14) continue;
        let c = base.slice();
        if (K) c = c.map((x, k) => x * (K.getComponent(ids[0], k) + K.getComponent(ids[1], k) + K.getComponent(ids[2], k)) / 3);
        // same shade for coplanar faces of one primitive (so its quads stay welded), different per facet
        if (noise) { const L = Math.hypot(cx, cy, cz), key = meshNo * 7919 + Math.round(cx / L * 8) * 289 + Math.round(cy / L * 8) * 17 + Math.round(cz / L * 8); const n = 1 + noise * (hashUnit(key) - 0.5); c = c.map((x) => x * n); }
        const op = m.transparent && m.opacity < 0.95 ? Math.round(m.opacity * 100) / 100 : 1;
        tris.push({ p, c, o: op });
        if (m.side === THREE.DoubleSide) tris.push({ p: [p[0], p[1], p[2], p[6], p[7], p[8], p[3], p[4], p[5]], c, o: op });
      }
    }
  });
  return tris;
}
function hashUnit(i) { let h = Math.imul(i ^ 0x9e3779b9, 2654435761); h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; return (h >>> 0) / 4294967296; }

// ------------------------------------------------------------------ colour grade for downloaded packs
// Kenney's palettes are bright and saturated (teal leaves, orange bark); the game is muted. In HSL: saturated
// mid-dark teals/cyans (foliage, grass) turn foliage green, then saturation (blues and blue-greys twice as much)
// and lightness are scaled down. c: [r, g, b] sRGB 0..1. o: { sat (default 0.5), light (default 0.92), foliage (default true) }.
export function grade(c, o = {}) {
  const [r, g, b] = c, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = 0;
  if (d > 1e-6) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  if ((o.foliage ?? true) && h >= 140 && h <= 200 && s > 0.35 && l < 0.65) h = 92 + (h - 140) * 0.25;
  s = Math.min(1, s * (o.sat ?? 0.5) * (h > 180 && h < 250 ? 0.5 : 1));   // Kenney greys are bluish
  const L = Math.min(1, l * (o.light ?? 0.92));
  const C2 = (1 - Math.abs(2 * L - 1)) * s, X = C2 * (1 - Math.abs(((h / 60) % 2) - 1)), m = L - C2 / 2;
  const [a, bb, cc] = h < 60 ? [C2, X, 0] : h < 120 ? [X, C2, 0] : h < 180 ? [0, C2, X] : h < 240 ? [0, X, C2] : h < 300 ? [X, 0, C2] : [C2, 0, X];
  return [a + m, bb + m, cc + m];
}
