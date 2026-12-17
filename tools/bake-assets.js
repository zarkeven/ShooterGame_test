// Builds the level editor's built-in model library, renderer/src/assetlib.js, from
//   tools/assets/packs.js      downloaded CC0 models (.obj + .mtl + palette .png in tools/assets/src/<pack>/)
//   tools/assets/generated/    procedural models (three.js groups built from primitives)
// Every model goes through the same path: triangles -> flat normals + per-face vertex colours (downloaded models
// colour-graded to the game's muted palette, lib.js grade) -> usermodels.js bakeModel (metres, standing on y = 0, centred on x/z) -> sanitizeModel. Low poly is enforced: a model over its
// tier's triangle budget is skipped with a logged reason. Deterministic: same inputs give a byte-identical file.
//
//   node tools/bake-assets.js            bake (copies any missing source file from tools/assets/downloads/ first)
//   node tools/bake-assets.js --check    bake to memory and compare with the current assetlib.js (exit 1 if different)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bakeModel, sanitizeModel, modelTris } from '../renderer/src/usermodels.js';
import { readOBJ, objFiles, trisToGroup, sceneToTris, grade } from './assets/lib.js';
import { PACKS } from './assets/packs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'tools/assets');
const OUT = path.join(ROOT, 'renderer/src/assetlib.js');

// display order, key prefix, default tier
export const CATS = [
  ['Furniture', 'furniture', 'M'], ['Kitchen & Bath', 'kitchen', 'M'], ['Office & Electronics', 'office', 'S'],
  ['Decor & Lighting', 'decor', 'S'], ['Clutter', 'clutter', 'S'], ['Food', 'food', 'S'], ['Industrial', 'industrial', 'M'],
  ['Military', 'military', 'M'], ['Street', 'street', 'M'], ['Signs & Traffic', 'signs', 'S'], ['Fences & Walls', 'fences', 'M'],
  ['Structures', 'structures', 'L'], ['Vehicles', 'vehicles', 'L'], ['Debris & Wrecks', 'debris', 'M'], ['Trees', 'trees', 'L'],
  ['Rocks', 'rocks', 'M'], ['Plants', 'plants', 'M'], ['Rural & Farm', 'rural', 'M'], ['Graveyard & Monuments', 'monuments', 'M'],
  ['Docks & Water', 'docks', 'M'],
];
export const TIER = { S: 300, M: 800, L: 2000 };   // triangle budgets; nothing may exceed HARD_CAP
export const HARD_CAP = 2500;
const CAT = new Map(CATS.map(([name, slug, tier]) => [name, { slug, tier }]));
const COLLIDE = new Set(['shape', 'box', 'none']);

const log = [];
const skip = (key, why) => log.push(`skip ${key}: ${why}`);

// ------------------------------------------------------------------ sources
function packSource(pack, file) {
  const src = path.join(ASSETS, 'src', pack, file + '.obj');
  if (fs.existsSync(src)) return src;
  const dlDir = path.join(ASSETS, 'downloads', pack, 'x', 'Models', 'OBJ format');
  const dl = path.join(dlDir, file + '.obj');
  if (!fs.existsSync(dl)) throw new Error(`missing ${pack}/${file}.obj (not in tools/assets/src or downloads)`);
  for (const f of objFiles(dl)) {
    const to = path.join(ASSETS, 'src', pack, path.relative(dlDir, f));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (!fs.existsSync(to)) fs.copyFileSync(f, to);
  }
  return src;
}

function packEntries() {
  const out = [];
  for (const [pack, P] of Object.entries(PACKS)) {
    for (const line of P.items.split('\n')) {
      if (!line.trim() || line.trim().startsWith('#')) continue;
      const [file, id, name, cat, collide, size, tags, tier] = line.split('|').map((s) => s.trim());
      out.push({
        id, name, cat, collide, tags: tags.split(/\s+/), tier, src: `${P.name} (CC0)`,
        size: size.startsWith('s') ? { scale: +size.slice(1) } : { height: +size },
        tris: () => readOBJ(packSource(pack, file)).tris.map((t) => ({ ...t, c: grade(t.c, P.grade) })),
      });
    }
  }
  return out;
}

