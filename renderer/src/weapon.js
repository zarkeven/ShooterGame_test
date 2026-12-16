// Weapon handling: fire modes, spread, recoil, reloads, ADS, sprint-to-fire, melee, viewmodel animation.
import * as THREE from './three.js';
import { WEAPONS, damageAt, isLongGun } from './weapons.js';
import { gunDef } from './attachments.js';
import { buildGun, buildArms } from './models.js';
import { ReloadRig } from './reloadanim.js';

const D2R = Math.PI / 180;
const HIP = {
  rifle: new THREE.Vector3(0.15, -0.17, -0.3),
  marksman: new THREE.Vector3(0.15, -0.17, -0.27),
  sniper: new THREE.Vector3(0.15, -0.17, -0.27),
  lmg: new THREE.Vector3(0.16, -0.18, -0.27),
  dev: new THREE.Vector3(0.15, -0.17, -0.3),
  smg: new THREE.Vector3(0.15, -0.16, -0.32),
  shotgun: new THREE.Vector3(0.15, -0.17, -0.28),
  pistol: new THREE.Vector3(0.14, -0.14, -0.38),
  launcher: new THREE.Vector3(0.17, -0.15, -0.2),
  melee: new THREE.Vector3(0.17, -0.18, -0.36),
};
const ADS_Z = { lmg: -0.2, dev: -0.2, marksman: -0.2, sniper: -0.2, rifle: -0.2, smg: -0.22, shotgun: -0.23, pistol: -0.36, launcher: -0.12, melee: -0.3 };

const tmpV = new THREE.Vector3();

export class WeaponController {
  constructor(game) {
    this.perks = new Set();          // set by the game at spawn (see perks.js)
    this.g = game;
    this.holder = new THREE.Group();     // positioned relative to vm camera
    game.vmScene.add(this.holder);
    this.slots = [];
    this.cur = 0;
    this.adsT = 0; this.adsToggled = false;
    this.sprintT = 0; this.sprintOut = 0; this.tacT = 0;
    this.equipT = 0; this.equipMax = 0.01; this.lowerT = 0; this.pendingSlot = -1;
    this.fireCd = 0; this.burstLeft = 0; this.pumpT = 0; this.firePressBuffer = 0;
    this.reload = null;
    this.meleeT = 0; this.meleeMax = 0; this.meleeDone = false;
    this.busyT = 0;                      // lowered for grenade throws
    this.kickZ = 0; this.kickRot = 0; this.kickSide = 0;
    this.swayX = 0; this.swayY = 0;
    this.shotsInSpray = 0; this.lastShot = -1; this.recoverPitch = 0;
    this.flashT = 0;
    this.time = 0;
    this.dischargeCheck = 0;
    this.infinite = false;
    // scopes: `scoped` hides the viewmodel and shows the HUD overlay; sniper scopes sway and Shift holds breath
    this.scoped = false; this.scopeType = null;
    this.aimYaw = 0; this.aimPitch = 0; this.swayAmp = 0;
    this.breath = 1; this.breathLock = false; this.holdingBreath = false;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: game.effects.flashTex, color: 0xffd9a0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    this.flash.visible = false;
    this.flashLight = new THREE.PointLight(0xffaa55, 0, 6, 2);
    game.vmScene.add(this.flashLight);
  }

  get slot() { return this.slots[this.cur]; }
  get def() { return this.slot?.def; }
  get reloading() { return !!this.reload; }

  setLoadout(lo, infinite = false) {
    this.infinite = infinite;
    for (const s of this.slots) this.holder.remove(s.group);
    this.slots = [lo.primary, lo.secondary, 'knife'].map((id) => this.makeSlot(id, lo.att?.[id]));
    this.equip(0, true);
  }

