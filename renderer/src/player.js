// First-person movement controller with AABB collision, step-up, slide, prone, vault and mantle.
import * as THREE from './three.js';

const HALF = 0.3;
const HEIGHTS = { stand: 1.8, crouch: 1.2, slide: 1.0, prone: 0.6, mantle: 1.0 };
const EYES = { stand: 1.64, crouch: 1.06, slide: 0.86, prone: 0.42, mantle: 0.9 };
const GRAVITY = 19;
const JUMP_V = 5.4;
// Movement speeds (m/s) for a soldier carrying ~15-25 kg of kit. Weapon `move` multipliers apply on top.
export const SPEEDS = {
  walk: 5,        // moving with the weapon ready (a brisk tactical walk / patrol jog)
  sprint: 7.5,      // sustained run in kit
  tacSprint: 10,   // flat-out burst for a few seconds
  crouch: 2.5,
  prone: 1,
  back: 0.65,       // walking backwards
  strafe: 0.85,     // pure sideways movement
};
const STEP = 0.5;
const SHOULDERS = [0, -0.24, 0.24];   // findMantle's rays, sideways from the body's centre line
const MANTLE_DEPTHS = [0.12, 0.03, -0.15];   // how far past the ledge's edge a mantle lands (beyond the body's half-width;
                                             // the last straddles the edge, for a narrow step)

export class Player {
  constructor() {
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.stance = 'stand';
    this.onGround = false;
    this.eye = EYES.stand;
    this.sprinting = false;
    this.tacSprint = false;
    this.tacSprintLeft = 0;
    this.tacCooldown = 0;
    this.lastShiftTap = -1;
    this.slideTime = 0;
    this.slideCooldown = 0;
    this.mantle = null;
    this.bobPhase = 0;
    this.landDip = 0;
    this.stepOffset = 0;      // eye offset that eases out instant step-ups/downs (terraced terrain, stairs, ramps)
    this.tilt = 0;
    this.airTime = 0;
    this.stepAccum = 0;
    this.stun = 0;            // seconds remaining
    this.alive = true;
    this.hp = 100;
    this.crouchToggled = false;
    this.events = [];
    this.recoilPitch = 0;     // camera recoil that recovers
    this.recoilYaw = 0;
    this.time = 0;
  }

  get height() { return HEIGHTS[this.stance]; }
  get speed() { return Math.hypot(this.vel.x, this.vel.z); }

  spawn(p, yaw) {
    this.pos.copy(p); this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = 0; this.stance = 'stand'; this.eye = EYES.stand; this.stepOffset = 0;
    this.mantle = null; this.slideTime = 0; this.sprinting = false; this.tacSprint = false;
    this.alive = true; this.hp = 100; this.stun = 0; this.recoilPitch = 0; this.recoilYaw = 0;
  }

  aabb(p = this.pos, h = this.height, out = { min: new THREE.Vector3(), max: new THREE.Vector3() }) {
    out.min.set(p.x - HALF, p.y, p.z - HALF);
    out.max.set(p.x + HALF, p.y + h, p.z + HALF);
    return out;
  }

  fits(world, p, h) {
    const bb = this.aabb(p, h);
    return !world.overlaps(bb.min, bb.max, 0.001);
  }

  forward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

  look(dx, dy, sens) {
    const k = this.stun > 0 ? 0.35 : 1;
    if (!Number.isFinite(sens)) return;
    this.yaw -= dx * sens * k;
    this.pitch -= dy * sens * k;
    const lim = Math.PI / 2 - 0.01;
    if (this.pitch > lim) this.pitch = lim;
    if (this.pitch < -lim) this.pitch = -lim;
  }

