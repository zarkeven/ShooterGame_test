// Lasers and weapon lights (the Laser / Light attachments, def.laser / def.light) as seen in the world:
// - your own laser beam and dot, and your weapon light: ONE spotlight that is always in the scene and dark when your
//   gun has no light (adding a light at runtime would recompile every material: see CLAUDE.md);
// - everyone else's: their beam and dot, and for lights a lens glare and a faint cone. An enemy's Weapon Light
//   pointed at you dazzles you (a white bloom centred on it) while you look into it.
// Beams start at the emitters on the gun models (info.laserAt / info.lightAt, from models.js).
import * as THREE from './three.js';

const V = () => new THREE.Vector3();
const aimDir = (yaw, pitch, out) => out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,0.85)'); g.addColorStop(0.45, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// what each light does: your own spotlight, and how others see it
const LIGHTS = {
  torch: { intensity: 16, distance: 48, angle: 0.3, glare: 1, cone: 7, dazzle: 35, seen: 110 },
  low: { intensity: 7, distance: 24, angle: 0.42, glare: 0.45, cone: 4, dazzle: 0, seen: 45 },
};

export class TacGear {
  constructor(game) {
    this.g = game;
    const scene = game.scene;
    this.spot = new THREE.SpotLight(0xfff1d6, 0, 40, 0.3, 0.55, 1);
    this.spot.castShadow = false;
    scene.add(this.spot, this.spot.target);
    const tex = dotTexture();
    const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
    this.mats = {
      red: new THREE.LineBasicMaterial({ color: 0xff2a1a, opacity: 0.5, ...add }),
      ir: new THREE.LineBasicMaterial({ color: 0xb8ffb8, opacity: 0.45, ...add }),
      redDot: new THREE.SpriteMaterial({ map: tex, color: 0xff3020, ...add }),
      irDot: new THREE.SpriteMaterial({ map: tex, color: 0xc8ffc8, ...add }),
      glare: new THREE.SpriteMaterial({ map: tex, color: 0xfff4dc, ...add }),
      cone: new THREE.MeshBasicMaterial({ color: 0xfff1d6, opacity: 0.045, side: THREE.DoubleSide, ...add }),
    };
    // a cone with its tip at the origin, opening along -Z, unit length and radius
    this.coneGeo = new THREE.ConeGeometry(1, 1, 18, 1, true);
    this.coneGeo.translate(0, -0.5, 0); this.coneGeo.rotateX(Math.PI / 2);
    this.rigs = new Map();             // 'me' or a remote id -> {line, dot, glare, cone}
    this.tmp = { a: V(), b: V(), d: V(), f: V(), r: V(), u: V() };
  }

  rig(key) {
    let r = this.rigs.get(key);
    if (r) return r;
    const s = this.g.scene;
    const geo = new THREE.BufferGeometry().setFromPoints([V(), V()]);
    r = {
      line: new THREE.Line(geo, this.mats.red),
      dot: new THREE.Sprite(this.mats.redDot),
      glare: new THREE.Sprite(this.mats.glare),
      cone: new THREE.Mesh(this.coneGeo, this.mats.cone),
    };
    r.line.frustumCulled = false;
    for (const o of [r.line, r.dot, r.glare, r.cone]) { o.visible = false; o.renderOrder = 5; s.add(o); }
    this.rigs.set(key, r);
    return r;
  }

  hide(r) { r.line.visible = r.dot.visible = r.glare.visible = r.cone.visible = false; }

  // a laser from `from` along `dir` to the first wall (or 150 m); ir = the green night-vision look
  beam(r, from, dir, ir) {
    const hit = this.g.world.raycast(from, dir, 150);
    const end = hit ? hit.point : this.tmp.b.copy(from).addScaledVector(dir, 150);
    const p = r.line.geometry.attributes.position;
    p.setXYZ(0, from.x, from.y, from.z); p.setXYZ(1, end.x, end.y, end.z); p.needsUpdate = true;
    r.line.geometry.computeBoundingSphere();
    r.line.material = ir ? this.mats.ir : this.mats.red;
    r.line.visible = true;
    r.dot.visible = !!hit;
    if (hit) {
      r.dot.material = ir ? this.mats.irDot : this.mats.redDot;
      r.dot.position.copy(hit.point).addScaledVector(dir, -0.03);
      const d = hit.point.distanceTo(this.g.camera.position);
      r.dot.scale.setScalar(0.05 + d * 0.006);
    }
  }