  makeSlot(id, att) {
    const def = gunDef(id, att);           // the gun with its attachments
    const model = buildGun(def);
    const info = model.userData.info;
    const arms = buildArms(def, info, model);
    const group = new THREE.Group();
    group.add(model); model.add(arms);
    const rig = def.mag ? new ReloadRig(def, info, model, arms) : null;    // reload animations (reloadanim.js)
    group.visible = false;
    this.holder.add(group);
    return { id, def, mag: def.mag, reserve: def.mag * this.spareMags(def), modeIdx: 0, model, info, group, rig };
  }

  // Swap slot i for a picked-up gun (mag / reserve < 0: a fresh one, full magazine and two spare).
  replaceSlot(i, id, mag = -1, reserve = -1, att = null) {
    const old = this.slots[i];
    if (old) this.holder.remove(old.group);
    const s = this.makeSlot(id, att);
    if (mag >= 0) { s.mag = Math.min(mag, s.def.mag); s.reserve = Math.max(0, reserve); } else s.reserve = s.def.mag * 2;
    this.slots[i] = s;
    this.pendingSlot = -1;
    this.equip(i);
  }

  refill() {
    for (const s of this.slots) { s.mag = s.def.mag; s.reserve = s.def.mag * this.spareMags(s.def); }
  }

  // spare magazines carried (Bandolier: two more)
  spareMags(def) { return (def.reserveMags ?? 3) + (this.perks.has('bandolier') ? 2 : 0); }

  equip(i, instant = false) {
    if (!this.slots[i]) return;
    for (const s of this.slots) s.group.visible = false;
    this.cur = i;
    const s = this.slot;
    s.group.visible = true;
    s.rig?.reset();
    s.info.muzzle.add(this.flash);
    this.reload = null; this.ready = null; this.burstLeft = 0; this.meleeT = 0;
    this.breath = 1; this.breathLock = false; this.swayAmp = 0; this.pumpT = 0;
    this.equipMax = instant ? 0.01 : s.def.equip;
    this.equipT = this.equipMax;
    this.adsT = Math.min(this.adsT, 0.0);
    this.g.audio.click('equip');
    this.g.hud.setWeapon(s, this);
  }

  // Match start: bring the gun up and work its action once (reloadanim.js readyClip). Purely visual (no ammo change).
  readyUp() {
    const s = this.slot; if (!s) return;
    this.equip(this.cur);
    this.equipMax = this.equipT = 0.5;
    this.ready = { t: -0.4, clip: s.rig?.readyClip(0.95) || null, sounded: false };
  }

  requestSlot(i) {
    if (i === this.cur && this.pendingSlot < 0) return;
    if (!this.slots[i] || this.pendingSlot === i) return;
    this.pendingSlot = i;
    this.lowerT = 0.16;
    this.reload = null;
  }

  lowerFor(t) { this.busyT = Math.max(this.busyT, t); this.reload = null; }

