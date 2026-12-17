// Entry point: menus, loadout screen, settings, pause.
import * as THREE from './three.js';
import { Game, loadJSON, saveJSON } from './game.js';
import { WEAPONS, GRENADES, CATEGORIES, PRIMARY_CATS, SECONDARY_CATS, damageAt } from './weapons.js';
import { buildGun, buildGrenade } from './models.js';
import { Editor } from './editor.js';
import { LevelStore, serializeLevel } from './level.js';
import { PERKS, PERK_SLOTS, SPEC_KILLS, SPEC_ALL, fixSpec, perksOf } from './perks.js';
import { STREAKS, STREAK_IDS, fixStreaks } from './killstreaks.js';
import { MAX_ATT, optionsFor, gunDef, cleanAtt, attSummary } from './attachments.js';
import { CLASS_COUNT, fixClasses, loadoutOf, secondaryCats, fixSecondary, TWO_PRIMARIES } from './classes.js';
import { Gunsmith } from './gunsmith.js';
import { escapeHtml } from './hud.js';
import { BUILD } from './build.js';

const $ = (id) => document.getElementById(id);
document.querySelector('#menu .subtitle, .subtitle')?.replaceChildren(`Prototype build 0.1 · build ${BUILD} · semi-realistic gunplay test`);
const native = window.native || {
  hostStart: async () => ({ ok: false, error: 'Hosting requires the desktop build' }),
  hostStop: async () => {}, lanIps: async () => [], quit: async () => window.close(), toggleFullscreen: async () => {},
};

const upd = window.native?.update;     // auto-update bridge (preload.js); see "auto-update" near the end
let updState = { state: 'off' };

const DEFAULT_SETTINGS = { bloom: true, sens: 1.0, adsSens: 0.85, fov: 90, vol: 0.7, toggleCrouch: false, toggleAds: false, shadows: true, debug: false };
const settings = { ...DEFAULT_SETTINGS, ...(loadJSON('fp.settings') || {}) };

const game = new Game($('game'), settings);
// the app caught a developer-console attempt: get kicked from the match before it closes the game
window.native?.onDevDetected?.((reason) => { try { game.net?.send({ t: 'devkick', reason }); } catch (_) {} });
game.audio.setVolume(settings.vol);
window.game = game; // handy from DevTools (F12)
$('name').value = loadJSON('fp.name') || 'Operator';
game.playerName = $('name').value;

// ------------------------------------------------------------------ screens
const screens = ['menu', 'host', 'pause', 'loadout', 'settings', 'gunsmith'];
let returnTo = 'menu';
function show(id) {
  for (const s of screens) $(s).classList.toggle('hidden', s !== id);
  game.uiOpen = !!id;
  if (id) { game.unlock(); $('click-lock').classList.add('hidden'); }
  if (id === 'menu') maybeHotLoad();   // a downloaded asset update waits for the menu (auto-update, below)
}
function resumeGame() { show(null); game.paused = false; game.lock(); }

// mouse capture prompt: shown while in play without the mouse captured; any click captures it again
game.onLockState = (ok) => {
  if (ok || game.uiOpen || !game.mode) { $('click-lock').classList.add('hidden'); return; }
  $('click-lock').classList.remove('hidden');
};
$('click-lock').addEventListener('mousedown', (e) => { e.preventDefault(); game.lock(); });

game.onUnlock = () => {
  if (game.uiOpen) return;
  game.paused = true;
  $('pause-info').textContent = pauseInfo();
  document.querySelectorAll('.mp-only').forEach((b) => b.classList.toggle('hidden', game.mode !== 'mp'));
  $('btn-p-editor').classList.toggle('hidden', !game.editorTest);
  show('pause');
};
game.onLoadoutKey = () => {
  if (!game.mode) return;
  if (!$('loadout').classList.contains('hidden') || gunsmith.isOpen) return;
  returnTo = 'game';
  openLoadout();
  // testing a build in the range: B goes straight back to the gunsmith
  if (gsReturn && game.mode === 'range') { selectClass(gsReturn.idx); openGunsmith(gsReturn.slot); }
};
game.onDisconnected = () => {
  show('menu');
  setStatus('Disconnected from host.');
};

function pauseInfo() {
  if (game.mode === 'mp') {
    const lines = [`Connected · ping ${game.net ? game.net.rtt.toFixed(0) : '?'} ms`];
    if (game.hosting && game.hostInfo) lines.push(`Hosting on port ${game.hostInfo.port}\nOthers join with: ${game.hostInfo.ips.join('  or  ') || 'your LAN IP'}`);
    return lines.join('\n');
  }
  return game.editorTest ? `Test play · ${game.mapMeta?.name || 'custom level'}` : 'Firing Range';
}

function setStatus(t) { $('net-status').textContent = t || ''; }

// ------------------------------------------------------------------ level editor
const editor = new Editor(game);
game.editor = editor;
function openEditor() {
  game.editorTest = false;
  show(null);
  editor.open();
}
editor.onExit = () => { editor.close(); show('menu'); };
editor.onPlay = (level) => {
  editor.close();
  game.playerName = $('name').value.trim() || 'Operator';
  game.startRange(level);
  game.editorTest = true;
  resumeGame();
};
$('btn-editor').onclick = openEditor;
$('btn-p-editor').onclick = () => { game.leave(); openEditor(); };

