// Ragdolls: when a soldier dies its model is swapped for a ragdoll that falls, takes the killing hit's push and
// tumbles against the world. Purely visual and local to each client (nobody's ragdoll matches anyone else's).
//
// Verlet: 15 points (head, neck, pelvis, shoulders, elbows, hands, hips, knees, feet) joined by sticks of fixed length,
// a few cross braces to keep the chest and hips rigid, and some minimum distances so limbs can't fold through the body.
// Points collide with the world's boxes (terrain is boxes too) using one box query per ragdoll per step. The parts are
// boxes in the soldier's colours, placed every frame from the points. Bodies settle and sleep, stay for LIFE seconds,
// then sink into the ground and go. At most MAX at a time (the oldest go first).
import * as THREE from './three.js';

const GRAV = -11;
const STEP = 1 / 60;
const ITER = 6;
const LIFE = 8, SINK = 1.2, MAX = 14;
const SKIN = 0xc9a07e, HELMET = 0x3d4135, BOOT = 0x222222;

// points: [name, radius, mass, standing pose (model space: +y up, facing -z)]
const PTS = [
  ['head', 0.12, 2, 0, 1.62, 0], ['neck', 0.07, 2, 0, 1.44, 0], ['pelvis', 0.1, 3, 0, 0.94, 0],
  ['shL', 0.07, 2, -0.21, 1.36, 0], ['shR', 0.07, 2, 0.21, 1.36, 0],
  ['elL', 0.06, 1, -0.26, 1.08, 0], ['elR', 0.06, 1, 0.26, 1.08, 0],
  ['haL', 0.05, 1, -0.28, 0.8, 0], ['haR', 0.05, 1, 0.28, 0.8, 0],
  ['hipL', 0.08, 2, -0.1, 0.86, 0], ['hipR', 0.08, 2, 0.1, 0.86, 0],
  ['knL', 0.07, 1, -0.1, 0.46, 0], ['knR', 0.07, 1, 0.1, 0.46, 0],
  ['ftL', 0.06, 1, -0.1, 0.06, 0], ['ftR', 0.06, 1, 0.1, 0.06, 0],
];
const I = Object.fromEntries(PTS.map((p, i) => [p[0], i]));
// sticks (rest length from the standing pose)
const STICKS = [
  ['head', 'neck'], ['neck', 'pelvis'], ['shL', 'shR'], ['neck', 'shL'], ['neck', 'shR'], ['shL', 'pelvis'], ['shR', 'pelvis'],
  ['head', 'shL'], ['head', 'shR'],                                             // a stiff neck
  ['shL', 'elL'], ['elL', 'haL'], ['shR', 'elR'], ['elR', 'haR'],
  ['pelvis', 'hipL'], ['pelvis', 'hipR'], ['hipL', 'hipR'], ['hipL', 'shL'], ['hipR', 'shR'], ['hipL', 'shR'], ['hipR', 'shL'], ['hipL', 'neck'], ['hipR', 'neck'],
  ['hipL', 'knL'], ['knL', 'ftL'], ['hipR', 'knR'], ['knR', 'ftR'],
];
// minimum distances (joint limits, roughly)
const MINS = [
  ['haL', 'shL', 0.2], ['haR', 'shR', 0.2], ['haL', 'neck', 0.15], ['haR', 'neck', 0.15],
  ['ftL', 'hipL', 0.45], ['ftR', 'hipR', 0.45], ['ftL', 'pelvis', 0.4], ['ftR', 'pelvis', 0.4],
  ['knL', 'knR', 0.14], ['ftL', 'ftR', 0.12], ['head', 'pelvis', 0.5], ['elL', 'pelvis', 0.12], ['elR', 'pelvis', 0.12],
  ['head', 'hipL', 0.45], ['head', 'hipR', 0.45],
];
const rest = (a, b) => Math.hypot(PTS[I[a]][3] - PTS[I[b]][3], PTS[I[a]][4] - PTS[I[b]][4], PTS[I[a]][5] - PTS[I[b]][5]);
const STICK_I = STICKS.map(([a, b]) => [I[a], I[b], rest(a, b)]);
const MIN_I = MINS.map(([a, b, d]) => [I[a], I[b], d]);

