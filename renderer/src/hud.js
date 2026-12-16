// DOM HUD: crosshair, hitmarkers, ammo, health, killfeed, scoreboard, minimap.
import * as THREE from './three.js';
import { WEAPONS, GRENADES } from './weapons.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = {
      hud: $('hud'), crosshair: $('crosshair'), hit: $('hitmarker'), dmgnums: $('dmgnums'), dirs: $('damage-dirs'),
      vignette: $('vignette'), flash: $('flash'), killfeed: $('killfeed'), toast: $('toast'), ammoPlus: $('ammoplus'),
      timer: $('timer'), scoreA: $('score-a').querySelector('b'), scoreB: $('score-b').querySelector('b'),
      nameA: $('score-a').querySelector('.tname'), nameB: $('score-b').querySelector('.tname'), limit: $('score-limit'),
      wname: $('wname'), mag: $('mag'), reserve: $('reserve'), firemode: $('firemode'), tac: $('tac'), leth: $('leth'),
      hpfill: $('hpfill'), hint: $('hint'), hintPic: $('hint-gun'), center: $('center-msg'), minimap: $('minimap'), debug: $('debug'),
      sb: $('scoreboard'), sbA: $('sb-a'), sbB: $('sb-b'), sbScoreA: $('sb-score-a'), sbScoreB: $('sb-score-b'), sbTime: $('sb-time'),
      sbMode: $('sb-mode'), sbMap: $('sb-map'), scope: $('scope'), breath: $('scope-breath'), breathFill: $('scope-breath').querySelector('i'),
    };
    this.hitTimer = 0;
    this.toastTimer = 0;
    this.flashAmt = 0;
    this.flashDecay = 1;
    this.mm = this.el.minimap.getContext('2d');
    this.pings = [];
  }

  show(v) { this.el.hud.classList.toggle('hidden', !v); }

  setCrosshair(spreadPx, visible) {
    const c = this.el.crosshair;
    c.style.opacity = visible ? 1 : 0;
    const g = Math.max(4, spreadPx);
    c.children[0].style.top = `${-g - 9}px`;
    c.children[1].style.top = `${g}px`;
    c.children[2].style.left = `${-g - 9}px`;
    c.children[3].style.left = `${g}px`;
  }

  setScope(type, breath, holding, locked) {
    const el = this.el.scope;
    if (type !== this.scopeShown) {
      this.scopeShown = type;
      el.className = type ? `on ${type}` : '';
    }
    if (type === 'sniper' || type === 'scope') {
      this.el.breathFill.style.width = `${Math.round(breath * 100)}%`;
      this.el.breath.classList.toggle('holding', !!holding);
      this.el.breath.classList.toggle('locked', !!locked);
    }
  }

  hitmarker(type) {
    const h = this.el.hit;
    h.className = type === 'kill' ? 'kill' : type === 'head' ? 'head' : type === 'tac' ? 'armor' : '';
    h.style.opacity = 1;
    h.style.transform = `scale(${type === 'kill' ? 1.35 : 1})`;
    this.hitTimer = type === 'kill' ? 0.4 : 0.2;
  }

  damageNumber(world, camera, dmg, head, kill) {
    const v = world.clone().project(camera);
    if (v.z > 1) return;
    const d = document.createElement('div');
    d.className = 'dmgnum' + (head ? ' head' : '') + (kill ? ' kill' : '');
    d.textContent = Math.round(dmg);
    d.style.left = `${(v.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 20}px`;
    d.style.top = `${(-v.y * 0.5 + 0.5) * window.innerHeight - 20}px`;
    this.el.dmgnums.appendChild(d);
    setTimeout(() => d.remove(), 900);
  }

  damageDirection(angle) {
    const d = document.createElement('div');
    d.className = 'dmgdir';
    d.style.transform = `rotate(${angle}rad)`;
    this.el.dirs.appendChild(d);
    setTimeout(() => d.remove(), 1400);
  }

  killfeed(html) {
    const d = document.createElement('div');
    d.className = 'kf'; d.innerHTML = html;
    this.el.killfeed.prepend(d);
    while (this.el.killfeed.children.length > 6) this.el.killfeed.lastChild.remove();
    setTimeout(() => d.remove(), 6000);
  }

  // ammo picked up: a magazine icon and "+n" over the ammo counter
  ammoPlus(n) {
    const e = this.el.ammoPlus;
    e.querySelector('span').textContent = n > 0 ? n : '';
    e.classList.remove('show'); void e.offsetWidth; e.classList.add('show');
  }

  toast(text, sub = '', time = 1.6) {
    this.el.toast.innerHTML = `${text}${sub ? `<span class="sub">${sub}</span>` : ''}`;
    this.el.toast.style.opacity = 1;
    this.toastTimer = time;
  }

  center(html) { this.el.center.innerHTML = html || ''; }
  hint(text) { if (this.el.hint.textContent !== text) this.el.hint.textContent = text || ''; }
  // white picture of a dropped gun under the pickup prompt ('' hides it)
  hintPic(url) {
    const el = this.el.hintPic;
    if (!el || (el.dataset.src || '') === (url || '')) return;
    el.dataset.src = url || '';
    if (url) { el.src = url; el.style.display = 'block'; } else { el.style.display = 'none'; el.removeAttribute('src'); }
  }

  flashbang(amount, seconds) {
    this.flashAmt = Math.max(this.flashAmt, amount);
    this.flashDecay = amount / Math.max(0.3, seconds);
  }

  setHealth(hp) {
    this.el.hpfill.style.width = `${Math.max(0, hp)}%`;
    this.el.hpfill.style.background = hp > 50 ? '#e8ecef' : hp > 25 ? '#f0b04a' : '#ff4a3a';
    this.el.vignette.style.opacity = Math.max(0, (70 - hp) / 70);
  }

  setWeapon(slot, state) {
    if (!slot) return;
    const def = slot.def;
    this.el.wname.textContent = def.name;
    if (def.cat === 'melee') {
      this.el.mag.textContent = '—'; this.el.reserve.textContent = ''; this.el.mag.classList.remove('low');
    } else {
      this.el.mag.textContent = def.infiniteAmmo ? '∞' : slot.mag;
      this.el.reserve.textContent = def.infiniteAmmo ? '' : state.infinite ? '/ ∞' : `/ ${slot.reserve}`;
      this.el.mag.classList.toggle('low', !def.infiniteAmmo && slot.mag <= Math.max(1, Math.floor(def.mag * 0.25)));
    }
    const mode = def.modes[slot.modeIdx];
    this.el.firemode.textContent = { auto: 'AUTO', semi: 'SEMI', burst: `BURST ×${def.burst || 3}`, pump: 'PUMP', bolt: 'BOLT', melee: 'MELEE' }[mode] + (def.modes.length > 1 ? '  [X]' : '');
  }

  setNades(tac, tacN, leth, lethN) {
    this.el.tac.textContent = `Q · ${GRENADES[tac].name} ×${tacN}`;
    this.el.leth.textContent = `E · ${GRENADES[leth].name} ×${lethN}`;
    this.el.tac.style.opacity = tacN > 0 ? 1 : 0.4;
    this.el.leth.style.opacity = lethN > 0 ? 1 : 0.4;
  }

  setTop({ scores, time, teamNames, limit, myTeam, range, zombies }) {
    if (zombies) {
      // Zombies: the round (or Endless survival time) in the middle, zombies killed on the left, what's left on the right
      const z = zombies, mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
      const rounds = z.m === 'rounds';
      this.el.timer.textContent = rounds ? `ROUND ${Math.max(1, z.r)}` : mmss(z.e);
      this.el.scoreA.textContent = z.k; this.el.nameA.textContent = 'Killed';
      this.el.scoreB.textContent = rounds ? (z.s === 'wave' ? z.left : 0) : z.alive; this.el.nameB.textContent = rounds ? 'Left' : 'Zombies';
      this.el.limit.textContent = z.s === 'wait' ? `Zombies · ${rounds ? 'Rounds' : 'Endless'} · they come in ${Math.ceil(z.t)}`
        : z.s === 'break' ? `Round ${z.r} cleared · round ${z.r + 1} in ${Math.ceil(z.t)}`
        : rounds ? `Zombies · Rounds · ${z.left} to go` : 'Zombies · Endless · survive';
      return;
    }
    if (range) {
      this.el.timer.textContent = 'RANGE';
      this.el.scoreA.textContent = scores[0]; this.el.scoreB.textContent = scores[1];
      this.el.nameA.textContent = 'Kills'; this.el.nameB.textContent = 'Dummies';
      this.el.limit.textContent = 'Firing range · no time limit';
      return;
    }
    const m = Math.floor(time / 60), s = Math.floor(time % 60);
    this.el.timer.textContent = `${m}:${String(s).padStart(2, '0')}`;
    // always show your team on the left
    const a = myTeam ?? 0, b = 1 - a;
    this.el.scoreA.textContent = scores[a]; this.el.scoreB.textContent = scores[b];
    this.el.nameA.textContent = teamNames[a] + ' (you)'; this.el.nameB.textContent = teamNames[b];
    this.el.limit.textContent = `Team Deathmatch · first to ${limit}`;
  }

  showScoreboard(v) { this.el.sb.classList.toggle('hidden', !v); }

  renderScoreboard({ players, scores, teamNames, myId, time, range, mapName, modeName }) {
    this.el.sbMode.textContent = range ? 'Firing Range' : modeName || 'Team Deathmatch';
    this.el.sbMap.textContent = mapName;
    this.el.sbTime.textContent = range ? '' : `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;
    const heads = document.querySelectorAll('.sb-team h3 span');
    heads[0].textContent = teamNames[0]; heads[1].textContent = teamNames[1];
    this.el.sbScoreA.textContent = scores[0]; this.el.sbScoreB.textContent = scores[1];
    const row = (p) => `<tr class="${p.id === myId ? 'me' : ''} ${p.alive ? '' : 'dead'}"><td>${escapeHtml(p.name)}</td><td>${p.score}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.assists}</td><td>${(p.kills / Math.max(1, p.deaths)).toFixed(2)}</td><td>${p.ping ?? '—'}</td></tr>`;
    const sorted = [...players].sort((x, y) => y.score - x.score);
    this.el.sbA.innerHTML = sorted.filter((p) => p.team === 0).map(row).join('');
    this.el.sbB.innerHTML = sorted.filter((p) => p.team === 1).map(row).join('');
  }

  ping(x, z, life = 1.5, color = '#ff4a3a') { this.pings.push({ x, z, life, color }); }

  drawMinimap(world, player, allies, enemies, dt) {
    const ctx = this.mm, W = 180, scale = 1.6; // px per metre
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.translate(W / 2, W / 2);
    ctx.rotate(player.yaw);
    ctx.scale(scale, scale);
    ctx.translate(-player.pos.x, -player.pos.z);
    // terrain maps provide a pre-rendered height image; boxes then only draw buildings and props
    const img = world.mapImage;
    if (img) { ctx.imageSmoothingEnabled = false; ctx.drawImage(img.canvas, img.x0, img.z0, img.w, img.h); }
    ctx.fillStyle = 'rgba(200,205,210,0.45)';
    const r = 70;
    for (const b of world.boxes) {
      if (b.terrain) continue;
      if (b.max.y - b.min.y < 0.8 && b.max.y < 0.5) continue;
      if (b.max.y < -0.5) continue;
      if (b.max.x < player.pos.x - r || b.min.x > player.pos.x + r || b.max.z < player.pos.z - r || b.min.z > player.pos.z + r) continue;
      if (b.max.x - b.min.x > 100 && b.max.z - b.min.z > 100) continue; // ground
      ctx.fillRect(b.min.x, b.min.z, b.max.x - b.min.x, b.max.z - b.min.z);
    }
    const dot = (x, z, c, s = 2.2) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, z, s, 0, Math.PI * 2); ctx.fill(); };
    for (const a of allies) dot(a.pos.x, a.pos.z, '#5fb0ff');
    for (const e of enemies) dot(e.pos.x, e.pos.z, '#ff4a3a');
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i];
      p.life -= dt;
      if (p.life <= 0) { this.pings.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(1, p.life);
      dot(p.x, p.z, p.color, 2.4);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    // self arrow
    ctx.fillStyle = '#ffd23a';
    ctx.beginPath(); ctx.moveTo(W / 2, W / 2 - 7); ctx.lineTo(W / 2 - 5, W / 2 + 5); ctx.lineTo(W / 2 + 5, W / 2 + 5); ctx.closePath(); ctx.fill();
  }

  update(dt) {
    if (this.hitTimer > 0) {
      this.hitTimer -= dt;
      if (this.hitTimer <= 0) this.el.hit.style.opacity = 0;
      else this.el.hit.style.opacity = Math.min(1, this.hitTimer * 8);
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.style.opacity = 0;
    }
    if (this.flashAmt > 0) {
      this.flashAmt = Math.max(0, this.flashAmt - this.flashDecay * dt);
      this.el.flash.style.opacity = Math.min(1, this.flashAmt * 1.3);
    } else this.el.flash.style.opacity = 0;
  }
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