  update(dt) {
    const g = this.g, cam = g.camera, t = this.tmp;
    let dazzle = 0, dazzleAt = null;
    if (!g.mode) { this.spot.intensity = 0; for (const r of this.rigs.values()) this.hide(r); this.setDazzle(0); return; }

    // ---- you
    const pl = g.player, w = g.weapons, def = w.def;
    const me = this.rig('me');
    const live = pl.alive && !g.killcam && def;
    const fwd = cam.getWorldDirection(t.f), right = t.r.set(1, 0, 0).applyQuaternion(cam.quaternion), up = t.u.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const ads = w.adsT || 0, lowered = (w.sprintT || 0) > 0.5 || w.busyT > 0;
    const L = live && LIGHTS[def.light];
    if (L) {
      this.spot.intensity = lowered ? L.intensity * 0.5 : L.intensity;
      this.spot.distance = L.distance; this.spot.angle = L.angle;
      this.spot.position.copy(cam.position).addScaledVector(right, 0.12 * (1 - ads)).addScaledVector(up, -0.1);
      this.spot.target.position.copy(cam.position).addScaledVector(fwd, 20);
      this.spot.target.updateMatrixWorld();
    } else this.spot.intensity = 0;
    const myLaser = live && def.laser && !lowered && (def.laser === 'tac' || (def.laser === 'aim' && ads > 0.5) || (def.laser === 'ir' && g.nvOn));
    if (myLaser) {
      // from just under / right of the eye (where the gun is) to whatever the crosshair is on
      const from = t.a.copy(cam.position).addScaledVector(right, 0.1 * (1 - ads)).addScaledVector(up, -0.085 + 0.05 * ads).addScaledVector(fwd, 0.4);
      const hit = g.world.raycast(cam.position, fwd, 150);
      const to = hit ? hit.point : t.b.copy(cam.position).addScaledVector(fwd, 150);
      const dir = t.d.copy(to).sub(from).normalize();
      this.beam(me, from, dir, def.laser === 'ir');
    } else this.hide(me);
    me.glare.visible = me.cone.visible = false;

    // ---- everyone else
    const seen = new Set(['me']);
    for (const r of g.remotes.values()) {
      seen.add(r.id);
      const rd = r.def, info = r.gun?.userData.info;
      const rig = (rd?.laser || rd?.light) ? this.rig(r.id) : this.rigs.get(r.id);
      if (!rig) continue;
      if (!r.alive || !r.model.visible || !info || !rd || r.sprint) { this.hide(rig); continue; }
      const dir = aimDir(r.yaw, r.pitch, t.d);
      // laser
      const showL = info.laserAt && (rd.laser === 'tac' || (rd.laser === 'aim' && r.ads) || (rd.laser === 'ir' && g.nvOn));
      if (showL) this.beam(rig, info.laserAt.getWorldPosition(t.a), dir, rd.laser === 'ir');
      else { rig.line.visible = false; rig.dot.visible = false; }
      // light: a faint cone always; glare (and dazzle, for an enemy's Weapon Light) when it points at you
      const LL = info.lightAt && LIGHTS[rd.light];
      if (!LL) { rig.glare.visible = rig.cone.visible = false; continue; }
      const lp = info.lightAt.getWorldPosition(t.b);
      rig.cone.visible = true;
      rig.cone.position.copy(lp);
      rig.cone.lookAt(t.a.copy(lp).sub(dir));          // (lookAt points +Z at the target: the cone opens along -Z)
      rig.cone.scale.set(LL.cone * 0.3, LL.cone * 0.3, LL.cone);
      const toMe = t.a.copy(cam.position).sub(lp), d = toMe.length();
      const facing = toMe.dot(dir) / Math.max(d, 1e-3);
      const visible = facing > 0.72 && d < LL.seen && g.world.lineOfSight(lp, cam.position);
      rig.glare.visible = visible;
      if (visible) {
        const k = Math.pow((facing - 0.72) / 0.28, 2);
        rig.glare.position.copy(lp).addScaledVector(dir, 0.06);
        rig.glare.scale.setScalar((0.12 + d * 0.045) * (0.25 + 1.6 * k) * LL.glare);
        if (LL.dazzle && pl.alive && r.team !== g.myTeam && facing > 0.9 && d < LL.dazzle) {
          const a = Math.pow((facing - 0.9) / 0.1, 1.5) * (1 - d / LL.dazzle);
          if (a > dazzle) { dazzle = a; dazzleAt = lp.clone(); }
        }
      }
    }
    for (const [k, rig] of this.rigs) if (!seen.has(k)) { this.hide(rig); }
    this.setDazzle(dazzle, dazzleAt);
  }

  // the dazzle: a white bloom over the screen, centred where the light is
  setDazzle(a, at) {
    this.el ||= Object.assign(document.createElement('div'), { id: 'dazzle' });
    if (!this.el.parentNode) document.getElementById('hud')?.appendChild(this.el);
    if (a < 0.02 || !at) { this.el.style.opacity = 0; return; }
    const p = at.project(this.g.camera);
    const x = (p.x * 0.5 + 0.5) * 100, y = (-p.y * 0.5 + 0.5) * 100;
    this.el.style.background = `radial-gradient(circle at ${x.toFixed(1)}% ${y.toFixed(1)}%, rgba(255,251,238,1) 0, rgba(255,250,235,.85) 6%, rgba(255,248,230,.35) 22%, rgba(255,248,230,0) 55%)`;
    this.el.style.opacity = Math.min(0.85, a).toFixed(3);
  }
}
