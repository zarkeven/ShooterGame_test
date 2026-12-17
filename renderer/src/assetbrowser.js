// Asset browser (level editor): every placeable piece in one searchable window, each with a rendered thumbnail and a
// large turning preview, so nobody has to guess what a button places. Opened from the palette's "Browse assets" button
// or B. Hovering a piece (or moving to it with the arrow keys) shows it in the preview; clicking it (or Enter) closes
// the browser with it as the editor's place tool, ready to put down.
//
// The editor hands it:
//   items()          -> [{ id, name, group, tags?, src?, note?, removable? }]  (id = an editor tool id; group = its
//                       category; removable: a × on the card calls onRemove(id))
//   prepare(id)      -> Promise (e.g. loads a My models entry from storage before it can be drawn)
//   view(id)         -> THREE.Group: the piece as the editor would place it (the same code builds it, so what you see
//                       is what you get). Its geometry is disposed here unless userData.shared; materials are shared.
//   onPick(id)       -> make it the place tool
//   onImport()       -> import a model file (the header's Import button)
//   variant(id)      -> optional string: when it changes, that piece's thumbnail is drawn again (shapes take the picked surface)
// Two small renderers of its own (thumbnails, preview), made on first open and kept; their scene has its own fixed
// lights, created once (the editor scene's light count is never touched). Thumbnails are cached as data URLs.
import * as THREE from './three.js';
import { escapeHtml } from './hud.js';

const THUMB = 128, PREVIEW = 300;
const RECENT_KEY = 'fp.edRecent', RECENT_MAX = 16;
const $ = (id) => document.getElementById(id);

