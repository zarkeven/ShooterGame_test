// Interior furniture, fixtures and appliances the Kenney Furniture Kit doesn't have (offices, barracks, utility
// rooms, bathrooms). See kit.js for the builder.
import { C, model, shade } from './kit.js';

const legs4 = (b, w, d, h, t, col, inset = 0.03) => {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(t, h, t, col, sx * (w / 2 - inset - t / 2), 0, sz * (d / 2 - inset - t / 2));
};
const drawerFronts = (b, w, h0, n, dh, col, z, handle = C.steelDark) => {
  for (let i = 0; i < n; i++) {
    const y = h0 + i * dh;
    b.box(w - 0.04, dh - 0.03, 0.02, col, 0, y + 0.015, z);
    b.box(Math.min(0.14, w * 0.3), 0.02, 0.02, handle, 0, y + dh * 0.6, z + 0.02);
  }
};

export default [
  { id: 'table_folding', name: 'Folding table', cat: 'Furniture', tags: 'table folding plastic interior', collide: 'shape',
    build: model((b) => { b.box(1.8, 0.04, 0.75, C.offwhite, 0, 0.7, 0); for (const x of [-0.75, 0.75]) { b.beam([x, 0, -0.3], [x, 0.7, 0.3], 0.03, C.steelDark); b.beam([x, 0, 0.3], [x, 0.7, -0.3], 0.03, C.steelDark); } }) },
  { id: 'table_steel', name: 'Steel work table', cat: 'Furniture', tags: 'table steel metal workshop interior', collide: 'shape',
    build: model((b) => { b.box(1.6, 0.05, 0.8, C.steel, 0, 0.85, 0); b.box(1.5, 0.03, 0.7, C.steelDark, 0, 0.18, 0); legs4(b, 1.6, 0.8, 0.85, 0.05, C.steelDark); }) },
  { id: 'table_kitchen', name: 'Kitchen table', cat: 'Furniture', tags: 'table kitchen wood interior', collide: 'shape',
    build: model((b) => { b.box(1.2, 0.04, 0.8, C.woodLight, 0, 0.72, 0); b.box(1.1, 0.08, 0.7, C.wood, 0, 0.64, 0); legs4(b, 1.2, 0.8, 0.72, 0.06, C.wood, 0.05); }) },
  { id: 'desk_steel', name: 'Steel office desk', cat: 'Furniture', tags: 'desk office metal drawers interior', collide: 'shape',
    build: model((b) => {
      b.box(1.5, 0.04, 0.75, C.greyDark, 0, 0.72, 0); b.box(0.45, 0.72, 0.7, C.steel, 0.5, 0, 0); b.box(0.04, 0.72, 0.7, C.steel, -0.71, 0, 0);
      b.box(1.0, 0.5, 0.02, C.steel, -0.2, 0.2, -0.34); drawerFronts(b.sub(0.5, 0, 0.36), 0.45, 0.04, 3, 0.22, shade(C.steel, 1.08), 0);
    }) },
  { id: 'desk_computer', name: 'Desk with computer', cat: 'Office & Electronics', tags: 'desk computer monitor office interior', collide: 'shape', tier: 'M',
    build: model((b) => {
      b.box(1.4, 0.04, 0.7, C.woodLight, 0, 0.72, 0); b.box(0.04, 0.72, 0.66, C.offwhite, -0.66, 0, 0); b.box(0.4, 0.72, 0.66, C.offwhite, 0.48, 0, 0);
      b.box(1.0, 0.4, 0.02, C.offwhite, -0.15, 0.3, -0.32); drawerFronts(b.sub(0.48, 0, 0.34), 0.4, 0.04, 3, 0.22, C.white, 0);
      b.box(0.22, 0.02, 0.16, C.black, -0.1, 0.76, -0.12); b.box(0.05, 0.18, 0.04, C.black, -0.1, 0.76, -0.15); b.box(0.56, 0.34, 0.03, C.black, -0.1, 0.9, -0.15); b.box(0.52, 0.3, 0.01, C.screen, -0.1, 0.92, -0.13);
      b.box(0.45, 0.02, 0.15, C.greyDark, -0.1, 0.76, 0.12); b.box(0.06, 0.02, 0.1, C.greyDark, 0.25, 0.76, 0.14); b.box(0.2, 0.42, 0.45, C.greyDark, 0.48, 0.76, -0.05);
    }) },
  { id: 'chair_folding', name: 'Folding chair', cat: 'Furniture', tags: 'chair folding metal seat interior', collide: 'shape',
    build: model((b) => {
      b.box(0.42, 0.03, 0.4, C.greyDark, 0, 0.45, 0); b.box(0.42, 0.25, 0.03, C.greyDark, 0, 0.6, -0.2, { rx: -0.1 });
      for (const x of [-0.19, 0.19]) { b.beam([x, 0, -0.22], [x, 0.85, -0.2], 0.025, C.steel); b.beam([x, 0, 0.2], [x, 0.46, -0.05], 0.025, C.steel); }
    }) },
  { id: 'chair_plastic', name: 'Stacking chair', cat: 'Furniture', tags: 'chair plastic stacking seat interior', collide: 'shape',
    build: model((b) => { b.box(0.44, 0.04, 0.42, C.blue, 0, 0.44, 0); b.box(0.44, 0.32, 0.04, C.blue, 0, 0.5, -0.21, { rx: -0.12 }); legs4(b, 0.44, 0.42, 0.44, 0.025, C.steel, 0.02); }) },
  { id: 'stool_wood', name: 'Wooden stool', cat: 'Furniture', tags: 'stool seat wood interior', collide: 'box',
    build: model((b) => { b.cyl(0.17, 0.04, C.woodLight, 0, 0.46, 0); for (let i = 0; i < 3; i++) { const a = i * 2.094; b.beam([Math.cos(a) * 0.17, 0, Math.sin(a) * 0.17], [Math.cos(a) * 0.1, 0.46, Math.sin(a) * 0.1], 0.035, C.wood); } }) },
  { id: 'bench_locker', name: 'Changing-room bench', cat: 'Furniture', tags: 'bench seat locker room interior', collide: 'shape',
    build: model((b) => { b.box(1.6, 0.05, 0.35, C.woodLight, 0, 0.42, 0); for (const x of [-0.65, 0.65]) { b.box(0.04, 0.42, 0.3, C.steelDark, x, 0, 0); } b.box(1.3, 0.03, 0.03, C.steelDark, 0, 0.12, 0); }) },
  { id: 'bunk_military', name: 'Steel bunk bed', cat: 'Furniture', tags: 'bed bunk metal military barracks interior', collide: 'shape', tier: 'L',
    build: model((b) => {
      for (const sx of [-0.45, 0.45]) for (const sz of [-0.97, 0.97]) b.box(0.04, 1.7, 0.04, C.olive, sx, 0, sz);
      for (const y of [0.35, 1.25]) { b.box(0.94, 0.04, 1.98, C.oliveDark, 0, y, 0); b.box(0.86, 0.12, 1.9, C.khaki, 0, y + 0.04, 0); b.box(0.5, 0.08, 0.3, C.offwhite, 0, y + 0.16, -0.75); }
      for (const z of [-0.97, 0.97]) b.box(0.9, 0.04, 0.03, C.olive, 0, 1.55, z);
      for (let i = 0; i < 4; i++) b.box(0.03, 0.03, 0.2, C.olive, 0.45, 0.55 + i * 0.22, 0.97 - 0.1);
    }) },
  { id: 'cot_camp', name: 'Camp cot', cat: 'Furniture', tags: 'bed cot camp military folding', collide: 'shape',
    build: model((b) => { b.box(0.7, 0.04, 1.9, C.olive, 0, 0.4, 0); for (const x of [-0.37, 0.37]) b.box(0.03, 0.03, 1.95, C.steelDark, x, 0.4, 0); for (const z of [-0.8, 0, 0.8]) { b.beam([-0.37, 0, z - 0.1], [0.37, 0.4, z + 0.1], 0.025, C.steelDark); b.beam([0.37, 0, z - 0.1], [-0.37, 0.4, z + 0.1], 0.025, C.steelDark); } }) },
  { id: 'wardrobe', name: 'Wardrobe', cat: 'Furniture', tags: 'wardrobe closet cupboard bedroom interior', collide: 'box',
    build: model((b) => { b.box(1.0, 1.9, 0.58, C.wood, 0, 0.06, 0); b.box(1.04, 0.06, 0.6, C.woodDark, 0, 0, 0); b.box(1.04, 0.04, 0.6, C.woodDark, 0, 1.96, 0); for (const x of [-0.25, 0.25]) { b.box(0.48, 1.8, 0.02, C.woodLight, x, 0.11, 0.29); b.box(0.02, 0.2, 0.03, C.steelDark, x * 0.12, 0.9, 0.31); } }) },
  { id: 'dresser', name: 'Dresser', cat: 'Furniture', tags: 'dresser drawers bedroom interior', collide: 'box',
    build: model((b) => { b.box(1.1, 0.85, 0.5, C.woodDark, 0, 0.05, 0); b.box(1.14, 0.04, 0.52, C.wood, 0, 0.9, 0); for (const x of [-0.27, 0.27]) drawerFronts(b.sub(x, 0, 0.25), 0.54, 0.08, 3, 0.26, C.wood, 0, C.gold); }) },
  { id: 'shelf_metal', name: 'Metal shelving (empty)', cat: 'Furniture', tags: 'shelf shelving storage metal warehouse interior', collide: 'shape',
    build: model((b) => { for (const sx of [-0.58, 0.58]) for (const sz of [-0.2, 0.2]) b.box(0.035, 1.9, 0.035, C.steelDark, sx, 0, sz); for (const y of [0.1, 0.55, 1.0, 1.45, 1.88]) b.box(1.2, 0.025, 0.44, C.steel, 0, y, 0); }) },
  { id: 'shelf_metal_stocked', name: 'Metal shelving (stocked)', cat: 'Furniture', tags: 'shelf shelving storage boxes warehouse interior', collide: 'shape',
    build: model((b) => {
      for (const sx of [-0.58, 0.58]) for (const sz of [-0.2, 0.2]) b.box(0.035, 1.9, 0.035, C.steelDark, sx, 0, sz);
      const cols = [C.tan, C.sand, C.offwhite, C.khaki, C.blue, C.red];
      [0.1, 0.55, 1.0, 1.45, 1.88].forEach((y, i) => {
        b.box(1.2, 0.025, 0.44, C.steel, 0, y, 0);
        if (i < 4) for (let k = 0; k < 3; k++) { const h = 0.2 + ((i * 3 + k) % 3) * 0.06; b.box(0.3, h, 0.34, cols[(i * 2 + k) % cols.length], -0.38 + k * 0.38, y + 0.025, 0); }
      });
    }) },
  { id: 'filing_cabinet', name: 'Filing cabinet', cat: 'Office & Electronics', tags: 'filing cabinet drawers office metal', collide: 'box', tier: 'M',
    build: model((b) => { b.box(0.47, 1.32, 0.62, C.grey, 0, 0, 0); drawerFronts(b.sub(0, 0, 0.31), 0.47, 0.02, 4, 0.325, shade(C.grey, 1.1), 0); }) },
  { id: 'filing_cabinet_low', name: 'Low filing cabinet', cat: 'Office & Electronics', tags: 'filing cabinet drawers office metal', collide: 'box', tier: 'M',
    build: model((b) => { b.box(0.47, 0.72, 0.62, C.greyDark, 0, 0, 0); drawerFronts(b.sub(0, 0, 0.31), 0.47, 0.02, 2, 0.35, C.grey, 0); }) },
  { id: 'locker', name: 'Locker', cat: 'Furniture', tags: 'locker metal storage changing room interior', collide: 'box',
    build: model((b) => { b.box(0.4, 1.85, 0.5, C.green, 0, 0, 0); b.box(0.36, 1.75, 0.02, shade(C.green, 1.1), 0, 0.05, 0.25); for (let i = 0; i < 4; i++) b.box(0.2, 0.015, 0.01, C.greyDark, 0, 1.55 + i * 0.04, 0.265); b.box(0.03, 0.1, 0.03, C.steel, 0.13, 0.95, 0.27); }) },
  { id: 'locker_row', name: 'Row of lockers', cat: 'Furniture', tags: 'locker metal storage changing room interior', collide: 'box',
    build: model((b) => { for (let k = 0; k < 4; k++) { const x = (k - 1.5) * 0.4, col = k % 2 ? C.grey : shade(C.grey, 1.1); b.box(0.4, 1.85, 0.5, col, x, 0, 0); b.box(0.36, 1.75, 0.02, shade(col, 1.08), x, 0.05, 0.25); for (let i = 0; i < 3; i++) b.box(0.2, 0.015, 0.01, C.greyDark, x, 1.55 + i * 0.05, 0.265); b.box(0.03, 0.1, 0.03, C.steelDark, x + 0.13, 0.95, 0.27); } }) },
  { id: 'whiteboard', name: 'Whiteboard on stand', cat: 'Office & Electronics', tags: 'whiteboard board office meeting', collide: 'box',
    build: model((b) => { b.box(1.5, 0.95, 0.03, C.alu, 0, 0.9, 0); b.box(1.44, 0.89, 0.01, C.white, 0, 0.93, 0.02); b.box(1.2, 0.03, 0.06, C.alu, 0, 0.88, 0.04); for (const x of [-0.7, 0.7]) { b.box(0.04, 1.9, 0.04, C.alu, x, 0, 0); b.box(0.04, 0.04, 0.6, C.alu, x, 0, 0); } }) },
  { id: 'noticeboard', name: 'Noticeboard', cat: 'Decor & Lighting', tags: 'noticeboard cork board wall office', collide: 'none',
    build: model((b) => { b.box(1.2, 0.9, 0.03, C.woodDark, 0, 0, 0); b.box(1.12, 0.82, 0.01, 0xa8865a, 0, 0.04, 0.02); const ps = [C.white, C.cream, C.yellow, C.white, C.offwhite]; ps.forEach((c, i) => b.box(0.18 + (i % 2) * 0.06, 0.24, 0.005, c, -0.4 + i * 0.2, 0.15 + (i % 3) * 0.2, 0.027, { rz: (i - 2) * 0.06 })); }) },
  { id: 'server_rack', name: 'Server rack', cat: 'Office & Electronics', tags: 'server rack computer electronics data', collide: 'box', tier: 'M',
    build: model((b) => { b.box(0.6, 2.0, 0.9, C.black, 0, 0, 0); for (let i = 0; i < 9; i++) { b.box(0.52, 0.14, 0.02, i % 3 ? C.greyDark : C.grey, 0, 0.15 + i * 0.19, 0.45); b.box(0.04, 0.02, 0.01, i % 2 ? C.green : C.orange, 0.2, 0.22 + i * 0.19, 0.465); } }) },
  { id: 'computer_tower', name: 'Computer tower', cat: 'Office & Electronics', tags: 'computer pc tower electronics office', collide: 'none',
    build: model((b) => { b.box(0.2, 0.44, 0.45, C.greyDark, 0, 0, 0); b.box(0.16, 0.08, 0.01, C.black, 0, 0.32, 0.225); b.box(0.02, 0.02, 0.01, C.teal, 0.05, 0.2, 0.226); }) },
  { id: 'printer', name: 'Office printer', cat: 'Office & Electronics', tags: 'printer copier office electronics', collide: 'box', tier: 'M',
    build: model((b) => { b.box(0.6, 0.7, 0.55, C.offwhite, 0, 0, 0); b.box(0.62, 0.2, 0.6, C.grey, 0, 0.7, 0); b.box(0.4, 0.02, 0.25, C.white, 0, 0.9, 0.05); b.box(0.2, 0.08, 0.02, C.greyDark, 0.15, 0.78, 0.3); for (const y of [0.1, 0.35]) b.box(0.5, 0.18, 0.02, shade(C.offwhite, 0.95), 0, y, 0.28); }) },
  { id: 'water_cooler', name: 'Water cooler', cat: 'Office & Electronics', tags: 'water cooler dispenser office', collide: 'box',
    build: model((b) => { b.box(0.32, 1.0, 0.32, C.offwhite, 0, 0, 0); b.cyl(0.14, 0.42, C.glass, 0, 1.0, 0, { o: 0.7, seg: 8 }); b.box(0.08, 0.05, 0.04, C.blue, -0.06, 0.8, 0.17); b.box(0.08, 0.05, 0.04, C.red, 0.06, 0.8, 0.17); }) },
  { id: 'vending_machine', name: 'Vending machine', cat: 'Office & Electronics', tags: 'vending machine drinks snacks', collide: 'box', tier: 'M',
    build: model((b) => {
      b.box(0.9, 1.85, 0.8, C.red, 0, 0, 0); b.box(0.6, 1.3, 0.02, C.glassDark, -0.1, 0.45, 0.4);
      for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) b.box(0.1, 0.14, 0.02, [C.blue, C.yellow, C.green, C.orange][(r + c) % 4], -0.32 + c * 0.145, 0.55 + r * 0.24, 0.39);
      b.box(0.16, 0.5, 0.02, C.black, 0.33, 0.9, 0.4); b.box(0.5, 0.15, 0.02, C.black, -0.1, 0.15, 0.4);
    }) },
  { id: 'photocopier', name: 'Photocopier', cat: 'Office & Electronics', tags: 'photocopier copier office', collide: 'box', tier: 'M',
    build: model((b) => { b.box(0.7, 0.9, 0.65, C.offwhite, 0, 0, 0); b.box(0.72, 0.12, 0.68, C.greyDark, 0, 0.9, 0); b.box(0.6, 0.05, 0.5, C.grey, 0, 1.02, -0.05); b.box(0.25, 0.04, 0.12, C.screen, 0.2, 1.02, 0.25); for (const y of [0.08, 0.32, 0.56]) b.box(0.6, 0.2, 0.02, shade(C.offwhite, 0.94), 0, y, 0.33); }) },
  { id: 'desk_phone', name: 'Desk phone', cat: 'Office & Electronics', tags: 'phone telephone office desk', collide: 'none',
    build: model((b) => { b.box(0.2, 0.06, 0.22, C.black, 0, 0, 0, { rx: -0.15 }); b.box(0.22, 0.04, 0.06, C.greyDark, 0, 0.07, -0.06); }) },
  { id: 'radio_field', name: 'Field radio', cat: 'Office & Electronics', tags: 'radio military field equipment', collide: 'none',
    build: model((b) => { b.box(0.38, 0.28, 0.22, C.oliveDark, 0, 0, 0); b.box(0.3, 0.14, 0.01, C.black, 0, 0.08, 0.111); for (let i = 0; i < 3; i++) b.cyl(0.02, 0.03, C.grey, -0.1 + i * 0.1, 0.12, 0.12, { rx: Math.PI / 2, seg: 6, centre: true }); b.cyl(0.006, 0.8, C.black, 0.15, 0.28, -0.07, { seg: 6 }); b.box(0.06, 0.12, 0.05, C.black, -0.2, 0.1, 0.0); }) },
  { id: 'crt_monitor', name: 'Old computer', cat: 'Office & Electronics', tags: 'computer monitor crt old office', collide: 'none',
    build: model((b) => { b.box(0.4, 0.36, 0.4, C.cream, 0, 0.1, 0); b.box(0.3, 0.24, 0.01, C.screen, 0, 0.16, 0.205); b.box(0.44, 0.1, 0.44, C.cream, 0, 0, 0); b.box(0.42, 0.03, 0.16, C.cream, 0, 0, 0.36); }) },
  { id: 'bathtub', name: 'Bathtub', cat: 'Kitchen & Bath', tags: 'bath bathtub bathroom interior', collide: 'shape',
    build: model((b) => { b.box(1.7, 0.08, 0.75, C.ceramic, 0, 0, 0); b.box(1.7, 0.5, 0.06, C.ceramic, 0, 0.08, 0.345); b.box(1.7, 0.5, 0.06, C.ceramic, 0, 0.08, -0.345); b.box(0.06, 0.5, 0.63, C.ceramic, 0.82, 0.08, 0); b.box(0.06, 0.5, 0.63, C.ceramic, -0.82, 0.08, 0); b.box(1.58, 0.02, 0.63, C.glass, 0, 0.35, 0, { o: 0.6 }); b.cyl(0.02, 0.18, C.chrome, -0.8, 0.58, 0, { seg: 6 }); b.box(0.12, 0.02, 0.03, C.chrome, -0.75, 0.74, 0); }) },
  { id: 'shower', name: 'Shower cubicle', cat: 'Kitchen & Bath', tags: 'shower bathroom cubicle interior', collide: 'shape',
    build: model((b) => { b.box(0.9, 0.12, 0.9, C.ceramic, 0, 0, 0); b.box(0.9, 2.0, 0.04, C.offwhite, 0, 0.12, -0.43); b.box(0.04, 2.0, 0.9, C.offwhite, -0.43, 0.12, 0); b.box(0.02, 1.9, 0.86, C.glass, 0.44, 0.12, 0, { o: 0.35 }); b.box(0.86, 1.9, 0.02, C.glass, 0, 0.12, 0.44, { o: 0.35 }); b.box(0.025, 0.025, 0.4, C.chrome, 0, 1.9, -0.25); b.cyl(0.07, 0.03, C.chrome, 0, 1.87, -0.05, { seg: 8 }); }) },
  { id: 'washing_machine', name: 'Washing machine', cat: 'Kitchen & Bath', tags: 'washing machine laundry appliance interior', collide: 'box',
    build: model((b) => { b.box(0.6, 0.85, 0.6, C.white, 0, 0, 0); b.cyl(0.2, 0.03, C.grey, 0, 0.42, 0.31, { rx: Math.PI / 2, seg: 10, centre: true }); b.cyl(0.15, 0.035, C.glassDark, 0, 0.42, 0.315, { rx: Math.PI / 2, seg: 10, centre: true }); b.box(0.56, 0.08, 0.02, C.offwhite, 0, 0.74, 0.3); b.cyl(0.03, 0.02, C.grey, 0.18, 0.78, 0.31, { rx: Math.PI / 2, seg: 6, centre: true }); }) },
  { id: 'radiator', name: 'Radiator', cat: 'Kitchen & Bath', tags: 'radiator heater wall interior', collide: 'none',
    build: model((b) => { for (let i = 0; i < 10; i++) b.box(0.06, 0.6, 0.08, C.white, -0.36 + i * 0.08, 0.12, 0); b.box(0.8, 0.04, 0.05, C.white, 0, 0.14, 0); b.box(0.8, 0.04, 0.05, C.white, 0, 0.66, 0); b.box(0.02, 0.12, 0.02, C.chrome, -0.42, 0, 0); }) },
  { id: 'boiler', name: 'Water heater', cat: 'Kitchen & Bath', tags: 'boiler water heater utility interior', collide: 'box',
    build: model((b) => { b.cyl(0.28, 1.45, C.offwhite, 0, 0.05, 0, { seg: 10 }); b.cyl(0.3, 0.05, C.greyDark, 0, 0, 0, { seg: 10 }); b.cyl(0.24, 0.05, C.greyDark, 0, 1.5, 0, { seg: 10 }); b.pipe([0.1, 1.5, 0], [0.1, 1.9, 0], 0.025, C.copper); b.pipe([-0.1, 1.5, 0], [-0.1, 1.9, 0], 0.025, C.copper); b.box(0.12, 0.08, 0.04, C.greyDark, 0, 0.3, 0.28); }) },
  { id: 'sink_utility', name: 'Utility sink', cat: 'Kitchen & Bath', tags: 'sink utility laundry interior', collide: 'shape',
    build: model((b) => { b.box(0.6, 0.06, 0.5, C.steel, 0, 0.82, 0); for (const [x, z, w, d] of [[0, 0.23, 0.6, 0.04], [0, -0.23, 0.6, 0.04], [0.28, 0, 0.04, 0.5], [-0.28, 0, 0.04, 0.5]]) b.box(w, 0.25, d, C.steel, x, 0.82, z); legs4(b, 0.6, 0.5, 0.82, 0.04, C.steelDark, 0); b.pipe([0, 1.07, -0.22], [0, 1.25, -0.22], 0.015, C.chrome); b.pipe([0, 1.25, -0.22], [0, 1.25, -0.05], 0.015, C.chrome); }) },
  { id: 'oven_range', name: 'Gas range', cat: 'Kitchen & Bath', tags: 'stove oven cooker gas kitchen interior', collide: 'box',
    build: model((b) => { b.box(0.76, 0.9, 0.65, C.steel, 0, 0, 0); b.box(0.6, 0.45, 0.02, C.glassDark, 0, 0.2, 0.33); b.box(0.5, 0.03, 0.03, C.chrome, 0, 0.72, 0.36); for (const x of [-0.18, 0.18]) for (const z of [-0.15, 0.15]) { b.cyl(0.1, 0.02, C.black, x, 0.9, z, { seg: 8 }); } for (let i = 0; i < 4; i++) b.cyl(0.025, 0.03, C.black, -0.27 + i * 0.18, 0.8, 0.33, { rx: Math.PI / 2, seg: 6, centre: true }); b.box(0.76, 0.12, 0.05, C.steel, 0, 0.9, -0.3); }) },
  { id: 'counter_long', name: 'Long kitchen counter', cat: 'Kitchen & Bath', tags: 'counter kitchen cabinet worktop interior', collide: 'shape',
    build: model((b) => { b.box(2.4, 0.86, 0.6, C.offwhite, 0, 0.05, 0); b.box(2.38, 0.05, 0.58, C.black, 0, 0, 0.02); b.box(2.44, 0.04, 0.64, C.woodLight, 0, 0.91, 0.01); for (let i = 0; i < 4; i++) { const x = -0.9 + i * 0.6; b.box(0.57, 0.66, 0.02, C.white, x, 0.1, 0.3); b.box(0.57, 0.12, 0.02, C.white, x, 0.77, 0.3); b.box(0.12, 0.02, 0.02, C.steel, x, 0.83, 0.32); } }) },
  { id: 'mop_bucket', name: 'Mop bucket', cat: 'Kitchen & Bath', tags: 'mop bucket cleaning janitor', collide: 'none',
    build: model((b) => { b.box(0.42, 0.3, 0.32, C.yellow, 0, 0.06, 0); for (const x of [-0.17, 0.17]) for (const z of [-0.12, 0.12]) b.cyl(0.03, 0.06, C.black, x, 0, z, { seg: 6 }); b.box(0.16, 0.14, 0.3, C.greyDark, 0.12, 0.36, 0); b.beam([-0.05, 0.1, 0], [0.05, 1.3, 0.05], 0.025, C.wood, { round: true }); }) },
  { id: 'fireplace', name: 'Fireplace', cat: 'Decor & Lighting', tags: 'fireplace hearth living interior', collide: 'shape', tier: 'M',
    build: model((b) => { b.box(1.5, 0.08, 0.6, C.stone, 0, 0, 0.1); b.box(0.3, 1.0, 0.4, C.brick, -0.6, 0.08, 0); b.box(0.3, 1.0, 0.4, C.brick, 0.6, 0.08, 0); b.box(1.5, 0.25, 0.4, C.brick, 0, 0.83, 0); b.box(1.6, 0.06, 0.5, C.woodDark, 0, 1.08, 0.02); b.box(0.9, 0.75, 0.05, C.black, 0, 0.08, -0.18); for (const x of [-0.15, 0.15]) b.hcyl(0.05, 0.6, C.bark, x, 0.15, 0, { axis: 'z', seg: 6 }); }) },
  { id: 'piano_upright', name: 'Upright piano', cat: 'Furniture', tags: 'piano music instrument interior', collide: 'box',
    build: model((b) => { b.box(1.45, 1.2, 0.35, C.black, 0, 0.05, -0.12); b.box(1.45, 0.08, 0.6, C.black, 0, 0, 0); b.box(1.4, 0.05, 0.25, C.black, 0, 0.68, 0.15); b.box(1.3, 0.02, 0.14, C.white, 0, 0.72, 0.2); for (const x of [-0.68, 0.68]) b.box(0.06, 0.7, 0.3, C.black, x, 0, 0.12); b.box(0.8, 0.04, 0.35, C.black, 0, 0.45, 0.7); legs4(b, 0.8, 0.35, 0.45, 0.04, C.black, 0); }) },
  { id: 'pool_table', name: 'Pool table', cat: 'Furniture', tags: 'pool billiards table bar interior', collide: 'shape',
    build: model((b) => { b.box(2.3, 0.16, 1.3, C.woodDark, 0, 0.66, 0); b.box(2.1, 0.02, 1.1, C.green, 0, 0.82, 0); for (const [x, z, w, d] of [[0, 0.6, 2.3, 0.1], [0, -0.6, 2.3, 0.1], [1.1, 0, 0.1, 1.3], [-1.1, 0, 0.1, 1.3]]) b.box(w, 0.06, d, C.woodDark, x, 0.82, z); for (const x of [-0.9, 0.9]) for (const z of [-0.45, 0.45]) b.box(0.14, 0.66, 0.14, C.woodDark, x, 0, z); }) },
  { id: 'clock_wall', name: 'Wall clock', cat: 'Decor & Lighting', tags: 'clock wall decor interior', collide: 'none',
    build: model((b) => { b.cyl(0.17, 0.04, C.black, 0, 0, 0, { rx: Math.PI / 2, seg: 12, centre: true }); b.cyl(0.15, 0.045, C.white, 0, 0, 0.002, { rx: Math.PI / 2, seg: 12, centre: true }); b.box(0.012, 0.1, 0.01, C.black, 0, 0.04, 0.03); b.box(0.08, 0.012, 0.01, C.black, 0.035, 0, 0.03); }) },
  ...[['picture_landscape', 'Landscape picture', 0.8, 0.55, [C.blue, C.green, C.leaf]], ['picture_portrait', 'Portrait picture', 0.45, 0.6, [C.fabricRed, C.cream, C.woodDark]], ['picture_abstract', 'Abstract picture', 0.7, 0.7, [C.yellow, C.navy, C.red]]].map(([id, name, w, h, cs]) => ({
    id, name, cat: 'Decor & Lighting', tags: 'picture painting frame wall decor', collide: 'none',
    build: model((b) => { b.box(w, h, 0.03, C.woodDark, 0, 0, 0); b.box(w - 0.08, (h - 0.08) / 2, 0.01, cs[0], 0, h / 2, 0.016); b.box(w - 0.08, (h - 0.08) / 2, 0.01, cs[1], 0, 0.04, 0.016); b.box((w - 0.08) / 3, (h - 0.08) / 3, 0.012, cs[2], w / 8, h / 3, 0.018); }),
  })),
  { id: 'curtains', name: 'Curtains', cat: 'Decor & Lighting', tags: 'curtains drapes window interior', collide: 'none',
    build: model((b) => { b.cyl(0.015, 1.8, C.woodDark, 0, 2.2, 0, { rz: Math.PI / 2, seg: 6, centre: true }); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.box(0.12, 2.1, 0.05, i % 2 ? C.fabricRed : shade(C.fabricRed, 0.85), s * (0.55 + i * 0.1), 0.08, (i % 2) * 0.04); }) },
  { id: 'mirror_standing', name: 'Standing mirror', cat: 'Decor & Lighting', tags: 'mirror bedroom interior', collide: 'box',
    build: model((b) => { b.box(0.55, 1.6, 0.04, C.woodDark, 0, 0.1, 0, { rx: -0.12 }); b.box(0.47, 1.5, 0.01, C.glass, 0, 0.15, 0.025, { rx: -0.12 }); b.beam([0, 0, -0.35], [0, 1.0, -0.08], 0.04, C.woodDark); }) },
  { id: 'light_fluorescent', name: 'Fluorescent ceiling light', cat: 'Decor & Lighting', tags: 'light lamp ceiling fluorescent office', collide: 'none',
    build: model((b) => { b.box(1.25, 0.06, 0.3, C.offwhite, 0, 0.04, 0); b.box(1.2, 0.02, 0.26, C.cream, 0, 0.02, 0); b.box(0.02, 0.04, 0.02, C.grey, -0.4, 0.1, 0); b.box(0.02, 0.04, 0.02, C.grey, 0.4, 0.1, 0); }) },
  { id: 'light_bulb_hanging', name: 'Hanging bulb', cat: 'Decor & Lighting', tags: 'light lamp bulb ceiling hanging', collide: 'none',
    build: model((b) => { b.cyl(0.004, 0.8, C.black, 0, 0.12, 0, { seg: 6 }); b.cyl(0.03, 0.05, C.black, 0, 0.08, 0, { seg: 6 }); b.sphere(0.05, C.cream, 0, 0.05, 0, { w: 6, h: 4 }); b.cone(0.16, 0.12, C.greyDark, 0, 0.06, 0, { seg: 8 }); }) },
  { id: 'wall_vent', name: 'Wall vent', cat: 'Decor & Lighting', tags: 'vent grille air wall', collide: 'none',
    build: model((b) => { b.box(0.5, 0.35, 0.03, C.grey, 0, 0, 0); for (let i = 0; i < 6; i++) b.box(0.44, 0.02, 0.04, C.greyDark, 0, 0.04 + i * 0.05, 0.01, { rx: 0.5 }); }) },
  { id: 'ac_indoor', name: 'Wall air conditioner', cat: 'Decor & Lighting', tags: 'air conditioner ac wall unit', collide: 'none',
    build: model((b) => { b.box(0.9, 0.28, 0.22, C.white, 0, 0, 0); b.box(0.8, 0.04, 0.02, C.grey, 0, 0.04, 0.11, { rx: -0.4 }); b.box(0.06, 0.02, 0.01, C.teal, 0.36, 0.2, 0.112); }) },
  { id: 'fan_floor', name: 'Floor fan', cat: 'Decor & Lighting', tags: 'fan electric floor', collide: 'none',
    build: model((b) => { b.cyl(0.18, 0.04, C.greyDark, 0, 0, 0, { seg: 8 }); b.cyl(0.02, 1.0, C.grey, 0, 0.04, 0, { seg: 6 }); b.cyl(0.24, 0.12, C.grey, 0, 1.15, 0, { rx: Math.PI / 2, seg: 10, open: true, centre: true }); b.box(0.04, 0.4, 0.01, C.offwhite, 0, 0.95, 0); b.box(0.4, 0.04, 0.01, C.offwhite, 0, 1.13, 0); b.box(0.12, 0.12, 0.12, C.greyDark, 0, 1.09, -0.1); }) },
  { id: 'bin_office', name: 'Wastepaper bin', cat: 'Clutter', tags: 'bin trash office paper', collide: 'none',
    build: model((b) => { b.cyl(0.13, 0.34, C.greyDark, 0, 0, 0, { r2: 0.15, seg: 8, open: true }); b.cyl(0.13, 0.01, C.black, 0, 0, 0, { seg: 8 }); b.sphere(0.06, C.white, 0.03, 0.3, 0.02, { w: 5, h: 4 }); }) },
  { id: 'coat_hooks', name: 'Coat hooks with coats', cat: 'Decor & Lighting', tags: 'coat hooks wall clothes', collide: 'none',
    build: model((b) => { b.box(0.9, 0.08, 0.03, C.wood, 0, 1.6, 0); [C.olive, C.navy, C.khaki].forEach((c, i) => { const x = -0.3 + i * 0.3; b.box(0.02, 0.02, 0.08, C.steelDark, x, 1.62, 0.04); b.box(0.34, 0.8, 0.12, c, x, 0.78, 0.08); b.box(0.2, 0.08, 0.12, shade(c, 0.85), x, 1.52, 0.08); }); }) },
];
