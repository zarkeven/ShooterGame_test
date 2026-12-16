// Zombies mode: points are the currency. You start with a pistol (game.js effectiveLoadout) and spend points at
//   - wall guns: a chalk outline of the gun on a wall with its name and price; buying the gun you already carry
//     buys a full load of its ammo for half the price
//   - the mystery box: BOX_COST for a random gun (any but the developer gun, the knife or one the host turned off);
//     it spins for SPIN s over the box, then you have TAKE s to take it before the box keeps it
// Hold G at one (the hint says what and how much). The server spends the points ('zbuy', server.js) and answers;
// the gun is given here. Your points come in the snapshot (your Score) and show bottom left, with a "+10" per hit.
// Zombie maps place them (meta.zbuys: [{w, x, y, z, ry}] at the outline's centre on a wall facing ry; meta.zbox:
// [x, y, z, ry] on top of the box's collision box). Any other map (Endless) gets a box and four gun boards next to
// the survivors' spawns, drawn only (no collision).
import * as THREE from './three.js';
import { WEAPONS } from './weapons.js';
import { gunDef } from './attachments.js';
import { buildGun, makeSign } from './models.js';

export const BOX_COST = 950;
const COST = { pistol: 500, shotgun: 750, smg: 1000, rifle: 1200, marksman: 1400, sniper: 1500, lmg: 1700, launcher: 2500 };
export const gunCost = (id) => COST[WEAPONS[id]?.cat] ?? 1500;
export const ammoCost = (id) => Math.round(gunCost(id) / 20) * 10;
const REACH = 1.4;          // m from where you stand to use one
const HOLD = 0.35;          // s holding G
const SPIN = 2.4, TAKE = 8;
const BOARD_GUNS = ['talon', 'ranchhand', 'ar4', 'deluge'];
const chalk = new THREE.LineBasicMaterial({ color: 0xf2ead2, transparent: true, opacity: 0.9 });
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// a gun drawn as chalk lines, flat on the XY plane (muzzle towards +x), about `len` m long
function chalkGun(id) {
  const gun = buildGun(gunDef(id));
  gun.updateMatrixWorld(true);
  const out = new THREE.Group();
  gun.traverse((m) => {
    if (!m.isMesh || !m.visible) return;
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 25), chalk);
    l.matrixAutoUpdate = false; l.matrix.copy(m.matrixWorld);
    out.add(l);
  });
  const g = new THREE.Group();
  out.rotation.y = -Math.PI / 2;       // gun forward (-z) -> +x
  out.scale.set(0.02, 1, 1);           // flatten its width, which now runs into the wall
  g.add(out);
  return g;
}

export class ZombieShop {
  constructor(game) {
    this.g = game;
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.stations = [];
    this.hold = 0; this.holdOn = null; this.pending = null; this.spin = null; this.nextId = 1;
    this.points = 0; this.shown = null;
    const meta = game.mapMeta || {}, w = game.world;
    if (meta.zbuys?.length || meta.zbox) {
      for (const b of meta.zbuys || []) if (WEAPONS[b.w]) this.addWall(b.w, V(b.x, b.y, b.z), b.ry);
      if (meta.zbox) this.addBox(V(meta.zbox[0], meta.zbox[1], meta.zbox[2]), meta.zbox[3] || 0);
    } else {
      // any other map: next to the survivors' spawns
      const sp = (w.spawns[0].length ? w.spawns[0] : w.spawns.any).slice(0, 5);
      sp.forEach((s, i) => {
        const fwd = V(-Math.sin(s.yaw), 0, -Math.cos(s.yaw)), side = V(-fwd.z, 0, fwd.x);
        const p = s.p.clone().addScaledVector(side, 1.8).addScaledVector(fwd, 0.6);
        p.y = s.p.y - 0.05;
        if (i === 0) this.addBox(p.clone().add(V(0, 0.8, 0)), s.yaw, true);
        else this.addBoard(BOARD_GUNS[(i - 1) % BOARD_GUNS.length], p, s.yaw + Math.PI / 2);
      });
    }
    this.el = document.getElementById('zpoints') || Object.assign(document.createElement('div'), { id: 'zpoints' });
    if (!this.el.parentNode) document.getElementById('hud')?.appendChild(this.el);
    this.el.innerHTML = '<small>POINTS</small><b>0</b><div class="zp-pops"></div>';
    this.el.classList.remove('hidden');
  }

