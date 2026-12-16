// Weapon definitions. Names are invented; `outline` is the in-game description of the gun's
// silhouette/mechanism. `ref` is a dev-only note of the real-world inspiration and is never shown in game.
//
// Damage model: dmg = [close, mid, far]; range = [closeEnd, midEnd] in metres.
// Health is 100. head = headshot multiplier, limb = leg multiplier.
// Recoil values are degrees of camera kick per shot (vertical) and random horizontal spread of the kick.

export const CATEGORIES = {
  rifle: 'Assault Rifles',
  marksman: 'Marksman Rifles',
  sniper: 'Sniper Rifles',
  lmg: 'Machine Guns',
  smg: 'Submachine Guns',
  shotgun: 'Shotguns',
  pistol: 'Pistols',
  launcher: 'Launchers',
  melee: 'Melee',
  dev: 'Developer',
};

const R = (o) => ({
  cat: 'rifle', head: 1.4, limb: 0.9, modes: ['auto', 'semi'], adsTime: 0.26, sprintToFire: 0.22,
  equip: 0.55, move: 0.92, adsMove: 0.55, hip: 3.6, ads: 0.12, moveSpread: 1.6, pellets: 1,
  recoil: { v: 0.6, h: 0.3, ads: 0.62, recover: 9, first: 0.6, kick: 0.02 }, adsFov: 1.3, sight: 'iron',
  reserveMags: 4, ...o,
});
// Marksman: semi-automatic, medium damage (two body shots up close), handier than a sniper rifle.
const M = (o) => R({ cat: 'marksman', modes: ['semi'], head: 1.8, limb: 0.9, adsTime: 0.32, sprintToFire: 0.27, equip: 0.62,
  move: 0.9, adsMove: 0.45, hip: 5, ads: 0.05, moveSpread: 2.4, adsFov: 3, reserveMags: 4, ...o });
// Sniper: bolt action (the .50 is the semi-auto exception), one-shot damage, poor hip-fire, slow handling.
// `adsFov` here is the zoom of its Sniper Scope attachment (weapons get iron sights at load, see scopeFov below).
const SN = (o) => R({ cat: 'sniper', modes: ['bolt'], head: 2.0, limb: 0.85, adsTime: 0.4, sprintToFire: 0.32, equip: 0.7,
  move: 0.88, adsMove: 0.4, hip: 7, ads: 0.03, moveSpread: 3, adsFov: 4, sight: 'sniper', reserveMags: 4, ...o });
// Machine guns: big belts/drums, long reloads, slow ADS, heavy to move with, steady sustained fire.
const L = (o) => R({ cat: 'lmg', modes: ['auto'], head: 1.35, adsTime: 0.4, sprintToFire: 0.34, equip: 0.8, move: 0.84,
  adsMove: 0.4, hip: 5, ads: 0.2, moveSpread: 2.4, adsFov: 1.3, reserveMags: 2, ...o });
const S = (o) => R({ cat: 'smg', adsTime: 0.19, sprintToFire: 0.15, equip: 0.4, move: 1.0, adsMove: 0.7,
  hip: 2.6, ads: 0.16, moveSpread: 0.9, adsFov: 1.2, head: 1.25, reserveMags: 5, ...o });
const G = (o) => R({ cat: 'shotgun', modes: ['pump'], head: 1.0, limb: 1.0, adsTime: 0.24, sprintToFire: 0.2, equip: 0.55,
  move: 0.95, adsMove: 0.6, hip: 0.6, ads: 0.35, moveSpread: 0.3, adsFov: 1.12, reserveMags: 3, ...o });
const P = (o) => R({ cat: 'pistol', modes: ['semi'], adsTime: 0.15, sprintToFire: 0.11, equip: 0.3, move: 1.05,
  adsMove: 0.8, hip: 2.0, ads: 0.15, moveSpread: 0.6, adsFov: 1.12, head: 1.4, reserveMags: 4, ...o });

