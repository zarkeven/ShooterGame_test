// Bot movement check: run in the browser preview, after changing a map, the terrain, bots.js navigation or the player
// controller. Bots walk random nav paths with the same steering and the same Player controller as bots.js (no combat),
// and every time one pushes into something for a while without getting anywhere it is logged.
//
//   preview_start {name: "renderer-static"}, navigate to http://localhost:8123/renderer/index.html, then javascript_tool:
//     const S = await import('/tools/bot-stuck.browser.js?v=' + Date.now());
//     await S.check('kestrel')                     // any key of MAPS; {trips, seconds} to change the effort
//     await S.checkAll()                           // every map, one line each
//     (await S.check('offices', { trace: true })).traces   // each stall: the last 4 s of positions and the path left
//
// Reports trips that arrived, trips that stalled (no headway toward the waypoint for 2.5 s: a bot gives up and
// re-plans there), stall spots (rounded) with what the next waypoint asked for (dy = waypoint height - feet, walk /
// climb / drop), seconds spent stuck (no headway for 0.8 s, when a bot starts jumping and side-stepping), and `failed`:
// where each trip that never arrived ended up.
export async function check(id, { trips = 120, seconds = 40, seed = 1, bots = '/renderer/src/bots.js', trace = false } = {}) {
  const v = Date.now();
  const THREE = await import('/renderer/src/three.js');
  const { World } = await import('/renderer/src/world.js');
  const { MAPS } = await import('/renderer/src/maps.js');
  const { NavGrid, dropping = () => false, reached = (wp, pl) => Math.hypot(wp.x - pl.pos.x, wp.z - pl.pos.z) < 0.7 && Math.abs(wp.y - pl.pos.y) < 1.0 } = await import(`${bots}?v=${v}`);   // bots: another copy of bots.js, to compare
  const { Player } = await import(`/renderer/src/player.js?v=${v}`);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const w = new World(new THREE.Scene());
  w.killY ??= -50;
  MAPS[id](w);
  const nav = new NavGrid(w);
  const dt = 1 / 60, up = new THREE.Vector3(0, 1, 0);
  const out = { map: id, trips, arrived: 0, stalled: 0, pushSeconds: 0, stalls: new Map(), kinds: { walk: 0, climb: 0, drop: 0 } };
  for (let trip = 0; trip < trips; trip++) {
    const a = nav.reachList[Math.floor(rnd() * nav.reachList.length)], b = nav.reachList[Math.floor(rnd() * nav.reachList.length)];
    const start = nav.center(a), goal = nav.center(b);
    let path = nav.path(start, goal);
    if (!path || !path.length) continue;
    const pl = new Player();
    pl.spawn(start.clone().add(new THREE.Vector3(0, 0.05, 0)), 0);
    let stuckT = 0, side = 1, done = false, stalledHere = false, progWp = null, progD = 0, replanT = 3 + rnd() * 3;
    const tr = [];   // trace: [x, y, z, events] every 0.25 s
    for (let f = 0; f < seconds / dt && !done; f++) {
      // like a bot: re-plan every 3-6 s
      if ((replanT -= dt) <= 0) { path = nav.path(pl.pos, goal) || []; replanT = 3 + rnd() * 3; }
      while (path.length && reached(path[0], pl)) {
        if (trace) tr.push(['reached', r2(path[0].x), r2(path[0].y), r2(path[0].z), path[0].climb ? 'C' : path[0].drop ? 'D' : 'W', 'at', r2(pl.pos.x), r2(pl.pos.y), r2(pl.pos.z)]);
        path.shift();
      }
      if (!path.length) { done = true; break; }
      const wp = path[0], flat = Math.hypot(wp.x - pl.pos.x, wp.z - pl.pos.z);
      const moveDir = new THREE.Vector3(wp.x - pl.pos.x, 0, wp.z - pl.pos.z).normalize();
      const input = { fwd: 1, right: 0, sprint: path.length > 2, sprintTapped: false, jump: false, jumpPressed: false, crouchPressed: false, crouchHeld: false, pronePressed: false };
      if (wp.climb && wp.y - pl.pos.y > 0.5 && flat < 1.6) { input.jumpPressed = pl.onGround; input.sprint = false; }
      if (wp.crouch || (path[1]?.crouch && flat < 1.2)) { input.sprint = false; input.crouchHeld = true; if (pl.stance === 'stand') input.crouchPressed = true; }
      const d = flat + Math.abs(wp.y - pl.pos.y);
      if (wp !== progWp || d < progD - 0.3) { progWp = wp; progD = d; stuckT = 0; } else stuckT += dt;
      if (stuckT > 0.8) {
        out.pushSeconds += dt;
        input.jumpPressed = wp.y - pl.pos.y > 0.3 && rnd() < 0.2;
        if (rnd() < 0.02) side = -side;
        moveDir.applyAxisAngle(up, side * 0.9);
      }
      if (stuckT > 2.5) {
        if (!stalledHere) {
          out.stalled++; stalledHere = true;
          const kind = wp.climb ? 'climb' : wp.drop ? 'drop' : 'walk';
          out.kinds[kind]++;
          const key = `${Math.round(pl.pos.x)},${Math.round(pl.pos.z)} ${kind} dy ${(wp.y - pl.pos.y).toFixed(2)}`;
          out.stalls.set(key, (out.stalls.get(key) || 0) + 1);
          if (trace) (out.traces ||= []).push({ key, start: start.toArray().map(r2), goal: goal.toArray().map(r2), last: tr.slice(-16), path: path.slice(0, 4).map((p) => [r2(p.x), r2(p.y), r2(p.z), p.climb ? 'C' : p.drop ? 'D' : 'W']) });
        }
        // like a bot: give up on this path and re-plan to the same goal from here
        path = nav.path(pl.pos, goal) || []; stuckT = 0; progWp = null;
      }
      pl.yaw = Math.atan2(-moveDir.x, -moveDir.z);
      const fw = pl.forward(), r = new THREE.Vector3(-fw.z, 0, fw.x);
      input.fwd = moveDir.dot(fw); input.right = moveDir.dot(r);
      if (dropping(pl)) { input.fwd = 0; input.right = 0; input.sprint = false; }
      pl.update(dt, input, { world: w, moveMult: 1, canSprint: true, toggleCrouch: false });
      if (trace && f % 15 === 0) tr.push([r2(pl.pos.x), r2(pl.pos.y), r2(pl.pos.z), pl.events.join(' ')]);
      if (pl.pos.y < w.killY) break;
    }
    if (done) out.arrived++;
    else if (path.length) {
      // never got there: where it ended up and what the waypoint it was on asked for
      const wp = path[0], kind = wp.climb ? 'climb' : wp.drop ? 'drop' : 'walk';
      const key = `${Math.round(pl.pos.x)},${Math.round(pl.pos.y * 10) / 10},${Math.round(pl.pos.z)} -> wp ${kind} dy ${(wp.y - pl.pos.y).toFixed(2)} at ${Math.hypot(wp.x - pl.pos.x, wp.z - pl.pos.z).toFixed(1)} m`;
      (out.failed ||= []).push(key);
    }
  }
  out.pushSeconds = +out.pushSeconds.toFixed(1);
  out.stalls = [...out.stalls].sort((p, q) => q[1] - p[1]).slice(0, 12).map(([k, n]) => `${k} ×${n}`);
  return out;
}

const r2 = (v) => Math.round(v * 100) / 100;

export async function checkAll(opts = {}) {
  const { MAPS } = await import('/renderer/src/maps.js');
  const lines = [];
  for (const id of Object.keys(MAPS)) {
    if (id === 'range') continue;
    const r = await check(id, opts);
    lines.push(`${id}: arrived ${r.arrived}/${r.trips}, stalled ${r.stalled} (walk ${r.kinds.walk}, climb ${r.kinds.climb}, drop ${r.kinds.drop}), pushing ${r.pushSeconds} s`);
  }
  return lines;
}
