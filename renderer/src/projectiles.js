// Thrown grenades and launcher rounds. The owner's simulation is authoritative for the explosion;
// remote copies are visual until the owner's 'boom' message arrives.
import * as THREE from './three.js';
import { buildGrenade, mat } from './models.js';
import { GRENADES } from './weapons.js';

let nextLocalId = 1;

export class Projectiles {
  constructor(game) {
    this.g = game;
    this.list = [];
  }

  clear() {
    for (const p of this.list) this.g.scene.remove(p.mesh);
    this.list = [];
  }

  // kind: 'grenade' | 'rocket' | 'gl'
  spawn({ kind, type, pos, vel, owner, local, id, fuse, ownerTeam }) {
    let mesh;
    const def = kind === 'grenade' ? GRENADES[type] : null;
    if (kind === 'grenade') mesh = buildGrenade(def);
    else if (kind === 'rocket') {
      mesh = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8), mat(0x4b5a3a));
      body.rotation.x = Math.PI / 2; mesh.add(body);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.g.effects.fireTex, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.position.z = 0.3; glow.scale.setScalar(0.5); mesh.add(glow);
    } else {
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), mat(0xc8a24a));
    }
    mesh.position.copy(pos);
    this.g.scene.add(mesh);
    const p = {
      kind, type, def, mesh, pos: pos.clone(), vel: vel.clone(), owner, local, ownerTeam,
      id: id ?? `${owner}:${nextLocalId++}`,
      fuse: fuse ?? (def ? def.fuse : 8), life: 0, stuck: null, travelled: 0, done: false,
      trail: 0, decoyT: 0, decoyNext: 0.2,
    };
    this.list.push(p);
    return p;
  }

  removeById(id) {
    const i = this.list.findIndex((p) => p.id === id);
    if (i >= 0) { this.g.scene.remove(this.list[i].mesh); this.list.splice(i, 1); }
  }

  update(dt) {
    const world = this.g.world;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life += dt;
      if (p.kind === 'grenade' && p.def.effect === 'decoy' && p.decoyActive) { this.updateDecoy(p, dt); continue; }
      if (p.banging && this.updateBangs(p, dt)) { this.list.splice(i, 1); continue; }
      if (p.kind === 'grenade' && p.def.effect === 'smoke' && p.smoking) {
        p.smokeT -= dt; if (p.smokeT <= 0) { this.g.scene.remove(p.mesh); this.list.splice(i, 1); }
        continue;
      }
      if (p.claymore && p.local) {
        if (p.claymore.armT > 0) p.claymore.armT -= dt;
        else if (this.g.claymoreTripped(p)) { this.detonate(p, i); if (p.done) { this.g.scene.remove(p.mesh); this.list.splice(i, 1); } continue; }
      }
      if (p.stuck) {
        if (p.stuck.target) {
          const c = p.stuck.target.center();
          p.pos.copy(c).add(p.stuck.offset);
        }
      } else {
        const grav = p.kind === 'rocket' ? 2.5 : 9.8;
        p.vel.y -= grav * dt;
        if (p.kind === 'grenade') p.vel.multiplyScalar(1 - 0.05 * dt);
        const step = p.vel.clone().multiplyScalar(dt);
        const len = step.length();
        if (len > 0) {
          const dir = step.clone().divideScalar(len);
          const hit = world.raycast(p.pos, dir, len + 0.04);
          const tgt = (p.kind !== 'grenade' || p.def.sticky || p.def.impact) ? this.g.traceTargets(p.pos, dir, len + 0.05, p.local ? null : undefined, p.owner, p.bot) : null;
          if (tgt && (!hit || tgt.t < hit.t) && p.life > 0.05) {
            this.onImpact(p, tgt.point, new THREE.Vector3(0, 1, 0), tgt.target);
          } else if (hit) {
            this.onImpact(p, hit.point, hit.normal, null);
          } else {
            p.pos.add(step);
            p.travelled += len;
          }
        }
      }
      if (p.done) { this.g.scene.remove(p.mesh); this.list.splice(i, 1); continue; }
      p.mesh.position.copy(p.pos);
      if (p.kind === 'rocket') {
        p.mesh.lookAt(p.pos.clone().sub(p.vel));
        p.trail -= dt;
        if (p.trail <= 0) { p.trail = 0.02; this.g.effects.items.push(this.smokePuff(p.pos)); }
      } else if (p.kind === 'grenade' && !p.stuck) {
        p.mesh.rotation.x += dt * 8; p.mesh.rotation.z += dt * 5;
      }
      // fuse
      if (p.kind === 'grenade') {
        p.fuse -= dt;
        if (p.fuse <= 0) this.detonate(p, i);
      } else if (p.life > 8) this.detonate(p, i);
    }
  }

  smokePuff(pos) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.g.effects.smokeTex, color: 0xb0aaa0, transparent: true, opacity: 0.6, depthWrite: false }));
    s.position.copy(pos); s.scale.setScalar(0.35);
    this.g.scene.add(s);
    return { obj: s, life: 0.9, max: 0.9, kind: 'puff', grow: 2.5 };
  }

  onImpact(p, point, normal, target) {
    if (p.kind === 'grenade') {
      if (p.def.sticky) {
        p.pos.copy(point).addScaledVector(normal, 0.03);
        p.vel.set(0, 0, 0);
        p.stuck = target ? { target, offset: point.clone().sub(target.center()) } : { target: null };
        this.g.audio.click('shell');
        if (target && p.local) this.g.hud.toast('STUCK!', '', 1.2);
        return;
      }
      if (p.def.impact) { p.pos.copy(point).addScaledVector(normal, 0.05); this.detonate(p, this.list.indexOf(p)); return; }
      // bounce
      p.pos.copy(point).addScaledVector(normal, 0.04);
      const vn = normal.clone().multiplyScalar(p.vel.dot(normal));
      const vt = p.vel.clone().sub(vn);
      p.vel.copy(vt.multiplyScalar(0.6)).sub(vn.multiplyScalar(p.def.bounce ?? 0.35));
      if (p.vel.length() > 1.5) this.g.audio.impact(p.pos);
      if (normal.y > 0.7 && p.vel.length() < 0.6) { p.vel.set(0, 0, 0); p.stuck = { target: null, rest: true }; }
      return;
    }
    p.pos.copy(point).addScaledVector(normal, 0.05);
    if (p.kind === 'gl' && p.travelled < (p.armDist ?? 8)) {
      // unarmed 40mm: thud, direct impact damage only
      if (target && p.local) this.g.applyDirect(target, p.direct ?? 70, p.weapon, p.bot);
      this.g.audio.impact(p.pos);
      p.done = true;
      if (p.local) this.g.net?.send({ t: 'boom', id: p.id, kind: 'dud', pos: p.pos.toArray(), ...(p.bot ? { bot: p.bot.id } : {}) });
      return;
    }
    if (target && p.local) this.g.applyDirect(target, p.directDmg ?? 0, p.weapon, p.bot);
    this.detonate(p, this.list.indexOf(p));
  }

  detonate(p) {
    if (p.done) return;
    if (!p.local) { p.fuse = 99; if (p.life > 12) p.done = true; return; } // wait for owner's boom
    p.done = true;
    const kind = p.kind === 'grenade' ? p.type : (p.kind === 'rocket' ? 'rocket' : 'gl');
    const data = { kind, pos: p.pos.clone().add(new THREE.Vector3(0, p.claymore ? 0.25 : 0, 0)), owner: p.owner, weapon: p.weapon || p.type, def: p.def, radius: p.radius, damage: p.damage, inner: p.inner, bot: p.bot, yaw: p.claymore?.yaw };
    this.g.explode(data, true);
    this.g.net?.send({ t: 'boom', id: p.id, kind, pos: p.pos.toArray(), w: data.weapon, ...(p.bot ? { bot: p.bot.id } : {}) });
    if (p.kind === 'grenade' && p.def.bangs > 1) {
      // multi-bang: the first bang just went off; keep the canister and go off again every `interval` seconds
      p.done = false; p.banging = true; p.bangsLeft = p.def.bangs - 1; p.bangT = p.def.interval; p.bangN = 1; p.fuse = 999;
    }
    if (p.kind === 'grenade' && (p.def.effect === 'smoke' || p.def.effect === 'decoy')) {
      // keep the canister on the ground
      p.done = false;
      if (p.def.effect === 'smoke') { p.smoking = true; p.smokeT = 18; }
      else { p.decoyActive = true; p.decoyT = 10; }
      p.fuse = 999;
    }
  }

  // Owner's copy of a multi-bang: the next bang when its timer runs out. Returns true once the last one has gone off
  // (the caller removes it). Other players' copies just wait for the owner's 'boom' messages.
  updateBangs(p, dt) {
    if (!p.local) return false;
    p.bangT -= dt;
    if (p.bangT > 0) return false;
    p.bangsLeft--; p.bangN++; p.bangT = p.def.interval;
    const last = p.bangsLeft <= 0;
    const data = { kind: p.type, pos: p.pos.clone(), owner: p.owner, weapon: p.type, def: p.def, bot: p.bot };
    this.g.explode(data, true);
    this.g.net?.send({ t: 'boom', id: p.id, kind: p.type, pos: p.pos.toArray(), w: p.type, n: p.bangN, last: last ? 1 : 0, ...(p.bot ? { bot: p.bot.id } : {}) });
    if (last) this.g.scene.remove(p.mesh);
    return last;
  }

  updateDecoy(p, dt) {
    p.decoyT -= dt;
    p.decoyNext -= dt;
    if (p.decoyNext <= 0) {
      const burst = 1 + Math.floor(Math.random() * 5);
      for (let k = 0; k < burst; k++) setTimeout(() => this.g.audio.gunshot({ type: 'rifle', pitch: 1, boom: 0.9 }, p.pos), k * 85);
      if (p.ownerTeam !== undefined && p.ownerTeam !== this.g.myTeam) this.g.hud.ping(p.pos.x, p.pos.z, 1.2);
      p.decoyNext = 0.6 + Math.random() * 1.6;
    }
    if (p.decoyT <= 0) {
      this.g.scene.remove(p.mesh);
      const i = this.list.indexOf(p); if (i >= 0) this.list.splice(i, 1);
    }
  }
}
