// Weapon stats at a glance, with attachments applied: read this instead of renderer/src/weapons.js when balancing.
//
//   node tools/weapons.mjs                  every gun, one line each (final damage after TTK scaling)
//   node tools/weapons.mjs rifle            one class (rifle marksman lmg smg shotgun pistol launcher)
//   node tools/weapons.mjs kv47             one gun in detail, plus its attachment options
//   node tools/weapons.mjs kv47 sup,dot,,ext   ...with attachments (the network code: muzzle,optic,grip,mag,ammo,stock)
//   node tools/weapons.mjs --grenades       lethals and tacticals
//
// "ttk" = time to kill a 100 hp target with body shots at that range, assuming every shot lands.
import { WEAPONS, GRENADES, damageAt } from '../renderer/src/weapons.js';
import { gunDef, decodeAtt, optionsFor, ATT_CATS, ATTACHMENTS } from '../renderer/src/attachments.js';

const arg = process.argv[2], code = process.argv[3] || '';
const r1 = (v) => (Math.round(v * 10) / 10).toString();

function ttk(d, dist) {
  const per = damageAt(d, dist) * (d.pellets || 1);
  if (!per) return '-';
  const shots = Math.ceil(100 / per);
  return shots === 1 ? '1 shot' : `${shots}× ${Math.round((shots - 1) * 60000 / d.rpm)}ms`;
}

function line(id, d) {
  const dmg = d.pellets > 1 ? `${r1(damageAt(d, 0))}×${d.pellets}` : r1(damageAt(d, 0));
  return [id.padEnd(10), d.cat.padEnd(8), String(d.name).padEnd(22), `dmg ${dmg}`.padEnd(12), `rpm ${d.rpm ?? '-'}`.padEnd(9),
    `mag ${d.mag ?? '-'}`.padEnd(8), `hip ${d.hip ?? '-'}° ads ${d.ads ?? '-'}°`.padEnd(20), `rec ${d.recoil ? r1(d.recoil.v) + '/' + r1(d.recoil.h) : '-'}`.padEnd(11),
    `move ${d.move ?? '-'}`.padEnd(10), `ttk@10 ${ttk(d, 10)}  @30 ${ttk(d, 30)}`].join(' ');
}

if (arg === '--grenades') {
  for (const [id, g] of Object.entries(GRENADES)) {
    const what = g.effect ? `effect ${g.effect}` : g.fire ? `fire r${g.fire.radius} ${g.fire.time}s ${g.fire.dps}/s` : `dmg ${g.damage} inner ${g.inner}`;
    console.log(`${id.padEnd(9)} ${g.slot.padEnd(8)} ${g.name.padEnd(18)} r${g.radius ?? '-'} fuse ${g.fuse} ×${g.count} ${what}${g.impact ? ' impact' : ''}${g.cook ? ' cook' : ''}${g.bangs ? ` bangs ${g.bangs}` : ''}${g.claymore ? ' claymore' : ''}`);
  }
} else if (arg && WEAPONS[arg]) {
  const d = gunDef(arg, decodeAtt(arg, code));
  console.log(line(arg, d));
  const show = ['dmg', 'range', 'falloff', 'pellets', 'spread', 'head', 'limb', 'rpm', 'mag', 'reload', 'reloadEmpty', 'perShell', 'reserveMags', 'modes',
    'adsTime', 'adsFov', 'sight', 'sprintToFire', 'move', 'adsMove', 'hip', 'ads', 'moveSpread', 'recoil', 'projectile', 'incendiary', 'sound'];
  for (const k of show) if (d[k] !== undefined) console.log(`  ${k.padEnd(13)} ${JSON.stringify(d[k])}`);
  console.log('  damage by distance:', [0, 5, 10, 15, 20, 30, 50, 75, 100].map((m) => `${m}m ${r1(damageAt(d, m))}`).join(' · '));
  console.log('  attachment options:');
  for (const c of ATT_CATS) { const o = optionsFor(arg, c.key); if (o.length) console.log(`    ${c.key.padEnd(7)} ${o.map((k) => `${k} (${ATTACHMENTS[c.key][k].name})`).join(', ')}`); }
} else {
  for (const [id, w] of Object.entries(WEAPONS)) if (!arg || w.cat === arg) console.log(line(id, w));
}
