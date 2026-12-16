// Collision fingerprint of every map: run in the browser preview before and after a visual-only change (building
// models, textures) to prove that cover, sightlines and spawns are byte-for-byte the same.
//
//   const C = await import('/tools/collision-hash.browser.js?v=' + Date.now());
//   await C.hashAll()          // { kiln: {boxes, spawns, hash}, ... }
//
// The hash covers every collision box (min, max, surface, glass) in build order and every spawn point.
export async function hashMap(id) {
  const THREE = await import('/renderer/src/three.js');
  const { World } = await import('/renderer/src/world.js');
  const { MAPS } = await import('/renderer/src/maps.js');
  const w = new World(new THREE.Scene());
  MAPS[id](w);
  let h = 2166136261 >>> 0;
  const mix = (s) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } };
  const f = (v) => v.toFixed(4);
  for (const b of w.boxes) mix(`${f(b.min.x)},${f(b.min.y)},${f(b.min.z)},${f(b.max.x)},${f(b.max.y)},${f(b.max.z)},${b.surface},${b.glass ? 1 : 0};`);
  for (const t of ['0', '1', 'any']) for (const s of w.spawns[t]) mix(`${t}:${f(s.p.x)},${f(s.p.y)},${f(s.p.z)},${f(s.yaw)};`);
  const out = { boxes: w.boxes.length, spawns: w.spawns.any.length, hash: h.toString(16) };
  w.clear();
  return out;
}

export async function hashAll() {
  const { MAPS } = await import('/renderer/src/maps.js');
  const out = {};
  for (const id of Object.keys(MAPS)) out[id] = await hashMap(id);
  return out;
}
