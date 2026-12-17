// LAN game server: Team Deathmatch (15 minutes or 75 kills by default; the host's game can change both, the team
// size and which guns are allowed).
// Runs inside the host's game exe, or standalone with `node server.js [port]`.
const { WebSocketServer } = require('ws');
// this exe's build number (renderer/src/build.js, bumped every `npm run dist`): clients must match it to join
const BUILD = +(/BUILD = (\d+);/.exec(require('fs').readFileSync(require('path').join(__dirname, 'renderer', 'src', 'build.js'), 'utf8')) || [])[1] || 0;

const TICK_HZ = 20;
const FULL_EVERY = 2;            // seconds between full snapshots (the rest are deltas, see tick)
const MATCH_TIME = 15 * 60;       // seconds
const SCORE_LIMIT = 75;           // kills
const RESTART_DELAY = 19;         // seconds after match end (result banner, final killcam, scoreboard)
const START_DELAY = 6;            // match start countdown: everyone spawned but frozen, no damage
const REGEN_DELAY = 4.0;          // seconds after last damage
const REGEN_RATE = 40;            // hp per second
const ASSIST_WINDOW = 10;         // seconds
const TEAM_NAMES = ['Blue', 'Opfor'];
const EXPLOSIVES = new Set(['frag', 'sticky', 'impact', 'claymore', 'molotov', 'burn', 'pike', 'thumper']);   // (count after the thrower dies; Blast Padding halves them)
// Developer weapons only work while there is a single human in the match.
const DEV_WEAPONS = new Set(['devgun']);
const TEAM_SIZE = 6;             // AI fills each team up to this many
const BUILTIN_MAPS = ['kestrel', 'harrow', 'kiln', 'marrow', 'docks', 'sirocco', 'frost', 'ruins', 'offices', 'trench', 'hollow', 'crossing'];   // hollow: a Zombies map
// perks the server applies (the rest are client-side; see renderer/src/perks.js)
// dropped guns: despawn once older than DROP_LIFE and nobody alive is within DROP_KEEP metres
const DROP_LIFE = 60, DROP_KEEP = 10, DROP_REACH = 3.5, MAX_DROPS = 60;
const SPEC_KILLS = [2, 4, 6], SPEC_ALL = 8;   // Specialist bonus perks (renderer/src/perks.js)
const LOADOUT_SWAP_WINDOW = 30;   // seconds after spawning a class change (opened during spawn protection) is accepted
const SCAV_NADE_TIME = 30;        // Scavenger: one lethal and one tactical back every this many seconds (game.js)
const SPAWN_PROTECT = 4;          // seconds of spawn protection (ends early when you fire, throw or knife)
const KS_LETHAL = new Set(['ks_mortar', 'ks_air', 'ks_gunship']);
const MOAB_KILLS = 75, MOAB_DELAY = 4.5;   // (unlisted; keep out of the README and every menu)
// text chat ('chat' message): at most CHAT_MAX characters; a burst of CHAT_BURST messages, then one per CHAT_EVERY s
const CHAT_MAX = 120, CHAT_BURST = 4, CHAT_EVERY = 1.5;
// control characters, zero-width and bidi-override characters (they could hide or reorder text in someone else's chat)
const CHAT_STRIP = /[\x00-\x1f\x7f-\x9f\u{200b}-\u{200f}\u{2028}-\u{202e}\u{2060}-\u{206f}\u{feff}]/gu;
// Best play (replayed by the final killcam): one player's (or bot's) run of kills, each within PLAY_GAP s of the one
// before it, at most PLAY_SPAN s from first to last. The server ranks them (see comparePlays) so every client shows
// the same one, and tells clients when a team's best changes (kill message `bp`) so they keep that footage.
const PLAY_GAP = 4;               // = MULTI_KILL_GAP in game.js (what the announcer calls a double / triple kill)
const PLAY_SPAN = 6;              // keeps the longest replay inside RESTART_DELAY (after the result banner)
const BLAST_GAP = 0.25;           // kills by one explosive weapon this close together came from one blast
const BLAST_WEAPONS = new Set(['frag', 'sticky', 'impact', 'claymore', 'pike', 'thumper']);
// kills that can't be in a play: killstreaks (the killer's eyes don't show them; this also keeps the secret one out),
// falls and team switches (no killer to follow)
const playable = (w) => !!w && !w.startsWith('ks_') && w !== 'switch' && w !== 'fall';

// A play's ranking numbers. kills = [{t, w, head}] in time order.
function scorePlay(kills) {
  let blast = 0;
  for (let i = 0; i < kills.length;) {
    let j = i + 1;
    if (BLAST_WEAPONS.has(kills[i].w)) while (j < kills.length && kills[j].w === kills[i].w && kills[j].t - kills[i].t <= BLAST_GAP) j++;
    if (BLAST_WEAPONS.has(kills[i].w)) blast = Math.max(blast, j - i);
    i = j;
  }
  return {
    n: kills.length,
    blast,                                              // most kills from one explosion (0: no explosive kill)
    span: Math.round((kills[kills.length - 1].t - kills[0].t) * 10) / 10,
    heads: kills.filter((k) => k.head).length,
    last: kills[kills.length - 1].t,
  };
}

