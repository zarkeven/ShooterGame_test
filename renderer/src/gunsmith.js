// Gunsmith: the full-screen attachment screen (opened from the loadout). The gun sits in the middle as a 3D model you
// can drag to turn and scroll to zoom; the eight attachment slots sit around it; picking a slot opens a list of what
// fits, and hovering an option previews it on the model and in the stat bars. At most MAX_ATT attachments per gun.
//
// open({id, att, className, canTest, onChange(att), onClose(), onTest()}) — att is edited in place through onChange.
import * as THREE from './three.js';
import { WEAPONS, CATEGORIES } from './weapons.js';
import { ATT_CATS, ATTACHMENTS, MAX_ATT, optionsFor, gunDef, cleanAtt, encodeAtt } from './attachments.js';
import { buildGun } from './models.js';

const $ = (id) => document.getElementById(id);
const clamp = (v) => Math.max(0, Math.min(100, v));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// slot boxes, MW-style: a row above the gun and a row below it
const TOP = ['muzzle', 'laser', 'optic', 'stock'];
const BOTTOM = ['grip', 'light', 'mag', 'ammo'];
const CAT = Object.fromEntries(ATT_CATS.map((c) => [c.key, c]));

// Six 0-100 ratings for the bars. Rough, but they move the right way for every attachment.
export function gunRatings(d) {
  if (!d?.dmg) return null;
  const perShot = d.dmg[0] * (d.pellets || 1);
  const semi = d.modes?.length === 1 && d.modes[0] === 'semi';
  return {
    accuracy: clamp(100 - d.hip * 7.5 - d.ads * 25 - (d.pellets > 1 ? d.spread * 6 : 0)),
    damage: clamp(100 * Math.sqrt(perShot / 160)),
    range: clamp(((d.falloff ? d.falloff[1][0] : d.range[1]) / 70) * 100),
    rate: clamp((d.rpm / 1100) * 100 * (semi ? 0.8 : 1)),
    mobility: clamp((d.move - 0.72) / 0.4 * 55 + (0.6 - d.adsTime) / 0.45 * 30 + (0.5 - (d.sprintToFire || 0.3)) / 0.35 * 15),
    control: clamp(100 - d.recoil.v * 26 - d.recoil.h * 14),
  };
}
const RATING_LABELS = { accuracy: 'Accuracy', damage: 'Damage', range: 'Range', rate: 'Fire Rate', mobility: 'Mobility', control: 'Control' };

export class Gunsmith {
  constructor() {
    this.el = $('gunsmith');
    this.canvas = $('gs-canvas');
    this.models = new Map();     // attachment code -> built model (reused while hovering back and forth)
    this.view = { yaw: 0.22, pitch: 0.12, dist: 1, target: 1 };
    this.open_ = false;
    this.bindInput();
  }

