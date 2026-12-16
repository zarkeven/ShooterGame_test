// Transient visual effects: tracers, impact marks, muzzle flashes, explosions, smoke screens.
import * as THREE from './three.js';

function radialTexture(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function smokeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  for (let i = 0; i < 40; i++) {
    const r = 15 + Math.random() * 30, px = 64 + (Math.random() - 0.5) * 50, py = 64 + (Math.random() - 0.5) * 50;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const LIGHT_POOL = 6;      // pooled flash lights (see the constructor)

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.decals = [];
    this.smokes = [];
    this.flashTex = radialTexture('rgba(255,240,200,1)', 'rgba(255,150,40,0)');
    this.fireTex = radialTexture('rgba(255,220,140,1)', 'rgba(255,80,10,0)');
    this.smokeTex = smokeTexture();
    this.decalGeo = new THREE.PlaneGeometry(0.07, 0.07);
    this.decalMat = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.sparkMat = new THREE.SpriteMaterial({ map: this.flashTex, color: 0xffd28a, blending: THREE.AdditiveBlending, depthWrite: false });
    this.bloodMat = new THREE.SpriteMaterial({ map: radialTexture('rgba(150,10,10,1)', 'rgba(90,0,0,0)'), depthWrite: false });
    this.tracerMat = new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0.85 });
    // Flash lights (explosions, flashbangs, muzzle flashes) come from a fixed pool that always stays in the scene,
    // dark when idle. Adding or removing a light changes the light count, and three.js then recompiles every lit
    // material: a freeze of half a second or more when lots of blasts happen at once.
    this.lights = [];
    for (let i = 0; i < LIGHT_POOL; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 1, 2);
      scene.add(l);
      this.lights.push({ l, left: 0, token: 0 });
    }
  }

  // light up a pooled point light for `life` seconds (it fades out); takes over the one with the least time left
  light(pos, color, intensity, distance, life) {
    let s = this.lights[0];
    for (const x of this.lights) if (x.left < s.left) s = x;
    s.token++; s.left = life;
    s.l.color.set(color); s.l.distance = distance; s.l.position.copy(pos); s.l.intensity = intensity;
    this.items.push({ slot: s, token: s.token, life, max: life, kind: 'plight', intensity });
  }

  tracer(from, to, life = 0.06, color) {
    const g = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const l = new THREE.Line(g, this.tracerMat.clone());
    if (color) l.material.color.set(color);           // incendiary / dragon's breath: orange
    this.scene.add(l);
    this.items.push({ obj: l, life, max: life, kind: 'tracer' });
  }

  impact(point, normal, blood = false) {
    if (blood) {
      const s = new THREE.Sprite(this.bloodMat.clone()); s.position.copy(point); s.scale.setScalar(0.35);
      this.scene.add(s); this.items.push({ obj: s, life: 0.25, max: 0.25, kind: 'puff', grow: 1.6 });
      return;
    }
    const d = new THREE.Mesh(this.decalGeo, this.decalMat);
    d.position.copy(point).addScaledVector(normal, 0.003);
    d.lookAt(point.clone().add(normal));
    this.scene.add(d);
    this.decals.push(d);
    if (this.decals.length > 250) { const old = this.decals.shift(); this.scene.remove(old); }
    const s = new THREE.Sprite(this.sparkMat.clone()); s.position.copy(point).addScaledVector(normal, 0.03); s.scale.setScalar(0.18);
    this.scene.add(s); this.items.push({ obj: s, life: 0.07, max: 0.07, kind: 'puff', grow: 1 });
    const dust = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, color: 0x9a948a, transparent: true, opacity: 0.5, depthWrite: false }));
    dust.position.copy(point).addScaledVector(normal, 0.08); dust.scale.setScalar(0.25);
    this.scene.add(dust); this.items.push({ obj: dust, life: 0.5, max: 0.5, kind: 'puff', grow: 2.2, vel: normal.clone().multiplyScalar(0.6) });
  }

  // world-space muzzle flash (used for remote players); viewmodel has its own
  muzzle(pos, scale = 1) {
    const s = new THREE.Sprite(this.sparkMat.clone());
    s.position.copy(pos); s.scale.setScalar(0.45 * scale);
    this.scene.add(s); this.items.push({ obj: s, life: 0.05, max: 0.05, kind: 'puff', grow: 1 });
    this.light(pos, 0xffb060, 6, 8, 0.05);
  }

  explosion(pos, radius = 6) {
    const fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fireTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    fire.position.copy(pos); fire.scale.setScalar(radius * 0.4);
    this.scene.add(fire); this.items.push({ obj: fire, life: 0.35, max: 0.35, kind: 'puff', grow: 2.2 });
    this.light(pos.clone().setY(pos.y + 0.5), 0xff9a40, 40, radius * 4, 0.3);
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, color: 0x3a3632, transparent: true, opacity: 0.75, depthWrite: false }));
      s.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 1.5, Math.random() * 1.2, (Math.random() - 0.5) * 1.5));
      s.scale.setScalar(1.2 + Math.random());
      this.scene.add(s);
      const v = new THREE.Vector3((Math.random() - 0.5) * 3, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 3);
      this.items.push({ obj: s, life: 1.6 + Math.random(), max: 2.2, kind: 'puff', grow: 2.6, vel: v });
    }
    // scorch
    const sc = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.25, 16), new THREE.MeshBasicMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    sc.rotation.x = -Math.PI / 2; sc.position.set(pos.x, pos.y - 0.1 + 0.01, pos.z);
    this.scene.add(sc); this.items.push({ obj: sc, life: 20, max: 20, kind: 'fade' });
  }

  flash(pos) {
    this.light(pos, 0xffffff, 80, 30, 0.15);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.copy(pos); s.scale.setScalar(4);
    this.scene.add(s); this.items.push({ obj: s, life: 0.15, max: 0.15, kind: 'puff', grow: 1.5 });
  }

  smoke(pos, duration = 18, radius = 7) {
    const cloud = { pos: pos.clone(), sprites: [], t: 0, duration, radius };
    for (let i = 0; i < 46; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, color: 0xc9c9c9, transparent: true, opacity: 0, depthWrite: false }));
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius * 0.85;
      s.userData.target = new THREE.Vector3(pos.x + Math.cos(a) * r, pos.y + 0.6 + Math.random() * 3.2, pos.z + Math.sin(a) * r);
      s.position.copy(pos);
      s.scale.setScalar(3 + Math.random() * 2.5);
      this.scene.add(s);
      cloud.sprites.push(s);
    }
    this.smokes.push(cloud);
    return cloud;
  }

  // Is the segment a->b blocked by smoke? (used for AI/visibility hints only)
  inSmoke(p) {
    for (const c of this.smokes) {
      if (c.t > 1.5 && c.t < c.duration - 2 && p.distanceTo(c.pos) < c.radius) return true;
    }
    return false;
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life -= dt;
      const k = Math.max(0, it.life / it.max);
      if (it.kind === 'plight') {
        // (a newer flash may have taken this light over: then leave it alone)
        const mine = it.slot.token === it.token;
        if (mine) { it.slot.l.intensity = it.intensity * k; it.slot.left = Math.max(0, it.life); }
        if (it.life <= 0) { if (mine) it.slot.l.intensity = 0; this.items.splice(i, 1); }
        continue;
      }
      if (it.kind === 'tracer') it.obj.material.opacity = k * 0.85;
      else if (it.kind === 'puff') {
        it.obj.material.opacity = k * (it.obj.material.userData.base ?? 1);
        if (it.grow) it.obj.scale.multiplyScalar(1 + dt * it.grow);
        if (it.vel) { it.obj.position.addScaledVector(it.vel, dt); it.vel.multiplyScalar(1 - dt * 1.5); }
      } else if (it.kind === 'light') it.obj.intensity = it.intensity * k;
      else if (it.kind === 'fade') it.obj.material.opacity = Math.min(0.6, k * 3);
      if (it.life <= 0) {
        this.scene.remove(it.obj);
        if (it.obj.geometry && it.kind === 'tracer') it.obj.geometry.dispose();
        if (it.obj.material && it.kind !== 'light') it.obj.material.dispose?.();
        this.items.splice(i, 1);
      }
    }
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const c = this.smokes[i];
      for (const sp of c.sprites) sp.visible = !this.smokeHidden;     // a thermal scope sees straight through smoke
      c.t += dt;
      const fadeIn = Math.min(1, c.t / 1.5), fadeOut = Math.min(1, (c.duration - c.t) / 3);
      const a = Math.max(0, Math.min(fadeIn, fadeOut)) * 0.92;
      for (const s of c.sprites) {
        s.position.lerp(s.userData.target, Math.min(1, dt * 1.2));
        s.material.opacity = a;
        s.material.rotation += dt * 0.05;
      }
      if (c.t >= c.duration) {
        for (const s of c.sprites) { this.scene.remove(s); s.material.dispose(); }
        this.smokes.splice(i, 1);
      }
    }
  }

  clear() {
    for (const it of this.items) if (it.obj) this.scene.remove(it.obj);
    for (const s of this.lights) { s.l.intensity = 0; s.left = 0; s.token++; }
    for (const d of this.decals) this.scene.remove(d);
    for (const c of this.smokes) for (const s of c.sprites) this.scene.remove(s);
    this.items = []; this.decals = []; this.smokes = [];
  }
}
