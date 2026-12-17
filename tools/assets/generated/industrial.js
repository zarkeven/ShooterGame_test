// Industrial props: drums, cylinders, cans, containers, pallets, tanks, machines, ladders, scaffolding bits.
import { C, model, shade, rng } from './kit.js';

const drum = (b, col, x = 0, y = 0, z = 0, o = {}) => {
  const s = b.sub(x, y, z, o.ry || 0, { rx: o.rx, rz: o.rz });
  s.cyl(0.29, 0.88, col, 0, 0, 0, { seg: 8 });
  for (const h of [0.29, 0.58]) s.cyl(0.3, 0.03, shade(col, 0.8), 0, h, 0, { seg: 8 });
  s.cyl(0.27, 0.01, shade(col, 0.75), 0, 0.88, 0, { seg: 8 });
  s.cyl(0.03, 0.02, C.steelDark, 0.15, 0.885, 0, { seg: 6 });
};
const pallet = (b, x = 0, y = 0, z = 0, col = C.plank) => {
  for (const zz of [-0.5, 0, 0.5]) b.box(1.2, 0.1, 0.1, shade(col, 0.85), x, y, z + zz);
  for (let i = 0; i < 5; i++) b.box(0.14, 0.025, 1.1, col, x - 0.5 + i * 0.25, y + 0.1, z);
};
const jerry = (b, col, x = 0, y = 0, z = 0, ry = 0) => {
  const s = b.sub(x, y, z, ry);
  s.box(0.17, 0.46, 0.34, col); s.box(0.17, 0.05, 0.18, col, 0, 0.46, -0.06); s.box(0.06, 0.06, 0.06, shade(col, 0.7), 0, 0.46, 0.12, { rx: 0.5 });
  s.box(0.175, 0.02, 0.3, shade(col, 0.85), 0, 0.2, 0, { rx: 0.6 }); s.box(0.175, 0.02, 0.3, shade(col, 0.85), 0, 0.2, 0, { rx: -0.6 });
};
const gasCyl = (b, col, x = 0, y = 0, z = 0, h = 1.45, o = {}) => {
  const s = b.sub(x, y, z, 0, o);
  s.lathe([[0, 0], [0.11, 0], [0.115, 0.05], [0.115, h - 0.2], [0.07, h - 0.08], [0.03, h - 0.05], [0, h - 0.05]], col, 0, 0, 0, { seg: 8 });
  s.cyl(0.025, 0.08, C.steel, 0, h - 0.06, 0, { seg: 6 }); s.box(0.08, 0.02, 0.02, C.steelDark, 0, h, 0);
};