// > 0 when play a beats play b. In order:
//   1. more kills (the multi-kill: the user's "most kills in a short amount of time")
//   2. more kills from a single explosion (so with no multi-kill at all, an explosive kill beats a bullet kill, and
//      equal streaks go to the one with the big grenade)
//   3. tighter: shorter time from first kill to last (0.1 s steps)
//   4. more headshots
//   5. more recent (so a match of lone gun kills shows the last one, like the old final killcam)
function comparePlays(a, b) {
  return (a.n - b.n) || (a.blast - b.blast) || (b.span - a.span) || (a.heads - b.heads) || (a.last - b.last);
}
// ---------------------------------------------------------------- Zombies (co-op)
// Every human is a survivor (team 0); the zombies (team 1) are a pool of bots run by the host's client
// (renderer/src/zombies.js). The server decides when one comes in (zspawn: hp and speed), the host picks where and
// confirms with a respawn. No score or time limit: the match ends when every survivor is down at once.
//   Rounds:  waves of roundSize zombies with roundHp each; Z_BREAK s between rounds, when the downed come back and
//            everyone gets their grenades back (ammo costs points: renderer/src/zshop.js). Down players stay down until the round is cleared.
//   Endless: one stream that ramps with time (endlessLevel); the downed come back after Z_REVIVE s while a
//            teammate is still standing; a grenade resupply every Z_RESUPPLY s.
const Z_TEAM_NAMES = ['Survivors', 'Zombies'];
const Z_FIRST = 4;               // seconds from go-live to the first round / the first zombie
const Z_BREAK = 12;              // Rounds: the break between rounds
const Z_REVIVE = 20;             // Endless: seconds down before you come back
const Z_RESUPPLY = 90;           // Endless: grenades refilled this often
const Z_CLAW = 50;               // the most one zombie swipe may deal (the host sends the actual damage)
const Z_PENDING = 3;             // a spawn order the host hasn't carried out by then is dropped (and ordered again)
// Points are the currency (the scoreboard's Score): Z_START to begin with, Z_HIT per hit on a zombie, a kill bonus on
// top; spent on wall guns, their ammo and the mystery box (renderer/src/zshop.js sends 'zbuy' with the price)
const Z_START = 500, Z_HIT = 10, Z_KILL = 60, Z_KILL_HEAD = 100, Z_KILL_MELEE = 130;
const zPool = (humans) => Math.min(24, 12 + 4 * Math.max(0, humans - 1));   // zombie bots kept (= most alive at once)
const roundSize = (r, humans) => Math.round((6 + 4 * r + 0.15 * r * r) * (1 + 0.5 * Math.max(0, humans - 1)));
const roundHp = (r) => Math.round(r <= 10 ? 60 + 40 * r : 460 * 1.1 ** (r - 10));
// how fast a new zombie moves: 0 shambles, 1 jogs, 2 runs (sprints), 3 tactical-sprints (faster than you run);
// runners come in from round 2, tactical sprinters from round 4, and both get commoner every round
function zSpeed(r) {
  const p3 = Math.max(0, Math.min(0.3, (r - 3) * 0.05)), p2 = Math.max(0, Math.min(0.45, (r - 1) * 0.08));
  const p1 = Math.max(0, Math.min(0.95 - p2 - p3, r * 0.15));
  const x = Math.random();
  return x < p3 ? 3 : x < p3 + p2 ? 2 : x < p3 + p2 + p1 ? 1 : 0;
}
// Endless: an equivalent round number that climbs one every 45 s
const endlessLevel = (secs) => 1 + secs / 45;

const PERK_IDS = new Set(['bandolier', 'fleetfoot', 'padding', 'quickload', 'readyup', 'hipdrill', 'secondwind', 'lowprofile', 'optics', 'nvg', 'scavenger', 'packhorse']);
const intIn = (v, a, b, def) => (Number.isFinite(+v) ? Math.max(a, Math.min(b, Math.round(+v))) : def);
const BOT_NAMES = [
  'BOT Kestrel', 'BOT Hollis', 'BOT Varga', 'BOT Okafor', 'BOT Brandt', 'BOT Sato', 'BOT Reyes', 'BOT Lindqvist',
  'BOT Mercer', 'BOT Doyle', 'BOT Ivanov', 'BOT Castillo', 'BOT Novak', 'BOT Haldane', 'BOT Quill', 'BOT Asher',
];

class GameServer {
  constructor({ port = 27015, teamSize = TEAM_SIZE, build = BUILD } = {}) {
    this.build = build;      // the build players must match (main.js passes the hot-updated one, updater.js)
    this.port = port;
    this.teamSize = teamSize;
    this.botOwner = null;
    this.botFill = true;
    this.botDiff = 'normal';
    this.scoreLimit = SCORE_LIMIT;
    this.matchTime = MATCH_TIME;
    this.banned = new Set();         // weapon ids the host turned off; their hits are ignored
    this.map = 'kestrel';            // built-in map, when there's no custom level
    this.mode = 'tdm';               // 'tdm' | 'zombies' (host setting)
    this.zmode = 'rounds';           // zombies: 'rounds' | 'endless'
    this.drops = new Map();          // id -> {id, w, p, t, mag, res}
    this.nextDrop = 1;
    this.dropCheck = 0;
    this.players = new Map(); // id -> player
    this.nextId = 1;
    this.wss = null;
    this.timer = null;
    this.resetMatch();
  }

  resetMatch() {
    this.drops = new Map();          // clients clear theirs on 'matchstart'
    this.scores = [0, 0];
    this.timeLeft = this.matchTime;
    this.phase = 'starting';         // counts down START_DELAY (while anyone is connected), then 'playing'
    this.startIn = START_DELAY;
    this.winner = -1;
    this.restartIn = 0;
    this.moab = null;
    this.killNo = 0;                 // kill serial (kill message `kn`), so a play can name its kills
    this.killLog = [];               // recent playable kills {kn, by, team, t, w, head}, for runs
    this.bestPlay = [null, null];    // per team: {kills, n, blast, span, heads, last}
    // zombies: state = 'wait' (until the first round) | 'wave' | 'break' (Rounds) | 'endless'; t = its timer
    this.z = this.mode === 'zombies' ? { state: 'wait', t: Z_FIRST, round: 0, total: 0, spawned: 0, killed: 0, kills: 0, elapsed: 0, cd: 0, resupply: Z_RESUPPLY } : null;
    for (const p of this.players.values()) {
      p.kills = 0; p.deaths = 0; p.assists = 0; p.score = 0; p.streak = 0;
      p.hp = 100; p.alive = false; p.damagers = new Map();
      p.reviveAt = 0; p.zPending = null;
      if (this.mode === 'zombies' && !p.bot) p.score = Z_START;
    }
  }

