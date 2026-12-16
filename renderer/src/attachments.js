// Weapon attachments: eight categories (muzzle, optic, underbarrel, magazine, ammo, stock, laser, light), one pick each
// per gun, and at most MAX_ATT on one gun (cleanAtt enforces it, also for codes that arrive over the network).
//
// gunDef(id, att) returns the weapon's stats with the attachments applied (a cached copy of WEAPONS[id]); a stock gun
// (no attachments) is WEAPONS[id] itself. Every stock gun has plain iron sights (see weapons.js); optics are
// attachments. The same copy drives the viewmodel, damage, recoil, sound and the 3D model (def.model), so what you see
// matches how it handles.
//
// Over the network a gun's attachments travel as a short code: the option ids in category order, comma separated
// ("sup,dot,,ext,,": suppressor, red dot, standard mag). See encodeAtt / decodeAtt.
import { WEAPONS } from './weapons.js';

// (the order is the order of the network code: new categories go at the end)
export const ATT_CATS = [
  { key: 'muzzle', label: 'Muzzle' },
  { key: 'optic', label: 'Optic' },
  { key: 'grip', label: 'Underbarrel' },
  { key: 'mag', label: 'Magazine' },
  { key: 'ammo', label: 'Ammunition' },
  { key: 'stock', label: 'Stock' },
  { key: 'laser', label: 'Laser' },
  { key: 'light', label: 'Light' },
];
export const MAX_ATT = 5;      // attachments on one gun

// gun families whose model can carry a rail optic (the others have fixed sights only)
const OPTIC_KINDS = new Set(['ar', 'ak', 'saw', 'aug', 'ksg', 'amr', 'bolt', 'mp7', 'mp9', 'vector', 'ump', 'p90']);
const LONG = ['rifle', 'marksman', 'sniper', 'lmg', 'smg'];
const GUNS = ['rifle', 'marksman', 'sniper', 'lmg', 'smg', 'shotgun', 'pistol'];

// ---------------------------------------------------------------- stat helpers
const scaleDmg = (d, k) => {
  if (d.dmg) d.dmg = d.dmg.map((v) => v * k);
  if (d.falloff) d.falloff = d.falloff.map(([r, v]) => [r, v * k]);
};
const scaleRange = (d, k) => {
  if (d.range) d.range = d.range.map((v) => v * k);
  if (d.falloff) d.falloff = d.falloff.map(([r, v]) => [r * k, v]);
};
const reloads = (d, k) => {
  for (const f of ['reload', 'reloadEmpty', 'perShell', 'reloadStart']) if (d[f]) d[f] *= k;
};
const recoil = (d, v = 1, h = 1, extra = {}) => {
  d.recoil.v *= v; d.recoil.h *= h;
  for (const [k, m] of Object.entries(extra)) d.recoil[k] *= m;
};

