// Final killcam: every client keeps a short rolling history of what it saw (everyone's position, aim, stance,
// weapon, projectiles in flight, plus shots and explosions). When the match ends it replays the winning team's best
// play (on a draw, the better team's): the server ranks plays (server.js `comparePlays`: most kills in a short run,
// then the most kills from one explosion, then the tightest, most headshots, most recent) and names it in `matchend`
// (`play`: kill serials), so every client shows the same one.
//
// Plays can come from any point in the match, so the recorder keeps a copy of each team's best so far: the server
// marks a kill message with `bp` (the play's kill serials) whenever it makes a new team best, and AFTER seconds past
// its last kill the recorder clips that stretch out of the rolling history (`clips`). A client that joined after the
// play happened has no footage of it and skips the killcam.
//
// The replay runs from the killer's eyes, from a little before the first kill to AFTER seconds past the last, slowing
// down around the last kill (and briefly around the others). Explosive kills (launchers, grenades) follow the
// projectile instead: the camera rides behind it from launch to impact, then holds on the blast (and goes back to the
// killer's eyes if more kills follow).
//
// When the play ended the match, the seconds after it haven't happened yet when the killcam starts. The recorder keeps
// sampling for AFTER seconds past the kill while the replay plays the earlier part (it starts before the kill and is in
// slow motion near it, so it never catches up), and the player picks the new frames up as they arrive. During that
// tail everyone keeps the alive state they had (the server marks everyone dead at match end), except the last victim.
import * as THREE from './three.js';
import { RemotePlayer } from './targets.js';
import { Ragdolls } from './ragdoll.js';
import { WEAPONS, GRENADES } from './weapons.js';
import { buildGun, buildArms, buildGrenade } from './models.js';

const KEEP = 15;                 // seconds of rolling history (lead-in + a play of up to PLAY_SPAN (server.js) + AFTER)
const BEFORE = 4.0, AFTER = 2.0; // replay window around a single kill
const BEFORE_MULTI = 2.5;        // lead-in before the first kill of a multi-kill play (keeps it inside RESTART_DELAY)
const leadIn = (kills) => (kills.length > 1 ? BEFORE_MULTI : BEFORE);
const STANCE_ID = { stand: 0, crouch: 1, slide: 2, prone: 3, mantle: 4 };
const EYE = [1.64, 1.06, 0.86, 0.42, 0.9];
const CHASE_BACK = 2.6, CHASE_UP = 0.55;   // follow-cam offset behind / above the projectile

// which projectile a kill weapon fires: {kind, type?}, or null for bullets / melee
function projectileOf(w) {
  const def = WEAPONS[w];
  if (def?.projectile) return { kind: def.projectile.kind };
  if (GRENADES[w] && !GRENADES[w].effect) return { kind: 'grenade', type: w };
  return null;
}

export class KillcamRecorder {
  constructor(game) { this.g = game; this.reset(); }

  reset() {
    this.frames = []; this.shots = []; this.booms = []; this.acc = 0; this.frozen = null; this.until = Infinity;
    this.kills = new Map();        // kill serial (server `kn`) -> {t, killer, victim, w, head, team, kn}, whole match
    this.pending = [null, null];   // per team: its best play, waiting for its tail to be recorded {kns, kills, capAt}
    this.clips = [null, null];     // per team: its best play with its footage {kns, kills, rec: {frames, shots, booms}}
  }

  // After the match ends: keep recording until `until`, with everyone's alive state held as it was (the victim excepted).
  freeze(victim, until) {
    const last = this.frames[this.frames.length - 1];
    const alive = new Map(last ? last.players.map((p) => [p.id, p.alive]) : []);
    this.frozen = { victim, alive };
    this.until = until;
  }

  get recording() { return this.g.time <= this.until; }

