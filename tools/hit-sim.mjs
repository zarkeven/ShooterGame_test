// Monte Carlo: average body damage per shot vs distance, with real spread, pellets and hitboxes, aimed at a standing
// target's chest. Use it to see what a spread / damage / falloff change actually does at range.
//
//   node tools/hit-sim.mjs ranchhand                 hip and ADS, 2..30 m
//   node tools/hit-sim.mjs ranchhand ,,,,slug        with attachments (network code, see tools/weapons.mjs)
//   node tools/hit-sim.mjs kv47 "" 10,25,50,75       custom distances
//
// Prints: average damage per shot / % of shots that kill (≥100) outright. Hit spread = the gun's hip or ADS spread
// plus pellet spread; recoil and movement are not simulated.
import * as THREE from '../node_modules/three/build/three.module.js';
import { damageAt } from '../renderer/src/weapons.js';
import { gunDef, decodeAtt } from '../renderer/src/attachments.js';

const id = process.argv[2] || 'ranchhand', code = process.argv[3] || '';
const dists = (process.argv[4] || '2,4,6,8,10,12,15,20,25,30').split(',').map(Number);
const def = gunDef(id, decodeAtt(id, code));
if (!def) { console.error('unknown weapon', id); process.exit(1); }
const D2R = Math.PI / 180;

function applySpread(dir, ang) {
  const up = Math.abs(dir.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const a = new THREE.Vector3().crossVectors(dir, up).normalize(), b = new THREE.Vector3().crossVectors(dir, a);
  const phi = Math.random() * Math.PI * 2;
  return dir.clone().multiplyScalar(Math.cos(ang)).addScaledVector(a, Math.sin(ang) * Math.cos(phi)).addScaledVector(b, Math.sin(ang) * Math.sin(phi)).normalize();
}
function rayBox(o, d, min, max) {
  let t0 = 0, t1 = 1e9;
  for (const k of ['x', 'y', 'z']) {
    const inv = 1 / d[k]; let ta = (min[k] - o[k]) * inv, tb = (max[k] - o[k]) * inv;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return -1;
  }
  return t0;
}
// standing target at (0, 0, -z), same sizes as playerHitboxes (renderer/src/player.js)
const boxes = (z) => [
  { part: 'head', min: new THREE.Vector3(-0.14, 1.5, -z - 0.14), max: new THREE.Vector3(0.14, 1.8, -z + 0.14) },
  { part: 'body', min: new THREE.Vector3(-0.24, 0.86, -z - 0.16), max: new THREE.Vector3(0.24, 1.5, -z + 0.16) },
  { part: 'legs', min: new THREE.Vector3(-0.22, 0, -z - 0.15), max: new THREE.Vector3(0.22, 0.86, -z + 0.15) },
];

function sim(dist, ads, n = 4000) {
  const eye = new THREE.Vector3(0, 1.6, 0), aim = new THREE.Vector3(0, 1.25, -dist).sub(eye).normalize(), bx = boxes(dist);
  const base = ads ? def.ads : def.hip, pspread = (def.spread || 0) * (ads ? 0.85 : 1), pellets = def.pellets || 1;
  let total = 0, kills = 0;
  for (let s = 0; s < n; s++) {
    const f = applySpread(aim, base * D2R * Math.sqrt(Math.random()));
    let dmg = 0;
    for (let i = 0; i < pellets; i++) {
      const d = pellets > 1 ? applySpread(f, pspread * D2R * Math.sqrt(Math.random())) : f;
      let best = Infinity, part = null;
      for (const b of bx) { const t = rayBox(eye, d, b.min, b.max); if (t >= 0 && t < best) { best = t; part = b.part; } }
      if (!part) continue;
      let p = damageAt(def, best);
      if (part === 'head') p *= def.head; else if (part === 'legs') p *= def.limb;
      dmg += p;
    }
    total += dmg; if (dmg >= 100) kills++;
  }
  return `${Math.round(total / n)}${kills ? '/' + Math.round(kills / n * 100) + '%' : ''}`;
}

console.log(`${def.name}${code ? ' [' + code + ']' : ''}: avg damage per shot / one-shot kill %`);
for (const ads of [false, true]) console.log(`${ads ? 'ADS' : 'hip'} | ${dists.map((d) => `${d}m ${sim(d, ads)}`).join(' | ')}`);
