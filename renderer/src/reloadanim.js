// First-person reload animations. The left hand really does the work: it pulls the magazine out (or lets it drop
// free), fetches a new one from below the screen, seats it, and on an empty gun works the bolt / charging handle /
// slide. Shotguns get a shell pushed into the loading port per shell, the double barrel and the M79 break open and
// eject, the revolver swings its cylinder out for a speedloader, and the RPG gets a new warhead pushed in the front.
//
// Each reload is a clip: a list of short segments (hand target, what the magazine is doing, gun cant, jolts) played
// over the reload's real duration. Motions are short and snappy (cubic ease-out, a jolt when a magazine seats); extra
// time goes into the moment the hand is out of view. Each kind has several variants, picked at random and never the
// same one twice in a row. Ammo is given when the new magazine seats (clip.giveAt), so timing stays honest.
//
// Everything is in the gun model's space: the left arm group (buildArms → userData.left) is moved so that its hand
// spot (userData.leftSpot) lands on the target; the magazine (info.mag) and a cloned spare are moved with it.
import * as THREE from './three.js';
import { underside } from './models.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q_ID = new THREE.Quaternion();
const qz = (a) => new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), a);
const EASE = {
  out: (t) => 1 - (1 - t) ** 3,              // fast then settle: most moves
  in: (t) => t * t * t,                      // accelerate into a seat
  io: (t) => t * t * (3 - 2 * t),
  lin: (t) => t,
};
const pick = (list, last) => {
  if (list.length < 2) return 0;
  let i;
  do i = Math.floor(Math.random() * list.length); while (i === last);
  return i;
};

// how the gun turns while being reloaded (multiplied by the clip's `roll` 0..1)
const COVER_OPEN = 1.25;   // how far a belt-fed feed cover swings up (radians)
const CANT = {
  mag: { rz: -0.5, rx: 0.32, ry: 0.22, x: -0.11, y: 0.11, z: -0.1 },
  belt: { rz: -0.3, rx: 0.1, ry: 0.32, x: -0.05, y: 0.05, z: -0.14 },
  bullpup: { rz: -0.4, rx: 0.2, ry: 0.85, x: -0.13, y: 0.13, z: -0.12 },
  pistol: { rz: -0.32, rx: 0.12, ry: 0.12, x: -0.05, y: 0.06, z: -0.03 },
  revolver: { rz: -0.25, rx: 0.42, ry: 0.18, x: -0.06, y: 0.11, z: -0.05 },
  shells: { rz: -0.55, rx: 0.22, ry: 0.2, x: -0.1, y: 0.1, z: -0.08 },
  break: { rz: 0.25, rx: -0.12, ry: 0.75, x: -0.05, y: 0.03, z: -0.18 },
  rocket: { rz: 0.1, rx: -0.12, ry: 0.15, x: -0.04, y: 0.02, z: 0.02 },
};
// short impulses when something seats / snaps (0.13 s bumps)
const JOLT = {
  slap: { y: 0.012, rx: 0.045, z: 0 },
  bolt: { y: 0.004, rx: 0.02, z: 0.016 },
  close: { y: 0.01, rx: -0.05, z: 0.006 },
  small: { y: 0.004, rx: 0.015, z: 0 },
};
// how the empty gun is made ready, per family (first = most common)
const CHARGE = {
  ar: ['thumb'], aug: ['side', 'side'], ak: ['rackR'], pk: ['rackR'], m60: ['rackR'], saw: ['rackR'],
  amr: ['rackR', 'slap'], mp7: ['pull', 'slap'], mp9: ['pull'], mp5: ['hk'], ump: ['hk'], vector: ['slap', 'side'],
  p90: ['side'], bolt: ['bolt'],
};

// ---------------------------------------------------------------- props (shells, rounds, speedloader)
const pmat = {};
const M = (c, metal = 0.3, rough = 0.5) => (pmat[c] ||= new THREE.MeshStandardMaterial({ color: c, metalness: metal, roughness: rough }));
const cylZ = (r, len, color, z = 0, x = 0, y = 0, metal, rough) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), M(color, metal, rough));
  m.rotation.x = Math.PI / 2; m.position.set(x, y, z); return m;
};
function shellProp(x = 0) {                       // 12-gauge shell lying along Z, brass at the back (+Z)
  const g = new THREE.Group();
  g.add(cylZ(0.0095, 0.05, 0xa8261c, -0.004, x, 0, 0, 0.6), cylZ(0.0099, 0.014, 0xc9a24a, 0.026, x, 0, 0.8, 0.3));
  return g;
}
function grenadeRound() {                         // 40 mm round
  const g = new THREE.Group();
  g.add(cylZ(0.0195, 0.035, 0xb89a4a, 0.012, 0, 0, 0.8, 0.3), cylZ(0.0185, 0.028, 0x6d7466, -0.02, 0, 0, 0.2, 0.6));
  return g;
}
function cylinderRing(withTips, knob) {         // six rounds round a 11.5 mm ring (speedloader or ejected brass)
  const g = new THREE.Group();
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3 + Math.PI / 6, x = Math.sin(a) * 0.0115, y = Math.cos(a) * 0.0115;
    g.add(cylZ(0.0042, 0.03, 0xc9a24a, 0, x, y, 0.85, 0.3));
    if (withTips) g.add(cylZ(0.0038, 0.008, 0x8a6a4a, -0.018, x, y, 0.4, 0.5));
  }
  if (knob) { g.add(cylZ(0.016, 0.006, 0x1a1a1a, 0.018), cylZ(0.006, 0.02, 0x1a1a1a, 0.03)); }
  return g;
}

