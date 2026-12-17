// Trees, rocks and plants the Kenney packs don't cover: dead trees, birches, fallen trunks, boulder sets,
// reeds, ferns, hedges. Rocks are jittered icosahedra (20 or 80 faces).
import { C, model, shade, rng, TAU } from './kit.js';

// a branch fan: `n` branches from (0, y0, 0) up and out, each with a smaller fork
const branches = (b, n, y0, len, col, seed, t = 0.12) => {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r() * 0.6, up = 0.5 + r() * 0.5, L = len * (0.7 + r() * 0.5);
    const tip = [Math.cos(a) * L * (1 - up * 0.5), y0 + L * up, Math.sin(a) * L * (1 - up * 0.5)];
    b.beam([0, y0, 0], tip, t, col, { round: true, seg: 5 });
    const a2 = a + (r() - 0.5) * 1.6, L2 = L * 0.45;
    b.beam(tip, [tip[0] + Math.cos(a2) * L2, tip[1] + L2 * 0.6, tip[2] + Math.sin(a2) * L2], t * 0.6, col, { round: true, seg: 4 });
  }
};
const leafBlob = (b, r, col, x, y, z, seed) => b.rock(r, col, x, y, z, { seed, jitter: 0.35, detail: 0 });

const ROCKS = [
  ['boulder_grey_a', 'Grey boulder A', 1.0, 0.8, 1.2, C.stone, 1], ['boulder_grey_b', 'Grey boulder B', 1.6, 1.1, 1.3, C.stone, 2],
  ['boulder_grey_c', 'Grey boulder C', 2.4, 1.5, 2.0, shade(C.stone, 0.9), 3], ['boulder_sand_a', 'Sandstone boulder', 1.4, 1.0, 1.2, C.sand, 4],
  ['boulder_sand_b', 'Large sandstone boulder', 2.6, 1.7, 2.2, shade(C.sand, 0.92), 5], ['boulder_dark', 'Dark boulder', 1.8, 1.3, 1.5, C.greyDark, 6],
  ['rock_flat_grey', 'Flat rock', 2.0, 0.45, 1.6, C.stone, 7], ['rock_tall_grey', 'Standing rock', 0.9, 2.2, 0.8, C.stone, 8],
];