// ------------------------------------------------------------------ host game setup
// Game mode, map, player count, victory score, time limit, AI fill and which weapon classes are allowed (for players
// and AI alike). Everything is remembered between sessions.
const GAME_MODES = [
  { id: 'tdm', name: 'Team Deathmatch', desc: 'Two teams · most kills wins' },
  { id: 'zrounds', name: 'Zombies · Rounds', desc: 'Co-op · waves that grow every round · the downed come back between rounds' },
  { id: 'zendless', name: 'Zombies · Endless', desc: 'Co-op · one horde that never stops and keeps getting worse · survive as long as you can' },
];
const isZombies = (mode) => mode === 'zrounds' || mode === 'zendless';
const WEAPON_CLASSES = [
  { id: 'rifle', label: 'Rifles' }, { id: 'marksman', label: 'Marksman Rifles' }, { id: 'sniper', label: 'Sniper Rifles' }, { id: 'smg', label: 'SMGs' },
  { id: 'shotgun', label: 'Shotguns' }, { id: 'lmg', label: 'Machine Guns' }, { id: 'pistol', label: 'Pistols' },
  { id: 'launcher', label: 'Launchers' }, { id: 'dev', label: 'Dev' },
];
const HOST_DEFAULTS = { mode: 'tdm', map: 'kestrel', players: 12, score: 75, time: 15, bots: true, diff: 'normal', cats: WEAPON_CLASSES.map((c) => c.id).filter((c) => c !== 'dev') };
const hostCfg = { ...HOST_DEFAULTS, ...(loadJSON('fp.host') || {}) };
// sniper rifles used to be in the marksman class: a saved setup that allowed marksman rifles allows snipers too
if (!hostCfg.sniperSplit) { if (hostCfg.cats.includes('marksman') && !hostCfg.cats.includes('sniper')) hostCfg.cats.push('sniper'); hostCfg.sniperSplit = true; }
{
  // carry over the choices from the old menu (map, AI fill, AI guns)
  const oldMap = loadJSON('fp.hostmap'), oldBots = loadJSON('fp.bots');
  if (!loadJSON('fp.host')) {
    if (oldMap) hostCfg.map = oldMap;
    if (oldBots) { hostCfg.bots = oldBots.enabled !== false; hostCfg.diff = oldBots.difficulty || 'normal'; if (Array.isArray(oldBots.cats)) hostCfg.cats = oldBots.cats; }
  }
}
const intIn = (v, a, b, def) => (Number.isFinite(+v) && v !== '' ? Math.max(a, Math.min(b, Math.round(+v))) : def);

// Zombies maps (z) are made for Rounds, the only maps it runs on; Endless runs on them and every other map; Team
// Deathmatch on everything but them (they aren't symmetric and have no team spawns).
function hostMaps(mode = hostCfg.mode) {
  const zmaps = [
    { id: 'hollow', name: 'Hollow Farm', desc: 'Zombies · 80 × 72 m walled farm at night · gates, notches, a farmhouse to fall back to', z: true },
  ];
  if (mode === 'zrounds') return zmaps;
  const list = [
    { id: 'kestrel', name: 'Kestrel Canyon', desc: 'Built-in · 112 × 88 m canyon · best for 6v6' },
    { id: 'offices', name: 'Glasshouse Offices', desc: 'Built-in · 64 × 40 m indoor, two floors · close quarters, 4v4–6v6' },
    { id: 'marrow', name: 'Marrow Street', desc: 'Built-in · 100 × 64 m city block · mid range, 6v6' },
    { id: 'docks', name: 'Saltmarsh Docks', desc: 'Built-in · 110 × 72 m harbour at night · mid range, 6v6' },
    { id: 'sirocco', name: 'Sirocco', desc: 'Built-in · 116 × 84 m desert town · long street, mid doors, 5v5–6v6' },
    { id: 'ruins', name: 'Verdant Ruins', desc: 'Built-in · 140 × 100 m jungle temple · 6v6–8v8' },
    { id: 'trench', name: 'Ashfield Line', desc: 'Built-in · 144 × 96 m WW1 trench lines · saps, sunken lanes, 6v6–8v8' },
    { id: 'frost', name: 'Frostline Station', desc: 'Built-in · 150 × 100 m arctic outpost · long range, 6v6–8v8' },
    { id: 'crossing', name: 'Redwater Crossing', desc: 'Built-in · 124 × 84 m river crossing · asymmetric: hill firebase vs farm, 5v5–6v6' },
    { id: 'kiln', name: 'Kiln Yard', desc: 'Built-in · 64 × 48 m brickworks · close quarters, best for 4v4–6v6' },
    { id: 'harrow', name: 'Harrow Peaks', desc: 'Built-in · 196 × 124 m highlands · gorge to peak, best for 8v8–12v12' },
  ];
  for (const e of LevelStore.list()) list.push({ id: 'custom:' + e.id, name: e.name, desc: `Custom level · ${e.w} × ${e.d} m · ${e.objects ?? 0} objects` });
  return mode === 'zendless' ? [...zmaps, ...list] : list;
}

for (const c of WEAPON_CLASSES) {
  const l = document.createElement('label');
  l.className = 'check';
  l.innerHTML = `<input type="checkbox" data-cat="${c.id}"> ${c.label}`;
  $('host-weapons').appendChild(l);
}

function openHost() {
  if (!GAME_MODES.some((m) => m.id === hostCfg.mode)) hostCfg.mode = 'tdm';
  if (!hostMaps().some((m) => m.id === hostCfg.map)) hostCfg.map = hostMaps()[0].id;
  $('host-players').value = hostCfg.players; $('host-score').value = hostCfg.score; $('host-time').value = hostCfg.time;
  $('bots-on').checked = hostCfg.bots; $('bot-diff').value = hostCfg.diff;
  document.querySelectorAll('#host-weapons input').forEach((i) => { i.checked = hostCfg.cats.includes(i.dataset.cat); });
  setHostStatus('');
  refreshHost();
  show('host');
}