// ---------------------------------------------------------------- left-hand poses
// The left hand (buildArms → userData.leftHand) is 11 boxes in a fixed order: palm, finger + tip ×4 (index first),
// thumb, heel. A pose is a transform per box plus the wrist, in the hand group's space, whose origin is the clip's hand
// point. 'home' is the hand as built (cupping the handguard, or round the right hand on a pistol); 'mag' holds the
// magazine (worked out per gun from the magazine's real cross-section); 'press' is 'mag' with the thumb stretched up
// onto an AR's bolt catch. Segments name a pose; the hand blends to it over the move.
const Y_AXIS = V(0, 1, 0);
const part = (x, y, z, w, h, d, q = Q_ID) => ({ p: V(x, y, z), q: q.clone(), s: V(w, h, d) });
function boxAlong(a, b, w, d) {                    // a box whose length (its Y) runs from a to b
  const dir = b.clone().sub(a), len = dir.length();
  return { p: a.clone().add(b).multiplyScalar(0.5), q: new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir.normalize()), s: V(w, len, d) };
}
// Gripping a rifle magazine like a pistol grip: palm on its left face, fingers round the front with the tips on the
// right face, thumb up along the left face (or out to `thumbTip`), heel at the back. Frame: origin on the magazine's
// axis at the middle of the grip, Y up the magazine; hw = half its width, d = its depth.
const THUMB_BASE = (hw) => V(-hw - 0.011, 0.034, 0.012);
function magGrip(hw, d, thumbTip = null) {
  const fz = -d / 2, bz = d / 2, sx = -hw - 0.012;
  const parts = [part(sx, 0, 0.006, 0.022, 0.075, Math.min(0.072, d + 0.012))];
  const len = 2 * hw + 0.02;
  for (let i = 0; i < 4; i++) {
    const y = 0.027 - i * 0.019;
    parts.push(part(-hw - 0.02 + len / 2, y, fz - 0.0095, len, 0.016, 0.018));            // across the front
    parts.push(part(hw + 0.0075, y, fz + 0.004, 0.015, i === 3 ? 0.014 : 0.016, 0.026));   // tip round onto the right face
  }
  parts.push(boxAlong(THUMB_BASE(hw), thumbTip || V(sx + 0.003, 0.062, fz + 0.008), 0.018, 0.019));   // laid diagonally forward along the left face
  parts.push(part(sx + 0.001, -0.03, bz + 0.004, 0.026, 0.036, 0.04));                     // heel
  return { parts, wrist: V(sx, -0.045, bz + 0.022) };
}
// A pistol magazine is mostly inside the grip, so it's held by the base: palm flat under the base plate (0.018 above
// the hand point), fingers curled up round its front, thumb along the left. Origin = the hand point.
function baseHold() {
  const parts = [part(0, 0.006, 0.012, 0.05, 0.02, 0.056)];
  for (let i = 0; i < 4; i++) {
    const x = -0.017 + i * 0.0145, len = i === 3 ? 0.014 : 0.018;
    parts.push(part(x, 0.008, -0.016 - len / 2 + 0.003, 0.014, 0.016, len));             // forward off the palm
    parts.push(part(x, 0.021, -0.034, 0.013, 0.024, 0.013));                               // tip curled up the front
  }
  parts.push(part(-0.03, 0.02, 0.0, 0.016, 0.016, 0.045, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.15, 0))));
  parts.push(part(0.002, -0.002, 0.045, 0.044, 0.028, 0.036));                             // heel
  return { parts, wrist: V(-0.004, -0.014, 0.062) };
}
// a grip-frame pose moved into hand space: rotated by R, frame origin at G, hand point at H (all gun space)
function placePose(pose, R, G, H) {
  const off = G.clone().sub(H);
  return {
    parts: pose.parts.map((o) => ({ p: o.p.clone().applyQuaternion(R).add(off), q: R.clone().multiply(o.q), s: o.s.clone() })),
    wrist: pose.wrist.clone().applyQuaternion(R).add(off),
  };
}
const clonePose = (P) => ({ parts: P.parts.map((o) => ({ p: o.p.clone(), q: o.q.clone(), s: o.s.clone() })), wrist: P.wrist.clone() });
// first ray hit on `obj` from `from` along `dir` (gun space in and out)
const _rc = new THREE.Raycaster();
function hitAlong(obj, model, from, dir) {
  const o = model.localToWorld(from.clone()), d = model.localToWorld(from.clone().add(dir)).sub(o).normalize();
  _rc.set(o, d); _rc.far = 2;
  const h = _rc.intersectObject(obj, true).find((x) => x.object.isMesh);
  return h ? model.worldToLocal(h.point.clone()) : null;
}
// the magazine's cross-section at height y: centre, half-width, depth
function magSection(mag, model, c, y) {
  const f = hitAlong(mag, model, V(c.x, y, c.z - 0.5), V(0, 0, 1)), b = hitAlong(mag, model, V(c.x, y, c.z + 0.5), V(0, 0, -1));
  if (!f || !b) return null;
  const zm = (f.z + b.z) / 2;
  const l = hitAlong(mag, model, V(c.x - 0.5, y, zm), V(1, 0, 0)), r = hitAlong(mag, model, V(c.x + 0.5, y, zm), V(-1, 0, 0));
  if (!l || !r) return null;
  return { c: V((l.x + r.x) / 2, y, zm), hw: (r.x - l.x) / 2, d: b.z - f.z };
}
function setLimb(m, a, b) {                         // move a models.js limb() box so it runs from a to b
  const d = b.clone().sub(a), len = d.length(), t = m.userData.t;
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(V(0, 0, 1), d.normalize());
  m.scale.z = len + t * 0.4;
}