  // A chalk outline on a wall: `at` = the middle of the drawing, ry = the way the wall faces (0 = +z)
  addWall(id, at, ry) {
    const g = new THREE.Group(); g.position.copy(at); g.rotation.y = ry;
    const d = chalkGun(id); d.position.z = 0.03; g.add(d);
    const def = WEAPONS[id];
    const label = makeSign(`${def.name}  ·  ${gunCost(id)}`, 0.16, { color: '#f2ead2', bg: 'rgba(0,0,0,0)', size: 48 });
    label.position.set(0, -0.42, 0.03); g.add(label);
    this.root.add(g);
    const normal = V(Math.sin(ry), 0, Math.cos(ry));
    this.stations.push({ kind: 'wall', w: id, stand: at.clone().addScaledVector(normal, 0.75).setY(at.y - 1.5) });
  }

  // a free-standing board on two posts (maps that weren't made for Zombies), facing ry
  addBoard(id, foot, ry) {
    const g = new THREE.Group(); g.position.copy(foot); g.rotation.y = ry;
    const wood = new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 0.95 });
    const plank = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.95, 0.05), wood); plank.position.y = 1.4; g.add(plank);
    for (const x of [-0.6, 0.6]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.9, 0.08), wood); post.position.set(x, 0.95, -0.05); g.add(post); }
    this.root.add(g);
    g.updateMatrixWorld(true);
    const at = g.localToWorld(V(0, 1.5, 0.03));
    this.addWall(id, at, ry);
  }

  // the mystery box: a dark crate, "?" on its sides, a pale glow over the lid. `top` = the middle of its lid
  addBox(top, ry, solidless = false) {
    const g = new THREE.Group(); g.position.copy(top); g.rotation.y = ry;
    if (solidless) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.8, 0.7), new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 0.9 }));
      crate.position.y = -0.4; g.add(crate);
    }
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.06, 0.74), new THREE.MeshStandardMaterial({ color: 0x2a1e14, roughness: 0.8 }));
    lid.position.y = 0.03; g.add(lid);
    for (const [x, z, r] of [[0, 0.36, 0], [0, -0.36, Math.PI], [0.81, 0, Math.PI / 2], [-0.81, 0, -Math.PI / 2]]) {
      const q = makeSign('?', 0.42, { color: '#9fe7ff', bg: 'rgba(0,0,0,0)', size: 96 });
      q.position.set(x, -0.4, z); q.rotation.y = r; g.add(q);
    }
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.6), new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    glow.position.y = 0.85; g.add(glow);
    const show = new THREE.Group(); show.position.y = 0.45; g.add(show);
    this.root.add(g);
    this.boxGlow = glow; this.boxShow = show;
    const normal = V(Math.sin(ry), 0, Math.cos(ry));
    this.stations.push({ kind: 'box', stand: top.clone().addScaledVector(normal, 0.95).setY(top.y - 0.8) });
  }

  setPoints(v) {
    if (!Number.isFinite(v)) return;
    const d = v - this.points;
    this.points = v;
    this.el.querySelector('b').textContent = v;
    if (this.shown !== null && d > 0) {
      const pop = Object.assign(document.createElement('i'), { textContent: `+${d}` });
      this.el.querySelector('.zp-pops').appendChild(pop);
      setTimeout(() => pop.remove(), 900);
    }
    this.shown = v;
  }

  // a random gun for the box: not the developer gun, the knife, one the host turned off, or one you're carrying
  roll() {
    const g = this.g, have = new Set(g.weapons.slots.map((s) => s.id));
    const pool = Object.keys(WEAPONS).filter((id) => !['dev', 'melee'].includes(WEAPONS[id].cat) && g.gunAllowed(id) && !have.has(id));
    return pool[Math.floor(Math.random() * pool.length)] || 'ar4';
  }

  // the gun goes into your empty second slot; with both full it replaces the one in your hands. Full ammo.
  give(id) {
    const W = this.g.weapons;
    const own = W.slots.findIndex((s, i) => i < 2 && s.id === id);
    if (own >= 0) { this.fill(own); W.requestSlot(own); return; }
    const i = W.slots[1]?.id === 'knife' ? 1 : W.cur < 2 ? W.cur : 0;
    W.replaceSlot(i, id);
    this.fill(i);
    this.g.hud.setWeapon(W.slot, W);
    this.g.audio.click('equip');
  }

  fill(i) {
    const W = this.g.weapons, s = W.slots[i];
    if (!s?.def.mag) return;
    s.mag = s.def.mag; s.reserve = s.def.mag * W.spareMags(s.def);
    this.g.hud.setWeapon(W.slot, W);
  }

  // what you'd get / pay at a station
  offer(st) {
    if (st.kind === 'box') {
      if (this.spin && this.spin.t < SPIN) return { text: 'The box is choosing…' };
      if (this.spin) return { text: `Hold G to take the ${WEAPONS[this.spin.w].name}`, take: true };
      return { text: 'Hold G for a random gun', cost: BOX_COST };
    }
    const own = this.g.weapons.slots.some((s, i) => i < 2 && s.id === st.w);
    return own ? { text: `Hold G for ${WEAPONS[st.w].name} ammo`, cost: ammoCost(st.w), ammo: true } : { text: `Hold G to buy the ${WEAPONS[st.w].name}`, cost: gunCost(st.w) };
  }

  // per frame: returns the hint while you stand at a station (null when you're at none, so dropped guns get G)
  update(dt, input) {
    const g = this.g, pl = g.player;
    if (g.zPoints !== undefined && g.zPoints !== this.points) this.setPoints(g.zPoints);
    // the box: spin the guns over it, then hold the result out until it's taken or the box takes it back
    if (this.spin) {
      const sp = this.spin;
      sp.t += dt;
      if (sp.t < SPIN) {
        sp.swap -= dt;
        if (sp.swap <= 0) { sp.swap = 0.08 + sp.t * 0.06; this.showGun(sp.t > SPIN - 0.35 ? sp.w : this.roll()); }
        this.boxShow.position.y = 0.45 + sp.t / SPIN * 0.35;
      } else if (sp.shown !== sp.w) { this.showGun(sp.w); sp.shown = sp.w; this.g.audio.hitmarker('kill'); }
      if (sp.t > SPIN + TAKE) this.endSpin();
      this.boxShow.rotation.y += dt * (sp.t < SPIN ? 4 : 1);
    }
    if (this.boxGlow) this.boxGlow.material.opacity = 0.14 + Math.sin(g.time * 3) * 0.05 + (this.spin ? 0.15 : 0);
    if (!pl.alive || g.cook || g.phase !== 'playing') { this.hold = 0; return null; }
    let st = null, bd = REACH;
    for (const s of this.stations) {
      const p = s.stand;
      if (Math.abs(pl.pos.y - p.y) > 1.2) continue;
      const d = Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z);
      if (d < bd) { bd = d; st = s; }
    }
    if (!st) { this.hold = 0; return null; }
    const o = this.offer(st);
    if (this.pending) return 'Buying…';
    const short = o.cost && this.points < o.cost;
    if (input.useHeld && (o.cost || o.take) && !short) {
      if (this.holdOn !== st) { this.hold = 0; this.holdOn = st; }
      this.hold += dt;
      if (this.hold >= HOLD) { this.hold = 0; this.use(st, o); return ''; }
    } else this.hold = 0;
    const bar = this.hold > 0 ? ` ${'▮'.repeat(Math.ceil(this.hold / HOLD * 5))}` : '';
    return o.cost ? `${o.text} · ${o.cost} points${short ? ' · not enough points' : ''}${bar}` : `${o.text}${bar}`;
  }

  use(st, o) {
    if (o.take) { const w = this.spin.w; this.endSpin(); this.give(w); return; }
    const w = st.kind === 'box' ? this.roll() : st.w;
    this.pending = { id: this.nextId++, st, w, kind: st.kind === 'box' ? 'box' : o.ammo ? 'ammo' : 'wall' };
    this.g.net?.send({ t: 'zbuy', id: this.pending.id, kind: this.pending.kind, w, cost: o.cost });
  }

  // the server's answer to a zbuy
  onReply(m) {
    const p = this.pending;
    if (!p || m.id !== p.id) return;
    this.pending = null;
    if (Number.isFinite(m.points)) { this.g.zPoints = m.points; this.setPoints(m.points); }
    if (!m.ok) { this.g.hud.toast('', 'Not enough points', 1.2); return; }
    if (p.kind === 'box') { this.spin = { w: p.w, t: 0, swap: 0, shown: null }; this.g.audio.click('pin'); }
    else if (p.kind === 'ammo') { this.fill(this.g.weapons.slots.findIndex((s) => s.id === p.w)); this.g.audio.click('mag'); }
    else this.give(p.w);
  }

  showGun(id) {
    const s = this.boxShow;
    while (s.children.length) s.remove(s.children[0]);
    const gun = buildGun(gunDef(id));
    gun.rotation.y = Math.PI / 2; gun.scale.setScalar(1.1);
    s.add(gun);
  }

  endSpin() {
    this.spin = null;
    if (this.boxShow) { while (this.boxShow.children.length) this.boxShow.remove(this.boxShow.children[0]); this.boxShow.position.y = 0.45; }
  }

  reset() { this.endSpin(); this.pending = null; this.hold = 0; }

  dispose() {
    this.g.scene.remove(this.root);
    this.el.classList.add('hidden');
  }
}
