// Zombies mode (co-op): the horde's AI, run on the host's client like the bots (bots.js), on the same navigation
// grid and A*. The server keeps a pool of zombie bots (snapshot b = 2) and says when one comes in ('bot_zspawn':
// health, speed kind); the host picks where (out of every survivor's sight) and confirms with a respawn. A zombie
// runs at the nearest survivor (A* path, straight at them once close and in clear view) and claws them: the swipe
// winds up for WINDUP s (sent as ads = 1, so everyone sees it coming) and lands as a {t: 'hit', w: 'claw'} the
// server checks like any other hit (server.js applyDamage, Z_CLAW). Survivors shoot them with the normal hit path.
import * as THREE from './three.js';
import { Player, playerHitboxes } from './player.js';
import { BotManager } from './bots.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rand = (a, b) => a + Math.random() * (b - a);
// speed kinds (server zSpeed): moveMult on the player controller's walk / sprint speed, turn rate (rad/s)
const KINDS = [
  { mult: 0.42, sprint: false, turn: 4 },     // shambler, ~2.1 m/s
  { mult: 0.8, sprint: false, turn: 6 },      // jogger, ~4 m/s
  { mult: 0.8, sprint: true, turn: 8 },       // runner, ~6 m/s (a survivor sprints 7.5)
  { mult: 0.78, sprint: true, tac: true, turn: 10 },   // tactical sprinter, ~7.8 m/s: outruns your sprint
];
const ATTACK_RANGE = 1.35;    // starts a swipe this close (horizontal, m)
const HIT_RANGE = 2.0;        // ...which lands if you're still this close when it comes down
export const WINDUP = 0.42;   // seconds from the wind-up to the blow (zombiemodel.js animates the same)
const RECOVER = 0.8;          // seconds after a blow before the next wind-up
const CLAW = [30, 32, 35, 35];   // damage per blow, by kind (server caps it at Z_CLAW)
const CHASE_DIRECT = 7;       // m: closer than this, in clear view and walkable, they come straight at you
const SEPARATE = 0.65;        // m: zombies push apart when closer than this
const PLANS_PER_FRAME = 3;    // A* searches per frame for the whole horde (the rest wait a frame)
const STANCE = { stand: 0, crouch: 1, slide: 2, prone: 3, mantle: 4 };
const NOPE = () => ({ fwd: 0, right: 0, sprint: false, sprintTapped: false, jump: false, jumpPressed: false, crouchPressed: false, crouchHeld: false, pronePressed: false });

class Zombie {
  constructor(mgr, id, name, team) {
    this.mgr = mgr; this.g = mgr.g;
    this.id = id; this.name = name; this.team = team; this.zombie = true;
    this.player = new Player();
    this.player.alive = false;
    this.alive = false;
    this.order = null;               // {hp, spd} from the server: come in as soon as we can
    this.kind = KINDS[0]; this.spd = 0;
    this.target = null; this.retargetT = 0;
    this.path = null; this.goal = null; this.replanT = 0;
    this.swingT = -1; this.cd = 0;
    this.stuckT = 0; this.lostT = 0; this.lastPos = V();
    // fields BotManager's hear / onDamaged / onExplosion / reset / markDead touch
    this.blindT = 0; this.slowT = 0; this.aimErr = 0; this.reactT = 0; this.perceiveT = 0; this.respawnT = 0; this.heard = null;
  }

  eye() { return this.player.eyePos(); }
  hitboxes() { return this.alive ? playerHitboxes(this.player.pos, this.player.stance, this.player.yaw) : []; }

  spawn() {
    const o = this.order;
    const sp = this.mgr.zombieSpawn();
    if (!sp) return;
    this.order = null;
    this.spd = o.spd | 0; this.kind = KINDS[this.spd] || KINDS[0];
    this.player.spawn(sp.p, sp.yaw);
    this.alive = true;
    this.target = null; this.path = null; this.goal = null; this.swingT = -1; this.cd = 0.5;
    this.stuckT = 0; this.lostT = 0; this.blindT = 0; this.slowT = 0; this.retargetT = 0;
    this.lastPos.copy(this.player.pos);
    this.g.net?.send({ t: 'respawn', bot: this.id, p: sp.p.toArray() });
  }