  // input: {fwd, right, sprint, sprintTapped, jump, jumpPressed, crouchPressed, crouchHeld, pronePressed}
  // ctx: {world, moveMult, adsing, canSprint}
  update(dt, input, ctx) {
    this.time += dt;
    this.events.length = 0;
    const world = ctx.world;
    if (this.stun > 0) this.stun -= dt;
    this.tacCooldown = Math.max(0, this.tacCooldown - dt);
    this.slideCooldown = Math.max(0, this.slideCooldown - dt);

    if (this.mantle) { this.updateMantle(dt, world); this.updateCamera(dt); return; }

    // ---------------- stance
    const wishDir = new THREE.Vector3();
    const f = this.forward(new THREE.Vector3());
    const r = new THREE.Vector3(-f.z, 0, f.x);
    wishDir.addScaledVector(f, input.fwd).addScaledVector(r, input.right);
    const moving = wishDir.lengthSq() > 0.01;
    if (moving) wishDir.normalize();

    if (input.pronePressed && this.onGround) {
      if (this.stance === 'prone') { if (this.fits(world, this.pos, HEIGHTS.crouch)) this.stance = 'crouch'; }
      else this.stance = 'prone';
      this.crouchToggled = this.stance === 'crouch';
    }

    // sprint logic
    const forwardInput = input.fwd > 0.5;
    if (input.sprintTapped) {
      if (this.time - this.lastShiftTap < 0.3 && this.tacCooldown <= 0 && this.stance !== 'prone') {
        this.tacSprint = true; this.tacSprintLeft = this.perks?.has('fleetfoot') ? 8.0 : 4.0;
      }
      this.lastShiftTap = this.time;
    }
    const wantsSprint = input.sprint && forwardInput && ctx.canSprint && this.stance !== 'prone';
    if (wantsSprint && (this.stance === 'crouch') && !this.slideTime) {
      if (this.fits(world, this.pos, HEIGHTS.stand)) this.stance = 'stand';
    }
    this.sprinting = wantsSprint && this.stance === 'stand' && this.onGround !== null;
    if (!this.sprinting || !forwardInput) {
      if (this.tacSprint) { this.tacSprint = false; this.tacCooldown = 2.5; }
    }
    if (this.tacSprint) {
      this.tacSprintLeft -= dt;
      if (this.tacSprintLeft <= 0) { this.tacSprint = false; this.tacCooldown = 4; }
    }

    // crouch / slide
    if (input.crouchPressed) {
      if (this.sprinting && this.onGround && this.speed > SPEEDS.sprint * 0.82 && this.slideCooldown <= 0) {
        this.stance = 'slide'; this.slideTime = 0.85; this.sprinting = false; this.tacSprint = false;
        const dir = moving ? wishDir.clone() : f.clone();
        const boost = Math.max(this.speed + 1.2, 6.0);
        this.vel.x = dir.x * boost; this.vel.z = dir.z * boost;
        this.slideCooldown = 1.0;
        this.events.push('slide');
      } else if (this.stance === 'stand' || this.stance === 'prone') {
        if (this.stance === 'prone' && !this.fits(world, this.pos, HEIGHTS.crouch)) { /* stay */ }
        else this.stance = 'crouch';
        this.crouchToggled = true;
      } else if (this.stance === 'crouch' && ctx.toggleCrouch) {
        if (this.fits(world, this.pos, HEIGHTS.stand)) { this.stance = 'stand'; this.crouchToggled = false; }
      }
    }
    if (!ctx.toggleCrouch && this.stance === 'crouch' && !input.crouchHeld && !input.sprint && this.crouchToggled) {
      if (this.fits(world, this.pos, HEIGHTS.stand)) { this.stance = 'stand'; this.crouchToggled = false; }
    }

    if (this.stance === 'slide') {
      this.slideTime -= dt;
      const sp = this.speed;
      const decel = 7.5 * dt;
      if (sp > 0.01) { const k = Math.max(0, sp - decel) / sp; this.vel.x *= k; this.vel.z *= k; }
      if (input.jumpPressed && this.fits(world, this.pos, HEIGHTS.stand)) {
        this.stance = 'stand'; this.slideTime = 0; this.vel.y = JUMP_V * 0.95; this.onGround = false; this.events.push('jump');
      } else if (this.slideTime <= 0 || sp < 2.0) {
        this.slideTime = 0;
        this.stance = this.fits(world, this.pos, HEIGHTS.stand) && !input.crouchHeld ? 'stand' : 'crouch';
        this.crouchToggled = this.stance === 'crouch';
      }
    }

    // ---------------- horizontal movement
    let maxSpeed = SPEEDS.walk;
    if (this.stance === 'crouch') maxSpeed = SPEEDS.crouch;
    else if (this.stance === 'prone') maxSpeed = SPEEDS.prone;
    else if (this.sprinting) maxSpeed = this.tacSprint ? SPEEDS.tacSprint : SPEEDS.sprint;
    if (!this.sprinting && input.fwd < 0) maxSpeed *= SPEEDS.back;
    else if (!this.sprinting && input.fwd === 0 && input.right) maxSpeed *= SPEEDS.strafe;
    maxSpeed *= ctx.moveMult;
    if (this.perks?.has('fleetfoot')) maxSpeed *= 1.08;
    if (this.armorSlow) maxSpeed *= 0.85;                  // Heavy Armor
    if (this.stun > 0) maxSpeed *= 0.45;

    if (this.stance !== 'slide') {
      const target = wishDir.multiplyScalar(maxSpeed);
      if (this.onGround) {
        // on the ground, speed follows input directly: no acceleration ramp
        this.vel.x = target.x; this.vel.z = target.z;
      } else {
        const air = 9 * dt;
        this.vel.x += (target.x - this.vel.x) * Math.min(1, air * 0.25) * (moving ? 1 : 0);
        this.vel.z += (target.z - this.vel.z) * Math.min(1, air * 0.25) * (moving ? 1 : 0);
      }
    }

    // ---------------- jump / mantle / vault
    const airborneForward = !this.onGround && input.fwd > 0 && this.vel.y < 3.5 && this.airTime > 0.04;
    if (input.jumpPressed || airborneForward) {
      const m = this.stance !== 'prone' && this.stance !== 'slide' ? this.findMantle(world, this.onGround ? 1.15 : 0.7) : null;
      if (m) {
        this.startMantle(m);
        this.updateCamera(dt);
        return;
      }
      if (input.jumpPressed && this.onGround) {
        if (this.stance === 'crouch' || this.stance === 'prone') {
          if (this.fits(world, this.pos, HEIGHTS.stand)) { this.stance = 'stand'; this.crouchToggled = false; }
        } else if (this.stance === 'stand') {
          this.vel.y = JUMP_V; this.onGround = false; this.events.push('jump');
          if (this.sprinting) this.events.push('sprintjump');
        }
      }
    }

    // ---------------- integrate with collision
    this.vel.y -= GRAVITY * dt;
    if (this.vel.y < -40) this.vel.y = -40;
    const wasGround = this.onGround;
    const fallSpeed = this.vel.y;
    const y0 = this.pos.y;
    this.onGround = false;
    const dist = Math.max(Math.abs(this.vel.x), Math.abs(this.vel.z), Math.abs(this.vel.y)) * dt;
    const steps = Math.max(1, Math.ceil(dist / 0.2));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.moveAxis('x', this.vel.x * sdt, world, wasGround);
      this.moveAxis('z', this.vel.z * sdt, world, wasGround);
      this.moveY(this.vel.y * sdt, world);
    }
    // stick to ground going down small steps
    if (!this.onGround && wasGround && this.vel.y <= 0) {
      const probe = this.pos.clone(); probe.y -= STEP;
      const bb = this.aabb(probe, this.height);
      bb.max.y = this.pos.y;
      const hits = world.query(bb.min, bb.max);
      let top = -Infinity;
      for (const b of hits) if (b.max.y <= this.pos.y + 0.001) top = Math.max(top, b.max.y);
      if (top > -Infinity) { this.pos.y = top; this.onGround = true; this.vel.y = 0; }
    }
    // walking over a step (up or down) moves the body instantly; let the eye catch up smoothly instead of popping
    if (wasGround && this.onGround) {
      const dy = this.pos.y - y0;
      if (Math.abs(dy) > 0.01 && Math.abs(dy) <= STEP + 0.01) this.stepOffset = Math.max(-0.7, Math.min(0.7, this.stepOffset - dy));
    }
    if (this.onGround && !wasGround) {
      this.landDip = Math.min(0.12, Math.max(0, -fallSpeed - 2) * 0.018);
      if (this.airTime > 0.25) this.events.push('land');
    }
    this.airTime = this.onGround ? 0 : this.airTime + dt;
    if (this.onGround) this.lastGroundY = this.pos.y;