  // --------------------------------------------------------------- per-frame
  update(dt, input, player) {
    this.time += dt;
    const s = this.slot; if (!s) return;
    const def = s.def;
    // may dip just below zero so the leftover time carries into the next shot (true RPM at any frame rate)
    this.fireCd = Math.max(-dt, this.fireCd - dt);
    this.pumpT = Math.max(0, this.pumpT - dt);
    this.equipT = Math.max(0, this.equipT - dt);
    this.busyT = Math.max(0, this.busyT - dt);
    this.firePressBuffer = Math.max(0, this.firePressBuffer - dt);
    if (input.firePressed) this.firePressBuffer = 0.12;

    // switching
    if (this.pendingSlot >= 0) {
      this.lowerT -= dt;
      if (this.lowerT <= 0) { const i = this.pendingSlot; this.pendingSlot = -1; this.equip(i); }
    }

    // sprint state
    const sprinting = player.sprinting || !!player.mantle;
    if (sprinting) { this.sprintOut = def.sprintToFire * (player.tacSprint ? 1.7 : 1) * (this.perks.has('readyup') ? 0.6 : 1); this.burstLeft = 0; }
    else this.sprintOut = Math.max(0, this.sprintOut - dt);
    this.sprintT += ((sprinting ? 1 : 0) - this.sprintT) * Math.min(1, dt * 10);
    this.tacT += ((player.tacSprint ? 1 : 0) - this.tacT) * Math.min(1, dt * 8);

    // mode toggle
    if (input.modePressed && def.modes.length > 1) {
      s.modeIdx = (s.modeIdx + 1) % def.modes.length;
      this.g.audio.click('dry');
      this.g.hud.setWeapon(s, this);
    }

    // ADS
    if (input.adsPressed && this.g.settings.toggleAds) this.adsToggled = !this.adsToggled;
    const adsWant = (this.g.settings.toggleAds ? this.adsToggled : input.adsDown);
    // (bolt-actions: you come off the scope to work the bolt; keep holding aim and you go back in once it's racked)
    const adsBlocked = sprinting || this.pendingSlot >= 0 || this.meleeT > 0 || this.busyT > 0 || def.cat === 'melee' || (this.reload && def.cat === 'launcher') || (def.bolt && this.pumpT > 0);
    if (sprinting) this.adsToggled = false;
    const adsTarget = adsWant && !adsBlocked ? 1 : 0;
    const adsRate = dt / Math.max(0.05, (def.adsTime || 0.25) * (this.perks.has('readyup') ? 0.65 : 1));
    // move toward the target and hold there (comparing adsTarget > adsT here made it back off every time it
    // reached 1, so the gun jittered while aimed)
    this.adsT = adsTarget ? Math.min(1, this.adsT + adsRate) : Math.max(0, this.adsT - adsRate * 1.3);
    if (!Number.isFinite(this.adsT)) this.adsT = 0;

    this.updateScope(dt, input, player);

    // melee
    if (this.meleeT > 0) {
      this.meleeT -= dt;
      if (!this.meleeDone && this.meleeMax - this.meleeT > 0.09) { this.meleeDone = true; this.g.doMelee(def.cat === 'melee'); }
    }
    const wantMelee = input.meleePressed || (def.cat === 'melee' && (input.firePressed || (input.fireDown && this.fireCd <= 0)));
    if (wantMelee && this.meleeT <= 0 && this.pendingSlot < 0 && this.busyT <= 0 && this.equipT <= 0 && this.fireCd <= 0) {
      this.reload = null; this.burstLeft = 0;
      const rate = def.cat === 'melee' ? def.melee.rate : 0.6;
      this.meleeT = this.meleeMax = rate; this.meleeDone = false; this.fireCd = rate;
      this.g.audio.gunshot({ type: 'knife' });
    }

    // reload
    if (this.reload) this.updateReload(dt, input);
    if (def.cat !== 'melee' && !this.reload && this.pendingSlot < 0 && this.meleeT <= 0 && this.busyT <= 0) {
      const empty = s.mag === 0;
      const autoReload = empty && this.fireCd <= 0 && this.burstLeft === 0 && (this.firePressBuffer > 0 || input.fireDown || this.time - this.lastShot < 0.6);
      if ((input.reloadPressed || autoReload)
        && s.mag < def.mag && (s.reserve > 0 || this.infinite)) this.startReload();
    }

    // firing
    if (def.cat !== 'melee') this.updateFire(dt, input, player);

    // P320-style uncommanded discharge
    if (def.special === 'discharge') this.dischargeTick(dt, player);

    // recoil recovery (only part of the kick returns, like real recoil)
    if (this.time - this.lastShot > 0.08 && this.recoverPitch > 0) {
      const r = Math.min(this.recoverPitch, (def.recoil.recover * D2R) * dt * 0.6);
      player.pitch -= r; this.recoverPitch -= r;
    }
    if (this.time - this.lastShot > Math.max(0.25, 60 / (def.rpm || 600) * 2.2)) this.shotsInSpray = 0;

    this.animate(dt, input, player);
  }