export default [
  { id: 'tree_dead', name: 'Dead tree', cat: 'Trees', tags: 'tree dead bare branches spooky', collide: 'shape',
    build: model((b) => { b.cyl(0.18, 3.2, C.bark, 0, 0, 0, { r2: 0.1, seg: 6 }); branches(b, 5, 2.4, 1.8, C.bark, 3); branches(b, 3, 1.5, 1.2, C.bark, 9, 0.09); }) },
  { id: 'tree_dead_tall', name: 'Tall dead tree', cat: 'Trees', tags: 'tree dead bare branches tall', collide: 'shape',
    build: model((b) => { b.cyl(0.25, 5.5, shade(C.bark, 0.85), 0, 0, 0, { r2: 0.1, seg: 6 }); branches(b, 6, 4.2, 2.2, shade(C.bark, 0.85), 4); branches(b, 4, 2.8, 1.6, shade(C.bark, 0.85), 11, 0.1); }) },
  { id: 'tree_dead_snag', name: 'Broken dead trunk', cat: 'Trees', tags: 'tree dead snag broken trunk', collide: 'shape', tier: 'M',
    build: model((b) => { b.cyl(0.3, 3.0, C.bark, 0, 0, 0, { r2: 0.22, seg: 6 }); b.cone(0.22, 0.6, C.woodLight, 0, 3.0, 0, { seg: 6, rz: 0.3 }); branches(b, 2, 1.8, 0.9, C.bark, 21, 0.1); for (let i = 0; i < 4; i++) b.beam([0, 0.2, 0], [Math.cos(i * 1.6) * 0.7, 0, Math.sin(i * 1.6) * 0.7], 0.14, C.bark, { round: true, seg: 5 }); }) },
  { id: 'tree_birch', name: 'Birch', cat: 'Trees', tags: 'tree birch deciduous', collide: 'shape',
    build: model((b) => { b.cyl(0.13, 5, C.offwhite, 0, 0, 0, { r2: 0.07, seg: 6 }); for (let i = 0; i < 5; i++) b.box(0.27, 0.06, 0.27, C.black, 0, 0.6 + i * 0.85, 0, { ry: i, sx: 0.9 }); const r = rng(31); for (let i = 0; i < 5; i++) leafBlob(b, 0.8 + r() * 0.4, i % 2 ? C.leafLight : C.leaf, (r() - 0.5) * 1.4, 3.0 + i * 0.5, (r() - 0.5) * 1.4, 40 + i); }) },
  { id: 'tree_broadleaf', name: 'Broadleaf tree', cat: 'Trees', tags: 'tree deciduous oak broadleaf', collide: 'shape',
    build: model((b) => { b.cyl(0.32, 3, C.bark, 0, 0, 0, { r2: 0.22, seg: 7 }); branches(b, 4, 2.4, 1.2, C.bark, 51, 0.16); const r = rng(52); for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; leafBlob(b, 1.3 + r() * 0.5, [C.leaf, C.leafDark, C.leafLight][i % 3], Math.cos(a) * 1.4, 3.3 + r() * 1.2, Math.sin(a) * 1.4, 60 + i); } leafBlob(b, 1.7, C.leaf, 0, 4.2, 0, 70); }) },
  { id: 'tree_autumn_maple', name: 'Autumn tree', cat: 'Trees', tags: 'tree autumn fall deciduous orange', collide: 'shape',
    build: model((b) => { b.cyl(0.25, 2.6, C.bark, 0, 0, 0, { r2: 0.16, seg: 7 }); const r = rng(81); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; leafBlob(b, 1.1 + r() * 0.4, [C.orange, C.red, C.yellow][i % 3], Math.cos(a) * 1.1, 2.6 + r() * 1.0, Math.sin(a) * 1.1, 90 + i); } leafBlob(b, 1.4, C.orange, 0, 3.6, 0, 99); }) },
  { id: 'tree_conifer_dark', name: 'Dark spruce', cat: 'Trees', tags: 'tree spruce conifer pine dark', collide: 'shape',
    build: model((b) => { b.cyl(0.18, 1.2, C.bark, 0, 0, 0, { seg: 6 }); for (let i = 0; i < 5; i++) b.cone(1.9 - i * 0.32, 2.0 - i * 0.15, shade(C.leafDark, 0.9 + i * 0.04), 0, 0.9 + i * 1.25, 0, { seg: 7, ry: i * 0.4 }); }) },
  { id: 'tree_cypress_tall', name: 'Italian cypress', cat: 'Trees', tags: 'tree cypress conifer tall mediterranean', collide: 'box',
    build: model((b) => { b.cyl(0.12, 0.6, C.bark, 0, 0, 0, { seg: 6 }); b.lathe([[0.0, 0], [0.55, 0.6], [0.75, 2.5], [0.6, 5], [0.25, 6.6], [0, 7.2]], C.leafDark, 0, 0.4, 0, { seg: 7 }); }) },
  { id: 'tree_sapling', name: 'Sapling', cat: 'Trees', tags: 'tree young sapling small', collide: 'none', tier: 'M',
    build: model((b) => { b.cyl(0.04, 1.6, C.bark, 0, 0, 0, { seg: 5 }); b.cyl(0.02, 1.4, C.woodLight, 0.15, 0, 0, { seg: 4 }); b.box(0.3, 0.03, 0.03, C.woodLight, 0.07, 0.9, 0); leafBlob(b, 0.45, C.leafLight, 0, 1.4, 0, 101); leafBlob(b, 0.3, C.leaf, 0.2, 1.2, 0.1, 102); }) },
  { id: 'tree_fallen', name: 'Fallen tree', cat: 'Trees', tags: 'tree fallen log trunk roots', collide: 'shape',
    build: model((b) => { b.hcyl(0.35, 6, C.bark, 0, 0.32, 0, { r2: 0.2, seg: 7 }); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; b.beam([-3, 0.32, 0], [-3.3, 0.32 + Math.cos(a) * 0.9, Math.sin(a) * 0.9], 0.14, C.bark, { round: true, seg: 4 }); } for (let i = 0; i < 4; i++) b.beam([0.5 + i * 0.6, 0.4, 0], [1.0 + i * 0.6, 0.9 + (i % 2) * 0.3, (i % 2 ? 1 : -1) * 0.7], 0.08, C.bark, { round: true, seg: 4 }); b.cyl(0.36, 0.02, C.woodLight, 3.0, 0.32, 0, { rz: Math.PI / 2, seg: 7, centre: true, r2: 0.2 }); }) },
  { id: 'log_pile_cut', name: 'Cut log pile', cat: 'Trees', tags: 'logs pile timber cut', collide: 'shape',
    build: model((b) => { let n = 0; for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) { const x = (i - (3 - row) / 2) * 0.48; b.hcyl(0.24, 3.5, n++ % 2 ? C.bark : shade(C.bark, 0.85), x, 0.24 + row * 0.42, 0, { axis: 'z', seg: 7 }); } }) },
  { id: 'stump_axe', name: 'Chopping block', cat: 'Rural & Farm', tags: 'stump chopping block axe firewood', collide: 'box',
    build: model((b) => { b.cyl(0.3, 0.5, C.bark, 0, 0, 0, { seg: 8 }); b.cyl(0.28, 0.01, C.woodLight, 0, 0.5, 0, { seg: 8 }); b.box(0.04, 0.12, 0.16, C.steel, 0.05, 0.48, 0, { rz: 0.2 }); b.beam([0.05, 0.55, 0], [0.4, 0.95, 0.05], 0.035, C.woodLight, { round: true }); }) },
  ...ROCKS.map(([id, name, w, h, d, col, seed]) => ({
    id, name, cat: 'Rocks', tags: 'rock boulder stone', collide: 'shape',
    build: model((b) => { b.rock(0.5, col, 0, 0, 0, { seed: seed * 7, sx: w, sy: h, sz: d, detail: 1, jitter: 0.3, flat: 0.35 }); }),
  })),
  { id: 'rock_cluster', name: 'Rock cluster', cat: 'Rocks', tags: 'rocks cluster stones group', collide: 'shape',
    build: model((b) => { const r = rng(17); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, s = 0.4 + r() * 0.5; b.rock(s, shade(C.stone, 0.85 + r() * 0.3), Math.cos(a) * 0.9 * r(), 0, Math.sin(a) * 0.9 * r(), { seed: 200 + i, sx: 1.2, sy: 0.8, sz: 1.0, flat: s * 0.5 }); } }) },
  { id: 'pebbles', name: 'Pebbles', cat: 'Rocks', tags: 'pebbles stones small scatter', collide: 'none', tier: 'S',
    build: model((b) => { const r = rng(23); for (let i = 0; i < 9; i++) b.rock(0.06 + r() * 0.08, shade(C.stone, 0.8 + r() * 0.4), (r() - 0.5) * 1.2, 0, (r() - 0.5) * 1.2, { seed: 300 + i, sy: 0.6 }); }) },
  { id: 'rock_slab_layered', name: 'Layered rock shelf', cat: 'Rocks', tags: 'rock shelf ledge layered sandstone', collide: 'shape',
    build: model((b) => { for (let i = 0; i < 4; i++) b.rock(1, shade(C.sand, 0.85 + i * 0.06), (i % 2) * 0.3, i * 0.45, 0, { seed: 400 + i, sx: 2.6 - i * 0.4, sy: 0.32, sz: 1.8 - i * 0.25, jitter: 0.25 }); }) },
  { id: 'scree', name: 'Scree pile', cat: 'Rocks', tags: 'scree rubble rocks pile slope', collide: 'shape',
    build: model((b) => { b.rock(1, C.stone, 0, 0, 0, { seed: 501, sx: 1.8, sy: 0.7, sz: 1.5, detail: 1, flat: 0.1, jitter: 0.35 }); const r = rng(5); for (let i = 0; i < 7; i++) b.rock(0.18 + r() * 0.15, shade(C.stone, 0.85 + r() * 0.3), (r() - 0.5) * 3.2, 0, (r() - 0.5) * 2.6, { seed: 510 + i }); }) },
  { id: 'reeds', name: 'Reeds', cat: 'Plants', tags: 'reeds rushes water marsh', collide: 'none', tier: 'S',
    build: model((b) => { const r = rng(61); for (let i = 0; i < 14; i++) { const x = (r() - 0.5) * 0.7, z = (r() - 0.5) * 0.7, h = 1.0 + r() * 0.8; b.beam([x, 0, z], [x + (r() - 0.5) * 0.3, h, z + (r() - 0.5) * 0.3], 0.025, i % 3 ? C.grass : C.hay); if (i % 4 === 0) b.cyl(0.03, 0.15, C.woodDark, x, h - 0.2, z, { seg: 4 }); } }) },
  { id: 'grass_tall', name: 'Tall grass', cat: 'Plants', tags: 'grass tall meadow', collide: 'none', tier: 'S',
    build: model((b) => { const r = rng(71); for (let i = 0; i < 16; i++) { const a = r() * TAU, x = Math.cos(a) * r() * 0.4, z = Math.sin(a) * r() * 0.4; b.cone(0.05, 0.6 + r() * 0.5, i % 2 ? C.grass : shade(C.grass, 0.8), x, 0, z, { seg: 3, rx: (r() - 0.5) * 0.5, rz: (r() - 0.5) * 0.5 }); } }) },
  { id: 'grass_dry', name: 'Dry grass', cat: 'Plants', tags: 'grass dry desert savanna', collide: 'none', tier: 'S',
    build: model((b) => { const r = rng(73); for (let i = 0; i < 14; i++) { const a = r() * TAU, x = Math.cos(a) * r() * 0.35, z = Math.sin(a) * r() * 0.35; b.cone(0.05, 0.4 + r() * 0.4, i % 2 ? C.hay : C.khaki, x, 0, z, { seg: 3, rx: (r() - 0.5) * 0.8, rz: (r() - 0.5) * 0.8 }); } }) },
  { id: 'fern_large', name: 'Large fern', cat: 'Plants', tags: 'fern plant forest undergrowth', collide: 'none', tier: 'S',
    build: model((b) => { for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; const s = b.sub(0, 0.05, 0, a).sub(0, 0, 0, 0, { rz: 0.55 }); s.extrude([[0, 0], [0.35, 0.18], [0.9, 0.12], [0.35, -0.1]], 0.01, i % 2 ? C.leaf : C.leafLight, 0, 0, 0, { rx: -Math.PI / 2, ds: true }); } }) },
  { id: 'bush_dense', name: 'Dense bush', cat: 'Plants', tags: 'bush shrub dense', collide: 'box',
    build: model((b) => { const r = rng(91); for (let i = 0; i < 5; i++) leafBlob(b, 0.5 + r() * 0.25, [C.leaf, C.leafDark, C.leafLight][i % 3], (r() - 0.5) * 0.9, 0.2 + r() * 0.3, (r() - 0.5) * 0.9, 900 + i); }) },
  { id: 'bush_dry', name: 'Dry scrub', cat: 'Plants', tags: 'bush scrub dry desert dead', collide: 'none',
    build: model((b) => { const r = rng(95); for (let i = 0; i < 10; i++) { const a = r() * TAU, l = 0.4 + r() * 0.4; b.beam([0, 0, 0], [Math.cos(a) * l, 0.3 + r() * 0.5, Math.sin(a) * l], 0.025, C.bark); } for (let i = 0; i < 4; i++) leafBlob(b, 0.25, C.khaki, (r() - 0.5) * 0.7, 0.3 + r() * 0.3, (r() - 0.5) * 0.7, 950 + i); }) },
  { id: 'hedge_box', name: 'Box hedge', cat: 'Plants', tags: 'hedge garden box trimmed', collide: 'shape',
    build: model((b) => { for (let i = 0; i < 3; i++) b.rock(1, i % 2 ? C.leafDark : C.leaf, -1 + i, 0, 0, { seed: 970 + i, sx: 0.62, sy: 0.55, sz: 0.5, jitter: 0.15 }); }) },
  { id: 'flower_bed', name: 'Flower bed', cat: 'Plants', tags: 'flowers bed garden', collide: 'none', tier: 'S',
    build: model((b) => { b.box(1.6, 0.12, 0.6, C.dirt, 0, 0, 0); const r = rng(41); for (let i = 0; i < 10; i++) { const x = -0.6 + (i % 5) * 0.3, z = i < 5 ? -0.14 : 0.14; b.box(0.02, 0.25, 0.02, C.leaf, x, 0.12, z); b.sphere(0.06, [C.red, C.yellow, C.white, 0x9a5aa8][Math.floor(r() * 4)], x, 0.38, z, { w: 4, h: 2 }); } }) },
  { id: 'cactus_saguaro', name: 'Saguaro cactus', cat: 'Plants', tags: 'cactus desert saguaro', collide: 'box',
    build: model((b) => { b.cyl(0.22, 3.2, C.green, 0, 0, 0, { seg: 7 }); b.sphere(0.22, C.green, 0, 3.2, 0, { w: 7, h: 3 }); for (const [s, y, h] of [[1, 1.2, 1.0], [-1, 1.7, 0.8]]) { b.hcyl(0.15, 0.5, C.green, s * 0.4, y, 0, { seg: 6 }); b.cyl(0.15, h, C.green, s * 0.62, y, 0, { seg: 6 }); b.sphere(0.15, C.green, s * 0.62, y + h, 0, { w: 6, h: 3 }); } }) },
  { id: 'palm_shrub', name: 'Palm shrub', cat: 'Plants', tags: 'palm shrub tropical plant', collide: 'none', tier: 'S',
    build: model((b) => { for (let i = 0; i < 8; i++) { const s = b.sub(0, 0.1, 0, i / 8 * TAU).sub(0, 0, 0, 0, { rz: 0.35 + (i % 3) * 0.15 }); s.extrude([[0, 0], [0.4, 0.12], [1.0, 0], [0.4, -0.12]], 0.01, i % 2 ? C.leaf : C.leafLight, 0, 0, 0, { rx: -Math.PI / 2, ds: true }); } }) },
];
