// Scope glint: when an enemy aims down a magnified scope (sniper scope or combat scope) roughly at you, a lens flare shows on the
// front of their scope. It brightens and grows the more directly they're aimed at you, so you can spot a sniper
// before they fire. Walls and cover hide it (it's depth-tested like everything else).
import * as THREE from './three.js';
import { WEAPONS } from './weapons.js';

const FULL = Math.cos(1.5 * Math.PI / 180);     // aimed this close at you: full glint
const NONE = Math.cos(14 * Math.PI / 180);      // further off than this: no glint
const LENS = 0.42;                              // scope objective lens, metres ahead of the shooter's eye

// Star flare: soft halo, bright core, six short spikes and one long diagonal streak.
function flareTexture() {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), m = S / 2;
  g.globalCompositeOperation = 'lighter';
  let r = g.createRadialGradient(m, m, 0, m, m, m);
  r.addColorStop(0, 'rgba(255,255,255,0.55)'); r.addColorStop(0.25, 'rgba(235,240,255,0.22)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, S, S);
  r = g.createRadialGradient(m, m, 0, m, m, S * 0.07);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, S, S);
  const ray = (angle, len, width, alpha) => {
    g.save(); g.translate(m, m); g.rotate(angle);
    const lg = g.createLinearGradient(-len, 0, len, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.5, `rgba(255,255,255,${alpha})`); lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg;
    g.beginPath(); g.moveTo(-len, 0); g.lineTo(0, -width); g.lineTo(len, 0); g.lineTo(0, width); g.closePath(); g.fill();
    g.restore();
  };
  for (let i = 0; i < 3; i++) ray(Math.PI / 2 + i * Math.PI / 3, S * 0.22, 2.2, 0.95);   // six-point star
  ray(-0.42, S * 0.5, 1.4, 0.55);                                                       // long streak
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ScopeGlints {
  constructor(scene) {
    this.scene = scene;
    this.tex = null;
    this.sprites = new Map();      // remote id -> sprite
  }

  sprite(id) {
    let s = this.sprites.get(id);
    if (!s) {
      this.tex ||= flareTexture();
      s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.tex, color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true,
        depthWrite: false, fog: false, toneMapped: false,
      }));
      s.renderOrder = 5;
      this.scene.add(s);
      this.sprites.set(id, s);
    }
    return s;
  }

  // remotes: the game's remote players; eye: the local camera position; myTeam: our team (null = everyone's an enemy)
  update(remotes, eye, myTeam, time) {
    const seen = new Set();
    const dir = new THREE.Vector3(), toEye = new THREE.Vector3(), lens = new THREE.Vector3();
    for (const r of remotes.values()) {
      const def = r.def || WEAPONS[r.weapon];
      const sight = def?.sight;
      if (!r.alive || !r.ads || r.sprint || (sight !== 'sniper' && sight !== 'scope') || (myTeam !== null && r.team === myTeam)) continue;
      // their aim, from yaw / pitch (same convention as the local player: yaw 0 faces -z, pitch up is positive)
      const cp = Math.cos(r.pitch);
      dir.set(-Math.sin(r.yaw) * cp, Math.sin(r.pitch), -Math.cos(r.yaw) * cp);
      lens.copy(r.head()).addScaledVector(dir, LENS);
      toEye.copy(eye).sub(lens);
      const dist = toEye.length();
      if (dist < 3) continue;
      const k = THREE.MathUtils.smoothstep(dir.dot(toEye.divideScalar(dist)), NONE, FULL);
      if (k <= 0.01) continue;
      const s = this.sprite(r.id);
      seen.add(r.id);
      // nudge toward the viewer so their own head and gun don't hide it; keep a similar size on screen at any range
      s.position.copy(lens).addScaledVector(toEye, 0.25);
      const twinkle = 0.85 + 0.15 * Math.sin(time * 9 + r.id * 1.7);
      const size = (0.35 + dist * 0.045) * (0.45 + 0.55 * k) * twinkle * (sight === 'scope' ? 0.8 : 1);   // combat scope: a bit smaller
      s.scale.set(size * 1.6, size, 1);
      s.material.opacity = Math.min(1, 0.25 + 0.85 * k) * twinkle;
      s.visible = true;
    }
    for (const [id, s] of this.sprites) {
      if (seen.has(id)) continue;
      if (!remotes.has(id)) { this.scene.remove(s); s.material.dispose(); this.sprites.delete(id); } else s.visible = false;
    }
  }

  clear() {
    for (const s of this.sprites.values()) { this.scene.remove(s); s.material.dispose(); }
    this.sprites.clear();
  }
}