    // footsteps
    if (this.onGround && this.speed > 1.5 && this.stance !== 'slide') {
      this.stepAccum += this.speed * dt;
      const stride = this.sprinting ? 2.0 : 1.6;
      if (this.stepAccum > stride) { this.stepAccum = 0; this.events.push('step'); }
    }

    this.updateCamera(dt);
  }

  moveAxis(axis, amount, world, grounded) {
    if (amount === 0) return;
    this.pos[axis] += amount;
    const bb = this.aabb();
    const hit = world.overlaps(bb.min, bb.max, 0.0005);
    if (!hit) return;
    // try step up
    if (grounded && this.stance !== 'prone') {
      const rise = hit.max.y - this.pos.y;
      if (rise > 0 && rise <= STEP) {
        const up = this.pos.clone(); up.y = hit.max.y + 0.001;
        if (this.fits(world, up, this.height)) { this.pos.copy(up); return; }
      }
    }
    // resolve against all overlapping boxes. A box we were already deep inside (sunk into a floor's edge) would put us
    // out at its near side, maybe metres back: never undo more than this move (moveY's push-out sorts the overlap out)
    const boxes = world.query(bb.min, bb.max), start = this.pos[axis] - amount;
    for (const b of boxes) {
      if (bb.max.y <= b.min.y + 0.0005 || bb.min.y >= b.max.y - 0.0005) continue;
      if (amount > 0) this.pos[axis] = Math.min(this.pos[axis], Math.max(start, b.min[axis] - HALF - 0.0005));
      else this.pos[axis] = Math.max(this.pos[axis], Math.min(start, b.max[axis] + HALF + 0.0005));
    }
    this.vel[axis] = 0;
  }

  moveY(amount, world) {
    const y0 = this.pos.y;
    this.pos.y += amount;
    const bb = this.aabb();
    const boxes = world.query(bb.min, bb.max);
    let resolved = false;
    const stuck = [];
    for (const b of boxes) {
      if (bb.max.x <= b.min.x + 0.0005 || bb.min.x >= b.max.x - 0.0005) continue;
      if (bb.max.z <= b.min.z + 0.0005 || bb.min.z >= b.max.z - 0.0005) continue;
      // only land on (or bump) a box we were above (below) before this step, or a small step's worth into it.
      // A box we're already inside (clipped into a wall) must not lift us onto its top: that threw players
      // to the top of the wall. Push out sideways from those instead.
      if (amount <= 0) {
        if (b.max.y - y0 <= STEP) { this.pos.y = Math.max(this.pos.y, b.max.y); this.onGround = true; resolved = true; } else stuck.push(b);
      } else if (y0 + this.height <= b.min.y + 0.05) { this.pos.y = Math.min(this.pos.y, b.min.y - this.height - 0.0005); resolved = true; } else stuck.push(b);
    }
    if (resolved) this.vel.y = 0;
    for (const b of stuck) this.pushOut(b);
  }

  // shortest sideways move out of a box we're stuck inside (only small corrections; never through a whole wall)
  pushOut(b) {
    const bb = this.aabb();
    if (bb.max.x <= b.min.x || bb.min.x >= b.max.x || bb.max.z <= b.min.z || bb.min.z >= b.max.z) return;
    const opts = [['x', -(bb.max.x - b.min.x)], ['x', b.max.x - bb.min.x], ['z', -(bb.max.z - b.min.z)], ['z', b.max.z - bb.min.z]];
    let best = opts[0];
    for (const o of opts) if (Math.abs(o[1]) < Math.abs(best[1])) best = o;
    if (Math.abs(best[1]) > 0.6) return;
    this.pos[best[0]] += best[1] + Math.sign(best[1]) * 0.001;
  }

  // ---------------------------------------------------------------- vault / mantle
  findMantle(world, probe = 1.0) {
    const f = this.forward();
    const reach = HALF + probe;
    // measure from where we jumped, so a jump can't extend the max mantle height
    const base = this.onGround ? this.pos.y : Math.min(this.pos.y, this.lastGroundY ?? this.pos.y);
    // rays from the middle and both shoulders: a ledge in front of one shoulder (a rock's corner) stops us just the same
    const side = new THREE.Vector3(-f.z, 0, f.x);
    let hit = null, hitS = 0;
    for (let h = 0.2; h <= 2.45 && !hit; h += 0.12) {
      for (const s of SHOULDERS) {
        const o = new THREE.Vector3(this.pos.x + side.x * s, this.pos.y + h, this.pos.z + side.z * s);
        const hh = world.raycast(o, f, reach);
        if (!hh || Math.abs(hh.normal.y) >= 0.5) continue;
        // a face too low to climb (a step at the foot of a rise, terrain) doesn't end the search: look over it
        if (hh.box.max.y - base < 0.55 || hh.box.max.y - this.pos.y < 0.3) continue;
        if (!hit || hh.t < hit.t) { hit = hh; hitS = s; }
      }
    }
    if (!hit) return null;
    const box = hit.box;
    const top = box.max.y;
    const ledge = top - base;
    if (top - this.pos.y < 0.3) return null;
    if (ledge < 0.55 || ledge > 2.35) return null;
    // where the ledge is on our centre line (the hit may be a shoulder's)
    const hp = hit.point.clone().addScaledVector(side, -hitS);

    // vault check: thin & low
    if (ledge <= 1.3) {
      const inside = new THREE.Vector3(hit.point.x, top - 0.05, hit.point.z);
      // exit distance through the box along f
      const tx = f.x > 0 ? (box.max.x - inside.x) / f.x : f.x < 0 ? (box.min.x - inside.x) / f.x : Infinity;
      const tz = f.z > 0 ? (box.max.z - inside.z) / f.z : f.z < 0 ? (box.min.z - inside.z) / f.z : Infinity;
      const thick = Math.min(tx, tz);
      if (thick <= 1.0) {
        const land = hp.clone().addScaledVector(f, thick + HALF + 0.25);
        // find floor below landing
        const down = world.raycast(new THREE.Vector3(land.x, top + 0.2, land.z), new THREE.Vector3(0, -1, 0), 6);
        const floorY = down ? down.point.y : this.pos.y;
        land.y = floorY;
        // path over the top must be clear (0.85m tall slab at the top surface)
        const pmin = new THREE.Vector3(Math.min(this.pos.x, land.x) - 0.2, top + 0.02, Math.min(this.pos.z, land.z) - 0.2);
        const pmax = new THREE.Vector3(Math.max(this.pos.x, land.x) + 0.2, top + 0.85, Math.max(this.pos.z, land.z) + 0.2);
        if (Math.abs(floorY - this.pos.y) < 1.6 && !world.overlaps(pmin, pmax, 0.001) && this.fits(world, land, HEIGHTS.stand)) {
          return { type: 'vault', top, target: land, dur: 0.42 + ledge * 0.12 };
        }
      }
    }
    // mantle onto top. Ground that keeps rising past the edge (terrain, rubble, a car's cabin behind the bonnet): land
    // on the highest top under the landing spot that's still within reach, counting only what rises from the ledge up
    // (not a lintel or a bar over it). If we don't fit there, try landing nearer the edge.
    const reachTop = base + 2.35;
    let onto = null, land = top, h = null;
    for (const depth of MANTLE_DEPTHS) {
      const p = hp.clone().addScaledVector(f, HALF + depth);
      p.y = top;
      const lb = this.aabb(p, reachTop - top + 0.01);
      let y = top;
      for (const q of world.query(lb.min, lb.max)) if (q.max.y > y && q.max.y <= reachTop + 0.001 && q.min.y <= top + 0.05) y = q.max.y;
      p.y = y;
      if (this.fits(world, p, HEIGHTS.stand)) h = 'stand';
      else if (this.fits(world, p, HEIGHTS.crouch)) h = 'crouch';
      if (h) { onto = p; land = y; break; }
    }
    if (!onto) return null;
    // clearance above our current head up to the ledge top
    const cmin = new THREE.Vector3(this.pos.x - HALF, this.pos.y + 0.2, this.pos.z - HALF);
    const cmax = new THREE.Vector3(this.pos.x + HALF, land + HEIGHTS.mantle, this.pos.z + HALF);
    if (world.overlaps(cmin, cmax, 0.001)) return null;
    return { type: 'mantle', top: land, target: onto, stance: h, dur: 0.3 + (land - base) * 0.17 };
  }

  startMantle(m) {
    this.mantle = { ...m, t: 0, start: this.pos.clone() };
    this.vel.set(0, 0, 0);
    this.sprinting = false; this.tacSprint = false;
    this.events.push(m.type);
  }

  updateMantle(dt, world) {
    const m = this.mantle;
    m.t += dt;
    const k = Math.min(1, m.t / m.dur);
    const s = m.start, e = m.target;
    if (m.type === 'vault') {
      const e2 = k * k * (3 - 2 * k);
      this.pos.x = s.x + (e.x - s.x) * e2;
      this.pos.z = s.z + (e.z - s.z) * e2;
      const peak = m.top + 0.05;
      const y0 = s.y + (e.y - s.y) * k;
      const arc = Math.sin(k * Math.PI);
      this.pos.y = Math.max(y0, y0 + (peak - Math.min(s.y, e.y)) * arc);
      if (k < 0.85) this.pos.y = Math.max(this.pos.y, peak - 0.1 * (1 - arc));
      this.stance = 'mantle';
    } else {
      // rise, then pull forward
      const riseK = Math.min(1, k / 0.65);
      const fwdK = Math.max(0, (k - 0.45) / 0.55);
      this.pos.y = s.y + (e.y - s.y) * (1 - Math.pow(1 - riseK, 2));
      this.pos.x = s.x + (e.x - s.x) * fwdK;
      this.pos.z = s.z + (e.z - s.z) * fwdK;
      this.stance = 'mantle';
    }
    if (k >= 1) {
      this.pos.copy(e);
      this.stance = m.stance === 'crouch' ? 'crouch' : 'stand';
      if (!this.fits(world, this.pos, HEIGHTS[this.stance])) this.stance = 'crouch';
      this.crouchToggled = this.stance === 'crouch';
      this.mantle = null;
      this.onGround = true;
      this.vel.y = 0;
      const f = this.forward();
      this.vel.x = f.x * 2; this.vel.z = f.z * 2;
    }
  }

  updateCamera(dt) {
    const target = EYES[this.stance];
    this.eye += (target - this.eye) * Math.min(1, dt * 12);
    this.landDip *= Math.exp(-dt * 8);
    // ease the step offset out: exponential, plus a minimum glide speed so it never lingers
    const so = this.stepOffset, decay = so * (1 - Math.exp(-dt * 11)), minRate = (1.2 + this.speed * 0.25) * dt;
    this.stepOffset = Math.abs(so) <= minRate ? 0 : so - Math.sign(so) * Math.max(Math.abs(decay), minRate);
    const tiltTarget = this.stance === 'slide' ? 0.06 : 0;
    this.tilt += (tiltTarget - this.tilt) * Math.min(1, dt * 8);
    if (this.onGround && this.stance !== 'slide') this.bobPhase += this.speed * dt * 1.9;
  }

  // world-space eye position
  eyePos(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + this.eye - this.landDip + this.stepOffset, this.pos.z);
  }

  hitboxes() {
    return playerHitboxes(this.pos, this.stance, this.yaw);
  }
}

