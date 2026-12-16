// Network load benchmark: a host with bots plus one more player, both sending state like the game does (20 Hz, the
// host also for each of its bots), for a few seconds. Prints what each client sends / receives per second.
//
//   node tools/net-bench.js [players=12] [seconds=3]
const path = require('path');
const root = path.join(__dirname, '..');
const { GameServer, BUILD } = require(path.join(root, 'server.js'));
const WebSocket = require(path.join(root, 'node_modules', 'ws'));

const PLAYERS = +process.argv[2] || 12, SECS = +process.argv[3] || 3, PORT = 28290;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const s = new GameServer({ port: PORT });
  await s.start();
  const stats = {};
  const join = async (name, extra) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
    const st = stats[name] = { inB: 0, inN: 0, outB: 0, outN: 0, types: {} };
    ws.on('message', (d) => {
      st.inB += d.length; st.inN++;
      try { const t = JSON.parse(d).t; st.types[t] = (st.types[t] || 0) + d.length; } catch (_) { /* binary */ }
    });
    await new Promise((r) => ws.on('open', r));
    const send = (m) => { const str = JSON.stringify(m); st.outB += str.length; st.outN++; ws.send(str); };
    send({ t: 'join', name, build: BUILD, ...extra });
    await wait(100);
    return { ws, send, st };
  };
  const host = await join('Host', { host: true, bots: true, settings: { players: PLAYERS } });
  const other = await join('Other', {});
  s.phase = 'playing'; s.startIn = 0;
  const bots = [...s.players.values()].filter((p) => p.bot);
  host.send({ t: 'respawn', p: [0, 0, 0] }); other.send({ t: 'respawn', p: [5, 0, 0] });
  for (const b of bots) host.send({ t: 'respawn', bot: b.id, p: [b.id, 0, 0] });
  await wait(100);
  for (const st of Object.values(stats)) Object.assign(st, { inB: 0, inN: 0, outB: 0, outN: 0, types: {} });
  let t = 0;
  const state = (i, extra = {}) => ({ t: 'state', p: [+(Math.sin(t + i) * 20).toFixed(2), 0.5, +(Math.cos(t + i) * 20).toFixed(2)], yaw: +(t % 6).toFixed(2), pitch: 0.05, stance: 0, w: 'kv47', pr: 'kv47', at: '1.2.0', ads: 0, sprint: 1, ...extra });
  const send = (c, m) => { const str = JSON.stringify(m); c.st.outB += str.length; c.st.outN++; c.ws.send(str); };
  const iv = setInterval(() => {
    t += 0.05;
    send(host, state(0)); send(other, state(1));
    // the host's bots, all in one message (half of them standing still: the server only sends what changed)
    send(host, { t: 'bstate', s: bots.map((b) => ({ bot: b.id, ...state(b.id), ...(b.id % 2 ? { p: [b.id, 0.5, 0], yaw: 1 } : {}) })) });
  }, 50);
  await wait(SECS * 1000);
  clearInterval(iv);
  const per = (v) => Math.round(v / SECS);
  console.log(`${PLAYERS} players (${bots.length} bots), ${SECS} s`);
  for (const [name, st] of Object.entries(stats)) {
    console.log(`  ${name.padEnd(6)} in ${(per(st.inB) / 1024).toFixed(1)} KB/s (${per(st.inN)} msgs/s)  out ${(per(st.outB) / 1024).toFixed(1)} KB/s (${per(st.outN)} msgs/s)`);
    const top = Object.entries(st.types).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${(per(v) / 1024).toFixed(1)}`).join(', ');
    console.log(`         in by type (KB/s): ${top}`);
  }
  host.ws.close(); other.ws.close(); s.stop();
  process.exit(0);
})();
