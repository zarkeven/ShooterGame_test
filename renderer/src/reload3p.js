// Third-person reloads: what other players see when someone (or a bot) reloads. A short version of the first-person
// clips (reloadanim.js): the support hand pulls the magazine, takes it to the belt pouch, brings a new one back and
// seats it, then charges the gun on an empty reload. Shotguns feed shells one by one, break actions open, belt-feds
// lift the cover, rockets go in the muzzle. The gun tilts a little while it happens.
// Driven by the snapshot fields rl (1 tactical, 2 empty, 3 shell by shell) and rd (its length, or one shell's).
// Everything is in the soldier's `arms` space, which carries the gun, so the points are worked out once per gun.
import * as THREE from './three.js';
import { reachLeft } from './models.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const smooth = (u) => u * u * (3 - 2 * u);

export class Reload3P {
  constructor(soldier, gun, def) {
    const u = soldier.userData;
    this.soldier = soldier; this.arm = u.leftArm; this.gun = gun; this.def = def;
    this.info = gun?.userData.info || {};
    this.ok = !!(this.arm && gun && def && def.mag && def.cat !== 'melee');
    this.t = 0; this.rl = 0; this.w = 0; this.idle = true;
    if (!this.ok) return;
    const info = this.info, arms = u.arms;
    arms.updateWorldMatrix(true, true);
    const toArms = (v, from = gun) => arms.worldToLocal(from.localToWorld(v.clone()));
    const A = this.arm;
    this.type = def.perShell ? 'shells'
      : info.breakBarrels ? 'break'
      : def.model?.body === 'revolver' ? 'revolver'
      : def.model?.body === 'rpg' ? 'rocket'
      : !info.mag ? 'none'
      : def.cat === 'lmg' && def.mag >= 100 ? 'belt' : 'mag';
    const P = this.pts = { home: A.home.clone(), pouch: V(-0.2, -0.5, -0.02) };
    if (info.mag) {
      const mag = info.mag;
      this.magHome = mag.position.clone();
      const b = new THREE.Box3().setFromObject(mag), c = b.getCenter(V());
      // the box is in world space: take its bottom-centre (or the rocket's back end) into arms space
      const inv = arms.matrixWorld.clone().invert();
      const pt = (x, y, z) => V(x, y, z).applyMatrix4(inv);
      if (this.type === 'rocket') {
        P.grab = toArms(V(0, 0, info.muzzleZ ?? -0.5));
      } else {
        const lo = pt(c.x, b.min.y, c.z), mid = pt(c.x, c.y, c.z);
        P.grab = lo.y < mid.y ? lo : mid;
      }
      // hand-space → mag-parent-space offset scale (the gun's scale on the mount)
      this.magScale = A.scale || 1;
    }
    const grab = P.grab || P.home.clone().add(V(0, -0.02, 0.12));
    P.below = grab.clone().add(V(0, -0.14, 0.05));
    P.near = grab.clone().add(V(0, -0.06, 0.01));
    P.charge = grab.clone().add(V(-0.05, 0.15, 0.04)); P.charge2 = P.charge.clone().add(V(0, 0, 0.07));
    P.cover = grab.clone().add(V(-0.01, 0.16, 0.03));
    P.port = P.home.clone().add(V(0, -0.02, 0.15));
    if (info.chamber) P.chamber = toArms(info.chamber.at, info.chamber.parent);
    else P.chamber = P.home.clone().add(V(0, 0.04, 0.2));
    this.cur = P.home.clone();
    this.open = 0;
  }