export const WEAPONS = {
  // ---------------------------------------------------------------- Assault rifles
  kv47: R({
    name: 'KV-47 Ironwood', ref: 'AK-47',
    outline: 'Long-stroke gas piston rifle in 7.62×39. Stamped receiver, laminated wood stock and handguard, deep curved steel magazine, slanted muzzle brake. Hits hard, kicks harder.',
    dmg: [40, 33, 28], range: [25, 50], rpm: 600, mag: 30, reload: 2.5, reloadEmpty: 3.1,
    recoil: { v: 0.95, h: 0.55, ads: 0.62, recover: 8, first: 0.7, kick: 0.028 }, adsTime: 0.29, move: 0.9,
    sound: { type: 'rifle', pitch: 0.82, boom: 1.15 },
    model: { kind: 'ak', furn: 'wood', magColor: 0x34322e, muzzle: 'slant', len: 0.88, body: 'stamped', stock: 'wood', hand: 'wood', mag: 'curved', magLen: 0.2, sight: 'iron', color: 0x2a2a2a, wood: 0x7a3f1e, brake: 'slant' },
  }),
  ar4: R({
    name: 'AR-4 Sentinel', ref: 'M4 carbine',
    outline: 'Direct-impingement 5.56 carbine. Flat-top upper with carry rail, collapsible buttstock, free-float quad rail and a straight-ish polymer magazine. The all-rounder.',
    dmg: [30, 26, 22], range: [30, 55], rpm: 800, mag: 30, reload: 2.2, reloadEmpty: 2.7, modes: ['auto', 'burst', 'semi'], burst: 3,
    recoil: { v: 0.55, h: 0.28, ads: 0.6, recover: 10, first: 0.55, kick: 0.02 }, sight: 'holo', adsTime: 0.25,
    sound: { type: 'rifle', pitch: 1.05, boom: 0.95 },
    model: { kind: 'ar', fsp: true, muzzle: 'a2', hgLen: 0.2, len: 0.84, body: 'ar', stock: 'collapsible', hand: 'rail', mag: 'straight', magLen: 0.18, sight: 'holo', color: 0x1d1f21 },
  }),
  b77: R({
    name: 'Bergmann B77', ref: 'Steyr AUG',
    outline: 'Bullpup 5.56 rifle with a smooth one-piece polymer shell, integral low-power optic and folding vertical grip. Translucent magazine sits behind the trigger.',
    dmg: [31, 27, 23], range: [32, 60], rpm: 700, mag: 30, reload: 2.4, reloadEmpty: 2.9,
    recoil: { v: 0.48, h: 0.24, ads: 0.6, recover: 10, first: 0.55, kick: 0.018 }, sight: 'scope', adsFov: 1.7, adsTime: 0.28,
    sound: { type: 'rifle', pitch: 1.0, boom: 0.95 },
    model: { kind: 'aug', muzzle: 'a2', len: 0.79, body: 'bullpup', stock: 'none', hand: 'polymer', mag: 'bullpup', magLen: 0.17, sight: 'scope', color: 0x5d6b4e, grip2: true },
  }),
  m7: R({
    name: 'M7', ref: 'XM7 / M7 (NGSW)',
    outline: 'Next-gen 6.8mm battle rifle with a short-stroke piston, folding adjustable stock, long M-LOK handguard, 20-round magazine and an over-sized suppressor. Heavy round, heavy rifle.',
    dmg: [42, 37, 33], range: [35, 70], rpm: 650, mag: 20, reload: 2.6, reloadEmpty: 3.2, reserveMags: 5,
    recoil: { v: 0.85, h: 0.32, ads: 0.6, recover: 8, first: 0.65, kick: 0.026 }, sight: 'scope', adsFov: 1.55, adsTime: 0.32, move: 0.88,
    sound: { type: 'rifle', pitch: 0.9, boom: 0.7, suppressed: true },
    model: { kind: 'ar', big: true, hgLen: 0.33, hgGap: 0.02, magColor: 0x2b2b28, len: 0.95, body: 'ar', stock: 'folding', hand: 'mlok', mag: 'straight', magLen: 0.15, sight: 'scope', color: 0x8a7b5a, suppressor: true },
  }),
  kv74: R({
    name: 'KV-74 Ironwood', ref: 'AK-74',
    outline: 'Small-calibre 5.45 descendant of the KV-47. Plum polymer furniture, two-chamber muzzle brake and a shallow-curve magazine. Far flatter recoil than its big brother.',
    dmg: [33, 28, 24], range: [30, 55], rpm: 650, mag: 30, reload: 2.4, reloadEmpty: 3.0,
    recoil: { v: 0.62, h: 0.38, ads: 0.6, recover: 9, first: 0.6, kick: 0.02 }, adsTime: 0.27,
    sound: { type: 'rifle', pitch: 1.0, boom: 1.0 },
    model: { kind: 'ak', furn: 'plum', magColor: 0x5a2a20, muzzle: 'ak74', len: 0.86, body: 'stamped', stock: 'polymer', hand: 'polymer', mag: 'curved', magLen: 0.17, sight: 'iron', color: 0x262626, wood: 0x4a2c2c, brake: 'round' },
  }),
  kv12: R({
    name: 'KV-12 Volkov', ref: 'AK-12',
    outline: 'Modernised 5.45 platform with full-length top rail, telescoping side-folding stock, red-dot sight and a 2-round burst mode. Disciplined, quick and accurate.',
    dmg: [34, 29, 24], range: [30, 58], rpm: 700, mag: 30, reload: 2.4, reloadEmpty: 2.9, modes: ['auto', 'burst', 'semi'], burst: 2, burstRpm: 1000,
    recoil: { v: 0.56, h: 0.3, ads: 0.58, recover: 10, first: 0.55, kick: 0.019 }, sight: 'dot', adsTime: 0.27,
    sound: { type: 'rifle', pitch: 1.02, boom: 0.95 },
    model: { kind: 'ak', furn: 'modern', magColor: 0x1e1e1e, muzzle: 'ak74', len: 0.88, body: 'stamped', stock: 'collapsible', hand: 'rail', mag: 'curved', magLen: 0.17, sight: 'dot', color: 0x202020, brake: 'round' },
  }),

  // ---------------------------------------------------------------- Marksman rifles (semi-auto, medium damage)
  harrier: M({
    name: 'Harrier 300', ref: 'Semi-auto .300 Winchester Magnum DMR',
    outline: 'Gas-operated semi-automatic marksman rifle in .300 Win Mag. AR-pattern receiver stretched for the magnum case, long free-float rail, adjustable precision stock and an 8-round magazine. The hardest hitter of the marksman rifles: two to the body, one to the head.',
    dmg: [75, 68, 62], range: [40, 80], head: 1.8, rpm: 240, mag: 8, reload: 2.6, reloadEmpty: 3.2, reserveMags: 5,
    recoil: { v: 1.9, h: 0.6, ads: 0.8, recover: 7, first: 1, kick: 0.06 }, adsTime: 0.36, adsFov: 3.2, move: 0.9, hip: 6,
    sound: { type: 'rifle', pitch: 0.75, boom: 1.4 },
    model: { kind: 'ar', big: true, hgLen: 0.4, muzzle: 'brake', magColor: 0x222222, len: 1.12, body: 'ar', stock: 'precision', hand: 'mlok', mag: 'straight', magLen: 0.12, sight: 'sniper', color: 0x3b3d36, brake: 'round' },
  }),
  vanguard: M({
    name: 'Vanguard 10', ref: 'AR-10 / SR-25-style 7.62 DMR',
    outline: 'Semi-automatic 7.62 mm marksman rifle on a stretched AR-pattern receiver: free-float rail, collapsible stock and a 20-round magazine. The quickest follow-ups of the marksman rifles: two body shots up to about 35 m, three beyond, and the recoil climbs if you rush them.',
    dmg: [55, 46, 40], range: [35, 70], rpm: 280, mag: 20, reload: 2.5, reloadEmpty: 3.1,
    recoil: { v: 1.25, h: 0.45, ads: 0.75, recover: 8, first: 0.9, kick: 0.045 }, adsTime: 0.3, adsFov: 2.8,
    sound: { type: 'rifle', pitch: 0.82, boom: 1.25 },
    model: { kind: 'ar', big: true, hgLen: 0.36, magColor: 0x2a2a2a, len: 1.0, body: 'ar', stock: 'collapsible', hand: 'mlok', mag: 'straight', magLen: 0.14, sight: 'iron', color: 0x8a7b5c, brake: 'round' },
  }),
  dragun: M({
    name: 'KV-D Dragun', ref: 'SVD Dragunov',
    outline: 'Long-barrelled semi-automatic 7.62×54R marksman rifle on a lengthened Kalashnikov-pattern action, with wooden furniture, a slanted brake and a 10-round magazine. Hits harder than the Vanguard at range, fires slower.',
    dmg: [62, 56, 50], range: [40, 85], rpm: 230, mag: 10, reload: 2.7, reloadEmpty: 3.3, reserveMags: 5,
    recoil: { v: 1.6, h: 0.55, ads: 0.78, recover: 7, first: 1, kick: 0.055 }, adsTime: 0.34, adsFov: 3.4, move: 0.89,
    sound: { type: 'rifle', pitch: 0.7, boom: 1.35 },
    model: { kind: 'ak', furn: 'wood', wood: 0x7a3f1d, muzzle: 'slant', len: 1.08, body: 'stamped', stock: 'fixed', hand: 'wood', mag: 'curved', magLen: 0.13, sight: 'iron', color: 0x262626 },
  }),

  // ---------------------------------------------------------------- Sniper rifles (bolt action; the .50 is semi-auto)
  goliath: SN({
    name: 'Goliath .50 AMR', ref: 'Barrett M82A1 / M107',
    outline: 'Recoil-operated semi-automatic anti-materiel rifle in .50 BMG. Long fluted barrel with a huge dual-chamber arrowhead brake, slab-sided receiver, folding bipod, rear monopod and a 10-round box magazine. One body hit kills out to about 120 m; beyond that the round has slowed enough that it takes a headshot or two hits.',
    dmg: [160, 100, 60], range: [100, 120], falloff: [[100, 160], [120, 100], [160, 75], [200, 60]], limb: 0.6, rpm: 110, mag: 10, modes: ['semi'], reload: 3.6, reloadEmpty: 4.4, reserveMags: 3,
    recoil: { v: 4.6, h: 1.2, ads: 0.85, recover: 4, first: 1, kick: 0.11 }, adsTime: 0.55, sprintToFire: 0.42, equip: 0.9,
    move: 0.8, adsMove: 0.32, adsFov: 5, hip: 8,
    sound: { type: 'magnum', pitch: 0.5, boom: 2.0 },
    model: { kind: 'amr', len: 1.45, body: 'amr', stock: 'amr', hand: 'amr', mag: 'box', magLen: 0.1, sight: 'sniper', color: 0x4f4a3c, brake: 'arrow', bipod: true },
  }),
  warden: SN({
    name: 'Warden .338', ref: 'Accuracy International AXMC-style .338 Lapua Magnum',
    outline: 'Bolt-action .338 magnum rifle on an aluminium chassis with a folding, adjustable stock, thumbhole grip, 5-round detachable magazine and a high-power scope. Kills with one body shot at any range; cycle the bolt between every shot.',
    dmg: [125, 115, 105], range: [45, 90], head: 2.2, rpm: 55, mag: 5, reload: 2.9, reloadEmpty: 3.6, modes: ['bolt'], bolt: 1.05, reserveMags: 5,
    recoil: { v: 3.4, h: 0.9, ads: 0.85, recover: 5, first: 1, kick: 0.09 }, adsTime: 0.45, adsFov: 4.5,
    sound: { type: 'rifle', pitch: 0.62, boom: 1.7 },
    model: { kind: 'bolt', muzzle: 'brake', len: 1.22, body: 'boltgun', stock: 'chassis', hand: 'mlok', mag: 'box', magLen: 0.08, sight: 'sniper', color: 0x55513f, brake: 'round', boltHandle: true, bipod: true },
  }),
  vigil: SN({
    name: 'Vigil .308', ref: 'Remington 700 / M24-style .308 bolt action',
    outline: 'Lighter bolt-action .308 rifle on an aluminium chassis with a shorter barrel, folding stock and 5-round magazine. One body shot kills out to about 75 m (a headshot beyond), and it handles and cycles faster than the Warden.',
    dmg: [110, 102, 88], range: [40, 75], head: 2.0, rpm: 65, mag: 5, reload: 2.6, reloadEmpty: 3.2, bolt: 0.85, reserveMags: 5,
    recoil: { v: 2.8, h: 0.8, ads: 0.85, recover: 6, first: 1, kick: 0.08 }, adsTime: 0.36, sprintToFire: 0.28, move: 0.9, adsFov: 4,
    sound: { type: 'rifle', pitch: 0.74, boom: 1.45 },
    model: { kind: 'bolt', muzzle: 'a2', len: 1.06, body: 'boltgun', stock: 'chassis', hand: 'mlok', mag: 'box', magLen: 0.08, sight: 'sniper', color: 0x3c4434, boltHandle: true, bipod: false },
  }),

  // ---------------------------------------------------------------- Machine guns
  kv47s: L({
    name: 'KV-47S Steppe', ref: 'RPK',
    outline: 'Squad automatic member of the KV-47 family: a longer, heavier barrel with a folding bipod, a wooden club-foot stock and a 45-round curved magazine. Handles almost like a rifle and reloads like one, but still puts down a wall of fire. The versatile all-rounder of the machine guns.',
    dmg: [35, 30, 26], range: [35, 65], rpm: 650, mag: 45, reload: 3.0, reloadEmpty: 3.6, reserveMags: 4, modes: ['auto', 'semi'],
    adsTime: 0.32, sprintToFire: 0.28, move: 0.9, adsMove: 0.48, hip: 4.0,
    recoil: { v: 0.6, h: 0.32, ads: 0.62, recover: 9, first: 0.6, kick: 0.022 },
    sound: { type: 'rifle', pitch: 0.85, boom: 1.15 },
    model: { kind: 'ak', furn: 'wood', rpk: true, magColor: 0x34322e, muzzle: 'slant', len: 1.0, body: 'stamped', stock: 'wood', hand: 'wood', mag: 'curved', magLen: 0.26, sight: 'iron', color: 0x2a2a2a, wood: 0x6b3a1e, brake: 'round', bipod: true },
  }),
  deluge: L({
    name: 'Deluge M250', ref: 'Belt-fed area-suppression gun',
    outline: 'Heavy belt-fed machine gun with a 250-round ammo box and a worn, loose barrel. It throws an enormous amount of lead, very inaccurately even when aimed: meant to pin down an area, not to pick off targets. The reload is a long belt change.',
    dmg: [27, 23, 19], range: [25, 45], rpm: 780, mag: 250, reload: 8.4, reloadEmpty: 9.0, reserveMags: 1,
    hip: 10, ads: 1.6, moveSpread: 4.0, adsTime: 0.55, sprintToFire: 0.42, move: 0.78, adsMove: 0.32, equip: 0.95,
    recoil: { v: 0.55, h: 0.8, ads: 0.75, recover: 7, first: 0.5, kick: 0.03 },
    sound: { type: 'rifle', pitch: 0.88, boom: 1.15 },
    model: { kind: 'm60', muzzle: 'cone', len: 1.12, body: 'ar', stock: 'polymer', hand: 'polymer', mag: 'belt', sight: 'iron', color: 0x5d5340, bipod: true },
  }),
  hammer: L({
    name: 'Hammerlink M6', ref: 'M60',
    outline: 'Belt-fed general-purpose machine gun with a long finned barrel, a fixed polymer stock, a bipod at the muzzle and a 100-round ammo box. Tuned to cycle far faster than its ancestor: it shreds anything in front of it, as long as you can hold the muzzle down.',
    dmg: [29, 25, 21], range: [30, 55], rpm: 900, mag: 100, reload: 6.2, reloadEmpty: 6.8,
    adsTime: 0.42, move: 0.82, adsMove: 0.38,
    recoil: { v: 0.7, h: 0.45, ads: 0.62, recover: 9, first: 0.6, kick: 0.024 },
    sound: { type: 'rifle', pitch: 0.95, boom: 1.05 },
    model: { kind: 'm60', muzzle: 'prong', len: 1.08, body: 'ar', stock: 'polymer', hand: 'polymer', mag: 'belt', sight: 'iron', color: 0x2b2d2a, bipod: true },
  }),
  sparrow: L({
    name: 'Sparrow SAW-49', ref: 'M249',
    outline: 'Light squad automatic weapon in 5.56 with a collapsible stock, a short railed handguard, a red dot and a 100-round box. The lightest machine gun to carry: closest to a rifle in movement and aim speed, with the patience of a belt-fed.',
    dmg: [29, 26, 22], range: [30, 55], rpm: 800, mag: 100, reload: 5.2, reloadEmpty: 5.6,
    adsTime: 0.33, sprintToFire: 0.26, move: 0.92, adsMove: 0.5, hip: 3.8, sight: 'dot',
    recoil: { v: 0.55, h: 0.35, ads: 0.6, recover: 10, first: 0.55, kick: 0.02 },
    sound: { type: 'rifle', pitch: 1.05, boom: 0.95 },
    model: { kind: 'saw', muzzle: 'a2', len: 0.98, body: 'ar', stock: 'collapsible', hand: 'rail', mag: 'belt', sight: 'dot', color: 0x2f2d27, bipod: true },
  }),
  tundra: L({
    name: 'Tundra PK-V', ref: 'PKM',
    outline: 'Full-power 7.62 belt-fed machine gun with a skeletonised stock, a fluted barrel, a slanted flash hider and a 100-round box. Every hit lands like a hammer, but it is the heaviest gun on the field: slow to aim, slow to move, long to reload.',
    dmg: [45, 40, 35], range: [40, 75], rpm: 620, mag: 100, reload: 6.8, reloadEmpty: 7.4, head: 1.4,
    adsTime: 0.46, sprintToFire: 0.38, move: 0.8, adsMove: 0.36,
    recoil: { v: 0.95, h: 0.5, ads: 0.62, recover: 7, first: 0.7, kick: 0.03 },
    sound: { type: 'rifle', pitch: 0.78, boom: 1.25 },
    model: { kind: 'pk', muzzle: 'cone', len: 1.12, body: 'stamped', stock: 'skeleton', hand: 'polymer', mag: 'belt', sight: 'iron', color: 0x262626, brake: 'slant', bipod: true },
  }),

  // ---------------------------------------------------------------- Shotguns
  ranchhand: G({
    name: 'Ranchhand 12', ref: 'Remington 870-style pump',
    outline: 'Classic 12-gauge pump: steel receiver, wooden corncob fore-end, under-barrel tube magazine and a bead sight. Loads one shell at a time.',
    dmg: [30, 23, 4], range: [8, 20], falloff: [[8, 30], [14, 25], [20, 23], [27, 12], [40, 4]], pellets: 8, spread: 2.4, rpm: 75, mag: 6, perShell: 0.5, reloadStart: 0.35, reserveMags: 4,
    recoil: { v: 3.2, h: 0.9, ads: 0.75, recover: 7, first: 1, kick: 0.07 },
    sound: { type: 'shotgun', pitch: 0.9, boom: 1.3 }, pump: 0.55,
    model: { kind: 'pump870', len: 0.98, body: 'shotgun', stock: 'wood', hand: 'pump', mag: 'tube', sight: 'bead', color: 0x2c2c2c, wood: 0x6e4021 },
  }),
  twinoak: G({
    name: 'Twin Oak SxS', ref: 'Side-by-side double barrel',
    outline: 'Side-by-side break-action 12-gauge with walnut stock and twin triggers. Two devastating shots, then break it open and drop two more in.',
    dmg: [30, 23, 4], range: [8, 20], falloff: [[8, 30], [14, 25], [20, 23], [27, 12], [40, 4]], pellets: 9, spread: 2.6, rpm: 400, mag: 2, reload: 2.1, reloadEmpty: 2.1, modes: ['semi'], reserveMags: 8,
    recoil: { v: 4.2, h: 1.1, ads: 0.75, recover: 7, first: 1, kick: 0.09 }, move: 0.97,
    sound: { type: 'shotgun', pitch: 0.82, boom: 1.45 },
    model: { kind: 'sxs', len: 0.95, body: 'break', stock: 'wood', hand: 'wood', mag: 'none', sight: 'bead', color: 0x3a3a3a, wood: 0x5a3018, double: true },
  }),
  lancer: G({
    name: 'Lancer S4', ref: 'Benelli M4-style semi-auto',
    outline: 'Gas-operated semi-automatic 12-gauge with a pistol-grip telescoping stock, ghost-ring sights and an extended tube. Fires as fast as you can pull.',
    dmg: [20, 16, 3], range: [6, 20], falloff: [[6, 20], [12, 17], [20, 16], [27, 8], [40, 3]], pellets: 8, spread: 2.8, rpm: 300, mag: 7, perShell: 0.45, reloadStart: 0.35, modes: ['semi'], reserveMags: 4,
    recoil: { v: 2.4, h: 0.8, ads: 0.75, recover: 8, first: 1, kick: 0.055 },
    sound: { type: 'shotgun', pitch: 1.0, boom: 1.15 },
    model: { kind: 'semi12', len: 0.95, body: 'shotgun', stock: 'collapsible', hand: 'polymer', mag: 'tube', sight: 'iron', color: 0x1e1e1e },
  }),
  hydra: G({
    name: 'Hydra TS-15', ref: 'KSG-style bullpup dual-tube pump',
    outline: 'Compact bullpup pump with twin magazine tubes under the barrel, top rail with a red dot and a vertical fore-grip. Fifteen shells in a short package.',
    dmg: [27, 21, 4], range: [8, 20], falloff: [[8, 27], [14, 23], [20, 21], [27, 11], [40, 4]], pellets: 8, spread: 2.3, rpm: 85, mag: 14, perShell: 0.42, reloadStart: 0.35, reserveMags: 2,
    recoil: { v: 3.0, h: 0.85, ads: 0.75, recover: 7, first: 1, kick: 0.065 }, sight: 'dot', adsTime: 0.22,
    sound: { type: 'shotgun', pitch: 0.95, boom: 1.25 }, pump: 0.5,
    model: { kind: 'ksg', len: 0.75, body: 'bullpup', stock: 'none', hand: 'pump', mag: 'tube2', sight: 'dot', color: 0x262626, grip2: true },
  }),

  // ---------------------------------------------------------------- Pistols
  colonel: P({
    name: 'Colonel .45', ref: 'M1911',
    outline: 'Single-action .45 ACP with a steel slide, checkered wood grips, grip safety and a 7-round single-stack magazine. A century of stopping power.',
    dmg: [40, 32, 26], range: [12, 25], rpm: 360, mag: 7, reload: 1.6, reloadEmpty: 1.9, reserveMags: 5,
    recoil: { v: 1.4, h: 0.5, ads: 0.75, recover: 9, first: 1, kick: 0.04 },
    sound: { type: 'pistol', pitch: 0.85, boom: 1.1 },
    model: { len: 0.22, body: 'pistol', color: 0x55595e, grip: 0x6b3a1e, slide: 'steel' },
  }),
  kessler: P({
    name: 'Kessler P32', ref: 'SIG P320',
    outline: 'Modular striker-fired 9mm with a removable fire-control chassis and 17-round magazine. Field reports describe "uncommanded discharges" during hard movement. Keep your feet clear.',
    dmg: [30, 25, 20], range: [12, 25], rpm: 420, mag: 17, reload: 1.5, reloadEmpty: 1.8,
    recoil: { v: 0.95, h: 0.42, ads: 0.75, recover: 10, first: 1, kick: 0.03 },
    sound: { type: 'pistol', pitch: 1.05, boom: 0.95 }, special: 'discharge',
    model: { len: 0.2, body: 'pistol', color: 0x1b1b1b, grip: 0x1b1b1b, slide: 'modern' },
  }),
  bravo: P({
    name: 'Bravo C2 Compact', ref: 'Taurus G2C',
    outline: 'Budget-friendly compact 9mm with a textured polymer frame and 12-round magazine. Small, snappy and quick to the sights.',
    dmg: [28, 22, 17], range: [10, 20], rpm: 450, mag: 12, reload: 1.35, reloadEmpty: 1.6, adsTime: 0.13, move: 1.07,
    recoil: { v: 1.15, h: 0.55, ads: 0.75, recover: 10, first: 1, kick: 0.035 },
    sound: { type: 'pistol', pitch: 1.15, boom: 0.85 },
    model: { len: 0.17, body: 'pistol', color: 0x2b2b2b, grip: 0x232323, slide: 'compact' },
  }),
  halvorsen: P({
    name: 'Halvorsen 17', ref: 'Glock 17 / full-size striker 9mm',
    outline: 'Full-size polymer-framed striker 9mm. Boxy slide, 17+1 capacity, utterly reliable. The service-pistol benchmark.',
    dmg: [29, 24, 19], range: [12, 25], rpm: 430, mag: 17, reload: 1.45, reloadEmpty: 1.75,
    recoil: { v: 0.9, h: 0.38, ads: 0.75, recover: 10, first: 1, kick: 0.03 },
    sound: { type: 'pistol', pitch: 1.05, boom: 0.95 },
    model: { len: 0.2, body: 'pistol', color: 0x222222, grip: 0x222222, slide: 'boxy' },
  }),
  bastion: P({
    name: 'Bastion .357', ref: '.357 Magnum revolver',
    outline: 'Six-shot double-action revolver with a 4-inch full-lug barrel and rubber grips. Swing out, speedloader, close. Three to the chest ends most fights.',
    dmg: [55, 45, 36], range: [15, 30], rpm: 140, mag: 6, reload: 2.6, reloadEmpty: 2.6, head: 1.5, reserveMags: 4,
    recoil: { v: 2.6, h: 0.7, ads: 0.75, recover: 7, first: 1, kick: 0.06 }, adsTime: 0.18,
    sound: { type: 'magnum', pitch: 0.8, boom: 1.4 },
    model: { len: 0.26, body: 'revolver', color: 0x8b9096, grip: 0x1a1a1a },
  }),
  juggernaut: P({
    name: 'Juggernaut .50', ref: 'Desert Eagle .50 AE',
    outline: 'Gas-operated .50 calibre hand-cannon with a triangular barrel and 7-round magazine. Absurdly heavy, absurdly loud.',
    dmg: [58, 48, 40], range: [15, 32], rpm: 170, mag: 7, reload: 1.9, reloadEmpty: 2.2, head: 1.5, adsTime: 0.2, move: 1.0,
    recoil: { v: 3.2, h: 0.9, ads: 0.75, recover: 6, first: 1, kick: 0.075 },
    sound: { type: 'magnum', pitch: 0.72, boom: 1.6 },
    model: { len: 0.27, body: 'pistol', color: 0xa9adb2, grip: 0x1a1a1a, slide: 'deagle' },
  }),
  hornet: P({
    name: 'Hornet MP-18', ref: 'Glock 18 machine pistol',
    outline: 'Select-fire machine pistol with a compensated slide and extended 33-round stick magazine. Sprays like a hose and empties in under two seconds.',
    dmg: [22, 17, 14], range: [8, 16], rpm: 1100, mag: 33, reload: 1.6, reloadEmpty: 1.9, modes: ['auto', 'semi'],
    recoil: { v: 0.5, h: 0.55, ads: 0.8, recover: 11, first: 0.6, kick: 0.02 }, hip: 2.4,
    sound: { type: 'pistol', pitch: 1.12, boom: 0.85 },
    model: { len: 0.2, body: 'pistol', color: 0x222222, grip: 0x222222, slide: 'comp', extMag: true },
  }),

  // ---------------------------------------------------------------- SMGs
  wasp: S({
    name: 'Wasp PDW-7', ref: 'HK MP7',
    outline: 'Personal defence weapon in 4.6mm. Telescoping stock, folding fore-grip and a magazine housed in the pistol grip. Minimal recoil, armour-piercing rounds.',
    dmg: [24, 20, 16], range: [10, 25], rpm: 950, mag: 40, reload: 2.0, reloadEmpty: 2.4,
    recoil: { v: 0.38, h: 0.24, ads: 0.6, recover: 12, first: 0.5, kick: 0.014 }, sight: 'dot',
    sound: { type: 'smg', pitch: 1.2, boom: 0.75 },
    model: { kind: 'mp7', len: 0.6, body: 'pdw', stock: 'collapsible', hand: 'polymer', mag: 'grip', magLen: 0.16, sight: 'dot', color: 0x1f1f1f, grip2: true },
  }),
  hexen: S({
    name: 'Hexen 9', ref: 'HK MP5',
    outline: 'Roller-delayed 9mm sub-gun with a slim tapered handguard, curved magazine and a fixed polymer stock. Smooth, controllable, iconic.',
    dmg: [26, 21, 17], range: [12, 25], rpm: 800, mag: 30, reload: 2.1, reloadEmpty: 2.6, modes: ['auto', 'burst', 'semi'], burst: 3,
    recoil: { v: 0.4, h: 0.22, ads: 0.6, recover: 12, first: 0.5, kick: 0.015 },
    sound: { type: 'smg', pitch: 1.05, boom: 0.85 },
    model: { kind: 'mp5', len: 0.68, body: 'roller', stock: 'polymer', hand: 'slim', mag: 'curved9', magLen: 0.17, sight: 'iron', color: 0x1c1c1c },
  }),
  talon: S({
    name: 'Talon 9C', ref: 'B&T MP9',
    outline: 'Ultra-compact 9mm machine pistol with a side-folding stock and integral fore-grip. Highest mobility in its class; short effective range.',
    dmg: [22, 18, 15], range: [8, 20], rpm: 1000, mag: 30, reload: 1.8, reloadEmpty: 2.2, move: 1.04, adsTime: 0.16,
    recoil: { v: 0.42, h: 0.32, ads: 0.62, recover: 12, first: 0.5, kick: 0.016 }, sight: 'dot',
    sound: { type: 'smg', pitch: 1.18, boom: 0.75 },
    model: { kind: 'mp9', len: 0.5, body: 'pdw', stock: 'skeleton', hand: 'polymer', mag: 'grip', magLen: 0.2, sight: 'dot', color: 0x262626, grip2: true },
  }),
  vortex: S({
    name: 'Vortex .45', ref: 'KRISS Vector',
    outline: 'Angular .45 ACP sub-gun with an articulated bolt that drives recoil downward. Extended 25-round magazine and blistering 1,200 RPM.',
    dmg: [25, 20, 16], range: [8, 18], rpm: 1200, mag: 25, reload: 2.0, reloadEmpty: 2.4, modes: ['auto', 'burst', 'semi'], burst: 2,
    recoil: { v: 0.26, h: 0.26, ads: 0.6, recover: 13, first: 0.5, kick: 0.012 }, sight: 'holo',
    sound: { type: 'smg', pitch: 0.95, boom: 0.85 },
    model: { kind: 'vector', len: 0.62, body: 'vector', stock: 'collapsible', hand: 'polymer', mag: 'straight', magLen: 0.2, sight: 'holo', color: 0x2e2e2e },
  }),
  bulwark: S({
    name: 'Bulwark 45', ref: 'HK UMP45',
    outline: 'Polymer-bodied .45 SMG with a straight 25-round magazine and side-folding stock. Slow-firing but each round lands like a hammer.',
    dmg: [32, 26, 21], range: [12, 26], rpm: 650, mag: 25, reload: 2.1, reloadEmpty: 2.5,
    recoil: { v: 0.5, h: 0.26, ads: 0.6, recover: 11, first: 0.5, kick: 0.018 }, sight: 'holo',
    sound: { type: 'smg', pitch: 0.9, boom: 0.95 },
    model: { kind: 'ump', len: 0.66, body: 'ump', stock: 'folding', hand: 'polymer', mag: 'straight', magLen: 0.19, sight: 'holo', color: 0x2a2a2a },
  }),
  spindle: S({
    name: 'Spindle 57', ref: 'FN P90',
    outline: 'Futuristic bullpup PDW with a 50-round translucent top-mounted magazine and an integrated reflex sight. Huge capacity, steady recoil.',
    dmg: [23, 19, 16], range: [12, 30], rpm: 900, mag: 50, reload: 2.6, reloadEmpty: 3.1, reserveMags: 4,
    recoil: { v: 0.36, h: 0.22, ads: 0.6, recover: 12, first: 0.5, kick: 0.014 }, sight: 'dot',
    sound: { type: 'smg', pitch: 1.12, boom: 0.8 },
    model: { kind: 'p90', len: 0.5, body: 'p90', stock: 'none', hand: 'none', mag: 'top', magLen: 0.3, sight: 'dot', color: 0x3a3d33 },
  }),

  // ---------------------------------------------------------------- Launchers
  pike: R({
    name: 'Pike RL', cat: 'launcher', ref: 'RPG-7-style rocket launcher',
    outline: 'Shoulder-fired, unguided rocket launcher with a wooden heat-shield and an over-calibre warhead. Direct hits are lethal; splash is generous.',
    rpm: 60, mag: 1, reload: 3.4, reloadEmpty: 3.4, reserveMags: 3, modes: ['semi'], adsTime: 0.45, sprintToFire: 0.35, move: 0.85, adsMove: 0.5,
    hip: 1.5, ads: 0.1, moveSpread: 1.0, adsFov: 1.4,
    projectile: { kind: 'rocket', speed: 60, gravity: 2.5, radius: 6.5, damage: 160, inner: 2, direct: 200 },
    recoil: { v: 4, h: 1, ads: 0.8, recover: 5, first: 1, kick: 0.09 },
    sound: { type: 'rocket', pitch: 1, boom: 1.2 },
    model: { kind: 'rpg', len: 1.0, body: 'rpg', color: 0x3b4632, wood: 0x6e4021 },
  }),
  thumper: R({
    name: 'Thumper GL-40', cat: 'launcher', ref: 'M79-style 40mm grenade launcher',
    outline: 'Single-shot break-open 40mm grenade launcher with a ladder sight. Lobs arcing high-explosive rounds that arm after travelling a short distance.',
    rpm: 70, mag: 1, reload: 2.2, reloadEmpty: 2.2, reserveMags: 6, modes: ['semi'], adsTime: 0.3, sprintToFire: 0.25, move: 0.93,
    hip: 1.5, ads: 0.1, moveSpread: 1.0, adsFov: 1.2,
    projectile: { kind: 'gl', speed: 38, gravity: 9.8, radius: 7, damage: 130, inner: 1.5, direct: 70, arm: 8 },
    recoil: { v: 3.2, h: 0.8, ads: 0.8, recover: 6, first: 1, kick: 0.07 },
    sound: { type: 'gl', pitch: 1, boom: 1 },
    model: { kind: 'm79', len: 0.73, body: 'gl', color: 0x3b4632, wood: 0x6e4021 },
  }),

  // ---------------------------------------------------------------- Developer (testing only)
  // Always usable in the firing range. In a LAN match it only works while the host is the only human;
  // the server rejects its damage once anyone else has joined. Bots never get it unless the host ticks "Dev".
  devgun: R({
    name: 'DEV-0 Eraser', cat: 'dev', ref: 'Developer test weapon',
    outline: 'Developer test tool, not a real gun. Every hit kills at any range, through armor, with no spread, no recoil, no falloff and a magazine that never runs dry. Disabled in LAN matches as soon as another player joins.',
    // 20000 a hit: the server lets the dev gun past its 300 cap (server.js applyDamage), so even Heavy Armor can't save you
    infiniteAmmo: true,      // the magazine never empties (weapon.js fire, bots.js fire, hud.js)
    dmg: [20000, 20000, 20000], range: [999, 999], head: 1, limb: 1, rpm: 600, mag: 100, reload: 1.0, reloadEmpty: 1.0, reserveMags: 9,
    modes: ['auto', 'semi'], hip: 0, ads: 0, moveSpread: 0, adsTime: 0.15, sprintToFire: 0.1, move: 1.0, adsMove: 0.9, adsFov: 1.3,
    recoil: { v: 0, h: 0, ads: 1, recover: 10, first: 1, kick: 0 }, sight: 'dot',
    sound: { type: 'rifle', pitch: 1.5, boom: 0.6 },
    model: { kind: 'ar', fsp: false, glow: 0x47e0ff, magColor: 0x2a1d4a, hgColor: 0x2b2340, len: 0.8, body: 'ar', stock: 'collapsible', hand: 'rail', mag: 'straight', magLen: 0.16, sight: 'dot', color: 0x6a3cc8 },
  }),

  // ---------------------------------------------------------------- Melee
  knife: {
    name: 'Combat Knife', cat: 'melee', ref: 'Fixed-blade combat knife',
    outline: 'Seven-inch clip-point fixed blade with a serrated spine. Three strikes from the front, one from behind; a lunge closes the last few metres. Heavy in the hand: you move 30% slower with it out.',
    melee: { damage: 40, backstab: 150, range: 2.3, lunge: 4.0, rate: 0.75 }, equip: 0.25, move: 0.7, adsMove: 0.7, sprintToFire: 0.05,
    adsTime: 0.2, hip: 0, ads: 0, moveSpread: 0, adsFov: 1, rpm: 80, head: 1, limb: 1,
    modes: ['melee'], mag: 0, reserveMags: 0, recoil: { v: 0, h: 0, ads: 1, recover: 10, first: 1, kick: 0 },
    model: { len: 0.3, body: 'knife', color: 0x2b2b2b },
    sound: { type: 'knife' },
  },
};