export default [
  ...[['drum_blue', 'Oil drum (blue)', C.blue], ['drum_red', 'Oil drum (red)', C.red], ['drum_green', 'Oil drum (green)', C.olive], ['drum_yellow', 'Oil drum (yellow)', C.yellow], ['drum_rusty', 'Rusty oil drum', C.rust]].map(([id, name, col]) => ({
    id, name, cat: 'Industrial', tags: 'drum barrel oil metal', collide: 'shape', build: model((b) => drum(b, col)),
  })),
  { id: 'drum_tipped', name: 'Tipped oil drum', cat: 'Industrial', tags: 'drum barrel oil metal fallen', collide: 'shape',
    build: model((b) => drum(b, C.blue, 0, 0.3, -0.44, { rx: Math.PI / 2 })) },
  { id: 'drums_pallet', name: 'Drums on a pallet', cat: 'Industrial', tags: 'drum barrel pallet oil group', collide: 'shape',
    build: model((b) => { pallet(b); [[-0.3, -0.3, C.blue], [0.3, -0.3, C.blue], [-0.3, 0.3, C.red], [0.3, 0.3, C.blue]].forEach(([x, z, c]) => drum(b, c, x, 0.125, z)); }) },
  { id: 'gas_cylinder', name: 'Gas cylinder', cat: 'Industrial', tags: 'gas cylinder bottle tank', collide: 'box', tier: 'S',
    build: model((b) => gasCyl(b, C.green)) },
  { id: 'gas_cylinders_cage', name: 'Gas cylinder cage', cat: 'Industrial', tags: 'gas cylinder rack cage', collide: 'shape',
    build: model((b) => { for (let i = 0; i < 4; i++) gasCyl(b, [C.green, C.orange, C.green, C.navy][i], -0.42 + i * 0.28, 0.05, 0); b.box(1.2, 0.05, 0.4, C.steelDark, 0, 0, 0); for (const x of [-0.58, 0.58]) b.box(0.04, 1.5, 0.04, C.yellow, x, 0, -0.18); b.box(1.2, 0.04, 0.04, C.yellow, 0, 1.0, -0.18); b.box(1.2, 0.04, 0.04, C.yellow, 0, 1.0, 0.18); b.box(1.2, 0.04, 0.04, C.yellow, 0, 1.5, -0.18); }) },
  { id: 'jerry_can', name: 'Jerry can', cat: 'Industrial', tags: 'jerry can fuel petrol', collide: 'none', tier: 'S',
    build: model((b) => jerry(b, C.olive)) },
  { id: 'jerry_cans', name: 'Row of jerry cans', cat: 'Industrial', tags: 'jerry can fuel petrol group', collide: 'box',
    build: model((b) => { [C.olive, C.red, C.olive, C.olive].forEach((c, i) => jerry(b, c, -0.3 + i * 0.2, 0, 0)); }) },
  { id: 'toolbox', name: 'Toolbox', cat: 'Clutter', tags: 'toolbox tools metal', collide: 'none',
    build: model((b) => { b.box(0.5, 0.22, 0.22, C.red, 0, 0, 0); b.box(0.5, 0.06, 0.2, shade(C.red, 0.85), 0, 0.22, 0); b.box(0.26, 0.04, 0.03, C.black, 0, 0.3, 0); for (const x of [-0.12, 0.12]) b.box(0.02, 0.06, 0.02, C.black, x, 0.26, 0); }) },
  { id: 'tool_chest', name: 'Rolling tool chest', cat: 'Industrial', tags: 'toolbox tool chest workshop drawers', collide: 'box',
    build: model((b) => { b.box(0.7, 0.95, 0.45, C.red, 0, 0.1, 0); for (let i = 0; i < 5; i++) { b.box(0.66, 0.15, 0.02, shade(C.red, 1.1), 0, 0.15 + i * 0.18, 0.23); b.box(0.4, 0.02, 0.02, C.steel, 0, 0.26 + i * 0.18, 0.25); } for (const x of [-0.3, 0.3]) for (const z of [-0.18, 0.18]) b.cyl(0.05, 0.1, C.black, x, 0, z, { seg: 6 }); }) },
  { id: 'workbench_metal', name: 'Workbench with vice', cat: 'Industrial', tags: 'workbench table tools vice workshop', collide: 'shape',
    build: model((b) => {
      b.box(1.8, 0.06, 0.7, C.woodLight, 0, 0.88, 0); b.box(1.7, 0.03, 0.6, C.steelDark, 0, 0.15, 0);
      for (const x of [-0.85, 0.85]) for (const z of [-0.3, 0.3]) b.box(0.05, 0.88, 0.05, C.steelDark, x, 0, z);
      b.box(1.8, 0.9, 0.03, C.steelDark, 0, 0.94, -0.34); for (let i = 0; i < 4; i++) b.box(0.04, 0.2, 0.04, [C.red, C.blue, C.steel, C.yellow][i], -0.5 + i * 0.15, 1.2, -0.31);
      b.box(0.16, 0.1, 0.2, C.blue, 0.7, 0.94, 0.25); b.box(0.12, 0.08, 0.06, C.blue, 0.7, 0.94, 0.38);
    }) },
  { id: 'generator_portable', name: 'Portable generator', cat: 'Industrial', tags: 'generator power engine', collide: 'box',
    build: model((b) => { for (const z of [-0.25, 0.25]) { b.box(0.7, 0.03, 0.03, C.black, 0, 0.02, z); b.box(0.7, 0.03, 0.03, C.black, 0, 0.55, z); for (const x of [-0.33, 0.33]) b.box(0.03, 0.55, 0.03, C.black, x, 0.02, z); } b.box(0.4, 0.3, 0.4, C.yellow, 0.05, 0.12, 0); b.box(0.36, 0.14, 0.3, C.yellow, 0, 0.42, 0); b.cyl(0.08, 0.2, C.greyDark, -0.25, 0.2, 0, { rz: Math.PI / 2, seg: 8, centre: true }); b.box(0.12, 0.1, 0.02, C.greyDark, 0.2, 0.25, 0.21); }) },
  { id: 'generator_trailer', name: 'Generator trailer', cat: 'Industrial', tags: 'generator power trailer diesel', collide: 'shape',
    build: model((b) => { b.box(2.2, 1.2, 1.1, C.olive, 0, 0.55, 0); b.box(2.25, 0.08, 1.15, C.oliveDark, 0, 1.75, 0); for (let i = 0; i < 6; i++) b.box(0.05, 0.6, 0.02, C.oliveDark, -0.8 + i * 0.1, 0.8, 0.56); b.box(0.4, 0.3, 0.02, C.greyDark, 0.6, 1.0, 0.56); b.cyl(0.05, 0.4, C.black, -0.7, 1.75, 0.3, { seg: 6 }); for (const z of [-0.6, 0.6]) b.hcyl(0.3, 0.2, C.rubber, 0, 0.3, z, { axis: 'z', seg: 10 }); b.box(2.0, 0.1, 0.1, C.black, 0, 0.45, 0); b.beam([1.1, 0.5, 0], [1.9, 0.3, 0], 0.08, C.black); }) },
  { id: 'compressor', name: 'Air compressor', cat: 'Industrial', tags: 'compressor air tank machine workshop', collide: 'box',
    build: model((b) => { b.hcyl(0.22, 1.0, C.red, 0, 0.32, 0, { seg: 10 }); b.box(0.4, 0.25, 0.3, C.greyDark, -0.15, 0.54, 0); b.cyl(0.08, 0.1, C.black, 0.25, 0.54, 0, { seg: 8 }); for (const x of [-0.4, 0.4]) b.box(0.06, 0.12, 0.4, C.black, x, 0, 0); b.cyl(0.04, 0.04, C.white, 0.2, 0.68, 0.1, { rx: Math.PI / 2, seg: 8, centre: true }); }) },
  { id: 'tank_horizontal', name: 'Fuel tank on legs', cat: 'Industrial', tags: 'tank fuel diesel storage', collide: 'shape',
    build: model((b) => { b.hcyl(0.75, 3.0, C.white, 0, 1.25, 0, { seg: 12 }); for (const x of [-1.5, 1.5]) b.hcyl(0.75, 0.05, C.grey, x, 1.25, 0, { seg: 12 }); for (const x of [-1.0, 1.0]) { b.box(0.1, 0.6, 1.0, C.steelDark, x, 0, 0); b.box(0.12, 0.1, 1.2, C.steelDark, x, 0.55, 0); } b.cyl(0.15, 0.15, C.grey, 0.5, 1.95, 0, { seg: 8 }); b.pipe([-1.2, 0.6, 0.6], [-1.2, 0.95, 0.55], 0.04, C.black); }) },
  { id: 'ibc_tank', name: 'IBC tank', cat: 'Industrial', tags: 'ibc tank container liquid cage pallet', collide: 'box',
    build: model((b) => { b.box(1.2, 0.15, 1.0, C.steelDark, 0, 0, 0); b.box(1.1, 0.95, 0.9, C.offwhite, 0, 0.15, 0, { o: 0.85 }); for (const x of [-0.58, 0, 0.58]) b.box(0.03, 1.0, 1.0, C.steel, x, 0.15, 0, { sz: 1 }); for (const y of [0.4, 0.75, 1.12]) { b.box(1.2, 0.03, 0.03, C.steel, 0, y, 0.49); b.box(1.2, 0.03, 0.03, C.steel, 0, y, -0.49); } b.cyl(0.1, 0.05, C.black, 0, 1.12, 0, { seg: 8 }); b.box(0.1, 0.1, 0.1, C.black, 0, 0.2, 0.48); }) },
  { id: 'cable_reel', name: 'Cable reel', cat: 'Industrial', tags: 'cable reel spool drum wood', collide: 'shape',
    build: model((b) => { for (const z of [-0.42, 0.42]) b.hcyl(0.7, 0.06, C.plank, 0, 0.7, z, { axis: 'z', seg: 10 }); b.hcyl(0.38, 0.8, C.black, 0, 0.7, 0, { axis: 'z', seg: 10 }); b.hcyl(0.12, 0.92, C.woodDark, 0, 0.7, 0, { axis: 'z', seg: 6 }); }) },
  { id: 'cable_reel_small', name: 'Small cable reel', cat: 'Industrial', tags: 'cable reel spool wood table', collide: 'shape',
    build: model((b) => { for (const y of [0.04, 0.66]) b.cyl(0.45, 0.05, C.plank, 0, y, 0, { seg: 10 }); b.cyl(0.18, 0.6, C.woodDark, 0, 0.07, 0, { seg: 8 }); }) },
  { id: 'ladder_step', name: 'Step ladder', cat: 'Industrial', tags: 'ladder step aluminium', collide: 'shape',
    build: model((b) => { for (const x of [-0.22, 0.22]) { b.beam([x, 0, 0.35], [x * 0.8, 1.6, 0], 0.04, C.alu); b.beam([x, 0, -0.35], [x * 0.8, 1.6, 0], 0.04, C.alu); } for (let i = 1; i < 5; i++) { const t = i / 5; b.box(0.4 - t * 0.08, 0.03, 0.1, C.alu, 0, t * 1.6, 0.35 * (1 - t)); } b.box(0.38, 0.04, 0.2, C.greyDark, 0, 1.6, 0); }) },
  { id: 'ladder_straight', name: 'Ladder', cat: 'Industrial', tags: 'ladder aluminium leaning', collide: 'none',
    build: model((b) => { const s = b.sub(0, 0, 0, 0, { rx: -0.25 }); for (const x of [-0.2, 0.2]) s.box(0.05, 3.2, 0.05, C.alu, x, 0, 0); for (let i = 0; i < 11; i++) s.box(0.4, 0.03, 0.03, C.alu, 0, 0.2 + i * 0.28, 0); }) },
  { id: 'pallet_stack', name: 'Stack of pallets', cat: 'Industrial', tags: 'pallet stack wood', collide: 'box',
    build: model((b) => { for (let i = 0; i < 6; i++) pallet(b, (i % 2) * 0.03, i * 0.125, (i % 3) * 0.02); }) },
  { id: 'pallet_boxes', name: 'Pallet of boxes', cat: 'Industrial', tags: 'pallet boxes cardboard stock warehouse', collide: 'box',
    build: model((b) => { pallet(b); for (let y = 0; y < 3; y++) for (let i = 0; i < 4; i++) b.box(0.56, 0.38, 0.5, y === 2 && i === 3 ? C.sand : C.tan, (i % 2 ? 0.29 : -0.29), 0.125 + y * 0.39, i < 2 ? -0.26 : 0.26); }) },
  { id: 'pallet_wrapped', name: 'Wrapped pallet', cat: 'Industrial', tags: 'pallet wrapped goods warehouse', collide: 'box',
    build: model((b) => { pallet(b); b.box(1.18, 1.1, 1.08, C.offwhite, 0, 0.125, 0, { o: 0.9 }); b.box(0.5, 0.3, 0.01, C.white, 0, 0.6, 0.545); }) },
  { id: 'pallet_sacks', name: 'Pallet of sacks', cat: 'Industrial', tags: 'pallet sacks bags cement flour', collide: 'box',
    build: model((b) => { pallet(b); for (let y = 0; y < 4; y++) for (let i = 0; i < 2; i++) b.box(y % 2 ? 1.1 : 0.55, 0.16, y % 2 ? 0.5 : 1.05, C.canvas, y % 2 ? 0 : -0.28 + i * 0.56, 0.125 + y * 0.17, y % 2 ? -0.27 + i * 0.54 : 0, { sx: 1 }); }) },
  { id: 'pallet_bricks', name: 'Pallet of bricks', cat: 'Industrial', tags: 'pallet bricks building site', collide: 'box',
    build: model((b) => { pallet(b); b.box(1.1, 0.7, 1.0, C.brick, 0, 0.125, 0); for (let i = 1; i < 7; i++) b.box(1.12, 0.012, 1.02, shade(C.brick, 0.75), 0, 0.125 + i * 0.1, 0); }) },
  { id: 'pipe_stack', name: 'Stack of pipes', cat: 'Industrial', tags: 'pipes stack steel building site', collide: 'shape',
    build: model((b) => { let n = 0; for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) b.hcyl(0.15, 4, n++ % 3 ? C.steel : C.rust, -0.45 + i * 0.3 + row * 0.15, 0.15 + row * 0.26, 0, { axis: 'z', seg: 8 }); for (const z of [-1.5, 1.5]) b.box(1.3, 0.08, 0.1, C.wood, 0, 0, z); }) },
  { id: 'beam_stack', name: 'Stack of steel girders', cat: 'Industrial', tags: 'girders beams steel stack building site', collide: 'shape',
    build: model((b) => { for (let y = 0; y < 3; y++) for (let i = 0; i < 3; i++) { const x = -0.4 + i * 0.4, yy = 0.08 + y * 0.22; b.box(0.25, 0.02, 4, C.rust, x, yy, 0); b.box(0.25, 0.02, 4, C.rust, x, yy + 0.18, 0); b.box(0.02, 0.18, 4, shade(C.rust, 0.85), x, yy, 0); } for (const z of [-1.5, 1.5]) b.box(1.3, 0.08, 0.1, C.wood, 0, 0, z); }) },
  { id: 'sheet_stack', name: 'Stack of sheet metal', cat: 'Industrial', tags: 'sheet metal corrugated stack', collide: 'box',
    build: model((b) => { for (let i = 0; i < 8; i++) b.box(2.4, 0.03, 1.0, i % 2 ? C.steel : shade(C.steel, 0.9), (i % 3) * 0.03, 0.12 + i * 0.035, 0, { ry: (i - 4) * 0.01 }); for (const x of [-0.9, 0.9]) b.box(0.1, 0.12, 1.1, C.wood, x, 0, 0); }) },
  { id: 'concrete_mixer', name: 'Cement mixer', cat: 'Industrial', tags: 'cement mixer concrete building site', collide: 'shape',
    build: model((b) => { b.box(0.8, 0.06, 0.5, C.orange, 0, 0.5, 0); for (const x of [-0.35, 0.35]) b.beam([x, 0, 0.2], [x, 0.5, 0], 0.05, C.orange); b.hcyl(0.22, 0.1, C.rubber, 0, 0.22, 0.3, { axis: 'z', seg: 8 }); const d = b.sub(0, 0.95, 0, 0, { rz: -0.6 }); d.lathe([[0.08, -0.4], [0.35, -0.2], [0.38, 0.1], [0.18, 0.4], [0.16, 0.42]], C.orange, 0, 0, 0, { seg: 10 }); b.box(0.24, 0.24, 0.24, C.greyDark, 0.32, 0.56, 0); }) },
  { id: 'wheelbarrow', name: 'Wheelbarrow', cat: 'Industrial', tags: 'wheelbarrow building site garden', collide: 'box',
    build: model((b) => { b.lathe([[0.18, 0], [0.36, 0.3], [0.37, 0.32]], C.green, 0, 0.32, 0, { seg: 4, ry: Math.PI / 4, sz: 1.4 }); b.hcyl(0.17, 0.08, C.rubber, 0, 0.17, 0.62, { seg: 8 }); for (const x of [-0.2, 0.2]) { b.beam([x * 0.3, 0.17, 0.62], [x, 0.4, -0.75], 0.03, C.steelDark, { round: true }); b.beam([x, 0, -0.25], [x, 0.35, -0.25], 0.03, C.steelDark); } }) },
  { id: 'container_20_blue', name: 'Container 20 ft (blue)', cat: 'Industrial', tags: 'container shipping cargo 20ft', collide: 'shape', tier: 'L',
    build: model((b) => container(b, 6.06, C.blue)) },
  { id: 'container_20_red', name: 'Container 20 ft (red)', cat: 'Industrial', tags: 'container shipping cargo 20ft', collide: 'shape', tier: 'L',
    build: model((b) => container(b, 6.06, C.red)) },
  { id: 'container_20_open', name: 'Container 20 ft (open)', cat: 'Industrial', tags: 'container shipping cargo 20ft open doors', collide: 'shape', tier: 'L',
    build: model((b) => container(b, 6.06, C.olive, true)) },
  { id: 'container_40_green', name: 'Container 40 ft (green)', cat: 'Industrial', tags: 'container shipping cargo 40ft', collide: 'shape', tier: 'L',
    build: model((b) => container(b, 12.19, C.green)) },
  { id: 'container_40_rust', name: 'Container 40 ft (rusty)', cat: 'Industrial', tags: 'container shipping cargo 40ft rust', collide: 'shape', tier: 'L',
    build: model((b) => container(b, 12.19, C.rust)) },
  { id: 'silo', name: 'Grain silo', cat: 'Rural & Farm', tags: 'silo grain farm tower', collide: 'shape', tier: 'L',
    build: model((b) => { b.cyl(2.2, 10, C.alu, 0, 0, 0, { seg: 12 }); for (let i = 1; i < 6; i++) b.cyl(2.23, 0.06, shade(C.alu, 0.85), 0, i * 1.7, 0, { seg: 12 }); b.cone(2.3, 1.5, shade(C.alu, 0.9), 0, 10, 0, { seg: 12 }); for (let i = 0; i < 14; i++) b.box(0.5, 0.04, 0.04, C.steelDark, 0, 0.4 + i * 0.7, 2.25); for (const x of [-0.25, 0.25]) b.box(0.04, 10, 0.04, C.steelDark, x, 0, 2.25); }) },
  { id: 'electric_box', name: 'Electrical cabinet', cat: 'Street', tags: 'electrical cabinet utility box street', collide: 'box',
    build: model((b) => { b.box(0.9, 1.3, 0.4, C.grey, 0, 0.1, 0); b.box(0.92, 0.1, 0.42, C.concreteDark, 0, 0, 0); b.box(0.94, 0.05, 0.46, C.greyDark, 0, 1.4, 0); for (const x of [-0.22, 0.22]) b.box(0.42, 1.2, 0.02, shade(C.grey, 1.08), x, 0.15, 0.2); b.box(0.12, 0.1, 0.01, C.yellow, 0, 1.15, 0.215); }) },
  { id: 'transformer', name: 'Transformer', cat: 'Industrial', tags: 'transformer electrical power substation', collide: 'shape',
    build: model((b) => { b.box(1.6, 0.2, 1.2, C.concrete, 0, 0, 0); b.box(1.2, 1.4, 0.8, C.greyDark, 0, 0.2, 0); for (let i = 0; i < 7; i++) { b.box(0.03, 1.1, 0.3, C.grey, -0.5 + i * 0.16, 0.3, 0.55); b.box(0.03, 1.1, 0.3, C.grey, -0.5 + i * 0.16, 0.3, -0.55); } for (let i = 0; i < 3; i++) { const x = -0.4 + i * 0.4; b.cyl(0.06, 0.4, C.ceramic, x, 1.6, 0, { seg: 6 }); b.cyl(0.09, 0.03, C.ceramic, x, 1.7, 0, { seg: 6 }); b.cyl(0.09, 0.03, C.ceramic, x, 1.85, 0, { seg: 6 }); } }) },
  { id: 'vent_rooftop', name: 'Rooftop vent', cat: 'Industrial', tags: 'vent roof hvac duct', collide: 'box',
    build: model((b) => { b.box(0.8, 0.6, 0.8, C.alu, 0, 0, 0); b.cyl(0.3, 0.4, C.alu, 0, 0.6, 0, { seg: 8 }); b.cone(0.45, 0.25, shade(C.alu, 0.9), 0, 1.05, 0, { seg: 8 }); for (let i = 0; i < 4; i++) b.box(0.03, 0.03, 0.03, C.steelDark, 0.3 * Math.cos(i * 1.57), 1.0, 0.3 * Math.sin(i * 1.57)); }) },
  { id: 'hvac_unit', name: 'Rooftop air handler', cat: 'Industrial', tags: 'hvac air conditioning roof unit', collide: 'shape',
    build: model((b) => { b.box(2.4, 1.1, 1.3, C.offwhite, 0, 0.1, 0); b.box(2.5, 0.1, 1.4, C.steelDark, 0, 0, 0); for (const x of [-0.6, 0.6]) { b.cyl(0.45, 0.05, C.greyDark, x, 1.2, 0, { seg: 10 }); b.box(0.85, 0.02, 0.06, C.black, x, 1.25, 0, { ry: 0.6 }); b.box(0.85, 0.02, 0.06, C.black, x, 1.25, 0, { ry: -0.9 }); } for (let i = 0; i < 10; i++) b.box(0.04, 0.8, 0.02, C.grey, -1.0 + i * 0.22, 0.25, 0.66); }) },
  { id: 'scaffold_tower', name: 'Scaffold tower', cat: 'Industrial', tags: 'scaffolding scaffold tower building site', collide: 'shape',
    build: model((b) => { for (const x of [-0.7, 0.7]) for (const z of [-0.6, 0.6]) b.cyl(0.024, 6, C.steel, x, 0, z, { seg: 6 }); for (const y of [0.1, 2, 4, 5.9]) { for (const z of [-0.6, 0.6]) b.hcyl(0.024, 1.4, C.steel, 0, y, z, { seg: 6 }); for (const x of [-0.7, 0.7]) b.hcyl(0.024, 1.2, C.steel, x, y, 0, { axis: 'z', seg: 6 }); } for (const y of [2, 4]) b.box(1.4, 0.05, 1.2, C.plank, 0, y + 0.03, 0); for (const [a, c] of [[0, 2], [2, 4], [4, 5.9]]) b.beam([-0.7, a, 0.6], [0.7, c, 0.6], 0.04, C.steel, { round: true }); for (let i = 0; i < 3; i++) b.box(0.25, 0.03, 0.03, C.steel, -0.5, 4.4 + i * 0.5, 0.6); }) },
  { id: 'sign_warning_board', name: 'Hazard board', cat: 'Signs & Traffic', tags: 'sign warning hazard board site', collide: 'box',
    build: model((b) => { for (const x of [-0.45, 0.45]) b.box(0.06, 1.9, 0.06, C.wood, x, 0, 0); b.box(1.0, 0.7, 0.03, C.yellow, 0, 1.15, 0.04); b.extrude([[-0.25, 0], [0.25, 0], [0, 0.42]], 0.01, C.black, 0, 1.3, 0.06); b.extrude([[-0.19, 0.04], [0.19, 0.04], [0, 0.36]], 0.01, C.yellow, 0, 1.3, 0.065); }) },
];

