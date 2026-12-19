// Game orchestration: rendering, input, modes (firing range / LAN TDM), combat resolution, networking glue.
import * as THREE from './three.js';
import { World, rayAABB } from './world.js';
import { MAPS } from './maps.js';
import { buildLevel, deserializeLevel } from './level.js';
import { Player } from './player.js';
import { WeaponController } from './weapon.js';
import { Projectiles } from './projectiles.js';
import { Effects } from './effects.js';
import { Audio } from './audio.js';
import { Hud, escapeHtml } from './hud.js';
import { Chat } from './chat.js';
import { Dummy, RemotePlayer } from './targets.js';
import { Net } from './net.js';
import { BotManager } from './bots.js';
import { ZombieManager, updateZombieFx } from './zombies.js';
import { ZombieShop } from './zshop.js';
import { KillcamRecorder, KillcamPlayer } from './killcam.js';
import { WEAPONS, GRENADES, DEFAULT_LOADOUT, PRIMARY_CATS, SECONDARY_CATS, isDevWeapon, isLongGun } from './weapons.js';
import { DEFAULT_PERKS, perksOf, fixPerks, fixSpec, PERKS, SPEC_KILLS, SPEC_ALL, SPEC_PERKS } from './perks.js';
import { fixSecondary } from './classes.js';
import { ScopeGlints } from './glint.js';
import { EdgeBarrier } from './barrier.js';
import { Drops } from './drops.js';
import { Killstreaks, KS_WEAPON_NAMES, fixStreaks } from './killstreaks.js';
import { Fires, makeFlames, animateFlames } from './fire.js';
import { buildGrenade } from './models.js';
import { TacGear } from './tacgear.js';
import * as VOICE from './voicelines.js';
import { Ragdolls } from './ragdoll.js';
import { EffectComposer } from './vendor/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/postprocessing/OutputPass.js';

const SCAV_NADE_TIME = 30;     // Scavenger: one lethal and one tactical back every 30 s (server.js has the same number)

const D2R = Math.PI / 180;
const PORT = 27015;
const TEAM_NAMES = ['Blue', 'Opfor'];
const MULTI_KILL_GAP = 4;        // seconds allowed between kills of a double / triple kill
const END_BANNER = 3.5;          // seconds the VICTORY / DEFEAT banner holds (everyone frozen) before the final killcam

export class Game {
  constructor(canvas, settings) {
    this.settings = settings;
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.autoClear = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.03, 900);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.vmScene = new THREE.Scene();
    this.vmCam = new THREE.PerspectiveCamera(56, 16 / 9, 0.005, 10);
    this.vmScene.add(new THREE.HemisphereLight(0xe6eef6, 0x5a524a, 2.0));
    const vmSun = new THREE.DirectionalLight(0xfff2dd, 2.4); vmSun.position.set(0.6, 1, 0.4); this.vmScene.add(vmSun);
    const vmFill = new THREE.DirectionalLight(0xbcd0ff, 0.9); vmFill.position.set(-1, 0.2, 0.5); this.vmScene.add(vmFill);

    this.hemi = new THREE.HemisphereLight(0xcfdcec, 0x4a4238, 1.25);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera; sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 300;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.sunDir = new THREE.Vector3(40, 80, 30).normalize();

    this.world = new World(this.scene);
    this.effects = new Effects(this.scene);
    this.audio = new Audio();
    this.hud = new Hud();
    this.chat = new Chat(this);       // text chat in a match (chat.js)
    this.player = new Player();
    this.weapons = new WeaponController(this);
    this.projectiles = new Projectiles(this);
    this.dummies = [];
    this.remotes = new Map();
    this.killcamRec = new KillcamRecorder(this);
    this.killcam = null;
    this.net = null;

    this.mode = null;                 // 'range' | 'mp'
    this.paused = false;
    this.loadout = fixPerks({ ...DEFAULT_LOADOUT, ...DEFAULT_PERKS, ...(loadJSON('fp.loadout') || {}) });
    this.loadout.ks = fixStreaks(this.loadout.ks);   // the three killstreaks picked on the loadout screen
    this.loadout.sp = fixSpec(this.loadout.sp);       // ... or Specialist bonus perks instead (perks.js)
    this.perks = new Set();          // perks in effect this life (from the loadout at spawn)
    this.glints = new ScopeGlints(this.scene);   // enemy sniper scope glints
    this.barrier = new EdgeBarrier(this.scene);  // "DO NOT ENTER" at a level-editor level's edge (barrier.js)
    this.drops = new Drops(this);                // guns dropped by the dead
    this.ks = new Killstreaks(this);             // killstreaks: earning, using, the live ones
    this.ragdolls = new Ragdolls(this.scene, this.world);   // the dead (ragdoll.js)
    this.fires = new Fires(this);                // Molotov / White Phosphorus fire patches
    this.tac = new TacGear(this);                // lasers and weapon lights (beams, glare, your torch)
    this.pendingLoadout = null;
    this.nades = { tactical: 2, lethal: 1 };
    this.nadeRefill = 0;
    this.cook = null;
    this.myTeam = 0; this.myId = -1;
    this.scores = [0, 0]; this.timeLeft = 900; this.phase = 'playing'; this.scoreLimit = 75;
    this.serverPlayers = [];
    this.rangeStats = { kills: 0, deaths: 0, shots: 0 };
    this.deathTimer = 0; this.killerName = '';
    this.stateTimer = 0;
    this.shake = 0;
    this.time = 0;

    // input
    this.keys = new Set(); this.pressed = new Set();
    this.mouse = { left: false, right: false, leftPressed: false, rightPressed: false, dx: 0, dy: 0, wheel: 0 };
    this.locked = false;
    this.bindInput();

