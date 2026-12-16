// Map fairness check: run in the browser preview (it needs the DOM for textures), after editing a map.
//
//   preview_start {name: "renderer-static"}, navigate to http://localhost:8123/renderer/index.html, then javascript_tool:
//     const m = await import('/tools/map-check.browser.js?v=' + Date.now());
//     await m.checkMap('kiln')           // any key of MAPS in renderer/src/maps.js
//
// Reports: build/nav time, spawns per team (+ shared), spawns not reachable on foot, how much of the map can see each
// spawn point, sightline lengths (average / longest / share over 40 m), and whether every bot lane is walkable for
// both teams. Map modules are imported fresh (cache-busted) so edits show without a reload.
export async function checkMap(id, { samples = 8000 } = {}) {
  const v = Date.now();
  const THREE = await import('/renderer/src/three.js');
  const { World } = await import('/renderer/src/world.js');
  // import the map's own file fresh (map_<id>.js) so edits show; modules it imports (map_kit.js, terrain.js) stay
  // cached, so reload the page after editing those
  let build = null;
  try { const mod = await import(`/renderer/src/map_${id}.js?v=${v}`); build = Object.entries(mod).find(([k, f]) => k.startsWith('build') && typeof f === 'function')?.[1]; } catch (_) {}
  if (!build) build = (await import(`/renderer/src/maps.js?v=${v}`)).MAPS[id];
  const { NavGrid } = await import(`/renderer/src/bots.js?v=${v}`);
  const P = (x, y, z) => new THREE.Vector3(x, y, z);
  const w = new World(new THREE.Scene());
  let t = performance.now();
  const meta = build(w);
  const buildMs = Math.round(performance.now() - t);
  t = performance.now();
  const nav = new NavGrid(w);
  const navMs = Math.round(performance.now() - t);
  const reach = nav.flood([...w.spawns[0], ...w.spawns[1]].map((s) => nav.nodeAt(s.p)));
  const nodes = [];
  for (let n = 0; n < nav.count; n += 2) if (reach[n]) nodes.push(nav.center(n));
  const out = { map: meta.name, buildMs, navMs, boxes: w.boxes.length };
  const shared = w.spawns.any.filter((s) => !w.spawns[0].includes(s) && !w.spawns[1].includes(s));
  out.spawns = { team0: w.spawns[0].length, team1: w.spawns[1].length, shared: shared.length };
  out.unreachableSpawns = w.spawns.any.filter((s) => { const n = nav.nodeAt(s.p); return n < 0 || !reach[n]; }).map((s) => s.p.toArray().map((x) => x.toFixed(1)).join(','));
  // how much of the (reachable, > 6 m away) map can see each spawn point
  out.spawnSeenFromPct = w.spawns.any.map((s) => {
    const tgt = s.p.clone().add(P(0, 1.0, 0)); let n = 0, seen = 0;
    for (const c of nodes) { if (c.distanceTo(s.p) < 6) continue; n++; if (w.lineOfSight(c.clone().add(P(0, 1.6, 0)), tgt)) seen++; }
    const team = w.spawns[0].includes(s) ? 't0' : w.spawns[1].includes(s) ? 't1' : 'shared';
    return `${team} ${s.p.x.toFixed(0)},${s.p.z.toFixed(0)}: ${(seen / n * 100).toFixed(0)}%`;
  });
  // can any team-0 spawn see a team-1 spawn (eye to chest)? should be 0
  let cross = 0;
  for (const a of w.spawns[0]) for (const b of w.spawns[1]) if (w.lineOfSight(a.p.clone().add(P(0, 1.6, 0)), b.p.clone().add(P(0, 1.0, 0)))) cross++;
  out.enemySpawnPairsInSight = cross;
  out.worstSpawnSeenPct = Math.max(...out.spawnSeenFromPct.map((s) => parseFloat(s.split(': ')[1])));
  // sightlines between random standing spots
  let pairs = 0, sum = 0, over40 = 0, longest = [0, ''];
  for (let i = 0; i < samples; i++) {
    const a = nodes[Math.floor(Math.random() * nodes.length)], b = nodes[Math.floor(Math.random() * nodes.length)];
    if (!w.lineOfSight(a.clone().add(P(0, 1.6, 0)), b.clone().add(P(0, 1.6, 0)))) continue;
    const d = a.distanceTo(b); pairs++; sum += d; if (d > 40) over40++;
    if (d > longest[0]) longest = [d, `${a.x.toFixed(0)},${a.z.toFixed(0)} -> ${b.x.toFixed(0)},${b.z.toFixed(0)}`];
  }
  out.sightlines = { avgVisible: +(sum / Math.max(1, pairs)).toFixed(1), longest: `${longest[0].toFixed(1)} m ${longest[1]}`, over40mPctOfPairs: +(over40 / samples * 100).toFixed(2) };
  // bot lanes, both teams (team 1 uses the map's symmetry)
  out.lanes = {};
  for (const lane of meta.lanes || []) for (const team of [0, 1]) {
    const m = team ? -1 : 1, mz = meta.symmetry === 'rotate' ? m : 1;
    let prev = w.spawns[team][0]?.p, fail = null, len = 0;
    for (const [x, z, y = 0] of lane.pts) {
      const p = P(x * m, y, z * mz), n = nav.nodeAt(p); if (n >= 0) p.y = nav.y[n];
      const path = prev && nav.path(prev, p);
      if (!path) { fail = `${x},${z}`; break; }
      let q0 = prev; for (const q of path) { const qq = q.isVector3 ? q : nav.center(q); len += Math.hypot(qq.x - q0.x, qq.z - q0.z); q0 = qq; }
      prev = p;
    }
    out.lanes[`${lane.name} t${team}`] = fail ? `BLOCKED at ${fail}` : `${Math.round(len)} m`;
  }
  return out;
}