  get zombies() { return this.mode === 'zombies'; }

  // ---------------------------------------------------------------- zombies
  zombiePool() { return [...this.players.values()].filter((p) => p.zombie); }

  // ask the host to bring a zombie in (it picks where, out of the survivors' sight, and answers with a respawn)
  orderZombie(lvl) {
    const free = this.zombiePool().find((p) => !p.alive && !p.zPending);
    if (!free) return false;
    free.zPending = { at: this.now(), hp: roundHp(lvl), spd: zSpeed(lvl) };
    this.sendTo(free, { t: 'zspawn', hp: free.zPending.hp, spd: free.zPending.spd });
    return true;
  }

  startRound(r) {
    const z = this.z;
    z.round = r; z.state = 'wave'; z.total = roundSize(r, this.humans().length); z.spawned = 0; z.killed = 0; z.cd = 0.5;
    this.broadcast({ t: 'zround', r, state: 'wave', total: z.total });
  }

  // the downed come back (end of a round in Rounds, their timer in Endless)
  revive(p) {
    p.reviveAt = 0;
    if (!p.alive) this.send(p.ws, { t: 'zrevive' });
  }

  zombieTick(dt) {
    const z = this.z, now = this.now();
    const pool = this.zombiePool(), humans = this.humans();
    for (const p of pool) if (p.zPending && now - p.zPending.at > Z_PENDING) p.zPending = null;
    const alive = pool.filter((p) => p.alive).length, pending = pool.filter((p) => p.zPending).length;
    const nh = Math.max(1, humans.length);
    if (z.state === 'wait' || z.state === 'break') {
      z.t -= dt;
      if (z.t <= 0) {
        if (this.zmode === 'rounds') this.startRound(z.round + 1);
        else { z.state = 'endless'; this.broadcast({ t: 'zround', r: 0, state: 'endless' }); }
      }
    } else if (z.state === 'wave') {
      z.cd -= dt;
      if (z.spawned + pending < z.total && z.cd <= 0 && this.orderZombie(z.round)) z.cd = Math.max(0.35, 2 - z.round * 0.12) / Math.sqrt(nh);
      if (z.spawned >= z.total && alive === 0 && pending === 0) {
        // round cleared: a break, the downed come back, everyone is resupplied (client side, on this message)
        z.state = 'break'; z.t = Z_BREAK;
        this.broadcast({ t: 'zround', r: z.round, state: 'break', in: Z_BREAK });
        for (const p of humans) this.revive(p);
      }
    } else if (z.state === 'endless') {
      z.elapsed += dt;
      const lvl = endlessLevel(z.elapsed);
      const cap = Math.min(pool.length, Math.round(5 + 2.5 * lvl + 3 * (nh - 1)));
      z.cd -= dt;
      if (alive + pending < cap && z.cd <= 0 && this.orderZombie(lvl)) z.cd = Math.max(0.35, 2.4 / (1 + 0.15 * (lvl - 1))) / Math.sqrt(nh);
      z.resupply -= dt;
      if (z.resupply <= 0) { z.resupply = Z_RESUPPLY; this.broadcast({ t: 'zround', r: 0, state: 'resupply' }); }
      for (const p of humans) if (!p.alive && p.reviveAt && p.reviveAt <= now) this.revive(p);
    }
    // everyone down at once (and nobody due back): overrun
    if (humans.length && humans.every((p) => !p.alive && p.reviveAt > now)) this.endMatch(1);
  }

  start() {
    return new Promise((resolve, reject) => {
      this.wss = new WebSocketServer({ port: this.port, host: '0.0.0.0' });
      this.wss.once('listening', () => {
        this.timer = setInterval(() => this.tick(1 / TICK_HZ), 1000 / TICK_HZ);
        resolve();
      });
      this.wss.once('error', reject);
      this.wss.on('connection', (ws, req) => this.onConnection(ws, req));
    });
  }

  stop() {
    clearInterval(this.timer);
    if (this.wss) {
      for (const c of this.wss.clients) { try { c.close(); } catch (_) {} }
      this.wss.close();
    }
    this.wss = null;
  }