// Hitboxes shared by local player, remote players, bots and dummies. They follow the soldier model as it's drawn
// (buildSoldier + the stance poses in RemotePlayer.update): standing it's 1.8 m tall; crouched, sliding and
// mantling it's drawn in the crouch pose with the head at 1.12-1.43 m; prone it lies along its facing with the head
// about 0.9 m in front of its feet. `yaw` turns the boxes with the body (axis-aligned boxes that cover the turned
// shape), so a sideways-on player's shoulders and a prone player's head are where you see them.
const box = (cx, y0, cz, hx, hz, y1) => ({ min: new THREE.Vector3(cx - hx, y0, cz - hz), max: new THREE.Vector3(cx + hx, y1, cz + hz) });
export function playerHitboxes(p, stance, yaw = 0) {
  const s = Math.abs(Math.sin(yaw)), c = Math.abs(Math.cos(yaw));
  // half-extents in world x / z of a box that is `w` wide (across the body) and `d` deep (along the facing)
  const ext = (w, d) => [w / 2 * c + d / 2 * s, w / 2 * s + d / 2 * c];
  if (stance === 'prone') {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const [hx, hz] = ext(0.3, 0.36), [bx, bz] = ext(0.52, 0.9);
    return [
      { part: 'head', ...box(p.x + fx * 0.9, p.y + 0.3, p.z + fz * 0.9, hx, hz, p.y + 0.64) },
      { part: 'body', ...box(p.x + fx * 0.4, p.y, p.z + fz * 0.4, bx, bz, p.y + 0.44) },
    ];
  }
  const crouched = stance === 'crouch' || stance === 'slide' || stance === 'mantle';
  const headTop = crouched ? 1.43 : 1.8, headBot = crouched ? 1.12 : 1.5, legTop = crouched ? 0.5 : 0.86;
  const [hx, hz] = ext(0.28, 0.28), [tx, tz] = ext(0.48, 0.32), [lx, lz] = ext(0.44, 0.3);
  return [
    { part: 'head', ...box(p.x, p.y + headBot, p.z, hx, hz, p.y + headTop) },
    { part: 'body', ...box(p.x, p.y + legTop, p.z, tx, tz, p.y + headBot) },
    { part: 'legs', ...box(p.x, p.y, p.z, lx, lz, p.y + legTop) },
  ];
}

export { HEIGHTS, EYES };
