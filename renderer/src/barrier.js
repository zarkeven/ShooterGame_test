// Edge barrier: a yellow holographic "DO NOT ENTER" wall that fades in where the local player walks up to the edge of a
// level-editor level (its invisible edge walls; the background terrain beyond is scenery only). One panel per side,
// centred on the player, fading out towards its ends; the text is pinned to the world so it doesn't slide along with
// you. No lights (see CLAUDE.md: never add lights at runtime).
import * as THREE from './three.js';

const W = 16, H = 5;              // panel size (m)
const NEAR = 1.2, FAR = 5.5;      // fully shown at NEAR m from the edge, gone at FAR
const TILE = 10;                  // metres of wall per repeat of the text texture

function barrierTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  // hazard stripes along the top and bottom
  const band = (y, h) => {
    g.save(); g.beginPath(); g.rect(0, y, c.width, h); g.clip();
    g.fillStyle = 'rgba(255,214,40,0.9)';
    for (let x = -h; x < c.width + h; x += 64) { g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + 32, y + h); g.lineTo(x + 32 + h, y); g.lineTo(x + h, y); g.closePath(); g.fill(); }
    g.restore();
    g.fillStyle = 'rgba(255,214,40,0.9)'; g.fillRect(0, y - 4, c.width, 3); g.fillRect(0, y + h + 1, c.width, 3);
  };
  band(40, 46); band(c.height - 86, 46);
  g.font = '900 120px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(255,214,40,0.55)'; g.fillStyle = 'rgba(255,226,70,1)';
  g.strokeText('DO NOT ENTER', c.width / 2, c.height / 2 + 4);
  g.fillText('DO NOT ENTER', c.width / 2, c.height / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const VERT = /* glsl */`
  varying vec2 vUv; varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const FRAG = /* glsl */`
  uniform sampler2D map; uniform float uAlpha, uTime, uAlongX, uY0;
  varying vec2 vUv; varying vec3 vWorld;
  void main() {
    float along = uAlongX > 0.5 ? vWorld.x : vWorld.z;
    vec2 tuv = vec2(along / ${TILE.toFixed(1)}, (vWorld.y - uY0) / ${H.toFixed(1)});
    vec4 tex = texture2D(map, tuv);
    float ends = 1.0 - smoothstep(0.25, 1.0, abs(vUv.x - 0.5) * 2.0);
    float tb = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.94, 1.0, vUv.y));
    float scan = 0.78 + 0.22 * sin(vWorld.y * 55.0 - uTime * 7.0);
    float flick = 0.9 + 0.1 * sin(uTime * 23.0 + along * 0.7);
    // a faint hex-ish grid fills the panel so it reads as a wall, not floating words
    vec2 gp = vec2(along, vWorld.y) * 2.2;
    float grid = max(smoothstep(0.9, 1.0, abs(fract(gp.x) - 0.5) * 2.0), smoothstep(0.9, 1.0, abs(fract(gp.y + uTime * 0.15) - 0.5) * 2.0));
    vec3 col = vec3(1.0, 0.82, 0.12);
    float a = (tex.a * 0.95 + grid * 0.22 + 0.06) * ends * tb * scan * flick * uAlpha;
    gl_FragColor = vec4(col * (0.6 + tex.a * 0.6), a);
  }`;

export class EdgeBarrier {
  constructor(scene) {
    this.tex = null;
    this.panels = [];
    this.scene = scene;
    this.time = 0;
  }
  build() {
    this.tex = barrierTexture();
    const geo = new THREE.PlaneGeometry(W, H);
    // west, east (planes along z), north/south (along x); each faces into the level
    for (const side of ['w', 'e', 's', 'n']) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: this.tex }, uAlpha: { value: 0 }, uTime: { value: 0 }, uAlongX: { value: side === 's' || side === 'n' ? 1 : 0 }, uY0: { value: 0 } },
        vertexShader: VERT, fragmentShader: FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.rotation.y = side === 'w' ? Math.PI / 2 : side === 'e' ? -Math.PI / 2 : side === 'n' ? Math.PI : 0;
      m.visible = false; m.frustumCulled = false; m.renderOrder = 5;
      m.userData.side = side;
      this.scene.add(m);
      this.panels.push(m);
    }
  }
  // edge: {x0, z0, x1, z1} of the playable area, or null (built-in maps); pos: the player's feet, or null (dead)
  update(dt, edge, pos) {
    this.time += dt;
    if (!edge || !pos) { for (const m of this.panels) m.visible = false; return; }
    if (!this.panels.length) this.build();
    for (const m of this.panels) {
      const s = m.userData.side;
      const d = s === 'w' ? pos.x - edge.x0 : s === 'e' ? edge.x1 - pos.x : s === 's' ? pos.z - edge.z0 : edge.z1 - pos.z;
      const a = 1 - Math.min(1, Math.max(0, (d - NEAR) / (FAR - NEAR)));
      m.visible = a > 0.01;
      if (!m.visible) continue;
      const y0 = pos.y - 1;
      if (s === 'w' || s === 'e') m.position.set(s === 'w' ? edge.x0 : edge.x1, y0 + H / 2, Math.min(edge.z1, Math.max(edge.z0, pos.z)));
      else m.position.set(Math.min(edge.x1, Math.max(edge.x0, pos.x)), y0 + H / 2, s === 's' ? edge.z0 : edge.z1);
      const u = m.material.uniforms;
      u.uAlpha.value = a * a * (3 - 2 * a); u.uTime.value = this.time; u.uY0.value = y0;
    }
  }
  hide() { for (const m of this.panels) m.visible = false; }
}