function readHost() {
  hostCfg.players = intIn($('host-players').value, 2, 24, HOST_DEFAULTS.players);
  hostCfg.players += hostCfg.players & 1;                        // even, so the teams are the same size
  hostCfg.score = intIn($('host-score').value, 1, 999, HOST_DEFAULTS.score);
  hostCfg.time = intIn($('host-time').value, 1, 120, HOST_DEFAULTS.time);
  hostCfg.bots = $('bots-on').checked; hostCfg.diff = $('bot-diff').value;
  hostCfg.cats = [...document.querySelectorAll('#host-weapons input:checked')].map((i) => i.dataset.cat);
  saveJSON('fp.host', hostCfg);
}

// Labels, the player-count note and whether the match can start (it needs at least one primary class besides Dev).
function refreshHost() {
  readHost();
  const mode = GAME_MODES.find((m) => m.id === hostCfg.mode) || GAME_MODES[0];
  const map = hostMaps().find((m) => m.id === hostCfg.map) || hostMaps()[0];
  $('host-mode-name').innerHTML = `${escapeHtml(mode.name)}<small>${escapeHtml(mode.desc)}</small>`;
  $('host-map-name').innerHTML = `${escapeHtml(map.name)}<small>${escapeHtml(map.desc)}</small>`;
  const per = hostCfg.players / 2;
  $('host').classList.toggle('zombies', isZombies(hostCfg.mode));      // (no score, time, team size or AI fill: style.css)
  $('host-players-note').textContent = isZombies(hostCfg.mode) ? 'Co-op · everyone who joins is a survivor · the horde grows with the team'
    : `${per}v${per}` + (hostCfg.bots ? ' · AI fills the empty slots' : ' · no AI, so only the people who join');
  const primaryOk = hostCfg.cats.some((c) => PRIMARY_CATS.includes(c) && c !== 'dev');
  $('btn-host-start').disabled = !primaryOk;
  if (!primaryOk) setHostStatus('Allow at least one primary weapon class (Rifles, Marksman Rifles, SMGs, Shotguns or Machine Guns).', true);
  else if ($('host-status').classList.contains('bad') && !$('host-status').dataset.sticky) setHostStatus('');
}
function setHostStatus(t, bad = false, sticky = false) {
  const el = $('host-status');
  el.textContent = t || ''; el.classList.toggle('bad', bad);
  if (sticky) el.dataset.sticky = '1'; else delete el.dataset.sticky;
}
['host-players', 'host-score', 'host-time'].forEach((id) => {
  $(id).addEventListener('input', refreshHost);
  $(id).addEventListener('change', () => { refreshHost(); $('host-players').value = hostCfg.players; $('host-score').value = hostCfg.score; $('host-time').value = hostCfg.time; });
});
$('bots-on').onchange = refreshHost;
$('bot-diff').onchange = refreshHost;
$('host-weapons').addEventListener('change', refreshHost);

function openPicker(title, items, current, onPick) {
  const box = $('host-picker');
  box.querySelector('h3').textContent = title;
  const list = box.querySelector('.host-picker-list');
  list.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.innerHTML = `${escapeHtml(it.name)}<small>${escapeHtml(it.desc || '')}</small>`;
    b.classList.toggle('sel', it.id === current);
    b.onclick = () => { box.classList.add('hidden'); onPick(it.id); };
    list.appendChild(b);
  }
  box.classList.remove('hidden');
}
$('host-picker').querySelector('[data-close]').onclick = () => $('host-picker').classList.add('hidden');
$('host-mode-btn').onclick = () => openPicker('Game mode', GAME_MODES, hostCfg.mode, (id) => {
  hostCfg.mode = id;
  if (!hostMaps().some((m) => m.id === hostCfg.map)) hostCfg.map = hostMaps()[0].id;   // e.g. Rounds only runs on Zombies maps
  saveJSON('fp.host', hostCfg); refreshHost();
});
$('host-map-btn').onclick = () => openPicker('Map', hostMaps(), hostCfg.map, (id) => { hostCfg.map = id; saveJSON('fp.host', hostCfg); refreshHost(); });
$('btn-host-back').onclick = () => { $('host-picker').classList.add('hidden'); show('menu'); };

$('btn-host-start').onclick = async () => {
  refreshHost();
  if ($('btn-host-start').disabled) return;
  let level = null;
  if (hostCfg.map.startsWith('custom:')) {
    try { level = serializeLevel(await LevelStore.open(hostCfg.map.slice(7))); } catch (e) { setHostStatus(`Could not load that level: ${e.message}`, true, true); return; }
  }
  const banned = Object.keys(WEAPONS).filter((id) => WEAPONS[id].cat !== 'melee' && !hostCfg.cats.includes(WEAPONS[id].cat));
  const settings = { mode: isZombies(hostCfg.mode) ? 'zombies' : 'tdm', zmode: hostCfg.mode === 'zendless' ? 'endless' : 'rounds', map: level ? 'custom' : hostCfg.map, players: hostCfg.players, scoreLimit: hostCfg.score, timeLimit: hostCfg.time, banned };
  $('btn-host-start').disabled = true;
  setHostStatus('Starting server…');
  try {
    const res = await native.hostStart({ port: 27015 });
    if (!res.ok) { setHostStatus(`Could not host: ${res.error}`, true, true); return; }
    game.hostInfo = res;
    try {
      // the AI spawns with guns from the allowed classes only
      await game.startMP('127.0.0.1', $('name').value.trim() || 'Host', true, { enabled: hostCfg.bots, difficulty: hostCfg.diff, cats: hostCfg.cats, level, settings });
      setStatus(`Hosting · others join with ${res.ips.join(' / ') || 'your LAN IP'}`);
      setHostStatus('');
      resumeGame();
    } catch (e) {
      await native.hostStop();
      setHostStatus(`Server started but could not connect: ${e.message}`, true, true);
    }
  } finally { refreshHost(); }
};