  updateScope(dt, input, player) {
    const def = this.def;
    const optic = def.sight === 'sniper' || def.sight === 'scope' ? def.sight : null;
    this.scopeType = optic;
    this.scoped = !!optic && this.adsT > 0.88 && player.alive !== false;
    // breath: 0..1 meter, Shift drains it (~4 s); once empty you must let go and it recovers before you can hold again
    // magnified scopes sway (the combat scope less than the sniper scope); Shift holds your breath to steady either
    const sniper = !!optic && this.adsT > 0.5;
    this.holdingBreath = sniper && input.sprint && !this.breathLock && this.breath > 0;
    if (this.holdingBreath) {
      this.breath -= dt / 4;
      if (this.breath <= 0) { this.breath = 0; this.breathLock = true; }
    } else {
      this.breath = Math.min(1, this.breath + dt / (this.breathLock ? 3 : 2));
      if (this.breathLock && this.breath > 0.6 && !input.sprint) this.breathLock = false;
    }
    // sway (radians) only while looking through a magnified scope
    let amp = 0;
    if (sniper) {
      amp = (optic === 'sniper' ? 0.0055 : 0.0019) * (1 + Math.min(1, player.speed / 3) * 2.5);
      if (player.stance === 'crouch') amp *= 0.7;
      if (player.stance === 'prone') amp *= 0.4;
      if (this.holdingBreath) amp *= 0.08;
      else if (this.breathLock) amp *= 1.9;   // out of breath
      amp *= this.adsT;
    }
    this.swayAmp += (amp - this.swayAmp) * Math.min(1, dt * (this.holdingBreath ? 6 : 2.5));
    const t = this.time;
    this.aimYaw = this.swayAmp * (Math.sin(t * 0.83) + 0.45 * Math.sin(t * 2.07 + 1.3));
    this.aimPitch = this.swayAmp * (0.8 * Math.sin(t * 1.21 + 0.7) + 0.35 * Math.sin(t * 2.61));
  }

  updateFire(dt, input, player) {
    const s = this.slot, def = s.def;
    const mode = def.modes[s.modeIdx];
    const blocked = this.sprintOut > 0 || this.equipT > 0 || this.pendingSlot >= 0 || this.meleeT > 0 || this.busyT > 0 || this.pumpT > 0;
    // fire interrupts a shell-by-shell reload
    if (this.reload && this.reload.shells && s.mag > 0 && this.firePressBuffer > 0) { this.reload = null; }
    if (this.reload || blocked) return;
    if (this.fireCd > 0) return;

    let shoot = false;
    if (this.burstLeft > 0) shoot = true;
    else if (mode === 'auto') shoot = input.fireDown;
    else if (mode === 'burst') { if (this.firePressBuffer > 0) { this.burstLeft = def.burst || 3; shoot = true; } }
    else shoot = this.firePressBuffer > 0;

    if (!shoot) return;
    if (s.mag <= 0) {
      if (input.firePressed) this.g.audio.click('dry');
      this.burstLeft = 0; this.firePressBuffer = 0;
      return;
    }
    this.firePressBuffer = 0;
    this.fire(player, false);
    let interval = 60 / def.rpm;
    if (this.burstLeft > 0) {
      this.burstLeft--;
      if (this.burstLeft > 0) interval = 60 / (def.burstRpm || def.rpm * 1.15);
      else interval = Math.max(interval, 0.22);
    }
    if ((mode === 'pump' || mode === 'bolt') && s.mag > 0) {
      this.pumpT = def.pump || def.bolt || 0.5; interval = Math.max(interval, this.pumpT);
      setTimeout(() => this.g.audio.click(mode === 'bolt' ? 'bolt' : 'pump'), mode === 'bolt' ? 260 : 120);
    }
    this.fireCd = Math.min(0, this.fireCd) + interval;
  }