function container(b, len, col, open = false) {
  const w = 2.44, h = 2.59, ribs = Math.round(len / 0.3);
  b.box(len, 0.12, w, shade(col, 0.6), 0, 0, 0); b.box(len, 0.12, w, shade(col, 0.85), 0, h - 0.12, 0);
  for (const z of [-w / 2 + 0.04, w / 2 - 0.04]) b.box(len - 0.2, h - 0.24, 0.06, col, 0, 0.12, z);
  for (let i = 0; i < ribs; i += 2) for (const z of [-w / 2 - 0.01, w / 2 + 0.01]) b.box(0.15, h - 0.3, 0.04, shade(col, 0.9), -len / 2 + 0.25 + i * 0.3, 0.15, z);
  for (const x of [-len / 2, len / 2]) for (const z of [-w / 2 + 0.08, w / 2 - 0.08]) b.box(0.16, h, 0.16, shade(col, 0.75), x - Math.sign(x) * 0.08, 0, z);
  b.box(0.06, h - 0.24, w - 0.2, col, -len / 2 + 0.06, 0.12, 0);
  if (!open) {
    b.box(0.06, h - 0.24, w - 0.2, shade(col, 1.05), len / 2 - 0.06, 0.12, 0);
    for (const z of [-0.6, -0.3, 0.3, 0.6]) b.box(0.04, h - 0.4, 0.04, C.steelDark, len / 2, 0.2, z);
  } else {
    for (const s of [-1, 1]) b.box(w / 2 - 0.1, h - 0.3, 0.06, shade(col, 1.05), len / 2 + (w / 4 - 0.05), 0.15, s * (w / 2 + 0.05));
    b.box(len - 0.3, 0.02, w - 0.2, C.plank, 0, 0.12, 0);
  }
}