// ------------------------------------------------------------------ main menu
$('name').addEventListener('change', () => { game.playerName = $('name').value.trim() || 'Operator'; saveJSON('fp.name', game.playerName); });
$('btn-range').onclick = () => { game.editorTest = false; game.playerName = $('name').value.trim() || 'Operator'; game.startRange(); resumeGame(); };
$('btn-host').onclick = () => { setStatus(''); openHost(); };
$('btn-join').onclick = async () => {
  const ip = $('join-ip').value.trim();
  if (!ip) { setStatus('Enter the host\'s IP address.'); return; }
  saveJSON('fp.lastip', ip);
  setStatus(`Connecting to ${ip}…`);
  try {
    await game.startMP(ip, $('name').value.trim() || 'Operator', false);
    setStatus('');
    resumeGame();
  } catch (e) { setStatus(e.version ? `${e.message}.` : `${e.message}. Check the IP and that the host allowed the game through Windows Firewall (TCP 27015).`); }
};
$('join-ip').value = loadJSON('fp.lastip') || '';
$('btn-loadout').onclick = () => { returnTo = 'menu'; openLoadout(); };
$('btn-settings').onclick = () => { returnTo = 'menu'; openSettings(); };
$('btn-quit').onclick = () => native.quit();

// ------------------------------------------------------------------ pause
$('btn-resume').onclick = resumeGame;
$('btn-p-loadout').onclick = () => { returnTo = 'pause'; openLoadout(); };
$('btn-p-settings').onclick = () => { returnTo = 'pause'; openSettings(); };
$('btn-p-team').onclick = () => { game.net?.send({ t: 'switchteam' }); resumeGame(); };
$('btn-leave').onclick = async () => {
  gsReturn = null;
  const hosting = game.hosting;
  game.editorTest = false;
  game.leave();
  game.hosting = false;
  if (hosting) await native.hostStop();
  show('menu');
  setStatus('');
};
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Escape') return;
  if (!$('click-lock').classList.contains('hidden')) { game.paused = true; game.onUnlock(); return; }
  if (gunsmith.isOpen) gunsmith.back();
  else if (!$('host-picker').classList.contains('hidden')) $('host-picker').classList.add('hidden');
  else if (!$('host').classList.contains('hidden')) show('menu');
  else if (!$('loadout').classList.contains('hidden')) closeLoadout();
  else if (!$('settings').classList.contains('hidden')) closeSettings();
  else if (!$('pause').classList.contains('hidden')) resumeGame();
});

function back() {
  if (returnTo === 'game') resumeGame();
  else show(returnTo);
  if (returnTo === 'pause') $('pause-info').textContent = pauseInfo();
}

// ------------------------------------------------------------------ settings
const setMap = { 'set-sens': 'sens', 'set-adssens': 'adsSens', 'set-fov': 'fov', 'set-vol': 'vol' };
const checkMap = { 'set-togglecrouch': 'toggleCrouch', 'set-toggleads': 'toggleAds', 'set-shadows': 'shadows', 'set-bloom': 'bloom', 'set-debug': 'debug' };
function openSettings() {
  for (const [id, key] of Object.entries(setMap)) {
    const el = $(id); el.value = settings[key]; el.nextElementSibling.textContent = (+settings[key]).toFixed(key === 'fov' ? 0 : 2);
    el.oninput = () => { settings[key] = +el.value; el.nextElementSibling.textContent = (+el.value).toFixed(key === 'fov' ? 0 : 2); if (key === 'vol') game.audio.setVolume(settings.vol); saveJSON('fp.settings', settings); };
  }
  for (const [id, key] of Object.entries(checkMap)) {
    const el = $(id); el.checked = settings[key];
    el.onchange = () => { settings[key] = el.checked; saveJSON('fp.settings', settings); };
  }
  show('settings');
}
function closeSettings() { back(); }
$('btn-set-done').onclick = closeSettings;

// ------------------------------------------------------------------ loadout
// Five custom classes (classes.js), saved as 'fp.classes'. The loadout screen edits a copy (`work`); `draft` is the
// class being edited. Killstreaks are shared by all classes (work.ks). Done saves and equips the active class.
let loSlot = 'primary';
let classes = fixClasses(loadJSON('fp.classes'), loadJSON('fp.loadout'));
let work = null, draft = null, editIdx = 0;
let gsReturn = null;           // {idx, slot} while testing a gunsmith build in the range
const gunsmith = new Gunsmith();
game.setLoadout(loadoutOf(classes.list[classes.active], game.loadout.ks, game.loadout.sp));

let swapOK = false;            // the loadout screen was opened during spawn protection: Done swaps the class in place
function saveClasses(next, swapNow = false) {
  classes = fixClasses(next);
  saveJSON('fp.classes', classes);
  game.setLoadout(loadoutOf(classes.list[classes.active], next.ks ?? game.loadout.ks, next.sp ?? game.loadout.sp), swapNow);
}
const preview = { renderer: null, scene: null, cam: null, obj: null, raf: 0 };