  send(ws, msg) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  }

  // Deliver a message addressed to a player; bot messages go to the host that drives them.
  sendTo(p, msg) {
    if (!p.bot) return this.send(p.ws, msg);
    const owner = this.players.get(p.owner);
    if (owner) this.send(owner.ws, { ...msg, t: 'bot_' + msg.t, bot: p.id });
  }

  broadcast(msg, exceptId = -1) {
    const s = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.id !== exceptId && p.ws && p.ws.readyState === 1) p.ws.send(s);
    }
  }

  humans() { return [...this.players.values()].filter((p) => !p.bot); }
  devAllowed() { return this.humans().length <= 1; }

  pickTeam() {
    // humans are balanced against each other; bots fill whatever is left
    if (this.zombies) return 0;                    // zombies: every human is a survivor
    const counts = [0, 0];
    for (const p of this.humans()) counts[p.team]++;
    if (counts[0] === counts[1]) return this.scores[0] <= this.scores[1] ? 0 : 1;
    return counts[0] < counts[1] ? 0 : 1;
  }

  newPlayer(id, ws, name, team) {
    return {
      id, ws, name, team,
      p: [0, -100, 0], yaw: 0, pitch: 0, stance: 0, w: '', pr: '', at: '', ads: 0,
      hp: 100, alive: false, lastDamage: 0,
      kills: 0, deaths: 0, assists: 0, score: 0, streak: 0,
      damagers: new Map(), ping: 0, bot: false, perks: new Set(), armor: 0,
    };
  }

  onConnection(ws) {
    const id = this.nextId++;
    const player = this.newPlayer(id, ws, 'Player' + id, this.pickTeam());
    this.players.set(id, player);

    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch (_) { return; }
      this.onMessage(player, m);
    });
    ws.on('close', () => {
      this.players.delete(id);
      if (player.rejected) return;                  // never got in (wrong build): nobody saw them
      this.broadcast({ t: 'leave', id, name: player.name, ...(player.kicked ? { kicked: player.kicked } : {}) });
      if (this.botOwner === id) {
        // host left: its AI goes with it
        this.botOwner = null;
        for (const p of [...this.players.values()]) if (p.bot) this.removeBot(p);
      } else this.rebalance();
    });
  }

  // ---------------------------------------------------------------- AI fill
  rebalance() {
    if (!this.botOwner) return;
    if (this.zombies) {
      // no AI survivors; the zombie pool grows with the number of survivors (always on, whatever the AI fill box says)
      for (const b of [...this.players.values()]) if (b.bot && !b.zombie) this.removeBot(b);
      const pool = this.zombiePool(), want = zPool(this.humans().length);
      for (let i = pool.length; i < want; i++) this.addBot(1, true);
      pool.sort((a, b) => (a.alive ? 1 : 0) - (b.alive ? 1 : 0));
      for (let i = 0; i < pool.length - want; i++) this.removeBot(pool[i]);
      return;
    }
    if (!this.botFill) return;
    for (const team of [0, 1]) {
      const humans = this.humans().filter((p) => p.team === team).length;
      const bots = [...this.players.values()].filter((p) => p.bot && p.team === team);
      const want = Math.max(0, this.teamSize - humans);
      for (let i = bots.length; i < want; i++) this.addBot(team);
      // remove surplus, dead ones first
      bots.sort((a, b) => (a.alive ? 1 : 0) - (b.alive ? 1 : 0));
      for (let i = 0; i < bots.length - want; i++) this.removeBot(bots[i]);
    }
  }

  addBot(team, zombie = false) {
    const id = this.nextId++;
    const used = new Set([...this.players.values()].map((p) => p.name));
    const name = zombie ? 'Zombie' : BOT_NAMES.find((n) => !used.has(n)) || 'Bot ' + id;
    const b = this.newPlayer(id, null, name, team);
    b.bot = true; b.owner = this.botOwner; b.zombie = zombie;
    this.players.set(id, b);
  }

  removeBot(b) {
    this.players.delete(b.id);
    this.broadcast({ t: 'leave', id: b.id, name: b.name, quiet: true });
  }

  // Messages may act on behalf of a bot owned by the sender.
  actorFor(pl, m) {
    if (m.bot === undefined) return pl;
    const b = this.players.get(m.bot | 0);
    return b && b.bot && b.owner === pl.id ? b : null;
  }

  now() { return Date.now() / 1000; }

  // where a player is and what they're doing (their own 'state' messages, or the host's for its bots)
  applyState(pl, m) {
    if (Array.isArray(m.p) && m.p.length === 3) pl.p = m.p.map((v) => Math.round(+v * 100) / 100 || 0);
    pl.yaw = Math.round((+m.yaw || 0) * 100) / 100; pl.pitch = Math.round((+m.pitch || 0) * 100) / 100;
    pl.stance = m.stance | 0; pl.w = String(m.w || '').slice(0, 32); pl.pr = String(m.pr || '').slice(0, 32); pl.at = String(m.at || '').slice(0, 48); pl.ads = m.ads ? 1 : 0;
    pl.sprint = m.sprint ? 1 : 0;
    // reloading (for other players' third-person animation): rl 1 = tactical, 2 = empty, 3 = shell by shell; rd = its length
    pl.rl = m.rl === 1 || m.rl === 2 || m.rl === 3 ? m.rl : 0; pl.rd = Math.min(15, Math.max(0, +m.rd || 0));
  }

  onMessage(pl, m) {
    const actor = this.actorFor(pl, m);
    if (!actor) return;
    switch (m.t) {
      case 'join': {
        if ((m.build | 0) !== this.build) {
          // a different build of the game: turn them away before they're in
          pl.rejected = true;
          this.players.delete(pl.id);
          this.send(pl.ws, { t: 'reject', reason: 'version', build: this.build });
          try { pl.ws.close(4002, 'version'); } catch (_) {}
          break;
        }
        pl.name = String(m.name || pl.name).slice(0, 20) || pl.name;
        pl.joined = true;
        // The first client that says it is the host (the exe that started this server) drives the AI.
        if (m.host && !this.botOwner) {
          this.botOwner = pl.id;
          this.botFill = m.bots !== false;
          this.botDiff = ['easy', 'normal', 'hard', 'veteran'].includes(m.diff) ? m.diff : 'normal';
          // a level-editor level: relayed to every client as-is (each client validates it before building)
          // (kept as JSON: with imported models it can be tens of MB, so it isn't re-stringified for every join)
          if (m.level && typeof m.level === 'object' && !Array.isArray(m.level)) {
            const json = JSON.stringify(m.level);
            if (json.length < 40e6) { this.level = m.level; this.levelJson = json; }
          }
          // match rules from the host screen
          const st = m.settings && typeof m.settings === 'object' ? m.settings : {};
          this.teamSize = Math.ceil(intIn(st.players, 2, 24, this.teamSize * 2) / 2);
          this.scoreLimit = intIn(st.scoreLimit, 1, 999, SCORE_LIMIT);
          this.matchTime = intIn(st.timeLimit, 1, 120, MATCH_TIME / 60) * 60;
          if (BUILTIN_MAPS.includes(st.map)) this.map = st.map;
          const mode = st.mode === 'zombies' ? 'zombies' : 'tdm', zmode = st.zmode === 'endless' ? 'endless' : 'rounds';
          if (mode !== this.mode || zmode !== this.zmode) {
            this.mode = mode; this.zmode = zmode;
            this.resetMatch();
            if (this.zombies) for (const p of this.humans()) p.team = 0;
          }
          this.banned = new Set(Array.isArray(st.banned) ? st.banned.slice(0, 200).map((w) => String(w).slice(0, 32)) : []);
          if (this.phase !== 'ended') this.timeLeft = Math.min(this.timeLeft, this.matchTime);
        }
        // Zombies: a survivor, with the starting points (someone joining mid-game starts with them too)
        if (this.zombies && !pl.joinedZ) { pl.joinedZ = true; pl.team = 0; if (!pl.deaths && !pl.kills) pl.score = Math.max(pl.score, Z_START); }
        const welcome = JSON.stringify({
          t: 'welcome', id: pl.id, team: pl.team, map: this.level ? 'custom' : this.map,
          teamNames: this.zombies ? Z_TEAM_NAMES : TEAM_NAMES, scoreLimit: this.scoreLimit, matchTime: this.matchTime, banned: [...this.banned], mode: this.mode, zmode: this.zmode,
          phase: this.phase, startIn: Math.max(0, this.startIn), botOwner: this.botOwner === pl.id, botDiff: this.botDiff, drops: [...this.drops.values()],
        });
        if (pl.ws.readyState === 1) pl.ws.send(this.levelJson ? `${welcome.slice(0, -1)},"level":${this.levelJson}}` : welcome);
        this.broadcast({ t: 'joined', id: pl.id, name: pl.name, team: pl.team }, pl.id);
        this.fullNext = true;             // the newcomer needs everyone's full state
        this.rebalance();
        break;
      }
      case 'state': this.applyState(actor, m); break;
      case 'bstate': {
        // the host's bots' states, all in one message per tick: [{bot, p, yaw, ...}]
        if (m.bot !== undefined || !Array.isArray(m.s)) break;
        for (const e of m.s.slice(0, 64)) {
          const b = e && this.actorFor(pl, e);
          if (b && b.bot) this.applyState(b, e);
        }
        break;
      }
      case 'respawn': {
        const pl = actor;
        if ((this.phase !== 'playing' && this.phase !== 'starting') || pl.alive) break;
        let hp = 100;
        if (pl.zombie) {
          // a zombie only comes in when ordered (zspawn), with the health it was ordered with
          if (!pl.zPending || this.phase !== 'playing') break;
          hp = pl.zPending.hp; pl.zPending = null;
          if (this.z) this.z.spawned++;
        } else if (this.zombies && pl.reviveAt > this.now()) break;   // downed: back at the end of the round / after Z_REVIVE
        pl.alive = true; pl.hp = hp; pl.damagers = new Map();
        if (Array.isArray(m.p)) pl.p = m.p.map(Number);
        pl.armor = 0;                       // Heavy Armor lasts one life
        pl.protectedUntil = pl.zombie ? 0 : this.now() + SPAWN_PROTECT;
        pl.spawnedAt = this.now(); pl.firedSince = false;
        pl.burn = null;
        pl.stims = 0;
        pl.perks = new Set(Array.isArray(m.perks) ? m.perks.slice(0, 3).map(String).filter((k) => PERK_IDS.has(k)) : []);
        this.broadcast({ t: 'spawned', id: pl.id, p: pl.p });
        break;
      }
      case 'perks': {
        // class changed right after spawning (the loadout screen was opened during spawn protection): only until the
        // player first fires, throws or knifes, and only shortly after the spawn.
        // sp: Specialist bonus perks earned by this life's kill streak (one more per SPEC_KILLS step, all at SPEC_ALL).
        const pl = actor;
        if (!pl.alive) break;
        const swap = !pl.firedSince && this.now() - (pl.spawnedAt || 0) <= LOADOUT_SWAP_WINDOW;
        const earned = m.sp ? (pl.streak >= SPEC_ALL ? PERK_IDS.size : SPEC_KILLS.filter((k) => pl.streak >= k).length) : 0;
        if (!swap && !earned) break;
        pl.perks = new Set(Array.isArray(m.perks) ? m.perks.slice(0, 3 + earned).map(String).filter((k) => PERK_IDS.has(k)) : []);
        break;
      }
      case 'shot':
      case 'proj':
      case 'boom':
      case 'knife':
        if (m.t !== 'boom' && !m.ks) { actor.protectedUntil = 0; actor.firedSince = true; }   // firing, throwing or knifing ends spawn protection
        m.from = actor.id;
        delete m.bot;
        this.broadcast(m, pl.id);
        break;
      case 'hit': {
        const victim = this.players.get(m.target | 0);
        this.applyDamage(actor, victim, +m.dmg || 0, !!m.head, String(m.w || ''), m.dir);
        if (+m.burn > 0) this.ignite(actor, victim, +m.burn, +m.dps || 8);
        break;
      }
      case 'stim': {
        // Stim tactical: back to full health. One per life (two with Bandolier), plus one per SCAV_NADE_TIME alive with
        // Scavenger (it refills a tactical that often, see game.js scavengeNades)
        const p = actor;
        if (!p.alive || this.phase !== 'playing') break;
        const scav = p.perks.has('scavenger') ? Math.floor((this.now() - (p.spawnedAt || this.now())) / SCAV_NADE_TIME) : 0;
        if ((p.stims || 0) >= (p.perks.has('bandolier') ? 2 : 1) + scav) break;
        p.stims = (p.stims || 0) + 1;
        p.hp = 100;
        break;
      }
      case 'pickup': {
        // swap for (or take ammo from) a dropped gun: first come, first served
        const d = this.drops.get(m.id | 0);
        const near = d && Math.hypot(pl.p[0] - d.p[0], pl.p[1] - d.p[1], pl.p[2] - d.p[2]) <= DROP_REACH;
        if (!d || !pl.alive || !near || this.banned.has(d.w)) { this.send(pl.ws, { t: 'pickupfail', id: m.id | 0 }); break; }
        this.removeDrop(d.id);
        const old = String(m.old || '').slice(0, 32);
        if (old && old !== 'knife') this.addDrop(old, pl.p, { mag: Math.max(0, m.mag | 0), res: Math.max(0, m.res | 0) }, m.oldAt);
        this.send(pl.ws, { t: 'pickedup', id: d.id, w: d.w, mag: d.mag, res: d.res, at: d.at });
        break;
      }
      // killstreaks: relayed to everyone else (the owner's client runs them); Heavy Armor is tracked here
      case 'ks': case 'ksu': case 'ksfx': case 'kshit': case 'ksend':
        if (this.zombies) break;                   // no killstreaks in Zombies
        if (m.t === 'ks' && m.k === 'armor') actor.armor = 250;
        if (m.t === 'ks' && m.k === 'moab') {
          // (unlisted) 75 kills without dying: the match ends a few seconds later, won by the caller's team
          if (actor.bot || !actor.alive || actor.streak < MOAB_KILLS || this.phase !== 'playing' || this.moab || this.zombies) break;
          this.moab = { team: actor.team, at: this.now() + MOAB_DELAY };   // wall clock, like the clients' bomb fall
          m.team = actor.team;
        }
        m.from = actor.id;
        delete m.bot;
        this.broadcast(m, pl.id);
        break;
      case 'zbuy': {
        // Zombies: spend points on a wall gun, its ammo or the mystery box (the client sends the price; LAN co-op)
        const cost = m.cost | 0;
        const ok = this.zombies && this.phase === 'playing' && !actor.bot && actor.alive && cost >= 10 && cost <= 10000 && actor.score >= cost;
        if (ok) actor.score -= cost;
        this.send(pl.ws, { t: 'zbuy', ok: ok ? 1 : 0, id: m.id | 0, kind: String(m.kind || '').slice(0, 8), w: String(m.w || '').slice(0, 32), points: actor.score });
        break;
      }
      case 'chat': {
        // text chat from a human (bots never chat): cleaned, clamped and rate-limited here, then relayed to everyone
        // in the match (or the sender's team with `team`) with the sender's id, name and team; the sender gets it too
        if (actor !== pl || pl.bot || !pl.joined) break;
        const text = [...String(m.text ?? '').replace(CHAT_STRIP, '').replace(/\s+/g, ' ').trim()].slice(0, CHAT_MAX).join('').trim();
        if (!text) break;
        const now = this.now();
        pl.chatTokens = Math.min(CHAT_BURST, (pl.chatTokens ?? CHAT_BURST) + (now - (pl.chatAt ?? now)) / CHAT_EVERY);
        pl.chatAt = now;
        if (pl.chatTokens < 1) { this.send(pl.ws, { t: 'chatlimit', wait: Math.round((1 - pl.chatTokens) * CHAT_EVERY * 10) / 10 }); break; }
        pl.chatTokens -= 1;
        const team = m.team ? 1 : 0;
        const s = JSON.stringify({ t: 'chat', id: pl.id, name: pl.name, tm: pl.team, team, text });
        for (const p of this.players.values()) {
          if (p.joined && p.ws && p.ws.readyState === 1 && (!team || p.team === pl.team)) p.ws.send(s);
        }
        break;
      }
      case 'devkick':
        // the client caught its player going for the developer console: kick them (everyone sees why)
        if (m.bot) break;
        pl.kicked = 'developer console';
        try { pl.ws.close(4001, 'kicked'); } catch (_) {}
        break;
      case 'ping':
        pl.ping = Math.max(0, Math.min(9999, m.rtt | 0));
        this.send(pl.ws, { t: 'pong', c: m.c });
        break;
      case 'switchteam': {
        if (this.zombies) break;                    // everyone is on the survivors' side
        if (pl.alive) { pl.alive = false; this.broadcast({ t: 'kill', killer: pl.id, victim: pl.id, w: 'switch', head: false }); }
        pl.team = 1 - pl.team;
        this.send(pl.ws, { t: 'team', team: pl.team });
        this.rebalance();
        break;
      }
    }
  }

  applyDamage(attacker, victim, dmg, head, weapon, dir) {
    if (!victim || !victim.alive || this.phase !== 'playing') return;
    if (attacker && attacker.id !== victim.id && victim.protectedUntil > this.now()) return;   // spawn protection
    if (!attacker) return;
    dmg = Math.max(0, Math.min(dmg, DEV_WEAPONS.has(weapon) ? 20000 : 300));   // the dev gun kills through anything
    // a zombie can only claw (or fall: the host clears out a stuck or fallen one that way, see the kill below)
    if (attacker.zombie && attacker.id !== victim.id && (weapon !== 'claw' || dmg > Z_CLAW)) return;
    if (EXPLOSIVES.has(weapon) && victim.perks.has('padding')) dmg *= 0.5;     // Blast Padding
    // Heavy Armor soaks 75% of damage. Killstreak explosions (mortar, airstrike, gunship) kill outright, except that
    // armor takes the first one whole and is destroyed by it: an armored player dies to the second.
    if (victim.armor > 0) {
      if (KS_LETHAL.has(weapon)) { victim.armor = 0; dmg = 0; }
      else { const a = Math.min(victim.armor, dmg * 0.75); victim.armor -= a; dmg -= a; }
    }
    const self = attacker.id === victim.id;
    if (!self && attacker.team === victim.team) return; // no friendly fire
    // grenades / rockets already in flight still count after the thrower dies
    if (!self && !attacker.alive && !EXPLOSIVES.has(weapon) && !weapon.startsWith('ks_')) return;   // killstreaks outlive their owner
    if (DEV_WEAPONS.has(weapon) && !this.devAllowed()) return;
    if (this.banned.has(weapon)) return;

    victim.hp -= dmg;
    victim.lastDamage = this.now();
    if (this.zombies && victim.zombie && !attacker.bot && weapon !== 'burn' && dmg > 0) attacker.score += Z_HIT;   // points per hit
    if (!self) victim.damagers.set(attacker.id, victim.lastDamage);
    this.sendTo(victim, { t: 'damaged', hp: Math.max(0, Math.round(victim.hp)), armor: Math.round(victim.armor || 0), from: attacker.id, fp: attacker.p, dir });
    if (!attacker.bot) this.send(attacker.ws, { t: 'confirm', target: victim.id, dmg, head, kill: victim.hp <= 0, w: weapon });

    if (victim.hp <= 0) {
      victim.hp = 0; victim.alive = false; victim.deaths++; victim.streak = 0;
      if (this.zombies) {
        const z = this.z;
        if (victim.zombie) {
          if (self) { if (z && z.state === 'wave') z.spawned--; }   // stuck or fell off the map: it comes in again
          else if (z) { z.killed++; z.kills++; }
        } else victim.reviveAt = this.zmode === 'rounds' ? Infinity : this.now() + Z_REVIVE;
      }
      if (!self) {
        attacker.kills++; attacker.streak++;
        if (!this.zombies) attacker.score += 100;
        else if (victim.zombie && !attacker.bot) attacker.score += weapon === 'knife' || weapon === 'melee' ? Z_KILL_MELEE : head ? Z_KILL_HEAD : Z_KILL;
        this.scores[attacker.team]++;
        const t = this.now();
        for (const [aid, when] of victim.damagers) {
          if (aid === attacker.id || t - when > ASSIST_WINDOW) continue;
          const a = this.players.get(aid);
          if (a) { a.assists++; a.score += 25; }
        }
      } else {
        // Suicide counts against you a bit, like most shooters.
        attacker.score = Math.max(0, attacker.score - 50);
      }
      const kn = ++this.killNo, bp = self || this.zombies ? null : this.notePlay(attacker, kn, weapon, head);
      this.broadcast({ t: 'kill', killer: attacker.id, victim: victim.id, w: weapon, head, kt: attacker.team, kn, ...(bp ? { bp } : {}) });
      this.dropGun(victim);
      if (!this.zombies && (this.scores[0] >= this.scoreLimit || this.scores[1] >= this.scoreLimit)) this.endMatch();
    }
  }

  // the gun in the victim's hands falls where they died (their primary if they had the knife out)
  dropGun(p) {
    const held = p.w && p.w !== 'knife', w = held ? p.w : p.pr;
    if (!w || w === 'knife' || !/^[a-z0-9_-]+$/i.test(w) || this.banned.has(w)) return;
    this.addDrop(w, p.p, null, held ? p.at : '');
  }

  addDrop(w, pos, ammo, at = '') {
    if (this.drops.size >= MAX_DROPS) this.removeDrop(this.drops.keys().next().value);   // oldest first
    const d = { id: this.nextDrop++, w, p: pos.slice(0, 3).map((v) => Math.round(+v * 100) / 100), t: this.now(), mag: ammo ? ammo.mag : -1, res: ammo ? ammo.res : -1, at: String(at || '').slice(0, 48) };
    this.drops.set(d.id, d);
    this.broadcast({ t: 'drop', d });
  }

  removeDrop(id) {
    if (this.drops.delete(id)) this.broadcast({ t: 'dropgone', id });
  }

  // Set someone alight: they take `dps` for `secs` (refreshed, not stacked), credited to whoever lit them.
  ignite(attacker, victim, secs, dps) {
    if (!victim || !victim.alive || this.phase !== 'playing' || !attacker) return;
    if (attacker.id !== victim.id && attacker.team === victim.team) return;
    if (victim.protectedUntil > this.now()) return;
    const until = this.now() + Math.min(5, secs);
    if (!victim.burn || victim.burn.until < until) victim.burn = { until, dps: Math.min(30, Math.max(1, dps)), by: attacker.id, acc: 0 };
  }

  // A kill (not a suicide) just happened: the run of this killer's kills ending with it is a play. Returns its kill
  // serials when it's now the best play of the killer's team (clients keep footage of it), else null.
  notePlay(attacker, kn, w, head) {
    if (!playable(w)) return null;
    const k = { kn, by: attacker.id, team: attacker.team, t: this.now(), w, head: !!head };
    const log = this.killLog;
    while (log.length && k.t - log[0].t > PLAY_SPAN) log.shift();
    log.push(k);
    const run = [k];
    for (let i = log.length - 2; i >= 0; i--) {
      const q = log[i];
      if (q.by !== k.by || q.team !== k.team) continue;
      if (run[0].t - q.t > PLAY_GAP) break;
      run.unshift(q);
    }
    const play = { kills: run, ...scorePlay(run) };
    const best = this.bestPlay[k.team];
    if (best && comparePlays(play, best) <= 0) return null;
    this.bestPlay[k.team] = play;
    return run.map((q) => q.kn);
  }

  // the play the final killcam shows: the winners' best (on a draw, the better of the two teams'), as kill serials
  finalPlay(winner) {
    const [a, b] = this.bestPlay;
    const p = winner >= 0 ? this.bestPlay[winner] : (a && b ? (comparePlays(a, b) >= 0 ? a : b) : a || b);
    return p ? p.kills.map((q) => q.kn) : null;
  }

  endMatch(forced) {
    if (this.zombies) {
      // overrun: how far the survivors got (no final killcam in this mode)
      const z = this.z || {};
      this.phase = 'ended'; this.winner = 1; this.restartIn = RESTART_DELAY;
      for (const p of this.players.values()) { p.alive = false; p.zPending = null; }
      this.broadcast({ t: 'matchend', winner: 1, scores: this.scores, restart: RESTART_DELAY, z: { m: this.zmode, r: z.round || 0, e: Math.round(z.elapsed || 0), k: z.kills || 0 } });
      return;
    }
    this.phase = 'ended';
    this.winner = forced ?? (this.scores[0] === this.scores[1] ? -1 : (this.scores[0] > this.scores[1] ? 0 : 1));
    this.restartIn = RESTART_DELAY;
    for (const p of this.players.values()) p.alive = false;
    const play = forced === undefined ? this.finalPlay(this.winner) : null;   // (no killcam after the secret ending)
    this.broadcast({ t: 'matchend', winner: this.winner, scores: this.scores, restart: RESTART_DELAY, ...(play ? { play } : {}), ...(forced !== undefined ? { moab: 1 } : {}) });
  }

  tick(dt) {
    const t = this.now();
    if (this.phase === 'playing') {
      if (this.moab && t >= this.moab.at) { const w = this.moab.team; this.moab = null; this.endMatch(w); }
      if (this.phase !== 'playing') return this.tick(0);   // (ended just now: send the snapshot as usual)
      if (this.zombies) this.zombieTick(dt);                                 // (no time limit)
      else {
        if (this.players.size > 0) this.timeLeft -= dt;
        if (this.timeLeft <= 0) { this.timeLeft = 0; this.endMatch(); }
      }
      if (this.phase !== 'playing') return this.tick(0);
      for (const p of this.players.values()) {
        const sw = p.perks.has('secondwind');                                 // Second Wind
        if (p.alive && !p.zombie && p.hp < 100 && t - p.lastDamage > (sw ? REGEN_DELAY / 2 : REGEN_DELAY)) {
          p.hp = Math.min(100, p.hp + REGEN_RATE * (sw ? 1.5 : 1) * dt);
        }
      }
      // burning players take damage in small doses (every 4 points) until it runs out
      for (const p of [...this.players.values()]) {
        const b = p.burn;
        if (!b) continue;
        if (!p.alive || t > b.until) { p.burn = null; continue; }
        b.acc += b.dps * dt;
        if (b.acc >= 4) { const d = b.acc; b.acc = 0; this.applyDamage(this.players.get(b.by) || p, p, d, false, 'burn'); }
      }
      // despawn old drops nobody is near
      this.dropCheck -= dt;
      if (this.dropCheck <= 0) {
        this.dropCheck = 0.5;
        for (const d of [...this.drops.values()]) {
          if (t - d.t < DROP_LIFE) continue;
          const someone = [...this.players.values()].some((p) => p.alive && Math.hypot(p.p[0] - d.p[0], p.p[1] - d.p[1], p.p[2] - d.p[2]) < DROP_KEEP);
          if (!someone) this.removeDrop(d.id);
        }
      }
    } else if (this.phase === 'starting') {
      if (this.players.size > 0) this.startIn -= dt;
      if (this.startIn <= 0) {
        // go live: spawn protection and the loadout-swap window start now, not when they spawned for the countdown
        this.startIn = 0; this.phase = 'playing';
        for (const p of this.players.values()) if (p.alive) { p.protectedUntil = t + SPAWN_PROTECT; p.spawnedAt = t; p.firedSince = false; }
      }
    } else if (this.phase === 'ended') {
      this.restartIn -= dt;
      if (this.restartIn <= 0) {
        this.resetMatch();
        this.broadcast({ t: 'matchstart', startIn: START_DELAY });
      }
    }

    // Snapshots are deltas: each player's entry has its id plus only the fields that changed since the last snapshot,
    // and clients merge them onto what they had (game.js onSnap). Every field is explicit (0 / '' rather than missing),
    // so a change back to "off" is sent too. A full snapshot (full: 1) goes out when someone joins and every FULL_EVERY s.
    this.fullT = (this.fullT ?? 0) - dt;
    const full = this.fullNext || this.fullT <= 0;
    if (full) { this.fullNext = false; this.fullT = FULL_EVERY; }
    const players = [], now = this.now();
    for (const p of this.players.values()) {
      const reloading = p.alive && p.rl;
      const cur = {
        n: p.name, tm: p.team, p: p.p.slice(0, 3), y: p.yaw, pi: p.pitch, s: p.stance,
        w: p.w || '', at: p.at || '', ar: p.armor > 0 ? 1 : 0, pt: p.alive && p.protectedUntil > now ? 1 : 0, bn: p.alive && p.burn ? 1 : 0,
        a: p.ads, sp: p.sprint, al: p.alive ? 1 : 0, hp: Math.round(p.hp),
        rl: reloading ? p.rl : 0, rd: reloading ? Math.round(p.rd * 100) / 100 : 0,
        k: p.kills, d: p.deaths, as: p.assists, sc: p.score, pg: p.bot ? 'BOT' : p.ping, b: p.bot ? (p.zombie ? 2 : 1) : 0,
      };
      const last = full ? null : p.sent, e = { id: p.id };
      for (const k in cur) {
        const v = cur[k], o = last?.[k];
        if (!last || (Array.isArray(v) ? v[0] !== o[0] || v[1] !== o[1] || v[2] !== o[2] : v !== o)) e[k] = v;
      }
      p.sent = cur;
      players.push(e);
    }
    this.broadcast({
      t: 'snap', players, scores: this.scores, time: Math.round(Math.max(0, this.timeLeft) * 10) / 10, ...(full ? { full: 1 } : {}),
      phase: this.phase, startIn: Math.max(0, Math.round(this.startIn * 100) / 100), restartIn: Math.round(Math.max(0, this.restartIn) * 10) / 10, dev: this.devAllowed() ? 1 : 0,
      ...(this.z ? { z: this.zSnap() } : {}),
    });
  }

  // the zombies HUD: m mode, s state, r round, left = zombies still to kill this round, t = break / first-round timer,
  // e = Endless survival time, k = zombies killed this match
  zSnap() {
    const z = this.z;
    return { m: this.zmode, s: z.state, r: z.round, left: z.state === 'wave' ? Math.max(0, z.total - z.killed) : 0, t: Math.round(Math.max(0, z.t) * 10) / 10, e: Math.round(z.elapsed), k: z.kills };
  }
}

module.exports = { GameServer, BUILD, scorePlay, comparePlays, roundSize, roundHp, zSpeed };

if (require.main === module) {
  const port = parseInt(process.argv[2], 10) || 27015;
  const s = new GameServer({ port });
  s.start().then(() => console.log(`Clank War dedicated server on port ${port}`));
}
