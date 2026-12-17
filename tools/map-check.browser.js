// Map fairness check: run in the browser preview (it needs the DOM for textures), after editing a map.
//
//   preview_start {name: "renderer-static"}, navigate to http://localhost:8123/renderer/index.html, then javascript_tool:
//     const m = await import('/tools/map-check.browser.js?v=' + Date.now());
//     await m.checkMap('kiln')           // any key of MAPS in renderer/src/maps.js
//
// Reports: build/nav time, spawns per team (+ shared), spawns not reachable on foot, how much of the map can see each
// spawn point, sightline lengths (average / longest / share over 40 m), and whether every bot lane is walkable for
// both teams. Map modules are imported fresh (cache-busted) so edits show without a reload.
// Asymmetric maps (meta.poi set) also get a per-team `balance` section (see balance() below); sightlineHeat(id) shows
// where the long sightlines run.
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
  // bot lanes, both teams (team 1 uses the map's symmetry; a lane with `team` is only that team's)
  out.lanes = {};
  for (const lane of meta.lanes || []) for (const team of [0, 1]) {
    if (lane.team !== undefined && lane.team !== team) continue;          // a lane only one team takes (world coordinates)
    const m = team && lane.team === undefined ? -1 : 1, mz = meta.symmetry === 'rotate' ? m : 1;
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
  if (meta.poi) out.balance = balance(w, nav, nodes, meta.poi, P);
  return out;
}

// Asymmetric maps (meta.poi: [{name, x, z}] = the places the teams fight over, e.g. crossings): per team, so the two
// sides can be compared where they can't be identical.
//   spawnAvgSeenPct   each team's spawns: average share of the map that can see them
//   walk              metres on foot from each team's own spawns (average) to each point
//   watch             share of each team's ground within 40 m of a point that can see it (eye to chest): who covers it
//   highGround        of the sightlines between the two halves, the share where that team's end is 1 m+ higher
//   frontOpen         share of random pairs of spots in each team's half within 35 m of a point that see each other
//                     (how open its side of the fight is)
// A node belongs to the half of the team whose nearest own spawn is closer.
function balance(w, nav, nodes, poi, P) {
  const own = (t) => w.spawns[t];
  const near = (p, t) => Math.min(...own(t).map((s) => Math.hypot(s.p.x - p.x, s.p.z - p.z)));
  const half = [[], []];
  for (const c of nodes) half[near(c, 0) <= near(c, 1) ? 0 : 1].push(c);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const eye = (c) => c.clone().add(P(0, 1.6, 0)), chest = (c) => c.clone().add(P(0, 1.0, 0));
  const pathLen = (a, b) => {
    const path = nav.path(a, b); if (!path) return Infinity;
    let len = 0, q0 = a; for (const q of path) { const qq = q.isVector3 ? q : nav.center(q); len += Math.hypot(qq.x - q0.x, qq.z - q0.z); q0 = qq; }
    return len;
  };
  const out = { halfNodes: [half[0].length, half[1].length], spawnAvgSeenPct: [], walk: {}, watch: {} };
  for (const t of [0, 1]) {
    let sum = 0;
    for (const s of own(t)) { let n = 0, seen = 0; for (let i = 0; i < 1500; i++) { const c = pick(nodes); if (c.distanceTo(s.p) < 6) continue; n++; if (w.lineOfSight(eye(c), chest(s.p))) seen++; } sum += seen / n; }
    out.spawnAvgSeenPct.push(+(sum / own(t).length * 100).toFixed(1));
  }
  for (const q of poi) {
    const n = nav.nodeAt(P(q.x, q.y ?? 0, q.z)), p = n >= 0 ? nav.center(n) : P(q.x, 0, q.z);
    out.walk[q.name] = [0, 1].map((t) => Math.round(own(t).reduce((a, s) => a + pathLen(s.p, p), 0) / own(t).length));
    out.watch[q.name] = [0, 1].map((t) => {
      const near40 = half[t].filter((c) => c.distanceTo(p) < 40 && c.distanceTo(p) > 4);
      if (!near40.length) return 0;
      let seen = 0; for (const c of near40) if (w.lineOfSight(eye(c), chest(p))) seen++;
      return +(seen / near40.length * 100).toFixed(0);
    });
  }
  let vis = 0, hi0 = 0, hi1 = 0;
  for (let i = 0; i < 6000; i++) {
    const a = pick(half[0]), b = pick(half[1]);
    if (!w.lineOfSight(eye(a), eye(b))) continue;
    vis++; if (a.y - b.y >= 1) hi0++; else if (b.y - a.y >= 1) hi1++;
  }
  out.crossVisiblePct = +(vis / 60).toFixed(1);
  out.highGround = [+(hi0 / Math.max(1, vis) * 100).toFixed(0), +(hi1 / Math.max(1, vis) * 100).toFixed(0)];
  const front = [0, 1].map((t) => half[t].filter((c) => poi.some((q) => Math.hypot(c.x - q.x, c.z - q.z) < 35)));
  out.frontOpen = [0, 1].map((t) => { let v = 0; for (let i = 0; i < 3000; i++) if (w.lineOfSight(eye(pick(front[t])), eye(pick(front[t])))) v++; return +(v / 30).toFixed(1); });
  return out;
}