  // called every frame while a match is being played (and through the killcam's tail)
  sample(dt) {
    if (!this.recording) return;
    this.acc += dt;
    if (this.acc < 1 / 30) return;
    this.acc = 0;
    const g = this.g, t = g.time, pl = g.player, players = [];
    const aliveOf = (id, live) => {
      if (!this.frozen) return live;
      if (id === this.frozen.victim) return 0;
      return this.frozen.alive.get(id) ?? live;
    };
    players.push({
      id: g.myId, team: g.myTeam, name: g.playerName || 'You', p: [pl.pos.x, pl.pos.y, pl.pos.z], yaw: pl.yaw, pitch: pl.pitch,
      stance: STANCE_ID[pl.stance] ?? 0, alive: aliveOf(g.myId, pl.alive ? 1 : 0), w: g.weapons.slot?.id || '', ads: g.weapons.adsT, sprint: pl.sprinting ? 1 : 0,
    });
    for (const r of g.remotes.values()) {
      players.push({
        id: r.id, team: r.team, name: r.name, p: [r.pos.x, r.pos.y, r.pos.z], yaw: r.yaw, pitch: r.pitch,
        stance: STANCE_ID[r.stance] ?? 0, alive: aliveOf(r.id, r.alive ? 1 : 0), w: r.weapon, ads: r.ads ? 1 : 0, sprint: r.sprint ? 1 : 0,
      });
    }
    // projectiles in flight (not smoke canisters / decoys sitting on the ground)
    const projs = [];
    for (const p of g.projectiles.list) {
      if (p.smoking || p.decoyActive) continue;
      projs.push({ id: p.id, o: p.owner, k: p.kind, ty: p.type || '', p: [p.pos.x, p.pos.y, p.pos.z] });
    }
    this.frames.push({ t, players, projs });
    const cut = t - KEEP;
    while (this.frames.length && this.frames[0].t < cut) this.frames.shift();
    for (const list of [this.shots, this.booms]) while (list.length && list[0].t < cut) list.shift();
    // a team's best play has had its tail recorded: keep its footage
    if (!this.frozen) {
      for (let team = 0; team < 2; team++) {
        const p = this.pending[team];
        if (p && t >= p.capAt) { this.clips[team] = this.clip(p); this.pending[team] = null; }
      }
    }
  }

  shot(from, origin, ends, w) { this.shots.push({ t: this.g.time, from, w, o: origin.clone(), e: ends.map((v) => v.clone()) }); }
  boom(pos, radius) { this.booms.push({ t: this.g.time, pos: pos.clone(), radius }); }
  // remote players are drawn 0.1 s behind the network, so line the kill up with what was on screen
  kill(m) {
    const g = this.g, team = m.kt ?? (m.killer === g.myId ? g.myTeam : g.remotes.get(m.killer)?.team);
    const k = { t: g.time + 0.1, killer: m.killer, victim: m.victim, w: m.w, head: m.head, team, kn: m.kn };
    if (m.kn === undefined) return;
    this.kills.set(m.kn, k);
    // the server says this kill makes a new best play for the killer's team: keep the footage once its tail is in
    if (Array.isArray(m.bp) && (team === 0 || team === 1)) {
      const kills = m.bp.map((kn) => this.kills.get(kn));
      if (kills.every(Boolean)) this.pending[team] = { kns: m.bp.slice(), kills, capAt: k.t + AFTER + 0.3 };
    }
  }

  // copy a play's stretch out of the rolling history (frames and shot records are never changed once made, so the
  // clip shares them)
  clip(p) {
    const from = p.kills[0].t - leadIn(p.kills) - 0.6, to = p.capAt;
    const inside = (x) => x.t >= from && x.t <= to;
    return { kns: p.kns, kills: p.kills, rec: { frames: this.frames.filter(inside), shots: this.shots.filter(inside), booms: this.booms.filter(inside), recording: false } };
  }

  // The play named by the server at match end (kill serials) and the footage to replay it from:
  // {kills, rec, live} (live: still in the rolling history, its tail not recorded yet: the caller freezes the
  // recorder), or null when we have no footage of it (joined later, or not enough history before it).
  playFor(kns) {
    if (!Array.isArray(kns) || !kns.length) return null;
    const same = (p) => p && p.kns.length === kns.length && p.kns.every((kn, i) => kn === kns[i]);
    const usable = (kills, rec) => rec.frames.length > 0 && rec.frames[0].t <= kills[0].t - 1
      && rec.frames.some((f) => f.players.some((q) => q.id === kills[0].killer));
    for (let team = 0; team < 2; team++) {
      const p = this.pending[team], c = this.clips[team];
      if (same(p)) return usable(p.kills, this) ? { kills: p.kills, rec: this, live: true } : null;
      if (same(c)) return usable(c.kills, c.rec) ? { kills: c.kills, rec: c.rec, live: false } : null;
    }
    return null;
  }
}