  spreadDeg(player) {
    const def = this.def;
    const hip = def.hip * (this.perks.has('hipdrill') ? 0.6 : 1);
    let sp = hip + (def.ads - hip) * this.adsT;
    const mv = Math.min(1, player.speed / 3);
    sp += def.moveSpread * mv * (1 - this.adsT * 0.7);
    if (!player.onGround) sp += 2.5 * (1 - this.adsT * 0.5);
    if (player.stance === 'crouch') sp *= 0.85;
    if (player.stance === 'prone') sp *= 0.7;
    if (player.stance === 'slide') sp += 1.5;
    return sp;
  }

  fire(player, uncommanded) {
    const s = this.slot, def = s.def;
    if (!def.infiniteAmmo) s.mag--;
    this.g.hud.setWeapon(s, this);
    this.lastShot = this.time;
    const cam = this.g.camera;
    const origin = cam.getWorldPosition(new THREE.Vector3());
    let fwd = cam.getWorldDirection(new THREE.Vector3());
    if (uncommanded) {
      // round goes roughly toward the feet / ground ahead
      fwd = new THREE.Vector3(fwd.x * 0.3 + (Math.random() - 0.5) * 0.3, -1, fwd.z * 0.3 + (Math.random() - 0.5) * 0.3).normalize();
    }
    const muzzleWorld = this.muzzleWorld(origin, fwd);

    if (def.projectile) {
      this.g.fireProjectile(def, s.id, origin.clone().addScaledVector(fwd, 0.6), fwd);
    } else {
      const spread = uncommanded ? 0 : this.spreadDeg(player);
      const pellets = def.pellets || 1;
      const ends = [];
      const perTarget = new Map();
      let collateral = false;
      for (let i = 0; i < pellets; i++) {
        let dir = applySpread(fwd, spread * D2R * Math.sqrt(Math.random()));
        if (pellets > 1) dir = applySpread(dir, (def.spread * (1 - this.adsT * 0.15)) * D2R * Math.sqrt(Math.random()));
        // the bullet goes through everyone in its path up to the next wall (collaterals): marksman / sniper rounds keep full
        // damage, other bullets lose 30% for each body after the first
        const tr = this.g.traceBulletAll(origin, dir, 400);
        const end = tr.end;
        ends.push(end);
        const back = dir.clone().negate();
        tr.targets.forEach((hit, n) => {
          let dmg = damageAt(def, hit.dist) * (n === 0 || isLongGun(def) ? 1 : Math.pow(0.7, n));
          if (hit.part === 'head') dmg *= def.head; else if (hit.part === 'legs') dmg *= def.limb;
          const e = perTarget.get(hit.target) || { dmg: 0, head: false, point: hit.point };
          e.dmg += dmg; e.head = e.head || hit.part === 'head';
          perTarget.set(hit.target, e);
          this.g.effects.impact(hit.point, back, true);
        });
        if (tr.targets.length > 1 && tr.targets.filter((h) => h.target.kind !== 'ks').length > 1) collateral = true;
        if (tr.wall) this.g.effects.impact(tr.wall.point, tr.wall.normal, false);
        if (pellets === 1 || i % 2 === 0 || def.incendiary) this.g.effects.tracer(muzzleWorld, end, def.incendiary ? 0.09 : 0.05, def.incendiary ? 0xff7a2a : undefined);
      }
      for (const [target, e] of perTarget) this.g.applyBulletDamage(target, e.dmg, e.head, s.id, e.point, def.incendiary);
      if (collateral) this.g.hud.toast('COLLATERAL', 'One bullet, more than one target', 1.4);
      this.g.net?.sendShot(s.id, origin, ends, this.perks.has('lowprofile'));
      if (this.g.mode === 'mp') this.g.killcamRec?.shot(this.g.myId, muzzleWorld, ends, s.id);
      this.g.bots?.hear(origin, this.g.myTeam, def.sound?.suppressed);
    }

    // recoil
    if (!uncommanded) {
      const r = def.recoil;
      const first = this.shotsInSpray === 0 ? r.first : 1;
      const adsM = 1 + (r.ads - 1) * this.adsT;
      const stM = player.stance === 'crouch' ? 0.85 : player.stance === 'prone' ? 0.65 : 1;
      const v = r.v * first * adsM * stM;
      const pattern = Math.sin(this.shotsInSpray * 0.55 + s.id.length) * 0.5;
      const h = (pattern + (Math.random() * 2 - 1) * 0.8) * r.h * adsM * stM;
      player.pitch += v * D2R;
      player.yaw -= h * D2R;
      this.recoverPitch += v * D2R * 0.4;
      this.kickZ += r.kick * (1 - this.adsT * 0.45);
      this.kickRot += r.kick * 3.2;
      this.kickSide += (Math.random() - 0.5) * r.kick * 0.6;
      this.shotsInSpray++;
    }
    // flash + sound
    this.flashT = def.sound?.suppressed ? 0.02 : 0.045;
    this.flash.scale.setScalar((def.cat === 'pistol' ? 0.12 : def.cat === 'shotgun' ? 0.22 : 0.16) * (def.flashScale ?? 1));
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flashLight.intensity = def.sound?.suppressed ? 0.6 : 3;
    this.g.flashWorld(origin.clone().addScaledVector(fwd, 0.8), def.sound?.suppressed ? 0.3 : 1);
    this.g.audio.gunshot(def.sound);
    if (def.model?.body === 'break') { /* barrels stay shut while firing */ }
  }

