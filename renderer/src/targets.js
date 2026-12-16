// Hittable characters: firing-range dummies and networked remote players.
import { Reload3P } from './reload3p.js';
import { gunDef, decodeAtt } from './attachments.js';
import { makeFlames, animateFlames } from './fire.js';
import * as THREE from './three.js';
import { buildSoldier, buildGun, poseSoldierArms } from './models.js';
import { playerHitboxes } from './player.js';
import { buildZombie, animateZombie } from './zombiemodel.js';
import { WEAPONS } from './weapons.js';

const TEAM_COLORS = [0x2f6fb8, 0xb8552f];

function labelCanvas() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true }));
  spr.scale.set(1.4, 0.525, 1);
  return { c, ctx: c.getContext('2d'), tex, spr };
}

// ------------------------------------------------------------------------ Dummy
export class Dummy {
  constructor(scene, spec, id) {
    this.kind = 'dummy';
    this.id = 'd' + id;
    this.team = 1;
    this.spec = spec;
    this.home = new THREE.Vector3(spec.x, spec.y ?? 0, spec.z);
    this.pos = this.home.clone();
    this.yaw = spec.yaw ?? Math.PI; // face the firing line by default
    this.stance = spec.stance ?? 'stand';
    this.hp = 100; this.alive = true;
    this.t = Math.random() * 10;
    this.lastHit = -99; this.deadTimer = 0;
    this.firstHitTime = 0; this.shotsTaken = 0; this.ttk = null; this.shotsToKill = null; this.lastDmg = 0;
    this.status = ''; this.statusTime = 0;
    this.model = buildSoldier(0, { dummy: true });
    this.model.position.copy(this.pos);
    this.model.rotation.y = this.yaw;
    scene.add(this.model);
    this.scene = scene;
    if (this.stance === 'crouch') this.applyCrouch();
    const gun = buildGun(WEAPONS.ar4); gun.scale.setScalar(0.95);
    this.model.userData.gunMount.add(gun);
    poseSoldierArms(this.model, WEAPONS.ar4, 0.95, gun);
    this.label = labelCanvas();
    this.label.spr.position.set(0, 2.35, 0);
    this.model.add(this.label.spr);
    this.drawLabel();
    this.fall = 0;
  }

  applyCrouch() {
    const u = this.model.userData;
    u.legs.scale.y = 0.58; u.torso.position.y = 0.5;
  }

  hitboxes() { return this.alive ? playerHitboxes(this.pos, this.stance, this.yaw) : []; }
  center() { return new THREE.Vector3(this.pos.x, this.pos.y + (this.stance === 'crouch' ? 0.8 : 1.2), this.pos.z); }
  head() { return new THREE.Vector3(this.pos.x, this.pos.y + (this.stance === 'crouch' ? 1.28 : 1.65), this.pos.z); }

  // Called by the local shooter. Returns {killed}.
  damage(dmg, part, now) {
    if (!this.alive) return { killed: false };
    if (now - this.lastHit > 3 || this.hp >= 100) { this.firstHitTime = now; this.shotsTaken = 0; }
    this.shotsTaken++;
    this.hp -= dmg; this.lastHit = now; this.lastDmg = dmg;
    let killed = false;
    if (this.hp <= 0) {
      this.hp = 0; this.alive = false; killed = true; this.deadTimer = 2.5;
      this.ttk = now - this.firstHitTime; this.shotsToKill = this.shotsTaken;
    }
    this.drawLabel(part);
    return { killed };
  }

  setStatus(text, time) { this.status = text; this.statusTime = time; this.drawLabel(); }