// ---------------------------------------------------------------- time-to-kill tuning
// Bullet damage for the rifle / machine gun / SMG / pistol classes is scaled by TTK_SCALE so fights last longer
// (about one more hit per kill than the raw numbers above). Lower = slower time to kill.
// Not scaled: marksman and sniper rifles (their two-shot / one-shot breakpoints are the point of them), shotguns (their per-pellet
// `falloff` curves are already tuned to final values), launchers, the knife and the developer gun.
export const TTK_SCALE = 0.75;
const SCALED_CATS = ['rifle', 'lmg', 'smg', 'pistol'];
// SMGs then get a boost on top (rounded up to the next whole number) so they hold their own up close.
export const SMG_BOOST = 1.15;
for (const w of Object.values(WEAPONS)) {
  if (w.dmg && SCALED_CATS.includes(w.cat)) w.dmg = w.dmg.map((d) => Math.round(d * TTK_SCALE));
  if (w.dmg && w.cat === 'smg') w.dmg = w.dmg.map((d) => Math.ceil(d * SMG_BOOST));
}

// Stock guns have plain iron sights; optics are attachments (attachments.js). scopeFov keeps the zoom of the scope
// a marksman / sniper rifle used to come with, for its Sniper Scope attachment. Launchers, the knife and the dev gun keep
// their own sights.
for (const w of Object.values(WEAPONS)) {
  if (['launcher', 'melee', 'dev'].includes(w.cat)) continue;
  w.scopeFov = w.adsFov;
  w.sight = 'iron';
  if (w.model && w.model.sight !== 'bead') w.model.sight = 'iron';
  w.adsFov = w.cat === 'pistol' || w.cat === 'shotgun' ? 1.12 : 1.15;
}

