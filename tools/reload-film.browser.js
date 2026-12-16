// Preview helper: film a reload as a 4×2 grid of frames (for checking reload animations in the browser preview).
//   const F = await import('/tools/reload-film.browser.js?v=' + Date.now());
//   await F.film('ar4', { empty: true });          // overlay shows the frames; F.hide() removes it
import * as P from './preview.browser.js';

export async function film(primary, { empty = false, n = 8, slot = 0, crop = null, from = 0, to = 1, force = null, secondary = 'halvorsen' } = {}) {
  await P.range({ primary, secondary }); P.step(45);
  const game = window.game, w = game.weapons;
  if (slot) { w.equip(slot, true); P.step(10); }
  w.perks?.delete?.('quickload');
  const s = w.slot; s.mag = empty ? 0 : Math.max(1, s.def.mag - 3);
  if (force && s.rig) s.rig.force = force;
  w.startReload();
  const r0 = w.reload, shells = r0.shells;
  const total = shells ? (r0.dur + Math.max(1, s.def.mag - s.mag) * s.def.perShell + (empty && s.def.pump ? 0.45 : 0)) : r0.total;
  let out = document.getElementById('film');
  if (!out) {
    out = document.createElement('canvas'); out.id = 'film'; out.width = 1280; out.height = 720;
    Object.assign(out.style, { position: 'fixed', inset: 0, zIndex: 99, width: '100%', height: '100%', background: '#000' });
    document.body.appendChild(out);
  }
  out.style.display = '';
  const ctx = out.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 1280, 720);
  const c = game.canvas, cw = c.width, ch = c.height;
  const [sx, sy, sw, sh] = crop || [cw * 0.12, ch * 0.22, cw * 0.88, ch * 0.78];
  const times = []; let el = 0;
  for (let i = 0; i < n; i++) {
    const target = (from + (i + 0.5) / n * (to - from)) * total;
    while (el < target) { P.step(1); el += 1 / 60; }
    ctx.drawImage(c, sx, sy, sw, sh, (i % 4) * 320, Math.floor(i / 4) * 360, 320, 360);
    ctx.fillStyle = '#ff0'; ctx.font = 'bold 18px sans-serif';
    ctx.fillText(`${el.toFixed(2)}s  mag ${w.slot.mag}${w.reload ? '' : '  (done)'}`, (i % 4) * 320 + 6, Math.floor(i / 4) * 360 + 22);
    times.push(+el.toFixed(2));
  }
  return { gun: s.def.name, type: s.rig?.type, total: +total.toFixed(2), giveAt: r0.clip?.giveAt && +r0.clip.giveAt.toFixed(2), times };
}
export function hide() { const o = document.getElementById('film'); if (o) o.style.display = 'none'; }