export class AssetBrowser {
  constructor(hooks) {
    this.h = hooks;
    this.thumbs = new Map();           // id|variant -> data URL (variant: hooks.variant, e.g. the surface shapes get)
    this.queue = []; this.queued = new Set();
    this.cat = 'All'; this.q = ''; this.sel = null;
    this.recent = (() => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } })();
    this.open = false;
  }

  // ------------------------------------------------------------------ rendering
  setup() {
    if (this.scene) return;
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xe6eef6, 0x4a4238, 1.6));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.4); sun.position.set(4, 8, 5); this.scene.add(sun);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.01, 2000);
    const mk = (size, alpha) => {
      const r = new THREE.WebGLRenderer({ antialias: true, alpha, preserveDrawingBuffer: true });
      r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
      r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); r.setSize(size, size);
      return r;
    };
    this.thumbR = mk(THUMB, true);
    this.prevR = mk(PREVIEW, false);
    this.prevR.setClearColor(0x2a3038, 1);
  }
  // places the camera so the whole piece fits, looking at it from the front-left and a little above
  frame(g, yaw, pitch, zoom = 1) {
    const box = new THREE.Box3().setFromObject(g);
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(1, 1, 1));
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(0.05, box.getSize(new THREE.Vector3()).length() / 2);
    const dist = r / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.02 * zoom;
    this.camera.position.set(c.x + Math.sin(yaw) * Math.cos(pitch) * dist, c.y + Math.sin(pitch) * dist, c.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    this.camera.near = Math.max(0.01, dist - r * 2); this.camera.far = dist + r * 2;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(c);
    return box;
  }
  tk(id) { return id + '|' + (this.h.variant?.(id) || ''); }
  dispose(g) { g.traverse((o) => { if (o.isMesh && o.geometry && !o.userData.shared) o.geometry.dispose(); }); }
  async build(id) {
    await this.h.prepare?.(id);
    return this.h.view(id);
  }
  async thumb(id) {
    let g;
    try { g = await this.build(id); } catch (e) { console.warn('Asset thumbnail failed', id, e); return null; }
    if (!g) return null;
    // (the piece in the big preview shares the scene: hidden, or it would show up behind every thumbnail)
    if (this.pg) this.pg.visible = false;
    this.scene.add(g);
    this.frame(g, -0.65, 0.42);
    this.thumbR.render(this.scene, this.camera);
    const url = this.thumbR.domElement.toDataURL('image/png');
    this.scene.remove(g); this.dispose(g);
    if (this.pg) this.pg.visible = true;
    return url;
  }
  // a few thumbnails per frame, the visible cards first (they're queued as they scroll into view)
  pump() {
    if (this.pumping) return;
    this.pumping = true;
    const step = async () => {
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < 14) {
        const id = this.queue.shift(); this.queued.delete(id);
        if (this.thumbs.has(this.tk(id))) continue;
        const url = await this.thumb(id);
        this.thumbs.set(this.tk(id), url || '');
        const img = this.grid?.querySelector(`[data-id="${CSS.escape(id)}"] img`);
        if (img && url) { img.src = url; img.classList.add('ready'); }
      }
      if (this.queue.length && this.open) requestAnimationFrame(step); else this.pumping = false;
    };
    requestAnimationFrame(step);
  }
  want(id, first = false) {
    if (this.thumbs.has(this.tk(id)) || this.queued.has(id)) return;
    this.queued.add(id);
    if (first) this.queue.unshift(id); else this.queue.push(id);
    this.pump();
  }

  // ------------------------------------------------------------------ window
  show() {
    this.setup();
    this.open = true;
    const el = $('ed-assets');
    el.classList.remove('hidden');
    el.innerHTML = `<div class="ab-head"><h3>Assets</h3><input type="search" id="ab-find" placeholder="Search by name, kind or tag…" spellcheck="false"><span id="ab-count"></span>
        <button id="ab-import" title="Your own .obj or .fbx model (for an .obj, pick its .mtl and texture images along with it, Ctrl-click). It goes in My models">Import .obj / .fbx…</button><button id="ab-close" title="Close (Esc)">✕</button></div>
      <div class="ab-body"><div class="ab-cats" id="ab-cats"></div><div class="ab-grid" id="ab-grid"></div>
        <div class="ab-side"><div id="ab-prev"></div><div id="ab-info" class="ed-note">Point at a piece to see it here, click it to place it. Drag the preview to turn it, wheel to zoom.</div></div></div>`;
    this.grid = $('ab-grid');
    $('ab-prev').appendChild(this.prevR.domElement);
    $('ab-find').value = this.q;
    $('ab-find').oninput = () => { this.q = $('ab-find').value; this.renderGrid(); };
    $('ab-close').onclick = () => this.hide();
    $('ab-import').onclick = () => { this.hide(); this.h.onImport?.(); };
    this.wirePreview();
    this.observer?.disconnect();
    this.observer = new IntersectionObserver((ents) => { for (const e of ents) if (e.isIntersecting) this.want(e.target.dataset.id, true); }, { root: this.grid, rootMargin: '200px' });
    this.refresh();
    if (this.sel && this.byId.has(this.sel)) this.select(this.sel); else { this.sel = null; this.clearPreview(); }
    setTimeout(() => $('ab-find')?.focus(), 0);
    this.loop();
  }
  hide() {
    if (!this.open) return;
    this.open = false;
    this.observer?.disconnect();
    this.queue.length = 0; this.queued.clear();
    if (this.pg) { this.scene.remove(this.pg); this.dispose(this.pg); this.pg = null; }
    $('ed-assets').classList.add('hidden');
    $('ed-assets').innerHTML = '';
    this.grid = null;
  }
  toggle() { if (this.open) this.hide(); else this.show(); }
  // the list changed (a model imported or removed, the library loaded): redraw if open
  refresh() {
    if (!this.open) return;
    this.items = this.h.items();
    this.byId = new Map(this.items.map((it) => [it.id, it]));
    this.renderCats(); this.renderGrid();
  }

  matches(it) {
    const q = this.q.trim().toLowerCase();
    if (this.cat === 'Recent' && !this.recent.includes(it.id)) return false;
    if (this.cat !== 'All' && this.cat !== 'Recent' && it.group !== this.cat) return false;
    if (!q) return true;
    const hay = [it.name, it.group, ...(it.tags || [])].join(' ').toLowerCase();
    return q.split(/\s+/).every((w) => hay.includes(w));
  }
  renderCats() {
    const groups = [];
    for (const it of this.items) if (!groups.includes(it.group)) groups.push(it.group);
    const n = (g) => this.items.filter((it) => it.group === g).length;
    const cats = [['All', this.items.length], ...(this.recent.length ? [['Recent', this.recent.filter((id) => this.byId.has(id)).length]] : []), ...groups.map((g) => [g, n(g)])];
    if (!cats.some(([c]) => c === this.cat)) this.cat = 'All';
    $('ab-cats').innerHTML = cats.map(([c, k]) => `<button data-cat="${escapeHtml(c)}" class="${c === this.cat ? 'active' : ''}">${escapeHtml(c)}<span>${k}</span></button>`).join('');
    $('ab-cats').querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => { this.cat = b.dataset.cat; this.renderCats(); this.renderGrid(); }; });
  }
  renderGrid() {
    let list = this.items.filter((it) => this.matches(it));
    if (this.cat === 'Recent') list = this.recent.map((id) => this.byId.get(id)).filter((it) => it && this.matches(it));
    $('ab-count').textContent = `${list.length} of ${this.items.length}`;
    this.observer.disconnect();
    this.queue.length = 0; this.queued.clear();
    this.grid.innerHTML = list.length ? list.map((it) => {
      const url = this.thumbs.get(this.tk(it.id));
      return `<button class="ab-card${it.id === this.sel ? ' sel' : ''}" data-id="${escapeHtml(it.id)}" title="${escapeHtml(it.name)}${it.src ? ' · ' + escapeHtml(it.src) : ''}"><img${url ? ` src="${url}" class="ready"` : ''} alt=""><span>${escapeHtml(it.name)}</span>${it.removable ? '<i data-remove title="Remove from My models">×</i>' : ''}</button>`;
    }).join('') : '<div class="ed-note">Nothing matches. Try another word, or All.</div>';
    this.grid.querySelectorAll('.ab-card').forEach((b) => {
      // (a short wait, so sweeping the mouse across the grid doesn't build every piece it passes)
      b.onmouseenter = () => { clearTimeout(this.hoverT); this.hoverT = setTimeout(() => this.select(b.dataset.id), 70); };
      b.onclick = (e) => {
        if (e.target.dataset.remove !== undefined) { e.stopPropagation(); this.h.onRemove?.(b.dataset.id); return; }
        this.sel = b.dataset.id; this.place();
      };
      if (!this.thumbs.has(this.tk(b.dataset.id))) this.observer.observe(b);
    });
  }
  async select(id) {
    this.sel = id;
    this.grid?.querySelectorAll('.ab-card').forEach((b) => b.classList.toggle('sel', b.dataset.id === id));
    const it = this.byId.get(id);
    if (this.pg) { this.scene.remove(this.pg); this.dispose(this.pg); this.pg = null; }
    if (!it) { this.clearPreview(); return; }
    let g = null;
    try { g = await this.build(id); } catch (e) { console.warn('Asset preview failed', id, e); }
    if (this.sel !== id || !this.open) { if (g) this.dispose(g); return; }
    if (!g) { $('ab-info').textContent = 'This one could not be drawn.'; return; }
    this.pg = g; this.scene.add(g);
    this.yaw = -0.65; this.pitch = 0.42; this.zoom = 1; this.spin = true;
    const box = this.frame(g, this.yaw, this.pitch), s = box.getSize(new THREE.Vector3());
    let tris = 0;
    g.traverse((o) => { if (o.isMesh && o.geometry) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
    const m = (v) => (Math.round(v * 100) / 100).toString();
    $('ab-info').innerHTML = `<b>${escapeHtml(it.name)}</b><br>${escapeHtml(it.group)}${it.src ? ` · ${escapeHtml(it.src)}` : ''}<br>
      ${m(s.x)} × ${m(s.y)} × ${m(s.z)} m (width × height × depth) · ${Math.round(tris).toLocaleString()} triangles
      ${it.note ? `<br>${escapeHtml(it.note)}` : ''}${it.tags?.length ? `<div class="ab-tags">${it.tags.map((t) => `<i>${escapeHtml(t)}</i>`).join('')}</div>` : ''}`;
  }
  clearPreview() {
    this.prevR.render(new THREE.Scene(), this.camera);
  }
  wirePreview() {
    const cv = this.prevR.domElement;
    cv.onpointerdown = (e) => {
      if (!this.pg) return;
      cv.setPointerCapture(e.pointerId); this.spin = false;
      let x = e.clientX, y = e.clientY;
      cv.onpointermove = (m) => { this.yaw -= (m.clientX - x) * 0.01; this.pitch = Math.max(-0.2, Math.min(1.45, this.pitch + (m.clientY - y) * 0.01)); x = m.clientX; y = m.clientY; };
      cv.onpointerup = () => { cv.onpointermove = cv.onpointerup = null; };
    };
    cv.onwheel = (e) => { e.preventDefault(); this.zoom = Math.max(0.35, Math.min(3, this.zoom * (e.deltaY > 0 ? 1.1 : 1 / 1.1))); };
  }
  loop() {
    let last = performance.now();
    const tick = (now) => {
      if (!this.open) return;
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (this.pg) {
        if (this.spin) this.yaw += dt * 0.5;
        this.frame(this.pg, this.yaw, this.pitch, this.zoom);
        this.prevR.render(this.scene, this.camera);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  place() {
    if (!this.sel || !this.byId.has(this.sel)) return;
    const id = this.sel;
    this.recent = [id, ...this.recent.filter((r) => r !== id)].slice(0, RECENT_MAX);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(this.recent)); } catch { /* full: not worth a message */ }
    this.hide();
    this.h.onPick(id);
  }
  // keys while open (the editor's own shortcuts are off): Esc closes, Enter picks, arrows move through the grid
  key(e) {
    if (e.code === 'Escape') { e.preventDefault(); this.hide(); return; }
    if (e.code === 'Enter' && this.sel) { e.preventDefault(); this.place(); return; }
    const arrows = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 'up', ArrowDown: 'down' };
    if (!(e.code in arrows) || !this.grid) return;
    if (document.activeElement?.id === 'ab-find' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) return;   // moving in the text
    const cards = [...this.grid.querySelectorAll('.ab-card')];
    if (!cards.length) return;
    e.preventDefault();
    const cols = Math.max(1, Math.round(this.grid.clientWidth / (cards[0].offsetWidth + 6)));
    let i = cards.findIndex((b) => b.dataset.id === this.sel);
    const d = arrows[e.code];
    i = i < 0 ? 0 : Math.max(0, Math.min(cards.length - 1, i + (d === 'up' ? -cols : d === 'down' ? cols : d)));
    this.select(cards[i].dataset.id);
    cards[i].scrollIntoView({ block: 'nearest' });
  }
}