export const GRENADES = {
  // lethal (E)
  frag: { name: 'Frag Grenade', slot: 'lethal', ref: 'M67', outline: 'Baseball-sized steel-bodied fragmentation grenade on a 4-second fuse. Hold E to cook.', fuse: 4.0, cook: true, radius: 13.5, damage: 150, inner: 2.2, bounce: 0.35, count: 1, color: 0x3d4a2e },
  sticky: { name: 'Sticky Charge', slot: 'lethal', ref: 'Semtex-style', outline: 'Plastic-explosive charge wrapped in adhesive tape. Sticks to whatever it touches and detonates 2.5 seconds after the throw.', fuse: 2.5, cook: false, sticky: true, radius: 5.5, damage: 160, inner: 2, count: 1, color: 0xb9a36a },
  // placed, not thrown: sits facing where you looked, arms after `arm` s, fires forward when an enemy enters its cone
  claymore: { name: 'Claymore', slot: 'lethal', ref: 'Directional anti-personnel mine', outline: 'Directional mine. Press E to set it down facing where you look. It arms after a second and fires forward when an enemy walks into its cone (about 3.5 m in front). The blast is lethal in front and harmless behind. You can have two out at once.', fuse: 999, cook: false, claymore: true, arm: 1.0, trigger: 3.5, radius: 5.5, damage: 180, inner: 3, count: 1, color: 0x5b6340 },
  // shatters on impact and leaves a patch of fire (see fire.js): `fire` = radius / seconds / damage per second
  molotov: { name: 'Molotov Cocktail', slot: 'lethal', ref: 'Improvised incendiary', outline: 'Glass bottle of fuel with a burning rag. Shatters on whatever it hits and spreads fire over the ground for 12 seconds (a smoke grenade puts it out). Anyone in it burns, and keeps burning for a moment after they get out. It burns you too.', fuse: 6, cook: false, impact: true, fire: { radius: 3.5, time: 12, dps: 25 }, bounce: 0, count: 1, color: 0x6b8a4a },
  impact: { name: 'Impact Grenade', slot: 'lethal', ref: 'Contact-fuzed grenade', outline: 'Contact-fuzed grenade that detonates on first impact. A slightly smaller blast than the frag, no waiting.', fuse: 10, impact: true, radius: 10.1, damage: 120, inner: 1.5, count: 1, color: 0x8a3a2a },
  // tactical (Q)
  // goes off `bangs` times, `interval` seconds apart (each one a flashbang, slightly smaller radius)
  ninebang: { name: '9-Bang', slot: 'tactical', ref: 'Multi-bang distraction device', outline: 'Multi-charge flashbang. After its fuse it goes off nine times, once every 1.5 seconds, as it lies or rolls. Each bang blinds anyone looking at it.', fuse: 1.6, cook: false, radius: 14, effect: 'flash', bangs: 9, interval: 1.5, bounce: 0.3, count: 1, color: 0x4f5a62 },
  flash: { name: 'Flashbang', slot: 'tactical', ref: 'M84', outline: 'Non-lethal stun grenade. A blinding magnesium flash and 170 dB bang that whites out anyone looking at it.', fuse: 1.6, cook: false, radius: 18, effect: 'flash', bounce: 0.35, count: 2, color: 0x6f7a80 },
  stun: { name: 'Stun Grenade', slot: 'tactical', ref: 'Concussion grenade', outline: 'Concussion grenade. Anyone caught in the blast moves and aims at a crawl for a few seconds.', fuse: 1.4, cook: false, radius: 9, effect: 'stun', bounce: 0.3, count: 2, color: 0x9aa04a },
  smoke: { name: 'Smoke Grenade', slot: 'tactical', ref: 'M18 smoke', outline: 'Canister that pours out a thick screen of grey smoke for 18 seconds.', fuse: 1.2, cook: false, radius: 7, effect: 'smoke', bounce: 0.2, count: 2, color: 0x7d7d7d },
  decoy: { name: 'Decoy Grenade', slot: 'tactical', ref: 'Decoy / noisemaker', outline: 'Mimics rifle fire for 10 seconds and shows fake contacts to the enemy. Confusion in a can.', fuse: 1.2, cook: false, radius: 0, effect: 'decoy', bounce: 0.3, count: 2, color: 0x5b6670 },
  // not thrown: Q puts it in your mouth (`use` seconds, weapon lowered); you're healed to full `heal` seconds in
  // (server: 'stim' message, capped per life)
  stim: { name: 'Stim', slot: 'tactical', ref: 'Combat stimulant', outline: 'Fast-acting stimulant tab. Press Q to put it in your mouth: about half a second later you are back to full health. Your weapon is lowered while you use it.', fuse: 0, cook: false, radius: 0, effect: 'stim', stim: true, use: 0.9, heal: 0.55, count: 1, color: 0x2f9e8f },
};