// Every option: name, one-line effect text, which weapon classes may use it (`for`), optional extra test (`ok`),
// and apply(def, base) which edits the copy (stats and def.model for the look).
export const ATTACHMENTS = {
  muzzle: {
    sup: {
      name: 'Suppressor', desc: 'Quiet: no enemy minimap ping, harder to hear. −15% range, slightly slower ADS.', for: GUNS,
      ok: (b) => !b.sound?.suppressed && b.cat !== 'shotgun',
      apply(d) { d.sound = { ...d.sound, suppressed: true }; scaleRange(d, 0.85); recoil(d, 0.95); d.adsTime *= 1.05; d.model.suppressor = true; },
    },
    comp: {
      name: 'Compensator', desc: '−20% vertical recoil. Bigger muzzle flash.', for: LONG.concat('pistol'), ok: (b) => !b.sound?.suppressed,
      apply(d) { recoil(d, 0.8); d.flashScale = 1.4; d.model.muzzle = 'ak74'; },
    },
    brake: {
      name: 'Muzzle Brake', desc: '−30% horizontal recoil, −15% first-shot kick. Slightly slower ADS.', for: LONG, ok: (b) => !b.sound?.suppressed,
      apply(d) { recoil(d, 1, 0.7, { first: 0.85 }); d.adsTime *= 1.04; d.model.muzzle = 'brake'; },
    },
    flash: {
      name: 'Flash Hider', desc: 'Hides most of your muzzle flash. −8% recoil.', for: LONG.concat('pistol'), ok: (b) => !b.sound?.suppressed,
      apply(d) { recoil(d, 0.92, 0.92); d.flashScale = 0.35; d.model.muzzle = 'prong'; },
    },
    choke: {
      name: 'Choke', desc: 'Pellet spread 25% tighter: more pellets land further out.', for: ['shotgun'],
      apply(d) { d.spread *= 0.75; d.model.muzzle = 'cone'; },
    },
  },
  optic: {
    dot: {
      name: 'Red Dot', desc: 'Clear dot sight, a little more zoom (1.25×).', for: ['rifle', 'marksman', 'sniper', 'lmg', 'smg', 'shotgun'],
      apply(d) { d.sight = 'dot'; d.model.sight = 'dot'; d.adsFov = 1.25; },
    },
    holo: {
      name: 'Holographic', desc: 'Ring-and-dot sight, 1.3× zoom. 3% slower ADS.', for: ['rifle', 'marksman', 'sniper', 'lmg', 'smg', 'shotgun'],
      apply(d) { d.sight = 'holo'; d.model.sight = 'holo'; d.adsFov = 1.3; d.adsTime *= 1.03; },
    },
    scope: {
      name: 'Combat Scope 2.5×', desc: '2.5× magnified scope for mid range. Some sway (Shift holds breath) and it glints. 12% slower ADS.', for: ['rifle', 'marksman', 'sniper', 'lmg'],
      apply(d) { d.sight = 'scope'; d.model.sight = 'scope'; d.adsFov = 2.0; d.adsTime *= 1.12; d.adsMove *= 0.9; },
    },
    thermal: {
      name: 'Thermal Scope', desc: '3× scope that shows people as bright heat signatures on a dark grey world, and sees through smoke. Glints and sways like the combat scope. 15% slower ADS.', for: ['rifle', 'marksman', 'sniper', 'lmg'],
      apply(d) { d.sight = 'scope'; d.model.sight = 'scope'; d.adsFov = 2.6; d.adsTime *= 1.15; d.adsMove *= 0.9; d.thermal = true; },
    },
    sniper: {
      name: 'Sniper Scope', desc: 'High-power scope with full overlay, sway and hold breath. Glints when aimed at enemies. 20% slower ADS.', for: ['marksman', 'sniper'],
      apply(d, b) { d.sight = 'sniper'; d.model.sight = 'sniper'; d.adsFov = b.scopeFov || 4; d.adsTime *= 1.2; },
    },
  },
  grip: {
    vert: {
      name: 'Vertical Grip', desc: '−15% vertical recoil, faster recovery. 5% slower ADS.', for: LONG, ok: (b) => b.model?.kind !== 'p90',
      apply(d) { recoil(d, 0.85, 1, { recover: 1.15 }); d.adsTime *= 1.05; d.model.grip2 = 'vert'; },
    },
    angled: {
      name: 'Angled Grip', desc: '12% faster ADS, −10% horizontal recoil.', for: LONG, ok: (b) => b.model?.kind !== 'p90',
      apply(d) { d.adsTime *= 0.88; recoil(d, 1, 0.9); d.model.grip2 = 'angled'; },
    },
    stub: {
      name: 'Stubby Grip', desc: 'Tighter hip fire (−15%) and faster sprint-to-fire. +5% recoil.', for: LONG, ok: (b) => b.model?.kind !== 'p90',
      apply(d) { d.hip *= 0.85; d.sprintToFire *= 0.85; recoil(d, 1.05, 1.05); d.model.grip2 = 'stub'; },
    },
  },
  mag: {
    ext: {
      name: 'Extended Mag', desc: '+50% magazine (+25% on machine guns). 15% slower reload, slightly slower ADS.', for: LONG.concat('pistol'),
      apply(d) { d.mag = Math.round(d.mag * (d.cat === 'lmg' ? 1.25 : 1.5)); reloads(d, 1.15); d.adsTime *= 1.06; d.model.magLen = (d.model.magLen ?? 0.18) * 1.45; },
    },
    fast: {
      name: 'Fast Mag', desc: '25% faster reloads.', for: LONG.concat('pistol'),
      apply(d) { reloads(d, 0.75); d.model.magColor = 0x8a7b5a; },
    },
    tube: {
      name: 'Extended Tube', desc: 'Two more shells. Slightly heavier.', for: ['shotgun'], ok: (b) => !!b.perShell,
      apply(d) { d.mag += 2; d.move *= 0.98; },
    },
  },
  ammo: {
    hollow: {
      name: 'Hollow Point', desc: '+12% damage, −20% range.', for: LONG.concat('pistol'),
      apply(d) { scaleDmg(d, 1.12); scaleRange(d, 0.8); },
    },
    match: {
      name: 'Match Grade', desc: 'Headshots do 20% more. +10% range.', for: LONG.concat('pistol'),
      apply(d) { d.head *= 1.2; scaleRange(d, 1.1); },
    },
    hv: {
      name: 'High Velocity', desc: '+30% range before damage drops. −5% damage.', for: LONG.concat('pistol'),
      apply(d) { scaleRange(d, 1.3); scaleDmg(d, 0.95); },
    },
    dragon: {
      name: 'Dragon’s Breath', desc: 'Flaming pellets: 25% less damage, but anyone hit burns for 3 s (about 48 more). Orange tracers.', for: ['shotgun'],
      apply(d) { scaleDmg(d, 0.75); d.incendiary = { burn: 3, dps: 16 }; },
    },
    incendiary: {
      name: 'Incendiary Rounds', desc: '10% less damage, but every hit sets the target burning for 2 s (about 24 more). Orange tracers.', for: LONG,
      ids: ['kv47', 'kv74', 'kv47s', 'tundra', 'hammer', 'deluge', 'goliath'],
      apply(d) { scaleDmg(d, 0.9); d.incendiary = { burn: 2, dps: 12 }; },
    },
    blk300: {
      name: '.300 Blackout', desc: 'Heavy subsonic-weight rounds: double damage, but a 10-round magazine (whatever the mag) and semi-auto only.', for: ['rifle'],
      ids: ['ar4', 'b77'],
      apply(d) { scaleDmg(d, 2); d.mag = 10; d.modes = ['semi']; d.model.magLen = (d.model.magLen ?? 0.18) * 0.6; d.model.magColor = 0x3a3324; },
    },
    slug: {
      name: 'Slugs', desc: 'One heavy slug instead of pellets: needs aim, hits hard and reaches much further.', for: ['shotgun'],
      apply(d) {
        const p = d.pellets || 8;
        d.falloff = (d.falloff || [[8, d.dmg[0]], [20, d.dmg[1]]]).map(([r, v]) => [r * 4, v * p * 0.42]);   // 4× buckshot's reach
        d.dmg = [d.falloff[0][1], d.falloff[2]?.[1] ?? d.falloff[1][1], d.falloff[d.falloff.length - 1][1]];
        d.range = [d.falloff[0][0], d.falloff[2]?.[0] ?? 40];
        d.pellets = 1; d.spread = 0; d.head = 1.4;
      },
    },
  },
  stock: {
    light: {
      name: 'Lightweight Stock', desc: '+5% movement, +10% aimed movement, faster sprint-to-fire. +12% recoil.', for: LONG.concat('shotgun'),
      apply(d) { d.move *= 1.05; d.adsMove *= 1.1; d.sprintToFire *= 0.85; recoil(d, 1.12, 1.12); if (d.model.kind === 'ar') d.model.stock = 'folding'; },
    },
    heavy: {
      name: 'Heavy Stock', desc: '−15% recoil, faster recovery. 10% slower ADS, −3% movement.', for: LONG.concat('shotgun'),
      apply(d) { recoil(d, 0.85, 0.85, { recover: 1.2 }); d.adsTime *= 1.1; d.move *= 0.97; if (d.model.kind === 'ar') d.model.stock = 'precision'; },
    },
    none: {
      name: 'No Stock', desc: '+8% movement, 15% faster ADS, −15% hip spread. +30% recoil.', for: LONG.concat('shotgun'),
      apply(d) { d.move *= 1.08; d.adsTime *= 0.85; d.hip *= 0.85; recoil(d, 1.3, 1.3); },
    },
  },
  // lasers: a module on the left of the handguard; the beam is drawn by tacgear.js (def.laser)
  laser: {
    tac: {
      name: 'Tac Laser', desc: 'Hip fire 22% tighter, 10% faster sprint-to-fire. The red beam is always on, so enemies can see where you are aiming.', for: GUNS,
      apply(d) { d.hip *= 0.78; d.sprintToFire *= 0.9; d.laser = 'tac'; d.model.laser = 'tac'; },
    },
    aim: {
      name: 'Aim Laser', desc: '10% faster ADS and sprint-to-fire. The beam only shows while you aim, and enemies can see it then.', for: GUNS,
      apply(d) { d.adsTime *= 0.9; d.sprintToFire *= 0.9; d.laser = 'aim'; d.model.laser = 'aim'; },
    },
    ir: {
      name: 'IR Laser', desc: 'Hip fire 12% tighter. Infrared: the beam is invisible except through night vision.', for: GUNS,
      apply(d) { d.hip *= 0.88; d.laser = 'ir'; d.model.laser = 'ir'; },
    },
  },
  // weapon lights: a torch on the right of the handguard; beam, glare and dazzle in tacgear.js (def.light)
  light: {
    torch: {
      name: 'Weapon Light', desc: 'A bright beam lights up whatever you point at. Enemies looking into it are dazzled, but they can see it from far away.', for: GUNS,
      apply(d) { d.light = 'torch'; d.model.light = 'torch'; d.move *= 0.99; },
    },
    low: {
      name: 'Low-Glare Light', desc: 'A softer, shorter beam that lights up the way without dazzling anyone. Easier to miss from a distance.', for: GUNS,
      apply(d) { d.light = 'low'; d.model.light = 'low'; },
    },
  },
};

