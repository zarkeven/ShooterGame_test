// Military / fortification props: sandbags, hesco, hedgehogs, wire, ammo crates, tents, nets, towers, checkpoints.
import { C, model, shade, rng, TAU } from './kit.js';

// one sandbag: a squashed 6-sided box, slightly varied
const bag = (b, x, y, z, ry, col = C.khaki, seed = 1) => {
  const r = rng(seed);
  b.cyl(0.16, 0.14, shade(col, 0.92 + r() * 0.16), x, y, z, { seg: 6, sx: 1.9 + r() * 0.2, sz: 1, ry: ry + Math.PI / 6 });
};
// a straight row of sandbags, `n` bags long, `rows` high, staggered
const bagWall = (b, n, rows, col = C.khaki, seed = 1) => {
  let s = seed;
  for (let r = 0; r < rows; r++) for (let i = 0; i < n - (r % 2); i++) bag(b, (i - (n - 1) / 2 + (r % 2) * 0.5) * 0.55, r * 0.14, 0, 0, col, s++);
};
const hesco = (b, x, z, w = 1.0, h = 1.0, col = C.sand) => {
  b.box(w - 0.04, h - 0.02, w - 0.04, col, x, 0, z);
  b.box(w - 0.1, 0.02, w - 0.1, C.dirt, x, h - 0.02, z);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const t = -w / 2 + (i * w) / 2; b.box(0.025, h, 0.025, C.steelDark, x + t, 0, z + s * w / 2); b.box(0.025, h, 0.025, C.steelDark, x + s * w / 2, 0, z + t); }
  for (const y of [0.02, h / 2, h - 0.03]) for (const s of [-1, 1]) { b.box(w, 0.025, 0.025, C.steelDark, x, y, z + s * w / 2); b.box(0.025, 0.025, w, C.steelDark, x + s * w / 2, y, z); }
};
const crate = (b, w, h, d, col, x = 0, y = 0, z = 0, ry = 0) => {
  const s = b.sub(x, y, z, ry);
  s.box(w, h, d, col); s.box(w + 0.02, 0.04, d + 0.02, shade(col, 0.8), 0, h * 0.15); s.box(w + 0.02, 0.04, d + 0.02, shade(col, 0.8), 0, h * 0.8);
  for (const sx of [-1, 1]) s.box(0.04, 0.04, 0.1, C.steelDark, sx * w * 0.35, h * 0.5, d / 2 + 0.03);
  s.box(w * 0.3, h * 0.18, 0.005, C.offwhite, -w * 0.15, h * 0.35, d / 2 + 0.003);
};
const wireCoil = (b, len, y, z, r = 0.38) => {
  for (let i = 0; i < Math.round(len / 0.32); i++) b.cyl(r, 0.012, C.steel, -len / 2 + 0.16 + i * 0.32, y + r, z, { rz: Math.PI / 2 + 0.25, seg: 7, open: true, centre: true });
};