// All ragdoll parts of one Ragdolls manager are instances of one box mesh (one draw call plus one per shadow pass,
// however many bodies are down). Each body owns a slot of SLOT instances; unused instances are zero-scaled.
const SLOT = 16;
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const partMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0 });
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

const V = () => new THREE.Vector3();
const tA = V(), tB = V(), tX = V(), tY = V(), tZ = V(), tC = V();
const u1 = V(), u2 = V(), u3 = V(), u4 = V(), lo = V(), hi = V(), tM = new THREE.Matrix4(), tCol = new THREE.Color();

class Ragdoll {
  // pos: world positions (Vector3[15]); vel: world velocity per point (m/s); colors: {vest, shirt, pants, helmet}
  constructor(mgr, base, world, pos, vel, colors) {
    this.mgr = mgr; this.base = base;
    this.world = world;
    this.p = pos.map((v) => v.clone());
    this.q = pos.map((v, i) => v.clone().addScaledVector(vel[i], -STEP));   // previous positions
    this.w = PTS.map((d) => 1 / d[2]);
    this.r = PTS.map((d) => d[1]);
    this.age = 0; this.still = 0; this.asleep = false; this.acc = 0;
    // parts: one placement function per instance in this body's slot
    this.parts = [];
    const add = (color, fn) => { mgr.mesh.setColorAt(base + this.parts.length, tCol.setHex(color)); this.parts.push(fn); };
    const seg = (a, b, w, d, extra = 0) => (k) => this.placeSeg(k, I[a], I[b], w, d, extra);
    add(colors.vest, (k) => this.placeTorso(k));
    add(colors.pants, (k) => this.placePelvis(k));
    add(SKIN, (k) => this.placeHead(k, 0.2, 0.24, 0.22, 0));
    if (colors.helmet) add(colors.helmet, (k) => this.placeHead(k, 0.24, 0.12, 0.26, 0.12));
    add(colors.shirt, seg('shL', 'elL', 0.12, 0.13, 0.06)); add(colors.shirt, seg('elL', 'haL', 0.1, 0.11, 0.02));
    add(colors.shirt, seg('shR', 'elR', 0.12, 0.13, 0.06)); add(colors.shirt, seg('elR', 'haR', 0.1, 0.11, 0.02));
    add(SKIN, seg('haL', 'elL', 0.08, 0.09, -0.27)); add(SKIN, seg('haR', 'elR', 0.08, 0.09, -0.27));   // hands (a stub off the forearm)
    add(colors.pants, seg('hipL', 'knL', 0.16, 0.2, 0.06)); add(colors.pants, seg('knL', 'ftL', 0.15, 0.18, 0.04));
    add(colors.pants, seg('hipR', 'knR', 0.16, 0.2, 0.06)); add(colors.pants, seg('knR', 'ftR', 0.15, 0.18, 0.04));
    add(BOOT, (k) => this.placeBoot(k, I.ftL, I.knL)); add(BOOT, (k) => this.placeBoot(k, I.ftR, I.knR));
    mgr.mesh.instanceColor.needsUpdate = true;
    this.draw();
  }

  // the body's right / forward axes from its chest
  frame() {
    const p = this.p;
    tX.subVectors(p[I.shR], p[I.shL]);
    tY.subVectors(p[I.neck], p[I.pelvis]).normalize();
    tX.addScaledVector(tY, -tX.dot(tY)).normalize();
    tZ.crossVectors(tX, tY);
  }

  setBox(k, x, y, z, w, h, d, c) {
    tM.makeBasis(tA.copy(x).multiplyScalar(w), tB.copy(y).multiplyScalar(h), tC.copy(z).multiplyScalar(d)).setPosition(c);
    this.mgr.mesh.setMatrixAt(this.base + k, tM);
  }

