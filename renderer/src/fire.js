// Fire: burning patches on the ground (Molotov cocktails, the White Phosphorus killstreak) and the flames drawn on
// anyone who is burning.
//
// A patch burns for `time` seconds. Its owner's client hurts the owner's enemies standing in it (and the owner, for
// a Molotov they walked into), sending ordinary 'hit' messages with `burn` / `dps` so the server keeps them burning
// for a moment after they step out. The server owns the burning itself (damage over time, credited to whoever set
// it); see GameServer.ignite in server.js.
import * as THREE from './three.js';

const FIRE_LIGHTS = 3;     // pooled fire-patch lights (see Fires)
let fireTex = null;
export function getFireTex() {
  if (fireTex) return fireTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 40, 2, 32, 34, 30);
  r.addColorStop(0, 'rgba(255,240,180,1)'); r.addColorStop(0.35, 'rgba(255,150,40,0.85)'); r.addColorStop(1, 'rgba(200,40,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  fireTex = new THREE.CanvasTexture(c);
  return fireTex;
}

// A small bundle of flickering flame sprites (for a burning player, centred on their body)
export function makeFlames(count = 5, spread = 0.35, size = 0.55) {
  const g = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: getFireTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    s.userData = { ox: (Math.random() - 0.5) * spread * 2, oy: Math.random() * 1.4, oz: (Math.random() - 0.5) * spread * 2, ph: Math.random() * 6, size };
    g.add(s);
  }
  return g;
}
export function animateFlames(g, t) {
  for (const s of g.children) {
    const u = s.userData, k = 0.75 + 0.35 * Math.sin(t * 11 + u.ph) + 0.15 * Math.sin(t * 23 + u.ph * 2);
    s.position.set(u.ox, u.oy + 0.15 * Math.sin(t * 7 + u.ph), u.oz);
    s.scale.set(u.size * k, u.size * k * 1.5, 1);
    s.material.opacity = Math.min(1, 0.55 + 0.4 * k);
  }
}

export class Fires {
  constructor(game) {
    this.g = game;
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.zones = [];
    // A few lights, always in the scene, lent each frame to the patches nearest the camera (one light per patch
    // would change the light count, and three.js recompiles every lit material when it does: White Phosphorus
    // used to freeze the game for half a second).
    this.lights = [];
    for (let i = 0; i < FIRE_LIGHTS; i++) {
      const l = new THREE.PointLight(0xff7a2a, 0, 12, 2);
      game.scene.add(l);
      this.lights.push(l);
    }
  }

  clear() {
    for (const z of this.zones) this.remove(z);
    this.zones = [];
    for (const l of this.lights) l.intensity = 0;
  }

  remove(z) {
    this.root.remove(z.group);
    z.group.traverse((o) => { if (o.material) o.material.dispose?.(); });
  }

  // A patch of fire. o: {pos, radius, time, dps, w, owner, team, bot, local, burn}
  add(o) {
    const g = this.g;
    // settle on the ground below (a bottle that hit a wall burns at its foot)
    const pos = o.pos.clone();
    const down = g.world.raycast(pos.clone().add(new THREE.Vector3(0, 0.6, 0)), new THREE.Vector3(0, -1, 0), 8);
    if (down) pos.y = down.point.y + 0.02;
    const z = { ...o, pos, t: 0, tick: 0, group: new THREE.Group() };
    z.group.position.copy(pos);
    const n = Math.round(6 + o.radius * 4);
    z.flames = makeFlames(n, o.radius * 0.8, 0.9);
    for (const s of z.flames.children) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * o.radius * 0.9;
      s.userData.ox = Math.cos(a) * r; s.userData.oz = Math.sin(a) * r; s.userData.oy = 0.35 + Math.random() * 0.3;
    }
    z.group.add(z.flames);
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(o.radius, 24), new THREE.MeshBasicMaterial({ color: 0x1a120c, transparent: true, opacity: 0.55, depthWrite: false }));
    scorch.rotation.x = -Math.PI / 2; scorch.position.y = 0.03; z.group.add(scorch);
    this.root.add(z.group);
    this.zones.push(z);
    g.audio.explosion(pos, 0.25);
    return z;
  }

  update(dt) {
    const g = this.g;
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.t += dt;
      const fade = Math.min(1, (z.time - z.t) / 1.0, z.t / 0.3);
      if (z.t >= z.time) { this.remove(z); this.zones.splice(i, 1); continue; }
      animateFlames(z.flames, g.time);
      for (const s of z.flames.children) s.material.opacity *= Math.max(0, fade);
      z.glow = (5 + Math.sin(g.time * 13 + z.pos.x) * 1.5) * Math.max(0, fade);
      if (!z.local) continue;
      // owner's client: whoever stands in it burns
      z.tick -= dt;
      if (z.tick > 0) continue;
      z.tick = 0.25;
      const dmg = z.dps * 0.25;
      for (const t of g.ks.enemiesOf(z.team)) if (this.inside(z, t.pos)) this.hurt(z, t, dmg);
      // a Molotov hurts whoever threw it too
      if (z.selfHarm && !z.bot && g.player.alive && this.inside(z, g.player.pos)) g.damageSelf(dmg, z.w, 'explosive');
    }
    // the pooled lights go to the nearest patches; the rest stay dark
    const cam = g.camera.position;
    const near = this.zones.length <= FIRE_LIGHTS ? this.zones
      : [...this.zones].sort((a, b) => a.pos.distanceToSquared(cam) - b.pos.distanceToSquared(cam)).slice(0, FIRE_LIGHTS);
    this.lights.forEach((l, i) => {
      const z = near[i];
      if (!z) { l.intensity = 0; return; }
      l.position.set(z.pos.x, z.pos.y + 1, z.pos.z); l.distance = z.radius * 4; l.intensity = z.glow || 0;
    });
  }

  // a smoke cloud smothers any fire patch it covers (it dies out over half a second)
  extinguish(pos, radius) {
    for (const z of this.zones) {
      if (Math.hypot(z.pos.x - pos.x, z.pos.z - pos.z) < radius + z.radius * 0.5 && Math.abs(z.pos.y - pos.y) < 4) z.time = Math.min(z.time, z.t + 0.5);
    }
  }

  inside(z, p) {
    return Math.abs(p.y - z.pos.y) < 1.6 && Math.hypot(p.x - z.pos.x, p.z - z.pos.z) < z.radius;
  }

  hurt(z, target, dmg) {
    const g = this.g;
    if (target.kind === 'dummy') { g.applyBulletDamage(target, dmg, false, z.w, target.center(), { burn: z.burn, dps: 14 }); return; }
    if (g.mode !== 'mp') return;
    g.net?.send({ t: 'hit', target: target.id, dmg: +dmg.toFixed(1), head: false, w: z.w, burn: z.burn, dps: 14, ...(z.bot ? { bot: z.bot } : {}) });
  }
}