function initPreview() {
  if (preview.renderer) return;
  const c = $('lo-preview');
  preview.renderer = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true });
  preview.renderer.setSize(c.width, c.height, false);
  preview.renderer.outputColorSpace = THREE.SRGBColorSpace;
  preview.scene = new THREE.Scene();
  preview.scene.add(new THREE.HemisphereLight(0xe8eef5, 0x3a3530, 1.6));
  const d = new THREE.DirectionalLight(0xffffff, 2.2); d.position.set(1, 2, 1.5); preview.scene.add(d);
  const rim = new THREE.DirectionalLight(0xd8a443, 1.2); rim.position.set(-2, 0.5, -1); preview.scene.add(rim);
  preview.cam = new THREE.PerspectiveCamera(30, c.width / c.height, 0.01, 20);
}

function setPreview(kind, id) {
  initPreview();
  if (preview.obj) preview.scene.remove(preview.obj);
  let obj, size;
  if (kind === 'gun') { const d = gunDef(id, draft?.att?.[id]); obj = buildGun(d); size = Math.max(0.35, d.model.len || 0.5); }
  else { obj = buildGrenade(GRENADES[id]); size = 0.22; }
  const wrap = new THREE.Group();
  const box = new THREE.Box3().setFromObject(obj);
  const center = box.getCenter(new THREE.Vector3());
  obj.position.sub(center);
  wrap.add(obj);
  preview.obj = wrap;
  preview.scene.add(wrap);
  const dist = size * 1.45 + 0.08;
  preview.cam.position.set(dist * 0.95, dist * 0.18, 0);
  preview.cam.lookAt(0, 0, 0);
  cancelAnimationFrame(preview.raf);
  const t0 = performance.now();
  const spin = () => {
    if ($('loadout').classList.contains('hidden')) return;
    const t = (performance.now() - t0) / 1000;
    wrap.rotation.y = Math.sin(t * 0.6) * 0.5;
    preview.renderer.render(preview.scene, preview.cam);
    preview.raf = requestAnimationFrame(spin);
  };
  spin();
}

function statBar(label, value, max, text) {
  const pct = Math.max(2, Math.min(100, (value / max) * 100));
  return `<div class="stat"><span>${label}</span><div class="bar"><i style="width:${pct}%"></i></div><span>${text}</span></div>`;
}

function showDetail(kind, id) {
  if (kind === 'gun') {
    const w = gunDef(id, draft?.att?.[id]);       // stats with this gun's attachments
    $('lo-name').textContent = w.name;
    $('lo-based').textContent = CATEGORIES[w.cat].replace(/s$/, '').toUpperCase();
    $('lo-desc').textContent = w.outline;
    let s = '';
    if (w.dmg) {
      const ttk = (n) => Math.ceil(100 / n);
      const stk = w.pellets > 1 ? Math.ceil(100 / (w.dmg[0] * w.pellets)) : ttk(w.dmg[0]);
      const ttkMs = Math.round((stk - 1) * 60000 / w.rpm);
      s += statBar('Damage (close)', w.dmg[0] * (w.pellets || 1), 220, w.pellets > 1 ? `${w.dmg[0]}×${w.pellets}` : w.dmg[0]);
      s += statBar('Range', w.range[1], 75, `${Math.round(w.range[0])}/${Math.round(w.range[1])} m`);
      // shotguns lose damage smoothly with distance: show what a full spread does further out
      if (w.falloff) for (const d of [10, 20]) s += statBar(`Damage at ${d} m`, damageAt(w, d) * w.pellets, 220, `${Math.round(damageAt(w, d))}×${w.pellets}`);
      s += statBar('Fire rate', w.rpm, 1200, `${w.rpm} rpm`);
      s += statBar('Close TTK', Math.max(0, 900 - ttkMs), 900, `${stk} hit${stk > 1 ? 's' : ''} · ${ttkMs} ms`);
      s += statBar('Recoil control', Math.max(0, 4.5 - w.recoil.v), 4.5, w.recoil.v.toFixed(2));
    }
    if (w.projectile) s += statBar('Blast radius', w.projectile.radius, 8, `${w.projectile.radius} m`) + statBar('Blast damage', w.projectile.damage, 200, w.projectile.damage);
    if (w.melee) s += statBar('Damage', w.melee.damage, 150, w.melee.damage) + statBar('Lunge', w.melee.lunge, 5, `${w.melee.lunge} m`);
    if (w.mag) s += statBar('Magazine', w.mag, 50, w.mag) + statBar('Reload', Math.max(0, 4 - (w.reload || w.perShell * w.mag)), 4, w.perShell ? `${+w.perShell.toFixed(2)}s / shell` : `${+w.reload.toFixed(2)}s / ${+w.reloadEmpty.toFixed(2)}s`);
    s += statBar('ADS speed', Math.max(0, 0.5 - w.adsTime), 0.4, `${Math.round(w.adsTime * 1000)} ms`);
    s += statBar('Mobility', w.move, 1.1, `${Math.round(w.move * 100)}%`);
    s += `<div class="stat"><span>Fire modes</span><span style="grid-column: span 2; color:#d8a443">${w.modes.join(' · ').toUpperCase()}</span></div>`;
    $('lo-stats').innerHTML = s;
    setPreview('gun', id);
  } else {
    const g = GRENADES[id];
    $('lo-name').textContent = g.name;
    $('lo-based').textContent = g.slot === 'lethal' ? 'LETHAL · E' : 'TACTICAL · Q';
    $('lo-desc').textContent = g.outline;
    let s = '';
    if (g.damage) s += statBar('Damage', g.damage, 200, g.damage);
    if (g.radius) s += statBar('Radius', g.radius, 20, `${g.radius} m`);
    if (g.stim) s += statBar('Heal', 100, 100, 'to full') + statBar('Use time', 1.5 - g.heal, 1.5, `${g.heal}s`);
    else s += statBar('Fuse', g.fuse > 9 ? 0 : g.fuse, 5, g.impact ? 'impact' : `${g.fuse}s${g.cook ? ' (cookable)' : ''}`);
    s += statBar('Carried', g.count, 3, `×${g.count}`);
    $('lo-stats').innerHTML = s;
    setPreview('nade', id);
  }
}