  update(dt) {
    const g = this.g, mgr = this.mgr;
    if (!this.alive) {
      if (this.order && g.phase === 'playing') this.spawn();
      return;
    }
    const pl = this.player;
    const input = NOPE();
    if (g.phase !== 'playing') {
      pl.update(dt, input, { world: g.world, moveMult: 1, canSprint: false, toggleCrouch: false });
      this.sendState();
      return;
    }
    this.cd -= dt;
    this.blindT = Math.max(0, this.blindT - dt);
    this.slowT = Math.max(0, this.slowT - dt);

    // the nearest survivor (by straight line; re-picked twice a second)
    this.retargetT -= dt;
    if (this.retargetT <= 0 || (this.target && !this.target.alive)) {
      this.retargetT = rand(0.4, 0.7);
      let best = null, bd = Infinity;
      for (const e of mgr.survivors) {
        const d = e.pos.distanceToSquared(pl.pos) + (Math.abs(e.pos.y - pl.pos.y) > 2 ? 40 : 0);
        if (d < bd) { bd = d; best = e; }
      }
      if (best !== this.target) this.path = null;
      this.target = best;
    }
    const t = this.target;
    let moveDir = null, lookYaw = pl.yaw;
    if (t) {
      const dx = t.pos.x - pl.pos.x, dz = t.pos.z - pl.pos.z, dy = t.pos.y - pl.pos.y, flat = Math.hypot(dx, dz);
      // ---------------- the swipe
      if (this.swingT >= 0) {
        this.swingT += dt;
        if (this.swingT >= WINDUP) {
          this.swingT = -1; this.cd = RECOVER;
          const chest = pl.pos.clone().add(V(0, 1.3, 0));
          if (t.alive && flat < HIT_RANGE && Math.abs(dy) < 1.6 && g.world.lineOfSight(chest, t.center())) {
            g.net?.send({ t: 'hit', bot: this.id, target: t.id, dmg: CLAW[this.spd] ?? 30, head: false, w: 'claw' });
          }
        }
      } else if (this.cd <= 0 && this.blindT <= 0 && flat < ATTACK_RANGE && Math.abs(dy) < 1.4) this.swingT = 0;

      // ---------------- the chase
      const near = flat < CHASE_DIRECT && Math.abs(dy) < 1.0 && this.blindT <= 0;
      let direct = false;
      if (near) {
        const a = mgr.nav.nodeAt(pl.pos), b = mgr.nav.nodeAt(t.pos);
        direct = a >= 0 && b >= 0 && mgr.nav.lineWalkable(a, b) && g.world.lineOfSight(this.eye(), t.head());
      }
      if (direct) {
        this.path = null;
        if (flat > 0.8) moveDir = V(dx, 0, dz).normalize();
      } else {
        // follow an A* path to them, replanned every so often or when they've moved well away from its end
        this.replanT -= dt;
        const stale = !this.path || this.replanT <= 0 || (this.goal && this.goal.distanceTo(t.pos) > Math.max(3, flat * 0.25));
        if (stale && mgr.plans > 0) {
          mgr.plans--;
          this.goal = t.pos.clone();
          this.path = mgr.nav.path(pl.pos, this.goal) || [];
          this.replanT = rand(1.2, 2.2);
        }
        if (this.path) {
          while (this.path.length && Math.hypot(this.path[0].x - pl.pos.x, this.path[0].z - pl.pos.z) < 0.7 && Math.abs(this.path[0].y - pl.pos.y) < 1.0) this.path.shift();
          const wp = this.path[0];
          if (wp) {
            moveDir = V(wp.x - pl.pos.x, 0, wp.z - pl.pos.z).normalize();
            const f = Math.hypot(wp.x - pl.pos.x, wp.z - pl.pos.z);
            if (wp.climb && wp.y - pl.pos.y > 0.5 && f < 1.6) input.jumpPressed = pl.onGround;
            if (wp.crouch || (this.path[1]?.crouch && f < 1.2)) { input.crouchHeld = true; if (pl.stance === 'stand') input.crouchPressed = true; }
          } else if (flat > 0.8) moveDir = V(dx, 0, dz).normalize();   // (end of the path: last few steps straight)
        }
      }
      lookYaw = moveDir && flat > 1.5 ? Math.atan2(-moveDir.x, -moveDir.z) : Math.atan2(-dx, -dz);
    }

    // keep a little apart from each other (so a horde doesn't stack into one body)
    if (moveDir) {
      const push = V();
      for (const o of mgr.bots.values()) {
        if (o === this || !o.alive) continue;
        const ox = pl.pos.x - o.player.pos.x, oz = pl.pos.z - o.player.pos.z, d = Math.hypot(ox, oz);
        if (d < SEPARATE && d > 1e-3 && Math.abs(pl.pos.y - o.player.pos.y) < 1.5) push.x += ox / d * (SEPARATE - d), push.z += oz / d * (SEPARATE - d);
      }
      if (push.lengthSq() > 0) moveDir.addScaledVector(push, 2.5).normalize();
    }

    // stuck on something: hop, side-step, replan; long stuck and nobody near: give up (the server sends another in)
    if (moveDir) {
      if (pl.pos.distanceTo(this.lastPos) < 0.4 * dt * this.kind.mult * 5) this.stuckT += dt; else this.stuckT = Math.max(0, this.stuckT - dt);
      if (this.stuckT > 0.6) {
        input.jumpPressed = pl.onGround && Math.random() < 0.15;
        if (!this.side || Math.random() < 0.02) this.side = Math.random() < 0.5 ? -1 : 1;
        moveDir.applyAxisAngle(V(0, 1, 0), this.side * 0.9);
      }
      if (this.stuckT > 2.5) { this.path = null; this.replanT = 0; }
    }
    const far = !t || t.pos.distanceTo(pl.pos) > 25;
    this.lostT = (this.stuckT > 2 || !moveDir) && far ? this.lostT + dt : 0;
    if (this.lostT > 12 || pl.pos.y < g.world.killY) {
      this.lostT = 0;
      g.net?.send({ t: 'hit', bot: this.id, target: this.id, dmg: 9999, head: false, w: 'fall' });
    }
    this.lastPos.copy(pl.pos);

    // turn at the kind's rate (stunned: slower)
    let d = lookYaw - pl.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const turn = this.kind.turn * (this.slowT > 0 ? 0.3 : 1) * dt;
    pl.yaw += Math.max(-turn, Math.min(turn, d));
    pl.pitch = 0;
    if (moveDir) {
      const f = pl.forward(), r = V(-f.z, 0, f.x);
      input.fwd = moveDir.dot(f); input.right = moveDir.dot(r);
      input.sprint = this.kind.sprint && this.swingT < 0 && input.fwd > 0.7 && this.slowT <= 0;
      // tactical sprinters never run out of it (the controller's double-tap burst, held on)
      if (this.kind.tac) { if (input.sprint && pl.sprinting) { pl.tacSprint = true; pl.tacSprintLeft = 4; } else pl.tacSprint = false; }
    }
    const swinging = this.swingT >= 0;
    pl.update(dt, input, { world: g.world, moveMult: this.kind.mult * (swinging ? 0.5 : 1) * (this.blindT > 0 ? 0.5 : 1), canSprint: true, toggleCrouch: false });
    if (pl.events.includes('vault') && this.path?.length && this.path[0].climb) this.path.shift();
    this.sendState();
  }