// options of a category that fit this gun (the stock "none" choice is always allowed and isn't listed)
export function optionsFor(id, cat) {
  const b = WEAPONS[id];
  if (!b || !GUNS.includes(b.cat)) return [];
  if (cat === 'optic' && !OPTIC_KINDS.has(b.model?.kind)) return [];
  return Object.entries(ATTACHMENTS[cat]).filter(([, o]) => o.for.includes(b.cat) && (!o.ok || o.ok(b)) && (!o.ids || o.ids.includes(id))).map(([k]) => k);
}

// keep only valid picks: {muzzle: 'sup', optic: 'dot', ...}, at most MAX_ATT of them (the first in category order)
export function cleanAtt(id, att) {
  const out = {};
  if (!att || typeof att !== 'object') return out;
  let n = 0;
  for (const c of ATT_CATS) {
    if (n >= MAX_ATT) break;
    if (att[c.key] && optionsFor(id, c.key).includes(att[c.key])) { out[c.key] = att[c.key]; n++; }
  }
  return out;
}

export function encodeAtt(att) { return att ? ATT_CATS.map((c) => att[c.key] || '').join(',').replace(/,+$/, '') : ''; }
export function decodeAtt(id, code) {
  if (!code || typeof code !== 'string') return {};
  const parts = code.split(',');
  const att = {};
  ATT_CATS.forEach((c, i) => { if (parts[i]) att[c.key] = parts[i]; });
  return cleanAtt(id, att);
}

