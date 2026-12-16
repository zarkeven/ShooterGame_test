// Killstreaks: kills in a row without dying earn the streaks you picked on the loadout screen (three of nine).
// Earned streaks wait in your inventory (through death) until you press 4. Mortar Barrage and Precision Airstrike
// then ask you to aim and click a spot. Kills made by killstreaks don't count towards the next one.
//
// Who simulates what: each streak runs on its owner's client (yours, or the host's for bots) and is mirrored to
// everyone else through the server:
//   'ks'    a streak was used: {k, id, team, p: params}; others build a copy of it from the params
//   'ksu'   position / aim updates for things that move on their own (sentry, drone)
//   'ksfx'  a gunship cannon impact (others draw it)
//   'kshit' someone shot an enemy sentry / drone: the owner applies the damage
//   'ksend' a streak ended or was destroyed
// Damage is always worked out by the owner's client and sent as ordinary 'hit' messages (weapon ids 'ks_*'), the same
// way grenades already work. Scheduled strikes (mortar, airstrike) and the gunship's orbit are deterministic from
// their params, so every client plays them in step without per-frame updates.
import * as THREE from './three.js';
import { rayAABB } from './world.js';
import { escapeHtml } from './hud.js';
import { GRENADES } from './weapons.js';
import { buildGrenade } from './models.js';
import { PERKS, SPEC_KILLS, SPEC_ALL } from './perks.js';

export const STREAKS = {
  recon: { kills: 3, name: 'Recon Sweep', desc: 'Your whole team sees every enemy on the minimap for 30 seconds.' },
  jammer: { kills: 4, name: 'Signal Jammer', desc: 'Scrambles the enemy team’s minimaps for 20 seconds.' },
  supply: { kills: 5, name: 'Supply Drop', desc: 'A crate parachutes down next to you: full ammo, grenades and a random killstreak. Hold G at the crate to open it.' },
  mortar: { kills: 5, name: 'Mortar Barrage', desc: 'Aim at a spot and click: three volleys of mortar shells land around it.', target: true },
  sentry: { kills: 6, name: 'Sentry Turret', desc: 'An automatic turret in front of you for 45 seconds. Enemies can destroy it.' },
  airstrike: { kills: 7, name: 'Precision Airstrike', desc: 'Aim at a spot and click: a jet drops a line of bombs through it, along the way you’re facing.', target: true },
  ninebangs: { kills: 9, name: '39 9-Bangs', desc: '39 9-bangs rain down all over the map, each at least 3 m from the others, and go off nine times apiece. Only enemies are blinded.' },
  ninenades: { kills: 13, name: '39 9-Nades', desc: '39 frag grenades rain down all over the map. Each one goes off nine times, and every time it does, a fresh grenade drops somewhere new. Only enemies are hurt.' },
  drone: { kills: 8, name: 'Attack Drone', desc: 'An armed drone hunts the nearest enemies for 40 seconds. Enemies can shoot it down.' },
  wp: { kills: 10, name: 'White Phosphorus', desc: 'Smothers the whole map in thick white smoke and sets fires at random spots across it for 30 seconds. The fires burn your enemies.' },
  gunship: { kills: 11, name: 'Gunship', desc: 'Fire a gunship’s cannon from above for 30 seconds. Your body stays where you stood, so find cover first.' },
  armor: { kills: 15, name: 'Heavy Armor', desc: 'Armor that soaks up most damage, plus a machine gun with an extended belt. You move slower. Lasts until you die.' },
};
export const STREAK_IDS = Object.keys(STREAKS);
// Unlisted streaks: earned by everyone (not picked), never shown in menus, the README or the HUD until earned.
// moab: 75 kills without dying ends the match (server: MOAB_KILLS / MOAB_DELAY).
const SECRET = { moab: { kills: 75, name: 'MOAB' } };
const streakDef = (id) => STREAKS[id] || SECRET[id];
export const DEFAULT_STREAKS = ['recon', 'mortar', 'drone'];
export const KS_WEAPON_NAMES = { burn: 'Burning', ks_wp: 'White Phosphorus', ks_mortar: 'Mortar Barrage', ks_air: 'Precision Airstrike', ks_sentry: 'Sentry Turret', ks_drone: 'Attack Drone', ks_gunship: 'Gunship', ks_ninenades: '39 9-Nades', ks_moab: 'MOAB' };

// three distinct valid streaks, defaults filling any gaps
export function fixStreaks(list) {
  const out = [];
  for (const id of Array.isArray(list) ? list : []) if (STREAKS[id] && !out.includes(id) && out.length < 3) out.push(id);
  for (const id of DEFAULT_STREAKS) if (out.length < 3 && !out.includes(id)) out.push(id);
  return out.sort((a, b) => STREAKS[a].kills - STREAKS[b].kills);
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const DOWN = V(0, -1, 0);
const D2R = Math.PI / 180;
const LETHAL = 300;            // damage of a killstreak explosion: kills outright (the server caps hits at 300)
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.6, metalness: o.metal ?? 0.3, ...(o.extra || {}) });
function addBox(parent, w, h, d, x, y, z, color, o) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, o));
  m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
// small deterministic RNG (mulberry32): same seed, same numbers on every client
function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function spread(dir, deg) {
  const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * deg * D2R;
  const up = Math.abs(dir.y) < 0.99 ? V(0, 1, 0) : V(1, 0, 0);
  const u = V().crossVectors(dir, up).normalize(), w = V().crossVectors(dir, u);
  return dir.clone().addScaledVector(u, Math.cos(a) * Math.tan(r)).addScaledVector(w, Math.sin(a) * Math.tan(r)).normalize();
}