  // on the manager's 20 Hz beat: queued for the batched 'bstate' (no gun; ads = mid-swipe, for everyone's animation)
  sendState() {
    if (!this.mgr.beat) return;
    const pl = this.player;
    this.mgr.outbox.push({
      bot: this.id, p: [pl.pos.x, pl.pos.y, pl.pos.z].map((v) => Math.round(v * 100) / 100),
      yaw: Math.round(pl.yaw * 100) / 100, pitch: 0, stance: STANCE[pl.stance] ?? 0, w: '', pr: '',
      ads: this.swingT >= 0 ? 1 : 0, sprint: pl.sprinting ? 1 : 0,
    });
  }
}

export class ZombieManager extends BotManager {
  constructor(game, difficulty = 'normal') {
    super(game, difficulty);
    this.survivors = [];
    this.plans = PLANS_PER_FRAME;
    // where zombies come in: the map's zombie spawns (zombie maps), else every spawn point plus a spread of
    // reachable floor (any map can run Endless)
    const z = game.mapMeta?.zspawns;
    this.spots = z?.length ? z.map(([x, y, zz]) => V(x, y, zz)) : [...game.world.spawns.any.map((s) => s.p.clone()), ...Array.from({ length: 60 }, () => this.nav.center(this.nav.random()))];
    this.spots = this.spots.filter((p) => this.nav.nodeAt(p) >= 0);
    this.edge = !!z?.length;
  }