export class KillcamPlayer {
  // play = {kills: [...], rec} from KillcamRecorder.playFor (one killer; kills in time order)
  constructor(game, play) {
    const rec = play.rec, kills = play.kills;
    this.g = game; this.rec = rec; this.kills = kills;
    this.killer = kills[0].killer;
    this.lastKill = kills[kills.length - 1];
    this.t0 = Math.max(rec.frames[0].t, kills[0].t - leadIn(kills));
    this.t1 = this.lastKill.t + AFTER;
    this.t = this.t0;
    this.done = false;
    this.ghosts = new Map();       // player id -> {r: RemotePlayer, line: [...], w: [...]}
    this.rag = new Ragdolls(game.scene, game.world);   // the replay's own ragdolls (the victim falls in slow motion)
    this.tracks = new Map();       // projectile id -> {o, k, ty, pts: [{t, p}], mesh}
    this.shots = []; this.booms = [];
    this.si = 0; this.bi = 0;
    this.seen = this.t0 - 0.5;     // recorded data up to this time has been taken in
    this.ingest();
    this.killerGhost = this.ghosts.get(this.killer);
    this.projs = kills.map((k) => projectileOf(k.w));
    this.follows = kills.map(() => null);   // per kill: the projectile track that caused it, once found
    this.chaseOf = null;           // the track the camera is riding now
    // killer's weapon in first person
    this.vm = new THREE.Group();
    game.vmScene.add(this.vm);
    this.vmWeapon = '';
    this.kick = 0;
    this.chasePos = null;
  }

  // Take in recorded frames, shots and explosions newer than what we have (the recorder keeps adding the tail).
  ingest() {
    const rec = this.rec, lim = this.t1 + 0.5, from = this.seen;
    let newest = from;
    for (const f of rec.frames) {
      if (f.t <= from || f.t > lim) continue;
      newest = Math.max(newest, f.t);
      for (const p of f.players) {
        let gh = this.ghosts.get(p.id);
        if (!gh) {
          const r = new RemotePlayer(this.g.scene, p.id, p.name, p.team);
          r.ragdolls = this.rag;
          r.tag.spr.visible = false;
          r.alive = !!p.alive; r.pos.set(p.p[0], p.p[1], p.p[2]);
          gh = { r, line: [], w: [] };
          this.ghosts.set(p.id, gh);
        }
        gh.line.push({ t: f.t, p: new THREE.Vector3(p.p[0], p.p[1], p.p[2]), yaw: p.yaw, pitch: p.pitch, stance: p.stance, alive: p.alive });
        gh.w.push({ t: f.t, w: p.w, ads: p.ads, sprint: p.sprint });
      }
      for (const q of f.projs || []) {
        let tr = this.tracks.get(q.id);
        if (!tr) { tr = { o: q.o, k: q.k, ty: q.ty, pts: [], mesh: null }; this.tracks.set(q.id, tr); }
        tr.pts.push({ t: f.t, p: new THREE.Vector3(q.p[0], q.p[1], q.p[2]) });
      }
    }
    for (const s of rec.shots) if (s.t > from && s.t <= lim && s.t >= this.t0) this.shots.push(s);
    for (const b of rec.booms) if (b.t > from && b.t <= lim && b.t >= this.t0) this.booms.push(b);
    this.seen = newest;
    if (this.killerGhost === undefined) this.killerGhost = this.ghosts.get(this.killer);
  }

  // The killer's projectile that caused a kill: theirs, the right kind, and gone (exploded) closest to the kill.
  findProjectile(kill, proj) {
    if (!proj) return null;
    let best = null, bestGap = Infinity;
    for (const tr of this.tracks.values()) {
      if (tr.o !== kill.killer || tr.k !== proj.kind || tr.pts.length < 2) continue;
      if (proj.type && tr.ty !== proj.type) continue;
      const end = tr.pts[tr.pts.length - 1].t;
      const gap = Math.abs(end - kill.t);
      if (end < kill.t - 2 || end > kill.t + 0.4) continue;
      if (gap < bestGap) { bestGap = gap; best = tr; }
    }
    return best;
  }

  // position (and flight direction) of a track at time t
  trackAt(tr, t, outPos, outDir) {
    const pts = tr.pts;
    let i = 0;
    while (i < pts.length - 2 && pts[i + 1].t < t) i++;
    const a = pts[i], b = pts[Math.min(i + 1, pts.length - 1)];
    const k = b.t > a.t ? THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    outPos.lerpVectors(a.p, b.p, k);
    if (outDir) {
      outDir.subVectors(b.p, a.p);
      if (outDir.lengthSq() < 1e-6 && i > 0) outDir.subVectors(a.p, pts[i - 1].p);
      if (outDir.lengthSq() < 1e-6) outDir.set(0, 0, -1);
      outDir.normalize();
    }
  }