  muzzleWorld(origin, fwd) {
    const cam = this.g.camera;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    const k = 1 - this.adsT;
    return origin.clone().addScaledVector(fwd, 0.6).addScaledVector(right, 0.12 * k).addScaledVector(up, -0.1 * k - 0.03);
  }

  dischargeTick(dt, player) {
    const s = this.slot;
    if (s.mag <= 0 || this.reload) return;
    let chance = 0;
    if (player.tacSprint) chance = 0.07 * dt;
    else if (player.sprinting) chance = 0.03 * dt;
    for (const e of player.events) {
      if (e === 'slide' || e === 'vault' || e === 'mantle') chance += 0.06;
      if (e === 'jump') chance += 0.04;
      if (e === 'land') chance += 0.05;
    }
    if (chance <= 0 || Math.random() > chance) return;
    this.fire(player, true);
    const selfHit = Math.random() < 0.4;
    this.g.hud.toast('UNCOMMANDED DISCHARGE', selfHit ? 'You shot yourself in the leg' : 'Kessler P32 fired on its own', 2.2);
    if (selfHit) this.g.damageSelf(18 + Math.random() * 14, 'kessler', 'discharge');
    this.kickRot += 0.2;
  }

  // --------------------------------------------------------------- reload
  startReload() {
    const s = this.slot, def = s.def;
    this.ready = null;
    this.adsToggled = false;
    if (def.perShell) {
      const t = def.reloadStart ?? 0.35;
      this.reload = { shells: true, t, phase: 'start', wasEmpty: s.mag === 0, total: 1, dur: t, clip: s.rig?.shellPhase('start', t) };
    } else {
      const empty = s.mag === 0;
      const time = empty ? def.reloadEmpty : def.reload;
      this.reload = { shells: false, t: time, total: time, empty, given: false, clip: s.rig?.clipFor(empty, time) };
      this.g.audio.click('mag');
    }
  }