const cache = new Map();
// The weapon with attachments applied. Stock (or unknown attachments) returns WEAPONS[id] itself.
export function gunDef(id, att) {
  const base = WEAPONS[id];
  if (!base) return base;
  const a = cleanAtt(id, att), code = encodeAtt(a);
  if (!code) return base;
  const key = id + '|' + code;
  let d = cache.get(key);
  if (d) return d;
  d = structuredClone(base);
  d.recoil = { ...d.recoil };
  for (const c of ATT_CATS) { const k = a[c.key]; if (k) ATTACHMENTS[c.key][k].apply(d, base); }
  d.att = a; d.attCode = code;
  cache.set(key, d);
  return d;
}

// A random setup for a bot (marksman / sniper bots usually take a sniper scope, so they can glint). Lasers and lights are
// rarer, and the categories are tried in a random order so the cap doesn't always leave the last ones empty.
export function randomAtt(id) {
  const att = {};
  let n = 0;
  for (const c of [...ATT_CATS].sort(() => Math.random() - 0.5)) {
    if (n >= MAX_ATT) break;
    const opts = optionsFor(id, c.key).filter((k) => k !== 'blk300' || Math.random() < 0.3);
    if (!opts.length) continue;
    if (c.key === 'optic' && opts.includes('sniper') && Math.random() < 0.75) { att.optic = 'sniper'; n++; continue; }
    if (Math.random() < (c.key === 'laser' || c.key === 'light' ? 0.25 : 0.55)) { att[c.key] = opts[Math.floor(Math.random() * opts.length)]; n++; }
  }
  return att;
}

// short "+ / −" summary of a setup, for the loadout screen
export function attSummary(att) {
  return ATT_CATS.filter((c) => att?.[c.key]).map((c) => ATTACHMENTS[c.key][att[c.key]].name);
}