// ---------------------------------------------------------------- rig: everything a gun's reloads need
export class ReloadRig {
  constructor(def, info, model, arms) {
    this.def = def; this.info = info; this.model = model; this.arms = arms;
    this.arm = arms.userData.left;
    this.home = arms.userData.leftSpot.clone();
    const kind = this.kind = def.model?.kind || '', body = def.model?.body || '', cat = def.cat;
    this.type = def.perShell ? 'shells'
      : info.breakBarrels ? 'break'
      : body === 'revolver' ? 'revolver'
      : body === 'rpg' ? 'rocket'
      : !info.mag ? 'none'
      : cat === 'pistol' ? 'pistol'
      : cat === 'lmg' && def.mag >= 100 ? 'belt' : 'mag';
    this.cant = ((this.kind === 'aug' || this.kind === 'ksg') && CANT.bullpup) || CANT[this.type] || CANT.mag;   // bullpup: the magazine is behind the grip
    this.last = {};
    this.cur = { hand: this.home.clone(), q: new THREE.Quaternion(), roll: 0 };
    this.pumpHome = info.pump?.position.clone();
    model.updateMatrixWorld(true);
    const P = this.pts = { home: this.home };
    const pistol = cat === 'pistol';
    P.off = pistol ? V(-0.1, -0.36, 0.22) : V(-0.08, -0.48, 0.22);          // the pouch below the screen
    P.offL = pistol ? V(-0.24, -0.3, 0.26) : V(-0.32, -0.34, 0.3);          // ... or off to the left
    this.props = [];
    if (info.mag) {
      const mag = info.mag;
      this.magHome = mag.position.clone(); this.magQ = mag.quaternion.clone();
      const b = new THREE.Box3().setFromObject(mag), c = b.getCenter(V());
      this.magBox = b;
      if (this.type === 'rocket') {
        this.out = V(0, 0, -1);
        P.grab = V(c.x, b.min.y - 0.004, c.z + 0.02);
      } else if (kind === 'p90') {
        this.out = V(0, 1, 0.3).normalize();
        P.grab = V(c.x, b.max.y + 0.004, c.z);
        this.grabQ = qz(Math.PI);                       // palm down on top of the magazine
      } else if (this.type !== 'revolver') {
        this.out = V(0, -1, 0).applyQuaternion(this.magQ);
        P.grab = pistol ? V(c.x - 0.004, b.min.y - 0.018, c.z) : V(c.x, b.min.y - 0.003, c.z);
      }
      if (P.grab) {
        P.below = P.grab.clone().addScaledVector(this.out, this.type === 'rocket' ? 0.32 : pistol ? 0.1 : 0.15);
        P.near = P.grab.clone().addScaledVector(this.out, this.type === 'rocket' ? 0.06 : 0.035);
        P.knock = P.grab.clone().addScaledVector(this.out, 0.05).add(V(0.0, 0, -0.07));
        P.dropTo = P.grab.clone().addScaledVector(this.out, 0.05);
      }
      // a second magazine for the hand to bring in while the old one drops
      if (this.type === 'mag' || this.type === 'pistol' || this.type === 'belt') {
        this.spare = mag.clone(true); this.spare.visible = false; model.add(this.spare);
      }
      const top = V(c.x, b.max.y, c.z);
      this.top = top;
      // charging points
      P.slapA = V(-0.075, top.y + 0.012, top.z + 0.01); P.slap = V(-0.04, top.y + 0.012, top.z + 0.01);
      P.pullA = V(0, top.y + 0.075, Math.min(0.16, top.z + 0.17)); P.pullB = P.pullA.clone().add(V(0, 0.005, 0.07));
      P.sideA = V(-0.05, top.y + 0.035, top.z - (kind === 'aug' ? 0.12 : 0.08)); P.sideB = P.sideA.clone().add(V(-0.004, 0, 0.08));
      if (kind === 'p90') { P.sideA = V(-0.05, 0.0, -0.045); P.sideB = V(-0.054, 0.0, 0.035); }   // knobs low on the sides, under the magazine
      P.rackA = V(0.055, top.y + 0.04, top.z + 0.03); P.rackB = P.rackA.clone().add(V(0.004, 0, 0.08));
      P.rackLow = V(0.075, top.y - 0.09, top.z + 0.03);                   // under the gun to its right side
      P.hkA = V(-0.045, top.y + 0.05, top.z - 0.17); P.hkB = P.hkA.clone().add(V(0, 0, 0.06)); P.hkSlap = P.hkB.clone().add(V(0.02, 0.006, 0));
      // belt-fed: feed cover on top of the receiver
      P.cover = V(-0.01, top.y + 0.06, top.z + 0.05); P.coverUp = P.cover.clone().add(V(0, 0.07, 0.03));
      if (info.cover) {   // hand on the latch at the back of the hinged cover, then where the latch ends up when it's open
        const h = info.cover.position, L = info.cover.userData.len || 0.18;
        P.cover = V(h.x - 0.01, h.y + 0.035, h.z + L - 0.01);
        P.coverUp = V(h.x - 0.01, h.y + 0.03 + L * Math.sin(COVER_OPEN), h.z + L * Math.cos(COVER_OPEN));
      }
      P.beltL = V(-0.06, top.y + 0.045, top.z); P.beltR = V(0.04, top.y + 0.045, top.z);
      if (this.type === 'revolver') {
        // cylinder swings out to the left; speedloader goes into its back
        this.cylOut = V(-0.034, -0.012, 0);
        const rear = this.magHome.clone().add(this.cylOut).add(V(0, 0, 0.034));
        this.cylRear = rear;
        this.loader = cylinderRing(true, true); this.brass = cylinderRing(false, false);
        for (const o of [this.loader, this.brass]) { o.visible = false; model.add(o); }
        P.loaderIn = rear.clone().add(V(-0.004, -0.05, 0.045));
        P.loaderA = P.loaderIn.clone().add(V(-0.02, -0.03, 0.07));
        this.loaderOff = rear.clone().add(V(0, 0, -0.008)).sub(P.loaderIn);   // loader centre relative to the hand
      }
    }
    if (this.type === 'shells') {
      // loading port under the receiver, ahead of the trigger (behind the grip on the bullpup)
      const pz = body === 'bullpup' ? 0.15 : -0.06;
      const py = underside(model, 0, pz, -0.045) - 0.004;
      this.port = V(0, py, pz);
      this.shell = shellProp(); this.shell.visible = false; model.add(this.shell);
      this.shellOff = V(0, 0.016, -0.018);                       // shell centre relative to the cupping hand
      P.portIn = this.port.clone().add(V(0, -0.003, -0.035)).sub(this.shellOff);
      P.portA = P.portIn.clone().add(V(-0.012, -0.05, 0.07));
    }
    if (this.type === 'break') {
      const ch = info.chamber, br = info.breakBarrels;
      this.openAngle = kind === 'm79' ? 0.75 : 0.6;
      // chamber mouths with the barrels open
      const saved = br.rotation.x;
      br.rotation.x = -this.openAngle; br.updateMatrix();
      const xs = ch.xs || [0];
      this.chambers = xs.map((x) => V(x, ch.at.y, ch.at.z).applyMatrix4(br.matrix));
      this.barrelQ = br.quaternion.clone();
      this.backDir = V(0, 0, 1).applyQuaternion(this.barrelQ);
      br.rotation.x = saved; br.updateMatrix();
      const mid = this.chambers.reduce((a, p) => a.add(p), V()).multiplyScalar(1 / xs.length);
      P.chIn = mid.clone().add(V(0, -0.045, 0.03));
      P.chA = P.chIn.clone().addScaledVector(this.backDir, 0.07).add(V(-0.01, -0.02, 0));
      this.rounds = xs.map(() => (kind === 'm79' ? grenadeRound() : shellProp()));
      this.spent = xs.map(() => (kind === 'm79' ? grenadeRound() : shellProp()));
      // a round sits in its chamber, its back flush with the mouth
      const inset = kind === 'm79' ? 0.022 : 0.024;
      this.roundAt = this.chambers.map((p) => p.clone().addScaledVector(this.backDir, -inset + 0.004));
      this.roundOff = this.roundAt.map((p) => p.clone().sub(P.chIn));
      for (const o of [...this.rounds, ...this.spent]) { o.visible = false; o.quaternion.copy(this.barrelQ); model.add(o); }
    }
    this.chargeKinds = CHARGE[kind] || (cat === 'pistol' ? ['release', 'slide'] : ['slap']);
    this.setupPoses(arms.userData.leftHand, model);
  }