  updateReload(dt) {
    const s = this.slot, def = s.def, r = this.reload;
    r.t -= dt * (this.perks.has('quickload') ? 1 / 0.65 : 1);     // Quick Loader: every stage runs faster
    if (r.shells) {
      if (r.t > 0) return;
      const phase = (name, t) => { r.phase = name; r.t = r.dur = t; r.clip = s.rig?.shellPhase(name, t); };
      if (r.phase === 'start') { phase('load', def.perShell); return; }
      if (r.phase === 'load') {
        if (s.mag < def.mag && (s.reserve > 0 || this.infinite)) {
          s.mag++; if (!this.infinite) s.reserve--;
          this.g.audio.click('shell');
          this.g.hud.setWeapon(s, this);
        }
        if (s.mag >= def.mag || (!this.infinite && s.reserve <= 0)) {
          if (r.wasEmpty && def.pump) { phase('rack', 0.45); setTimeout(() => this.g.audio.click('pump'), 190); }
          else this.reload = null;
        } else phase('load', def.perShell);
        return;
      }
      if (r.phase === 'rack') { this.reload = null; }
      return;
    }
    // ammo goes in when the new magazine seats in the animation
    if (!r.given && (r.clip ? r.total - r.t >= r.clip.giveAt : r.t <= r.total * 0.22)) {
      r.given = true;
      const need = def.mag - s.mag;
      const take = this.infinite ? need : Math.min(need, s.reserve);
      s.mag += take; if (!this.infinite) s.reserve -= take;
      this.g.audio.click(r.empty ? 'bolt' : 'mag');
      this.g.hud.setWeapon(s, this);
    }
    if (r.t <= 0) this.reload = null;
  }