export const PRIMARY_CATS = ['rifle', 'marksman', 'sniper', 'lmg', 'smg', 'shotgun', 'dev'];
// long guns that steady the scope (hold breath), keep damage through bodies and that bots play from range
export const isLongGun = (def) => def?.cat === 'marksman' || def?.cat === 'sniper';
export const SECONDARY_CATS = ['pistol', 'launcher', 'melee'];

export const isDevWeapon = (id) => WEAPONS[id]?.cat === 'dev';

export const DEFAULT_LOADOUT = { primary: 'ar4', secondary: 'halvorsen', lethal: 'frag', tactical: 'flash' };

export function weaponsInCats(cats) {
  return Object.entries(WEAPONS).filter(([, w]) => cats.includes(w.cat)).map(([id]) => id);
}

// Damage of one bullet / pellet at `dist` metres. Guns with a `falloff` curve ([[metres, damage], ...], e.g. the
// shotguns) lose damage smoothly with distance; the rest use three steps: dmg[0] up to range[0], dmg[1] up to
// range[1], dmg[2] beyond.
export function damageAt(def, dist) {
  const f = def.falloff;
  if (f) {
    if (dist <= f[0][0]) return f[0][1];
    for (let i = 1; i < f.length; i++) {
      if (dist <= f[i][0]) {
        const [d0, v0] = f[i - 1], [d1, v1] = f[i];
        return v0 + (v1 - v0) * (dist - d0) / (d1 - d0);
      }
    }
    return f[f.length - 1][1];
  }
  if (!def.dmg) return 0;
  if (dist <= def.range[0]) return def.dmg[0];
  if (dist <= def.range[1]) return def.dmg[1];
  return def.dmg[2];
}