// killstreak details: kills needed and what it does
function showStreak(id) {
  const s = STREAKS[id];
  $('lo-name').textContent = s.name;
  $('lo-based').textContent = `KILLSTREAK · ${s.kills} KILLS IN A ROW`;
  $('lo-desc').textContent = s.desc;
  $('lo-stats').innerHTML = '';
  cancelAnimationFrame(preview.raf);
  if (preview.obj) { preview.scene.remove(preview.obj); preview.obj = null; preview.renderer.render(preview.scene, preview.cam); }
}

// perk details: no 3D preview, just the name, slot and what it does
function showPerk(id) {
  const p = PERKS[id];
  if (!p) return;
  const ps = PERK_SLOTS.find((s) => s.key === p.slot);
  $('lo-name').textContent = p.name;
  $('lo-based').textContent = `${ps.label} · ${ps.kind}`.toUpperCase();
  $('lo-desc').textContent = p.desc;
  $('lo-stats').innerHTML = '';
  cancelAnimationFrame(preview.raf);
  if (preview.obj) { preview.scene.remove(preview.obj); preview.obj = null; preview.renderer.render(preview.scene, preview.cam); }
}

// Attachments of the gun in this slot: what's on it, and the button into the gunsmith.
function renderAttachments() {
  const el = $('lo-att');
  const id = (loSlot === 'primary' || loSlot === 'secondary') ? draft[loSlot] : null;
  const takes = id && ['muzzle', 'optic', 'grip', 'mag', 'ammo', 'stock', 'laser', 'light'].some((c) => optionsFor(id, c).length);
  if (!takes) { el.innerHTML = id ? '<h4>Attachments</h4><div class="att-none">This weapon takes no attachments.</div>' : ''; return; }
  const names = attSummary(cleanAtt(id, draft.att[id]));
  el.innerHTML = `<h4>Attachments · ${names.length}/${MAX_ATT}</h4><div class="att-list">${names.length ? names.map((n) => `<span>${escapeHtml(n)}</span>`).join('') : '<em>Stock: no attachments</em>'}</div>`
    + `<button id="btn-gunsmith" class="primary">Gunsmith · ${escapeHtml(WEAPONS[id].name)}</button>`;
  $('btn-gunsmith').onclick = () => openGunsmith(loSlot);
}

function openGunsmith(slot) {
  const id = draft[slot];
  loSlot = slot;
  show('gunsmith');
  cancelAnimationFrame(preview.raf);
  gunsmith.open({
    id, att: draft.att[id], className: `${draft.name} · ${slot}`,
    canTest: game.mode !== 'mp',
    onChange: (att) => { draft.att[id] = att; },
    onClose: () => { show('loadout'); renderClasses(); renderList(); },
    onTest: () => testInRange(slot),
  });
}

// Test in Firing Range: equip the class being edited, go to the range (or stay there) holding that gun
function testInRange(slot) {
  work.active = editIdx;
  work.ks = fixStreaks(work.ks); delete work.ksOrder;
  saveClasses(work);
  gsReturn = { idx: editIdx, slot };
  if (game.mode !== 'range') { game.editorTest = false; game.playerName = $('name').value.trim() || 'Operator'; game.startRange(); }
  game.weapons.equip(slot === 'secondary' ? 1 : 0, true);
  resumeGame();
  game.hud.toast('TESTING ' + WEAPONS[draft[slot]].name.toUpperCase(), 'Press B to go back to the Gunsmith', 2.5);
}

// the five class buttons, the name box and Equip
function renderClasses() {
  $('lo-classes').innerHTML = work.list.map((c, i) => `<button data-i="${i}" class="${i === editIdx ? 'sel' : ''} ${i === work.active ? 'on' : ''}"><b>${escapeHtml(c.name)}</b><small>${escapeHtml(WEAPONS[c.primary].name)} · ${escapeHtml(WEAPONS[c.secondary].name)}</small></button>`).join('');
  $('lo-classes').querySelectorAll('button').forEach((b) => { b.onclick = () => { selectClass(+b.dataset.i); renderList(); }; });
  $('lo-classname').value = draft.name;
}
// picking a class equips it (it's the one you spawn with), as well as opening it for editing
function selectClass(i) {
  editIdx = Math.max(0, Math.min(CLASS_COUNT - 1, i));
  draft = work.list[editIdx];
  work.active = editIdx;
  renderClasses();
}
$('lo-classname').oninput = () => {
  draft.name = $('lo-classname').value.slice(0, 24);
  const b = $('lo-classes').querySelector(`button[data-i="${editIdx}"] b`);
  if (b) b.textContent = draft.name || '…';
};
$('lo-classname').onchange = () => { if (!draft.name.trim()) { draft.name = `Class ${editIdx + 1}`; renderClasses(); } };

