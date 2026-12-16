// Dropped guns: when someone dies their gun falls where they stood. Hold G near one to swap it for the gun in your
// hands (yours drops in its place, with its ammo). Walk over one you already carry and you take its ammo
// automatically. With the Scavenger perk, walking over any other gun tops up the gun in your hands (once per drop,
// and the drop stays).
//
// In a match the server owns the list (it decides who gets a gun, so two players can't grab the same one) and
// despawns a drop once it's DROP_LIFE seconds old and nobody alive is within KEEP_RADIUS. Offline (the firing range)
// this class applies the same rules itself; dummies drop their AR-4.
import * as THREE from './three.js';
import { WEAPONS, PRIMARY_CATS } from './weapons.js';
import { buildGun } from './models.js';
import { gunDef, decodeAtt } from './attachments.js';

export const DROP_LIFE = 60;        // seconds before a drop may despawn...
export const KEEP_RADIUS = 10;      // ...unless someone alive is this close to it
const REACH = 2.4;                  // how close you need to be to pick one up
const HOLD = 0.35;                  // seconds to hold G
const MAX_LOCAL = 16;               // offline cap (the server caps matches)

// The white side-view picture of a gun shown under the pickup prompt. Drawn once per gun + attachment combo in the
// game's own renderer (to a render target: no second WebGL context, no lights: a flat white override material), the
// alpha read back into a 2D canvas and kept as a data URL.
const PIC_W = 300, PIC_H = 96, PIC_SS = 3;   // picture size in px, and the supersampling used for smooth edges
const pics = new Map();                       // 'w|at' -> data URL
let picRig = null;
function gunPicture(renderer, def, key) {
  if (pics.has(key)) return pics.get(key);
  let url = '';
  try {
    if (!picRig) {
      const W = PIC_W * PIC_SS, H = PIC_H * PIC_SS;
      picRig = {
        W, H, target: new THREE.WebGLRenderTarget(W, H), scene: new THREE.Scene(), cam: new THREE.OrthographicCamera(),
        buf: new Uint8Array(W * H * 4), big: document.createElement('canvas'),
      };
      picRig.scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
      picRig.big.width = W; picRig.big.height = H;
    }
    const { W, H, target, scene, cam, buf, big } = picRig;
    const gun = buildGun(def);
    scene.add(gun);
    gun.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gun), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
    // side view from +x: the muzzle (-z) points right
    const half = Math.max(sz.z / 2 / (W / H), sz.y / 2) * 1.06;
    cam.left = -half * W / H; cam.right = half * W / H; cam.top = half; cam.bottom = -half;
    cam.near = 0.01; cam.far = sz.x + 2;
    cam.position.set(box.max.x + 1, c.y, c.z); cam.lookAt(c.x, c.y, c.z);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    // render, leaving the renderer as it was
    const prevTarget = renderer.getRenderTarget(), prevColor = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.render(scene, cam);
    renderer.readRenderTargetPixels(target, 0, 0, W, H, buf);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevAlpha);
    renderer.shadowMap.autoUpdate = prevShadow;
    scene.remove(gun);
    gun.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
    // white wherever the gun covered a pixel (rows come back bottom-up), then scale down for anti-aliased edges
    const bctx = big.getContext('2d'), img = bctx.createImageData(W, H);
    for (let y = 0; y < H; y++) {
      const src = (H - 1 - y) * W * 4, dst = y * W * 4;
      for (let x = 0; x < W; x++) {
        const a = buf[src + x * 4 + 3], i = dst + x * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = a;
      }
    }
    bctx.putImageData(img, 0, 0);
    const out = document.createElement('canvas'); out.width = PIC_W; out.height = PIC_H;
    const octx = out.getContext('2d');
    octx.imageSmoothingEnabled = true; octx.imageSmoothingQuality = 'high';
    octx.drawImage(big, 0, 0, PIC_W, PIC_H);
    url = out.toDataURL('image/png');
  } catch (e) { console.warn('gun picture failed', e); }
  pics.set(key, url);
  return url;
}