  placeTorso(k) {
    const p = this.p;
    this.frame();
    const len = p[I.neck].distanceTo(p[I.pelvis]);
    this.setBox(k, tX, tY, tZ, 0.46, len + 0.08, 0.3, u1.addVectors(p[I.neck], p[I.pelvis]).multiplyScalar(0.5));
  }

  placePelvis(k) {
    const p = this.p;
    const x = u1.subVectors(p[I.hipR], p[I.hipL]).normalize();
    const c = u4.addVectors(p[I.hipL], p[I.hipR]).multiplyScalar(0.5);
    const y = u2.subVectors(p[I.pelvis], c);
    y.addScaledVector(x, -y.dot(x)); if (y.lengthSq() < 1e-6) y.set(0, 1, 0); y.normalize();
    const z = u3.crossVectors(x, y);
    this.setBox(k, x, y, z, 0.36, 0.18, 0.24, c.lerp(p[I.pelvis], 0.5));
  }

  placeHead(k, w, h, d, up) {
    const p = this.p;
    this.frame();
    const y = u2.subVectors(p[I.head], p[I.neck]).normalize();
    const x = u1.copy(tX).addScaledVector(y, -tX.dot(y)).normalize();
    const z = u3.crossVectors(x, y);
    this.setBox(k, x, y, z, w, h, d, u4.copy(p[I.head]).addScaledVector(y, up));
  }

  // a limb from point a to b (extra: added length; negative: a stub of that length at a, pointing away from b)
  placeSeg(k, a, b, w, d, extra) {
    const p = this.p;
    this.frame();
    const y = u2.subVectors(p[b], p[a]);
    let len = y.length();
    y.divideScalar(Math.max(len, 1e-5));
    const x = u1.copy(tX).addScaledVector(y, -tX.dot(y)); if (x.lengthSq() < 1e-6) x.copy(tZ); x.normalize();
    const z = u3.crossVectors(x, y);
    const c = u4;
    if (extra < 0) { len = -extra * 0.4; c.copy(p[a]).addScaledVector(y, -len * 0.5); }
    else { c.addVectors(p[a], p[b]).multiplyScalar(0.5); len += extra; }
    this.setBox(k, x, y, z, w, len, d, c);
  }

  placeBoot(k, ft, kn) {
    const p = this.p;
    this.frame();
    const y = u2.subVectors(p[kn], p[ft]).normalize();
    const z = u3.copy(tZ).addScaledVector(y, -tZ.dot(y)); if (z.lengthSq() < 1e-6) z.copy(tX); z.normalize();
    const x = u1.crossVectors(y, z);
    this.setBox(k, x, y, z, 0.17, 0.08, 0.27, u4.copy(p[ft]).addScaledVector(z, -0.05));   // toes forward (-z)
  }

  draw() {
    for (let k = 0; k < this.parts.length; k++) this.parts[k](k);
    this.mgr.dirty = true;
  }

  step() {
    const p = this.p, q = this.q, n = p.length, dt2 = STEP * STEP;
    const sinking = this.age > LIFE;
    let maxMove = 0;
    for (let i = 0; i < n; i++) {
      const vx = (p[i].x - q[i].x) * 0.995, vy = (p[i].y - q[i].y) * 0.995, vz = (p[i].z - q[i].z) * 0.995;
      q[i].copy(p[i]);
      if (sinking) { p[i].y -= 0.45 * STEP; continue; }
      p[i].x += vx; p[i].y += vy + GRAV * dt2; p[i].z += vz;
      maxMove = Math.max(maxMove, Math.abs(vx) + Math.abs(vy) + Math.abs(vz));
    }
    if (sinking) return;
    // nearby boxes, once per step for the whole body
    lo.copy(p[0]); hi.copy(p[0]);
    for (let i = 1; i < n; i++) { lo.min(p[i]); hi.max(p[i]); }
    lo.subScalar(0.4); hi.addScalar(0.4);
    const boxes = this.world.query(lo, hi);
    for (let it = 0; it < ITER; it++) {
      for (let s = 0; s < STICK_I.length; s++) { const c = STICK_I[s]; this.solve(c[0], c[1], c[2], false); }
      for (let s = 0; s < MIN_I.length; s++) { const c = MIN_I[s]; this.solve(c[0], c[1], c[2], true); }
      if (boxes.length && (it % 2 === 1 || it === ITER - 1)) for (let i = 0; i < n; i++) this.collide(i, boxes, it === ITER - 1);
    }
    // settle and sleep once it has stopped moving
    this.still = maxMove < 0.0025 ? this.still + STEP : 0;
    if (this.still > 0.6) this.asleep = true;
  }