  init() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    const s = this.scene = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xdde6f0, 0x3a342e, 2.0));
    const key = new THREE.DirectionalLight(0xfff2e0, 3.4); key.position.set(-1.5, 2.2, 1.2); s.add(key);
    const fill = new THREE.DirectionalLight(0x9fb6d0, 0.9); fill.position.set(2, 0.6, 1.5); s.add(fill);
    const rim = new THREE.DirectionalLight(0xd8a443, 1.6); rim.position.set(0.5, 1, -2.5); s.add(rim);
    // a soft floor shadow under the gun
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    s.add(this.shadow);
    this.pivot = new THREE.Group(); s.add(this.pivot);
    this.cam = new THREE.PerspectiveCamera(28, 1, 0.01, 30);
  }

  bindInput() {
    let drag = null;
    this.canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; this.canvas.setPointerCapture(e.pointerId); });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.view.yaw += (e.clientX - drag.x) * 0.008;
      this.view.pitch = Math.max(-0.9, Math.min(0.9, this.view.pitch + (e.clientY - drag.y) * 0.006));
      drag = { x: e.clientX, y: e.clientY };
    });
    this.canvas.addEventListener('pointerup', () => { drag = null; });
    this.canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.view.target = Math.max(0.45, Math.min(1.8, this.view.target * (e.deltaY > 0 ? 1.1 : 0.9))); }, { passive: false });
    $('gs-back').onclick = () => this.back();
    $('gs-clear').onclick = () => { this.att = {}; this.changed(); };
    $('gs-test').onclick = () => { if (this.opts.canTest) { this.close(); this.opts.onTest?.(); } };
    $('gs-reset').onclick = () => { this.view.yaw = 0.22; this.view.pitch = 0.12; this.view.target = 1; };
  }

  get isOpen() { return this.open_; }

  open(opts) {
    this.opts = opts;
    this.id = opts.id;
    this.att = cleanAtt(opts.id, opts.att);
    this.picking = null; this.hover = undefined;
    this.init();
    this.open_ = true;
    this.el.classList.remove('hidden');
    this.view.yaw = 0.22; this.view.pitch = 0.12; this.view.target = 1; this.view.dist = 1.25;
    $('gs-test').disabled = !opts.canTest;
    $('gs-test').title = opts.canTest ? '' : 'Not during a match';
    $('gs-test').querySelector('small').textContent = opts.canTest ? 'equips this class' : 'not during a match';
    this.render();
    this.setModel();
    cancelAnimationFrame(this.raf);
    let last = performance.now();
    const loop = (now) => {
      if (!this.open_) return;
      this.frame(Math.min(0.05, (now - last) / 1000)); last = now;
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  // Esc / Back: close the option list first, then the gunsmith
  back() {
    if (this.picking) { this.picking = null; this.hover = undefined; this.setModel(); this.render(); return; }
    this.close();
    this.opts.onClose?.();
  }

  close() {
    this.open_ = false;
    cancelAnimationFrame(this.raf);
    this.el.classList.add('hidden');
  }

  changed() {
    this.att = cleanAtt(this.id, this.att);
    this.opts.onChange?.({ ...this.att });
    this.setModel();
    this.render();
  }

  // the attachments being shown: the build, or the build with the hovered option swapped in
  shownAtt() {
    if (!this.picking || this.hover === undefined) return this.att;
    const a = { ...this.att };
    if (this.hover) a[this.picking] = this.hover; else delete a[this.picking];
    return a;
  }

  setModel() {
    const att = this.shownAtt(), code = encodeAtt(cleanAtt(this.id, att)) || '-';
    const key = this.id + '|' + code;
    let m = this.models.get(key);
    if (!m) {
      const obj = buildGun(gunDef(this.id, att));
      obj.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
      obj.position.sub(center);
      m = { obj, size: Math.max(size.z, size.y * 1.6, 0.3), h: size.y };
      if (this.models.size > 80) this.models.clear();
      this.models.set(key, m);
    }
    if (this.cur) this.pivot.remove(this.cur.obj);
    this.cur = m;
    this.pivot.add(m.obj);
    this.shadow.position.y = -m.h / 2 - 0.02;
    this.shadow.scale.set(m.size * 0.5, m.size * 1.15, 1);
    this.view.size = m.size;
  }

  frame(dt) {
    const r = this.renderer, c = this.canvas;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.floor(w * devicePixelRatio) || c.height !== Math.floor(h * devicePixelRatio)) {
      r.setPixelRatio(devicePixelRatio); r.setSize(w, h, false);
      this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    }
    const v = this.view;
    v.dist += (v.target - v.dist) * Math.min(1, dt * 10);
    // the gun lies along Z with the muzzle at -Z; seen from -X the muzzle points left (like the reference screen)
    // the gun sits in the space left of the stats column (shifted 185 px left) and fills about half of it
    const off = 185;
    this.cam.setViewOffset(w, h, off, 0, w, h);
    const t = Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2));
    const d = Math.max((v.size || 0.6) / 2 / (t * this.cam.aspect) / (0.55 * (w - 2 * off) / w), 0.25) * v.dist;
    this.cam.position.set(-Math.cos(v.yaw) * Math.cos(v.pitch) * d, Math.sin(v.pitch) * d, Math.sin(v.yaw) * Math.cos(v.pitch) * d);
    this.cam.lookAt(0, -0.01, 0);
    r.render(this.scene, this.cam);
  }

  // ---------------------------------------------------------------- the HTML around the model
  render() {
    const id = this.id, w = WEAPONS[id], att = this.att;
    const n = Object.keys(att).length;
    $('gs-class').textContent = this.opts.className || '';
    $('gs-name').textContent = w.name;
    $('gs-kind').textContent = (CATEGORIES[w.cat] || '').replace(/s$/, '').toUpperCase() + (w.ref ? ` · ${w.ref}` : '');
    $('gs-count').innerHTML = `<b>${n}/${MAX_ATT}</b> attachments ` + Array.from({ length: MAX_ATT }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
    const slot = (k) => {
      const opts = optionsFor(id, k), pick = att[k], c = CAT[k];
      const cls = ['gs-slot', pick ? 'set' : '', !opts.length ? 'na' : '', this.picking === k ? 'open' : ''].join(' ');
      const val = !opts.length ? 'Not available' : pick ? ATTACHMENTS[k][pick].name : stockName(id, k);
      return `<button class="${cls}" data-cat="${k}"${opts.length ? '' : ' disabled'}><span>${c.label}</span><b>${esc(val)}</b><i></i></button>`;
    };
    $('gs-top').innerHTML = TOP.map(slot).join('');
    $('gs-bottom').innerHTML = BOTTOM.map(slot).join('');
    for (const b of this.el.querySelectorAll('.gs-slot')) b.onclick = () => { this.picking = this.picking === b.dataset.cat ? null : b.dataset.cat; this.hover = undefined; this.setModel(); this.render(); };
    this.renderPicker();
    this.renderStats();
  }

  renderPicker() {
    const el = $('gs-picker');
    const k = this.picking;
    if (!k) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const id = this.id, cur = this.att[k] || '';
    const full = Object.keys(this.att).length >= MAX_ATT && !cur;
    const item = (opt, name, desc) => {
      const sel = opt === cur, blocked = full && opt && !sel;
      return `<button data-opt="${opt}" class="${sel ? 'sel' : ''} ${blocked ? 'blocked' : ''}"><span>${esc(name)}${sel ? '<em>equipped</em>' : ''}</span><small>${esc(desc)}</small></button>`;
    };
    let h = `<h4>${CAT[k].label}</h4>`;
    if (full) h += `<div class="gs-full">${MAX_ATT}/${MAX_ATT} attachments: remove one to fit another</div>`;
    h += item('', stockName(id, k), 'Stock. Frees up a slot.');
    for (const o of optionsFor(id, k)) h += item(o, ATTACHMENTS[k][o].name, ATTACHMENTS[k][o].desc);
    el.innerHTML = h;
    for (const b of el.querySelectorAll('button')) {
      const o = b.dataset.opt;
      b.onmouseenter = () => { if (this.hover !== o) { this.hover = o; this.setModel(); this.renderStats(); } };
      b.onclick = () => {
        if (b.classList.contains('blocked')) { const f = el.querySelector('.gs-full'); f?.classList.remove('shake'); void f?.offsetWidth; f?.classList.add('shake'); return; }
        if (o) this.att[k] = o; else delete this.att[k];
        this.picking = null; this.hover = undefined;
        this.changed();
      };
    }
    el.onmouseleave = () => { this.hover = undefined; this.setModel(); this.renderStats(); };
  }

  // bars: the build compared with the stock gun, or (while hovering an option) the option compared with the build
  renderStats() {
    const id = this.id, cur = gunDef(id, this.att);
    const hovering = this.picking && this.hover !== undefined;
    const ref = hovering ? cur : WEAPONS[id], show = hovering ? gunDef(id, this.shownAtt()) : cur;
    const a = gunRatings(ref), b = gunRatings(show);
    let h = `<h4>${hovering ? 'Compared with your build' : 'Compared with the stock gun'}</h4>`;
    if (a && b) {
      for (const key of Object.keys(RATING_LABELS)) {
        const lo = Math.min(a[key], b[key]), hi = Math.max(a[key], b[key]);
        const up = b[key] > a[key] + 0.5, down = b[key] < a[key] - 0.5;
        h += `<div class="gs-bar"><span>${RATING_LABELS[key]}</span><div><i style="width:${lo}%"></i>${up ? `<i class="up" style="width:${hi - lo}%"></i>` : ''}${down ? `<i class="down" style="width:${hi - lo}%"></i>` : ''}</div></div>`;
      }
    } else h += '<div class="gs-note">No firing stats for this weapon.</div>';
    // the numbers that matter, with what changed
    const facts = [];
    const f = (label, x, y, fmt, better) => {
      if (x == null || y == null) return;
      const dif = Math.abs(x - y) > 1e-6, good = better === 'up' ? y > x : y < x;
      facts.push(`<span class="${dif ? (good ? 'up' : 'down') : ''}">${label} <b>${fmt(y)}</b></span>`);
    };
    if (show.dmg) {
      f('Damage', ref.dmg[0], show.dmg[0], (v) => Math.round(v) + (show.pellets > 1 ? `×${show.pellets}` : ''), 'up');
      f('Range', ref.range[1], show.range[1], (v) => Math.round(v) + ' m', 'up');
      f('Mag', ref.mag, show.mag, (v) => v, 'up');
      f('Reload', ref.reload ?? ref.perShell, show.reload ?? show.perShell, (v) => v.toFixed(2) + ' s', 'down');
      f('ADS', ref.adsTime, show.adsTime, (v) => Math.round(v * 1000) + ' ms', 'down');
      f('Hip spread', ref.hip, show.hip, (v) => v.toFixed(1) + '°', 'down');
      f('Recoil', ref.recoil.v, show.recoil.v, (v) => v.toFixed(2), 'down');
      f('Move', ref.move, show.move, (v) => Math.round(v * 100) + '%', 'up');
      facts.push(`<span class="${show.modes.join() !== ref.modes.join() ? 'down' : ''}">Modes <b>${show.modes.join(' · ').toUpperCase()}</b></span>`);
    }
    $('gs-stats').innerHTML = h + `<div class="gs-facts">${facts.join('')}</div>`;
  }
}

function stockName(id, k) {
  if (k === 'optic') return 'Iron Sights';
  if (k === 'ammo') return WEAPONS[id].cat === 'shotgun' ? 'Buckshot' : 'Standard Rounds';
  if (k === 'mag') return 'Standard Mag';
  if (k === 'stock') return 'Standard Stock';
  return 'None';
}
