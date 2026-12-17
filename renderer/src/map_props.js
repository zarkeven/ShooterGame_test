// Library models (the level editor's low-poly library: assetlib.js keys, category/name) in built-in maps.
// The models come from maplib.js, which tools/bake-maplib.js fills with just the keys the map files name, so the
// game never loads the whole library. After adding a new key to a map: npm run maplib.
//
//   const P = props(world, T);                       // T: the map's Terrain (props stand on its drawn ground), or null
//   P.put(key, x, z, { r: 1 });                      // r: quarter turns (like the editor's rot)
//   ...
//   P.done();                                        // merges the meshes per material (a few draw calls for them all)
//
// Collision is the model's own (its library 'collide' unless o.collide says otherwise: shape / box / trunk / none),
// built exactly as the level editor builds a placed model, so a prop collides the same on every client.
import { MAP_ASSETS } from './maplib.js';
import { modelId, registerModel, getModel, modelGroup, modelColliders, turnRect } from './usermodels.js';
import { mergeStatic } from './level.js';

const ids = new Map();           // key -> registered model id
function idOf(key) {
  if (ids.has(key)) return ids.get(key);
  const a = MAP_ASSETS[key];
  if (!a) throw new Error(`map prop ${key} is not in maplib.js (run npm run maplib)`);
  const id = modelId(a.m);       // the same id the editor gives the library model, so the two share one registration
  if (!getModel(id)) registerModel(id, a.m);
  ids.set(key, id);
  return id;
}

// The model's footprint at scale s and quarter turn r: [w, d, h].
export function propSize(key, r = 0, s = 1) {
  const bb = MAP_ASSETS[key]?.m.bb;
  if (!bb) return [1, 1, 1];
  const w = (bb[3] - bb[0]) * s, d = (bb[5] - bb[2]) * s;
  return (Math.round(r) & 1) ? [d, w, (bb[4] - bb[1]) * s] : [w, d, (bb[4] - bb[1]) * s];
}

export function props(world, T = null) {
  const roots = [];
  return {
    // o: r (quarter turns; a fraction only with collide 'none'), yaw (radians, decoration only), s (scale),
    //    y (base height; default: the lowest drawn ground under the footprint), sink (m pushed into the ground),
    //    collide (override), surface (what bullets hit: default concrete), noMerge (keep it a mesh of its own)
    put(key, x, z, o = {}) {
      const id = idOf(key), s = o.s ?? 1, r = o.r ?? 0;
      const collide = o.collide ?? MAP_ASSETS[key].collide;
      const quarter = Math.round(r) & 3;
      if (collide !== 'none' && r !== Math.round(r)) throw new Error(`map prop ${key}: a colliding prop turns in quarter turns only`);
      const [w, d, h] = propSize(key, quarter, s);
      const y = (o.y ?? (T ? T.groundUnder(x, z, w * 0.8, d * 0.8) : 0)) - (o.sink ?? 0);
      const g = modelGroup(id);
      g.position.set(x, y, z); g.rotation.y = o.yaw ?? r * Math.PI / 2; g.scale.setScalar(s);
      world.group.add(g);
      if (!o.noMerge) roots.push(g);
      const cols = modelColliders(id, s, collide);
      for (const [x0, y0, z0, x1, y1, z1] of cols) {
        const [a, b, c, e] = turnRect(x0, z0, x1, z1, quarter);
        world.boxMM(x + a, y + y0, z + b, x + c, y + y1, z + e, o.surface ?? 'concrete', { invisible: true });
      }
      // Anything taller than 1.6 m can't be climbed onto (players mantle up to 2.35 m, and a truck or a hesco wall
      // would be a perch over everything): a player clip over its upper part, from just above head-high cover up.
      // Bullets go through clip. climb: true keeps it climbable.
      if (cols.length && collide !== 'trunk' && !(o.climb ?? h <= 1.6)) world.boxMM(x - w / 2, y + Math.min(h - 0.2, Math.max(1.4, h * 0.55)), z - d / 2, x + w / 2, y + h + 2.5, z + d / 2, 'wall', { invisible: true, clip: true });
      return { x, y, z, w, d, h, top: y + h };
    },
    done() { mergeStatic(world.group, roots); roots.length = 0; },
  };
}