    this.onResize();
    window.addEventListener('resize', () => this.onResize());
    this.last = performance.now();
    this.fpsAcc = 0; this.fpsFrames = 0; this.fps = 0;
    requestAnimationFrame((t) => this.loop(t));
  }

  // ------------------------------------------------------------------ setup
  onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vmCam.aspect = w / h; this.vmCam.updateProjectionMatrix();
    this.composer?.setSize(w, h);
  }

  baseVFov() {
    const h = this.settings.fov * D2R;
    return 2 * Math.atan(Math.tan(h / 2) / this.camera.aspect) / D2R;
  }

  bindInput() {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') e.preventDefault();
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
      if (this.chat.tryOpen(e)) return;            // Enter / T / Y: open the chat box
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (e.code === 'KeyB' && this.mode && this.onLoadoutKey) this.onLoadoutKey();
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.left = this.mouse.right = false; });
    this.canvas.addEventListener('mousedown', () => { if (this.mode && !this.locked && !this.uiOpen) this.lock(); });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) { this.mouse.right = true; this.mouse.rightPressed = true; }
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouse.dx += e.movementX; this.mouse.dy += e.movementY;
    });
    document.addEventListener('wheel', (e) => { if (this.locked) this.mouse.wheel += Math.sign(e.deltaY); });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (this.locked) this.onLockState?.(true);
      if (!this.locked && this.mode && !this.uiOpen && !this.chat.open && this.onUnlock) this.onUnlock();   // (chat lets go of the mouse itself)
    });
    // the browser refused to capture the mouse (too long after a click, or too soon after Esc released it)
    document.addEventListener('pointerlockerror', () => this.onLockState?.(false));
  }

  // Capture the mouse. Browsers only allow this right after a click or key press, and not for about a second
  // after the player released it with Esc; when it's refused, the game shows a "click to play" prompt instead of
  // carrying on with a free cursor (see watchLock).
  lock() {
    this.audio.init();
    this.lockAskedAt = performance.now();
    const fail = () => this.onLockState?.(false);
    const plain = () => { try { const q = this.canvas.requestPointerLock(); if (q && q.catch) q.catch(fail); } catch (_) { fail(); } };
    try {
      const p = this.canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(plain);               // raw input not supported: ask again without it
    } catch (_) { plain(); }
  }

  // In play (not in a menu) but the mouse isn't captured: say so after a short grace period.
  watchLock() {
    const inPlay = this.mode && !this.uiOpen && !this.paused && !this.forceInput && !this.editor?.active && !this.chat.open;
    if (!inPlay || this.locked) { this.unlockedSince = 0; return; }
    const now = performance.now();
    if (!this.unlockedSince) this.unlockedSince = now;
    if (now - this.unlockedSince > 350 && now - (this.lockAskedAt || 0) > 350) this.onLockState?.(false);
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  applyEnvironment(meta) {
    this.scene.background = new THREE.Color(meta.sky);
    this.scene.fog = new THREE.Fog(meta.fog[0], meta.fog[1], meta.fog[2]);
    this.sunDir.set(...meta.sun).normalize();
    // optional per-map lighting (night / overcast maps): meta.light = {hemi, sun, sky, ground, sunColor}
    const L = meta.light || {};
    this.hemi.intensity = L.hemi ?? 1.25; this.hemi.color.set(L.sky ?? 0xcfdcec); this.hemi.groundColor.set(L.ground ?? 0x4a4238);
    this.sun.intensity = L.sun ?? 2.4; this.sun.color.set(L.sunColor ?? 0xfff0d8);
    this.mapMeta = meta;
  }

  // ------------------------------------------------------------------ modes
  // The firing range, or (with `level`, an in-memory custom level) a test-play of a level-editor level with the
  // same offline rules: dummies, infinite reserve ammo, grenade refills.
  startRange(level = null) {
    this.leave(true);
    this.audio.init();
    this.mode = 'range';
    this.phase = 'playing';
    const meta = level ? buildLevel(this.world, level) : MAPS.range(this.world);
    this.applyEnvironment(meta);
    this.dummies = meta.dummies.map((d, i) => new Dummy(this.scene, d, i));
    this.myTeam = 0; this.myId = 'me';
    this.scores = [0, 0];
    this.rangeStats = { kills: 0, deaths: 0, shots: 0 };
    this.respawn();
    this.hud.show(true);
    if (level) this.hud.toast(meta.name.toUpperCase(), 'Test play · Esc for the menu · B for loadout', 2.5);
    else this.hud.toast('FIRING RANGE', 'Press B to change loadout', 2.5);
  }

  async startMP(host, name, hosting, botOpts = {}) {
    this.leave(true);
    this.audio.init();
    const net = new Net((m) => this.onNet(m), () => this.onDisconnect());
    const extra = hosting ? { host: true, bots: botOpts.enabled !== false, diff: botOpts.difficulty || 'normal', level: botOpts.level || undefined, settings: botOpts.settings || undefined } : {};
    const welcome = await net.connect(host, PORT, name, extra);
    this.net = net;
    net.onFire = () => { this.spawnProtUntil = 0; this.firedSinceSpawn = true; };
    this.mode = 'mp';
    this.editorTest = false;
    this.devAllowed = true; // server says otherwise as soon as a second human is in
    this.hosting = hosting;
    this.myId = welcome.id; this.myTeam = welcome.team;
    this.roster = null;                             // (snapshots are deltas: wait for a full one)
    this.scoreLimit = welcome.scoreLimit; this.phase = welcome.phase;
    this.matchTime = welcome.matchTime || 900;
    this.banned = new Set(Array.isArray(welcome.banned) ? welcome.banned : []);   // guns the host turned off
    let meta;
    if (welcome.map === 'custom') {
      // a level-editor level sent by the host; validated before anything is built from it
      try { meta = buildLevel(this.world, deserializeLevel(welcome.level)); } catch (e) { this.leave(true); throw new Error(`The host's custom level could not be loaded (${e.message})`); }
    } else meta = (MAPS[welcome.map] || MAPS.kestrel)(this.world);
    this.applyEnvironment(meta);
    this.dummies = [];
    // Zombies mode (co-op against the host-run horde, zombies.js): 'rounds' | 'endless'; null in Team Deathmatch
    this.zmode = welcome.mode === 'zombies' ? (welcome.zmode === 'endless' ? 'endless' : 'rounds') : null;
    this.teamNames = this.zmode ? welcome.teamNames : TEAM_NAMES;
    this.zstate = null;
    this.bots = welcome.botOwner ? (this.zmode ? new ZombieManager(this, welcome.botDiff) : new BotManager(this, welcome.botDiff, botOpts.cats)) : null;
    this.zPoints = undefined;
    this.zshop = this.zmode ? new ZombieShop(this) : null;   // points, wall guns, mystery box
    this.drops.sync(welcome.drops);                 // guns already lying around
    this.hud.show(true);
    this.respawn();
    const mins = Math.floor(this.matchTime / 60), secs = String(Math.round(this.matchTime % 60)).padStart(2, '0');
    window.native?.confineCursor?.(true);          // keep the mouse inside the window for the whole match
    if (this.phase === 'starting') this.beginStart(welcome.startIn ?? 0);
    else if (this.zmode) this.hud.toast(`ZOMBIES · ${this.zmode.toUpperCase()}`, 'Survive the horde together', 3);
    else this.hud.toast('TEAM DEATHMATCH', `You are on ${TEAM_NAMES[this.myTeam]} · first to ${this.scoreLimit} kills or ${mins}:${secs}`, 3);
    if ([this.loadout.primary, this.loadout.secondary].some((id) => this.banned.has(id))) {
      setTimeout(() => this.hud.toast('LOADOUT CHANGED', 'The host turned off one of your guns for this match', 2.5), 3200);
    }
  }

  leave(silent) {
    if (this.killcam) this.endKillcam(true);
    this.hideBanner();
    this.killcamRec.reset();
    if (this.net) { this.net.close(); this.net = null; }
    this.chat.reset();
    this.bots = null;
    for (const d of this.dummies) d.dispose();
    this.dummies = [];
    for (const r of this.remotes.values()) r.dispose();
    this.remotes.clear();
    this.glints.clear();
    this.drops.clear();
    this.ks.reset();
    this.fires.clear();
    this.ragdolls.clear();
    this.burning = false;
    this.projectiles.clear();
    this.effects.clear();
    this.world.clear();
    if (this.mode === 'mp') window.native?.confineCursor?.(false);
    this.mode = null;
    // forget the old match state: an 'ended' phase would otherwise pin the scoreboard and block input in the range
    this.phase = 'playing'; this.timeLeft = 900; this.scores = [0, 0];
    this.banned = new Set();
    this.zshop?.dispose(); this.zshop = null;
    this.zmode = null; this.zstate = null; this.teamNames = TEAM_NAMES;
    this.hud.show(false);
    this.hud.showScoreboard(false);
    document.getElementById('death').classList.add('hidden');
    this.hud.center('');
    this.cook = null;
    if (this.stim) this.endStim();
    if (!silent) this.unlock();
  }

  onDisconnect() {
    const wasMP = this.mode === 'mp';
    this.leave();
    if (wasMP && this.onDisconnected) this.onDisconnected();
  }

  // swapNow: the loadout screen was opened during spawn protection (canSwapLoadout), so a match applies it right away
  setLoadout(lo, swapNow = false) {
    this.loadout = { ...lo };
    saveJSON('fp.loadout', this.loadout);
    if (!this.mode) return;
    if (this.mode === 'range' && this.player.alive) {
      // range: apply immediately
      this.applyPerks();
      this.weapons.setLoadout(this.loadout, true);
      this.nades = this.fullNades();
      this.updateNadeHud();
    } else if (this.mode === 'mp' && this.player.alive && swapNow && !this.firedSinceSpawn) {
      // just spawned: swap to the new class in place (fresh guns, grenades and perks), no respawn
      this.pendingLoadout = null;
      this.applyPerks();
      if (!this.perks.has('nvg')) this.nvOn = false;
      this.weapons.setLoadout(this.effectiveLoadout(), false);
      this.nades = this.fullNades();
      this.updateNadeHud();
      this.net?.send({ t: 'perks', perks: [...this.perks] });
      this.hud.toast('LOADOUT UPDATED', '', 1.2);
    } else {
      this.pendingLoadout = { ...lo };
      this.hud.toast('LOADOUT UPDATED', 'Applies on next spawn', 1.6);
    }
  }

  // a class change made now can still be swapped in place (still spawn-protected, haven't fired)
  canSwapLoadout() {
    return this.mode === 'mp' && this.player.alive && (this.phase === 'starting' || this.time < (this.spawnProtUntil || 0)) && !this.firedSinceSpawn;
  }

  chooseSpawn() {
    const w = this.world;
    // shared spawns only once the match is live: everyone starts at their own team's spawns
    let list = this.mode === 'mp' ? [...w.spawns[this.myTeam], ...(this.phase === 'playing' ? w.spawns.any.filter((s) => s.shared) : [])] : w.spawns.any;
    if (!list.length) list = w.spawns.any;
    if (this.mode !== 'mp') return list[0];
    const enemies = [...this.remotes.values()].filter((r) => r.alive && r.team !== this.myTeam);
    const scored = list.map((s) => {
      let minD = 999, seen = 0;
      for (const e of enemies) {
        const d = e.pos.distanceTo(s.p);
        minD = Math.min(minD, d);
        if (d < 40 && this.world.lineOfSight(e.head(), s.p.clone().add(new THREE.Vector3(0, 1.6, 0)))) seen++;
      }
      return { s, score: minD - seen * 40 + Math.random() * 10 };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0].s;
  }

  // The loadout actually carried: developer guns are swapped out in a match once other humans are in.
  // (The saved preference is kept, so it comes back if you're alone again.)
  // Guns the host turned off on the host screen are swapped for the first allowed one in that slot.
  effectiveLoadout() {
    const lo = fixSecondary({ ...this.loadout });    // a primary in the secondary slot needs Packhorse
    if (this.mode !== 'mp') return lo;
    for (const slot of ['primary', 'secondary']) if (!this.gunAllowed(lo[slot])) lo[slot] = this.fallbackGun(slot) || lo[slot];
    // Zombies: you start with your class's pistol (or the default one) and nothing else; guns cost points (zshop.js)
    if (this.zmode) { const pistol = WEAPONS[lo.secondary]?.cat === 'pistol' ? lo.secondary : DEFAULT_LOADOUT.secondary; lo.primary = pistol; lo.secondary = 'knife'; }
    return lo;
  }

  gunAllowed(id) {
    if (this.mode !== 'mp') return true;
    if (this.banned?.has(id)) return false;
    return !(isDevWeapon(id) && !this.devAllowed);
  }

  fallbackGun(slot) {
    if (this.gunAllowed(DEFAULT_LOADOUT[slot])) return DEFAULT_LOADOUT[slot];
    const cats = slot === 'primary' ? PRIMARY_CATS : SECONDARY_CATS;
    for (const cat of cats) {
      if (cat === 'dev') continue;
      for (const [id, w] of Object.entries(WEAPONS)) if (w.cat === cat && this.gunAllowed(id)) return id;
    }
    return null;
  }

  respawn() {
    const sp = this.chooseSpawn();
    if (this.pendingLoadout) { this.loadout = this.pendingLoadout; this.pendingLoadout = null; }
    this.applyPerks();
    this.player.spawn(sp.p, sp.yaw);
    this.weapons.setLoadout(this.effectiveLoadout(), this.mode === 'range');
    this.nades = this.fullNades();
    this.scavT = { lethal: 0, tactical: 0 };
    this.updateNadeHud();
    this.hud.setHealth(100);
    this.player.armorSlow = false; this.ks.setArmor(0);
    if (!this.perks.has('nvg')) this.nvOn = false;
    document.getElementById('death').classList.add('hidden');
    this.net?.send({ t: 'respawn', p: sp.p.toArray(), perks: [...this.perks] });
    this.spawnProtUntil = this.mode === 'mp' ? this.time + 4 : 0;      // matches the server's SPAWN_PROTECT
    this.firedSinceSpawn = false;
    if (this.startBanner) this.weapons.readyUp();          // (re)spawned for the countdown: ready the new gun
  }

  // Perks from the loadout take effect for this life; the player and weapon code read the same Set.
  applyPerks() {
    this.perks = perksOf(this.loadout);
    this.player.perks = this.perks;
    this.weapons.perks = this.perks;
  }

  // Specialist: a kill in this life reached `streak`; hand out the bonus perk(s) for it (they last until death)
  specialistKill(streak) {
    const sp = this.loadout.sp;
    if (!sp?.on || !this.player.alive) return;
    const i = SPEC_KILLS.indexOf(streak);
    if (i >= 0) this.grantPerks([sp.perks[i]], 'SPECIALIST');
    if (streak === SPEC_ALL) this.grantPerks(SPEC_PERKS, 'SPECIALIST BONUS');
  }

  grantPerks(ids, title) {
    const fresh = ids.filter((id) => PERKS[id] && !this.perks.has(id));
    if (!fresh.length) { this.hud.toast(title, 'Already active', 1.4); return; }
    for (const id of fresh) {
      this.perks.add(id);                   // the same Set the player and weapon code read, so it works straight away
      if (id === 'bandolier') {              // what Bandolier gives at spawn: two more magazines and a grenade of each
        for (const s of this.weapons.slots) if (s?.def.mag) s.reserve += s.def.mag * 2;
        this.nades.lethal++; this.nades.tactical++;
        this.updateNadeHud(); this.hud.setWeapon(this.weapons.slot, this.weapons);
      }
    }
    this.net?.send({ t: 'perks', perks: [...this.perks], sp: 1 });
    this.hud.toast(title, fresh.length > 3 ? 'Every perk until you die' : fresh.map((id) => PERKS[id].name).join(', '), 2.2);
    this.audio.click('equip');
    this.ks.renderHud();
  }

  // Scavenger: a lethal / tactical you've used comes back every SCAV_NADE_TIME seconds, up to what you spawned with.
  // Each slot's timer only runs while that slot is below its maximum (so it starts when you use one).
  scavengeNades(dt) {
    const full = this.fullNades(), T = this.scavT || (this.scavT = { lethal: 0, tactical: 0 });
    for (const k of ['lethal', 'tactical']) {
      if (this.nades[k] >= full[k]) { T[k] = 0; continue; }
      T[k] += dt;
      if (T[k] < SCAV_NADE_TIME) continue;
      T[k] = 0;
      this.nades[k]++;
      this.updateNadeHud();
      this.audio.click('equip');
    }
  }

  // Grenades carried at spawn (Bandolier adds one of each).
  fullNades() {
    const extra = this.perks.has('bandolier') ? 1 : 0;
    return { tactical: GRENADES[this.loadout.tactical].count + extra, lethal: GRENADES[this.loadout.lethal].count + extra };
  }

  die(killerName, weaponName) {
    if (!this.player.alive) return;
    this.dropHint = ''; this.dropPic = ''; this.hud.hint(''); this.hud.hintPic('');
    this.player.alive = false;
    this.player.hp = 0;
    this.cook = null;
    if (this.stim) this.endStim();
    this.deathTimer = this.mode === 'mp' ? 3.5 : 2;
    this.zDownT = 20;                      // Zombies Endless: the server's Z_REVIVE (shown on the death screen)
    this.deathPos = this.player.eyePos();
    document.getElementById('death').classList.remove('hidden');
    document.getElementById('killer-name').textContent = killerName;
    document.getElementById('killer-weapon').textContent = weaponName ? `· ${weaponName}` : '';
    this.hud.setHealth(0);
  }

  updateNadeHud() { this.hud.setNades(this.loadout.tactical, this.nades.tactical, this.loadout.lethal, this.nades.lethal); }

  // ------------------------------------------------------------------ combat
  hittableTargets() {
    if (this.mode === 'range') return this.dummies.filter((d) => d.alive);
    const out = [];
    for (const r of this.remotes.values()) if (r.alive && r.team !== this.myTeam) out.push(r);
    out.push(...this.ks.targets());          // enemy sentries and drones
    return out;
  }

  // `bot`: trace for a bot's projectile, against that bot's enemies (which can include us and our team)
  traceTargets(origin, dir, maxDist, _unused, skipOwner, bot) {
    let best = null;
    const list = bot ? bot.mgr.entities().filter((e) => e.alive && e.team !== bot.team) : this.hittableTargets();
    for (const t of list) {
      if (skipOwner !== undefined && t.id === skipOwner) continue;
      for (const hb of t.hitboxes()) {
        const tt = rayAABB(origin, dir, hb.min, hb.max, maxDist);
        if (tt >= 0 && (!best || tt < best.t || (Math.abs(tt - best.t) < 0.02 && hb.part === 'head'))) {
          best = { t: tt, target: t, part: hb.part };
        }
      }
    }
    if (best) best.point = origin.clone().addScaledVector(dir, best.t);
    return best;
  }

  // Everyone a bullet passes through before it reaches a wall (nearest first, at most 4): bullets go through bodies,
  // so one shot can hit several players (collaterals). Returns {targets: [{target, part, dist, point}], wall, end}.
  traceBulletAll(origin, dir, maxDist) {
    const wh = this.world.raycast(origin, dir, maxDist);
    const lim = wh ? wh.t : maxDist;
    const hits = [];
    for (const t of this.hittableTargets()) {
      let best = null;
      for (const hb of t.hitboxes()) {
        const tt = rayAABB(origin, dir, hb.min, hb.max, lim);
        if (tt >= 0 && (!best || tt < best.t || (Math.abs(tt - best.t) < 0.02 && hb.part === 'head'))) best = { t: tt, part: hb.part };
      }
      if (best) hits.push({ target: t, part: best.part, dist: best.t, point: origin.clone().addScaledVector(dir, best.t) });
    }
    hits.sort((a, b) => a.dist - b.dist);
    return { targets: hits.slice(0, 4), wall: wh, end: wh ? wh.point : origin.clone().addScaledVector(dir, maxDist) };
  }

  traceBullet(origin, dir, maxDist) {
    const wh = this.world.raycast(origin, dir, maxDist);
    const th = this.traceTargets(origin, dir, wh ? wh.t : maxDist);
    if (th) return { point: th.point, normal: dir.clone().negate(), target: th.target, part: th.part, dist: th.t };
    if (wh) return { point: wh.point, normal: wh.normal, target: null, dist: wh.t };
    return null;
  }

  // The push a dying body gets (ragdoll.js): away from the killer, harder for big guns, thrown by explosives.
  deathPush(victimPos, killerPos, w, head) {
    const dir = killerPos ? victimPos.clone().sub(killerPos).setY(0) : new THREE.Vector3();
    if (dir.lengthSq() < 1e-4) dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    dir.normalize();
    const def = WEAPONS[w], g = GRENADES[w];
    const blast = !!def?.projectile || (g && !g.effect && !g.fire) || ['ks_mortar', 'ks_air', 'ks_gunship', 'ks_ninenades', 'ks_moab'].includes(w);
    if (blast) return { dir, power: 6 + Math.random() * 2, up: 4 + Math.random() * 2, blast: true };
    if (w === 'knife' || w === 'melee') return { dir, power: 3, up: 0.5, head };
    if (!def?.dmg) return { dir, power: 1, up: 0, head };                 // fire, falls, drones...
    const hit = def.dmg[0] * (def.pellets || 1);                         // a big hit throws harder
    return { dir, power: Math.min(5.5, 1.2 + hit / 40), up: hit > 100 ? 1 : 0.3, head };
  }

  // fx: {burn, dps} for incendiary hits (the target keeps burning; the server handles players)
  applyBulletDamage(target, dmg, head, weaponId, point, fx) {
    dmg = Math.round(dmg);
    if (target.kind === 'ks') {                 // an enemy sentry / drone
      this.ks.damageEntity(target.ent, dmg);
      this.hud.hitmarker('hit'); this.audio.hitmarker('hit');
      this.hud.damageNumber(point, this.camera, dmg, false, false);
      return;
    }
    if (target.kind === 'dummy') {
      const { killed } = target.damage(dmg, head ? 'head' : 'body', this.time);
      if (fx && !killed) { target.burnT = Math.max(target.burnT || 0, fx.burn); target.burnDps = fx.dps; }
      this.hud.hitmarker(killed ? 'kill' : head ? 'head' : 'hit');
      this.audio.hitmarker(killed ? 'kill' : head ? 'head' : 'hit');
      this.hud.damageNumber(point, this.camera, dmg, head, killed);
      if (killed) {
        target.model.visible = false;
        this.ragdolls.spawn(target.model, null, this.deathPush(target.pos, this.player.pos, weaponId, head));
        this.scores[0]++; this.rangeStats.kills++;
        this.drops.dropLocal('ar4', target.pos.clone());
        this.ks.onKill('me', 'dummy', weaponId);
        const w = WEAPONS[weaponId]?.name || weaponId;
        this.hud.killfeed(`<span class="me">You</span><span class="w">${escapeHtml(w)}</span><span class="b">${escapeHtml(target.spec.label || 'Dummy')}</span>${head ? '<span class="hs">HEADSHOT</span>' : ''}`);
      }
      return;
    }
    // a spawn-protected player: the server will ignore it, so say so (blue marker, no damage number)
    if (target.protected) { this.hud.hitmarker('tac'); return; }
    // networked target: server decides; give immediate client-side feedback
    this.net?.send({ t: 'hit', target: target.id, dmg, head, w: weaponId, ...(fx ? { burn: fx.burn, dps: fx.dps } : {}) });
    this.hud.hitmarker(head ? 'head' : 'hit');
    this.audio.hitmarker(head ? 'head' : 'hit');
    this.hud.damageNumber(point, this.camera, dmg, head, false);
  }

  // `bot`: a bot on this (host) client fired the projectile, so the damage is credited to it, not to us.
  applyDirect(target, dmg, weaponId, bot) {
    if (dmg <= 0) return;
    if (bot) {
      if (target.kind === 'dummy' || target.team === bot.team || target.id === bot.id) return;
      this.net?.send({ t: 'hit', bot: bot.id, target: target.id, dmg: Math.round(dmg), head: false, w: weaponId });
      return;
    }
    this.applyBulletDamage(target, dmg, false, weaponId, target.center());
  }

  damageSelf(dmg, weaponId, cause) {
    if (!this.player.alive) return;
    if (cause === 'explosive' && this.mode !== 'mp' && this.perks.has('padding')) dmg *= 0.5;
    this.audio.hurt();
    this.player.lastDamage = this.time;
    if (this.mode === 'mp') {
      this.net?.send({ t: 'hit', target: this.myId, dmg: Math.round(dmg), head: false, w: weaponId });
      return;
    }
    this.player.hp -= dmg;
    this.hud.setHealth(this.player.hp);
    if (this.player.hp <= 0) {
      this.rangeStats.deaths++;
      this.die('Yourself', cause === 'discharge' ? 'Kessler P32 (uncommanded discharge)' : (WEAPONS[weaponId]?.name || GRENADES[weaponId]?.name || ''));
      this.hud.killfeed(`<span class="me">You</span><span class="w">${escapeHtml(WEAPONS[weaponId]?.name || GRENADES[weaponId]?.name || weaponId)}</span><span class="me">You</span>`);
    }
  }

  doMelee(isKnife) {
    // the knife and quick melee (V, with any gun) hit the same: reach, lunge, damage and backstab from the knife's stats
    const km = WEAPONS.knife.melee;
    const eye = this.player.eyePos();
    const fwd = this.camera.getWorldDirection(new THREE.Vector3());
    const range = km.range, lunge = km.lunge;
    let best = null;
    for (const t of this.hittableTargets()) {
      const c = t.center();
      const to = c.clone().sub(eye);
      const d = to.length();
      if (d > lunge + 0.4) continue;
      const ang = Math.acos(Math.min(1, to.normalize().dot(fwd)));
      if (ang > (d < 1.5 ? 50 : 22) * D2R) continue;
      if (!this.world.lineOfSight(eye, c)) continue;
      if (!best || d < best.d) best = { t, d };
    }
    if (best) {
      if (best.d > range) {
        const dir = best.t.center().sub(this.player.pos); dir.y = 0; dir.normalize();
        this.player.vel.x = dir.x * 11; this.player.vel.z = dir.z * 11;
      }
      // backstab check
      const tf = new THREE.Vector3(-Math.sin(best.t.yaw || 0), 0, -Math.cos(best.t.yaw || 0));
      const atk = best.t.center().sub(eye).setY(0).normalize();
      const back = tf.dot(atk) > 0.5;
      // three hits from the front, one from behind
      const dmg = back ? km.backstab : km.damage;
      this.applyBulletDamage(best.t, dmg, false, isKnife ? 'knife' : 'melee', best.t.center());
      this.audio.footstep(null, 1.6);
      this.net?.send({ t: 'knife', p: eye.toArray() });
      return;
    }
    const wh = this.world.raycast(eye, fwd, range);
    if (wh) { this.audio.impact(wh.point); this.effects.impact(wh.point, wh.normal); }
  }

  fireProjectile(def, weaponId, pos, dir, bot) {
    const pr = def.projectile;
    const vel = dir.clone().multiplyScalar(pr.speed);
    const p = this.projectiles.spawn({ kind: pr.kind, pos, vel, owner: bot ? bot.id : this.myId, local: true, ownerTeam: bot ? bot.team : this.myTeam });
    p.bot = bot || null;
    p.weapon = weaponId; p.radius = pr.radius; p.damage = pr.damage; p.inner = pr.inner;
    p.directDmg = pr.kind === 'rocket' ? pr.direct - pr.damage : 0; p.direct = pr.direct; p.armDist = pr.arm ?? 0;
    this.net?.send({ t: 'proj', kind: pr.kind, id: p.id, pos: pos.toArray(), vel: vel.toArray(), w: weaponId, ...(bot ? { bot: bot.id } : {}) });
  }

  // Claymore: set down in front of you, facing where you look. Two at a time: a third replaces your oldest.
  placeClaymore(type, def) {
    const yaw = this.player.yaw, fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const pos = this.player.pos.clone().addScaledVector(fwd, 0.7);
    if (this.world.raycast(this.player.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), fwd, 0.8)) pos.copy(this.player.pos);   // against a wall: at your feet
    const ground = this.world.raycast(pos.clone().add(new THREE.Vector3(0, 1.0, 0)), new THREE.Vector3(0, -1, 0), 3);
    if (ground) pos.y = ground.point.y + 0.01;
    const mine = this.projectiles.list.filter((p) => p.claymore && p.local && !p.done);
    if (mine.length >= 2) {
      const old = mine[0];
      this.projectiles.removeById(old.id);
      this.net?.send({ t: 'boom', id: old.id, kind: 'dud', pos: old.pos.toArray() });
    }
    const p = this.projectiles.spawn({ kind: 'grenade', type, pos, vel: new THREE.Vector3(), owner: this.myId, local: true, fuse: 999, ownerTeam: this.myTeam });
    p.weapon = type;
    p.claymore = { yaw, armT: def.arm ?? 1 };
    p.stuck = { target: null, rest: true };
    p.mesh.rotation.set(0, yaw, 0);
    this.audio.click('equip');
    this.net?.send({ t: 'proj', kind: 'grenade', type, id: p.id, pos: pos.toArray(), vel: [0, 0, 0], fuse: 999, yaw: +yaw.toFixed(3) });
  }

  // an armed claymore of ours: is an enemy inside its cone (in front, close, in sight)?
  claymoreTripped(p) {
    const def = p.def, yaw = p.claymore.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const from = p.pos.clone().add(new THREE.Vector3(0, 0.3, 0));
    for (const t of this.hittableTargets()) {
      if (t.kind === 'ks') continue;
      const c = t.center(), dx = c.x - p.pos.x, dz = c.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > (def.trigger ?? 3.5) || Math.abs(c.y - p.pos.y) > 2.4) continue;
      if (d > 0.4 && (dx * fx + dz * fz) / d < 0.5) continue;          // within 60° of straight ahead
      if (this.world.lineOfSight(from, c)) return true;
    }
    return false;
  }

  throwGrenade(slot, held) {
    const type = this.loadout[slot];
    const def = GRENADES[type];
    if (def.claymore) { this.placeClaymore(type, def); return; }
    const cam = this.camera;
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const pos = this.player.eyePos().addScaledVector(fwd, 0.35).addScaledVector(right, slot === 'lethal' ? 0.15 : -0.15);
    const dir = fwd.clone().add(new THREE.Vector3(0, 0.12, 0)).normalize();
    const vel = dir.multiplyScalar(17).add(new THREE.Vector3(this.player.vel.x * 0.6, Math.max(0, this.player.vel.y) * 0.5, this.player.vel.z * 0.6));
    const fuse = def.cook ? Math.max(0.05, def.fuse - held) : def.fuse;
    // don't spawn inside a wall
    const wh = this.world.raycast(this.player.eyePos(), fwd, 0.4);
    if (wh) pos.copy(wh.point).addScaledVector(fwd, -0.15);
    const p = this.projectiles.spawn({ kind: 'grenade', type, pos, vel, owner: this.myId, local: true, fuse, ownerTeam: this.myTeam });
    p.weapon = type;
    this.audio.click('throw');
    this.net?.send({ t: 'proj', kind: 'grenade', type, id: p.id, pos: pos.toArray(), vel: vel.toArray(), fuse });
  }

  // A Molotov shattered: a puff of flame and a fire patch (ours to hurt people with if we threw it).
  startFire(data, local, gdef) {
    const bot = data.bot || null;
    const team = bot ? bot.team : data.owner === this.myId || this.mode !== 'mp' ? this.myTeam : this.remotes.get(data.owner)?.team;
    this.effects.explosion(data.pos, 1.4);
    this.fires.add({ pos: data.pos, radius: gdef.fire.radius, time: gdef.fire.time, dps: gdef.fire.dps, w: data.kind, owner: data.owner, team, bot: bot?.id, local, burn: 2, selfHarm: true });
  }

  // Thermal scope (scoped with a thermal optic) and night vision (perk, N): screen filters via body classes, and for
  // thermal, people turned into bright white heat shapes and smoke hidden.
  updateVision() {
    const w = this.weapons, pl = this.player;
    const thermal = !!(this.mode && pl.alive && w.scoped && w.def?.thermal);
    const nv = !!(this.mode && pl.alive && this.nvOn && !thermal);
    document.body.classList.toggle('thermal', thermal);
    document.body.classList.toggle('nvg', nv);
    if (nv !== this.nvWas) {
      this.nvWas = nv;
      this.hemi.intensity *= nv ? 2.2 : 1 / 2.2;           // goggles amplify the available light
    }
    const people = [...this.remotes.values(), ...this.dummies];
    for (const t of people) {
      const hot = thermal && (t.alive || (t.fall ?? 0) < 1);
      if (!!t.heatOn === hot) continue;
      t.heatOn = hot;
      t.model.traverse((o) => {
        if (!o.isMesh || o.isSprite) return;
        if (hot) { o.userData.coolMat = o.material; o.material = Game.heatMat || (Game.heatMat = new THREE.MeshBasicMaterial({ color: 0xffffff })); }
        else if (o.userData.coolMat) { o.material = o.userData.coolMat; o.userData.coolMat = null; }
      });
    }
    this.effects.smokeHidden = thermal;
  }

  // Burning: flames on dummies that are alight (the server burns players; we only draw that), and your own
  // "BURNING" screen edge.
  updateBurning(dt) {
    for (const d of this.dummies) {
      if (!d.burnT) continue;
      if (!d.alive) { d.burnT = 0; if (d.flames) d.flames.visible = false; continue; }
      d.burnT = Math.max(0, d.burnT - dt);
      d.burnAcc = (d.burnAcc || 0) + d.burnDps * dt;
      if (d.burnAcc >= 4) { const a = d.burnAcc; d.burnAcc = 0; this.applyBulletDamage(d, a, false, 'burn', d.center()); }
      if (!d.flames) { d.flames = makeFlames(5); d.flames.position.y = 0.1; d.model.add(d.flames); }
      d.flames.visible = d.burnT > 0;
      animateFlames(d.flames, this.time);
    }
    this.burnEl ||= Object.assign(document.createElement('div'), { id: 'burn-fx', innerHTML: '<span>BURNING</span>' });
    if (!this.burnEl.parentNode) document.getElementById('hud')?.appendChild(this.burnEl);
    this.burnEl.classList.toggle('on', !!this.burning && this.player.alive);
  }

  // How far a blast at `pos` effectively reaches point q: straight if nothing's in the way, otherwise round one corner
  // (via points near the blast that it can see), counted 25% longer. Infinity if it can't get there either way.
  // Returns a function so the probe points are worked out once per explosion.
  blastProbe(pos) {
    const from = pos.clone().add(new THREE.Vector3(0, 0.25, 0));
    let ring = null;
    return (q) => {
      if (this.world.lineOfSight(from, q)) return q.distanceTo(pos);
      if (!ring) {
        ring = [];
        for (let i = 0; i < 12; i++) for (const [r, y] of [[1.4, 0.4], [2.8, 0.4], [2.0, 1.6]]) {
          const a = i * Math.PI / 6, p = new THREE.Vector3(pos.x + Math.cos(a) * r, pos.y + y, pos.z + Math.sin(a) * r);
          if (this.world.lineOfSight(from, p)) ring.push(p);
        }
        const up = pos.clone().add(new THREE.Vector3(0, 2.6, 0));
        if (this.world.lineOfSight(from, up)) ring.push(up);
      }
      let best = Infinity;
      for (const p of ring) {
        const d = (p.distanceTo(pos) + p.distanceTo(q)) * 1.25;
        if (d < best && this.world.lineOfSight(p, q)) best = d;
      }
      return best;
    };
  }

  // Called for every explosion. `local` = this client owns it (computes damage).
  explode(data, local) {
    const pos = data.pos;
    const kind = data.kind;
    const gdef = GRENADES[kind];
    const eye = this.player.eyePos();
    const dist = eye.distanceTo(pos);
    if (gdef?.fire) { this.startFire(data, local, gdef); return; }
    const lethal = !gdef || !gdef.effect;
    if (lethal) {
      const radius = data.radius ?? gdef?.radius ?? 6;
      if (this.mode === 'mp') this.killcamRec.boom(pos, radius);
      this.effects.explosion(pos, radius);
      if (!data.quiet || dist < 35) this.audio.explosion(pos, radius / 6);
      this.shake = Math.max(this.shake, Math.max(0, 1 - dist / (radius * 4)) * 0.6);
      if (dist < radius * 1.5) this.audio.deafen(1.2, Math.max(0, 1 - dist / (radius * 1.5)));
      if (local) {
        const dmgMax = data.damage ?? gdef.damage, inner = data.inner ?? gdef.inner ?? 1.5;
        const fall = (d) => (d <= inner ? dmgMax : Math.max(0, dmgMax * (1 - (d - inner) / (radius - inner))));
        const reach = this.blastProbe(pos);                  // straight, or round a corner
        // a directional blast (claymore, data.yaw) only reaches what's within ~70° of straight ahead
        const ahead = (q) => {
          if (data.yaw === undefined) return true;
          const dx = q.x - pos.x, dz = q.z - pos.z, L = Math.hypot(dx, dz);
          return L < 0.6 || (-dx * Math.sin(data.yaw) - dz * Math.cos(data.yaw)) / L > 0.34;
        };
        if (data.bot) {
          // bot-owned blast: hurt every enemy of the bot (including us), credited to the bot. Projectiles carry the Bot,
          // killstreak blasts (39 9-Nades) its id; a bot that has since left hurts nobody.
          const b = typeof data.bot === 'object' ? data.bot : this.bots?.bots.get(data.bot);
          if (!b?.mgr) return;
          for (const e of b.mgr.entities()) {
            if (!e.alive || e.team === b.team) continue;
            let best = Infinity;
            for (const q of [e.center(), e.head(), e.pos.clone().add(new THREE.Vector3(0, 0.2, 0))]) if (ahead(q)) best = Math.min(best, reach(q));
            if (best <= radius) this.net?.send({ t: 'hit', bot: b.id, target: e.id, dmg: Math.round(fall(best)), head: false, w: data.weapon || kind });
          }
          return;
        }
        for (const t of this.hittableTargets()) {
          const pts = [t.center(), t.head(), t.pos.clone().add(new THREE.Vector3(0, 0.2, 0))];
          let best = Infinity;
          for (const q of pts) if (ahead(q)) best = Math.min(best, reach(q));
          if (best <= radius) this.applyDirect(t, fall(best), data.weapon || kind);
        }
        // self damage (not from your own team-sparing killstreak blasts: 39 9-Nades)
        if (this.player.alive && !data.noSelf) {
          const c = this.player.pos.clone().add(new THREE.Vector3(0, 0.9, 0));
          const d = Math.min(reach(c), reach(eye));
          if (d <= radius && ahead(c)) this.damageSelf(fall(d), data.weapon || kind, 'explosive');
        }
      }
      return;
    }
    // tacticals
    const losToMe = this.world.lineOfSight(pos.clone().add(new THREE.Vector3(0, 0.15, 0)), eye);
    // a killstreak's tacticals (39 9-Bangs) carry the owner's team and only affect enemies
    const friendly = data.team !== undefined && data.team === this.myTeam;
    if (gdef.effect === 'flash') {
      this.effects.flash(pos);
      if (!data.quiet || dist < 30) this.audio.flashbang(pos);
      if (this.player.alive && !friendly && losToMe && dist < gdef.radius) {
        const fwd = this.camera.getWorldDirection(new THREE.Vector3());
        const toF = pos.clone().sub(eye).normalize();
        const facing = Math.max(0, fwd.dot(toF));
        const k = Math.pow(1 - dist / gdef.radius, 0.5) * (0.3 + 0.7 * facing);
        const secs = 2 * (0.6 + 3.4 * k) * (this.perks.has('optics') ? 0.4 : 1) * (this.nvOn ? 1.5 : 1);   // goggles make it worse
        this.hud.flashbang(Math.min(1.25, 0.4 + k * 1.2), secs);
        this.audio.deafen(secs, Math.min(1, k + 0.3));
      }
    } else if (gdef.effect === 'stun') {
      this.effects.explosion(pos, 2);
      this.audio.flashbang(pos);
      if (this.player.alive && losToMe && dist < gdef.radius) {
        const opt = this.perks.has('optics') ? 0.4 : 1;
        this.player.stun = Math.max(this.player.stun, (1.5 + 3 * (1 - dist / gdef.radius)) * opt);
        this.audio.deafen(2.5 * opt, 0.7);
        this.shake = Math.max(this.shake, 0.5);
      }
    } else if (gdef.effect === 'smoke') {
      this.fires.extinguish(pos, gdef.radius);              // smoke smothers fire
      this.effects.smoke(pos.clone().setY(pos.y), 18, gdef.radius);
      this.audio.smokeHiss(pos);
    } else if (gdef.effect === 'decoy') {
      // handled by the projectile emitter
    }
    if (gdef.effect === 'flash' || gdef.effect === 'stun') this.bots?.onExplosion(gdef.effect, pos, gdef.radius, data.team);
    // owner feedback on affected enemies (not for a bot's bangs: the host runs those, but they aren't the host's)
    if (local && !data.bot && (gdef.effect === 'flash' || gdef.effect === 'stun')) {
      let n = 0;
      for (const t of this.hittableTargets()) {
        const h = t.head();
        if (h.distanceTo(pos) < gdef.radius && this.world.lineOfSight(pos.clone().add(new THREE.Vector3(0, 0.15, 0)), h)) {
          n++;
          if (t.kind === 'dummy') t.setStatus(gdef.effect === 'flash' ? 'FLASHED' : 'STUNNED', gdef.effect === 'flash' ? 6 : 3);
        }
      }
      if (n) { this.hud.hitmarker('tac'); this.audio.hitmarker('hit'); }
    }
  }

  flashWorld(pos, k) { this.effects.light(pos, 0xffb060, 5 * k, 7, 0.04); }

  // ------------------------------------------------------------------ networking
  onNet(m) {
    switch (m.t) {
      case 'snap': return this.onSnap(m);
      case 'kill': {
        this.killcamRec.kill(m);
        const vr = this.remotes.get(m.victim);
        if (vr && m.killer !== m.victim) vr.deathHit = this.deathPush(vr.pos, m.killer === this.myId ? this.player.pos : this.remotes.get(m.killer)?.pos, m.w, m.head);
        const nameOf = (id) => (id === this.myId ? 'You' : (this.remotes.get(id)?.name || this.serverPlayers.find((p) => p.id === id)?.name || '?'));
        const teamOf = (id) => (id === this.myId ? this.myTeam : this.remotes.get(id)?.team ?? 0);
        const cls = (id) => (id === this.myId ? 'me' : teamOf(id) === this.myTeam ? 'a' : 'b');
        const wname = WEAPONS[m.w]?.name || GRENADES[m.w]?.name || KS_WEAPON_NAMES[m.w] || (m.w === 'melee' ? 'Melee' : m.w === 'switch' ? 'Team switch' : m.w === 'claw' ? 'Claws' : m.w);
        if (this.zmode && this.remotes.get(m.victim)?.zombie) { /* (zombie deaths stay out of the kill feed) */ }
        else if (m.killer === m.victim) this.hud.killfeed(`<span class="${cls(m.victim)}">${escapeHtml(nameOf(m.victim))}</span><span class="w">${escapeHtml(wname)}</span>`);
        else this.hud.killfeed(`<span class="${cls(m.killer)}">${escapeHtml(nameOf(m.killer))}</span><span class="w">${escapeHtml(wname)}</span><span class="${cls(m.victim)}">${escapeHtml(nameOf(m.victim))}</span>${m.head ? '<span class="hs">HEADSHOT</span>' : ''}`);
        this.bots?.onKill(m);
        this.ks.onKill(m.killer, m.victim, m.w);
        if (m.victim === this.myId) this.die(m.killer === this.myId ? 'Yourself' : nameOf(m.killer), wname);
        else if (m.killer === this.myId) {
          // multi-kills: each kill within MULTI_KILL_GAP s of the last one adds to the chain (the announcer calls 2 and 3)
          const mk = this.multiKill;
          this.multiKill = { n: mk && this.time - mk.t <= MULTI_KILL_GAP ? mk.n + 1 : 1, t: this.time };
          const n = this.multiKill.n;
          if (n === 2 || n === 3) {
            this.audio.voice(n === 2 ? VOICE.DOUBLE_KILL : VOICE.TRIPLE_KILL, VOICE.FX[n === 2 ? 'DOUBLE_KILL' : 'TRIPLE_KILL']);
            this.hud.toast(n === 2 ? 'DOUBLE KILL' : 'TRIPLE KILL', `+100 · ${escapeHtml(nameOf(m.victim))}`, 1.6);
          } else this.hud.toast(m.head ? 'HEADSHOT' : 'KILL', `+100 · ${escapeHtml(nameOf(m.victim))}`, 1.2);
        }
        return;
      }
      case 'damaged': {
        this.player.hp = m.hp;
        if (m.armor !== undefined) this.ks.setArmor(m.armor);
        this.player.lastDamage = this.time;
        this.hud.setHealth(m.hp);
        this.audio.hurt();
        if (m.fp && m.from !== this.myId) {
          const to = new THREE.Vector3(m.fp[0] - this.player.pos.x, 0, m.fp[2] - this.player.pos.z);
          const ang = Math.atan2(to.x, -to.z) + this.player.yaw;
          this.hud.damageDirection(ang);
          this.player.pitch += 0.6 * D2R; // flinch
        }
        return;
      }
      case 'bot_damaged': this.bots?.onDamaged(m); return;
      case 'ks': case 'ksu': case 'ksfx': case 'kshit': case 'ksend': this.ks.onNet(m); return;
      case 'drop': this.drops.add(m.d); return;
      case 'dropgone': this.drops.remove(m.id); return;
      case 'pickedup': this.drops.receive(m.w, m.mag, m.res, m.at); return;
      case 'pickupfail': this.drops.pending = false; return;
      case 'confirm':
        if (m.kill) { this.hud.hitmarker('kill'); this.audio.hitmarker('kill'); }
        else if (m.w === 'burn') { this.hud.hitmarker('hit'); this.audio.hitmarker('hit'); }   // someone you set alight took a burn tick
        return;
      case 'shot': return this.onRemoteShot(m);
      case 'proj': {
        const pos = new THREE.Vector3(...m.pos), vel = new THREE.Vector3(...m.vel);
        const rp = this.remotes.get(m.from);
        const pr = this.projectiles.spawn({ kind: m.kind, type: m.type, pos, vel, owner: m.from, local: false, id: m.id, fuse: m.fuse, ownerTeam: rp?.team });
        if (m.yaw !== undefined && GRENADES[m.type]?.claymore) { pr.claymore = { yaw: m.yaw, armT: 0 }; pr.stuck = { target: null, rest: true }; pr.mesh.rotation.set(0, m.yaw, 0); }
        if (m.kind !== 'grenade') this.audio.gunshot(WEAPONS[m.w]?.sound, pos);
        return;
      }
      case 'boom': {
        const p = this.projectiles.list.find((q) => q.id === m.id);
        const pos = new THREE.Vector3(...m.pos);
        if (m.kind === 'dud') { if (p) this.projectiles.removeById(m.id); this.audio.impact(pos); return; }
        if (p && GRENADES[m.kind]?.bangs > 1) {
          // multi-bang: keep the canister where the owner says it is until the last bang
          p.pos.copy(pos); p.mesh.position.copy(pos); p.fuse = 999; p.life = 0;
          if (m.last) this.projectiles.removeById(m.id);
        } else if (p && (m.kind === 'decoy' || m.kind === 'smoke')) {
          p.pos.copy(pos); p.mesh.position.copy(pos); p.vel.set(0, 0, 0); p.stuck = { target: null };
          if (m.kind === 'decoy') { p.decoyActive = true; p.decoyT = 10; } else { p.smoking = true; p.smokeT = 18; }
          p.fuse = 999;
        } else if (p) this.projectiles.removeById(m.id);
        this.explode({ kind: m.kind, pos, weapon: m.w, radius: m.kind === 'rocket' ? WEAPONS.pike.projectile.radius : m.kind === 'gl' ? WEAPONS.thumper.projectile.radius : undefined }, false);
        return;
      }
      case 'knife': this.audio.footstep(new THREE.Vector3(...m.p), 1.5); return;
      case 'matchend': {
        if (this.zmode && m.z) { this.zombieEnd(m); return; }
        this.phase = 'ended';
        const win = m.winner;
        const txt = win < 0 ? 'DRAW' : win === this.myTeam ? 'VICTORY' : 'DEFEAT';
        const endText = `${txt}<small>${TEAM_NAMES[this.myTeam]} ${m.scores[this.myTeam]} — ${m.scores[1 - this.myTeam]} ${TEAM_NAMES[1 - this.myTeam]} · next match soon</small>`;
        this.player.alive = false;
        this.startBanner = null;
        document.getElementById('death').classList.add('hidden');
        // the result banner first (everyone frozen), then the winning team's best play (the server picks it, see
        // killcam.js; on a draw, the better team's), then the result and scoreboard
        const play = m.moab ? null : this.killcamRec.playFor(m.play);
        // a play that just happened (it ended the match): keep recording ~2 s past its last kill
        if (play?.live) { const lk = play.kills[play.kills.length - 1]; this.killcamRec.freeze(lk.victim, lk.t + 2.3); }
        this.endBanner = { t: END_BANNER, k: play, endText };
        if (win >= 0) this.audio.voice(win === this.myTeam ? VOICE.VICTORY : VOICE.DEFEAT, VOICE.FX[win === this.myTeam ? 'VICTORY' : 'DEFEAT']);
        const cls = win < 0 ? 'draw' : win === this.myTeam ? 'win' : 'lose';
        this.showBanner('end ' + cls, `<div class="mb-title">${txt}</div><div class="mb-score"><b class="t${this.myTeam}">${TEAM_NAMES[this.myTeam].toUpperCase()}</b> <span>${m.scores[this.myTeam]}</span> — <span>${m.scores[1 - this.myTeam]}</span> <b class="t${1 - this.myTeam}">${TEAM_NAMES[1 - this.myTeam].toUpperCase()}</b></div>`);
        return;
      }
      case 'matchstart':
        if (this.killcam) this.endKillcam();
        this.endBanner = null; this.hideBanner();
        this.multiKill = null; this.twoMinCalled = false;
        this.killcamRec.reset();
        this.phase = 'starting';
        this.beginStart(m.startIn ?? 6);
        this.hud.center('');
        this.projectiles.clear();
        this.drops.clear();
        this.ks.reset();
        this.fires.clear();
        this.ragdolls.clear();
        this.bots?.reset();
        this.zshop?.reset();
        this.respawn();
        return;
      case 'joined':
        this.hud.killfeed(`<span class="w">${escapeHtml(m.name)} joined ${(this.teamNames || TEAM_NAMES)[m.team]}</span>`);
        this.chat.system(`${m.name} joined ${(this.teamNames || TEAM_NAMES)[m.team]}`);
        return;
      case 'chat': this.chat.onMessage(m); return;
      case 'chatlimit': this.chat.system(`Slow down: you can chat again in ${Math.max(1, Math.ceil(+m.wait || 1))} s`); return;
      // Zombies mode: the server orders a zombie in (host), a round starts / ends / a resupply, the downed come back
      case 'bot_zspawn': this.bots?.onOrder?.(m); return;
      case 'zround': this.zombieRound(m); return;
      case 'zbuy': this.zshop?.onReply(m); return;
      case 'zrevive': if (this.zmode && !this.player.alive && this.phase !== 'ended') this.respawn(); return;
      case 'leave': {
        if (m.kicked) this.hud.killfeed(`<span class="w">${escapeHtml(m.name)} was kicked: ${escapeHtml(m.kicked)}</span>`);
        else if (!m.quiet) this.hud.killfeed(`<span class="w">${escapeHtml(m.name)} left</span>`);
        if (m.kicked) this.chat.system(`${m.name} was kicked: ${m.kicked}`);
        else if (!m.quiet) this.chat.system(`${m.name} left`);
        const r = this.remotes.get(m.id); if (r) { r.dispose(); this.remotes.delete(m.id); }
        return;
      }
      case 'team':
        this.myTeam = m.team;
        for (const r of this.remotes.values()) r.setTeam(r.team, this.myTeam);
        this.hud.toast('TEAM SWITCHED', `Now on ${TEAM_NAMES[m.team]}`, 2);
        return;
    }
  }

  onSnap(m) {
    // snapshots are deltas (server.js tick): merge each player's entry onto what we had for them. Until the first full
    // one arrives after joining there's nothing to merge onto, so wait for it.
    if (m.full) this.roster = new Map();
    else if (!this.roster) return;
    const roster = new Map();
    m.players = m.players.map((d) => { const o = Object.assign(this.roster.get(d.id) || {}, d); roster.set(d.id, o); return o; });
    this.roster = roster;
    const now = this.time;
    const seen = new Set();
    const was = this.phase, before = this.timeLeft;
    this.scores = m.scores; this.timeLeft = m.time; this.phase = m.phase;
    this.zstate = m.z || null;
    // the announcer calls the last two minutes (once a match, as the clock passes 2:00)
    if (m.phase === 'playing' && !this.twoMinCalled && before > 120 && m.time <= 120 && before - m.time < 1) {   // (not on joining a match already past 2:00)
      this.twoMinCalled = true;
      this.audio.voice(VOICE.TWO_MINUTES, VOICE.FX.TWO_MINUTES);
      this.hud.toast('2 MINUTES REMAINING', '', 2);
    }
    if (m.phase === 'starting') {
      if (!this.startBanner && was !== 'starting') this.beginStart(m.startIn ?? 0);
      else if (this.startBanner && m.startIn != null) this.startBanner.t = m.startIn;     // stay in step with the server
    } else if (was === 'starting' && m.phase === 'playing') this.goLive();
    const dev = m.dev !== 0;
    if (dev !== this.devAllowed) {
      this.devAllowed = dev;
      const carrying = this.weapons.slots.some((s) => isDevWeapon(s.id));
      if (!dev) {
        this.hud.toast('DEVELOPER WEAPONS DISABLED', 'Another player joined the match', 2.5);
        if (carrying && this.player.alive) this.weapons.setLoadout(this.effectiveLoadout(), false);
      } else if (isDevWeapon(this.loadout.primary) || isDevWeapon(this.loadout.secondary)) {
        this.hud.toast('DEVELOPER WEAPONS ENABLED', 'Only you are in the match · applies on next spawn', 2.5);
      }
    }
    this.serverPlayers = m.players.map((p) => ({ id: p.id, name: p.n, team: p.tm, kills: p.k, deaths: p.d, assists: p.as, score: p.sc, alive: !!p.al, ping: p.pg, zombie: p.b === 2 }));
    for (const s of m.players) {
      if (s.id === this.myId) {
        if (s.tm !== this.myTeam) this.myTeam = s.tm;
        if (this.zmode) this.zPoints = s.sc;          // Zombies: your score is your points (zshop.js)
        this.burning = !!s.bn;
        if (this.player.alive && s.al) { this.player.hp = s.hp; this.hud.setHealth(s.hp); }
        continue;
      }
      seen.add(s.id);
      let r = this.remotes.get(s.id);
      if (!r) { r = new RemotePlayer(this.scene, s.id, s.n, s.tm); r.ragdolls = this.ragdolls; this.remotes.set(s.id, r); }
      r.setTeam(s.tm, this.myTeam);
      r.isBot = !!s.b;
      r.push(s, now);
    }
    for (const [id, r] of this.remotes) if (!seen.has(id)) { r.dispose(); this.remotes.delete(id); }
    this.bots?.sync(m.players);
  }

  onRemoteShot(m) {
    const rp = this.remotes.get(m.from);
    // a sentry / drone shot (m.ks) comes from where it says, with its own sound; otherwise their gun, attachments included
    const def = m.ks ? { sound: { type: 'rifle', pitch: 1.2, boom: 0.8 } } : rp && rp.weapon === m.w && rp.def ? rp.def : WEAPONS[m.w];
    const origin = m.ks || !rp ? new THREE.Vector3(...m.o) : rp.muzzlePos();
    this.killcamRec.shot(m.from, origin, (m.e || []).map((e) => new THREE.Vector3(...e)), m.w);
    this.audio.gunshot(def?.sound, origin, true);
    this.effects.muzzle(origin, def?.sound?.suppressed ? 0.3 : 1);
    const eye = this.player.eyePos();
    for (const e of m.e || []) {
      const end = new THREE.Vector3(...e);
      this.effects.tracer(origin, end, def?.incendiary ? 0.09 : 0.06, def?.incendiary ? 0xff7a2a : undefined);
      // impact spark where it landed (approximate)
      this.effects.items.push(this._spark(end));
      // near-miss whiz
      const seg = end.clone().sub(origin); const len = seg.length(); seg.divideScalar(len);
      const t = Math.max(0, Math.min(len, eye.clone().sub(origin).dot(seg)));
      const closest = origin.clone().addScaledVector(seg, t);
      if (closest.distanceTo(eye) < 1.5 && rp && rp.team !== this.myTeam) this.audio.whiz(closest);
    }
    if (rp && rp.team !== this.myTeam && !def?.sound?.suppressed && !m.lp) this.hud.ping(m.ks ? origin.x : rp.pos.x, m.ks ? origin.z : rp.pos.z, 1.6);
    if (rp) this.bots?.hear(origin, rp.team, def?.sound?.suppressed);
  }

  _spark(p) {
    const s = new THREE.Sprite(this.effects.sparkMat.clone()); s.position.copy(p); s.scale.setScalar(0.15);
    this.scene.add(s);
    return { obj: s, life: 0.06, max: 0.06, kind: 'puff', grow: 1 };
  }

  // ------------------------------------------------------------------ main loop
  gatherInput() {
    this.watchLock();
    const k = this.keys, p = this.pressed;
    const looking = (this.locked || this.forceInput) && !this.paused && this.player.alive && this.phase !== 'ended';
    const active = looking && this.phase !== 'starting';      // match start countdown: look around, nothing else
    const has = (c) => active && k.has(c);
    const pr = (c) => active && p.has(c);
    const input = {
      fwd: (has('KeyW') ? 1 : 0) - (has('KeyS') ? 1 : 0),
      right: (has('KeyD') ? 1 : 0) - (has('KeyA') ? 1 : 0),
      sprint: has('ShiftLeft') || has('ShiftRight'),
      sprintTapped: pr('ShiftLeft') || pr('ShiftRight'),
      jump: has('Space'), jumpPressed: pr('Space'),
      crouchPressed: pr('KeyC') || pr('ControlLeft'),
      crouchHeld: has('KeyC') || has('ControlLeft'),
      pronePressed: pr('KeyZ'),
      fireDown: active && this.mouse.left, firePressed: active && this.mouse.leftPressed,
      adsDown: active && this.mouse.right, adsPressed: active && this.mouse.rightPressed,
      reloadPressed: pr('KeyR'),
      meleePressed: pr('KeyV') || pr('KeyF'),
      modePressed: pr('KeyX'),
      lookDX: looking ? this.mouse.dx : 0, lookDY: looking ? this.mouse.dy : 0,
      slot: pr('Digit1') ? 0 : pr('Digit2') ? 1 : pr('Digit3') ? 2 : -1,
      wheel: active ? this.mouse.wheel : 0,
      useHeld: has('KeyG'),
      ksPressed: pr('Digit4'),
      nvPressed: pr('KeyN'),
      tacPressed: pr('KeyQ'), tacHeld: has('KeyQ'), lethPressed: pr('KeyE'), lethHeld: has('KeyE'),
    };
    if (!this.settings.toggleCrouch) { /* hold crouch semantics handled by player */ }
    this.mouse.dx = 0; this.mouse.dy = 0; this.mouse.wheel = 0;
    this.mouse.leftPressed = false; this.mouse.rightPressed = false;
    this.pressed.clear();
    return input;
  }

  loop(t) {
    requestAnimationFrame((tt) => this.loop(tt));
    let dt = (t - this.last) / 1000;
    this.last = t;
    if (dt > 0.05) dt = 0.05;
    if (dt <= 0) return;
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc > 0.5) { this.fps = this.fpsFrames / this.fpsAcc; this.fpsAcc = 0; this.fpsFrames = 0; }
    this.time += dt;
    if (this.editor?.active) { this.editor.frame(dt); return; }
    if (!this.mode) { this.renderer.clear(); return; }
    this.update(dt);
    this.render();
  }

  update(dt) {
    if (this.killcam) { this.updateKillcam(dt); return; }
    const input = this.gatherInput();
    const pl = this.player;
    const scoreboardHeld = (this.keys.has('Tab') || this.phase === 'ended') && !this.endBanner;
    this.updateBanners(dt);
    if (this.killcam) return;          // (the end banner just handed over to the final killcam)
    this.hud.showScoreboard(scoreboardHeld && this.mode);

    if (input.nvPressed && this.perks.has('nvg')) { this.nvOn = !this.nvOn; this.audio.click('equip'); }
    if (pl.alive) {
      this.ks.handleInput(input, dt);          // key 4, strike targeting, flying the gunship (may consume input)
      // look
      const def = this.weapons.def;
      const ads = this.weapons.adsT;
      const zoom = 1 + ((def?.adsFov ?? 1) - 1) * ads;
      const sens = 0.0015 * this.settings.sens * (1 + (this.settings.adsSens / zoom - 1) * ads);
      pl.look(input.lookDX, input.lookDY, sens);

      const moveMult = (def ? (def.move + (def.adsMove - def.move) * ads) : 1) * (this.cook ? 0.9 : 1);
      pl.update(dt, input, {
        world: this.world, moveMult,
        // with a marksman / sniper rifle aimed, Shift holds breath instead of sprinting
        canSprint: (!input.fireDown || def?.cat === 'melee') && !((isLongGun(def) || def?.sight === 'scope' || def?.sight === 'sniper') && (input.adsDown || this.weapons.adsToggled)),
        toggleCrouch: this.settings.toggleCrouch,
      });
      for (const e of pl.events) {
        if (e === 'step') this.audio.footstep(null, pl.sprinting ? 1 : 0.6);
        if (e === 'land' || e === 'mantle' || e === 'vault') this.audio.footstep(null, 1.2);
        if (e === 'slide' && this.audio.ctx) this.audio.noiseBurst(this.audio.duck, { type: 'lowpass', freq: 800, gain: 0.3, decay: 0.6, dur: 0.7 });
      }

      // weapon slot switching
      let slot = input.slot;
      if (input.wheel) slot = (this.weapons.cur + (input.wheel > 0 ? 1 : -1) + 2) % 2;
      if (slot >= 0) this.weapons.requestSlot(slot);
      this.weapons.update(dt, input, pl);

      // grenades
      this.updateGrenadeInput(dt, input);
      const shopHint = this.zshop?.update(dt, input);      // Zombies: wall guns and the mystery box take G first
      this.dropHint = shopHint ?? this.drops.update(dt, input);
      this.dropPic = shopHint == null ? this.drops.pic : '';   // the dropped gun's white picture, under the prompt

      // regen (range only; server handles MP)
      const sw = this.perks.has('secondwind');
      if (this.mode === 'range' && pl.hp < 100 && this.time - (pl.lastDamage ?? -99) > (sw ? 2 : 4)) {
        pl.hp = Math.min(100, pl.hp + (sw ? 60 : 40) * dt); this.hud.setHealth(pl.hp);
      }
      if (this.mode === 'range') {
        const full = this.fullNades();
        if (this.nades.tactical < full.tactical || this.nades.lethal < full.lethal) {
          this.nadeRefill += dt;
          if (this.nadeRefill > 3) { this.nadeRefill = 0; this.nades = full; this.updateNadeHud(); }
        }
      }
      if (this.mode === 'mp' && this.perks.has('scavenger')) this.scavengeNades(dt);
      if (pl.pos.y < this.world.killY) {
        if (this.mode === 'mp') this.damageSelf(500, 'fall', 'fall'); else { this.die('Gravity', ''); }
      }
    } else {
      // dead: death cam & respawn timer
      if (this.phase !== 'ended' && this.zmode) {
        // Zombies: no respawn on a timer; the server says when ('zrevive')
        this.zDownT = (this.zDownT ?? 20) - dt;
        document.getElementById('respawn-timer').textContent = this.zmode === 'rounds' ? 'Down · back when your team clears the round'
          : `Down · back in ${Math.max(1, Math.ceil(this.zDownT))} if a teammate holds on`;
      } else if (this.phase !== 'ended') {
        this.deathTimer -= dt;
        document.getElementById('respawn-timer').textContent = this.deathTimer > 0 ? `Respawning in ${Math.ceil(this.deathTimer)}` : 'Respawning…';
        if (this.deathTimer <= 0) this.respawn();
      }
      this.weapons.holder.visible = false;
    }
    this.weapons.holder.visible = pl.alive;

    // camera
    if (pl.alive) {
      const eye = pl.eyePos();
      this.camera.position.copy(eye);
    } else if (this.deathPos) {
      this.camera.position.lerp(this.deathPos.clone().setY(this.deathPos.y - 1.2), Math.min(1, dt * 3));
    }
    this.shake *= Math.exp(-dt * 4);
    const sh = this.shake;
    const sway = pl.alive ? this.weapons : { aimPitch: 0, aimYaw: 0 };
    this.camera.rotation.set(
      pl.pitch + sway.aimPitch + (Math.random() - 0.5) * sh * 0.03,
      pl.yaw + sway.aimYaw + (Math.random() - 0.5) * sh * 0.03,
      -pl.tilt + (pl.alive ? 0 : 0.4),
    );
    const ads = this.weapons.adsT;
    const zoom = 1 + ((this.weapons.def?.adsFov ?? 1) - 1) * ads;
    const sprintFov = pl.sprinting ? (pl.tacSprint ? 1.08 : 1.04) : 1;
    const targetFov = this.baseVFov() * sprintFov / zoom;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
    this.camera.updateProjectionMatrix();
    this.vmCam.fov = 56 - 10 * ads;
    this.vmCam.updateProjectionMatrix();

    // world sim
    for (const d of this.dummies) d.update(dt, this.time);
    for (const r of this.remotes.values()) r.update(dt, this.time);
    this.updateBushes(dt);
    this.updateVision();
    // spawn protection countdown (yours)
    const prot = this.mode === 'mp' && pl.alive && this.phase !== 'starting' && this.time < (this.spawnProtUntil || 0);
    this.spawnProtEl ||= Object.assign(document.createElement('div'), { id: 'spawn-prot' });
    if (!this.spawnProtEl.parentNode) document.getElementById('hud')?.appendChild(this.spawnProtEl);
    this.spawnProtEl.classList.toggle('on', prot);
    if (prot) this.spawnProtEl.textContent = `SPAWN PROTECTION · ${Math.ceil(this.spawnProtUntil - this.time)}`;
    this.ks.update(dt);
    this.fires.update(dt);
    this.ragdolls.update(dt);
    this.tac.update(dt);
    this.updateBurning(dt);
    this.glints.update(this.remotes, this.camera.position, this.mode === 'mp' ? this.myTeam : null, this.time);
    this.barrier.update(dt, this.world.edge, this.player.alive && !this.killcam ? this.player.pos : null);
    if (this.mode === 'mp' && !this.zmode && (this.phase === 'playing' || this.killcamRec.frozen)) this.killcamRec.sample(dt);   // (no final killcam in Zombies)   // (the final kill's tail records under the end banner)
    this.bots?.update(dt);
    if (this.zmode) updateZombieFx(this, dt);
    this.projectiles.update(dt);
    this.effects.update(dt);

    // shadows follow player
    this.sun.castShadow = this.settings.shadows;
    this.sun.position.copy(pl.pos).addScaledVector(this.sunDir, 120);
    this.sun.target.position.copy(pl.pos);

    // net
    if (this.net) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0 && pl.alive) {
        this.stateTimer = 0.05;
        const W = this.weapons, r = W.reload, qk = W.perks?.has('quickload') ? 0.65 : 1;
        const rl = !r ? 0 : r.shells ? 3 : r.empty ? 2 : 1, rd = !r ? 0 : (r.shells ? W.slot.def.perShell || 0.5 : r.total) * qk;
        this.net.sendState(pl, W.slot?.id || '', ads, W.slots[0]?.id || '', W.slot?.def.attCode || '', rl, rd);
      }
    }

    // audio listener
    if (this.audio.ctx) this.audio.setListener(this.camera.position, this.camera.getWorldDirection(new THREE.Vector3()));

    this.updateHud(dt, input);
  }

  updateGrenadeInput(dt, input) {
    const pl = this.player;
    if (this.stim) { this.updateStim(dt); return; }
    if (!this.cook) {
      for (const [slot, pressed] of [['tactical', input.tacPressed], ['lethal', input.lethPressed]]) {
        if (!pressed) continue;
        if (this.nades[slot] <= 0) { this.hud.toast('', `No ${GRENADES[this.loadout[slot]].name} left`, 1); continue; }
        if (pl.mantle || this.weapons.meleeT > 0) continue;
        const sdef = GRENADES[this.loadout[slot]];
        if (sdef.stim) {
          if (pl.hp >= 100) { this.hud.toast('', 'Already at full health', 1); continue; }
          this.startStim(slot, sdef);
          return;
        }
        this.cook = { slot, t: 0 };
        this.audio.click('pin');
        break;
      }
    }
    if (this.cook) {
      const c = this.cook;
      c.t += dt;
      this.weapons.lowerFor(0.35);
      const def = GRENADES[this.loadout[c.slot]];
      const held = c.slot === 'tactical' ? input.tacHeld : input.lethHeld;
      if (def.cook && c.t >= def.fuse) {
        // cooked too long: it goes off in your hand
        this.nades[c.slot]--; this.updateNadeHud();
        this.throwGrenade(c.slot, def.fuse);
        this.cook = null;
        return;
      }
      if (!held && c.t > 0.12) {
        this.nades[c.slot]--; this.updateNadeHud();
        this.throwGrenade(c.slot, def.cook ? c.t : 0);
        this.cook = null;
      }
      if (def.cook) this.hud.hint(`Cooking ${def.name}… ${(def.fuse - c.t).toFixed(1)}s`);
      this.hud.hintPic('');
    } else {
      this.hud.hint(this.ks.hint || this.dropHint || '');
      this.hud.hintPic(!this.ks.hint && this.dropHint ? this.dropPic || '' : '');
    }
  }

  // Stim: weapon down, the tab comes up into your mouth, full health `def.heal` s in (MP: the server heals you).
  startStim(slot, def) {
    this.stim = { slot, def, t: 0, healed: false };
    this.weapons.lowerFor(def.use);
    this.audio.click('pin');
    if (!this.stimVm) {
      // the tab in a gloved hand, in viewmodel space (vmCam sits at the origin looking down -z)
      const g = new THREE.Group();
      const tab = buildGrenade(def); tab.rotation.x = -Math.PI / 2; tab.position.z = -0.03; g.add(tab);
      const glove = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.06), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.9 }));
      glove.position.set(0.012, -0.018, 0.02); g.add(glove);
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.3), new THREE.MeshStandardMaterial({ color: 0x4c5244, roughness: 0.95 }));
      sleeve.position.set(0.03, -0.03, 0.19); g.add(sleeve);
      g.userData.tab = tab;
      g.scale.setScalar(0.7);
      this.stimVm = g;
      this.vmScene.add(g);
    }
    this.stimVm.userData.tab.visible = true;
    this.stimVm.visible = true;
  }

  updateStim(dt) {
    const s = this.stim, def = s.def, g = this.stimVm;
    s.t += dt;
    const k = Math.min(1, s.t / def.use), h = def.heal / def.use;
    // up from the bottom right to just under the eyes, then in (it leaves the bottom of the view = in the mouth),
    // then the empty hand drops away
    const ease = (x) => x * x * (3 - 2 * x);
    const from = [0.2, -0.32, -0.32], mid = [0.02, -0.075, -0.2], mouth = [0.0, -0.085, -0.045];
    let p, tilt;
    if (k < h * 0.6) { const e = ease(k / (h * 0.6)); p = from.map((v, i) => v + (mid[i] - v) * e); tilt = 0.9 * (1 - e) + 0.35 * e; }
    else if (k < h) { const e = ease((k - h * 0.6) / (h * 0.4)); p = mid.map((v, i) => v + (mouth[i] - v) * e); tilt = 0.35 + 0.25 * e; }
    else { const e = ease((k - h) / (1 - h)); p = mouth.map((v, i) => v + ([0.12, -0.3, -0.2][i] - v) * e); tilt = 0.6 - 0.4 * e; }
    g.position.set(p[0], p[1], p[2]);
    g.rotation.set(tilt, 0.15, -0.25);
    if (!s.healed && k >= h) {
      s.healed = true;
      g.userData.tab.visible = false;
      this.nades[s.slot]--; this.updateNadeHud();
      this.player.hp = 100; this.hud.setHealth(100);
      if (this.mode === 'mp') this.net?.send({ t: 'stim' });
      if (this.audio.ctx) {
        this.audio.noiseBurst(this.audio.duck, { freq: 900, q: 1.5, gain: 0.35, decay: 0.12 });
        this.audio.tone(this.audio.duck, { t0: 0.05, freq: 520, to: 880, dur: 0.25, gain: 0.12, type: 'triangle' });
      }
      this.stimFxEl ||= Object.assign(document.createElement('div'), { id: 'stim-fx' });
      if (!this.stimFxEl.parentNode) document.getElementById('hud')?.appendChild(this.stimFxEl);
      this.stimFxEl.classList.remove('on'); void this.stimFxEl.offsetWidth; this.stimFxEl.classList.add('on');
    }
    if (k >= 1) this.endStim();
  }

  endStim() {
    this.stim = null;
    if (this.stimVm) this.stimVm.visible = false;
  }

  updateHud(dt, input) {
    const pl = this.player;
    this.hud.update(dt);
    const w = this.weapons;
    this.hud.setScope(pl.alive && w.scoped ? w.scopeType : null, w.breath, w.holdingBreath, w.breathLock);
    const showCross = pl.alive && w.adsT < 0.4 && !pl.sprinting && w.def?.cat !== 'melee';
    this.hud.setCrosshair(w.def && w.def.cat !== 'melee' ? w.crosshairGap(pl, this.camera.fov) : 6, showCross || (w.def?.cat === 'melee' && pl.alive));
    if (this.mode === 'range') {
      this.hud.setTop({ scores: [this.rangeStats.kills, this.dummies.filter((d) => d.alive).length], range: true });
    } else if (this.zmode) {
      const zAlive = [...this.remotes.values()].filter((r) => r.zombie && r.alive).length;
      this.hud.setTop({ zombies: { ...(this.zstate || { m: this.zmode, s: 'wait', r: 0, left: 0, t: 0, e: 0, k: 0 }), alive: zAlive } });
    } else {
      this.hud.setTop({ scores: this.scores, time: this.timeLeft, teamNames: TEAM_NAMES, limit: this.scoreLimit, myTeam: this.myTeam });
    }
    // minimap
    const allies = [], enemies = [];
    for (const r of this.remotes.values()) if (r.alive && r.team === this.myTeam) allies.push(r);
    for (const d of this.dummies) if (d.alive) enemies.push(d);
    // Recon Sweep (your team's) shows every enemy
    if (this.mode === 'mp' && this.time < this.ks.reconUntil) for (const r of this.remotes.values()) if (r.alive && r.team !== this.myTeam) enemies.push(r);
    this.hud.drawMinimap(this.world, pl, allies, this.mode === 'range' || this.time < this.ks.reconUntil ? enemies : [], dt);

    if (this.keys.has('Tab') || this.phase === 'ended') {
      let players;
      if (this.mode === 'range') players = [{ id: 'me', name: this.playerName || 'You', team: 0, kills: this.rangeStats.kills, deaths: this.rangeStats.deaths, assists: 0, score: this.rangeStats.kills * 100, alive: pl.alive, ping: 0 }];
      else players = this.zmode ? this.serverPlayers.filter((p) => !p.zombie) : this.serverPlayers;   // (the horde isn't listed)
      this.hud.renderScoreboard({ players, scores: this.mode === 'range' ? [this.rangeStats.kills, 0] : this.scores, teamNames: this.mode === 'range' ? ['You', 'Dummies'] : this.teamNames || TEAM_NAMES, myId: this.myId, time: this.zmode ? this.zstate?.e ?? 0 : this.timeLeft, range: this.mode === 'range', mapName: this.mapMeta?.name || '', modeName: this.zmode ? `Zombies · ${this.zmode === 'rounds' ? `Rounds · round ${this.zstate?.r || 1}` : 'Endless'}` : null });
    }
    if (this.settings.debug) {
      const p = pl.pos;
      this.hud.el.debug.textContent = `fps ${this.fps.toFixed(0)}\npos ${p.x.toFixed(1)} ${p.y.toFixed(2)} ${p.z.toFixed(1)}\nspeed ${pl.speed.toFixed(2)} m/s  ${pl.stance}${pl.sprinting ? ' sprint' : ''}${pl.tacSprint ? ' TAC' : ''}\nspread ${w.def ? w.spreadDeg(pl).toFixed(2) : 0}°  ads ${w.adsT.toFixed(2)}${this.net ? `\nping ${this.net.rtt.toFixed(0)} ms` : ''}`;
    } else this.hud.el.debug.textContent = '';
  }

  // ------------------------------------------------------------------ bushes
  // Hiding in a bush isn't allowed to last: once someone has been inside one for BUSH_HIDE seconds it shrinks away,
  // and it grows back BUSH_BACK seconds after they leave. Every client sees the same player positions, so they all
  // agree on which bushes are gone.
  updateBushes(dt) {
    const bushes = this.world.bushes;
    if (!bushes?.length) return;
    const BUSH_HIDE = 2, BUSH_BACK = 3;
    const people = [];
    if (this.player.alive) people.push(this.player.pos);
    for (const r of this.remotes.values()) if (r.alive) people.push(r.pos);
    for (const b of bushes) {
      let inside = false;
      for (const p of people) {
        if (p.y > b.top || p.y < b.y - 1) continue;
        const dx = p.x - b.x, dz = p.z - b.z;
        if (dx * dx + dz * dz < b.r * b.r) { inside = true; break; }
      }
      if (inside) { b.occT += dt; b.leftT = 0; } else { b.occT = 0; b.leftT += dt; }
      const want = b.occT > BUSH_HIDE || (b.vis < 1 && b.leftT < BUSH_BACK) ? 0 : 1;
      if (want === b.vis) continue;
      b.vis = want ? Math.min(1, b.vis + dt * 2.5) : Math.max(0, b.vis - dt * 4);
      b.obj.scale.copy(b.base).multiplyScalar(b.vis);
      b.obj.visible = b.vis > 0.01;
    }
  }

  // ------------------------------------------------------------------ match start / end banners
  // Start: everyone is spawned but frozen (look only) while the server counts down; the announcer calls the mode and
  // you ready your weapon. End: the result holds for END_BANNER s (nobody can do anything), then the final killcam.
  showBanner(cls, html) {
    const el = document.getElementById('match-banner');
    el.className = cls;
    el.innerHTML = `<div class="mb-inner">${html}</div>`;
    this.bannerHideT = 0;
  }

  hideBanner() {
    const el = document.getElementById('match-banner');
    if (el) el.className = 'hidden';
    this.startBanner = null; this.bannerHideT = 0;
  }

  beginStart(secs) {
    const mins = Math.floor((this.matchTime || 900) / 60);
    this.startBanner = { t: secs, shown: Math.ceil(secs) };
    if (this.zmode) {
      this.showBanner('start zombies', `<div class="mb-title">ZOMBIES · ${this.zmode.toUpperCase()}</div>`
        + `<div class="mb-sub">${escapeHtml(this.mapMeta?.name || '')} · ${this.zmode === 'rounds' ? 'clear each wave · the downed come back between rounds' : 'it never stops · the downed come back if a teammate holds on'}</div>`
        + `<div class="mb-team">Everyone is a <b class="t0">SURVIVOR</b></div>`
        + `<div class="mb-label">The horde comes in</div><div class="mb-count">${Math.max(1, Math.ceil(secs))}</div>`);
      if (this.player.alive) this.weapons.readyUp();
      return;
    }
    this.showBanner('start', `<div class="mb-title">TEAM DEATHMATCH</div>`
      + `<div class="mb-sub">${escapeHtml(this.mapMeta?.name || '')} · first to ${this.scoreLimit} kills · ${mins}:00</div>`
      + `<div class="mb-team">You are on <b class="t${this.myTeam}">${TEAM_NAMES[this.myTeam].toUpperCase()}</b></div>`
      + `<div class="mb-label">Match starts in</div><div class="mb-count">${Math.max(1, Math.ceil(secs))}</div>`);
    if (secs > 2.5) this.audio.voice(VOICE.TDM, VOICE.FX.TDM);
    if (this.player.alive) this.weapons.readyUp();       // (a respawn for the countdown readies again, see respawn)
  }

  goLive() {
    if (!this.startBanner) return;
    this.startBanner = null;
    const el = document.getElementById('match-banner');
    el.querySelector('.mb-label')?.remove();
    const c = el.querySelector('.mb-count'); if (c) { c.textContent = 'GO'; c.classList.add('go'); }
    this.audio.countdown(true);
    this.bannerHideT = 1.1;
    // spawn protection starts now (the server does the same)
    if (this.player.alive) { this.spawnProtUntil = this.time + 4; this.firedSinceSpawn = false; }
  }

  // ------------------------------------------------------------------ Zombies mode
  // A round starts ('wave'), ends ('break': resupplied, the downed come back), Endless begins or resupplies.
  zombieRound(m) {
    if (!this.zmode) return;
    if (m.state === 'wave') {
      this.hud.toast(`ROUND ${m.r}`, `${m.total} zombies`, 2.5);
      this.audio.countdown(true);
    } else if (m.state === 'break') {
      this.hud.toast(`ROUND ${m.r} CLEARED`, `Grenades restocked · round ${m.r + 1} in ${m.in | 0} s`, 3);
      this.zombieResupply();
    } else if (m.state === 'endless') {
      this.hud.toast('HERE THEY COME', 'Survive as long as you can', 2.5);
      this.audio.countdown(true);
    } else if (m.state === 'resupply') {
      this.hud.toast('RESUPPLY', 'Grenades restocked', 2);
      this.zombieResupply();
    }
  }

  // grenades only: ammo costs points (wall guns, zshop.js)
  zombieResupply() {
    if (!this.player.alive) return;
    this.nades = this.fullNades();
    this.updateNadeHud();
    this.audio.click('equip');
  }

  // overrun: how far you got, then the scoreboard; the server restarts the match after RESTART_DELAY
  zombieEnd(m) {
    this.phase = 'ended';
    this.player.alive = false;
    this.startBanner = null;
    document.getElementById('death').classList.add('hidden');
    const z = m.z, secs = z.e | 0, time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const got = z.m === 'rounds' ? `You survived to round ${Math.max(1, z.r)}` : `You survived ${time}`;
    const endText = `OVERRUN<small>${got} · ${z.k} zombies killed · next game soon</small>`;
    this.endBanner = { t: END_BANNER, k: null, endText };
    this.audio.voice(VOICE.DEFEAT, VOICE.FX.DEFEAT);
    this.showBanner('end lose', `<div class="mb-title">OVERRUN</div><div class="mb-score"><span>${escapeHtml(got)}</span> · <span>${z.k} killed</span></div>`);
  }

  updateBanners(dt) {
    const sb = this.startBanner;
    if (sb) {
      sb.t -= dt;
      const n = Math.max(1, Math.ceil(sb.t));
      if (n < sb.shown) { sb.shown = n; if (n <= 3) this.audio.countdown(); const c = document.querySelector('#match-banner .mb-count'); if (c) c.textContent = n; }
    }
    if (this.bannerHideT > 0) {
      this.bannerHideT -= dt;
      const el = document.getElementById('match-banner');
      if (this.bannerHideT < 0.5) el.classList.add('fade');
      if (this.bannerHideT <= 0) el.className = 'hidden';
    }
    const eb = this.endBanner;
    if (eb) {
      eb.t -= dt;
      if (eb.t <= 0) {
        this.endBanner = null;
        document.getElementById('match-banner').className = 'hidden';
        if (eb.k) this.startKillcam(eb.k, eb.endText); else this.hud.center(eb.endText);
      }
    }
  }

  // ------------------------------------------------------------------ final killcam
  // play = {kills, rec} from KillcamRecorder.playFor
  startKillcam(play, endText) {
    const nameOf = (id) => (id === this.myId ? (this.playerName || 'You') : (this.remotes.get(id)?.name || this.serverPlayers.find((p) => p.id === id)?.name || '?'));
    const teamOf = (id) => (id === this.myId ? this.myTeam : this.remotes.get(id)?.team ?? 0);
    const wname = (w) => WEAPONS[w]?.name || GRENADES[w]?.name || KS_WEAPON_NAMES[w] || (w === 'melee' ? 'Melee' : w);
    this.pendingEndText = endText;
    this.killcam = new KillcamPlayer(this, play);
    this.weapons.holder.visible = false;
    this.hud.center('');
    this.hud.show(false);                     // the replay has its own banner; hide our HUD
    this.ragdolls.root.visible = false;       // (the replay has its own)
    const cls = (id) => (teamOf(id) === this.myTeam ? 'a' : 'b');
    const el = document.getElementById('killcam');
    const ks = play.kills, k = ks[0], n = ks.length;
    let line;
    if (n === 1) line = `<em class="${cls(k.killer)}">${escapeHtml(nameOf(k.killer))}</em> <i>${escapeHtml(wname(k.w))}</i> <em class="${cls(k.victim)}">${escapeHtml(nameOf(k.victim))}</em>${k.head ? ' <i class="hs">HEADSHOT</i>' : ''}`;
    else {
      // multi-kill: the killer, how many, and with what
      const label = ['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL'][n] || `${n} KILLS`;
      const guns = [...new Set(ks.map((q) => wname(q.w)))].map(escapeHtml).join(' + ');
      const heads = ks.filter((q) => q.head).length;
      line = `<em class="${cls(k.killer)}">${escapeHtml(nameOf(k.killer))}</em> <i class="hs">${label}</i> <i>${guns}</i>${heads ? ` <i class="hs">${heads > 1 ? heads + ' HEADSHOTS' : 'HEADSHOT'}</i>` : ''}`;
    }
    el.querySelector('.kc-text').innerHTML = `<b>BEST PLAY</b><span>${line}</span>`;
    el.classList.remove('hidden');
  }

  updateKillcam(dt) {
    this.gatherInput();                       // swallow input while the replay runs
    this.ks.root.visible = false;
    this.hud.showScoreboard(false);
    // the world keeps going underneath (so the replay's tail can be recorded), but only the replay is drawn
    for (const r of this.remotes.values()) { r.update(dt, this.time); r.model.visible = false; }
    if (this.killcamRec.recording) this.killcamRec.sample(dt);
    for (const p of this.projectiles.list) p.mesh.visible = false;
    this.weapons.holder.visible = false;
    this.barrier.hide();
    this.killcam.update(dt);
    this.effects.update(dt);
    this.hud.update(dt);
    if (this.killcam.done) this.endKillcam();
  }

  endKillcam(silent) {
    for (const p of this.projectiles.list) p.mesh.visible = true;
    this.ks.root.visible = true;
    this.ragdolls.root.visible = true;
    this.killcam.dispose();
    this.killcam = null;
    document.getElementById('killcam').classList.add('hidden');
    if (this.mode) this.hud.show(true);
    this.vmCam.fov = 56; this.vmCam.updateProjectionMatrix();
    if (this.pendingEndText && !silent) this.hud.center(this.pendingEndText);
    this.pendingEndText = null;
  }

  render() {
    const gunship = !this.killcam && this.ks.applyCamera();   // flying a gunship: the camera is up there
    const vm = (this.player.alive && !this.weapons.scoped && !gunship) || this.killcam;
    if (this.settings.bloom !== false) {
      // bloom: bright lights, flames, muzzle flashes and heat signatures glow
      if (!this.composer) this.setupBloom();
      this.vmPass.enabled = !!vm;
      this.composer.render();
      return;
    }
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (vm) {
      this.renderer.clearDepth();
      this.renderer.render(this.vmScene, this.vmCam);
    }
  }

  setupBloom() {
    const w = window.innerWidth, h = window.innerHeight;
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.vmPass = new RenderPass(this.vmScene, this.vmCam);
    this.vmPass.clear = false; this.vmPass.clearDepth = true;           // the gun drawn over the world
    this.composer.addPass(this.vmPass);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.5, 0.45, 0.85);   // strength, radius, threshold
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());                              // tone mapping and sRGB, as the renderer did
    this.composer.setSize(w, h);
  }
}

function loadJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } }
function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
export { loadJSON, saveJSON, TEAM_NAMES };