export class Drops {
  constructor(game) {
    this.g = game;
    this.list = new Map();          // id -> {id, w, mag, res, pos, mesh, t}
    this.nextLocal = 1;
    this.hold = 0; this.holdId = -1;
    this.pending = false;           // waiting for the server to answer a pickup
    this.pic = '';                  // white picture of the drop the prompt is about ('' = none)
  }

  // the white side-view picture of a drop's gun (cached per gun + attachments)
  picture(d) { return gunPicture(this.g.renderer, d.def, `${d.w}|${d.at}`); }

  // d: {id, w, p: [x, y, z], mag, res} (mag / res -1 = a fresh gun: full magazine and two spare)
  add(d) {
    const def = gunDef(d.w, decodeAtt(d.w, d.at));
    if (!def || def.cat === 'melee' || this.list.has(d.id)) return;
    const pos = new THREE.Vector3(...d.p);
    // find the ground under it
    const hit = this.g.world.raycast(pos.clone().add(new THREE.Vector3(0, 1.2, 0)), new THREE.Vector3(0, -1, 0), 4);
    const groundY = hit ? hit.point.y : pos.y;
    const holder = new THREE.Group();
    const gun = buildGun(def);
    gun.rotation.set(0, 0, Math.PI / 2);             // lying on its side
    holder.add(gun);
    holder.rotation.y = ((d.id * 2.399) % (Math.PI * 2));
    holder.position.set(pos.x, groundY, pos.z);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    holder.position.y += groundY - box.min.y + 0.01;   // rest on the ground, not in it
    holder.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.g.scene.add(holder);
    this.list.set(d.id, { id: d.id, w: d.w, at: d.at || '', def, mag: d.mag ?? -1, res: d.res ?? -1, pos: holder.position.clone(), mesh: holder, t: this.g.time });
  }

  remove(id) {
    const d = this.list.get(id);
    if (!d) return;
    this.g.scene.remove(d.mesh);
    d.mesh.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
    this.list.delete(id);
  }

  clear() { for (const id of [...this.list.keys()]) this.remove(id); this.hold = 0; this.pending = false; }
  sync(arr) { this.clear(); for (const d of arr || []) this.add(d); }

  // offline: drop a gun (the server does this in matches)
  dropLocal(w, pos, mag = -1, res = -1, at = '') {
    if (this.list.size >= MAX_LOCAL) {
      const oldest = [...this.list.values()].sort((a, b) => a.t - b.t)[0];
      this.remove(oldest.id);
    }
    this.add({ id: this.nextLocal++, w, p: pos.toArray(), mag, res, at });
  }