export default [
  { id: 'sandbag', name: 'Sandbag', cat: 'Military', tags: 'sandbag bag cover', collide: 'none', tier: 'S', build: model((b) => bag(b, 0, 0, 0, 0)) },
  { id: 'sandbag_wall', name: 'Sandbag wall', cat: 'Military', tags: 'sandbag wall cover fortification', collide: 'shape', build: model((b) => bagWall(b, 5, 7)) },
  { id: 'sandbag_wall_low', name: 'Low sandbag wall', cat: 'Military', tags: 'sandbag wall cover fortification low', collide: 'shape', build: model((b) => bagWall(b, 6, 4, C.khaki, 50)) },
  { id: 'sandbag_wall_olive', name: 'Sandbag wall (olive)', cat: 'Military', tags: 'sandbag wall cover fortification', collide: 'shape', build: model((b) => bagWall(b, 5, 7, C.olive, 90)) },
  { id: 'sandbag_curve', name: 'Curved sandbag wall', cat: 'Military', tags: 'sandbag wall cover fortification curve', collide: 'shape',
    build: model((b) => { let s = 7; for (let r = 0; r < 5; r++) for (let i = 0; i < 6 - (r % 2); i++) { const a = (i + (r % 2) * 0.5) / 6 * (Math.PI / 2); bag(b, Math.cos(a) * 2.2 - 1.1, r * 0.14, Math.sin(a) * 2.2 - 1.1, -a, C.khaki, s++); } }) },
  { id: 'sandbag_ring', name: 'Sandbag emplacement', cat: 'Military', tags: 'sandbag ring emplacement nest fortification', collide: 'shape',
    build: model((b) => { let s = 3; for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) { if (i === 0) continue; const a = (i + (r % 2) * 0.5) / 9 * TAU; bag(b, Math.cos(a) * 1.5, r * 0.14, Math.sin(a) * 1.5, -a + Math.PI / 2, C.khaki, s++); } }) },
  { id: 'sandbag_pile', name: 'Sandbag pile', cat: 'Military', tags: 'sandbag pile stack', collide: 'box',
    build: model((b) => { let s = 11; for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - r; i++) bag(b, (i - (2 - r) / 2) * 0.55, r * 0.14, 0, 0, C.khaki, s++); bag(b, 0.1, 0, 0.36, 0.1, C.khaki, 99); }) },
  { id: 'hesco', name: 'Hesco barrier', cat: 'Military', tags: 'hesco barrier cover fortification', collide: 'shape', build: model((b) => hesco(b, 0, 0, 1.0, 1.0)) },
  { id: 'hesco_tall', name: 'Tall hesco barrier', cat: 'Military', tags: 'hesco barrier cover fortification tall', collide: 'shape', build: model((b) => hesco(b, 0, 0, 1.0, 2.1)) },
  { id: 'hesco_row', name: 'Hesco wall', cat: 'Military', tags: 'hesco barrier wall cover fortification', collide: 'shape', tier: 'L', build: model((b) => { for (let i = 0; i < 3; i++) hesco(b, (i - 1) * 1.0, 0, 1.0, 1.4); }) },
  { id: 'czech_hedgehog', name: 'Czech hedgehog', cat: 'Military', tags: 'hedgehog anti tank obstacle steel', collide: 'shape',
    build: model((b) => { const L = 1.8; for (const [a, c] of [[[-1, 0, 0], [1, 0, 0]], [[0, -1, 0], [0, 1, 0]], [[0, 0, -1], [0, 0, 1]]]) { const s = b.sub(0, 0.75, 0, 0.4, { rx: 0.62, rz: 0.78 }); s.beam(a.map((v) => v * L / 2), c.map((v) => v * L / 2), 0.12, C.iron); } }) },
  { id: 'dragon_teeth', name: 'Dragon’s teeth', cat: 'Military', tags: 'dragon teeth tank trap concrete obstacle', collide: 'shape',
    build: model((b) => { for (let i = 0; i < 3; i++) b.cone(0.55, 1.0, shade(C.concrete, 0.95 + i * 0.04), (i - 1) * 1.3, 0, (i % 2) * 0.5, { seg: 4, ry: Math.PI / 4 }); }) },
  { id: 'tank_trap_block', name: 'Concrete tank trap', cat: 'Military', tags: 'tank trap concrete block obstacle', collide: 'shape',
    build: model((b) => { b.box(1.0, 0.9, 1.0, C.concrete, 0, 0, 0); b.cone(0.62, 0.5, C.concrete, 0, 0.9, 0, { seg: 4, ry: Math.PI / 4 }); }) },
  { id: 'barbed_wire', name: 'Barbed wire coil', cat: 'Military', tags: 'barbed wire concertina obstacle', collide: 'box', build: model((b) => wireCoil(b, 3.0, 0, 0)) },
  { id: 'barbed_wire_fence', name: 'Barbed wire fence', cat: 'Military', tags: 'barbed wire fence posts', collide: 'shape',
    build: model((b) => { for (const x of [-1.5, 0, 1.5]) b.box(0.08, 1.4, 0.08, C.woodDark, x, 0, 0); for (const y of [0.3, 0.65, 1.0, 1.3]) b.box(3.0, 0.012, 0.012, C.steel, 0, y, 0); for (const x of [-0.75, 0.75]) b.beam([x - 0.7, 0.1, 0], [x + 0.7, 1.3, 0], 0.012, C.steel); }) },
  { id: 'wire_obstacle', name: 'Wire obstacle', cat: 'Military', tags: 'barbed wire obstacle stakes concertina', collide: 'shape', tier: 'M',
    build: model((b) => { wireCoil(b, 3.0, 0, -0.35); wireCoil(b, 3.0, 0, 0.35); wireCoil(b, 3.0, 0.62, 0); for (const x of [-1.3, 0, 1.3]) b.box(0.04, 1.3, 0.04, C.iron, x, 0, 0); }) },
  { id: 'ammo_box', name: 'Ammo can', cat: 'Military', tags: 'ammo box can ammunition', collide: 'none', tier: 'S',
    build: model((b) => { b.box(0.3, 0.19, 0.15, C.olive, 0, 0, 0); b.box(0.31, 0.03, 0.16, C.oliveDark, 0, 0.19, 0); b.box(0.14, 0.02, 0.03, C.oliveDark, 0, 0.23, 0); b.box(0.04, 0.06, 0.02, C.oliveDark, 0.12, 0.14, 0.08); }) },
  { id: 'ammo_boxes', name: 'Stack of ammo cans', cat: 'Military', tags: 'ammo box can ammunition stack', collide: 'box',
    build: model((b) => { for (let y = 0; y < 3; y++) for (let i = 0; i < 3 - y; i++) { const x = (i - (2 - y) / 2) * 0.32; b.box(0.3, 0.19, 0.15, C.olive, x, y * 0.22, 0); b.box(0.31, 0.03, 0.16, C.oliveDark, x, y * 0.22 + 0.19, 0); } }) },
  { id: 'ammo_crate', name: 'Ammo crate', cat: 'Military', tags: 'ammo crate box wood military', collide: 'box', build: model((b) => crate(b, 1.0, 0.4, 0.5, C.olive)) },
  { id: 'ammo_crate_stack', name: 'Stack of ammo crates', cat: 'Military', tags: 'ammo crate box stack military', collide: 'box',
    build: model((b) => { crate(b, 1.0, 0.4, 0.5, C.olive, 0, 0, -0.26); crate(b, 1.0, 0.4, 0.5, C.olive, 0, 0, 0.26); crate(b, 1.0, 0.4, 0.5, C.oliveDark, 0.05, 0.4, 0, 0.1); }) },
  { id: 'supply_crate', name: 'Supply crate', cat: 'Military', tags: 'supply crate box military', collide: 'box', build: model((b) => crate(b, 1.2, 1.0, 1.0, C.oliveDark)) },
  { id: 'supply_crate_tan', name: 'Supply crate (desert)', cat: 'Military', tags: 'supply crate box military desert', collide: 'box', build: model((b) => crate(b, 1.2, 1.0, 1.0, C.tan)) },
  { id: 'weapon_rack_empty', name: 'Equipment rack', cat: 'Military', tags: 'rack equipment shelf armoury', collide: 'shape',
    build: model((b) => { for (const x of [-0.7, 0.7]) b.box(0.06, 1.8, 0.4, C.oliveDark, x, 0, 0); for (const y of [0.05, 0.9, 1.75]) b.box(1.46, 0.04, 0.4, C.olive, 0, y, 0); b.box(1.46, 1.8, 0.02, C.oliveDark, 0, 0, -0.19); for (let i = 0; i < 3; i++) { b.box(0.3, 0.25, 0.25, C.olive, -0.45 + i * 0.45, 0.94, 0); b.box(0.3, 0.19, 0.15, C.oliveDark, -0.45 + i * 0.45, 0.09, 0); } }) },
  { id: 'tent_military', name: 'Military tent', cat: 'Military', tags: 'tent military field camp command', collide: 'shape',
    build: model((b) => { const L = 6, W = 4.4, H = 1.8, R = 3.0; b.box(L, H, W, C.olive, 0, 0, 0); b.extrude([[-W / 2 - 0.05, 0], [W / 2 + 0.05, 0], [0, R - H]], L + 0.1, C.oliveDark, 0, H, 0, { ry: Math.PI / 2 }); b.box(1.2, 1.7, 0.02, C.oliveDark, L / 2 + 0.01, 0, 0, { ry: Math.PI / 2 }); for (const z of [-W / 2 - 0.6, W / 2 + 0.6]) for (const x of [-2, 0, 2]) b.beam([x, 0, z], [x, H, z * 0.82], 0.015, C.khaki); }) },
  { id: 'tent_pup', name: 'Two-man tent', cat: 'Military', tags: 'tent small camp', collide: 'shape',
    build: model((b) => { b.extrude([[-0.75, 0], [0.75, 0], [0, 1.1]], 2.2, C.olive, 0, 0, 0); b.extrude([[-0.3, 0], [0.3, 0], [0, 0.6]], 0.02, C.oliveDark, 0, 0, 1.11); }) },
  { id: 'camo_net', name: 'Camouflage net', cat: 'Military', tags: 'camouflage net camo cover shade', collide: 'none',
    build: model((b) => { const r = rng(5); for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) b.cyl(0.04, 2.5, C.woodDark, x, 0, z, { seg: 6 }); for (let i = 0; i < 5; i++) for (let k = 0; k < 5; k++) { const x = -2.4 + i * 1.2, z = -2.4 + k * 1.2; const edge = i === 0 || i === 4 || k === 0 || k === 4; b.cbox(1.25, 0.04, 1.25, [C.camo, C.oliveDark, C.olive, C.khaki][Math.floor(r() * 4)], x, edge ? 2.25 : 2.55 + r() * 0.1, z, { rx: (r() - 0.5) * 0.3, rz: (r() - 0.5) * 0.3, ds: true }); } }) },
  { id: 'watchtower', name: 'Wooden watchtower', cat: 'Military', tags: 'watchtower tower guard lookout wood', collide: 'shape', tier: 'L',
    build: model((b) => {
      const H = 5;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.beam([sx * 1.4, 0, sz * 1.4], [sx * 1.1, H + 2.2, sz * 1.1], 0.16, C.wood);
      for (const y of [1.6, 3.3]) for (const [a, c] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) { const k = 1.4 - (y / (H + 2.2)) * 0.3; b.beam([a[0] * k, y, a[1] * k], [c[0] * k, y + 1.5, c[1] * k], 0.1, C.woodDark); }
      b.box(2.8, 0.12, 2.8, C.plank, 0, H, 0);
      for (const [x, z, w, d] of [[0, 1.35, 2.8, 0.08], [0, -1.35, 2.8, 0.08], [1.35, 0, 0.08, 2.8], [-1.35, 0, 0.08, 1.8]]) b.box(w, 1.0, d, C.plank, x, H + 0.12, z);
      b.extrude([[-1.7, 0], [1.7, 0], [0, 0.8]], 3.4, C.woodDark, 0, H + 2.2, 0);
      for (let i = 0; i < 12; i++) b.box(0.5, 0.05, 0.08, C.wood, -1.1, 0.35 + i * 0.4, -0.9 + i * 0.02);
      for (const z of [-1.15, -0.65]) b.box(0.08, H, 0.08, C.wood, -1.1, 0, z + 0.25);
    }) },
  { id: 'guard_booth', name: 'Checkpoint booth', cat: 'Military', tags: 'guard booth checkpoint hut sentry', collide: 'shape',
    build: model((b) => { b.box(1.6, 0.15, 1.6, C.concrete, 0, 0, 0); b.box(1.5, 1.0, 1.5, C.offwhite, 0, 0.15, 0); for (const [x, z] of [[-0.72, -0.72], [0.72, -0.72], [-0.72, 0.72], [0.72, 0.72]]) b.box(0.06, 1.2, 0.06, C.offwhite, x, 1.15, z); b.box(1.38, 1.0, 1.38, C.glass, 0, 1.15, 0, { o: 0.45 }); b.box(1.8, 0.12, 1.8, C.greyDark, 0, 2.35, 0); b.box(0.6, 1.9, 0.02, C.grey, 0.3, 0.15, 0.76); }) },
  { id: 'boom_barrier', name: 'Boom barrier', cat: 'Military', tags: 'boom barrier gate checkpoint road', collide: 'shape',
    build: model((b) => { b.box(0.35, 1.0, 0.35, C.offwhite, -2.0, 0, 0); b.box(0.3, 0.3, 0.3, C.red, -2.0, 0.7, 0); for (let i = 0; i < 8; i++) b.box(0.5, 0.08, 0.08, i % 2 ? C.white : C.red, -1.6 + i * 0.5, 0.88, 0); b.box(0.08, 0.85, 0.08, C.greyDark, 2.1, 0, 0); b.box(0.2, 0.06, 0.15, C.greyDark, 2.1, 0.85, 0); }) },
  { id: 'pillbox', name: 'Concrete pillbox', cat: 'Military', tags: 'pillbox bunker concrete fortification', collide: 'shape', tier: 'L',
    build: model((b) => { const n = 6, R = 2.2; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, x = Math.cos(a) * R * 0.87, z = Math.sin(a) * R * 0.87; if (i === 3) { b.box(0.4, 1.9, 2.2, C.concrete, x * 1.0, 0, z, { ry: -a }); continue; } b.box(0.4, 0.95, 2.2, C.concrete, x, 0, z, { ry: -a }); b.box(0.4, 0.45, 2.2, C.concrete, x, 1.45, z, { ry: -a }); } b.cyl(R + 0.2, 0.4, C.concreteDark, 0, 1.9, 0, { seg: n, ry: Math.PI / 6 }); }) },
  { id: 'bunker_entrance', name: 'Bunker entrance', cat: 'Military', tags: 'bunker entrance concrete fortification door', collide: 'shape',
    build: model((b) => { b.box(3, 0.4, 3, C.concreteDark, 0, 2.4, 0); b.box(0.4, 2.4, 3, C.concrete, -1.3, 0, 0); b.box(0.4, 2.4, 3, C.concrete, 1.3, 0, 0); b.box(2.2, 2.4, 0.4, C.concrete, 0, 0, -1.3); b.box(1.2, 2.0, 0.08, C.olive, 0, 0, -1.08); b.extrude([[-1.6, 0], [1.6, 0], [1.0, 0.5], [-1.0, 0.5]], 3, C.dirt, 0, 2.8, 0, { ry: 0 }); }) },
  { id: 'concrete_block', name: 'Concrete block', cat: 'Military', tags: 'concrete block cover barrier', collide: 'shape', build: model((b) => { b.box(1.6, 0.8, 0.8, C.concrete, 0, 0, 0); for (const x of [-0.5, 0.5]) b.box(0.18, 0.03, 0.82, C.concreteDark, x, 0.8, 0); }) },
  { id: 't_wall', name: 'T-wall barrier', cat: 'Military', tags: 't wall barrier concrete blast cover', collide: 'shape', build: model((b) => { b.box(1.5, 0.35, 1.2, C.concrete, 0, 0, 0); b.box(1.5, 3.3, 0.3, C.concrete, 0, 0.35, 0); b.extrude([[-0.15, 0], [0.15, 0], [0.1, 0.4], [-0.1, 0.4]], 1.5, C.concrete, 0, 3.65, 0, { ry: Math.PI / 2 }); }) },
  { id: 'antenna_mast', name: 'Antenna mast', cat: 'Military', tags: 'antenna mast radio aerial', collide: 'box',
    build: model((b) => { b.cyl(0.05, 8, C.steel, 0, 0, 0, { r2: 0.025, seg: 6 }); for (const a of [0, 2.09, 4.19]) b.beam([0, 6, 0], [Math.cos(a) * 3, 0, Math.sin(a) * 3], 0.012, C.greyDark); b.box(0.5, 0.06, 0.06, C.steel, 0, 7.5, 0); b.box(0.4, 0.4, 0.4, C.oliveDark, 0, 0, 0); }) },
  { id: 'radio_station', name: 'Radio table', cat: 'Military', tags: 'radio table communications equipment', collide: 'shape',
    build: model((b) => { b.box(1.2, 0.04, 0.6, C.olive, 0, 0.72, 0); for (const x of [-0.55, 0.55]) for (const z of [-0.25, 0.25]) b.box(0.04, 0.72, 0.04, C.steelDark, x, 0, z); b.box(0.45, 0.3, 0.3, C.oliveDark, -0.25, 0.76, -0.1); b.box(0.36, 0.16, 0.01, C.black, -0.25, 0.82, 0.055); b.box(0.35, 0.2, 0.28, C.oliveDark, 0.25, 0.76, -0.1); b.box(0.2, 0.05, 0.15, C.black, 0.25, 0.76, 0.18); b.cyl(0.006, 0.7, C.black, -0.4, 1.06, -0.2, { seg: 6 }); }) },
  { id: 'stretcher', name: 'Stretcher', cat: 'Military', tags: 'stretcher medical field', collide: 'none',
    build: model((b) => { b.box(0.55, 0.02, 1.9, C.olive, 0, 0.18, 0); for (const x of [-0.29, 0.29]) b.box(0.04, 0.04, 2.3, C.woodLight, x, 0.17, 0); for (const z of [-0.8, 0.8]) for (const x of [-0.29, 0.29]) b.box(0.03, 0.17, 0.03, C.steelDark, x, 0, z); }) },
  { id: 'medical_cabinet', name: 'Medical cabinet', cat: 'Military', tags: 'medical first aid cabinet wall', collide: 'none', tier: 'S',
    build: model((b) => { b.box(0.45, 0.45, 0.15, C.green, 0, 0, 0); b.box(0.1, 0.3, 0.01, C.white, 0, 0.075, 0.076); b.box(0.3, 0.1, 0.01, C.white, 0, 0.175, 0.076); }) },
];