export class Killstreaks {
  constructor(game) {
    this.g = game;
    this.root = new THREE.Group();
    game.scene.add(this.root);
    // aim marker for targeted streaks
    this.marker = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.2, 40), new THREE.MeshBasicMaterial({ color: 0xff5533, transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }));
    this.marker.rotation.x = -Math.PI / 2; this.marker.renderOrder = 12; this.marker.visible = false;
    game.scene.add(this.marker);
    this.buildHud();
    this.reset();
  }

  // a new match / range session: no streak, nothing earned, no live streaks
  reset() {
    for (const e of this.ents?.values() || []) this.removeMesh(e);
    for (const c of this.cans || []) this.g.scene.remove(c.mesh);
    this.cans = [];                // 39 9-Bangs canisters: {pos, mesh, t, land, left, team, bot, local}
    for (const c of this.rain || []) this.g.scene.remove(c.mesh);
    if (this.moab) this.g.scene.remove(this.moab.mesh);
    this.moab = null;
    this.rain = [];                // 39 9-Nades grenades: {pos, mesh, t, left, rng, team, bot, local}
    this.ents = new Map();
    this.owners = new Map();       // id -> {id, team, bot, picks, streak, inv}
    this.nextId = 1;
    this.targeting = null;
    this.controlling = null;
    this.reconUntil = -1; this.jamUntil = -1; this.wpUntil = -1; this.baseSky = null; this.baseFogFor = null;
    this.armor = 0;
    this.hint = ''; this.blockUse = false;
    this.marker.visible = false;
    document.body.classList.remove('ks-gunship');
    this.hudKey = '';
    this.renderHud();
  }

  // ---------------------------------------------------------------- owners and earning
  me() {
    const g = this.g;
    let o = this.owners.get('me');
    if (!o) { o = { id: g.myId, team: g.myTeam, bot: null, picks: [], streak: 0, inv: [] }; this.owners.set('me', o); }
    o.id = g.mode === 'mp' ? g.myId : 'me'; o.team = g.mode === 'mp' ? g.myTeam : 0;
    o.picks = g.loadout.ks || DEFAULT_STREAKS;
    return o;
  }

  ownerOf(id) {
    const g = this.g;
    if (id === g.myId || id === 'me') return this.me();
    const b = g.bots?.bots.get(id);
    if (!b || b.zombie) return null;                    // (zombies earn no streaks)
    let o = this.owners.get(id);
    if (!o) {
      const pool = STREAK_IDS.slice(), picks = [];
      while (picks.length < 3) picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      o = { id, team: b.team, bot: id, picks: fixStreaks(picks), streak: 0, inv: [] };
      this.owners.set(id, o);
    }
    o.team = b.team;
    return o;
  }

  // every kill in the match (and dummy kills in the range)
  onKill(killer, victim, w) {
    const v = this.ownerOf(victim);
    if (v) {
      v.streak = 0;
      if (v === this.owners.get('me')) this.onMyDeath();
    }
    if (killer === victim || String(w || '').startsWith('ks_') || w === 'switch' || w === 'fall') { this.renderHud(); return; }
    const k = this.ownerOf(killer);
    if (!k || this.g.zmode) return;                       // (no killstreaks or Specialist perks in Zombies)
    k.streak++;
    // Specialist (picked instead of killstreaks): bonus perks at 2 / 4 / 6 kills, every perk at 8
    const spec = !k.bot && this.g.loadout?.sp?.on;
    if (spec) this.g.specialistKill(k.streak);
    for (const id of spec ? [] : k.picks) {
      if (STREAKS[id].kills !== k.streak) continue;
      if (k.bot) this.use(k, id);                      // bots use theirs straight away
      else {
        k.inv.push(id);
        this.g.hud.toast('KILLSTREAK READY', `${STREAKS[id].name} · press 4`, 2.2);
        this.g.audio.click('equip');
      }
    }
    if (!k.bot && !this.g.zmode && k.streak === SECRET.moab.kills) {
      k.inv.unshift('moab');                             // first in line for the 4 key
      this.g.hud.toast('MOAB READY', 'Press 4', 3);
      this.g.audio.hitmarker('kill');
    }
    this.renderHud();
  }

  onMyDeath() {
    this.targeting = null; this.marker.visible = false;
    if (this.controlling) this.stopControl();
    this.armor = 0;
    this.g.player.armorSlow = false;
  }

  // ---------------------------------------------------------------- your input (called while you're alive)
  handleInput(input, dt) {
    const g = this.g, me = this.me();
    if (this.controlling) { this.steer(input, dt); return; }
    if (input.ksPressed) {
      if (this.targeting) { this.targeting = null; this.marker.visible = false; }
      else if (me.inv.length) {
        const id = me.inv[0];
        if (streakDef(id).target) this.targeting = { id };
        else { me.inv.shift(); this.use(me, id); }
      }
      this.renderHud();
    }
    if (this.targeting) {
      const cam = g.camera, dir = cam.getWorldDirection(V());
      const hit = g.world.raycast(cam.position, dir, 400);
      this.marker.visible = !!hit;
      if (hit) this.marker.position.copy(hit.point).add(V(0, 0.15, 0));
      this.hint = `${hit ? 'Click to call in' : 'Aim at the ground to call in'} the ${STREAKS[this.targeting.id].name} · 4 to cancel`;
      if (hit && input.firePressed) {
        const id = this.targeting.id;
        me.inv.splice(me.inv.indexOf(id), 1);
        this.targeting = null; this.marker.visible = false;
        this.use(me, id, { point: hit.point.clone(), yaw: g.player.yaw });
        this.renderHud();
      }
      input.fireDown = false; input.firePressed = false;      // the click calls the strike, it doesn't shoot
    }
  }

  // ---------------------------------------------------------------- using a streak
  // owner: an owner record; extra: {point, yaw} for targeted streaks (bots pick their own)
  use(owner, id, extra = {}) {
    const g = this.g;
    const body = this.bodyOf(owner);
    if (!body) return;
    const fwd = V(-Math.sin(body.yaw), 0, -Math.cos(body.yaw));
    switch (id) {
      case 'recon': this.applyRecon(owner.team); this.send(owner, { t: 'ks', k: 'recon', team: owner.team }); break;
      case 'jammer': this.applyJam(owner.team); this.send(owner, { t: 'ks', k: 'jammer', team: owner.team }); break;
      case 'armor': this.applyArmor(owner); this.send(owner, { t: 'ks', k: 'armor', team: owner.team }); break;
      case 'ninebangs': {
        // 39 spots scattered over the whole map, each at least 3 m from the others, with staggered drop times
        const b = g.world.bounds || { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
        const spots = [];
        for (let i = 0; i < 3000 && spots.length < 39; i++) {
          const x = b.minX + 2 + Math.random() * (b.maxX - b.minX - 4), z = b.minZ + 2 + Math.random() * (b.maxZ - b.minZ - 4);
          if (spots.some(([sx, , sz]) => Math.hypot(sx - x, sz - z) < 3)) continue;
          spots.push([+x.toFixed(1), +this.groundY(x, z).toFixed(2), +z.toFixed(1), +(Math.random() * 4).toFixed(2)]);
        }
        this.applyNineBangs(owner.team, spots, true, owner.bot);
        this.send(owner, { t: 'ks', k: 'ninebangs', team: owner.team, p: { spots } });
        break;
      }
      case 'moab': {
        this.applyMoab(owner.team, true);
        this.send(owner, { t: 'ks', k: 'moab', team: owner.team });
        break;
      }
      case 'ninenades': {
        // same first drop as 39 9-Bangs; the later drops come from a seed so every client picks the same spots
        const b = g.world.bounds || { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
        const spots = [];
        for (let i = 0; i < 3000 && spots.length < 39; i++) {
          const x = b.minX + 2 + Math.random() * (b.maxX - b.minX - 4), z = b.minZ + 2 + Math.random() * (b.maxZ - b.minZ - 4);
          if (spots.some(([sx, , sz]) => Math.hypot(sx - x, sz - z) < 3)) continue;
          spots.push([+x.toFixed(1), +this.groundY(x, z).toFixed(2), +z.toFixed(1), +(Math.random() * 4).toFixed(2)]);
        }
        const seed = (Math.random() * 2 ** 31) | 0;
        this.applyNineNades(owner.team, spots, seed, true, owner.bot);
        this.send(owner, { t: 'ks', k: 'ninenades', team: owner.team, p: { spots, seed } });
        break;
      }
      case 'wp': {
        // fires at random open spots across the map
        const b = g.world.bounds || { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
        const spots = [];
        for (let i = 0; i < 60 && spots.length < 16; i++) {
          const x = b.minX + 4 + Math.random() * (b.maxX - b.minX - 8), z = b.minZ + 4 + Math.random() * (b.maxZ - b.minZ - 8);
          const y = this.groundY(x, z);
          if (spots.some(([sx, , sz]) => Math.hypot(sx - x, sz - z) < 7)) continue;
          spots.push([+x.toFixed(1), +y.toFixed(2), +z.toFixed(1)]);
        }
        this.applyWP(owner.team, spots, true, owner.bot);
        this.send(owner, { t: 'ks', k: 'wp', team: owner.team, p: { spots } });
        break;
      }
      case 'supply': {
        const p = body.pos.clone().addScaledVector(fwd, 2.5);
        p.y = this.groundY(p.x, p.z, body.pos.y + 3);
        this.spawn(owner, 'crate', { x: p.x, y: p.y, z: p.z });
        break;
      }
      case 'mortar': {
        const P = extra.point || this.botAimPoint(owner, body);
        const pts = [];
        for (const [vt, n] of [[2.0, 4], [3.6, 4], [5.2, 4]]) for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 8;
          const x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
          pts.push([+x.toFixed(2), +this.groundY(x, z, P.y + 12).toFixed(2), +z.toFixed(2), +(vt + Math.random() * 0.5).toFixed(2)]);
        }
        this.spawn(owner, 'mortar', { pts });
        break;
      }
      case 'airstrike': {
        const P = extra.point || this.botAimPoint(owner, body);
        const yaw = extra.yaw ?? body.yaw, dx = -Math.sin(yaw), dz = -Math.cos(yaw);
        const alt = Math.max(P.y, this.groundY(P.x, P.z)) + 45;
        const bombs = [];
        for (let i = -3; i <= 3; i++) {
          const x = P.x + dx * i * 5.5, z = P.z + dz * i * 5.5;
          bombs.push([+x.toFixed(2), +this.groundY(x, z, P.y + 12).toFixed(2), +z.toFixed(2), +(2.5 + i * 5.5 / 110 + 0.9).toFixed(3)]);
        }
        this.spawn(owner, 'airstrike', { x: P.x, z: P.z, dx, dz, alt, bombs });
        break;
      }
      case 'sentry': {
        const p = body.pos.clone().addScaledVector(fwd, 1.6);
        p.y = this.groundY(p.x, p.z, body.pos.y + 1.5);
        this.spawn(owner, 'sentry', { x: p.x, y: p.y, z: p.z, yaw: body.yaw });
        break;
      }
      case 'drone': {
        const p = body.pos.clone();
        this.spawn(owner, 'drone', { x: p.x, y: p.y + 10, z: p.z });
        break;
      }
      case 'gunship': {
        const b = g.world.bounds || { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
        const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
        const r = Math.min(b.maxX - b.minX, b.maxZ - b.minZ) * 0.33;
        const alt = this.groundY(cx, cz) + 55;
        const phase = Math.atan2(body.pos.z - cz, body.pos.x - cx);
        const e = this.spawn(owner, 'gunship', { cx, cz, r, alt, phase });
        if (!owner.bot && e) this.startControl(e);
        break;
      }
    }
    const by = owner.bot ? (g.remotes.get(owner.bot)?.name || 'An enemy') : 'You';
    if (id === 'moab') return;                         // applyMoab has its own banner
    if (!owner.bot) g.hud.toast(STREAKS[id].name.toUpperCase(), 'Killstreak called in', 1.6);
    else if (owner.team === g.myTeam) g.hud.killfeed(`<span class="w">${escapeHtml(by)} · ${escapeHtml(STREAKS[id].name)}</span>`);
  }

  // height of the first surface below (x, from, z): ground, a roof, a ledge
  groundY(x, z, from = 150) {
    const h = this.g.world.raycast(V(x, from, z), DOWN, from + 60);
    return h ? h.point.y : 0;
  }

  // where a bot aims a strike: the nearest enemy it knows about, else ahead of it
  botAimPoint(owner, body) {
    let best = null, bd = Infinity;
    for (const e of this.enemiesOf(owner.team)) { const d = e.pos.distanceTo(body.pos); if (d < bd) { bd = d; best = e.pos; } }
    const p = best ? best.clone() : body.pos.clone().add(V(-Math.sin(body.yaw) * 30, 0, -Math.cos(body.yaw) * 30));
    p.y = this.groundY(p.x, p.z, p.y + 3);
    return p;
  }

  // the owner's position / facing (you, or a bot on this client)
  bodyOf(owner) {
    const g = this.g;
    if (!owner.bot) return { pos: g.player.pos, yaw: g.player.yaw, alive: g.player.alive };
    const b = g.bots?.bots.get(owner.bot);
    return b ? { pos: b.player.pos, yaw: b.player.yaw, alive: b.alive } : null;
  }

  send(owner, m) {
    if (this.g.mode !== 'mp') return;
    this.g.net?.send(owner.bot ? { ...m, bot: owner.bot } : m);
  }

  // ---------------------------------------------------------------- instant streaks
  // White Phosphorus: thick fog for everyone for 30 s, and fire at each spot (only the owner's client hurts anyone)
  applyWP(team, spots, local, bot = null) {
    const g = this.g;
    this.wpUntil = g.time + 30;
    for (const [x, y, z] of spots) g.fires.add({ pos: V(x, y + 0.5, z), radius: 3.2, time: 30, dps: 20, w: 'ks_wp', team, bot, local, burn: 2, selfHarm: false });
    g.hud.toast('WHITE PHOSPHORUS', team === g.myTeam || g.mode !== 'mp' ? 'Your strike: the map is burning' : 'Incoming! Watch for fire in the smoke', 2.2);
  }

  // 39 9-Bangs: each canister falls from the sky after its delay, lands, then bangs nine times 1.5 s apart. Every
  // client runs the same schedule; the bangs only affect the owner's enemies (explode() checks data.team).
  applyNineBangs(team, spots, local, bot = null) {
    const g = this.g, def = GRENADES.ninebang;
    for (const [x, y, z, delay = 0] of spots) {
      const mesh = buildGrenade(def); mesh.visible = false;
      g.scene.add(mesh);
      this.cans.push({ pos: V(x, y + 0.08, z), mesh, t: -delay, land: 1.4, left: def.bangs, next: 1.4 + def.fuse * 0.5, team, bot, local });
    }
    g.hud.toast('39 9-BANGS', team === g.myTeam || g.mode !== 'mp' ? 'Your strike: the whole map is about to light up' : 'Incoming! Look away from the canisters', 2.2);
  }

  tickCans(dt) {
    const g = this.g, def = GRENADES.ninebang;
    for (const c of [...this.cans]) {
      c.t += dt;
      if (c.t < 0) continue;
      const f = Math.min(1, c.t / c.land);
      c.mesh.visible = true;
      c.mesh.position.set(c.pos.x, c.pos.y + 30 * (1 - f * f), c.pos.z);
      c.mesh.rotation.set(c.t * 7, c.t * 3, 0);
      if (f < 1 || c.t < c.next) continue;
      c.next += def.interval;
      c.left--;
      g.explode({ kind: 'ninebang', pos: c.pos.clone(), weapon: 'ninebang', team: c.team, bot: c.bot, quiet: this.cans.length > 12 && Math.random() < 0.6 }, c.local);
      if (c.left <= 0) { g.scene.remove(c.mesh); this.cans.splice(this.cans.indexOf(c), 1); }
    }
  }

  // 39 9-Nades: 39 frags fall like the 9-Bangs canisters and blow up just after landing, nine times each: after every
  // blast the next grenade falls on a new random spot. Each grenade has its own seeded RNG (so the order frames
  // happen to run them in can't change the spots); the blasts only hurt the owner's enemies (team-sparing, noSelf).
  applyNineNades(team, spots, seed, local, bot = null) {
    const g = this.g;
    spots.forEach(([x, y, z, delay = 0], i) => {
      const mesh = buildGrenade(GRENADES.frag); mesh.visible = false;
      g.scene.add(mesh);
      this.rain.push({ pos: V(x, y + 0.06, z), mesh, t: -delay, left: 9, rng: seededRng(seed + i * 7919), team, bot, local });
    });
    g.hud.toast('39 9-NADES', team === g.myTeam || g.mode !== 'mp' ? 'Your strike: grenades all over the map' : 'Incoming! Grenades falling everywhere', 2.2);
  }

  tickRain(dt) {
    const g = this.g, LAND = 1.4, FUSE = 0.35;
    const b = g.world.bounds || { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
    for (const c of [...this.rain]) {
      c.t += dt;
      if (c.t < 0) continue;
      const f = Math.min(1, c.t / LAND);
      c.mesh.visible = true;
      c.mesh.position.set(c.pos.x, c.pos.y + 30 * (1 - f * f), c.pos.z);
      c.mesh.rotation.set(c.t * 7, c.t * 3, 0);
      if (c.t < LAND + FUSE) continue;
      c.left--;
      g.explode({ kind: 'frag', pos: c.pos.clone(), weapon: 'ks_ninenades', team: c.team, bot: c.bot, noSelf: true, quiet: this.rain.length > 8 && c.rng() < 0.6 }, c.local);
      if (c.left <= 0) { g.scene.remove(c.mesh); this.rain.splice(this.rain.indexOf(c), 1); continue; }
      const x = b.minX + 2 + c.rng() * (b.maxX - b.minX - 4), z = b.minZ + 2 + c.rng() * (b.maxZ - b.minZ - 4);
      c.pos.set(x, this.groundY(x, z) + 0.06, z);
      c.t = 0;
    }
  }

  // MOAB: a huge bomb falls on the middle of the map for 4 s, then one enormous blast. In a match the server ends
  // it (won by the caller's team) just after; in the range every dummy dies.
  applyMoab(team, local) {
    const g = this.g;
    if (this.moab) return;
    const b = g.world.bounds || { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 5, 16), mat(0x4a5040, { metal: 0.5 }));
    mesh.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 16), mat(0x4a5040, { metal: 0.5 }));
    nose.rotation.x = Math.PI; nose.position.y = -3.05; mesh.add(nose);
    for (let i = 0; i < 4; i++) {
      const fin = addBox(mesh, 0.06, 1.0, 1.4, 0, 2.3, 0, 0x3a3f33);
      fin.position.set(Math.sin(i * Math.PI / 2) * 0.6, 2.3, Math.cos(i * Math.PI / 2) * 0.6);
      fin.rotation.y = i * Math.PI / 2;
    }
    addBox(mesh, 1.12, 0.25, 1.12, 0, 1.2, 0, 0xc9a23a);
    mesh.position.set(cx, this.groundY(cx, cz) + 120, cz);
    g.scene.add(mesh);
    this.moab = { t: 0, team, local, mesh, pos: V(cx, this.groundY(cx, cz), cz), done: false };
    const mine = team === g.myTeam || g.mode !== 'mp';
    g.hud.toast('MOAB INBOUND', mine ? 'Game over for them' : 'Nowhere to hide', 4);
    if (g.audio.ctx) for (let i = 0; i < 4; i++) g.audio.tone(g.audio.master, { t0: i * 0.9, freq: 620, to: 310, dur: 0.75, gain: 0.25, type: 'sawtooth' });
  }

  tickMoab(dt) {
    const g = this.g, m = this.moab, FALL = 4;
    m.t += dt;
    if (!m.done) {
      const f = Math.min(1, m.t / FALL);
      m.mesh.position.y = m.pos.y + 3.6 + 116 * (1 - f * f);
      m.mesh.rotation.y += dt * 0.6;
      if (f < 1) return;
      m.done = true;
      g.scene.remove(m.mesh);
      // the blast: a fireball over everything, white-out, deafening, the ground shaking
      g.effects.explosion(m.pos.clone().add(V(0, 2, 0)), 90);
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * Math.PI * 2, r = 12 + (i % 3) * 14;
        const x = m.pos.x + Math.cos(a) * r, z = m.pos.z + Math.sin(a) * r;
        g.effects.explosion(V(x, this.groundY(x, z) + 1, z), 30);
      }
      g.hud.flashbang(1.4, 5);
      g.shake = Math.max(g.shake, 2.5);
      g.audio.explosion(null, 4);
      g.audio.deafen(5, 1);
      if (g.mode !== 'mp' && m.local) {
        for (const d of g.dummies) if (d.alive) g.applyBulletDamage(d, 9999, false, 'ks_moab', d.center());
        g.hud.center('MOAB<small>everything is gone</small>');
        setTimeout(() => g.hud.center(''), 5000);
      }
    }
    if (m.t > FALL + 3) this.moab = null;
  }

  applyRecon(team) {
    if (team === this.g.myTeam || this.g.mode !== 'mp') { this.reconUntil = this.g.time + 30; this.g.hud.toast('RECON SWEEP', 'Enemies on your minimap for 30 s', 1.6); }
  }
  applyJam(team) {
    if (this.g.mode === 'mp' && team !== this.g.myTeam) { this.jamUntil = this.g.time + 20; this.g.hud.toast('SIGNAL JAMMED', 'Your minimap is down for 20 s', 1.8); }
  }
  applyArmor(owner) {
    const g = this.g;
    if (owner.bot) {
      const b = g.bots?.bots.get(owner.bot);
      if (b) { b.primary = 'hammer'; b.att = { mag: 'ext' }; b.mags = {}; b.setActive('hammer'); }
      return;
    }
    this.armor = 250;
    g.player.armorSlow = true;
    g.weapons.replaceSlot(0, 'hammer', -1, -1, { mag: 'ext' });
    g.hud.toast('HEAVY ARMOR', 'Armor up · machine gun equipped', 1.8);
  }

  // ---------------------------------------------------------------- live streaks (entities)
  spawn(owner, kind, params) {
    const id = `${owner.id}:${this.nextId++}`;
    const e = this.make(kind, { id, owner: owner.id, team: owner.team, bot: owner.bot, local: true, params });
    this.send(owner, { t: 'ks', k: kind, id, team: owner.team, p: params });
    return e;
  }

  make(kind, o) {
    const e = { kind, ...o, t0: this.g.time, hp: 0, group: new THREE.Group(), done: false, sendT: 0 };
    this.root.add(e.group);
    this.build(e);
    this.ents.set(e.id, e);
    return e;
  }

  removeMesh(e) {
    for (const b of e.bombs || []) if (b.mesh.parent) b.mesh.parent.remove(b.mesh);
    this.root.remove(e.group);
    e.group.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose?.(); } });
  }

  end(e, destroyed = false, quiet = false) {
    if (e.done) return;
    e.done = true;
    if (destroyed) {
      const big = e.kind === 'gunship';
      this.g.effects.explosion(e.pos || e.group.position, big ? 9 : 2.2);
      this.g.audio.explosion(e.pos || e.group.position, big ? 1.6 : 0.4);
      if (big && !e.bot && e.local) this.g.hud.toast('GUNSHIP DOWN', 'Shot down by the enemy', 2);
    }
    if (this.controlling?.ent === e) this.stopControl();
    this.removeMesh(e);
    this.ents.delete(e.id);
    if (e.local && !quiet && this.g.mode === 'mp') this.g.net?.send({ t: 'ksend', id: e.id, x: destroyed ? 1 : 0, ...(e.bot ? { bot: e.bot } : {}) });
  }

  // geometry for each kind
  build(e) {
    const g = e.group, p = e.params;
    if (e.kind === 'crate') {
      e.pos = V(p.x, p.y, p.z); e.landT = 4; e.life = 60;
      addBox(g, 0.9, 0.7, 0.9, 0, 0.35, 0, 0x5a6b3a, { rough: 0.9, metal: 0 });
      for (const sx of [-1, 1]) addBox(g, 0.06, 0.72, 0.92, sx * 0.3, 0.35, 0, 0x3d4a28);
      const chute = new THREE.Mesh(new THREE.SphereGeometry(1.8, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xd8d0b8, { extra: { side: THREE.DoubleSide } }));
      chute.position.y = 4; chute.scale.y = 0.55; g.add(chute); e.chute = chute;
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0x45ff7a }));
      glow.position.set(0, 0.8, 0); g.add(glow);
      g.position.set(p.x, p.y + 40, p.z);
    } else if (e.kind === 'sentry') {
      e.pos = V(p.x, p.y, p.z); e.hp = e.maxHp = 300; e.life = 45; e.yaw = p.yaw; e.pitch = 0; e.seenT = 0; e.cd = 0; e.scanT = 0;
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI * 2 / 3, leg = addBox(g, 0.05, 0.9, 0.05, Math.cos(a) * 0.3, 0.42, Math.sin(a) * 0.3, 0x2a2a2a);
        leg.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
      }
      const head = new THREE.Group(); head.position.y = 0.95; g.add(head); e.head = head;
      addBox(head, 0.36, 0.28, 0.5, 0, 0, 0.02, 0x3b4232);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 8), mat(0x1b1b1b));
      barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.5); head.add(barrel);
      addBox(head, 0.12, 0.12, 0.08, 0.12, 0.12, 0.2, 0x111111);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 4), new THREE.MeshBasicMaterial({ color: e.team === this.g.myTeam || this.g.mode !== 'mp' ? 0x45ff7a : 0xff3322 }));
      lamp.position.set(-0.12, 0.16, -0.2); head.add(lamp);
      g.position.copy(e.pos);
    } else if (e.kind === 'drone') {
      e.pos = V(p.x, p.y, p.z); e.hp = e.maxHp = 220; e.life = 40; e.yaw = 0; e.cd = 1; e.burst = 0; e.vel = V(); e.netPos = e.pos.clone();
      addBox(g, 0.5, 0.16, 0.5, 0, 0, 0, 0x2f3428);
      e.rotors = [];
      for (const [x, z] of [[0.42, 0.42], [-0.42, 0.42], [0.42, -0.42], [-0.42, -0.42]]) {
        addBox(g, 0.42, 0.04, 0.05, x / 2, 0, z / 2, 0x222222).rotation.y = Math.atan2(x, z);
        const r = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.01, 12), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.45 }));
        r.position.set(x, 0.05, z); g.add(r); e.rotors.push(r);
      }
      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 6), mat(0x111111));
      gun.rotation.x = Math.PI / 2; gun.position.set(0, -0.12, -0.2); g.add(gun);
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), new THREE.MeshBasicMaterial({ color: e.team === this.g.myTeam || this.g.mode !== 'mp' ? 0x45ff7a : 0xff3322 }));
      light.position.set(0, -0.09, 0.22); g.add(light);
      g.position.copy(e.pos);
    } else if (e.kind === 'gunship' || e.kind === 'airstrike') {
      const big = e.kind === 'gunship';
      const s = big ? 2.2 : 1.2;
      addBox(g, 0.9 * s, 0.8 * s, 6 * s, 0, 0, 0, big ? 0x5b5f55 : 0x6a7078);
      addBox(g, 9 * s, 0.12 * s, 1.4 * s, 0, 0.1 * s, 0.4 * s, big ? 0x4e5249 : 0x5c6168);
      addBox(g, 3 * s, 0.1 * s, 0.8 * s, 0, 0.3 * s, 2.6 * s, big ? 0x4e5249 : 0x5c6168);
      addBox(g, 0.1 * s, 1.2 * s, 0.9 * s, 0, 0.8 * s, 2.6 * s, big ? 0x4e5249 : 0x5c6168);
      if (big) { for (const x of [-2.4, -1.2, 1.2, 2.4]) addBox(g, 0.4 * s, 0.4 * s, 1.1 * s, x * s, -0.1 * s, -0.2 * s, 0x3a3d36); e.life = 30; e.fireCd = 0; e.hp = e.maxHp = 800; }
      else { e.life = 7; e.bombs = []; }
      if (!big) {
        e.dir = V(p.dx, 0, p.dz); e.P = V(p.x, p.alt, p.z);
        g.lookAt(V(p.dx, 0, p.dz).multiplyScalar(-1));   // nose (-z) along the flight direction
        e.flyby = false;
        for (const b of p.bombs) {
          const m = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.7, 8), mat(0x3a3f2e));
          m.rotation.x = Math.PI / 2; m.visible = false; g.parent.add(m);
          e.bombs.push({ x: b[0], y: b[1], z: b[2], t: b[3], mesh: m, boomed: false });
        }
      }
      this.placeFlyer(e, 0);
    } else if (e.kind === 'mortar') {
      e.life = Math.max(...p.pts.map((q) => q[3])) + 1;
      e.shells = p.pts.map(([x, y, z, t]) => {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.5, 8), mat(0x2f3326));
        m.visible = false; g.add(m);
        return { pos: V(x, y, z), t, mesh: m, whizzed: false, boomed: false };
      });
    }
  }

  // gunship orbit / airstrike pass at time-since-start s
  placeFlyer(e, s) {
    const p = e.params, g = e.group;
    if (e.kind === 'gunship') {
      const a = p.phase + s * (Math.PI * 2 / 30);
      e.pos = V(p.cx + Math.cos(a) * p.r, p.alt, p.cz + Math.sin(a) * p.r);
      g.position.copy(e.pos);
      g.rotation.set(0, Math.PI - a, 0);        // nose along the orbit (anticlockwise)
      g.rotateZ(0.35);                          // banked into the turn
    } else {
      e.pos = e.P.clone().addScaledVector(e.dir, (s - 2.5) * 110);
      g.position.copy(e.pos);
    }
  }

  // ---------------------------------------------------------------- per frame (always, alive or not)
  update(dt) {
    const g = this.g;
    // (the HUD shows `hint` early in the next frame: targeting / gunship text is set in handleInput, the supply-drop
    // prompt by the crate below, so clear it here, before the crates)
    this.blockUse = false;
    if (!this.targeting && !this.controlling) this.hint = '';
    if (this.cans.length) this.tickCans(dt);
    if (this.rain.length) this.tickRain(dt);
    if (this.moab) this.tickMoab(dt);
    for (const e of [...this.ents.values()]) {
      const s = g.time - e.t0;
      if (s > e.life + 0.5 || (e.local && s > e.life)) { this.end(e); continue; }
      this[`tick_${e.kind}`]?.(e, dt, s);
    }
    // White Phosphorus smoke: pull the fog right in, then let it drift back out over the last few seconds
    const scene = g.scene;
    if (scene.fog) {
      if (!this.baseFog || this.baseFogFor !== g.mapMeta) { this.baseFog = { near: scene.fog.near, far: scene.fog.far, color: scene.fog.color.clone() }; this.baseFogFor = g.mapMeta; }
      const left = (this.wpUntil || 0) - g.time;
      const k = left > 0 ? Math.min(1, left / 4, (30 - left) / 1.5) : 0;
      const bf = this.baseFog;
      scene.fog.near = bf.near + (1.5 - bf.near) * k;
      scene.fog.far = bf.far + (24 - bf.far) * k;
      scene.fog.color.copy(bf.color).lerp(new THREE.Color(0xe4e4df), k);
      if (scene.background?.isColor) { this.baseSky ||= scene.background.clone(); scene.background.copy(this.baseSky).lerp(new THREE.Color(0xdcdcd6), k); }
    }
    // minimap: jammer beats recon
    const jammed = g.time < this.jamUntil;
    document.getElementById('minimap-wrap')?.classList.toggle('jammed', jammed);
    this.renderHud();
  }

  tick_crate(e, dt, s) {
    const g = this.g;
    const k = Math.min(1, s / e.landT);
    e.group.position.set(e.pos.x, e.pos.y + 40 * (1 - k), e.pos.z);
    e.chute.visible = k < 1;
    if (k < 1 || !e.local) return;
    if (e.bot) { this.openCrate(e, this.ownerOf(e.bot)); return; }
    // yours: hold G next to it
    const pl = g.player;
    this.blockUse = false;
    if (!pl.alive || pl.pos.distanceTo(e.pos) > 2.3) { e.hold = 0; return; }
    this.blockUse = true;
    if (this.g.keys.has('KeyG')) { e.hold = (e.hold || 0) + dt; if (e.hold > 0.6) this.openCrate(e, this.me()); }
    else e.hold = 0;
    this.hint = `Hold G to open the Supply Drop${e.hold ? ' ' + '▮'.repeat(Math.ceil(e.hold / 0.6 * 5)) : ''}`;
  }

  openCrate(e, owner) {
    const g = this.g;
    const pool = STREAK_IDS.filter((id) => id !== 'supply');
    const prize = pool[Math.floor(Math.random() * pool.length)];
    if (owner.bot) this.use(owner, prize);
    else {
      g.weapons.refill(); g.hud.setWeapon(g.weapons.slot, g.weapons);
      g.nades = g.fullNades(); g.updateNadeHud();
      owner.inv.push(prize);
      g.hud.toast('SUPPLY DROP', `Ammo and grenades refilled · ${STREAKS[prize].name} ready (press 4)`, 2.4);
      g.audio.click('mag');
    }
    this.blockUse = false;
    this.end(e);
  }

  tick_mortar(e, dt, s) {
    for (const sh of e.shells) {
      const until = sh.t - s;
      if (until <= 1.0 && until > 0) {
        sh.mesh.visible = true;
        sh.mesh.position.set(sh.pos.x, sh.pos.y + 50 * until, sh.pos.z);
        if (!sh.whizzed && until < 0.6) { sh.whizzed = true; this.g.audio.whiz(sh.pos.clone().add(V(0, 8, 0))); }
      }
      if (until <= 0 && !sh.boomed) {
        sh.boomed = true; sh.mesh.visible = false;
        this.blast(e, sh.pos, 6, 135, 1.8, 'ks_mortar');
      }
    }
  }

  tick_airstrike(e, dt, s) {
    this.placeFlyer(e, s);
    if (!e.flyby && s > 1.6) { e.flyby = true; this.g.audio.gunshot({ type: 'rocket', pitch: 0.35, boom: 1.8 }, e.P.clone()); }
    for (const b of e.bombs) {
      const fall = b.t - s;                              // 0.9 s from release to impact
      if (fall <= 0.9 && fall > 0) {
        b.mesh.visible = true;
        const k = 1 - fall / 0.9;
        b.mesh.position.set(b.x - e.dir.x * 110 * 0.9 * (1 - k) * 0.15, e.P.y + (b.y - e.P.y) * k * k, b.z - e.dir.z * 110 * 0.9 * (1 - k) * 0.15);
      }
      if (fall <= 0 && !b.boomed) {
        b.boomed = true; b.mesh.visible = false;
        this.blast(e, V(b.x, b.y, b.z), 7.5, 160, 2.5, 'ks_air');
      }
    }
    if (s > 7) for (const b of e.bombs) { if (b.mesh.parent) b.mesh.parent.remove(b.mesh); }
  }

  tick_sentry(e, dt, s) {
    const g = this.g;
    if (e.local) {
      e.scanT -= dt;
      if (e.scanT <= 0) { e.scanT = 0.2; e.target = this.pickTarget(e, e.pos.clone().add(V(0, 0.97, 0)), 45, true); }
      const muzzle = e.pos.clone().add(V(0, 0.97, 0));
      if (e.target && (!e.target.alive && e.target.alive !== undefined)) e.target = null;
      if (e.target) {
        const aim = e.target.center().clone().sub(muzzle);
        const wantYaw = Math.atan2(-aim.x, -aim.z), wantPitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
        let dy = wantYaw - e.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
        e.yaw += Math.sign(dy) * Math.min(Math.abs(dy), dt * 3.2);
        e.pitch += (wantPitch - e.pitch) * Math.min(1, dt * 6);
        e.seenT += dt;
        e.cd -= dt;
        if (Math.abs(dy) < 5 * D2R && e.seenT > 0.5 && e.cd <= 0) { e.cd = 1 / 7; this.fire(e, muzzle, e.target.center(), 1.3, 16, 'ks_sentry'); }
      } else { e.seenT = 0; e.yaw += dt * 0.5; }
      e.sendT -= dt;
      if (e.sendT <= 0) { e.sendT = 0.1; this.sendU(e, { yaw: +e.yaw.toFixed(3), pi: +e.pitch.toFixed(3) }); }
    }
    e.head.rotation.set(e.pitch, e.yaw, 0, 'YXZ');
  }

  tick_drone(e, dt, s) {
    const g = this.g;
    for (const r of e.rotors) r.rotation.y += dt * 40;
    if (e.local) {
      e.scanT = (e.scanT ?? 0) - dt;
      if (e.scanT <= 0) { e.scanT = 0.3; e.target = this.pickTarget(e, e.pos, 1e9, false); }
      const t = e.target;
      let want = e.pos.clone();
      if (t) {
        const tp = t.pos.clone(), away = e.pos.clone().sub(tp); away.y = 0;
        if (away.lengthSq() < 0.01) away.set(1, 0, 0);
        away.normalize().multiplyScalar(14);
        want = tp.add(away);
      }
      want.y = this.groundY(want.x, want.z, want.y + 30) + 11;
      const step = want.sub(e.pos);
      const d = step.length();
      if (d > 0.05) e.pos.addScaledVector(step.normalize(), Math.min(d, 8 * dt));
      if (t) {
        const aim = t.center().clone().sub(e.pos);
        e.yaw = Math.atan2(-aim.x, -aim.z);
        e.cd -= dt;
        const seen = aim.length() < 50 && g.world.lineOfSight(e.pos.clone().add(V(0, -0.2, 0)), t.center());
        if (seen && e.cd <= 0) { e.burst = 4; e.cd = 1.2; }
        if (e.burst > 0 && seen) {
          e.burstT = (e.burstT ?? 0) - dt;
          if (e.burstT <= 0) { e.burstT = 0.1; e.burst--; this.fire(e, e.pos.clone().add(V(0, -0.15, 0)), t.center(), 1.8, 15, 'ks_drone'); }
        }
      }
      e.sendT -= dt;
      if (e.sendT <= 0) { e.sendT = 0.1; this.sendU(e, { p: e.pos.toArray().map((v) => +v.toFixed(2)), yaw: +e.yaw.toFixed(3) }); }
    } else e.pos.lerp(e.netPos, Math.min(1, dt * 8));
    e.group.position.copy(e.pos);
    e.group.rotation.y = e.yaw;
  }

  tick_gunship(e, dt, s) {
    this.placeFlyer(e, s);
    const g = this.g;
    if (!e.local || this.controlling?.ent === e) return;
    // a bot's gunship (or yours if you died): fire at enemies it can see
    e.fireCd -= dt;
    if (e.fireCd > 0) return;
    e.fireCd = 0.8;
    const t = this.pickTarget(e, e.pos, 160, true);
    if (!t) return;
    const p = t.pos.clone().add(V((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 4));
    p.y = this.groundY(p.x, p.z, p.y + 3);
    this.cannon(e, p);
  }

  cannon(e, p) {
    const g = this.g;
    g.effects.tracer(e.pos.clone().add(V(0, -1, 0)), p, 0.1);
    g.audio.gunshot({ type: 'magnum', pitch: 0.45, boom: 1.6 }, e.pos);
    this.blast(e, p, 4.5, 110, 1.2, 'ks_gunship');
    if (e.local && g.mode === 'mp') g.net?.send({ t: 'ksfx', id: e.id, p: p.toArray().map((v) => +v.toFixed(2)), ...(e.bot ? { bot: e.bot } : {}) });
  }

  // nearest enemy (optionally only ones in sight from `from`) within range
  pickTarget(e, from, range, needSight) {
    let best = null, bd = range;
    for (const t of this.enemiesOf(e.team)) {
      const d = t.pos.distanceTo(from);
      if (d >= bd) continue;
      if (needSight && !this.g.world.lineOfSight(from, t.center())) continue;
      bd = d; best = t;
    }
    return best;
  }

  // ---------------------------------------------------------------- damage
  // enemies of `team` that this client can hurt: other players and bots, you (if a bot on this client owns the
  // streak), and the dummies in the range
  enemiesOf(team) {
    const g = this.g, out = [];
    if (g.mode === 'range') { for (const d of g.dummies) if (d.alive) out.push(d); return out; }
    const p = g.player;
    if (p.alive && g.myTeam !== team) out.push({ id: g.myId, alive: true, pos: p.pos, center: () => p.pos.clone().add(V(0, 1.0, 0)), head: () => p.eyePos(), hitboxes: () => p.hitboxes() });
    for (const r of g.remotes.values()) if (r.alive && r.team !== team) out.push(r);
    return out;
  }

  hurt(e, target, dmg, w, head) {
    const g = this.g;
    if (dmg <= 0) return;
    if (target.kind === 'dummy') { g.applyBulletDamage(target, dmg, head, w, target.center()); return; }
    if (g.mode !== 'mp') return;
    g.net?.send({ t: 'hit', target: target.id, dmg: Math.round(dmg), head: !!head, w, ...(e.bot ? { bot: e.bot } : {}) });
    if (!e.bot) { g.hud.hitmarker(head ? 'head' : 'hit'); g.audio.hitmarker(head ? 'head' : 'hit'); }
  }

  // explosion: everyone sees it; the owner's client kills the enemies in range. Killstreak explosions are lethal
  // anywhere inside the radius (Heavy Armor doesn't help; the server lets these through); cover still blocks them.
  blast(e, pos, radius, dmg, inner, w) {
    const g = this.g;
    g.effects.explosion(pos, radius);
    g.audio.explosion(pos, radius / 6);
    const dist = g.player.eyePos().distanceTo(pos);
    g.shake = Math.max(g.shake, Math.max(0, 1 - dist / (radius * 4)) * 0.6);
    if (g.mode === 'mp') g.killcamRec.boom(pos, radius);
    if (!e.local) return;
    const reach = g.blastProbe(pos);                        // straight, or round a corner
    for (const t of this.enemiesOf(e.team)) {
      let best = Infinity;
      for (const q of [t.center(), t.head ? t.head() : t.center()]) best = Math.min(best, reach(q));
      if (best > radius) continue;
      this.hurt(e, t, LETHAL, w, false);
    }
  }

  // one bullet from a turret / drone at a point, with spread
  fire(e, from, at, spreadDeg, dmg, w) {
    const g = this.g;
    const dir = spread(at.clone().sub(from).normalize(), spreadDeg);
    const wh = g.world.raycast(from, dir, 120);
    let maxT = wh ? wh.t : 120, hit = null, part = null;
    for (const t of this.enemiesOf(e.team)) for (const hb of t.hitboxes()) {
      const tt = rayAABB(from, dir, hb.min, hb.max, maxT);
      if (tt >= 0 && tt < maxT) { maxT = tt; hit = t; part = hb.part; }
    }
    const end = from.clone().addScaledVector(dir, maxT);
    if (hit) this.hurt(e, hit, dmg * (part === 'head' ? 1.4 : part === 'legs' ? 0.85 : 1), w, part === 'head');
    this.shotFx(from, end);
    if (g.mode === 'mp') g.net?.send({ t: 'shot', w, ks: 1, o: from.toArray().map((v) => +v.toFixed(2)), e: [end.toArray().map((v) => +v.toFixed(2))], ...(e.bot ? { bot: e.bot } : {}) });
  }

  shotFx(from, end) {
    const g = this.g;
    g.effects.tracer(from, end, 0.05);
    g.effects.muzzle(from, 0.7);
    g.audio.gunshot({ type: 'rifle', pitch: 1.2, boom: 0.8 }, from);
  }

  sendU(e, data) {
    if (this.g.mode === 'mp') this.g.net?.send({ t: 'ksu', id: e.id, ...data, ...(e.bot ? { bot: e.bot } : {}) });
  }

  // enemy sentries / drones as things your guns and grenades can hit (see Game.hittableTargets)
  targets() {
    const g = this.g, out = [];
    for (const e of this.ents.values()) {
      if (!e.maxHp || e.done || (g.mode === 'mp' && e.team === g.myTeam)) continue;
      if (g.mode !== 'mp') continue;
      const c = e.kind === 'sentry' ? e.pos.clone().add(V(0, 0.75, 0)) : e.pos.clone();
      // half-sizes of the box you can hit (the gunship's covers its fuselage and the inner wings as it banks)
      const [hx, hy] = e.kind === 'sentry' ? [0.4, 0.75] : e.kind === 'gunship' ? [6, 1.6] : [0.55, 0.25];
      out.push({
        kind: 'ks', ent: e, id: e.id, team: e.team, alive: true, pos: e.pos,
        center: () => c, head: () => c,
        hitboxes: () => [{ part: 'body', min: V(c.x - hx, c.y - hy, c.z - hx), max: V(c.x + hx, c.y + hy, c.z + hx) }],
      });
    }
    return out;
  }

  // someone shot a sentry / drone
  damageEntity(e, dmg) {
    if (e.done) return;
    if (e.local) { e.hp -= dmg; if (e.hp <= 0) this.end(e, true); }
    else this.g.net?.send({ t: 'kshit', id: e.id, dmg: Math.round(dmg) });
  }

  // ---------------------------------------------------------------- network
  onNet(m) {
    const g = this.g;
    switch (m.t) {
      case 'ks': {
        if (m.k === 'recon') return this.applyRecon(m.team);
        if (m.k === 'jammer') return this.applyJam(m.team);
        if (m.k === 'armor') return;                     // the server tracks armor; snapshots show it
        if (m.k === 'wp') return this.applyWP(m.team, m.p?.spots || [], false);
        if (m.k === 'ninebangs') return this.applyNineBangs(m.team, (m.p?.spots || []).slice(0, 39), false);
        if (m.k === 'moab') return this.applyMoab(m.team, false);
        if (m.k === 'ninenades') return this.applyNineNades(m.team, (m.p?.spots || []).slice(0, 39), m.p?.seed | 0, false);
        if (!this.ents.has(m.id) && m.p) this.make(m.k, { id: m.id, owner: m.from, team: m.team, bot: null, local: false, params: m.p });
        return;
      }
      case 'ksu': {
        const e = this.ents.get(m.id);
        if (!e || e.local) return;
        if (m.yaw !== undefined) e.yaw = m.yaw;
        if (m.pi !== undefined) e.pitch = m.pi;
        if (m.p) e.netPos.set(...m.p);
        return;
      }
      case 'ksfx': {
        const e = this.ents.get(m.id);
        if (e) this.cannon(e, V(...m.p));
        return;
      }
      case 'kshit': {
        const e = this.ents.get(m.id);
        if (e?.local) this.damageEntity(e, +m.dmg || 0);
        return;
      }
      case 'ksend': {
        const e = this.ents.get(m.id);
        if (e) this.end(e, !!m.x, true);
        return;
      }
    }
  }

  // ---------------------------------------------------------------- gunship control (yours)
  startControl(e) {
    this.controlling = { ent: e, yaw: Math.atan2(-(e.params.cx - e.pos.x), -(e.params.cz - e.pos.z)), pitch: -0.9, cd: 0 };
    document.body.classList.add('ks-gunship');
  }
  stopControl() {
    this.controlling = null;
    document.body.classList.remove('ks-gunship');
    this.g.weapons.holder.visible = true;
  }

  // your mouse aims the cannon; everything else is held still while you're up there
  steer(input, dt) {
    const c = this.controlling, g = this.g;
    const sens = 0.0015 * (g.settings.sens || 1) * 0.6;
    c.yaw -= input.lookDX * sens; c.pitch = THREE.MathUtils.clamp(c.pitch - input.lookDY * sens, -1.5, -0.2);
    c.cd -= dt;
    if (input.fireDown && c.cd <= 0) {
      c.cd = 0.55;
      const cam = this.camPos(), dir = V(-Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch));
      const hit = g.world.raycast(cam, dir, 400);
      if (hit) this.cannon(c.ent, hit.point.clone());
    }
    const left = Math.max(0, c.ent.life - (g.time - c.ent.t0));
    this.hint = `GUNSHIP · ${left.toFixed(0)} s · hull ${Math.max(0, Math.ceil(c.ent.hp / c.ent.maxHp * 100))}% · click to fire the cannon`;
    for (const k of ['fwd', 'right']) input[k] = 0;
    for (const k of ['sprint', 'sprintTapped', 'jump', 'jumpPressed', 'crouchPressed', 'pronePressed', 'fireDown', 'firePressed', 'adsDown', 'adsPressed', 'reloadPressed', 'meleePressed', 'tacPressed', 'lethPressed', 'tacHeld', 'lethHeld', 'useHeld']) input[k] = false;
    input.lookDX = 0; input.lookDY = 0; input.slot = -1; input.wheel = 0;
  }

  camPos() { return this.controlling.ent.pos.clone().add(V(0, -2.5, 0)); }

  // called just before rendering: put the camera in the gunship
  applyCamera() {
    if (!this.controlling) return false;
    const g = this.g, c = this.controlling;
    g.camera.position.copy(this.camPos());
    g.camera.rotation.set(c.pitch, c.yaw, 0);
    g.camera.fov = g.baseVFov() / 2.2; g.camera.updateProjectionMatrix();
    g.weapons.holder.visible = false;
    return true;
  }

  // ---------------------------------------------------------------- HUD
  buildHud() {
    const el = document.createElement('div');
    el.id = 'ks-panel';
    document.getElementById('hud')?.appendChild(el);
    this.el = el;
    const gs = document.createElement('div');
    gs.id = 'ks-gs'; gs.innerHTML = '<i></i>';
    document.body.appendChild(gs);
    const ar = document.createElement('div');
    ar.id = 'ks-armor'; ar.innerHTML = '<span>ARMOR</span><div><i></i></div>';
    document.getElementById('hud')?.appendChild(ar);
    this.armorEl = ar;
  }

  renderHud() {
    if (!this.el) return;
    if (this.g.zmode) { if (this.hudKey !== 'z') { this.hudKey = 'z'; this.el.innerHTML = ''; } return; }
    const o = this.owners?.get('me');
    const picks = this.g.loadout?.ks || DEFAULT_STREAKS;
    const streak = o?.streak || 0, inv = o?.inv || [];
    const sp = this.g.loadout?.sp?.on ? this.g.loadout.sp : null;
    const key = `${streak}|${inv.join(',')}|${picks.join(',')}|${sp ? 'sp' + sp.perks.join(',') : ''}|${this.targeting?.id || ''}|${Math.ceil(this.armor)}`;
    if (key === this.hudKey) return;
    this.hudKey = key;
    let h = `<div class="ks-streak">STREAK <b>${streak}</b></div>`;
    if (sp) {
      sp.perks.forEach((id, i) => { h += `<div class="ks-row${streak >= SPEC_KILLS[i] ? ' got' : ''}"><em>${SPEC_KILLS[i]}</em>${escapeHtml(PERKS[id]?.name || id)}</div>`; });
      h += `<div class="ks-row${streak >= SPEC_ALL ? ' got' : ''}"><em>${SPEC_ALL}</em>All perks</div>`;
    }
    for (const id of sp ? [] : picks) {
      const s = STREAKS[id], ready = inv.includes(id);
      h += `<div class="ks-row${ready ? ' ready' : ''}${streak >= s.kills ? ' got' : ''}"><em>${s.kills}</em>${escapeHtml(s.name)}${ready ? ' <kbd>4</kbd>' : ''}</div>`;
    }
    const extra = inv.filter((id) => !picks.includes(id));
    for (const id of extra) h += `<div class="ks-row ready"><em>+</em>${escapeHtml(streakDef(id).name)} <kbd>4</kbd></div>`;
    this.el.innerHTML = h;
    this.armorEl.classList.toggle('on', this.armor > 0);
    this.armorEl.querySelector('i').style.width = `${Math.max(0, this.armor / 250 * 100)}%`;
  }

  setArmor(v) { this.armor = Math.max(0, v); if (this.armor <= 0) this.g.player.armorSlow = false; this.renderHud(); }
}