  solve(a, b, L, minOnly) {
    const p = this.p, A = p[a], B = p[b];
    const dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    if (minOnly && d >= L) return;
    const wa = this.w[a], wb = this.w[b], k = (d - L) / (d * (wa + wb));
    A.x += dx * k * wa; A.y += dy * k * wa; A.z += dz * k * wa;
    B.x -= dx * k * wb; B.y -= dy * k * wb; B.z -= dz * k * wb;
  }

  // push a point out of any box it's in (the shallowest way), with friction on the last pass
  collide(i, boxes, friction) {
    const P = this.p[i], r = this.r[i];
    for (let j = 0; j < boxes.length; j++) {
      const b = boxes[j];
      if (P.x + r <= b.min.x || P.x - r >= b.max.x || P.y + r <= b.min.y || P.y - r >= b.max.y || P.z + r <= b.min.z || P.z - r >= b.max.z) continue;
      // shallowest of the six ways out
      let amt = P.x + r - b.min.x, axis = 0, sign = -1, e;
      if ((e = b.max.x - (P.x - r)) < amt) { amt = e; sign = 1; }
      if ((e = P.y + r - b.min.y) < amt) { amt = e; axis = 1; sign = -1; }
      if ((e = b.max.y - (P.y - r)) < amt) { amt = e; axis = 1; sign = 1; }
      if ((e = P.z + r - b.min.z) < amt) { amt = e; axis = 2; sign = -1; }
      if ((e = b.max.z - (P.z - r)) < amt) { amt = e; axis = 2; sign = 1; }
      if (axis === 0) P.x += sign * amt; else if (axis === 1) P.y += sign * amt; else P.z += sign * amt;
      if (friction) {
        // keep 70% of the sliding speed, none into the surface
        const Q = this.q[i];
        const vx = axis === 0 ? 0 : P.x - Q.x, vy = axis === 1 ? 0 : P.y - Q.y, vz = axis === 2 ? 0 : P.z - Q.z;
        Q.set(P.x - vx * 0.7, P.y - vy * 0.7, P.z - vz * 0.7);
      }
    }
  }

  update(dt) {
    this.age += dt;
    if (this.asleep && this.age <= LIFE) return;
    this.acc = Math.min(this.acc + dt, STEP * 4);
    let ran = false;
    while (this.acc >= STEP) { this.acc -= STEP; this.step(); ran = true; }
    if (ran) this.draw();
  }

  get done() { return this.age > LIFE + SINK; }
}

export class Ragdolls {
  constructor(scene, world) {
    this.world = world;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.list = [];
    this.mesh = new THREE.InstancedMesh(unitBox, partMat, MAX * SLOT);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;      // the instances move about: no useful bounds
    this.mesh.visible = false;
    for (let k = 0; k < MAX * SLOT; k++) { this.mesh.setMatrixAt(k, ZERO); this.mesh.setColorAt(k, tCol.setHex(0xffffff)); }
    this.root.add(this.mesh);
    this.free = Array.from({ length: MAX }, (_, i) => (MAX - 1 - i) * SLOT);
    this.dirty = false;
  }