  drawLabel(part) {
    const { ctx, c, tex } = this.label;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = '#333'; ctx.fillRect(14, 12, 228, 14);
    ctx.fillStyle = this.hp > 60 ? '#7fd36b' : this.hp > 30 ? '#e6c341' : '#e5533d';
    ctx.fillRect(14, 12, 228 * Math.max(0, this.hp) / 100, 14);
    ctx.font = 'bold 22px Segoe UI'; ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
    const top = this.status ? this.status : (this.spec.label || 'Dummy');
    ctx.fillText(top, 14, 52);
    ctx.font = '18px Segoe UI'; ctx.fillStyle = '#ddd';
    if (this.shotsToKill) ctx.fillText(`Last kill: ${this.shotsToKill} hit${this.shotsToKill > 1 ? 's' : ''} · ${(this.ttk * 1000).toFixed(0)} ms`, 14, 80);
    else if (this.lastDmg) ctx.fillText(`Last hit: ${Math.round(this.lastDmg)}${part === 'head' ? ' (head)' : ''}`, 14, 80);
    tex.needsUpdate = true;
  }

  update(dt, now) {
    this.t += dt;
    if (this.statusTime > 0) { this.statusTime -= dt; if (this.statusTime <= 0) { this.status = ''; this.drawLabel(); } }
    if (!this.alive) {
      this.deadTimer -= dt;
      this.fall = Math.min(1, this.fall + dt * 4);
      this.model.userData.body.rotation.x = -this.fall * Math.PI / 2 * 0.95;
      if (this.deadTimer <= 0) {
        this.alive = true; this.hp = 100; this.fall = 0;
        this.model.userData.body.rotation.x = 0;
        this.model.visible = true;                // (hidden while its ragdoll lies there, see game.js applyBulletDamage)
        this.drawLabel();
      }
      return;
    }
    if (this.spec.move) {
      const m = this.spec.move;
      const off = Math.sin(this.t * m.speed / m.range) * m.range;
      this.pos.copy(this.home);
      this.pos[m.axis] += off;
      const u = this.model.userData;
      const sw = Math.sin(this.t * 9) * 0.5;
      u.legL.rotation.x = sw; u.legR.rotation.x = -sw;
    }
    this.model.position.copy(this.pos);
    // regen like a player
    if (this.hp < 100 && now - this.lastHit > 3) { this.hp = Math.min(100, this.hp + 60 * dt); this.drawLabel(); }
  }

  dispose() { this.scene.remove(this.model); }
}

// ------------------------------------------------------------------------ Remote player
export class RemotePlayer {
  constructor(scene, id, name, team) {
    this.kind = 'remote';
    this.id = id; this.name = name; this.team = team;
    this.scene = scene;
    this.buffer = [];
    this.pos = new THREE.Vector3(); this.yaw = 0; this.pitch = 0; this.stance = 'stand';
    this.alive = false; this.weapon = '';
    this.fall = 0;
    this.lastFire = -99;
    this.ragdolls = null;      // a Ragdolls (ragdoll.js) to fall into on death; without one the model just tips over
    this.deathHit = null;      // the killing hit's push ({dir, power, up, head, blast}), set by game.js from the kill message
    this.vel = new THREE.Vector3();
    this.rag = null;
    this.buildModel();
    this.walk = 0;
  }

  buildModel() {
    if (this.model) this.scene.remove(this.model);
    // Zombies mode: the horde (snapshot b = 2) gets the zombie model, no gun (zombiemodel.js)
    this.model = this.zombie ? buildZombie(this.id) : buildSoldier(TEAM_COLORS[this.team] ?? 0x888888);
    this.scene.add(this.model);
    this.tag = labelCanvas();
    this.tag.spr.position.set(0, 2.25, 0);
    this.tag.spr.scale.set(1.6, 0.6, 1);
    this.tag.spr.material.depthTest = false;
    this.model.add(this.tag.spr);
    this.drawTag();
    this.gun = null; this.weapon = '';
    this.model.visible = false;
  }

  setTeam(team, localTeam) {
    if (team !== this.team) { this.team = team; this.buildModel(); }
    this.tag.spr.visible = team === localTeam;
  }