  // --------------------------------------------------------------- viewmodel
  animate(dt, input, player) {
    const s = this.slot, def = s.def, info = s.info;
    const cat = def.cat;
    const hip = HIP[cat];
    const adsPos = tmpV.set(-(info.sightX || 0), -info.sightY, ADS_Z[cat] - (info.scope ? 0.03 : 0));
    const a = easeInOut(this.adsT);
    const pos = new THREE.Vector3().lerpVectors(hip, adsPos, a);
    const rot = new THREE.Euler(0, 0, 0);

    // bob
    const bobAmp = (1 - a) * Math.min(1, player.speed / 2.8) * (player.onGround ? 1 : 0.2);
    const ph = player.bobPhase;
    const sprintBob = this.sprintT;
    pos.x += Math.sin(ph) * 0.012 * bobAmp * (1 + sprintBob * 1.5);
    pos.y += -Math.abs(Math.cos(ph)) * 0.01 * bobAmp * (1 + sprintBob * 1.5);
    rot.z += Math.sin(ph) * 0.02 * bobAmp;
    // idle breathing
    pos.y += Math.sin(this.time * 1.6) * 0.0015 * (1 - a);
    pos.x += Math.sin(this.time * 0.8) * 0.0012 * (1 - a);

    // sway from look input (lag behind)
    const sx = THREE.MathUtils.clamp(-input.lookDX * 0.00025, -0.03, 0.03);
    const sy = THREE.MathUtils.clamp(input.lookDY * 0.00025, -0.03, 0.03);
    this.swayX += (sx - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (sy - this.swayY) * Math.min(1, dt * 10);
    const swayK = 1 - a;
    pos.x += this.swayX * swayK; pos.y += this.swayY * swayK;
    rot.y += this.swayX * 2 * swayK; rot.x += this.swayY * 2 * swayK;

    // sprint pose
    const sp = this.sprintT;
    if (cat === 'pistol' || cat === 'melee') { pos.y -= 0.06 * sp; rot.x -= 0.5 * sp; }
    else { pos.x += 0.02 * sp; pos.y -= 0.04 * sp; rot.y += 0.75 * sp; rot.z += 0.25 * sp; rot.x -= 0.2 * sp; }
    // tactical sprint: weapon pointed up
    rot.x += 1.0 * this.tacT; pos.y += 0.04 * this.tacT; rot.y -= 0.5 * this.tacT;
    // slide tilt
    rot.z += player.tilt * 2 * (1 - a);

    let pumpOff = 0;
    if (this.pumpT > 0 && def.pump) pumpOff = Math.sin((1 - this.pumpT / def.pump) * Math.PI) * 0.08;
    if (this.pumpT > 0 && def.bolt) {
      // bolt cycle: rifle cants, the handle goes back and forward
      const k = 1 - this.pumpT / def.bolt;
      const c = Math.sin(Math.min(1, k * 1.2) * Math.PI);
      if (k > 0.15) pumpOff = Math.sin((k - 0.15) / 0.85 * Math.PI) * 0.1;
      rot.z += 0.25 * c; pos.y -= 0.015 * c;
    }

    // equip / switch / grenade lowering
    let low = 0;
    if (this.equipT > 0) low = this.equipT / this.equipMax;
    if (this.pendingSlot >= 0) low = 1 - this.lowerT / 0.16;
    if (this.busyT > 0) low = Math.max(low, Math.min(1, this.busyT * 4));
    pos.y -= 0.3 * low; rot.x -= 0.9 * low;

    // melee
    if (this.meleeT > 0) {
      const k = 1 - this.meleeT / this.meleeMax;
      const m = Math.sin(Math.min(1, k * 1.6) * Math.PI);
      if (cat === 'melee') { rot.y += 1.2 * m; rot.z -= 0.8 * m; pos.x -= 0.12 * m; pos.z -= 0.15 * m; }
      else { pos.z -= 0.12 * m; pos.x -= 0.06 * m; rot.z -= 0.6 * m; rot.y += 0.3 * m; }
    }

    // recoil kick
    this.kickZ *= Math.exp(-dt * 16); this.kickRot *= Math.exp(-dt * 14); this.kickSide *= Math.exp(-dt * 14);
    pos.z += this.kickZ; rot.x += this.kickRot; pos.x += this.kickSide;
    if (s.info.slide) s.info.slide.position.z = Math.min(0.04, this.kickZ * 1.6) + (s.mag === 0 && def.cat === 'pistol' ? 0.03 : 0);

    // landing
    pos.y -= player.landDip * 0.4 * (1 - a);

    // reload: the left hand, magazine, parts and the gun's cant (reloadanim.js)
    if (s.rig) {
      const r = this.reload;
      // the match-start "readying" clip plays when nothing else is (it waits for the raise to finish)
      const rd = !r && this.ready;
      if (rd) {
        rd.t += dt;
        const j = rd.clip?.jolts[0];
        if (j && !rd.sounded && rd.t >= j.t) { rd.sounded = true; this.g.audio.click(def.pump ? 'pump' : 'bolt'); }
        if (!rd.clip || rd.t > rd.clip.total) this.ready = null;
      }
      const rc = rd && rd.clip && rd.t >= 0 ? rd.clip : null;
      const o = s.rig.update(dt, r?.clip || rc, r ? (r.shells ? r.dur - r.t : r.total - r.t) : rc ? rd.t : 0, pumpOff, s);
      pos.x += o.x; pos.y += o.y; pos.z += o.z; rot.x += o.rx; rot.y += o.ry; rot.z += o.rz;
    }

    this.holder.position.copy(pos);
    this.holder.rotation.copy(rot);


    // muzzle flash
    this.flashT -= dt;
    this.flash.visible = this.flashT > 0;
    if (this.flash.visible) {
      this.flashLight.position.copy(this.holder.position).add(new THREE.Vector3(0, 0, -0.5));
    } else this.flashLight.intensity = 0;
  }

  // crosshair gap in pixels (for HUD)
  crosshairGap(player, fovV) {
    const deg = this.spreadDeg(player);
    const pxPerDeg = window.innerHeight / fovV;
    return deg * pxPerDeg * 0.5;
  }
}

function easeInOut(t) { return t * t * (3 - 2 * t); }

export function applySpread(dir, angle) {
  if (angle <= 0) return dir.clone();
  const up = Math.abs(dir.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const r = new THREE.Vector3().crossVectors(dir, up).normalize();
  const u = new THREE.Vector3().crossVectors(r, dir).normalize();
  const phi = Math.random() * Math.PI * 2;
  const t = Math.tan(angle);
  return dir.clone().addScaledVector(r, Math.cos(phi) * t).addScaledVector(u, Math.sin(phi) * t).normalize();
}