  // left-hand poses for this gun (see magGrip); none on guns whose magazine is held some other way (P90 on top,
  // belt boxes and RPG warheads from below: the home cupping hand does those)
  setupPoses(LH, model) {
    const meshes = LH?.group.children.filter((o) => o.isMesh);
    if (!meshes || meshes.length !== 11) return;
    const home = { parts: meshes.map((m) => ({ p: m.position.clone(), q: m.quaternion.clone(), s: m.scale.clone() })), wrist: LH.wrist.clone().sub(LH.group.position) };
    this.hand = { ...LH, meshes };
    this.poses = { home };
    this.poseCur = clonePose(home);
    this.posed = false;
    const P = this.pts, info = this.info;
    if (!P.grab || this.kind === 'p90' || (this.type !== 'mag' && this.type !== 'pistol')) return;
    if (this.type === 'pistol') { this.poses.mag = placePose(baseHold(), this.magQ, P.grab, P.grab); return; }
    // rifle magazine: measure it low down (above the base plate) and a little higher, for its width, depth and lean
    const b = this.magBox, c = b.getCenter(V()), H = b.max.y - b.min.y;
    const s1 = magSection(info.mag, model, c, b.min.y + 0.022), s2 = magSection(info.mag, model, c, b.min.y + Math.min(0.062, H - 0.005));
    if (!s1 || !s2) return;
    const axis = s2.c.clone().sub(s1.c).normalize();
    if (axis.y < 0.5) return;
    const R = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, axis);
    const hw = Math.max(s1.hw, s2.hw), d = (s1.d + s2.d) / 2;
    const G = s1.c.clone().addScaledVector(axis, Math.min(0.046, Math.max(0.03, H * 0.35)) - 0.022);
    this.poses.mag = placePose(magGrip(hw, d), R, G, P.grab);
    // AR bolt catch: slide the hand up to just under the magwell and reach the thumb onto the catch
    if (info.boltCatch) {
      const bc = info.boltCatch.position;
      const K = V(bc.x - 0.009, bc.y + 0.002, bc.z);                 // thumb pad pressing the catch's outer face
      const Gt = G.clone().addScaledVector(axis, Math.max(0, (K.y - 0.095 - G.y) / axis.y));
      const Kg = K.clone().sub(Gt).applyQuaternion(R.clone().invert());
      P.pressB = Gt.clone().add(P.grab).sub(G);                       // the hand point with the hand up there
      P.pressA = P.pressB.clone().add(V(-0.008, -0.008, 0.004));       // thumb just off the catch
      this.poses.press = placePose(magGrip(hw, d, Kg), R, Gt, P.pressB);
    }
  }

  // blend the left hand between poses (on a clip: exactly as sampled; off it: easing home) and hang the forearm off it
  applyPose(p, dt) {
    const Ps = this.poses, cur = this.poseCur;
    if (!p && !this.posed) return;
    let a, b, e;
    if (p) { a = Ps[p.poseA] || Ps.home; b = Ps[p.poseB] || Ps.home; e = p.poseE; }
    else { a = cur; b = Ps.home; e = 1 - Math.exp(-dt * 16); }
    cur.parts.forEach((o, i) => {
      o.p.lerpVectors(a.parts[i].p, b.parts[i].p, e); o.q.slerpQuaternions(a.parts[i].q, b.parts[i].q, e); o.s.lerpVectors(a.parts[i].s, b.parts[i].s, e);
    });
    cur.wrist.lerpVectors(a.wrist, b.wrist, e);
    this.posed = !!p || cur.wrist.distanceToSquared(Ps.home.wrist) > 1e-9 || cur.parts[9].p.distanceToSquared(Ps.home.parts[9].p) > 1e-9;
    const src = this.posed ? cur : Ps.home;
    const { meshes, group, back, limbs } = this.hand;
    meshes.forEach((m, i) => { const o = src.parts[i]; m.position.copy(o.p); m.quaternion.copy(o.q); m.scale.copy(o.s); });
    const w = group.position.clone().add(src.wrist), elbow = w.clone().add(back), far = elbow.clone().addScaledVector(back, 0.8);
    setLimb(limbs[0], w, elbow);
    setLimb(limbs[1], w.clone().addScaledVector(back.clone().normalize(), 0.07), elbow);
    setLimb(limbs[2], elbow, far);
  }

  // a random variant, never the same twice in a row (rig.force = {mag: 1} pins one, for testing)
  choose(key, list) {
    const v = this.force?.[key] ?? list[pick(list, this.last[key])];
    this.last[key] = list.indexOf(v);
    return v;
  }

  // ------------------------------------------------------------ clips
  // Segments: d (s), hold (share of spare time), hand (point name / Vector3), q, e (ease), roll, slide, pump, open,
  // cyl, mag/spare/prop modes ('gun' | 'hand' | 'drop' | 'none'), give, jolt.
  clipFor(empty, total) {
    const t = this.type;
    let segs;
    if (t === 'mag' || t === 'pistol') segs = this.magClip(empty);
    else if (t === 'belt') return compile(this, this.beltClip(empty), total, 0.6);
    else if (t === 'rocket') segs = this.rocketClip();
    else if (t === 'revolver') segs = this.revolverClip();
    else if (t === 'break') segs = this.breakClip();
    else segs = [{ d: 0.3, roll: 1 }, { hold: 1, give: true }, { d: 0.25, roll: 0 }];
    return compile(this, segs, total);
  }

  // detachable magazines: three ways to swap, plus the charging move on an empty gun
  magClip(empty) {
    const pistol = this.type === 'pistol';
    const v = this.choose('mag', [0, 1, 2]);
    const off = Math.random() < 0.5 ? 'off' : 'offL';
    const gq = this.grabQ || Q_ID;
    const pose = this.poses?.mag ? 'mag' : undefined;          // the hand closes round a magazine as it reaches for one
    let s;
    if (v === 0 && !(empty && pistol)) {
      // pull: the hand strips the old mag out and takes it away, comes back with a new one
      s = [
        { d: 0.13, hand: 'grab', q: gq, roll: 1, pose, e: 'out' },
        { d: 0.12, hand: 'below', mag: 'hand', e: 'out' },
        { d: 0.14, hand: off, mag: 'hand', q: Q_ID, e: 'in' },
        { hold: 1, mag: 'none' },
        { d: 0.2, hand: 'near', q: gq, spare: 'hand', e: 'out' },
      ];
    } else if (v === 1 || (empty && pistol)) {
      // drop: release, the mag falls away while the hand is already fetching the next
      s = [
        { d: 0.1, hand: 'dropTo', roll: 1, e: 'out' },
        { d: 0.14, hand: off, mag: 'drop', pose, e: 'in' },
        { hold: 1 },
        { d: 0.2, hand: 'near', q: gq, spare: 'hand', e: 'out' },
      ];
    } else {
      // tap: bring the new mag up and knock the old one out with it
      s = [
        { d: 0.14, hand: off, roll: 1, pose, e: 'in' },
        { hold: 1 },
        { d: 0.2, hand: 'knock', q: gq, spare: 'hand', e: 'out' },
        { d: 0.07, hand: 'dropTo', spare: 'hand', mag: 'drop', e: 'lin', jolt: 'small' },
        { d: 0.08, hand: 'near', spare: 'hand', e: 'out' },
      ];
    }
    // AK-pattern magazines hook in at the front and rock back to lock
    if (this.kind === 'ak') {
      const last = s[s.length - 1];
      last.q = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -0.42);
      last.hand = this.pts.near.clone().add(V(0, -0.015, -0.035));
      s.push({ d: 0.06, hand: 'near', spare: 'hand', e: 'out' });
    }
    s.push(
      { d: 0.075, hand: 'grab', q: gq, spare: 'hand', e: 'in', give: true, jolt: 'slap', ...(empty && pistol ? { slide: 0.03 } : {}) },
      { d: 0.05, mag: 'gun', spare: 'none' },
    );
    if (empty) {
      const cs = this.chargeSegs();
      if (cs[0]?.hand && !cs[0].pose) cs[0].pose = 'home';      // the hand lets go of the magazine to work the gun
      s.push(...cs);
    }
    s.push({ d: 0.17, hand: 'home', q: Q_ID, roll: 0, pose: 'home', e: 'out' });
    return s;
  }

  chargeSegs() {
    const kinds = this.chargeKinds;
    let k = this.choose('charge', kinds);
    if (k === 'thumb' && !this.poses?.press) k = 'slap';
    switch (k) {
      // AR: the hand that just seated the magazine slides up it and the thumb presses the bolt catch
      case 'thumb': return [{ d: 0.11, hand: 'pressA', q: Q_ID, pose: 'press', e: 'out' }, { d: 0.05, hand: 'pressB', bc: 1, e: 'in', jolt: 'bolt' }, { d: 0.06, bc: 0, e: 'out' }];
      case 'slap': return [{ d: 0.12, hand: 'slapA', q: Q_ID, e: 'out' }, { d: 0.05, hand: 'slap', e: 'in', jolt: 'bolt' }, { d: 0.05 }];
      case 'pull': return [{ d: 0.15, hand: 'pullA', q: Q_ID, e: 'out' }, { d: 0.07, hand: 'pullB', e: 'out', jolt: 'bolt' }, { d: 0.05 }];
      case 'side': return [{ d: 0.14, hand: 'sideA', q: Q_ID, e: 'out' }, { d: 0.07, hand: 'sideB', e: 'out', jolt: 'bolt' }, { d: 0.04 }];
      // AK-style: reach under the gun to the charging handle on the right, rip it back
      case 'rackR': return [{ d: 0.09, hand: 'rackLow', q: Q_ID, e: 'out' }, { d: 0.08, hand: 'rackA', e: 'out' }, { d: 0.06, hand: 'rackB', e: 'out', jolt: 'bolt' }, { d: 0.04 }, { d: 0.08, hand: 'rackLow', e: 'out' }];
      case 'hk': return [{ d: 0.14, hand: 'hkA', q: Q_ID, e: 'out' }, { d: 0.07, hand: 'hkB', e: 'out' }, { d: 0.05, hand: 'hkSlap', e: 'in', jolt: 'bolt' }, { d: 0.04 }];
      case 'bolt': return [{ d: 0.06 }, { d: 0.1, pump: 0.1, e: 'out' }, { d: 0.09, pump: 0, e: 'in', jolt: 'bolt' }];
      case 'release': return [{ d: 0.06, slide: 0.03 }, { d: 0.05, slide: 0, e: 'in', jolt: 'bolt' }];
      case 'slide': {
        const sl = this.info.slide.position;
        // grab the rear serrations from the left side and rip the slide back
        const a = V(-0.004, sl.y - 0.004, 0.035), b = a.clone().add(V(0, 0, 0.04));
        return [{ d: 0.12, hand: a, q: Q_ID, slide: 0.03, e: 'out' }, { d: 0.06, hand: b, slide: 0.07, e: 'out' }, { d: 0.04, slide: 0, e: 'in', jolt: 'bolt' }, { d: 0.05 }];
      }
      default: return [];
    }
  }

  // Match start ("readying"): the gun cants and the support hand works the action once (charging handle, bolt, slide
  // or pump). An AR pulls the handle at the back instead of thumbing the bolt catch. Guns with nothing to work (revolver,
  // break action, launcher, tube shotguns without a pump) just tilt to show their side.
  readyClip(total) {
    const P = this.pts, t = this.type;
    const only = (k) => { const keep = this.chargeKinds; this.chargeKinds = [k]; const s = this.chargeSegs(); this.chargeKinds = keep; return s; };
    let cs = [];
    if (this.def.pump && !this.info.breakBarrels) cs = [{ d: 0.1 }, { d: 0.14, pump: 0.08, e: 'out' }, { d: 0.1, pump: 0, e: 'in', jolt: 'bolt' }];
    else if (this.chargeKinds.includes('bolt')) cs = this.chargeSegs();
    else if (t === 'pistol') cs = this.info.slide ? only('slide') : [];
    else if ((t === 'mag' || t === 'belt') && P.pullA) {
      const kinds = this.chargeKinds.map((k) => (k === 'thumb' ? 'pull' : k)).filter((k) => k !== 'release');
      cs = kinds.length ? only(kinds[Math.floor(Math.random() * kinds.length)]) : [];
    }
    let segs;
    if (cs.length) {
      if (cs[0].hand && !cs[0].pose) cs[0].pose = 'home';
      segs = [{ d: 0.12, roll: 1, e: 'out' }, ...cs, { d: 0.2, hand: 'home', q: Q_ID, roll: 0, pose: 'home', e: 'out' }];
    } else segs = [{ d: 0.3, roll: 1, e: 'out' }, { d: 0.3 }, { d: 0.25, roll: 0 }];
    return compile(this, segs, total);
  }

  // belt-fed machine guns: open the cover, swap the box, lay the belt, close, charge
  beltClip(empty) {
    const off = Math.random() < 0.5 ? 'off' : 'offL';
    const v = this.choose('belt', [0, 1]);
    const P = this.pts, lift = P.below.clone().add(V(0.02, -0.05, 0.05));
    const s = [
      // thumb the latch, swing the cover up
      { d: 0.12, hand: 'cover', roll: 1, e: 'out' },
      { d: 0.14, hold: 0.6, hand: 'coverUp', open: 1, e: 'out', jolt: 'small' },
      // old belt off the tray, box off the gun and away
      { d: 0.12, hand: v ? 'beltL' : 'beltR', e: 'out' },
      { d: 0.16, hand: 'grab', e: 'out' },
      { d: 0.12, hand: 'below', mag: 'hand', e: 'out', jolt: 'small' },
      { d: 0.15, hand: off, mag: 'hand', e: 'in' },
      { hold: 1, mag: 'none' },
      // new box up from the pouch, hooked on and rocked home
      { d: 0.2, hand: lift, spare: 'hand', e: 'out' },
      { d: 0.14, hand: 'near', spare: 'hand', e: 'out' },
      { d: 0.08, hand: 'grab', spare: 'hand', e: 'in', jolt: 'slap' },
      { d: 0.05, mag: 'gun', spare: 'none' },
      // pull the belt across the tray and press it into the feed pawls
      { d: 0.14, hand: v ? 'beltR' : 'beltL', e: 'out' },
      { d: 0.2, hand: v ? 'beltL' : 'beltR', e: 'io' },
      { d: 0.06, hold: 0.8, hand: P[v ? 'beltL' : 'beltR'].clone().add(V(0, -0.012, 0)), e: 'in', jolt: 'small' },
      // slam the cover shut
      { d: 0.1, hand: 'coverUp', e: 'out' },
      { d: 0.07, hand: 'cover', open: 0, e: 'in', give: true, jolt: 'close' },
    ];
    if (empty) s.push(...this.chargeSegs());
    s.push({ d: 0.18, hand: 'home', q: Q_ID, roll: 0, e: 'out' });
    return s;
  }

  rocketClip() {
    const v = this.choose('rocket', [0, 1]);
    const from = v ? this.pts.below.clone().add(V(-0.12, -0.08, 0.05)) : 'below';
    return [
      { d: 0.15, hand: v ? 'offL' : 'off', roll: 1, mag: 'none', e: 'in' },
      { hold: 1 },
      { d: 0.26, hand: from, mag: 'hand', e: 'out' },
      { d: 0.1, hand: 'below', mag: 'hand', e: 'out' },
      { d: 0.16, hand: 'grab', mag: 'hand', e: 'in', give: true, jolt: 'slap' },
      { d: 0.05, mag: 'gun' },
      { d: 0.2, hand: 'home', roll: 0, e: 'out' },
    ];
  }

  revolverClip() {
    const v = this.choose('rev', [0, 1]);
    return [
      { d: 0.14, cyl: 1, roll: 1, e: 'out', jolt: v ? 'small' : null },
      { d: 0.08, brass: 'drop', jolt: 'small' },
      { d: 0.14, hand: v ? 'offL' : 'off', e: 'in' },
      { hold: 1 },
      { d: 0.22, hand: 'loaderA', loader: 'hand', e: 'out' },
      { d: 0.08, hand: 'loaderIn', loader: 'hand', e: 'in', give: true, jolt: 'small' },
      { d: 0.06, loader: 'none' },
      { d: 0.15, hand: 'home', e: 'out' },
      // close: a plain push, or a wrist flick (the gun rolls hard then snaps back)
      v ? { d: 0.1, cyl: 0, roll: 1.5, e: 'out', jolt: 'close' } : { d: 0.09, cyl: 0, e: 'in', jolt: 'close' },
      { d: 0.14, roll: 0, e: 'out' },
    ];
  }

  breakClip() {
    const v = this.choose('brk', [0, 1]);
    const off = Math.random() < 0.5 ? 'off' : 'offL';
    const s = [{ d: 0.13, open: 1, roll: v ? 1.3 : 1, hand: 'chA', e: 'out', jolt: 'small' }];
    if (v === 0) s.push({ d: 0.07, spent: 'drop', roll: 1 }, { d: 0.14, hand: off, e: 'in' });
    else s.push({ d: 0.1, hand: 'chIn', spent: 'gun', roll: 1, e: 'out' }, { d: 0.14, hand: off, spent: 'hand', e: 'in' }, { d: 0.01, spent: 'none' });
    s.push(
      { hold: 1 },
      { d: 0.24, hand: 'chA', rounds: 'hand', e: 'out' },
      { d: 0.09, hand: 'chIn', rounds: 'hand', e: 'in', give: true, jolt: 'small' },
      { d: 0.04, rounds: 'gun' },
      // the hand swings the barrels shut on its way back to the forend
      { d: 0.14, hand: 'home', open: 0, e: 'in', jolt: 'close' },
      { d: 0.04, rounds: 'none' },
      { d: 0.14, roll: 0, e: 'out' },
    );
    return s;
  }

  // per-shell loading: start (hand off the pump to the shells), load (one shell into the port), rack (pump)
  shellPhase(phase, dur) {
    if (phase === 'start') return compile(this, [{ d: 0.6, hand: Math.random() < 0.5 ? 'off' : 'offL', roll: 1, e: 'out' }, { d: 0.4 }], dur);
    const cont = { hand: this.cur.hand, q: this.cur.q, roll: this.cur.roll };    // carry on from where the hand is
    if (phase === 'load') {
      const j = this.pts.portA.clone().add(V((Math.random() - 0.5) * 0.03, (Math.random() - 0.5) * 0.02, 0));
      return compile(this, [
        { d: 0.36, hand: j, shell: 'hand', roll: 1, e: 'out' },
        { d: 0.2, hand: 'portIn', shell: 'hand', e: 'in', jolt: 'small' },
        { d: 0.06, shell: 'none' },
        { d: 0.38, hand: 'off', e: 'in' },
      ], dur, 0, cont);
    }
    // rack
    return compile(this, [
      { d: 0.4, hand: 'home', roll: 0.4, e: 'out' },
      { d: 0.3, pump: 0.08, e: 'out' },
      { d: 0.2, pump: 0, roll: 0, e: 'in', jolt: 'bolt' },
      { d: 0.1 },
    ], dur, 0, cont);
  }

  // ------------------------------------------------------------ per frame
  // clip = the playing clip (or null), t = seconds into it, pumpFire = the pump / bolt offset from firing.
  // Returns the gun's offset {x, y, z, rx, ry, rz} to add to the viewmodel pose.
  update(dt, clip, t, pumpFire, slot) {
    const info = this.info;
    const p = clip ? sample(clip, t) : null;
    const cur = this.cur;
    // left arm: exactly on the clip, or easing back to its home spot (with the pump, on a pump gun)
    const homeHand = this.home;
    if (p) { cur.hand.copy(p.hand); cur.q.copy(p.q); cur.roll = p.roll; }
    else {
      const k = 1 - Math.exp(-dt * 16);
      cur.hand.lerp(homeHand, k); cur.q.slerp(Q_ID, k); cur.roll += (0 - cur.roll) * k;
      if (cur.hand.distanceToSquared(homeHand) < 1e-8) cur.hand.copy(homeHand);
    }
    this.arm.quaternion.copy(cur.q);
    this.arm.position.copy(cur.hand).sub(this.home.clone().applyQuaternion(cur.q));
    // racking a pump gun after a shot: the hand rides the pump exactly (added after the easing, so it never lags)
    if (!p && this.def.pump && !info.breakBarrels) this.arm.position.z += pumpFire;
    if (this.poses) this.applyPose(p, dt);
    if (info.boltCatch) info.boltCatch.rotation.z = -(p?.bc || 0) * 0.35;   // pressed: its top tips in
    // magazine / spare
    if (info.mag) this.placeMag(info.mag, p ? p.mag : 'gun', p, slot);
    if (this.spare) this.placeMag(this.spare, p ? p.spare : 'none', p, slot, true);
    // pump / bolt handle / barrels / cylinder / slide
    if (info.pump && this.pumpHome) {
      if (info.breakBarrels) info.pump.rotation.x = -(p?.open || 0) * this.openAngle;
      else info.pump.position.z = this.pumpHome.z + (p && p.pump != null ? p.pump : pumpFire);
    }
    if (info.cover) info.cover.rotation.x = -(p?.open || 0) * COVER_OPEN;          // belt feed cover swings up from its front hinge
    if (this.type === 'revolver' && info.mag) {
      const c = p?.cyl || 0;
      info.mag.position.copy(this.magHome).addScaledVector(this.cylOut, c);
      info.mag.rotation.z = c * 0.5;
    }
    if (info.slide && p && p.slide != null && p.slideSet) info.slide.position.z = p.slide;
    // props
    if (this.shell) this.placeProp(this.shell, p?.shell, p, this.shellOff);
    if (this.loader) { this.placeProp(this.loader, p?.loader, p, this.loaderOff); this.placeDrop(this.brass, p, 'brass', this.cylRear, V(0.05, -0.25, 0.55)); }
    if (this.rounds) {
      this.rounds.forEach((o, i) => {
        const m = p?.rounds;
        if (m === 'gun') { o.visible = true; o.position.copy(this.roundAt[i]); o.quaternion.copy(this.barrelQ); }
        else this.placeProp(o, m, p, this.roundOff[i], this.barrelQ);
      });
      this.spent.forEach((o, i) => {
        const m = p?.spent;
        if (m === 'gun') { o.visible = true; o.position.copy(this.roundAt[i]); o.quaternion.copy(this.barrelQ); }
        else if (m === 'hand') this.placeProp(o, 'hand', p, this.roundOff[i], this.barrelQ);
        else this.placeDrop(o, p, 'spent', this.roundAt[i], this.backDir.clone().multiplyScalar(0.55).add(V(0.45 + (i - 0.5) * 0.2, 1.5, 0)), this.barrelQ);
      });
    }
    // gun pose
    const r = cur.roll, C = this.cant, o = { x: C.x * r, y: C.y * r, z: C.z * r, rx: C.rx * r, ry: C.ry * r, rz: C.rz * r };
    if (p) for (const j of clip.jolts) {
      const u = t - j.t;
      if (u < 0 || u > 0.13) continue;
      const a = Math.sin((u / 0.13) * Math.PI) * (1 - u / 0.13), J = JOLT[j.type] || JOLT.small;
      o.y += J.y * a; o.rx += J.rx * a; o.z += J.z * a;
    }
    return o;
  }

  placeMag(obj, mode, p, slot, spare = false) {
    obj.quaternion.copy(this.magQ);
    if (this.type === 'revolver') { obj.visible = true; return; }
    if (mode === 'hand') {
      // held as it was gripped: turn with the hand relative to the grip pose
      const rq = p.q.clone().multiply((this.grabQ || Q_ID).clone().invert());
      const rel = this.magHome.clone().sub(this.pts.grab).applyQuaternion(rq);
      obj.position.copy(p.hand).add(rel);
      obj.quaternion.premultiply(rq);
      obj.visible = true;
    } else if (mode === 'drop') {
      const u = p.t - p.magDrop.t;
      obj.position.copy(p.magDrop.from).addScaledVector(p.magDrop.vel, u).add(V(0.02 * u, -4.5 * u * u, 0.03 * u));
      obj.rotateX(-u * 3.5); obj.rotateZ(u * 2);
      obj.visible = u < 0.5;
    } else if (mode === 'none') obj.visible = false;
    else {
      obj.position.copy(this.magHome);
      obj.visible = spare ? false : (this.type === 'rocket' ? (slot.mag > 0 || !!p) : true);
    }
  }

  placeProp(obj, mode, p, off, baseQ = null) {
    if (mode !== 'hand') { obj.visible = false; return; }
    obj.visible = true;
    obj.position.copy(p.hand).add(off.clone().applyQuaternion(p.q));
    obj.quaternion.copy(p.q); if (baseQ) obj.quaternion.multiply(baseQ);
  }

  // a thing thrown clear when its segment starts ('drop' mode in key `key`), falling out of view
  placeDrop(obj, p, key, from, vel, baseQ = null) {
    const d = p?.drops?.[key];
    if (!d) { obj.visible = false; return; }
    const u = p.t - d;
    obj.visible = u >= 0 && u < 0.55;
    obj.position.copy(from).addScaledVector(vel, u).add(V(0, -4.5 * u * u, 0));
    obj.quaternion.copy(baseQ || Q_ID); obj.rotateX(u * 6); obj.rotateY(u * 3);
  }

  reset() {
    this.cur.hand.copy(this.home); this.cur.q.identity(); this.cur.roll = 0;
    if (this.poses) { this.poseCur = clonePose(this.poses.home); this.posed = true; this.applyPose(null, 1e9); }
  }
}