const slot2Name = () => draft.perk2 === TWO_PRIMARIES ? 'Primary 2' : 'Secondary';
function renderList() {
  document.querySelectorAll('.lo-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.slot === loSlot));
  document.querySelector('.lo-tabs button[data-slot="secondary"]').textContent = slot2Name();
  const list = $('lo-list');
  list.innerHTML = '';
  const addBtn = (id, label, sub, kind) => {
    const b = document.createElement('button');
    b.innerHTML = `<span>${label}</span><em>${sub}</em>`;
    b.classList.toggle('sel', draft[loSlot] === id);
    b.onclick = () => {
      // Packhorse: picking the gun that's in the other slot swaps the two
      if (loSlot === 'primary' && draft.secondary === id) draft.secondary = draft.primary;
      draft[loSlot] = id; fixSecondary(draft); renderList();
    };
    b.onmouseenter = () => showDetail(kind, id);
    if (kind === 'gun' && WEAPONS[id].cat === 'dev') {
      b.classList.add('dev');
      // in a match with other humans the gun is swapped out on spawn, so say so
      if (game.mode === 'mp' && !game.devAllowed) b.querySelector('em').textContent = 'off · other players in match';
    }
    if (kind === 'gun' && game.mode === 'mp' && game.banned?.has(id)) {
      b.classList.add('banned');
      b.querySelector('em').textContent = 'not allowed in this match';
    }
    list.appendChild(b);
  };
  if (loSlot === 'ks') {
    // Killstreaks or Specialist (bonus perks instead), shared by every class
    const sw = document.createElement('div'); sw.className = 'ks-mode';
    sw.innerHTML = '<button data-m="0">Killstreaks</button><button data-m="1">Specialist (perks)</button>';
    sw.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', (b.dataset.m === '1') === work.sp.on);
      b.onclick = () => { work.sp.on = b.dataset.m === '1'; renderList(); };
    });
    list.appendChild(sw);
    if (work.sp.on) {
      // pick three perks from any slot, earned in the order picked; picking a fourth swaps out the oldest
      const h = document.createElement('div'); h.className = 'cat';
      h.textContent = `Specialist · 3 bonus perks at ${SPEC_KILLS.join(' / ')} kills · every perk at ${SPEC_ALL}`; list.appendChild(h);
      const mine = perksOf(draft);
      for (const [id, p] of Object.entries(PERKS)) {
        if (p.classOnly) continue;          // (Packhorse only matters at spawn)
        const i = work.sp.perks.indexOf(id);
        const b = document.createElement('button');
        b.className = 'ks';
        b.innerHTML = `<span><b>${i >= 0 ? SPEC_KILLS[i] : ''}</b>${p.name}</span><em>${i >= 0 ? SPEC_KILLS[i] + ' kills' : mine.has(id) ? 'already in this class' : PERK_SLOTS.find((s) => s.key === p.slot).kind}</em>`;
        b.classList.toggle('sel', i >= 0);
        b.onclick = () => {
          if (i >= 0) work.sp.perks = work.sp.perks.filter((x) => x !== id);
          else { if (work.sp.perks.length >= 3) work.sp.perks.shift(); work.sp.perks.push(id); }
          renderList();
        };
        b.onmouseenter = () => showPerk(id);
        list.appendChild(b);
      }
      const all = document.createElement('button'); all.className = 'ks'; all.disabled = true;
      all.innerHTML = `<span><b>${SPEC_ALL}</b>Specialist Bonus</span><em>every perk until you die</em>`;
      list.appendChild(all);
      showPerk(work.sp.perks[0] || 'fleetfoot');
      renderAttachments(); renderSummary();
      return;
    }
    // pick three; picking a fourth swaps out the one picked longest ago
    const h = document.createElement('div'); h.className = 'cat'; h.textContent = `Killstreaks · pick 3 (${work.ks.length}/3) · shared by every class`; list.appendChild(h);
    for (const id of STREAK_IDS) {
      const s = STREAKS[id], on = work.ks.includes(id);
      const b = document.createElement('button');
      b.className = 'ks';
      b.innerHTML = `<span><b>${s.kills}</b>${s.name}</span><em>${on ? 'picked' : s.kills + ' kills'}</em>`;
      b.classList.toggle('sel', on);
      b.onclick = () => {
        if (on) work.ks = work.ks.filter((x) => x !== id);
        else { work.ksOrder = (work.ksOrder || work.ks.slice()).filter((x) => work.ks.includes(x)); if (work.ks.length >= 3) { const old = work.ksOrder.shift(); work.ks = work.ks.filter((x) => x !== old); } work.ks.push(id); work.ksOrder.push(id); }
        renderList();
      };
      b.onmouseenter = () => showStreak(id);
      list.appendChild(b);
    }
    showStreak(work.ks[0] || 'recon');
  } else if (loSlot === 'perks') {
    for (const ps of PERK_SLOTS) {
      const h = document.createElement('div'); h.className = 'cat'; h.textContent = `${ps.label} · ${ps.kind}`; list.appendChild(h);
      for (const [id, p] of Object.entries(PERKS)) {
        if (p.slot !== ps.key) continue;
        const b = document.createElement('button');
        b.innerHTML = `<span>${p.name}</span><em>${ps.label}</em>`;
        b.classList.toggle('sel', draft[ps.key] === id);
        b.onclick = () => { draft[ps.key] = id; fixSecondary(draft); renderList(); };   // no Packhorse: slot 2 back to a sidearm
        b.onmouseenter = () => showPerk(id);
        list.appendChild(b);
      }
    }
    showPerk(draft.perk1);
  } else if (loSlot === 'primary' || loSlot === 'secondary') {
    // with Packhorse the secondary slot lists the primaries too (all but the one already in the primary slot)
    const cats = loSlot === 'primary' ? PRIMARY_CATS : secondaryCats(draft);
    for (const cat of cats) {
      const h = document.createElement('div'); h.className = 'cat'; h.textContent = CATEGORIES[cat]; list.appendChild(h);
      for (const [id, w] of Object.entries(WEAPONS)) {
        if (w.cat !== cat) continue;
        if (loSlot === 'secondary' && id === draft.primary) continue;
        if (id === 'knife' && loSlot === 'secondary') { addBtn(id, w.name, 'melee', 'gun'); continue; }
        addBtn(id, w.name, w.mag ? `${w.mag} rd · ${w.rpm} rpm` : '', 'gun');
      }
    }
    showDetail('gun', draft[loSlot]);
  } else {
    for (const [id, g] of Object.entries(GRENADES)) if (g.slot === loSlot) addBtn(id, g.name, `×${g.count}`, 'nade');
    showDetail('nade', draft[loSlot]);
  }
  renderAttachments();
  renderSummary();
}