  // the drop you're standing next to, if any
  nearest() {
    const p = this.g.player.pos;
    let best = null, bd = REACH;
    for (const d of this.list.values()) {
      if (Math.abs(d.pos.y - p.y) > 1.6) continue;
      const dist = Math.hypot(d.pos.x - p.x, d.pos.z - p.z);
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  }

  update(dt, input) {
    const g = this.g;
    // offline despawn (the server handles matches)
    if (g.mode !== 'mp') {
      for (const d of [...this.list.values()]) {
        if (g.time - d.t > DROP_LIFE && !(g.player.alive && g.player.pos.distanceTo(d.pos) < KEEP_RADIUS)) this.remove(d.id);
      }
    }
    const w = g.weapons, pl = g.player;
    this.pic = '';
    if (g.ks?.blockUse) { this.hold = 0; return ''; }       // standing at your supply drop: G opens that
    if (pl.alive && w.slots.length && !this.pending) this.autoAmmo();
    const d = pl.alive && !g.cook && w.slots.length ? this.nearest() : null;
    if (!d || this.pending) { this.hold = 0; return ''; }
    const def = d.def;
    this.pic = this.picture(d);
    if (!g.gunAllowed(d.w)) return `${def.name} · not allowed in this match`;
    const have = w.slots.findIndex((s, i) => i < 2 && s.id === d.w);
    if (input.useHeld) {
      if (this.holdId !== d.id) { this.hold = 0; this.holdId = d.id; }
      this.hold += dt;
      if (this.hold >= HOLD) { this.hold = 0; this.pic = ''; this.pickup(d, have); return ''; }
    } else this.hold = 0;
    const bar = this.hold > 0 ? ` ${'▮'.repeat(Math.ceil(this.hold / HOLD * 5))}` : '';
    const slot = this.swapSlot(d.w);
    return `Hold G to swap ${w.slots[slot].def.name} for ${def.name}${bar}`;
  }

  // walking over drops: the same gun as one you carry gives you its ammo (and the drop goes); with Scavenger any
  // other gun gives ammo to the gun in your hands, scaled by magazines (once per drop; it stays for others to swap)
  autoAmmo() {
    const g = this.g, w = g.weapons, p = g.player.pos;
    const scav = g.perks?.has('scavenger');
    for (const d of this.list.values()) {
      if (Math.abs(d.pos.y - p.y) > 1.6 || Math.hypot(d.pos.x - p.x, d.pos.z - p.z) > REACH || !g.gunAllowed(d.w)) continue;
      const have = w.slots.findIndex((s, i) => i < 2 && s.id === d.w);
      if (have >= 0) { this.pickup(d, have); return; }
      if (scav && !d.scav) {
        d.scav = true;
        const s = w.slots[w.cur === 1 ? 1 : 0];
        if (!s || !s.def?.mag) continue;
        const mags = d.mag >= 0 ? (d.mag + d.res) / d.def.mag : 2;   // -1 = a fresh gun: counts as two magazines (as for the same gun)
        const n = Math.round(mags * s.def.mag);
        if (n <= 0) continue;
        s.reserve += n;
        g.hud.setWeapon(w.slot, w);
        g.audio.click('mag');
        g.hud.ammoPlus(n);
        return;
      }
    }
  }

  // which of your two guns a pickup replaces: the one in your hands, or (knife out) the matching slot
  swapSlot(id) {
    const w = this.g.weapons;
    if (w.cur === 0 || w.cur === 1) return w.cur;
    return PRIMARY_CATS.includes(WEAPONS[id].cat) ? 0 : 1;
  }

  pickup(d, have) {
    const g = this.g, w = g.weapons;
    const slot = have >= 0 ? have : this.swapSlot(d.w);
    const old = have >= 0 ? null : w.slots[slot];
    if (g.mode === 'mp') {
      this.pending = true;
      g.net?.send({ t: 'pickup', id: d.id, old: old ? old.id : '', oldAt: old ? old.def.attCode || '' : '', mag: old ? old.mag : 0, res: old ? old.reserve : 0 });
      setTimeout(() => { this.pending = false; }, 1500);      // don't get stuck if the answer never comes
      return;
    }
    // offline: do it now
    this.remove(d.id);
    if (old) this.dropLocal(old.id, g.player.pos.clone(), old.mag, old.reserve, old.def.attCode || '');
    this.receive(d.w, d.mag, d.res, d.at);
  }

  // the gun is yours (offline straight away; in a match when the server says so)
  receive(id, mag, res, at = '') {
    this.pending = false;
    const g = this.g, w = g.weapons, def = WEAPONS[id];
    if (!def) return;
    const have = w.slots.findIndex((s, i) => i < 2 && s.id === id);
    if (have >= 0) {
      const n = mag >= 0 ? mag + res : def.mag * 2;
      w.slots[have].reserve += n;
      g.hud.setWeapon(w.slot, w);
      g.audio.click('mag');
      g.hud.ammoPlus(n);
      return;
    }
    w.replaceSlot(this.swapSlot(id), id, mag, res, decodeAtt(id, at));
    g.hud.toast('PICKED UP', def.name, 1.2);
  }
}