  drawTag() {
    const { ctx, c, tex } = this.tag;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.font = 'bold 30px Segoe UI'; ctx.textAlign = 'center';
    ctx.fillStyle = '#000'; ctx.fillText(this.name, 129, 52);
    ctx.fillStyle = '#7fc4ff'; ctx.fillText(this.name, 128, 50);
    tex.needsUpdate = true;
  }

  setWeapon(id, at = '') {
    if (this.zombie) return;
    if (id === this.weapon && at === this.at) return;
    this.weapon = id; this.at = at;
    const mount = this.model.userData.gunMount;
    if (this.gun) mount.remove(this.gun);
    this.gun = null;
    const def = this.def = gunDef(id, decodeAtt(id, at));
    if (def) { this.gun = buildGun(def); mount.add(this.gun); }
    poseSoldierArms(this.model, def, 1, this.gun);           // hands onto this gun's grip and handguard
    this.r3 = new Reload3P(this.model, this.gun, def);       // reload animation for this gun (rl / rd in snapshots)
  }

  push(s, now) {
    if ((s.b === 2) !== !!this.zombie) { this.zombie = s.b === 2; this.buildModel(); }
    this.buffer.push({ t: now, p: new THREE.Vector3(s.p[0], s.p[1], s.p[2]), yaw: s.y, pitch: s.pi, stance: s.s, alive: s.al });
    if (this.buffer.length > 30) this.buffer.shift();
    if (s.n !== this.name) { this.name = s.n; this.drawTag(); }
    this.setWeapon(s.w, s.at || '');
    this.sprint = s.sp;
    this.ads = s.a;
    this.rl = s.rl | 0; this.rd = +s.rd || 0;   // reloading: 1 tactical, 2 empty, 3 shell by shell; rd = its length
    this.protected = !!s.pt;                  // spawn protection (a faint blue shell, see update)
    this.burning = !!s.bn;                    // on fire (flames, see update)
    if (!!s.ar !== !!this.armored) {          // Heavy Armor: a bulkier silhouette
      this.armored = !!s.ar;
      this.model.userData.body.scale.set(this.armored ? 1.18 : 1, this.armored ? 1.04 : 1, this.armored ? 1.18 : 1);
    }
  }