  // Server snapshot: zombie bots (b = 2) we own; others never exist in this mode.
  sync(players) {
    const seen = new Set();
    for (const s of players) {
      if (s.b !== 2) continue;
      seen.add(s.id);
      let b = this.bots.get(s.id);
      if (!b) { b = new Zombie(this, s.id, s.n, s.tm); this.bots.set(s.id, b); }
      b.team = s.tm;
      if (!s.al && b.alive && this.g.time - (b.spawnedAt ?? 0) > 1) this.markDead(b);
    }
    for (const id of [...this.bots.keys()]) if (!seen.has(id)) this.bots.delete(id);
  }

  markDead(b) { b.alive = false; b.player.alive = false; b.target = null; b.swingT = -1; }

  // the server wants this zombie in
  onOrder(m) {
    const b = this.bots.get(m.bot);
    if (b && !b.alive) b.order = { hp: m.hp | 0, spd: m.spd | 0 };
  }

  // A spot out of every survivor's sight and not on top of them; on zombie maps (edge spawns) the nearest such,
  // elsewhere one at a middling distance, so they arrive soon but not in your face.
  zombieSpawn() {
    const surv = this.survivors, w = this.g.world;
    let best = null, bestScore = -Infinity;
    for (const p of this.spots) {
      let minD = 999, seen = false;
      for (const e of surv) {
        const d = e.pos.distanceTo(p);
        minD = Math.min(minD, d);
        if (!seen && d < 60 && w.lineOfSight(e.head(), p.clone().add(V(0, 1.6, 0)))) seen = true;
      }
      if (minD < (this.edge ? 8 : 16)) continue;
      const score = (seen ? -100 : 0) + (this.edge ? -minD : -Math.abs(minD - 28)) + Math.random() * 12;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (!best) best = this.spots[Math.floor(Math.random() * this.spots.length)];
    if (!best) return null;
    const near = surv[0]?.pos;
    return { p: best.clone().add(V(rand(-0.3, 0.3), 0.05, rand(-0.3, 0.3))), yaw: near ? Math.atan2(-(near.x - best.x), -(near.z - best.z)) : 0 };
  }

  update(dt) {
    this.stateT = (this.stateT ?? 0) - dt;
    this.beat = this.stateT <= 0;
    if (this.beat) this.stateT = 0.05;
    this.plans = PLANS_PER_FRAME;
    this.survivors = this.entities().filter((e) => e.alive && e.team !== 1 && !this.bots.has(e.id));
    for (const b of this.bots.values()) {
      const wasAlive = b.alive;
      b.update(dt);
      if (!wasAlive && b.alive) b.spawnedAt = this.g.time;
    }
    if (this.outbox.length) { this.g.net?.send({ t: 'bstate', s: this.outbox }); this.outbox = []; }
  }

  reset() { for (const b of this.bots.values()) { b.alive = false; b.player.alive = false; b.order = null; } }
}

// ------------------------------------------------------------------ sounds (every client, for the zombies it sees)
// a groan now and then from each one near you, and a hiss + whoosh as one winds up a swipe
export function updateZombieFx(g, dt) {
  const a = g.audio;
  if (!a.ctx) return;
  const me = g.player.pos;
  let groans = 0;
  for (const r of g.remotes.values()) {
    if (!r.zombie || !r.alive) continue;
    const d = r.pos.distanceTo(me);
    if (d > 35) continue;
    r.groanT = (r.groanT ?? rand(1, 6)) - dt;
    if (r.groanT <= 0 && groans < 2) {
      r.groanT = rand(3, 9); groans++;
      const dest = a.out(r.pos.clone().add(V(0, 1.6, 0))), f = rand(70, 110);
      a.tone(dest, { freq: f, to: f * rand(0.6, 0.8), dur: rand(0.6, 1.1), gain: 0.22, type: 'sawtooth' });
      a.noiseBurst(dest, { type: 'bandpass', freq: rand(350, 600), q: 2, gain: 0.18, attack: 0.08, decay: 0.5, dur: 0.8 });
    }
    if (r.ads && !r.swingHeard) {
      const dest = a.out(r.pos.clone().add(V(0, 1.4, 0)));
      a.noiseBurst(dest, { type: 'bandpass', freq: 1800, q: 1.2, gain: 0.3, attack: 0.15, decay: 0.2, dur: 0.4, sweepTo: 700 });
      a.tone(dest, { freq: 140, to: 90, dur: 0.35, gain: 0.18, type: 'sawtooth' });
    }
    r.swingHeard = !!r.ads;
  }
}