// ---------------------------------------------------------------- clip compile / sample
const MODES = ['mag', 'spare', 'shell', 'loader', 'brass', 'rounds', 'spent'];
const NUMS = ['roll', 'slide', 'pump', 'open', 'cyl', 'bc'];
function compile(rig, segs, total, holdMax = 0.3, start = null) {
  // Snappy: every move is short and eased out. Spare time goes first to the moment the hand is out of view (up to
  // holdMax), then moves stretch a little (≤ 1.3×), and whatever is left becomes short beats after each move (the
  // hand settles, then the next move snaps). Shorter than the moves (Quick Loader) just plays everything faster.
  let fixed = 0, holdW = 0;
  for (const s of segs) { fixed += s.d || 0; holdW += s.hold || 0; }
  let stretch = 1, extra = 0, beat = 0;
  if (total <= fixed) stretch = total / Math.max(fixed, 1e-3);
  else {
    if (holdW) extra = Math.min(holdMax, total - fixed);
    stretch = Math.min(1.3, (total - extra) / fixed);
    beat = (total - extra - fixed * stretch) / fixed;          // pause per second of movement
    // long reloads (belt-fed): past ~0.8 s of pause per second of movement it stops feeling snappy, so the rest goes
    // to the clip's holds instead (hand off-screen fetching a box, hand pressing the belt down)
    if (holdW && beat > 0.8) { extra += (beat - 0.8) * fixed; beat = 0.8; }
  }
  const P = rig.pts, res = (h) => (typeof h === 'string' ? P[h] : h);
  const state = { hand: (start?.hand || rig.home).clone(), q: (start?.q || Q_ID).clone(), roll: start?.roll ?? 0, slide: null, pump: null, open: 0, cyl: 0, bc: 0, pose: 'home', mag: 'gun', spare: 'none', shell: 'none', loader: 'none', brass: 'none', rounds: 'none', spent: 'none' };
  const out = [], jolts = [], drops = {};
  let t = 0, giveAt = null, magDrop = null;
  for (const s of segs) {
    const held = s.hold ? extra * s.hold / holdW : 0;           // a hold on a move is a pause after it, not a slower move
    const move = (s.d || 0) * stretch + (s.d ? 0 : held);
    const d = move + (s.d || 0) * beat + (s.d ? held : 0);
    const seg = { t0: t, tm: t + move, t1: t + d, e: EASE[s.e || 'io'], from: { ...state, hand: state.hand.clone(), q: state.q.clone() } };
    if (s.hand) state.hand = res(s.hand).clone();
    if (s.q) state.q = s.q.clone();
    if (s.pose) state.pose = s.pose;
    for (const k of NUMS) if (s[k] != null) state[k] = s[k];
    for (const k of MODES) if (s[k]) {
      if (s[k] === 'drop' && state[k] !== 'drop') {
        drops[k] = t;
        if (k === 'mag') magDrop = { t, from: state.mag === 'hand' ? seg.from.hand.clone().add(rig.magHome.clone().sub(P.grab)) : rig.magHome.clone(), vel: rig.out.clone().multiplyScalar(0.9) };
      }
      state[k] = s[k];
    }
    seg.to = { ...state, hand: state.hand.clone(), q: state.q.clone() };
    seg.slideSet = s.slide != null || seg.from.slide != null;
    seg.magDrop = magDrop; seg.drops = { ...drops };
    out.push(seg);
    if (s.give) giveAt = seg.tm;
    if (s.jolt) jolts.push({ t: seg.tm, type: s.jolt });
    t += d;
  }
  return { segs: out, jolts, giveAt: giveAt ?? t * 0.75, total: t };
}

function sample(clip, t) {
  const segs = clip.segs;
  let s = segs[segs.length - 1];
  for (const g of segs) if (t < g.t1) { s = g; break; }
  const u = s.tm > s.t0 ? Math.min(1, Math.max(0, (t - s.t0) / (s.tm - s.t0))) : 1, e = s.e(u);
  const a = s.from, b = s.to;
  const p = {
    t, hand: a.hand.clone().lerp(b.hand, e), q: a.q.clone().slerp(b.q, e),
    roll: a.roll + (b.roll - a.roll) * e, open: a.open + (b.open - a.open) * e, cyl: a.cyl + (b.cyl - a.cyl) * e, bc: a.bc + (b.bc - a.bc) * e,
    poseA: a.pose, poseB: b.pose, poseE: e,
    slide: b.slide == null ? a.slide : (a.slide ?? b.slide) + (b.slide - (a.slide ?? b.slide)) * e,
    pump: b.pump == null ? a.pump : (a.pump ?? 0) + (b.pump - (a.pump ?? 0)) * e,
    slideSet: s.slideSet, magDrop: s.magDrop, drops: s.drops,
  };
  for (const k of MODES) p[k] = b[k];
  return p;
}
export { CANT, JOLT };