// Where the long sightlines run: a top-down text map (north up, cell = `cell` m) of how many clear lines over `min` m
// between random standing spots pass over each cell (' ' none, then . - + # up to the busiest). Put cover in the #s.
//   (await import('/tools/map-check.browser.js?v=' + Date.now())).sightlineHeat('crossing')
export async function sightlineHeat(id, { min = 40, cell = 6, samples = 30000 } = {}) {
  const v = Date.now();
  const THREE = await import('/renderer/src/three.js');
  const { World } = await import('/renderer/src/world.js');
  let build = null;
  try { const mod = await import(`/renderer/src/map_${id}.js?v=${v}`); build = Object.entries(mod).find(([k, f]) => k.startsWith('build') && typeof f === 'function')?.[1]; } catch (_) {}
  if (!build) build = (await import(`/renderer/src/maps.js?v=${v}`)).MAPS[id];
  const { NavGrid } = await import(`/renderer/src/bots.js?v=${v}`);
  const w = new World(new THREE.Scene());
  build(w);
  const nav = new NavGrid(w), B = w.bounds;
  const reach = nav.flood([...w.spawns[0], ...w.spawns[1]].map((s) => nav.nodeAt(s.p)));
  const nodes = [];
  for (let n = 0; n < nav.count; n += 2) if (reach[n]) nodes.push(nav.center(n));
  const up = new THREE.Vector3(0, 1.6, 0), nx = Math.ceil((B.maxX - B.minX) / cell), nz = Math.ceil((B.maxZ - B.minZ) / cell);
  const heat = new Array(nx * nz).fill(0);
  for (let i = 0; i < samples; i++) {
    const a = nodes[Math.floor(Math.random() * nodes.length)], b = nodes[Math.floor(Math.random() * nodes.length)];
    if (a.distanceTo(b) < min || !w.lineOfSight(a.clone().add(up), b.clone().add(up))) continue;
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const ci = Math.floor((a.x + (b.x - a.x) * t - B.minX) / cell), cj = Math.floor((a.z + (b.z - a.z) * t - B.minZ) / cell);
      if (ci >= 0 && cj >= 0 && ci < nx && cj < nz) heat[cj * nx + ci]++;
    }
  }
  const mx = Math.max(1, ...heat);
  let s = '';
  for (let j = nz - 1; j >= 0; j--) {
    s += String(Math.round(B.minZ + j * cell)).padStart(5) + ' ';
    for (let i = 0; i < nx; i++) { const q = heat[j * nx + i] / mx; s += q > 0.75 ? '#' : q > 0.5 ? '+' : q > 0.25 ? '-' : q > 0.08 ? '.' : ' '; }
    s += '\n';
  }
  return s + `  z\\x ${B.minX} .. ${B.maxX}, ${cell} m a character`;
}