  trackMesh(tr) {
    if (tr.mesh) return tr.mesh;
    let m;
    if (tr.k === 'grenade' && GRENADES[tr.ty]) m = buildGrenade(GRENADES[tr.ty]);
    else if (tr.k === 'rocket') {
      m = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x4a5236 }));
      body.rotation.x = Math.PI / 2; m.add(body);
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb050 }));
      glow.position.z = 0.28; m.add(glow);
    } else m = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshStandardMaterial({ color: 0xc8a24a }));
    this.g.scene.add(m);
    tr.mesh = m;
    return m;
  }

  // recorded weapon/ads state at time t
  stateAt(gh, t) {
    let s = gh.w[0];
    for (const x of gh.w) { if (x.t <= t) s = x; else break; }
    return s;
  }

  setViewWeapon(id) {
    if (id === this.vmWeapon) return;
    this.vmWeapon = id;
    this.vm.clear();
    const def = WEAPONS[id];
    if (!def) return;
    const gun = buildGun(def);
    gun.add(buildArms(def, gun.userData.info, gun));
    this.vm.add(gun);
    this.vmInfo = gun.userData.info;
    this.vmDef = def;
  }

  update(dt) {
    if (this.done) return;
    const g = this.g;
    this.ingest();
    const kills = this.kills, n = kills.length;
    for (let i = 0; i < n; i++) if (!this.follows[i] && this.projs[i]) this.follows[i] = this.findProjectile(kills[i], this.projs[i]);
    // slow motion through the moment of the last kill (for a projectile: its impact), and briefly through the others
    const impactOf = (i) => (this.follows[i] ? this.follows[i].pts[this.follows[i].pts.length - 1].t : kills[i].t);
    const last = impactOf(n - 1);
    let rate = 1;
    if (this.t > last - 0.9 && this.t < last + 0.35) rate = 0.35;
    else for (let i = 0; i < n - 1; i++) { const im = impactOf(i); if (this.t > im - 0.3 && this.t < im + 0.2) rate = 0.6; }
    const prev = this.t;
    // don't run ahead of the footage (the tail is still being recorded)
    this.t = Math.min(this.t1, this.t + dt * rate, Math.max(this.seen, prev));
    const sdt = Math.max(0, this.t - prev);

    // each victim's ragdoll takes its killing hit (worked out until the moment it dies; their next kill in the play)
    const kg = this.ghosts.get(this.killer), hits = new Map();
    for (const k of kills) if (k.t >= this.t - 0.5 && !hits.has(k.victim)) hits.set(k.victim, k);
    for (const [id, k] of hits) {
      const vg = this.ghosts.get(id);
      if (vg?.r.alive && g.deathPush) vg.r.deathHit = g.deathPush(vg.r.pos, kg?.r.pos, k.w, k.head);
    }
    for (const gh of this.ghosts.values()) {
      gh.r.buffer = gh.line;                          // (the animation code may trim its buffer; keep the full timeline)
      const s = this.stateAt(gh, this.t);
      gh.r.setWeapon(s.w); gh.r.sprint = s.sprint; gh.r.ads = s.ads;
      gh.r.update(sdt, this.t + 0.1);                // remote players render 0.1 s behind "now"
    }
    this.rag.update(sdt);
    // projectiles in flight at this moment
    const tp = new THREE.Vector3(), td = new THREE.Vector3();
    for (const tr of this.tracks.values()) {
      const inAir = this.t >= tr.pts[0].t && this.t <= tr.pts[tr.pts.length - 1].t;
      if (!inAir) { if (tr.mesh) tr.mesh.visible = false; continue; }
      const m = this.trackMesh(tr);
      this.trackAt(tr, this.t, tp, td);
      m.visible = true; m.position.copy(tp);
      if (tr.k === 'rocket') m.lookAt(tp.clone().sub(td));
      else if (tr.k === 'grenade') { m.rotation.x += sdt * 8; m.rotation.z += sdt * 5; }
    }

    const k = this.killerGhost;
    const f = this.followAt(this.t);
    if (f !== this.chaseOf) { this.chaseOf = f; this.chasePos = null; }
    const following = !!f;
    if (k) k.r.model.visible = !following ? false : k.r.alive || k.r.fall < 1.5;   // see the killer once the camera leaves them
    if (following) {
      // ride behind the projectile; after impact, hold there looking at the blast
      const end = f.pts[f.pts.length - 1];
      const t = Math.min(this.t, end.t);
      this.trackAt(f, t, tp, td);
      const flat = new THREE.Vector3(td.x, 0, td.z);
      if (flat.lengthSq() < 1e-4) flat.set(0, 0, -1);
      flat.normalize();
      const want = tp.clone().addScaledVector(flat, -CHASE_BACK).add(new THREE.Vector3(0, CHASE_UP, 0));
      if (!this.chasePos) this.chasePos = want.clone();
      else this.chasePos.lerp(want, Math.min(1, sdt * 12 + (this.t <= end.t ? 0.35 : 0)));
      // don't put the camera inside a wall
      const back = this.chasePos.clone().sub(tp);
      const hit = g.world.raycast(tp, back.clone().normalize(), back.length());
      g.camera.position.copy(hit ? tp.clone().addScaledVector(back.normalize(), Math.max(0.3, hit.t - 0.2)) : this.chasePos);
      g.camera.lookAt(this.t <= end.t ? tp.clone().addScaledVector(td, 2) : end.p);
      this.vm.visible = false;
      g.camera.fov = g.baseVFov(); g.camera.updateProjectionMatrix();
    } else if (k) {
      // camera = the killer's eyes
      this.vm.visible = true;
      const st = this.stateAt(k, this.t);
      const stanceIdx = ['stand', 'crouch', 'slide', 'prone', 'mantle'].indexOf(k.r.stance);
      g.camera.position.set(k.r.pos.x, k.r.pos.y + EYE[Math.max(0, stanceIdx)], k.r.pos.z);
      g.camera.rotation.set(k.r.pitch, k.r.yaw, 0);
      this.setViewWeapon(st.w);
      // simple viewmodel: hip or aimed, kicks on each shot
      if (this.vmInfo) {
        const a = Math.max(0, Math.min(1, st.ads || 0));
        const hip = new THREE.Vector3(0.15, -0.17, -0.3), ads = new THREE.Vector3(0, -this.vmInfo.sightY, -0.22);
        this.vm.position.lerpVectors(hip, ads, a * a * (3 - 2 * a));
        this.kick *= Math.exp(-sdt * 16);
        this.vm.position.z += this.kick;
        this.vm.rotation.set(this.kick * 3, 0, 0);
      }
      // zoom like the killer did
      const zoom = 1 + ((this.vmDef?.adsFov ?? 1) - 1) * Math.max(0, Math.min(1, st.ads || 0));
      g.camera.fov = g.baseVFov() / zoom; g.camera.updateProjectionMatrix();
      g.vmCam.fov = 56 - 10 * Math.min(1, st.ads || 0); g.vmCam.updateProjectionMatrix();
    }

    // replay shots and explosions that happened in this slice
    while (this.si < this.shots.length && this.shots[this.si].t <= this.t) {
      const s = this.shots[this.si++];
      if (s.t < prev) continue;
      const def = WEAPONS[s.w];
      const fromKiller = s.from === this.killer && !following;
      const o = fromKiller ? g.camera.position.clone().add(new THREE.Vector3(0, -0.12, 0)).addScaledVector(g.camera.getWorldDirection(new THREE.Vector3()), 0.6) : s.o;
      for (const e of s.e) g.effects.tracer(o, e, 0.06);
      g.effects.muzzle(o, def?.sound?.suppressed ? 0.3 : 1);
      g.audio.gunshot(def?.sound, fromKiller ? undefined : o, !fromKiller);
      if (fromKiller) this.kick += def?.recoil?.kick ?? 0.02;
    }
    while (this.bi < this.booms.length && this.booms[this.bi].t <= this.t) {
      const b = this.booms[this.bi++];
      g.effects.explosion(b.pos, b.radius);
      g.audio.explosion(b.pos, b.radius / 6);
    }

    if (this.t >= this.t1 || (this.t >= this.seen && !this.rec.recording && this.t >= this.lastKill.t)) this.done = true;
  }

  // The projectile track the camera rides at time t, or null for the killer's eyes: from launch until a little after
  // impact (to the end of the replay if no kill comes after it). With two in the air, the later launch wins.
  followAt(t) {
    let best = null;
    for (const f of new Set(this.follows)) {
      if (!f || t < f.pts[0].t) continue;
      const end = f.pts[f.pts.length - 1].t;
      let next = Infinity;
      for (let i = 0; i < this.kills.length; i++) if (this.follows[i] !== f && this.kills[i].t > end + 0.4) next = Math.min(next, this.kills[i].t);
      const hold = next === Infinity ? Infinity : Math.max(end + 0.3, Math.min(end + 1.0, next - 1.2));
      if (t <= hold && (!best || f.pts[0].t > best.pts[0].t)) best = f;
    }
    return best;
  }

  dispose() {
    this.rag.dispose();
    for (const gh of this.ghosts.values()) gh.r.dispose();
    this.ghosts.clear();
    for (const tr of this.tracks.values()) if (tr.mesh) this.g.scene.remove(tr.mesh);
    this.tracks.clear();
    this.g.vmScene.remove(this.vm);
  }
}