  // Swap a soldier model (models.js buildSoldier, as posed right now) for a ragdoll.
  // vel: the body's velocity (m/s); hit: {dir (unit Vector3), power (m/s), up (m/s), head, blast}
  spawn(model, vel = null, hit = null) {
    const u = model.userData;
    if (!u?.torso || !u.legL) return null;
    model.updateMatrixWorld(true);
    const T = u.torso, H = u.head, L = u.legL, R = u.legR, gm = u.gunMount;
    const at = (o, x, y, z) => o.localToWorld(new THREE.Vector3(x, y, z));
    const pos = [];
    pos[I.head] = at(H, 0, 0.14, 0);
    pos[I.neck] = at(T, 0, 0.58, 0);
    pos[I.pelvis] = at(T, 0, 0.06, 0);
    pos[I.shL] = at(T, -0.21, 0.5, 0); pos[I.shR] = at(T, 0.21, 0.5, 0);
    pos[I.hipL] = at(L, 0, 0.48, 0); pos[I.hipR] = at(R, 0, 0.48, 0);
    pos[I.knL] = at(L, 0, 0, -0.25); pos[I.knR] = at(R, 0, 0, -0.25);
    pos[I.ftL] = at(L, 0, -0.45, 0); pos[I.ftR] = at(R, 0, -0.45, 0);
    // hands where they held the gun; elbows between, a little low
    pos[I.haR] = gm ? at(gm, 0, -0.07, 0.06) : at(T, 0.28, 0.0, -0.1);
    pos[I.haL] = gm ? at(gm, 0, -0.07, -0.28) : at(T, -0.28, 0.0, -0.1);
    pos[I.elL] = pos[I.shL].clone().lerp(pos[I.haL], 0.5).add(new THREE.Vector3(0, -0.1, 0));
    pos[I.elR] = pos[I.shR].clone().lerp(pos[I.haR], 0.5).add(new THREE.Vector3(0, -0.1, 0));
    // velocities: the body's own, plus the hit (bullets push the upper body, the head on a headshot; blasts throw it all)
    const base = vel ? vel.clone().clampLength(0, 9) : new THREE.Vector3();
    const v = PTS.map(() => base.clone());
    if (hit) {
      const d = hit.dir.clone().normalize();
      PTS.forEach(([name], i) => {
        let k;
        if (hit.blast) k = 0.8 + Math.random() * 0.4;
        else if (name === 'head') k = hit.head ? 1.6 : 0.9;
        else if (name === 'neck' || name === 'shL' || name === 'shR') k = 1.1;
        else if (name === 'pelvis' || name.startsWith('el') || name.startsWith('ha')) k = 0.6;
        else if (name.startsWith('hip')) k = 0.35;
        else k = 0.1;                                   // legs stay put: the body folds over them
        v[i].addScaledVector(d, hit.power * k);
        v[i].y += (hit.up || 0) * (hit.blast ? k : 1);
      });
    }
    const colors = {
      vest: u.vest?.material?.color?.getHex() ?? 0x666666,
      shirt: typeof u.shirt === 'number' ? u.shirt : 0x5b604f,
      pants: L.material?.color?.getHex() ?? 0x4a4d45,
      helmet: u.dummy ? null : HELMET,
    };
    if (!this.free.length) this.remove(this.list[0]);   // the oldest goes
    const rd = new Ragdoll(this, this.free.pop(), this.world, pos, v, colors);
    this.list.push(rd);
    this.mesh.visible = true;
    return rd;
  }

  remove(rd) {
    const i = this.list.indexOf(rd);
    if (i < 0) return;
    this.list.splice(i, 1);
    for (let k = 0; k < SLOT; k++) this.mesh.setMatrixAt(rd.base + k, ZERO);
    this.free.push(rd.base);
    this.dirty = true;
    if (!this.list.length) this.mesh.visible = false;
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const rd = this.list[i];
      rd.update(dt);
      if (rd.done) this.remove(rd);
    }
    if (this.dirty) { this.mesh.instanceMatrix.needsUpdate = true; this.dirty = false; }
  }

  clear() { while (this.list.length) this.remove(this.list[0]); this.mesh.instanceMatrix.needsUpdate = true; this.dirty = false; }

  dispose() { this.clear(); this.root.parent?.remove(this.root); this.mesh.dispose(); }
}
