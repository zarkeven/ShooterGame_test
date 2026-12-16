// Server rules regression test: starts a GameServer on a spare port, connects fake clients, checks the rules the
// server enforces. Run after touching server.js (or anything that changes the messages clients send):
//
//   node tools/server-test.js
//
// Prints PASS / FAIL per check; exits 1 if anything failed. Takes ~6 s (some checks wait for timers).
const path = require('path');
const root = path.join(__dirname, '..');
const { GameServer, BUILD } = require(path.join(root, 'server.js'));
const WebSocket = require(path.join(root, 'node_modules', 'ws'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
// snapshots are deltas: a player's state as a client sees it = every snapshot's entry merged in order
const seen = (c, id) => { let o = {}; for (const m of c.msgs) if (m.t === 'snap') { if (m.full) o = {}; const e = m.players.find((p) => p.id === id); if (e) Object.assign(o, e); } return o; };
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); if (!ok) failed++; };

async function match(port, hostJoin = {}, countdown = false) {
  const s = new GameServer({ port });
  await s.start();
  if (!countdown) { s.phase = 'playing'; s.startIn = 0; }    // skip the match start countdown
  const clients = [];
  const join = async (name, host, extra = {}) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`), msgs = [];
    ws.on('message', (d) => msgs.push(JSON.parse(d)));
    await new Promise((r) => ws.on('open', r));
    ws.send(JSON.stringify({ t: 'join', name, host, bots: false, build: BUILD, ...extra }));
    await wait(80);
    const c = { ws, msgs, send: (m) => ws.send(JSON.stringify(m)), last: (t) => [...msgs].reverse().find((m) => m.t === t) };
    clients.push(c);
    return c;
  };
  const A = await join('A', true, hostJoin), B = await join('B', false);
  const [pa, pb] = [...s.players.values()];
  A.send({ t: 'respawn', p: [0, 0, 0] }); B.send({ t: 'respawn', p: [5, 0, 0] });
  await wait(60);
  const close = () => { for (const c of clients) c.ws.close(); s.stop(); };
  return { s, A, B, pa, pb, close, join, unprotect: () => { pa.protectedUntil = 0; pb.protectedUntil = 0; } };
}

(async () => {
  let port = 28150;

  // ---- host settings: map, score limit, time, team size, banned weapons
  {
    const m = await match(port++, { bots: true, settings: { map: 'kiln', players: 8, scoreLimit: 2, timeLimit: 5, banned: ['pike'] } });
    const w = m.A.last('welcome');
    check('host settings reach the welcome', w.map === 'kiln' && w.scoreLimit === 2 && w.matchTime === 300 && w.banned.includes('pike'), JSON.stringify({ map: w.map, scoreLimit: w.scoreLimit, matchTime: w.matchTime }));
    m.close();
  }

  // ---- match start countdown: spawned but no damage; then it goes live with fresh spawn protection
  {
    const m = await match(port++, {}, true);
    const { A, pa, pb } = m;
    check('a new match starts with the countdown', m.s.phase === 'starting' && m.A.last('welcome').phase === 'starting' && pa.alive && pb.alive);
    pb.protectedUntil = 0;
    A.send({ t: 'hit', target: pb.id, dmg: 50, w: 'ar4' }); await wait(60);
    check('no damage during the countdown', pb.hp === 100, `hp ${pb.hp}`);
    m.s.startIn = 0.05; await wait(150);
    check('countdown goes live with spawn protection', m.s.phase === 'playing' && pb.protectedUntil > m.s.now() + 3 && m.A.last('snap').phase === 'playing');
    m.close();
  }

  // ---- damage rules
  {
    const m = await match(port++);
    const { A, B, pa, pb } = m;
    A.send({ t: 'hit', target: pb.id, dmg: 50, w: 'ar4' }); await wait(60);
    check('spawn protection blocks damage', pb.hp === 100, `hp ${pb.hp}`);
    B.send({ t: 'shot', w: 'ar4', o: [5, 1.6, 0], e: [[0, 1.6, 0]] }); await wait(60);
    A.send({ t: 'hit', target: pb.id, dmg: 50, w: 'ar4' }); await wait(60);
    check('firing ends spawn protection', pb.hp === 50, `hp ${pb.hp}`);
    m.unprotect();
    pb.hp = 100;
    A.send({ t: 'hit', target: pb.id, dmg: 20, w: 'ranchhand', burn: 3, dps: 10 }); await wait(150);   // (a snapshot every 50 ms)
    check('incendiary hit sets burning + snapshot flag', !!pb.burn && seen(m.A, pb.id).bn === 1);
    await wait(1500);
    check('burning does damage over time', pb.hp < 80, `hp ${Math.round(pb.hp)}`);
    pb.burn = null; pb.hp = 100;
    B.send({ t: 'ks', k: 'armor', team: pb.team }); await wait(60);
    A.send({ t: 'hit', target: pb.id, dmg: 100, w: 'ar4' }); await wait(60);
    check('heavy armor soaks 75%', Math.round(pb.hp) === 75 && Math.round(pb.armor) === 175, `hp ${pb.hp} armor ${pb.armor}`);
    A.send({ t: 'hit', target: pb.id, dmg: 300, w: 'ks_mortar' }); await wait(60);
    check('armor survives one killstreak blast', pb.alive && pb.armor === 0);
    A.send({ t: 'hit', target: pb.id, dmg: 300, w: 'ks_mortar' }); await wait(60);
    check('second killstreak blast kills', !pb.alive);
    check("kill message carries the killer's team (final killcam)", B.last('kill')?.kt === pa.team, JSON.stringify(B.last('kill')));
    B.send({ t: 'respawn', p: [5, 0, 0] }); await wait(60); m.unprotect();
    B.send({ t: 'hit', target: pa.id, dmg: 150, w: 'ar4' }); await wait(60);
    A.send({ t: 'hit', target: pb.id, dmg: 30, w: 'ks_drone' }); await wait(60);
    check('killstreak damage counts after its owner died', pb.hp === 70, `hp ${pb.hp}`);
    A.send({ t: 'hit', target: pb.id, dmg: 30, w: 'ar4' }); await wait(60);
    check('a dead player\'s bullets do not count', pb.hp === 70, `hp ${pb.hp}`);
    m.close();
  }

  // ---- relays and drops
  {
    const m = await match(port++);
    const { A, B, pa, pb } = m;
    m.unprotect();
    A.send({ t: 'ks', k: 'drone', id: '1:1', team: pa.team, p: { x: 0, y: 10, z: 0 } }); await wait(60);
    check('killstreak messages relayed (not echoed)', !!B.last('ks') && !A.last('ks') && B.last('ks').from === pa.id);
    B.send({ t: 'state', p: [5, 0, 0], yaw: 0, pitch: 0, stance: 0, w: 'warden', pr: 'warden', at: ',sniper', ads: 0, rl: 2, rd: 3.6 }); await wait(120);
    const rs = seen(A, pb.id);
    check('reload state reaches other players', rs?.rl === 2 && rs?.rd === 3.6, JSON.stringify({ rl: rs?.rl, rd: rs?.rd }));
    A.send({ t: 'hit', target: pb.id, dmg: 150, w: 'ar4' }); await wait(60);
    const drop = A.last('drop');
    check('death drops the held gun with attachments', drop && drop.d.w === 'warden' && drop.d.at === ',sniper');
    A.send({ t: 'state', p: [5, 0, 0], yaw: 0, pitch: 0, stance: 0, w: 'ar4', ads: 0 }); await wait(60);   // walk to it (3.5 m reach)
    A.send({ t: 'pickup', id: drop.d.id, old: 'ar4', oldAt: '', mag: 10, res: 20 }); await wait(60);
    check('pickup swaps and leaves your old gun', A.last('pickedup')?.w === 'warden' && [...m.s.drops.values()].some((d) => d.w === 'ar4' && d.mag === 10));
    for (const d of m.s.drops.values()) d.t -= 61;
    await wait(700);
    check('old drop stays while someone is within 10 m', m.s.drops.size === 1);
    A.send({ t: 'state', p: [40, 0, 0], yaw: 0, pitch: 0, stance: 0, w: 'warden', ads: 0 }); await wait(700);
    check('old drop despawns when nobody is near', m.s.drops.size === 0);
    m.close();
  }

  // ---- snapshots: deltas after a full one, everything explicit; the host's bots' states in one message
  {
    const m = await match(port++, { bots: true, settings: { players: 6 } });
    const { A, B, pa, pb } = m;
    const bots = [...m.s.players.values()].filter((p) => p.bot);
    m.s.fullNext = true; await wait(120);
    const snaps = () => A.msgs.filter((x) => x.t === 'snap');
    const n0 = snaps().length;
    await wait(250);
    const later = snaps().slice(n0).filter((x) => !x.full);
    const idle = later.at(-1)?.players.find((p) => p.id === pb.id);
    check('idle players cost only their id in a delta snapshot', idle && Object.keys(idle).length === 1, JSON.stringify(idle));
    A.send({ t: 'bstate', s: bots.map((b, i) => ({ bot: b.id, p: [i, 1, 2], yaw: 0.5, pitch: 0, stance: 1, w: 'kv47', pr: 'kv47', ads: 1 })) }); await wait(120);
    check('bstate moves every bot', bots.every((b, i) => b.p[0] === i && b.stance === 1 && b.ads === 1) && bots.length >= 3, `${bots.length} bots`);
    const sb = seen(B, bots[0].id);
    check('merged deltas show the bot as moved', sb.p?.[0] === 0 && sb.s === 1 && sb.a === 1 && sb.n === bots[0].name, JSON.stringify(sb));
    B.send({ t: 'bstate', s: [{ bot: bots[0].id, p: [9, 9, 9] }] }); await wait(80);
    check("only the bots' owner can move them", bots[0].p[0] === 0);
    const C = await m.join('C', false); await wait(150);
    check('a newcomer gets a full snapshot', C.msgs.some((x) => x.t === 'snap' && x.full && x.players.length === m.s.players.size && x.players.every((p) => 'n' in p && 'p' in p)));
    m.close();
  }

  // ---- class swap right after spawning: perks change until the player first fires
  {
    const m = await match(port++);
    const { A, pa } = m;
    A.send({ t: 'perks', perks: ['padding'] }); await wait(60);
    check('class swap after spawning updates server perks', pa.perks.has('padding'));
    A.send({ t: 'shot', w: 'ar4', o: [0, 1, 0], e: [[0, 1, -10]] }); await wait(60);
    A.send({ t: 'perks', perks: ['secondwind'] }); await wait(60);
    check('no perk swap once the player has fired', pa.perks.has('padding') && !pa.perks.has('secondwind'));
    // Specialist: one bonus perk per 2 kills of this life's streak
    const five = ['padding', 'quickload', 'secondwind', 'fleetfoot', 'scavenger'];
    A.send({ t: 'perks', perks: five, sp: 1 }); await wait(60);
    check('specialist perks refused without the streak', pa.perks.size === 1 && pa.perks.has('padding'));
    pa.streak = 4;
    A.send({ t: 'perks', perks: five, sp: 1 }); await wait(60);
    check('specialist: 4 kills allow two bonus perks', pa.perks.size === 5, [...pa.perks].join(','));
    pa.streak = 2;
    A.send({ t: 'perks', perks: five, sp: 1 }); await wait(60);
    check('specialist: 2 kills allow only one', pa.perks.size === 4 && !pa.perks.has('scavenger'), [...pa.perks].join(','));
    m.close();
  }

  // ---- stim tactical: full health, once per life (no Bandolier)
  {
    const m = await match(port++);
    const { A, B, pb } = m;
    m.unprotect();
    A.send({ t: 'hit', target: pb.id, dmg: 60, w: 'ar4' }); await wait(60);
    B.send({ t: 'stim' }); await wait(60);
    check('stim heals to full', pb.hp === 100, `hp ${pb.hp}`);
    A.send({ t: 'hit', target: pb.id, dmg: 60, w: 'ar4' }); await wait(60);
    B.send({ t: 'stim' }); await wait(60);
    check('a second stim in the same life does nothing', pb.hp === 40, `hp ${pb.hp}`);
    m.close();
  }

  // ---- version check: a different build is turned away, unseen by the others
  {
    const m = await match(port++);
    const ws = new WebSocket(`ws://127.0.0.1:${port - 1}`), msgs = [];
    ws.on('message', (d) => msgs.push(JSON.parse(d)));
    let closed = 0; ws.on('close', (code) => { closed = code; });
    await new Promise((r) => ws.on('open', r));
    ws.send(JSON.stringify({ t: 'join', name: 'Old', build: BUILD - 1 })); await wait(150);
    const rej = msgs.find((x) => x.t === 'reject');
    check('a different build is rejected', rej?.reason === 'version' && rej.build === BUILD && closed === 4002 && m.s.players.size === 2 && !msgs.some((x) => x.t === 'welcome'), JSON.stringify(rej));
    check('nobody hears about the rejected player', !m.A.msgs.some((x) => (x.t === 'joined' || x.t === 'leave') && x.name === 'Old'));
    m.close();
  }

  // ---- unlisted streak: needs the kills, then ends the match for the caller's team
  {
    const m = await match(port++);
    const { A, B, pa, pb } = m;
    B.send({ t: 'ks', k: 'moab', team: pb.team }); await wait(60);
    check('moab refused without the streak', !m.s.moab && !A.last('ks'));
    pb.streak = 75;
    B.send({ t: 'ks', k: 'moab', team: pb.team }); await wait(60);
    check('moab relayed once earned', !!m.s.moab && A.last('ks')?.k === 'moab');
    await wait(4700);
    const end = A.last('matchend');
    check('moab ends the match for its team', m.s.phase === 'ended' && end?.winner === pb.team && end?.moab === 1 && !end.play, JSON.stringify(end));
    m.close();
  }

  // ---- best play (final killcam): ranked on the server, announced with `bp`, named in matchend `play`
  {
    const m = await match(port++, { bots: true, settings: { players: 4 } });
    const { A, pa } = m;
    let T = 1000; m.s.now = () => T;                       // fake clock: kill times are exact
    const all = [...m.s.players.values()];
    const ally = all.find((p) => p.bot && p.team === pa.team), foes = all.filter((p) => p.team !== pa.team);
    const kill = async (by, w = 'ar4', head = false, t = T) => {
      T = t;
      const v = foes.find((p) => p !== by && p.team !== by.team) || all.find((p) => p.team !== by.team);
      by.alive = true; v.alive = true; v.hp = 100; v.armor = 0; v.protectedUntil = 0;
      m.s.applyDamage(by, v, 300, head, w);
      await wait(25);
      return A.msgs.filter((x) => x.t === 'kill').at(-1);
    };
    const k1 = await kill(pa, 'ar4', false, 1010);
    check('a first kill is its team\'s best play', JSON.stringify(k1.bp) === JSON.stringify([k1.kn]), JSON.stringify(k1));
    await kill(ally, 'kv47', false, 1020); const k3 = await kill(ally, 'kv47', false, 1021);
    check("a bot's double kill takes over (bots count)", k3.bp?.length === 2 && k3.bp[1] === k3.kn, JSON.stringify(k3));
    const k4 = await kill(pa, 'ar4', true, 1030);
    check('a lone kill after it is not announced', !k4.bp, JSON.stringify(k4));
    const e1 = await kill(foes[0], 'frag', false, 1031);
    check("the other team's best is separate", e1.bp?.length === 1, JSON.stringify(e1));
    await kill(pa, 'ar4', false, 1040); await kill(pa, 'ar4', false, 1043); const k7 = await kill(pa, 'ar4', false, 1046.5);
    check("kills spread over more than 6 s don't make a triple (and a looser double loses)", !k7.bp, JSON.stringify(k7));
    await kill(pa, 'frag', false, 1060); const k9 = await kill(pa, 'frag', false, 1060.1);
    check('a two-kill grenade beats a two-kill gun streak', k9.bp?.length === 2, JSON.stringify(k9));
    const t1 = await kill(pa, 'ar4', false, 1070); await kill(pa, 'ar4', false, 1072); const t3 = await kill(pa, 'ar4', false, 1074);
    check('a triple kill beats any double', JSON.stringify(t3.bp) === JSON.stringify([t1.kn, t1.kn + 1, t3.kn]), JSON.stringify(t3));
    await kill(pa, 'ks_air', false, 1080); await kill(pa, 'ks_air', false, 1080); await kill(pa, 'ks_air', false, 1080); const ks = await kill(pa, 'ks_air', false, 1080);
    check('killstreak kills are never a play', !ks.bp, JSON.stringify(ks));
    const { scorePlay, comparePlays } = require(path.join(root, 'server.js'));
    const nade = scorePlay([{ t: 5, w: 'frag', head: false }]), hs = scorePlay([{ t: 9, w: 'ar4', head: true }]);
    check('with no multi-kill, an explosive kill beats a headshot', comparePlays(nade, hs) > 0);
    check('equal plays: the more recent wins', comparePlays(scorePlay([{ t: 9, w: 'ar4' }]), scorePlay([{ t: 5, w: 'ar4' }])) > 0);
    check('on a draw: the better team\'s play', JSON.stringify(m.s.finalPlay(-1)) === JSON.stringify(t3.bp));
    m.s.bestPlay[1 - pa.team] = null;
    check('a winning team with no kills has no play', m.s.finalPlay(1 - pa.team) === null);
    m.s.scores[pa.team] = 10; m.s.scores[1 - pa.team] = 2; m.s.endMatch(); await wait(60);
    const end = A.last('matchend');
    check('matchend names the winners\' best play', end?.winner === pa.team && JSON.stringify(end.play) === JSON.stringify(t3.bp), JSON.stringify(end));
    m.s.resetMatch();
    check('a new match forgets the plays', m.s.bestPlay.every((p) => p === null) && m.s.killNo === 0);
    m.close();
  }

  // ---- developer console kick
  {
    const m = await match(port++);
    const { A, B, pb } = m;
    B.send({ t: 'devkick', reason: 'developer console' }); await wait(150);
    const lv = A.last('leave');
    check('devkick kicks the player and tells everyone why', !!lv && lv.id === pb.id && lv.kicked === 'developer console' && !m.s.players.has(pb.id), JSON.stringify(lv));
    m.close();
  }

  // ---- zombies (co-op): rounds, spawn orders, claws, revives, overrun
  const zmatch = async (p, zmode) => {
    const s = new GameServer({ port: p });
    await s.start();
    const join = async (name, host, extra = {}) => {
      const ws = new WebSocket(`ws://127.0.0.1:${p}`), msgs = [];
      ws.on('message', (d) => msgs.push(JSON.parse(d)));
      await new Promise((r) => ws.on('open', r));
      ws.send(JSON.stringify({ t: 'join', name, host, bots: false, build: BUILD, ...extra }));
      await wait(80);
      return { ws, msgs, send: (m) => ws.send(JSON.stringify(m)), last: (t) => [...msgs].reverse().find((m) => m.t === t) };
    };
    const A = await join('A', true, { settings: { mode: 'zombies', zmode, map: 'kiln' } }), B = await join('B', false);
    s.phase = 'playing'; s.startIn = 0;
    A.send({ t: 'respawn', p: [0, 0, 0] }); B.send({ t: 'respawn', p: [2, 0, 0] });
    await wait(80);
    const humans = [...s.players.values()].filter((q) => !q.bot);
    for (const h of humans) h.protectedUntil = 0;
    const pool = () => [...s.players.values()].filter((q) => q.zombie);
    return { s, A, B, pa: humans[0], pb: humans[1], pool, close: () => { A.ws.close(); B.ws.close(); s.stop(); } };
  };
  {
    const m = await zmatch(port++, 'rounds');
    const { s, A, B, pa, pb, pool } = m;
    const w = A.last('welcome');
    check('zombies: mode reaches the welcome', w.mode === 'zombies' && w.zmode === 'rounds' && w.teamNames[1] === 'Zombies', JSON.stringify({ mode: w.mode, zmode: w.zmode }));
    check('zombies: every human is a survivor (team 0)', pa.team === 0 && pb.team === 0);
    check('zombies: a zombie pool on team 1 that the host drives', pool().length === 16 && pool().every((z) => z.team === 1 && z.owner === pa.id) && seen(A, pool()[0].id).b === 2, `pool ${pool().length}`);
    B.send({ t: 'switchteam' }); await wait(60);
    check('zombies: no team switching', pb.team === 0 && pb.alive);
    s.z.t = 0.01; await wait(150);
    check('zombies: round 1 starts after the wait', s.z.state === 'wave' && s.z.round === 1 && A.last('zround')?.r === 1 && s.z.total === roundSizeOf(1));
    s.z.cd = 0; await wait(80);
    const order = A.msgs.find((q) => q.t === 'bot_zspawn');
    check('zombies: the host is told to bring one in, with its health', !!order && order.hp === 100, JSON.stringify(order));
    s.z.cd = 999;                                              // no more orders while we check
    const idle = pool().find((z) => !z.zPending && !z.alive);
    A.send({ t: 'respawn', bot: idle.id, p: [20, 0, 0] }); await wait(60);
    check('zombies: a zombie that was not ordered cannot spawn', !idle.alive);
    const zb = s.players.get(order.bot);
    A.send({ t: 'respawn', bot: zb.id, p: [20, 0, 0] }); await wait(60);
    check('zombies: an ordered zombie spawns with the ordered health', zb.alive && zb.hp === 100 && s.z.spawned === 1 && zb.protectedUntil === 0);
    A.send({ t: 'hit', bot: zb.id, target: pb.id, dmg: 30, w: 'claw' }); await wait(60);
    check('zombies: a claw hits a survivor', pb.hp === 70, `hp ${pb.hp}`);
    A.send({ t: 'hit', bot: zb.id, target: pb.id, dmg: 90, w: 'claw' }); A.send({ t: 'hit', bot: zb.id, target: pb.id, dmg: 30, w: 'ar4' }); await wait(60);
    check('zombies: oversized claws and zombie gunfire are ignored', pb.hp === 70, `hp ${pb.hp}`);
    s.scoreLimit = 1;
    A.send({ t: 'hit', target: zb.id, dmg: 150, w: 'ar4' }); await wait(60);
    check('zombies: killing one counts, and there is no score limit', !zb.alive && s.z.killed === 1 && s.scores[0] === 1 && s.phase === 'playing');
    const z2 = pool().find((z) => !z.alive); z2.zPending = { at: s.now(), hp: 100, spd: 0 };
    A.send({ t: 'respawn', bot: z2.id, p: [20, 0, 0] }); await wait(60);
    pb.protectedUntil = 0;
    A.send({ t: 'hit', bot: z2.id, target: pb.id, dmg: 50, w: 'claw' }); A.send({ t: 'hit', bot: z2.id, target: pb.id, dmg: 50, w: 'claw' }); await wait(60);
    B.send({ t: 'respawn', p: [2, 0, 0] }); await wait(60);
    check('zombies (rounds): a downed survivor stays down during the round', !pb.alive && pb.reviveAt === Infinity && s.phase === 'playing');
    A.send({ t: 'hit', bot: z2.id, target: z2.id, dmg: 500, w: 'fall' }); await wait(60);
    check('zombies: a zombie that falls or gets stuck comes in again', s.z.spawned === 1 && s.z.killed === 1, `spawned ${s.z.spawned}`);
    s.z.spawned = s.z.total; await wait(100);
    check('zombies: a cleared round gives a break', s.z.state === 'break' && A.last('zround')?.state === 'break');
    check('zombies: the downed come back at the end of the round', !!B.last('zrevive') && pb.reviveAt === 0);
    B.send({ t: 'respawn', p: [2, 0, 0] }); await wait(60);
    check('zombies: ...and can respawn', pb.alive);
    s.z.t = 0.01; await wait(120);
    check('zombies: the next round is bigger', s.z.round === 2 && s.z.total > roundSizeOf(1));
    for (const h of [pa, pb]) h.protectedUntil = 0;
    const z3 = pool().find((z) => !z.alive); z3.zPending = { at: s.now(), hp: 100, spd: 0 };
    A.send({ t: 'respawn', bot: z3.id, p: [20, 0, 0] }); await wait(60);
    for (let i = 0; i < 4; i++) { A.send({ t: 'hit', bot: z3.id, target: pa.id, dmg: 50, w: 'claw' }); A.send({ t: 'hit', bot: z3.id, target: pb.id, dmg: 50, w: 'claw' }); }
    await wait(120);
    const end = A.last('matchend');
    check('zombies: everyone down at once ends the match (overrun)', s.phase === 'ended' && end?.winner === 1 && end.z?.r === 2 && end.z.k === 1 && !end.play, JSON.stringify(end));
    m.close();
  }
  function roundSizeOf(r) { return require(path.join(root, 'server.js')).roundSize(r, 2); }
  {
    const m = await zmatch(port++, 'endless');
    const { s, A, B, pa, pb, pool } = m;
    s.z.t = 0.01; await wait(150);
    check('zombies (endless): the stream starts and orders zombies', s.z.state === 'endless' && A.msgs.some((q) => q.t === 'bot_zspawn'));
    s.z.cd = 999;
    const zb = pool().find((z) => !z.alive); zb.zPending = { at: s.now(), hp: 100, spd: 0 };
    A.send({ t: 'respawn', bot: zb.id, p: [20, 0, 0] }); await wait(60);
    A.send({ t: 'hit', bot: zb.id, target: pb.id, dmg: 50, w: 'claw' }); A.send({ t: 'hit', bot: zb.id, target: pb.id, dmg: 50, w: 'claw' }); await wait(60);
    B.send({ t: 'respawn', p: [2, 0, 0] }); await wait(60);
    check('zombies (endless): a downed survivor waits out the timer', !pb.alive && pb.reviveAt > s.now() + 15 && s.phase === 'playing');
    pb.reviveAt = s.now() - 0.01; await wait(100);
    B.send({ t: 'respawn', p: [2, 0, 0] }); await wait(60);
    check('zombies (endless): ...then comes back', !!B.last('zrevive') && pb.alive);
    s.z.resupply = 0.01; await wait(100);
    check('zombies (endless): resupplies come round', A.last('zround')?.state === 'resupply');
    for (const h of [pa, pb]) h.protectedUntil = 0;
    for (let i = 0; i < 4; i++) { A.send({ t: 'hit', bot: zb.id, target: pa.id, dmg: 50, w: 'claw' }); A.send({ t: 'hit', bot: zb.id, target: pb.id, dmg: 50, w: 'claw' }); }
    await wait(120);
    check('zombies (endless): everyone down at once ends it, with the time survived', s.phase === 'ended' && A.last('matchend')?.z?.m === 'endless' && A.last('matchend').z.e >= 0);
    m.close();
  }

  {
    // points economy: start, per hit, kill bonus, buying, and no killstreaks
    const m = await zmatch(port++, 'rounds');
    const { s, A, B, pa, pb, pool } = m;
    check('zombies: survivors start with 500 points', pa.score === 500 && pb.score === 500, `${pa.score} ${pb.score}`);
    s.z.t = 0.01; await wait(120); s.z.cd = 999;
    const zb = pool().find((z) => !z.alive); zb.zPending = { at: s.now(), hp: 100, spd: 0 };
    A.send({ t: 'respawn', bot: zb.id, p: [20, 0, 0] }); await wait(60);
    A.send({ t: 'hit', target: zb.id, dmg: 30, w: 'ar4' }); A.send({ t: 'hit', target: zb.id, dmg: 30, w: 'ar4' }); await wait(60);
    check('zombies: 10 points per hit', pa.score === 520, `score ${pa.score}`);
    A.send({ t: 'hit', target: zb.id, dmg: 60, w: 'ar4', head: true }); await wait(60);
    check('zombies: a headshot kill adds 100 on top', pa.score === 630 && !zb.alive, `score ${pa.score}`);
    A.send({ t: 'zbuy', kind: 'wall', w: 'kv47', cost: 600, id: 1 }); await wait(60);
    check('zombies: buying spends points', pa.score === 30 && A.last('zbuy')?.ok === 1 && A.last('zbuy').w === 'kv47', JSON.stringify(A.last('zbuy')));
    B.send({ t: 'zbuy', kind: 'box', w: 'm7', cost: 950, id: 2 }); await wait(60);
    check('zombies: too few points: refused', pb.score === 500 && B.last('zbuy')?.ok === 0);
    A.send({ t: 'ks', k: 'mortar' }); await wait(60);
    check('zombies: killstreaks are not relayed', !B.msgs.some((q) => q.t === 'ks'));
    check('zombies: speed kinds include tactical sprinters later on', Array.from({ length: 400 }, () => require(path.join(root, 'server.js')).zSpeed(12)).includes(3)
      && !Array.from({ length: 400 }, () => require(path.join(root, 'server.js')).zSpeed(1)).some((k) => k >= 2));
    m.close();
  }

  {
    // text chat: relayed with the sender's id / name / team, cleaned, clamped, team-only, never from bots, rate-limited
    const m = await match(port++, { bots: true });
    const { s, A, B, pa, pb } = m;
    const C = await m.join('C', false), pc = [...s.players.values()].find((p) => p.name === 'C');
    pc.team = pa.team; pb.team = 1 - pa.team;
    const ch = (c) => c.msgs.filter((x) => x.t === 'chat');
    const ctl = String.fromCharCode(7), rlo = String.fromCharCode(0x202e);
    A.send({ t: 'chat', text: `  hello${ctl}  <b>there</b>${rlo}\n ` }); await wait(60);
    const got = B.last('chat');
    check('chat: relayed to everyone (sender too) with id, name and team', !!got && got.id === pa.id && got.name === 'A' && got.tm === pa.team && got.team === 0 && A.last('chat')?.text === got.text && C.last('chat')?.text === got.text, JSON.stringify(got));
    check('chat: control / bidi characters stripped, spaces tidied (HTML is escaped by the client)', got?.text === 'hello <b>there</b>', JSON.stringify(got?.text));
    A.send({ t: 'chat', text: 'x'.repeat(500) }); await wait(60);
    check('chat: clamped to 120 characters', B.last('chat')?.text === 'x'.repeat(120), `${B.last('chat')?.text.length}`);
    A.send({ t: 'chat', text: 'team only', team: 1 }); await wait(60);
    check('chat: team chat reaches only the team', C.last('chat')?.text === 'team only' && C.last('chat').team === 1 && A.last('chat')?.text === 'team only' && B.last('chat')?.text !== 'team only');
    const bot = [...s.players.values()].find((p) => p.bot && p.owner === pa.id);
    const nb = ch(B).length;
    A.send({ t: 'chat', text: 'beep', bot: bot?.id }); A.send({ t: 'chat', text: `  ${ctl} ` }); await wait(60);
    check('chat: bots never chat, empty messages dropped', !!bot && ch(B).length === nb, `${ch(B).length - nb} relayed`);
    for (let i = 0; i < 7; i++) B.send({ t: 'chat', text: 'spam ' + i });
    await wait(80);
    const spam = ch(A).filter((x) => x.text.startsWith('spam '));
    check('chat: rate limit lets a burst of 4 through, then says wait', spam.length === 4 && !!B.last('chatlimit') && B.last('chatlimit').wait > 0, `${spam.length} relayed, ${JSON.stringify(B.last('chatlimit'))}`);
    await wait(1600);
    B.send({ t: 'chat', text: 'later' }); await wait(60);
    check('chat: allowed again after a pause', A.last('chat')?.text === 'later');
    m.close();
  }

  console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
  process.exit(failed ? 1 : 0);
})();