  update(dt, now) {
    const renderT = now - 0.1;
    const b = this.buffer;
    if (b.length === 0) return;
    let a = b[0], c = b[b.length - 1];
    for (let i = 0; i < b.length - 1; i++) {
      if (b[i].t <= renderT && b[i + 1].t >= renderT) { a = b[i]; c = b[i + 1]; break; }
    }
    const span = c.t - a.t;
    const k = span > 0 ? Math.min(1, Math.max(0, (renderT - a.t) / span)) : 1;
    const prev = this.pos.clone();
    this.pos.lerpVectors(a.p, c.p, k);
    let dy = c.yaw - a.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw = a.yaw + dy * k;
    this.pitch = a.pitch + (c.pitch - a.pitch) * k;
    const stances = ['stand', 'crouch', 'slide', 'prone', 'mantle'];
    this.stance = stances[c.stance] || 'stand';
    const wasAlive = this.alive;
    this.alive = !!c.alive;
    if (this.alive && !wasAlive) { this.fall = 0; this.rag = null; this.model.userData.body.rotation.x = 0; this.buffer = [b[b.length - 1]]; this.pos.copy(c.p); }
    if (!this.alive && wasAlive && this.ragdolls && this.model.visible) {
      // swap the model for a ragdoll, posed as it was, moving as it was, pushed by the killing hit
      this.rag = this.ragdolls.spawn(this.model, this.vel, this.deathHit);
      this.deathHit = null;
    }
    if (this.alive && dt > 0) this.vel.lerp(this.pos.clone().sub(prev).divideScalar(dt), Math.min(1, dt * 12));

    const m = this.model, u = m.userData;
    m.visible = this.alive || (!this.rag && this.fall < 1.5);
    if (this.protected && !this.shell) {
      this.shell = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.95, 18, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x7fc4ff, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
      this.shell.position.y = 0.97; m.add(this.shell);
    }
    if (this.shell) this.shell.visible = !!this.protected && this.alive;
    if (this.burning && !this.flames) { this.flames = makeFlames(6); this.flames.position.y = 0.1; m.add(this.flames); }
    if (this.flames) { this.flames.visible = !!this.burning && this.alive; if (this.flames.visible) animateFlames(this.flames, now); }
    m.position.copy(this.pos);
    m.rotation.y = this.yaw;
    if (!this.alive) {
      this.fall += dt * 3;
      u.body.rotation.x = Math.min(1, this.fall) * Math.PI / 2 * 0.95;
      return;
    }
    // stance pose
    const st = this.stance;
    const crouch = st === 'crouch' || st === 'slide' || st === 'mantle';
    u.legs.scale.y = st === 'prone' ? 0.3 : crouch ? 0.58 : 1;
    u.torso.position.y = st === 'prone' ? 0.15 : crouch ? 0.5 : 0.86;
    u.body.rotation.x = st === 'prone' ? -Math.PI / 2 * 0.85 : 0;
    u.body.position.y = st === 'prone' ? 0.25 : 0;
    u.head.rotation.x = this.pitch * 0.5;
    // (prone: the body is tipped forward, so the arms tip back up to hold the gun level in front of the head)
    u.arms.rotation.x = (this.sprint ? -0.6 : this.pitch * 0.9) + (st === 'prone' ? Math.PI / 2 * 0.85 : 0);
    u.arms.rotation.z = 0;
    if (this.r3) { this.r3.update(dt, this.rl, this.rd); this.r3.tilt(u.arms); }
    if (this.zombie) {
      // a swipe starts when ads (mid-swipe) turns on; it plays out in full even if the next snapshot is quick
      if (this.ads && this.swingAt == null) this.swingAt = now;
      const sw = this.swingAt == null ? -1 : now - this.swingAt;
      if (sw > 0.65 && !this.ads) this.swingAt = null;
      animateZombie(m, now, sw > 0.65 ? -1 : sw, !!this.sprint);
    }
    // walk cycle
    const speed = prev.distanceTo(this.pos) / Math.max(dt, 1e-3);
    this.walk += speed * dt * 2.4;
    const sw = Math.min(1, speed / 4) * Math.sin(this.walk) * 0.6;
    u.legL.rotation.x = sw; u.legR.rotation.x = -sw;
  }

  hitboxes() {
    if (!this.alive) return [];
    const st = this.stance === 'mantle' ? 'crouch' : this.stance;
    return playerHitboxes(this.pos, st, this.yaw);
  }
  // aim points matching the hitboxes (prone: the body lies along the facing, head ~0.9 m ahead of the feet)
  center() {
    if (this.stance === 'prone') return this.alongFacing(0.4, 0.25);
    return new THREE.Vector3(this.pos.x, this.pos.y + (this.stance === 'stand' ? 1.2 : 0.8), this.pos.z);
  }
  head() {
    if (this.stance === 'prone') return this.alongFacing(0.9, 0.47);
    return new THREE.Vector3(this.pos.x, this.pos.y + (this.stance === 'stand' ? 1.65 : 1.28), this.pos.z);
  }
  alongFacing(d, y) { return new THREE.Vector3(this.pos.x - Math.sin(this.yaw) * d, this.pos.y + y, this.pos.z - Math.cos(this.yaw) * d); }
  muzzlePos() {
    const f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const r = new THREE.Vector3(-f.z, 0, f.x);
    const h = this.stance === 'stand' ? 1.45 : this.stance === 'prone' ? 0.35 : 0.95;
    return this.pos.clone().addScaledVector(f, 0.75).addScaledVector(r, 0.12).add(new THREE.Vector3(0, h, 0));
  }

  dispose() { this.scene.remove(this.model); }
}

export { TEAM_COLORS };