function renderSummary() {
  const n = (id) => { const k = Object.keys(cleanAtt(id, draft.att?.[id])).length; return k ? ` (+${k})` : ''; };
  $('lo-summary').textContent = `${draft.name}${editIdx === work.active ? ' (equipped)' : ''}  ·  Primary: ${WEAPONS[draft.primary].name}${n(draft.primary)}  ·  ${slot2Name()}: ${WEAPONS[draft.secondary].name}${n(draft.secondary)}  ·  Lethal: ${GRENADES[draft.lethal].name}  ·  Tactical: ${GRENADES[draft.tactical].name}  ·  Perks: ${PERK_SLOTS.map((s) => PERKS[draft[s.key]]?.name || '—').join(', ')}  ·  ${work.sp?.on ? 'Specialist: ' + work.sp.perks.map((k) => PERKS[k].name).join(', ') : 'Streaks: ' + (work.ks || []).map((k) => STREAKS[k].kills).join('/')}  ·  Knife always on 3 / V`;
}

document.querySelectorAll('.lo-tabs button').forEach((b) => { b.onclick = () => { loSlot = b.dataset.slot; renderList(); }; });

function openLoadout() {
  swapOK = game.canSwapLoadout();
  work = { ...structuredClone(classes), ks: (game.loadout.ks || []).slice(), sp: fixSpec(game.loadout.sp) };
  show('loadout');
  selectClass(gsReturn ? gsReturn.idx : classes.active);
  renderList();
}
function closeLoadout() {
  work.ks = fixStreaks(work.ks); delete work.ksOrder;
  saveClasses(work, swapOK);
  swapOK = false;
  gsReturn = null;
  cancelAnimationFrame(preview.raf);
  back();
}
$('btn-lo-done').onclick = closeLoadout;

// ------------------------------------------------------------------ auto-update (updater.js, main process)
// The update check runs once, when the client opens. Asset-only updates hot-load: the page reloads itself as soon as
// the player is idle on the main menu. Critical updates (weapons, rules...) and new exes need a restart, and every way
// into play is locked until then.
const PLAY_BUTTONS = ['btn-range', 'btn-host', 'btn-join', 'btn-editor'];
const playLocked = () => updState.state === 'restart' || updState.state === 'manual';
function renderUpdate() {
  const s = updState;
  const what = s.kind === 'exe' ? 'the new ClankWar.exe' : `build ${s.latest}`;
  const t = {
    checking: 'Checking for updates…',
    downloading: `Downloading ${what}… ${Math.round((s.progress || 0) * 100)}%`,
    current: s.justUpdated ? `Updated to build ${s.justUpdated}` : `Up to date · build ${s.build}`,
    hot: `Build ${s.latest} downloaded · loading it…`,
    restart: `Build ${s.latest} is downloaded. Restart the game to apply it: hosting, joining and play are locked until you do.`,
    manual: `Build ${s.latest} needs a new ClankWar.exe that couldn't be installed automatically (${s.message}). Download it to keep playing.`,
    error: s.message || '',
  }[s.state] || '';
  const btn = { restart: 'Restart now', manual: 'Download' }[s.state] || '';
  $('update-bar').classList.toggle('hidden', !t);
  $('update-bar').classList.toggle('lock', playLocked());
  $('update-bar').classList.toggle('busy', s.state === 'checking' || s.state === 'downloading' || s.state === 'hot');
  $('update-text').textContent = t;
  $('update-btn').textContent = btn;
  $('update-btn').classList.toggle('hidden', !btn);
  for (const id of PLAY_BUTTONS) $(id).classList.toggle('locked', playLocked());
  maybeHotLoad();
}
function onMenu() { return !game.mode && !$('menu').classList.contains('hidden'); }
function maybeHotLoad() { if (upd && updState.state === 'hot' && onMenu()) upd.apply(); }
function blockPlay(e) {
  if (!playLocked()) return;
  e.stopImmediatePropagation(); e.preventDefault();
  setStatus('Restart the game to finish updating first.');
}
if (upd) {
  for (const id of PLAY_BUTTONS) $(id).addEventListener('click', blockPlay, true);
  // nothing else gets into play either (gunsmith "test in range", editor test-play)
  for (const k of ['startRange', 'startMP']) {
    const f = game[k].bind(game);
    game[k] = (...a) => { if (playLocked()) throw new Error('Restart the game to finish updating first'); return f(...a); };
  }
  $('update-btn').onclick = () => (updState.state === 'manual' ? upd.openPage() : upd.restart());
  upd.onStatus((s) => { updState = s; renderUpdate(); });
  upd.status().then((s) => { updState = s; renderUpdate(); });
}

// saved levels' data moves from localStorage to IndexedDB (level.js LevelStore)
LevelStore.migrate().catch((e) => console.warn('Level migration failed', e));
show('menu');