async function generatedEntries() {
  const dir = path.join(ASSETS, 'generated');
  const out = [];
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'kit.js').sort()) {
    const mod = await import(pathToFileURL(path.join(dir, f)).href);
    for (const a of mod.default) {
      out.push({ ...a, tags: a.tags.split(/\s+/), src: 'Generated', size: {}, tris: () => sceneToTris(a.build()) });
    }
  }
  return out;
}

// ------------------------------------------------------------------ bake
function bakeEntry(e) {
  const c = CAT.get(e.cat);
  if (!c) throw new Error(`${e.id}: unknown category ${e.cat}`);
  if (!COLLIDE.has(e.collide)) throw new Error(`${e.id}: bad collide ${e.collide}`);
  const key = `${c.slug}/${e.id}`;
  if (!/^[a-z0-9_/-]+$/.test(key)) throw new Error(`bad key ${key}`);
  const tier = e.tier || c.tier;
  const budget = Math.min(TIER[tier], HARD_CAP);
  const tris = e.tris();
  if (!tris.length) { skip(key, 'no triangles'); return null; }
  if (tris.length > budget * 1.02) { skip(key, `${tris.length} tris > ${tier} budget ${budget}`); return null; }
  let height = e.size.height;
  if (e.size.scale) {
    let lo = Infinity, hi = -Infinity;
    for (const t of tris) for (let i = 1; i < 9; i += 3) { lo = Math.min(lo, t.p[i]); hi = Math.max(hi, t.p[i]); }
    height = Math.max(hi - lo, 1e-6) * e.size.scale;
  }
  const raw = bakeModel(trisToGroup(tris), { name: e.name, height });
  const m = sanitizeModel(raw);
  if (JSON.stringify(m) !== JSON.stringify(raw)) throw new Error(`${key}: sanitizeModel changed the model`);
  const n = modelTris(m);
  if (n > budget) { skip(key, `${n} tris > ${tier} budget ${budget}`); return null; }
  return { key, name: e.name, cat: e.cat, tags: e.tags, collide: e.collide, src: e.src, m, _tier: tier, _tris: n };
}

export async function bakeAll() {
  const entries = [...packEntries(), ...(await generatedEntries())];
  const out = [], keys = new Set();
  for (const e of entries) {
    const a = bakeEntry(e);
    if (!a) continue;
    if (keys.has(a.key)) throw new Error(`duplicate key ${a.key}`);
    keys.add(a.key);
    out.push(a);
  }
  const order = new Map(CATS.map(([n], i) => [n, i]));
  out.sort((a, b) => order.get(a.cat) - order.get(b.cat) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return out;
}

export function render(list) {
  const cats = CATS.map(([n]) => n).filter((n) => list.some((a) => a.cat === n));
  const lines = [
    '// GENERATED by tools/bake-assets.js: do not edit. Built-in low-poly model library for the level editor.',
    '// Sources: tools/assets/ (downloaded CC0 packs listed in tools/assets/CREDITS.md, plus procedural models).',
    `export const ASSET_CATS = ${JSON.stringify(cats)};`,
    'export const ASSETS = [',
  ];
  for (const { _tier, _tris, ...a } of list) lines.push(JSON.stringify(a) + ',');
  lines.push('];', '');
  return lines.join('\n');
}

// ------------------------------------------------------------------ main
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = await bakeAll();
  const text = render(list);
  for (const l of log) console.log(l);
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === text;
    console.log(same ? 'assetlib.js is up to date' : 'assetlib.js differs from a fresh bake');
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(OUT, text);
  const per = new Map();
  for (const a of list) per.set(a.cat, (per.get(a.cat) || 0) + 1);
  console.log(`${list.length} models, ${(text.length / 1048576).toFixed(2)} MB -> ${path.relative(ROOT, OUT)}`);
  for (const [c, n] of per) console.log(`  ${c.padEnd(24)} ${n}`);
}