  // keyframes [fraction, point, mag mode, open] for one play of the reload
  keys(empty) {
    const P = this.pts;
    switch (this.type) {
      case 'shells':   // one shell: pouch, into the port (loops while rl = 3)
        return [[0, P.port, 'gun'], [0.45, P.pouch, 'gun'], [0.85, P.port, 'gun'], [1, P.port, 'gun']];
      case 'break':
        return [[0, P.home, 'gun', 0], [0.12, P.home, 'gun', 1], [0.4, P.pouch, 'gun', 1], [0.72, P.chamber, 'gun', 1], [0.85, P.home, 'gun', 1], [0.93, P.home, 'gun', 0], [1, P.home, 'gun', 0]];
      case 'rocket':
        return [[0, P.home, 'gun'], [0.08, P.home, 'none'], [0.35, P.pouch, 'none'], [0.5, P.pouch, 'hand'], [0.75, P.grab, 'hand'], [0.82, P.grab, 'gun'], [1, P.home, 'gun']];
      case 'revolver':
        return [[0, P.home, 'gun'], [0.15, P.grab, 'gun'], [0.4, P.pouch, 'gun'], [0.65, P.grab, 'gun'], [0.8, P.grab, 'gun'], [1, P.home, 'gun']];
      case 'belt':
        return [[0, P.home, 'gun', 0], [0.1, P.cover, 'gun', 1], [0.2, P.grab, 'gun', 1], [0.26, P.below, 'hand', 1], [0.38, P.pouch, 'none', 1],
          [0.5, P.pouch, 'hand', 1], [0.62, P.near, 'hand', 1], [0.68, P.grab, 'gun', 1], [0.8, P.cover, 'gun', 1], [0.88, P.cover, 'gun', 0],
          ...(empty ? [[0.93, P.charge, 'gun', 0], [0.96, P.charge2, 'gun', 0]] : []), [1, P.home, 'gun', 0]];
      case 'none': return [[0, P.home, 'gun'], [1, P.home, 'gun']];
      default: {       // detachable magazine (rifles, SMGs, pistols, marksman rifles)
        const k = [[0, P.home, 'gun'], [0.12, P.grab, 'gun'], [0.26, P.below, 'hand'], [0.4, P.pouch, 'hand'], [0.44, P.pouch, 'none'],
          [0.52, P.pouch, 'hand'], [0.66, P.near, 'hand'], [0.74, P.grab, 'hand'], [0.78, P.grab, 'gun']];
        if (empty) k.push([0.86, P.charge, 'gun'], [0.91, P.charge2, 'gun']);
        k.push([1, P.home, 'gun']);
        return k;
      }
    }
  }

  // rl / rd from the snapshot; called every frame from RemotePlayer.update
  update(dt, rl, rd) {
    if (!this.ok) return;
    if (rl && rl !== this.rl) { this.t = 0; this.keysNow = this.keys(rl === 2); }
    this.rl = rl;
    if (!rl && this.idle) return;
    this.idle = false;
    this.t += dt;
    const P = this.pts, info = this.info;
    let target = P.home, mag = 'gun', open = 0;
    if (rl) {
      const len = Math.max(0.2, rd || 2);
      let u = this.t / len;
      u = this.type === 'shells' ? u % 1 : Math.min(1, u);
      const k = this.keysNow;
      let i = 0;
      while (i < k.length - 2 && u > k[i + 1][0]) i++;
      const a = k[i], b = k[i + 1], f = smooth(Math.min(1, Math.max(0, (u - a[0]) / Math.max(1e-3, b[0] - a[0]))));
      target = a[1].clone().lerp(b[1], f);
      mag = f < 0.5 ? a[2] : b[2];
      const oa = a[3] ?? 0, ob = b[3] ?? oa; open = oa + (ob - oa) * f;
    }
    // ease the hand (also blends in and out of the reload) and the tilt
    const ke = 1 - Math.exp(-dt * 18);
    this.cur.lerp(target, ke);
    this.w += ((rl ? 1 : 0) - this.w) * (1 - Math.exp(-dt * 10));
    this.open += (open - this.open) * (1 - Math.exp(-dt * 14));
    reachLeft(this.soldier, this.cur);
    // magazine: on the gun, in the hand, or (at the pouch) gone
    if (info.mag && this.type !== 'revolver' && this.type !== 'shells' && this.type !== 'break') {
      const m = info.mag;
      m.visible = mag !== 'none';
      m.position.copy(this.magHome);
      if (mag === 'hand') m.position.addScaledVector(this.cur.clone().sub(P.grab), 1 / this.magScale);
    }
    if (info.breakBarrels) info.breakBarrels.rotation.x = -this.open * 0.6;
    if (info.cover) info.cover.rotation.x = -this.open * 1.25;
    // finished: everything back where it belongs
    if (!rl && this.w < 0.02 && this.cur.distanceToSquared(P.home) < 1e-6) {
      this.idle = true; this.w = 0; this.open = 0;
      reachLeft(this.soldier, null);
      if (info.mag) { info.mag.visible = true; info.mag.position.copy(this.magHome); }
      if (info.breakBarrels) info.breakBarrels.rotation.x = 0;
      if (info.cover) info.cover.rotation.x = 0;
    }
  }

  // extra tilt of the arms group (added after the aim pitch): muzzle a little up, rolled to show the gun's side
  tilt(arms) {
    if (!this.ok || this.w <= 0) return;
    arms.rotation.x += 0.22 * this.w;
    arms.rotation.z += 0.3 * this.w;
  }
}
