// Level editor: sculpt and paint the terrain, place shapes, cover, buildings, nature and props (everything the built-in
// maps are made of), set spawns, then test-play or host.
//
// Runs on the game's renderer and canvas with its own scene and an orbit camera. The game loop hands each frame to
// `frame(dt)` while the editor is open.
//
// Camera: right-drag orbits, middle-drag (or Shift + right-drag) pans, wheel zooms, WASD moves.
// Terrain brushes work while the left button is held; the terrain is drawn in CHUNK-sized meshes and only the chunks a
// stroke touches are rebuilt, so it updates live (Shift swaps raise / lower; Ctrl+wheel or [ ] size, Shift+wheel or
// - = strength). Place tools show the piece under the cursor and drop it where you click.
// Foliage (6) scatters grass tufts (the level's grass layer, drawn as one instanced mesh and not selectable), bushes
// and trees (ordinary objects) under the brush, spaced by the strength; Shift clears them.
// While a terrain brush works, what stands on the ground in the brushed area follows it live (`followers`, set at the
// stroke's start: grass tufts and small pieces resting on the ground; buildings, shapes and water stay put).
// Select: click an object, drag it to move (or drag the gizmo's arrows for one axis and its square for the ground
// plane), R rotates, Del deletes, Ctrl+D duplicates, PgUp/PgDn raise/lower,
// G drops it onto the ground. Dragging from empty ground draws a box that selects every piece inside it (Shift adds
// to the selection, Shift-click adds or removes one); every action then works on the whole group (`selection`, with
// `sel` its primary piece). Ctrl+Z / Ctrl+Y undo and redo, Ctrl+S saves.
// My models: the player's own .obj / .fbx models (usermodels.js). Import bakes one into the IndexedDB library
// (ModelStore) and makes it a place tool ('m-<id>'); placing one copies it into the level's `models`.
import * as THREE from './three.js';
import { World } from './world.js';
import { Terrain, terrainMaterial } from './terrain.js';
import { buildSoldier } from './models.js';
import {
  newLevel, cloneLevel, placeObject, serializeLevel, deserializeLevel, sanitizeObject,
  defaultsFor, normRot, defaultDesign, sanitizeDesign, buildingCode, parseBuildingCode, DESIGN_LIMITS, DESIGN_SIDES, LevelStore, ENVS, KINDS, SURFACE_NAMES, OBJ_TYPES, H_MIN, H_MAX, SIZE_MIN, SIZE_MAX, MODEL_NAMES,
  makeBackground, backgroundTerrain, bgGrid, bgHole, BG_CELL, CELL, GROUND_Q, gridOf, BG_H_MIN, BG_H_MAX, BG_MESH,
  grassMesh, MAX_GRASS, MAX_OBJECTS, GRASS_TINT_OF_KIND, fetchModels,
} from './level.js';
import { IMPORT_EXT, readModelFiles, measureModel, bakeModel, sanitizeModel, modelId, registerModel, getModel, modelTris, ModelStore, MODEL_LIMITS } from './usermodels.js';
import { SURFACES } from './world.js';
import { CAR_MODELS, CAR_LABEL } from './vehicles.js';
import { escapeHtml } from './hud.js';
import { AssetBrowser } from './assetbrowser.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = (v) => Math.round(v * 100) / 100;

// Tool palette. Terrain brushes have `brush`; place tools have `place` (an object type) plus defaults.
const MODEL_LABEL = {
  townhouse: 'Townhouse', plasterhouse: 'Plaster house', shop: 'Shop', brickworks: 'Brickworks', adobe: 'Adobe',
  cottage: 'Cottage', prefab: 'Prefab', warehouse: 'Warehouse', office: 'Office', ruin: 'Ruin', shrine: 'Temple stone',
  blockout: 'Blockout',
};
const modelLabel = (m) => (m ? MODEL_LABEL[m] || m[0].toUpperCase() + m.slice(1) : 'Plain (surface grid)');
// a sensible first size per building model (any size can be set afterwards)
const MODEL_SIZE = { warehouse: { w: 18, d: 12 }, office: { w: 14, d: 10, floors: 2 }, shrine: { w: 8, d: 8 }, ruin: { w: 8, d: 6, roof: 0 }, shop: { w: 10, d: 8 }, townhouse: { w: 9, d: 8, floors: 2 }, prefab: { w: 8, d: 6 } };
const BRUSHES = [
  { id: 'raise', label: 'Raise', icon: '▲', key: '1', desc: 'Builds the ground up under the brush. Hold Shift to lower instead.' },
  { id: 'lower', label: 'Lower', icon: '▼', key: '2', desc: 'Digs the ground down. Hold Shift to raise instead.' },
  { id: 'flatten', label: 'Flatten', icon: '▬', key: '3', desc: 'Pulls the ground to one height: where the stroke starts, or a set height.' },
  { id: 'smooth', label: 'Smooth', icon: '≈', key: '4', desc: 'Evens out bumps and softens cliffs.' },
  { id: 'paint', label: 'Paint', icon: '◩', key: '5', desc: 'Paints the ground type. Height is not changed.' },
  { id: 'foliage', label: 'Foliage', icon: '♣', key: '6', desc: 'Scatters grass, bushes and trees. Strength sets how dense. Hold Shift to clear them.' },
];
// foliage brush: what it paints, and the spacing between plants of a kind at strength S (denser = closer)
const PLANTS = { grass: 'Grass', bush: 'Bushes', tree: 'Trees', mix: 'Mix' };
const PLANT_KINDS = { grass: ['grass'], bush: ['bush'], tree: ['tree'], mix: ['grass', 'bush', 'tree'] };
const MIX_WEIGHT = { grass: 0.75, bush: 0.15, tree: 0.1 };
const spacingOf = (kind, S) => (kind === 'grass' ? Math.max(0.45, 1.6 / Math.sqrt(S)) : kind === 'bush' ? Math.max(1.6, 6 / Math.sqrt(S)) : Math.max(3.5, 12 / Math.sqrt(S)));
const MAX_SLOPE = { grass: 1.4, bush: 0.9, tree: 0.9 };
// Looks: the built-in procedural trees / bushes ('classic', always there) and the model library's (assetlib.js keys;
// they're placed as 'model' pieces, trees with a trunk-only collision, bushes with none). Auto picks a mix that suits
// the ground under each plant.
const TREE_STYLE_LABEL = { auto: 'Auto (suits the ground)', leafy: 'Leafy (oak, birch, poplar…)', conifer: 'Pine and fir', autumn: 'Autumn', palm: 'Palms', dead: 'Dead and bare', snowy: 'Snowy firs', classic: 'Classic only (suits the ground)', birch: 'Classic birch (autumn)', pine: 'Classic pine', snowpine: 'Classic pine, snow-capped', jungle: 'Classic jungle' };
const BUSH_STYLE_LABEL = { auto: 'Auto (suits the ground)', shrub: 'Shrubs', fern: 'Ferns and jungle plants', desert: 'Desert scrub and cacti', flowers: 'Flowers and tall grass', classic: 'Classic only' };
const LIB_TREES = {
  leafy: ['tree_oak', 'tree_broadleaf', 'tree_leafy', 'tree_round', 'tree_bushy', 'tree_birch', 'tree_poplar', 'tree_crooked'],
  conifer: ['tree_pine', 'tree_pine_round', 'tree_pine_tall', 'tree_pine_small', 'tree_fir', 'tree_cone', 'tree_conifer_dark', 'tree_cypress'],
  autumn: ['tree_autumn_maple', 'tree_oak_autumn', 'tree_birch_autumn'],
  palm: ['tree_palm', 'tree_palm_bent', 'tree_palm_tall'],
  dead: ['tree_dead', 'tree_dead_tall', 'tree_dead_snag', 'tree_pine_crooked'],
  snowy: ['tree_fir_snowy'],
  savanna: ['tree_flat_top', 'tree_dead_snag'],
};
const LIB_BUSHES = {
  shrub: ['bush_round', 'bush_wide', 'bush_pointy', 'bush_large', 'bush_dense'],
  fern: ['fern', 'fern_large', 'palm_shrub'],
  desert: ['bush_dry', 'bush_dry', 'grass_dry', 'cactus_short', 'cactus_tall', 'cactus_saguaro'],
  flowers: ['flowers_purple', 'flowers_red', 'flowers_yellow', 'grass_tall', 'mushrooms_red', 'mushrooms_tan'],
};
// Auto, per ground: entries 'c:<classic style>' or a library set; repeats weight them
const AUTO_TREES = {
  snow: ['c:snowpine', 'c:snowpine', 'snowy'], jungle: ['c:jungle', 'palm', 'leafy'], sand: ['palm', 'palm', 'savanna'],
  grass: ['c:birch', 'c:pine', 'leafy', 'leafy', 'conifer', 'autumn'], rocky: ['c:pine', 'conifer', 'conifer', 'dead'],
};
const AUTO_BUSHES = {
  snow: ['c', 'c', 'shrub'], jungle: ['fern', 'fern', 'shrub', 'c'], sand: ['desert'],
  grass: ['c', 'shrub', 'shrub', 'flowers'], rocky: ['c', 'shrub', 'desert'],
};
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
const FOL_CELL = 4;                              // spatial hash cell for the spacing checks
// pieces that follow the ground while it is sculpted under them (if they rest on it); big structures stay put
const FOLLOWS = new Set(['barrel', 'crate', 'sandbags', 'barrier', 'container', 'car', 'tank', 'boulder', 'tree', 'bush', 'lamp', 'sign', 'spawn', 'dummy']);
const REST_TOL = 0.3;                            // within this of the ground counts as resting on it
const TEAM_LABEL = ['Blue', 'Opfor', 'Neutral'];   // spawn team 0 / 1 / 2 (neutral: anyone, once the match is live)
const BURIED_TOL = 0.15;                         // a spawn this far below the ground's top is inside it
const BOX_EDGES = [0, 1, 1, 3, 3, 2, 2, 0, 4, 5, 5, 7, 7, 6, 6, 4, 0, 4, 1, 5, 2, 6, 3, 7];
const TOOLS = [
  { group: 'Edit', items: [{ id: 'select', label: 'Select / move', key: 'V' }] },
  { group: 'Terrain', terrain: true, items: BRUSHES.map((b) => ({ ...b, brush: true })) },
  { group: 'Shapes', items: [
    { id: 'p-box', label: 'Box', place: 'box' },
    { id: 'p-platform', label: 'Platform', place: 'box', def: { w: 6, h: 0.4, d: 6, surface: 'floor' } },
    { id: 'p-wall', label: 'Wall', place: 'box', def: { w: 6, h: 3, d: 0.3, surface: 'wall' } },
    { id: 'p-ramp', label: 'Ramp', place: 'ramp' },
    { id: 'p-stairs', label: 'Stairs', place: 'stairs' },
    { id: 'p-pillar', label: 'Pillar', place: 'pillar' },
    { id: 'p-ruinwall', label: 'Ruined wall', place: 'box', def: { w: 5, h: 2.4, d: 0.5, surface: 'rubble', model: 'ruin' } },
    { id: 'p-column', label: 'Stone column', place: 'box', def: { w: 0.8, h: 4, d: 0.8, surface: 'sand', model: 'shrine' } },
  ] },
  { group: 'Cover', items: [
    { id: 'p-crate', label: 'Crate', place: 'crate' },
    { id: 'p-crates', label: 'Crate stack', place: 'crate', def: { stack: 3 } },
    { id: 'p-sandbag', label: 'Sandbags', place: 'sandbags' },
    { id: 'p-barrier', label: 'Barrier', place: 'barrier' },
    { id: 'p-container', label: 'Container', place: 'container' },
    { id: 'p-car', label: 'Car (any)', place: 'car' },
    ...CAR_MODELS.map((m) => ({ id: 'p-car-' + m, label: CAR_LABEL[m], place: 'car', def: { model: m } })),
    { id: 'p-tank', label: 'Tank', place: 'tank' },
    { id: 'p-barrel', label: 'Barrel', place: 'barrel' },
  ] },
  { group: 'Buildings', items: [...MODEL_NAMES.filter((m) => m !== 'shrine' && m !== 'blockout'), 'shrine', 'blockout'].filter((m) => MODEL_NAMES.includes(m)).map((m) => ({ id: 'b-' + m, label: modelLabel(m), place: 'house', def: { model: m, ...(MODEL_SIZE[m] || {}) } })) },
  { group: 'Nature', items: [
    { id: 'p-boulder', label: 'Boulder', place: 'boulder' },
    { id: 'p-bush', label: 'Bush', place: 'bush' },
    { id: 'p-tree', label: 'Birch', place: 'tree', def: { style: 'birch' } },
    { id: 'p-pine', label: 'Pine', place: 'tree', def: { style: 'pine' } },
    { id: 'p-snowpine', label: 'Snowy pine', place: 'tree', def: { style: 'snowpine' } },
    { id: 'p-jungle', label: 'Jungle tree', place: 'tree', def: { style: 'jungle' } },
    { id: 'p-water', label: 'Water', place: 'water' },
  ] },
  { group: 'Lights & signs', items: [
    { id: 'p-lamp', label: 'Lamp post', place: 'lamp' },
    { id: 'p-hlamp', label: 'Hanging lamp', place: 'hlamp' },
    { id: 'p-sign', label: 'Sign', place: 'sign' },
  ] },
  { group: 'Gameplay', items: [
    { id: 'p-spawn0', label: 'Spawn · Blue', place: 'spawn', def: { team: 0 }, cls: 'team-a' },
    { id: 'p-spawn1', label: 'Spawn · Opfor', place: 'spawn', def: { team: 1 }, cls: 'team-b' },
    { id: 'p-spawn2', label: 'Spawn · Neutral', place: 'spawn', def: { team: 2 }, cls: 'team-n' },
    { id: 'p-dummy', label: 'Target dummy', place: 'dummy' },
    { id: 'p-iwall', label: 'Invisible wall', place: 'iwall' },
    { id: 'p-iwall-solid', label: 'Bulletproof wall', place: 'iwall', def: { solid: 1 } },
  ] },
];
const TOOL_BY_ID = Object.fromEntries(TOOLS.flatMap((g) => g.items).map((t) => [t.id, t]));
const SHAPES = new Set(['box', 'ramp', 'stairs', 'pillar']);
const KIND_LABEL = { dirt: 'Dirt', sand: 'Sand', grass: 'Dry grass', rock: 'Rock', gravel: 'Gravel', snow: 'Snow', jungle: 'Jungle grass', mud: 'Mud', ice: 'Ice' };
const KIND_SWATCH = ['#7c6447', '#b09062', '#666e3c', '#867d70', '#7c756b', '#e4eaee', '#3d662c', '#5a4732', '#b4cfdc'];
const CHOICE_LABEL = {
  style: { birch: 'Birch (autumn)', pine: 'Pine', snowpine: 'Pine, snow-capped', jungle: 'Jungle' },
  tint: { sea: 'Sea (blue-grey)', swamp: 'Swamp (green)', murky: 'Murky (brown)' },
  carModel: { auto: 'Any (picked by position)', ...CAR_LABEL },
  collide: { shape: 'Its shape (walls, floors, roofs)', box: 'A box round it', none: 'None (decoration)', trunk: 'Its trunk only (trees)' },
};
const FIELD_LABEL = { w: 'Width', h: 'Height', d: 'Depth', floors: 'Floors', stack: 'Stack', scale: 'Scale' };
const fieldLabel = (o, key) => ({
  pillar: { w: 'Diameter' }, bush: { w: 'Size' }, sign: { h: 'Text size' }, crate: { w: 'Size' },
  sandbags: { w: 'Length' }, barrier: { w: 'Length' }, hlamp: { h: 'Hang height' },
}[o.type]?.[key] || FIELD_LABEL[key] || key);
const Q = (v) => Math.round(v / GROUND_Q) * GROUND_Q;   // heights the ground collides at
const CHUNK_M = 32;                             // metres per editor terrain mesh chunk (each way; ly.chunk cells)
const UNDO_MAX = 60;
// Undo / redo stacks keep the terrain arrays whole only in their top entry. Pushing an entry turns the one below into
// the span (first..last index) where it differs from the new one, which is all a stroke or a levelling changed;
// popping one rebuilds the entry below from it. Arrays of different lengths (a new background) stay whole.
const TERRAIN_KEYS = ['h', 'kind', 'bgh', 'bgk'];
function spanOf(a, b) {
  let lo = 0, hi = a.length - 1;
  while (lo <= hi && a[lo] === b[lo]) lo++;
  while (hi >= lo && a[hi] === b[hi]) hi--;
  return { lo, vals: a.slice(lo, hi + 1) };
}
function pushUndo(stack, snap) {
  const top = stack[stack.length - 1];
  if (top) for (const k of TERRAIN_KEYS) {
    const a = top[k], b = snap[k];
    if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b) && a.length === b.length) top[k] = spanOf(a, b);
  }
  stack.push(snap);
  if (stack.length > UNDO_MAX) stack.shift();
}
function popUndo(stack) {
  const snap = stack.pop(), top = stack[stack.length - 1];
  if (top) for (const k of TERRAIN_KEYS) {
    const sp = top[k];
    if (sp && !ArrayBuffer.isView(sp)) { const full = snap[k].slice(); full.set(sp.vals, sp.lo); top[k] = full; }
  }
  return snap;
}

const bgOptions = (sel) => `<option value="mountains"${sel === 'mountains' ? ' selected' : ''}>Mountains</option><option value="hills"${sel === 'hills' ? ' selected' : ''}>Hills</option><option value="flat"${sel === 'flat' ? ' selected' : ''}>Flat</option><option value=""${!sel ? ' selected' : ''}>None</option>`;

// Objects are built through a throwaway World that draws into the object's own group (so each one can be picked,
// moved and rebuilt on its own). Materials are shared between them.
const sharedMats = new Map();
function sinkWorld(group) {
  const w = Object.create(World.prototype);
  w.group = group; w.boxes = []; w.spawns = { 0: [], 1: [], any: [] }; w.buildings = []; w._bld = null; w._mats = sharedMats;
  return w;
}
// An object's editor view: its meshes (and the editor-only spawn / dummy markers), without lights. Lamps' point lights
// are dropped so the editor scene's light count never changes (that would recompile every material).
function buildView(o) {
  const g = new THREE.Group();
  placeObject(sinkWorld(g), o, { editor: true });
  if (o.type === 'dummy') {
    const m = buildSoldier(0, { dummy: true });
    m.position.set(o.x, o.y, o.z); m.rotation.y = (+o.rot || 0) * Math.PI / 2;
    g.add(m);
  }
  const lights = [];
  g.traverse((c) => { if (c.isLight) lights.push(c); });
  for (const l of lights) l.parent.remove(l);
  return g;
}
function disposeGroup(g) {
  g.traverse((o) => { if (o.isMesh && o.geometry && !o.userData.shared) o.geometry.dispose(); });
}

export class Editor {
  constructor(game) {
    this.g = game;
    this.active = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 3000);
    this.hemi = new THREE.HemisphereLight(0xdfe8f2, 0x4a4238, 1.5);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
    this.scene.add(this.sun);
    this.terrainGroup = null; this.terrainMat = terrainMaterial();
    this.layers = []; this.chunkMs = 0; this.lastChunkBuild = 0;
    this.objRoot = new THREE.Group(); this.scene.add(this.objRoot);
    this.selBox = new THREE.Box3Helper(new THREE.Box3(), 0xffd23a); this.selBox.visible = false; this.scene.add(this.selBox);
    this.selLines = null;          // a group selection: every piece's box, one LineSegments
    this.selLineMat = new THREE.LineBasicMaterial({ color: 0xffd23a });
    this.ghost = new THREE.Box3Helper(new THREE.Box3(), 0x9fe3ff); this.ghost.visible = false; this.scene.add(this.ghost);
    // brush preview: outer ring = reach, inner ring = where the effect is half strength, a post at the centre whose
    // height shows the strength, and (flatten) a level ring at the target height
    const loop = (color, opacity) => {
      const l = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(64 * 3), 3)),
        new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity, fog: false, toneMapped: false }));
      l.renderOrder = 10; l.frustumCulled = false;
      return l;
    };
    this.ring = new THREE.Group(); this.ring.visible = false; this.scene.add(this.ring);
    this.ringOuter = loop(0xffe08a, 1); this.ringInner = loop(0xffe08a, 0.45); this.ringFlat = loop(0x9fe3ff, 0.9);
    this.ringPost = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3)),
      new THREE.LineBasicMaterial({ color: 0xffe08a, depthTest: false, transparent: true, fog: false, toneMapped: false }));
    this.ringPost.renderOrder = 10; this.ringPost.frustumCulled = false;
    this.ring.add(this.ringOuter, this.ringInner, this.ringFlat, this.ringPost);
    this.ghostObj = null;          // the piece a place tool will drop, drawn under the cursor
    this.edgeLines = null;
    this.buildGizmo();

    this.cam = { target: new THREE.Vector3(), yaw: 0.6, pitch: 0.75, dist: 70 };
    this.tool = 'select';
    this.brush = { radius: 5, strength: 3, kind: 2, flatH: 0, flatFrom: 'start', plant: 'mix', treeStyle: 'auto', bushStyle: 'auto' };
    this.grassView = null;         // the level's grass tufts (one InstancedMesh)
    this.fol = null;               // foliage spacing index + blockers, built at a foliage stroke's start
    this.paintSurface = null;      // surface picked in the palette: used by the next shapes placed
    // move snap (top bar #ed-snap): grid step in metres, 0 = off; remembered between sessions
    const savedSnap = localStorage.getItem('fp.edSnap');
    this.snapStep = savedSnap !== null && [0, 0.1, 0.5, 1, 5, 10].includes(+savedSnap) ? +savedSnap : 0.5;
    // turn step (top bar #ed-turn): degrees per R press, remembered
    this.turnStep = [1, 5, 15, 45, 90].includes(+localStorage.getItem('fp.edTurn')) ? +localStorage.getItem('fp.edTurn') : 15;
    this.follow = true;
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, nx: 0, ny: 0, down: -1, lastX: 0, lastY: 0, inCanvas: false };
    this.hit = null;               // what the cursor is over: {point, normalY, obj?}
    this.sel = null;               // primary selected object (a reference into level.objects; the gizmo sits on it)
    this.selection = [];           // every selected object (includes sel)
    this.marquee = null;           // box selection being dragged: {x0, y0, x1, y1, add} in client pixels
    this.followers = null;         // during a terrain stroke: Map object -> {ref, off} of pieces resting on the ground
    this.live = null;              // world x/z bounds brushed since the last chunk flush
    this.drag = null;
    this.gdrag = null;             // dragging a gizmo handle: {axis, dir, origin, start, p0, moved}
    this.gHover = null;            // gizmo handle under the cursor
    this.undoStack = []; this.redoStack = [];
    this.dirty = false;            // unsaved changes
    this.levelId = null;
    this.ray = new THREE.Raycaster();
    this.library = [];             // My models: [{id, name, tris}] from ModelStore
    this.assetLib = [];            // the built-in model library (assetlib.js): [{key, name, cat, tags, collide, src, id}]
    this.assetIds = new Set();     // their model ids
    // the asset browser: every placeable piece with a thumbnail and a turning preview (assetbrowser.js)
    this.assets = new AssetBrowser({
      items: () => this.assetItems(),
      prepare: (id) => (id.startsWith('m-') ? this.ensureModel(id.slice(2)) : null),
      view: (id) => (TOOL_BY_ID[id] ? buildView(this.newObject(TOOL_BY_ID[id], 0, 0, 0)) : null),
      onPick: (id) => { if (id.startsWith('m-')) this.pickModelTool(id.slice(2)); else this.setTool(id); },
      onImport: () => $('ed-modelfile').click(),
      variant: (id) => (SHAPES.has(TOOL_BY_ID[id]?.place) ? this.paintSurface || '' : ''),      // (newObject paints shapes with it)
      onRemove: (id) => this.unlistModel(id.slice(2)),
    });

    this.buildUI();
    this.bindInput();
    this.load(newLevel(192, 192, { hills: true, seed: 7 }), null);
    this.dirty = false;
    this.refreshLibrary();
    this.loadAssetLib();
  }

  // ------------------------------------------------------------------ open / close
  open() {
    this.active = true;
    $('editor').classList.remove('hidden');
    this.g.renderer.shadowMap.enabled = false;
    this.refreshStatus();
  }
  close() {
    this.active = false;
    $('editor').classList.add('hidden');
    this.closeDialog();
    this.assets.hide();
    this.g.renderer.shadowMap.enabled = true;
    this.g.renderer.setClearColor(0x000000, 1);
    this.keys.clear();
  }

  // ------------------------------------------------------------------ level management
  load(L, id) {
    L.grass ||= []; L.models ||= {};
    this.level = L; this.levelId = id;
    this.sel = null; this.selection = []; this.drag = null; this.gdrag = null; this.marquee = null; this.followers = null;
    this.undoStack = []; this.redoStack = [];
    $('ed-name').value = L.name;
    $('ed-env').value = L.env;
    this.applyEnv();
    this.rebuildTerrain();
    this.rebuildAllObjects();
    this.cam.target.set(0, 0, 0);
    this.cam.dist = Math.max(L.w, L.d) * 0.75;
    this.dirty = false;
    this.refreshProps(); this.refreshStatus();
    this.renderModels();
  }

  applyEnv() {
    const e = ENVS[this.level.env] || ENVS.day;
    this.scene.background = new THREE.Color(e.sky);
    // the editor sees further than the game; stretch the fog with the level so big levels stay visible
    const L = this.level, span = Math.max(L.w + 2 * (L.bg?.mx || 0), L.d + 2 * (L.bg?.mz || 0));
    const k = 3 * Math.max(1, span / 128);
    this.scene.fog = new THREE.Fog(e.fog[0], e.fog[1] * k, e.fog[2] * k);
    this.sun.position.set(...e.sun);
    // the preset's lighting, a little brighter than in the game so dark presets stay workable (intensities only:
    // the light count never changes)
    const li = e.light || {};
    this.hemi.intensity = Math.max(0.9, (li.hemi ?? 1.5)); this.hemi.color.setHex(li.sky ?? 0xdfe8f2); this.hemi.groundColor.setHex(li.ground ?? 0x4a4238);
    this.sun.intensity = Math.max(1, li.sun ?? 2.2); this.sun.color.setHex(li.sunColor ?? 0xfff0d8);
    if (this.T && (this.T.wallColor || null) !== (e.wallColor || null)) this.rebuildTerrain();
  }

  // snapshot for undo (terrain arrays + object list)
  checkpoint() {
    pushUndo(this.undoStack, this.snapshot());
    this.redoStack = [];
    this.dirty = true;
  }
  snapshot() {
    const L = this.level;
    const gr = new Float32Array((L.grass?.length || 0) * 4);
    (L.grass || []).forEach((g, i) => { gr[i * 4] = g.x; gr[i * 4 + 1] = g.z; gr[i * 4 + 2] = g.s; gr[i * 4 + 3] = g.t; });
    return { h: new Float32Array(L.h), kind: new Uint8Array(L.kind), bg: L.bg ? { mx: L.bg.mx, mz: L.bg.mz } : null, bgh: L.bg ? new Float32Array(L.bg.h) : null, bgk: L.bg ? new Uint8Array(L.bg.kind) : null, grass: gr, objects: L.objects.map((o) => ({ ...o })),
      sel: this.sel ? L.objects.indexOf(this.sel) : -1, selection: this.selection.map((o) => L.objects.indexOf(o)) };
  }
  restore(s) {
    const L = this.level;
    L.h.set(s.h); L.kind.set(s.kind); L.bg = s.bg ? { ...s.bg, h: new Float32Array(s.bgh), kind: new Uint8Array(s.bgk) } : null; L.objects = s.objects.map((o) => ({ ...o }));
    L.grass = [];
    for (let i = 0; i < s.grass.length; i += 4) L.grass.push({ x: s.grass[i], z: s.grass[i + 1], s: s.grass[i + 2], t: s.grass[i + 3] });
    this.fol = null;
    this.selection = (s.selection || [s.sel]).map((i) => L.objects[i]).filter(Boolean);
    this.sel = s.sel >= 0 ? L.objects[s.sel] || null : null;
    if (this.sel && !this.selection.includes(this.sel)) this.selection.push(this.sel);
    this.rebuildTerrain(); this.rebuildAllObjects(); this.refreshProps(); this.refreshStatus();
    this.dirty = true;
  }
  undo() { if (!this.undoStack.length) return; pushUndo(this.redoStack, this.snapshot()); this.restore(popUndo(this.undoStack)); this.toast('Undo'); }
  redo() { if (!this.redoStack.length) return; pushUndo(this.undoStack, this.snapshot()); this.restore(popUndo(this.redoStack)); this.toast('Redo'); }

  async save() {
    this.level.name = $('ed-name').value.trim() || 'Untitled level';
    try {
      await LevelStore.saveModels(this.level);       // the level's models first (IndexedDB), then the level itself
    } catch (e) {
      this.toast(`Could not save its models (${e.message || e}). Export the level to a file instead.`, true);
      return;
    }
    try {
      this.levelId = await LevelStore.save(this.level, this.levelId);
      this.dirty = false;
      this.toast(`Saved “${this.level.name}”`);
    } catch (e) {
      this.toast('Could not save: storage is full. Export the level to a file instead.', true);
    }
  }

  exportFile() {
    this.level.name = $('ed-name').value.trim() || 'Untitled level';
    const blob = new Blob([JSON.stringify(serializeLevel(this.level))], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (this.level.name.replace(/[^\w\- ]+/g, '').trim() || 'level') + '.fplevel.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    this.toast('Exported');
  }

  importFile(file) {
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const L = deserializeLevel(JSON.parse(fr.result));
        this.load(L, null);
        this.dirty = true;
        this.toast(`Imported “${L.name}”. Save it to keep it in your level list.`);
      } catch (e) { this.toast(`Could not import: ${e.message}`, true); }
    };
    fr.readAsText(file);
  }

  confirmDiscard() {
    return !this.dirty || window.confirm('Discard unsaved changes to this level?');
  }

  // ------------------------------------------------------------------ building the view
  // Full rebuild (level load, undo, size / preset / background change): a fresh quantised Terrain for the playable
  // area and every chunk mesh, plus the background's (coarse, smooth, no collision) when the level has one. Each is a
  // layer: {T, cell, cols, rows, opts, chunks, dirty}; brushes mark chunks dirty and flushTerrain rebuilds just those.
  rebuildTerrain() {
    const L = this.level, t0 = performance.now();
    const T = new Terrain(-L.w / 2, -L.d / 2, L.w / 2, L.d / 2, CELL);
    T.h.set(L.h); T.kind.set(L.kind); T.smoothGround(GROUND_Q);
    const env = ENVS[L.env] || ENVS.day;
    if (env.wallColor) T.wallColor = env.wallColor;
    this.T = T;
    if (this.terrainGroup) { this.scene.remove(this.terrainGroup); disposeGroup(this.terrainGroup); }
    this.terrainGroup = new THREE.Group();
    this.layers = [];
    const layer = (T, opts) => {
      const chunk = Math.round(CHUNK_M / T.cell);
      const ly = { T, opts, chunk, cols: Math.ceil(T.nx / chunk), rows: Math.ceil(T.nz / chunk), chunks: [], dirty: new Set() };
      for (let cj = 0; cj < ly.rows; cj++) for (let ci = 0; ci < ly.cols; ci++) {
        const m = T.buildMesh(this.chunkRegion(ly, ci, cj), this.terrainMat, opts);
        m.castShadow = m.receiveShadow = false;
        ly.chunks.push(m); this.terrainGroup.add(m);
      }
      this.layers.push(ly);
      return ly;
    };
    this.play = layer(T, L.bg ? { skirt: true } : {});
    this.BG = null; this.bgLayer = null;
    if (L.bg) {
      this.BG = backgroundTerrain(L); this.bgG = bgGrid(L);
      this.bgLayer = layer(this.BG, { ...BG_MESH, skip: this.BG.skip });
    }
    this.scene.add(this.terrainGroup);
    // outlines: the playable area (at three heights), and the background's outer edge
    const key = `${L.w}x${L.d}/${L.bg ? L.bg.mx + 'x' + L.bg.mz : '-'}`;
    if (!this.edgeLines || this.edgeLines.userData.size !== key) {
      if (this.edgeLines) { this.scene.remove(this.edgeLines); disposeGroup(this.edgeLines); }
      const rect = (a, b, y, color, opacity) => new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-a, -b], [a, -b], [a, b], [-a, b]].map(([x, z]) => new THREE.Vector3(x, y, z))),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
      this.edgeLines = new THREE.Group(); this.edgeLines.userData.size = key;
      for (const y of [H_MIN, 0, 8]) this.edgeLines.add(rect(L.w / 2, L.d / 2, y, 0xffffff, 0.5));
      if (L.bg) this.edgeLines.add(rect(L.w / 2 + L.bg.mx, L.d / 2 + L.bg.mz, 0, 0x9fe3ff, 0.35));
      this.scene.add(this.edgeLines);
    }
    this.terrainBuildMs = performance.now() - t0;
    this.refreshGrass();
  }

  // ground height where grass and painted plants stand: the drawn surface (playable, else background)
  groundY(x, z) {
    const y = this.T.surfaceY(x, z);
    return y !== null ? y : this.BG ? this.BG.surfaceY(x, z, Infinity) : null;
  }
  // ground kind (KINDS index) at x, z
  kindAt(x, z) {
    const k = this.T.at(x, z);
    if (k >= 0) return this.T.kind[k];
    const b = this.BG ? this.BG.at(x, z) : -1;
    return b >= 0 ? this.BG.kind[b] : 0;
  }
  // (re)draws the grass layer on the current ground
  refreshGrass() {
    if (this.grassView) { this.scene.remove(this.grassView); this.grassView.dispose(); this.grassView = null; }
    this.grassView = grassMesh(this.level, (x, z) => this.groundY(x, z));
    if (this.grassView) this.scene.add(this.grassView);
    this.grassDirty = false; this.lastGrass = performance.now();
  }

  chunkRegion(ly, ci, cj) { const n = ly.chunk; return { i0: ci * n, j0: cj * n, i1: (ci + 1) * n, j1: (cj + 1) * n }; }

  // Copies brushed cells (inclusive cell range of a layer) from the level into that layer's Terrain and marks their
  // chunks for a rebuild. A cell's look depends on its neighbours (smoothed corners, cliff faces), so one cell around
  // counts too.
  touchTerrain(i0, j0, i1, j1, ly = this.play) {
    const L = this.level, T = ly.T, n = ly.chunk;
    const atEdge = ly === this.play && (i0 <= 1 || j0 <= 1 || i1 >= T.nx - 2 || j1 >= T.nz - 2);
    if (ly === this.play) {
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * T.nx + i; T.drawH[k] = L.h[k]; T.kind[k] = L.kind[k]; }
      T.refreshSmooth(i0, j0, i1, j1);
      // the background cells along the seam are held below the playable ground: refresh them
      if (this.bgLayer && atEdge) this.refreshBackground(i0, j0, i1, j1);
    } else {
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * T.nx + i; T.h[k] = L.bg.h[k]; T.kind[k] = L.bg.kind[k]; }
    }
    const a = Math.max(0, Math.floor((i0 - 1) / n)), b = Math.min(ly.cols - 1, Math.floor((i1 + 1) / n));
    const c = Math.max(0, Math.floor((j0 - 1) / n)), d = Math.min(ly.rows - 1, Math.floor((j1 + 1) / n));
    for (let cj = c; cj <= d; cj++) for (let ci = a; ci <= b; ci++) ly.dirty.add(cj * ly.cols + ci);
    // the ground there changed (one cell around too: the drawn surface averages corners with neighbours)
    const lv = this.live ||= { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    lv.x0 = Math.min(lv.x0, T.x0 + (i0 - 1) * T.cell); lv.x1 = Math.max(lv.x1, T.x0 + (i1 + 2) * T.cell);
    lv.z0 = Math.min(lv.z0, T.z0 + (j0 - 1) * T.cell); lv.z1 = Math.max(lv.z1, T.z0 + (j1 + 2) * T.cell);
    // brushing the playable edge re-derives the background seam just outside it
    if (this.bgLayer && atEdge) {
      lv.x0 -= 2 * BG_CELL; lv.z0 -= 2 * BG_CELL; lv.x1 += 2 * BG_CELL; lv.z1 += 2 * BG_CELL;
    }
  }

  // re-derives the background Terrain (seam cells follow the playable edge) and marks the seam chunks dirty: all of
  // them, or with a playable cell range (a brush stroke at the edge) only those next to it
  refreshBackground(pi0, pj0, pi1, pj1) {
    const B = backgroundTerrain(this.level), ly = this.bgLayer, G = this.bgG, n = ly.chunk, f = CELL / BG_CELL;
    ly.T.h.set(B.h); ly.T.kind.set(B.kind);
    let i0 = Math.floor(this.level.bg.mx / BG_CELL) - 1, i1 = G.nx - i0, j0 = Math.floor(this.level.bg.mz / BG_CELL) - 1, j1 = G.nz - j0;
    if (pi0 !== undefined) {
      const oi = (this.level.bg.mx) / BG_CELL, oj = (this.level.bg.mz) / BG_CELL;
      i0 = Math.max(i0, Math.floor((pi0 - 2) * f + oi)); i1 = Math.min(i1, Math.ceil((pi1 + 3) * f + oi));
      j0 = Math.max(j0, Math.floor((pj0 - 2) * f + oj)); j1 = Math.min(j1, Math.ceil((pj1 + 3) * f + oj));
    }
    for (let cj = Math.floor(j0 / n); cj <= Math.floor(j1 / n); cj++) for (let ci = Math.floor(i0 / n); ci <= Math.floor(i1 / n); ci++) {
      if (ci >= 0 && cj >= 0 && ci < ly.cols && cj < ly.rows) ly.dirty.add(cj * ly.cols + ci);
    }
  }

  // Rebuilds the marked chunks' meshes. While a stroke is going, at most about half the frame time is spent on it.
  flushTerrain(force = false) {
    if (!this.layers.some((ly) => ly.dirty.size)) return;
    const now = performance.now();
    if (!force && now - this.lastChunkBuild < this.chunkMs) return;
    for (const ly of this.layers) {
      for (const idx of ly.dirty) {
        const m = ly.chunks[idx], ci = idx % ly.cols, cj = (idx - ci) / ly.cols;
        const fresh = ly.T.buildMesh(this.chunkRegion(ly, ci, cj), this.terrainMat, ly.opts);
        m.geometry.dispose(); m.geometry = fresh.geometry;
      }
      ly.dirty.clear();
    }
    if (this.live) { this.followGround(this.live); this.live = null; }
    this.lastChunkBuild = performance.now();
    this.chunkMs = this.lastChunkBuild - now;
  }

  // Pieces resting on the ground (within REST_TOL of the cell top, or of the drawn surface for painted plants), with
  // their offset from it. Taken at the start of a terrain stroke: those follow the ground as it changes.
  restingObjects() {
    const out = new Map();
    for (const o of this.level.objects) {
      if (!FOLLOWS.has(o.type) && !this.folKindOf(o)) continue;
      const c = this.terrainY(o.x, o.z), s = this.groundY(o.x, o.z);
      const dc = c === null ? Infinity : Math.abs(o.y - c), ds = s === null ? Infinity : Math.abs(o.y - s);
      if (Math.min(dc, ds) > REST_TOL) continue;
      out.set(o, dc <= ds ? { ref: 'cell', off: o.y - c } : { ref: 'surf', off: o.y - s });
    }
    return out;
  }

  // After the chunks in `b` (world x/z bounds) were redrawn: grass tufts and resting pieces in there move onto the new
  // ground. Only y changes, so pieces are moved (their view offset), not rebuilt.
  followGround(b) {
    const inB = (x, z) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
    const L = this.level, gv = this.grassView;
    if (gv && !this.grassDirty && gv.count === L.grass.length) {
      const arr = gv.instanceMatrix.array;
      let any = false;
      for (let i = 0; i < L.grass.length; i++) {
        const g = L.grass[i];
        if (!inB(g.x, g.z)) continue;
        const y = (this.groundY(g.x, g.z) ?? 0) - 0.04;          // as grassMesh stands them
        if (arr[i * 16 + 13] !== y) { arr[i * 16 + 13] = y; any = true; }
      }
      if (any) gv.instanceMatrix.needsUpdate = true;
    }
    if (!this.followers) return;
    let selMoved = false;
    for (const [o, f] of this.followers) {
      if (!inB(o.x, o.z) || !o._view) continue;
      const g = f.ref === 'cell' ? this.terrainY(o.x, o.z) : this.groundY(o.x, o.z);
      if (g === null) continue;
      const y = Math.round((g + f.off) * 100) / 100;
      if (y === o.y) continue;
      o.y = y; this.placeView(o);
      selMoved ||= this.selection.includes(o);
    }
    if (selMoved) this.updateSelBox();
  }

  // height of the drawn (quantised) terrain at x, z, or null outside the level
  terrainY(x, z) {
    const k = this.T.at(x, z);
    if (k >= 0) return this.T.h[k];
    if (!this.BG) return null;
    return this.bgY(x, z);
  }

  // background height at x, z, interpolated like its smooth mesh (null outside it)
  bgY(x, z) {
    const B = this.BG, fx = (x - B.x0) / BG_CELL - 0.5, fz = (z - B.z0) / BG_CELL - 0.5;
    if (fx < -0.5 || fz < -0.5 || fx > B.nx - 0.5 || fz > B.nz - 0.5) return null;
    const i = clamp(Math.floor(fx), 0, B.nx - 2), j = clamp(Math.floor(fz), 0, B.nz - 2), u = clamp(fx - i, 0, 1), v = clamp(fz - j, 0, 1);
    const h = (a, b) => B.h[(j + b) * B.nx + i + a];
    return (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) + (h(0, 1) * (1 - u) + h(1, 1) * u) * v;
  }

  rebuildAllObjects() {
    for (const c of [...this.objRoot.children]) { this.objRoot.remove(c); disposeGroup(c); }
    for (const o of this.level.objects) this.buildObjectView(o);
    this.updateSelBox();
  }

  buildObjectView(o) {
    const g = buildView(o);
    g.userData.obj = o;
    g.userData.at = { x: o.x, y: o.y, z: o.z };     // where it was built: placeView shifts it from there
    o._view = g;
    this.objRoot.add(g);
    return g;
  }

  // Moves an object's view to its current x/y/z without rebuilding it (group drags, the ground following a brush).
  // Its look never depends on its height; a drag rebuilds the moved pieces when it ends.
  placeView(o) {
    const a = o._view?.userData.at;
    if (a) o._view.position.set(o.x - a.x, o.y - a.y, o.z - a.z);
  }

  rebuildObject(o, box = true) {
    if (o._view) { this.objRoot.remove(o._view); disposeGroup(o._view); o._view = null; }
    // an object no longer in the level (deleted, or replaced by undo) gets no new view: it would be a ghost nobody can
    // select
    if (!this.level.objects.includes(o)) return;
    this.buildObjectView(o);
    if (box && this.selection.includes(o)) this.updateSelBox();
  }

  removeObject(o) { this.removeObjects([o]); }
  removeObjects(list) {
    const L = this.level, gone = new Set(list);
    const n = L.objects.length;
    L.objects = L.objects.filter((o) => !gone.has(o));
    if (L.objects.length === n) return;
    for (const o of list) if (o._view) { this.objRoot.remove(o._view); disposeGroup(o._view); }
    this.followers && list.forEach((o) => this.followers.delete(o));
    if (this.selection.some((o) => gone.has(o))) this.setSelection(this.selection.filter((o) => !gone.has(o)));
    this.refreshStatus();
  }

  select(o) { this.setSelection(o ? [o] : []); }
  // Selects a list of objects; the primary (gizmo, property panel) is `primary` if given, else the last one.
  setSelection(list, primary = null) {
    const all = new Set(this.level.objects);
    this.selection = [...new Set(list)].filter((o) => all.has(o));
    this.sel = primary && this.selection.includes(primary) ? primary : this.selection[this.selection.length - 1] || null;
    this.updateSelBox();
    this.refreshProps();
  }
  // Shift-click: adds an object to the selection, or takes it out
  toggleSelect(o) {
    const i = this.selection.indexOf(o);
    if (i >= 0) this.setSelection(this.selection.filter((x) => x !== o));
    else this.setSelection([...this.selection, o], o);
  }

  // an object's bounding box (a 1 m cube at its foot if it draws nothing)
  objBox(o) {
    const b = new THREE.Box3();
    if (o._view) b.setFromObject(o._view);
    if (b.isEmpty()) b.setFromCenterAndSize(new THREE.Vector3(o.x, o.y + 0.5, o.z), new THREE.Vector3(1, 1, 1));
    return b.expandByScalar(0.05);
  }

  // One object: its box. A group: a box round each piece (one LineSegments) and a dim box round them all, which the
  // gizmo sits in.
  updateSelBox() {
    if (this.selLines) { this.scene.remove(this.selLines); this.selLines.geometry.dispose(); this.selLines = null; }
    const list = this.selection;
    if (!this.sel || !list.length) { this.selBox.visible = false; return; }
    if (list.length === 1) {
      this.selBox.box.copy(this.objBox(this.sel));
      this.selBox.material.color.setHex(0xffd23a);
      this.selBox.visible = true;
      return;
    }
    const U = new THREE.Box3(), pos = new Float32Array(list.length * 24 * 3), c = [];
    list.forEach((o, n) => {
      const b = this.objBox(o);
      U.union(b);
      for (let i = 0; i < 8; i++) c[i] = [i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z];
      BOX_EDGES.forEach((k, e) => pos.set(c[k], (n * 24 + e) * 3));
    });
    this.selLines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)), this.selLineMat);
    this.selLines.frustumCulled = false;
    this.scene.add(this.selLines);
    this.selBox.box.copy(U).expandByScalar(0.25);
    this.selBox.material.color.setHex(0x8a7330);
    this.selBox.visible = true;
  }

  // ------------------------------------------------------------------ group moves
  // A drag (of a piece or the gizmo) on a group: every piece's start, and the selection boxes to slide along.
  groupStart() {
    if (this.selection.length < 2) return null;
    return { group: this.selection.map((o) => ({ o, x: o.x, y: o.y, z: o.z })), U0: this.selBox.box.clone(), skip: new Set(this.selection) };
  }
  // Moves the whole group by dx, dy, dz from where the drag started (views only; groupEnd rebuilds them).
  groupMove(d, dx, dy, dz) {
    for (const m of d.group) {
      Object.assign(m.o, sanitizeObject({ ...m.o, x: r2(m.x + dx), y: r2(m.y + dy), z: r2(m.z + dz) }, this.level));
      this.placeView(m.o);
    }
    const p = d.group.find((m) => m.o === this.sel) || d.group[0], v = new THREE.Vector3(p.o.x - p.x, p.o.y - p.y, p.o.z - p.z);
    this.selBox.box.copy(d.U0).translate(v);
    if (this.selLines) this.selLines.position.copy(v);
  }
  groupEnd(d) {
    for (const m of d.group) this.rebuildObject(m.o, false);
    this.updateSelBox();
  }

  // ------------------------------------------------------------------ move gizmo
  // Three arrows (X red, Y green, Z blue) move the selection along one axis; the yellow square moves it across the
  // ground plane at its current height. Drawn on top of everything and kept the same size on screen.
  buildGizmo() {
    const g = this.gizmo = new THREE.Group();
    g.visible = false;
    this.gHandles = [];
    const mat = (color) => new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, opacity: 0.92, side: THREE.DoubleSide, fog: false, toneMapped: false });
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const up = new THREE.Vector3(0, 1, 0);
    const handle = (axis, color, parts, hit) => {
      const m = mat(color), h = new THREE.Group();
      for (const p of parts) { p.material = m; p.renderOrder = 30; h.add(p); }
      hit.material = hitMat; hit.userData.axis = axis; h.add(hit);
      h.userData = { axis, mat: m, color };
      this.gHandles.push(hit);
      g.add(h);
      return h;
    };
    for (const [axis, color, dir] of [['x', 0xf0503c, new THREE.Vector3(1, 0, 0)], ['y', 0x5ad45a, up], ['z', 0x3d8bff, new THREE.Vector3(0, 0, 1)]]) {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 8)); shaft.position.y = 0.5;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 14)); tip.position.y = 1.12;
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.2, 8)); hit.position.y = 0.66;
      const h = handle(axis, color, [shaft, tip], hit);
      h.quaternion.setFromUnitVectors(up, dir);
    }
    const sq = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3)); sq.rotation.x = -Math.PI / 2; sq.position.set(0.36, 0, 0.36);
    const sqHit = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4)); sqHit.rotation.x = -Math.PI / 2; sqHit.position.copy(sq.position);
    handle('xz', 0xffd23a, [sq], sqHit);
    this.scene.add(g);
  }

  // Shows the gizmo on the selection (select tool only), sized to the view, with the hovered / dragged handle lit.
  updateGizmo() {
    const g = this.gizmo, o = this.sel;
    g.visible = !!(o && this.tool === 'select' && this.selBox.visible);
    if (!g.visible) { this.gHover = null; return; }
    const c = this.selBox.box.getCenter(new THREE.Vector3());
    g.position.set(o.x, Math.max(o.y, Math.min(c.y, o.y + 1.2)), o.z);
    g.scale.setScalar(this.camera.position.distanceTo(g.position) * 0.13);
    g.updateMatrixWorld(true);
    const lit = this.gdrag?.axis || this.gHover;
    for (const h of g.children) h.userData.mat.color.setHex(h.userData.axis === lit ? 0xfff3a0 : h.userData.color);
  }

  // the gizmo handle under the cursor ('x', 'y', 'z', 'xz') or null
  pickGizmo() {
    if (!this.gizmo.visible || !this.sel) return null;
    this.ray.setFromCamera(new THREE.Vector2(this.mouse.nx, this.mouse.ny), this.camera);
    const hits = this.ray.intersectObjects(this.gHandles, false);
    return hits.length ? hits[0].object.userData.axis : null;
  }

  // Where the cursor ray meets the drag's axis (as a distance along it) or plane (as a point).
  gizmoParam(d) {
    this.ray.setFromCamera(new THREE.Vector2(this.mouse.nx, this.mouse.ny), this.camera);
    const O = this.ray.ray.origin, R = this.ray.ray.direction;
    if (d.axis === 'xz') {
      if (Math.abs(R.y) < 0.02) return null;
      const t = (d.origin.y - O.y) / R.y;
      if (t <= 0) return null;
      return O.clone().addScaledVector(R, t);
    }
    // closest point between the axis line (origin + dir * s) and the ray
    const w = d.origin.clone().sub(O), b = d.dir.dot(R), den = 1 - b * b;
    if (den < 1e-3) return null;                     // looking straight down the axis
    return (b * R.dot(w) - d.dir.dot(w)) / den;
  }

  startGizmoDrag(axis) {
    const o = this.sel;
    const dir = axis === 'x' ? new THREE.Vector3(1, 0, 0) : axis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const d = { axis, dir, obj: o, origin: this.gizmo.position.clone(), start: { x: o.x, y: o.y, z: o.z }, moved: false, ...this.groupStart() };
    d.p0 = this.gizmoParam(d);
    if (d.p0 === null) return false;
    this.gdrag = d;
    return true;
  }

  dragGizmo() {
    const d = this.gdrag, o = d.obj, p = this.gizmoParam(d);
    if (p === null) return;
    let { x, y, z } = d.start;
    const snapY = (v) => (this.snapStep ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100);
    if (d.axis === 'xz') { x = this.snapV(x + p.x - d.p0.x); z = this.snapV(z + p.z - d.p0.z); }
    else {
      const s = p - d.p0;
      if (d.axis === 'x') x = this.snapV(x + s);
      if (d.axis === 'y') y = snapY(y + s);
      if (d.axis === 'z') z = this.snapV(z + s);
    }
    if (x === o.x && y === o.y && z === o.z) return;
    if (!d.moved) { this.checkpoint(); d.moved = true; }
    if (d.group) { this.groupMove(d, x - d.start.x, y - d.start.y, z - d.start.z); return; }
    Object.assign(o, sanitizeObject({ ...o, x, y, z }, this.level));
    this.rebuildObject(o);
  }

  // ------------------------------------------------------------------ UI
  buildUI() {
    const tools = $('ed-tools');
    // the pieces themselves are picked in the asset browser (assetbrowser.js); the palette keeps the tools
    let html = '';
    for (const grp of TOOLS) {
      if (grp.terrain) {
        html += `<div class="ed-group ed-terrain"><h5>${grp.group}</h5><div class="ed-modes">`;
        for (const t of grp.items) html += `<button data-tool="${t.id}" title="${t.label} (${t.key}): ${t.desc}"><b>${t.icon}</b>${t.label}<kbd>${t.key}</kbd></button>`;
        html += `</div>
        <div id="ed-brush">
          <div class="ed-note ed-mode-desc"></div>
          <label class="ed-range" title="Brush size: Ctrl + mouse wheel, or [ and ]">Size <input type="range" id="ed-radius" min="1" max="96" step="0.5"><span></span></label>
          <label class="ed-range" title="Brush strength: Shift + mouse wheel, or - and =">Strength <input type="range" id="ed-strength" min="0.2" max="10" step="0.1"><span></span></label>
          <div class="ed-flat ed-seg"><button data-flat="start">Height where I click</button><button data-flat="fixed">Set height</button></div>
          <label class="ed-range ed-flat ed-flatfixed">Height <input type="number" id="ed-flath" min="${H_MIN}" max="${H_MAX}" step="0.4"> m</label>
          <div class="ed-flat ed-note">Alt-click the ground to pick its height.</div>
          <div class="ed-foliage ed-seg">${Object.entries(PLANTS).map(([k, l]) => `<button data-plant="${k}">${l}</button>`).join('')}</div>
          <label class="ed-range ed-foliage ed-treestyle">Trees <select id="ed-treestyle">${Object.entries(TREE_STYLE_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <label class="ed-range ed-foliage ed-bushstyle">Bushes <select id="ed-bushstyle">${Object.entries(BUSH_STYLE_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <div class="ed-foliage ed-note">Grass follows the ground and can only be painted or cleared. Bushes and trees are ordinary pieces you can select, move or delete.</div>
          <div class="ed-kinds">${KINDS.map((k, i) => `<button data-kind="${i}" title="${KIND_LABEL[k]}"><i style="background:${KIND_SWATCH[i]}"></i>${KIND_LABEL[k]}</button>`).join('')}</div>
          <div class="ed-note ed-keys"><kbd>Ctrl</kbd>+wheel or <kbd>[</kbd><kbd>]</kbd> size · <kbd>Shift</kbd>+wheel or <kbd>-</kbd><kbd>=</kbd> strength · <kbd>Ctrl Z</kbd> undoes a stroke</div>
        </div></div>`;
        continue;
      }
      if (grp.group !== 'Edit') continue;
      html += `<div class="ed-group"><h5>${grp.group}</h5><div class="ed-grid">`;
      for (const t of grp.items) html += `<button data-tool="${t.id}" class="${t.cls || ''}" title="${t.label}${t.key ? ` (${t.key})` : ''}">${t.label}${t.key ? `<kbd>${t.key}</kbd>` : ''}</button>`;
      html += `</div></div>
        <div class="ed-group"><h5>Place</h5>
          <button id="ed-browse" title="Every piece, with a picture and a 3D preview (B). Click one to place it"><span>Browse assets…</span><kbd>B</kbd></button>
          <input type="file" id="ed-modelfile" multiple accept="${IMPORT_EXT.join(',')}" class="hidden">
        </div>`;
    }
    html += `<div class="ed-group" data-group id="ed-surfaces"><h5>Surfaces</h5><div class="ed-note">Click one to colour the selected shape, and the next shapes you place.</div>
      <div class="ed-swatches">${SURFACE_NAMES.map((n) => `<button data-surf="${n}" title="${n}"><i style="background:${SURFACES[n].base}"></i>${n}</button>`).join('')}</div></div>
    <div class="ed-group"><h5>Options</h5>
      <label class="check"><input type="checkbox" id="ed-follow"> Keep objects on the ground when moving</label>
    </div>`;
    tools.innerHTML = html;
    tools.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => this.setTool(b.dataset.tool); });
    tools.querySelectorAll('[data-kind]').forEach((b) => { b.onclick = () => { this.brush.kind = +b.dataset.kind; this.refreshTools(); }; });
    tools.querySelectorAll('[data-flat]').forEach((b) => { b.onclick = () => { this.brush.flatFrom = b.dataset.flat; this.refreshTools(); }; });
    tools.querySelectorAll('[data-plant]').forEach((b) => { b.onclick = () => { this.brush.plant = b.dataset.plant; this.refreshTools(); }; });
    $('ed-treestyle').value = this.brush.treeStyle;
    $('ed-treestyle').onchange = () => { this.brush.treeStyle = $('ed-treestyle').value; };
    $('ed-bushstyle').value = this.brush.bushStyle;
    $('ed-bushstyle').onchange = () => { this.brush.bushStyle = $('ed-bushstyle').value; };
    tools.querySelectorAll('[data-surf]').forEach((b) => { b.onclick = () => this.pickSurface(b.dataset.surf); });
    $('ed-browse').onclick = () => this.assets.show();
    const rng = (id, key, fmt) => {
      const el = $(id);
      el.value = this.brush[key];
      const upd = () => { this.brush[key] = +el.value; el.nextElementSibling.textContent = fmt(+el.value); };
      el.oninput = upd; upd();
    };
    rng('ed-radius', 'radius', (v) => `${v} m`);
    rng('ed-strength', 'strength', (v) => v.toFixed(1));
    $('ed-flath').value = this.brush.flatH;
    $('ed-flath').onchange = () => { this.brush.flatH = Q(clamp(+$('ed-flath').value || 0, H_MIN, H_MAX)); $('ed-flath').value = +this.brush.flatH.toFixed(1); };
    $('ed-snap').value = String(this.snapStep);
    $('ed-turn').value = String(this.turnStep);
    $('ed-turn').onchange = () => { this.turnStep = +$('ed-turn').value; localStorage.setItem('fp.edTurn', String(this.turnStep)); $('ed-turn').blur(); };
    $('ed-snap').onchange = () => { this.snapStep = +$('ed-snap').value; localStorage.setItem('fp.edSnap', String(this.snapStep)); $('ed-snap').blur(); };
    $('ed-follow').checked = this.follow; $('ed-follow').onchange = () => { this.follow = $('ed-follow').checked; };

    $('ed-env').innerHTML = Object.entries(ENVS).map(([k, e]) => `<option value="${k}">${e.label}</option>`).join('');
    $('ed-env').onchange = () => { this.checkpoint(); this.level.env = $('ed-env').value; this.applyEnv(); };
    $('ed-name').oninput = () => { this.level.name = $('ed-name').value.trim() || 'Untitled level'; this.dirty = true; };

    document.querySelectorAll('#ed-top [data-ed]').forEach((b) => { b.onclick = () => this.command(b.dataset.ed); });
    $('ed-file').onchange = () => { const f = $('ed-file').files[0]; if (f) this.importFile(f); $('ed-file').value = ''; };
    $('ed-modelfile').onchange = () => { const fs = [...$('ed-modelfile').files]; $('ed-modelfile').value = ''; if (fs.length) this.importModel(fs); };
    this.refreshTools();
  }

  // ------------------------------------------------------------------ My models
  async refreshLibrary() {
    try { this.library = await ModelStore.list(); } catch (e) { this.library = []; console.warn('Model library unavailable', e); }
    this.renderModels();
  }

  // My models: the library, plus models this level uses that aren't in it (from a file or a deleted entry) and aren't
  // from the built-in library. Each is a place tool 'm-<id>', shown in the asset browser.
  myModels() {
    const items = this.library.map((e) => ({ id: e.id, name: e.name, lib: true }));
    for (const [id, m] of Object.entries(this.level?.models || {})) if (m && !this.assetIds.has(id) && !items.some((e) => e.id === id)) items.push({ id, name: m.name, lib: false });
    return items;
  }
  renderModels() {
    if (!this.level) return;
    for (const id of Object.keys(TOOL_BY_ID)) if (id.startsWith('m-')) delete TOOL_BY_ID[id];
    for (const e of this.myModels()) TOOL_BY_ID['m-' + e.id] = { id: 'm-' + e.id, label: e.name, place: 'model', def: { model: e.id } };
    if (!TOOL_BY_ID[this.tool]) this.setTool('select');
    else this.refreshTools();
    this.assets.refresh();
  }
  async unlistModel(id) {
    const e = this.library.find((l) => l.id === id);
    if (!e || !window.confirm(`Remove “${e.name}” from My models? Levels that already use it keep it.`)) return;
    await ModelStore.unlist(e.id).catch(() => {});
    if (this.tool === 'm-' + e.id) this.setTool('select');
    await this.refreshLibrary();
  }

  // the model's data has to be in memory before its preview can be drawn
  async ensureModel(id) {
    if (getModel(id)) return true;
    const m = await ModelStore.get(id).catch(() => null);
    if (!m) return false;
    registerModel(id, m);
    return true;
  }
  async pickModelTool(id) {
    if (!(await this.ensureModel(id))) { this.toast('That model could not be loaded from storage', true); return; }
    this.setTool('m-' + id);
  }

  // ------------------------------------------------------------------ built-in model library + asset browser
  // assetlib.js (made by tools/bake-assets.js) is big, so it loads in the background after the editor starts. Its
  // models are ordinary 'model' objects: placing one copies it into the level, like My models, so a level carries
  // every model it uses (to its file and to LAN players). Tools 'a-<key>'.
  // (lib: an already loaded library, for testing in the preview)
  async loadAssetLib(lib = null) {
    if (!lib) try { lib = await import('./assetlib.js'); } catch (e) { console.warn('No model library', e); return; }
    const cats = lib.ASSET_CATS || [];
    const list = [];
    for (const a of lib.ASSETS || []) {
      let m;
      try { m = sanitizeModel(a.m); } catch (e) { console.warn('Library model skipped', a.key, e.message); continue; }
      const id = modelId(m);
      registerModel(id, m);
      const e = { key: a.key, name: a.name, cat: a.cat, tags: a.tags || [], src: a.src || '', collide: a.collide || 'shape', id };
      list.push(e);
      TOOL_BY_ID['a-' + a.key] = { id: 'a-' + a.key, label: a.name, place: 'model', def: { model: id, collide: e.collide } };
    }
    // the foliage brush's library plants: key -> model id, and which model ids count as trees / bushes (so the brush
    // spaces, clears and keeps them on the ground like its classic ones, however they were placed)
    this.libByKey = new Map(list.map((e) => [e.key, e.id]));
    this.folModelKind = new Map();
    for (const [sets, kind, dir] of [[LIB_TREES, 'tree', 'trees/'], [LIB_BUSHES, 'bush', 'plants/']]) {
      for (const keys of Object.values(sets)) for (const k of keys) { const id = this.libByKey.get(dir + k); if (id) this.folModelKind.set(id, kind); }
    }
    list.sort((x, y) => (cats.indexOf(x.cat) - cats.indexOf(y.cat)) || 0);
    this.assetLib = list;
    this.assetIds = new Set(list.map((e) => e.id));
    this.renderModels();
  }
  // everything the asset browser shows, in palette order, then My models, then the library by category
  assetItems() {
    const out = [];
    for (const grp of TOOLS) {
      if (grp.terrain || grp.group === 'Edit') continue;
      for (const t of grp.items) out.push({ id: t.id, name: t.label, group: grp.group, tags: [t.place, t.def?.model, t.def?.style].filter((x) => typeof x === 'string') });
    }
    for (const e of this.myModels()) out.push({ id: 'm-' + e.id, name: e.name, group: 'My models', src: e.lib ? 'Imported' : 'In this level only (import it again to keep it in My models)', removable: e.lib });
    for (const e of this.assetLib) {
      out.push({ id: 'a-' + e.key, name: e.name, group: e.cat, tags: e.tags, src: e.src, note: `Collision: ${{ shape: 'its shape', box: 'its box', none: 'none (decoration)', trunk: 'its trunk' }[e.collide] || e.collide}. Change it, or the size, in its properties once placed.` });
    }
    return out;
  }
  // Import: read the files, then a dialog to name it, pick its up axis and how tall it is, then bake and store it.
  async importModel(files) {
    this.toast('Reading the model…');
    let got;
    try { got = await readModelFiles(files); } catch (e) { this.toast(e.message, true); return; }
    const { root, missing } = got;
    const info = (upZ) => measureModel(root, upZ);
    let st = info(false);
    if (st.tris > MODEL_LIMITS.tris) {
      root.userData.revoke?.();
      this.toast(`That model has ${st.tris.toLocaleString()} triangles; the limit is ${MODEL_LIMITS.tris.toLocaleString()}. Simplify it in a 3D editor first (Blender: Decimate modifier).`, true);
      return;
    }
    // a first guess at its units: huge numbers are usually centimetres, then millimetres
    const guess = (s) => { const h = s.size[1] || Math.max(...s.size) || 1; return h > 2000 ? h / 1000 : h > 60 ? h / 100 : h; };
    const fmt = (v) => (Math.round(v * 100) / 100).toString();
    const d = this.openDialog(`<h3>Import model</h3>
      <label class="ed-sel">Name <input type="text" id="im-name" maxlength="40" value="${escapeHtml(got.name)}"></label>
      <div class="ed-note" id="im-stats"></div>
      <label class="ed-sel">Up axis <select id="im-up"><option value="y">Y is up (most files)</option><option value="z">Z is up (it imports lying on its back)</option></select></label>
      <label class="ed-num">Height in metres <input type="number" id="im-h" min="0.05" max="200" step="0.1" value="${fmt(guess(st))}"></label>
      <div class="ed-note">A door is about 2.1 m, a player 1.8 m, a house storey 3 m. You can scale each placed copy afterwards too.</div>
      ${missing.length ? `<div class="ed-note warn">Not found (pick them along with the model to include them): ${missing.map(escapeHtml).join(', ')}</div>` : ''}
      <div class="ed-row"><button id="im-ok" class="primary">Import</button><button id="im-cancel">Cancel</button></div>`);
    const stats = () => {
      const k = (+$('im-h').value || 1) / (st.size[1] || 1);
      $('im-stats').textContent = `${st.tris.toLocaleString()} triangles · ${st.meshes} mesh${st.meshes === 1 ? '' : 'es'} · ${st.textures} texture${st.textures === 1 ? '' : 's'} · ${fmt(st.size[0] * k)} × ${fmt(st.size[1] * k)} × ${fmt(st.size[2] * k)} m (width × height × depth)`;
    };
    stats();
    $('im-h').oninput = stats;
    $('im-up').onchange = () => { st = info($('im-up').value === 'z'); $('im-h').value = fmt(guess(st)); stats(); };
    d.querySelector('#im-cancel').onclick = () => { root.userData.revoke?.(); this.closeDialog(); };
    d.querySelector('#im-ok').onclick = async () => {
      let m;
      try {
        m = sanitizeModel(bakeModel(root, { name: $('im-name').value.trim() || got.name, upZ: $('im-up').value === 'z', height: clamp(+$('im-h').value || 1, 0.05, 200) }));
      } catch (e) { this.toast(e.message, true); return; }
      root.userData.revoke?.();
      const id = modelId(m);
      registerModel(id, m);
      this.closeDialog();
      try { await ModelStore.put(id, getModel(id), true); } catch (e) { this.toast(`Imported, but it could not be stored for later (${e.message || e})`, true); }
      await this.refreshLibrary();
      if (!TOOL_BY_ID['m-' + id]) { this.library.unshift({ id, name: m.name, tris: modelTris(m) }); this.renderModels(); }
      this.setTool('m-' + id);
      this.toast(`“${m.name}” is in My models (Browse assets). Click the ground to place it.`);
    };
  }

  // Changes brush size / strength (from keys or the wheel) and keeps the sliders in step.
  setBrush(key, v) {
    const el = $(key === 'radius' ? 'ed-radius' : 'ed-strength');
    v = key === 'radius' ? clamp(Math.round(v * 2) / 2, 1, 96) : clamp(Math.round(v * 10) / 10, 0.2, 10);
    el.value = v; el.oninput();
  }

  // about 15 % per step, at least 0.1
  stepStrength(dir) {
    const v = this.brush.strength;
    this.setBrush('strength', dir > 0 ? Math.max(v * 1.15, v + 0.1) : Math.min(v / 1.15, v - 0.1));
  }

  pickSurface(name) {
    this.paintSurface = name;
    const list = this.selection.filter((o) => OBJ_TYPES[o.type].surface && o.surface !== name);
    if (list.length) {
      this.checkpoint();
      for (const o of list) { o.surface = name; this.rebuildObject(o, false); }
      this.updateSelBox(); this.refreshProps();
    }
    if (TOOL_BY_ID[this.tool].place) this.setTool(this.tool);
    this.refreshTools();
  }

  command(c) {
    switch (c) {
      case 'new': this.dialogNew(); break;
      case 'bg': this.dialogBackground(); break;
      case 'buried': this.removeBuriedSpawns(); break;
      case 'open': this.dialogOpen(); break;
      case 'save': this.save(); break;
      case 'import': if (this.confirmDiscard()) $('ed-file').click(); break;
      case 'export': this.exportFile(); break;
      case 'undo': this.undo(); break;
      case 'redo': this.redo(); break;
      case 'play': this.onPlay?.(cloneLevel(this.level)); break;
      case 'exit': if (this.confirmDiscard()) this.onExit?.(); break;
    }
  }

  setTool(id) {
    if (!TOOL_BY_ID[id]) return;
    this.tool = id;
    this.drag = null; this.gdrag = null;
    const t = TOOL_BY_ID[id];
    if (this.ghostObj) { this.scene.remove(this.ghostObj); disposeGroup(this.ghostObj); this.ghostObj = null; }
    if (t.place) {
      // the piece itself follows the cursor, with its bounding box
      const o = this.newObject(t, 0, 0, 0);
      const g = buildView(o);
      const box = new THREE.Box3().setFromObject(g);
      if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 0.9, 0), new THREE.Vector3(1, 1.8, 1));
      this.ghostBox = box;
      g.visible = false; this.ghostObj = g; this.scene.add(g);
    }
    this.refreshTools();
    this.refreshStatus();
  }

  refreshTools() {
    document.querySelectorAll('#ed-tools [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === this.tool));
    // the Browse button names the piece being placed
    const placing = TOOL_BY_ID[this.tool]?.place ? TOOL_BY_ID[this.tool].label : null, br = $('ed-browse');
    if (br) { br.classList.toggle('active', !!placing); br.querySelector('span').textContent = placing ? `Placing: ${placing}` : 'Browse assets…'; }
    document.querySelectorAll('#ed-tools [data-kind]').forEach((b) => b.classList.toggle('active', +b.dataset.kind === this.brush.kind));
    document.querySelectorAll('#ed-tools [data-flat]').forEach((b) => b.classList.toggle('active', b.dataset.flat === this.brush.flatFrom));
    document.querySelectorAll('#ed-tools [data-surf]').forEach((b) => b.classList.toggle('active', b.dataset.surf === this.paintSurface));
    const t = TOOL_BY_ID[this.tool];
    $('ed-brush').classList.toggle('hidden', !t.brush);
    // block surfaces colour shapes, not the ground: out of the way while a terrain brush is picked (Paint has its own
    // ground types), so the two lists can't be mixed up
    $('ed-surfaces').classList.toggle('ed-off', !!t.brush);
    if (t.brush) document.querySelector('#ed-brush .ed-mode-desc').innerHTML = `<b>${t.label}</b>: ${escapeHtml(t.desc)}`;
    document.querySelectorAll('#ed-brush .ed-flat').forEach((e) => e.classList.toggle('hidden', this.tool !== 'flatten'));
    document.querySelector('#ed-brush .ed-flatfixed').classList.toggle('hidden', this.tool !== 'flatten' || this.brush.flatFrom !== 'fixed');
    document.querySelector('#ed-brush .ed-kinds').classList.toggle('hidden', this.tool !== 'paint');
    document.querySelectorAll('#ed-tools [data-plant]').forEach((b) => b.classList.toggle('active', b.dataset.plant === this.brush.plant));
    document.querySelectorAll('#ed-brush .ed-foliage').forEach((e) => e.classList.toggle('hidden', this.tool !== 'foliage'));
    document.querySelector('#ed-brush .ed-treestyle').classList.toggle('hidden', this.tool !== 'foliage' || !PLANT_KINDS[this.brush.plant].includes('tree'));
    document.querySelector('#ed-brush .ed-bushstyle').classList.toggle('hidden', this.tool !== 'foliage' || !PLANT_KINDS[this.brush.plant].includes('bush'));
  }

  refreshProps() {
    const el = $('ed-props'), o = this.sel;
    if (!o) {
      el.innerHTML = `<h5>Selection</h5><div class="ed-note">Nothing selected. Use <b>Select / move</b> (V) and click an object, or drag a box over several.</div>`;
      return;
    }
    if (this.selection.length > 1) {
      const count = new Map();
      for (const x of this.selection) {
        const name = x.type === 'house' ? 'Building' : x.type === 'spawn' ? `Spawn · ${TEAM_LABEL[x.team]}` : OBJ_TYPES[x.type].label;
        count.set(name, (count.get(name) || 0) + 1);
      }
      el.innerHTML = `<h5>${this.selection.length} objects selected</h5>
        <div class="ed-note">${[...count].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${c} × ${escapeHtml(n)}`).join(' · ')}</div>
        <div class="ed-note">Drag any of them, or the gizmo, to move them together. Shift-click adds or removes one, Shift-drag adds a box. Surfaces colour every shape in the group.</div>
        <div class="ed-row"><button data-act="rot">Rotate <kbd>R</kbd></button><button data-act="ground">To ground <kbd>G</kbd></button></div>
        <div class="ed-row"><button data-act="dup">Duplicate <kbd>Ctrl D</kbd></button><button data-act="del" class="danger">Delete <kbd>Del</kbd></button></div>
        <button data-act="none">Deselect <kbd>Esc</kbd></button>`;
      el.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => (b.dataset.act === 'none' ? this.select(null) : this.action(b.dataset.act)); });
      return;
    }
    const T = OBJ_TYPES[o.type];
    const numIn = (key, label, step, min, max) => `<label class="ed-num">${label}<input type="number" data-k="${key}" step="${step}" min="${min}" max="${max}" value="${+(+o[key]).toFixed(2)}"></label>`;
    const title = o.type === 'house' ? `${modelLabel(o.model)} building` : o.type === 'model' ? (this.level.models[o.model]?.name || 'Missing model') : T.label;
    let h = `<h5>${escapeHtml(title)}${o.type === 'spawn' ? ` · ${TEAM_LABEL[o.team]}` : ''}</h5><div class="ed-props-grid">`;
    h += numIn('x', 'X', 0.5, -999, 999) + numIn('y', o.type === 'water' ? 'Y (surface)' : 'Y (bottom)', 0.1, -20, 80) + numIn('z', 'Z', 0.5, -999, 999);
    h += `<label class="ed-num">Turn °<input type="number" data-k="rotdeg" step="${this.turnStep}" min="-360" max="720" value="${Math.round((+o.rot || 0) * 90)}"></label>`;
    for (const [key, [a, b]] of Object.entries(T.fields)) h += numIn(key, fieldLabel(o, key), T.ints?.includes(key) ? 1 : 0.1, a, b);
    h += '</div>';
    for (const [key, list] of Object.entries(T.choice || {})) {
      const label = key === 'model' ? (o.type === 'house' || o.type === 'car' ? 'Model' : 'Look') : key === 'style' ? 'Kind' : key === 'collide' ? 'Collision' : 'Colour';
      const name = (v) => (key === 'model' ? (o.type === 'car' ? CHOICE_LABEL.carModel[v] : modelLabel(v)) : CHOICE_LABEL[key]?.[v] || v);
      h += `<label class="ed-sel">${label} <select data-k="${key}">${list.map((v) => `<option value="${v}"${v === o[key] ? ' selected' : ''}>${escapeHtml(name(v))}</option>`).join('')}</select></label>`;
    }
    if (T.surface) {
      const label = ['house', 'container', 'car', 'tank'].includes(o.type) ? 'Colour' : 'Surface';
      const names = T.surfaceAuto ? ['', ...SURFACE_NAMES] : SURFACE_NAMES;
      const sw = (n) => (n ? `<i style="background:${SURFACES[n].base}"></i>` : '<i class="auto">A</i>');
      h += `<div class="ed-sel">${label} <div class="ed-swatches small">${names.map((n) => `<button data-surface="${n}" title="${n || 'the model’s own colour'}" class="${n === o.surface ? 'active' : ''}">${sw(n)}</button>`).join('')}</div><small>${escapeHtml(o.surface || 'model’s own colour')}</small></div>`;
    }
    if (T.design) {
      h += `<button data-act="design" class="primary" title="Every door and window on every side and floor, the floor height, and a code to copy the building into another one or share it">Design building…</button>`;
      if (o.design) h += `<div class="ed-note">Custom layout: doors and windows are set in the designer.</div>`;
    }
    if (T.doors && !o.design) {
      h += `<div class="ed-sel">Doorways (ground floor)<div class="ed-checks">${[['f', 'Front'], ['b', 'Back'], ['l', 'Left'], ['r', 'Right']].map(([c, n]) => `<label class="check"><input type="checkbox" data-door="${c}"${o.doors.includes(c) ? ' checked' : ''}> ${n}</label>`).join('')}</div></div>`;
    }
    if (T.flags?.includes('roof')) h += `<label class="check"><input type="checkbox" data-k="roof"${o.roof ? ' checked' : ''}> Roof access (parapet and outside stairs)</label>`;
    if (T.team) h += `<label class="ed-sel">Team <select data-k="team">${['Blue (west)', 'Opfor (east)', 'Neutral (anyone, after the start)'].map((t, i) => `<option value="${i}"${(o.team || 0) === i ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
    if (T.text) h += `<label class="ed-sel">Text <input type="text" data-k="text" maxlength="40" value="${escapeHtml(o.text || '')}"></label>`;
    if (o.type === 'water') h += `<div class="ed-note">Water is only a surface: dig the terrain below it, and keep players out with walls or cliffs if it should not be crossed.</div>`;
    if (o.type === 'model') {
      const m = this.level.models[o.model];
      h += m ? `<div class="ed-note">${r2((m.bb[3] - m.bb[0]) * o.scale)} × ${r2((m.bb[4] - m.bb[1]) * o.scale)} × ${r2((m.bb[5] - m.bb[2]) * o.scale)} m · ${modelTris(m).toLocaleString()} triangles. <b>Its shape</b> collides in 25 cm blocks: walls, floors and roofs work, doorways must be at least 1 m wide. Test-play to check it.</div>`
        : `<div class="ed-note warn">This level's copy of the model is missing. Delete it, or import the model again and place that.</div>`;
    }
    if (o.type === 'house') h += `<div class="ed-note">The front starts facing north (−Z); R turns it by the top bar's Turn step, or type the angle above. Floors are 3.2 m high. Every model has the same collision.</div>`;
    h += `<div class="ed-row"><button data-act="rot">Rotate <kbd>R</kbd></button><button data-act="ground">To ground <kbd>G</kbd></button></div>
      <button data-act="level" title="Sets the terrain under the object (and 1 m around it) to its bottom height">Level the ground under it <kbd>L</kbd></button>
      <div class="ed-row"><button data-act="dup">Duplicate <kbd>Ctrl D</kbd></button><button data-act="del" class="danger">Delete <kbd>Del</kbd></button></div>`;
    el.innerHTML = h;
    let pending = true;
    const commit = () => {
      Object.assign(o, sanitizeObject(o, this.level));
      this.rebuildObject(o);
      this.refreshStatus();
    };
    el.querySelectorAll('[data-k]').forEach((inp) => {
      inp.onfocus = () => { pending = true; };
      const apply = () => {
        if (pending) { this.checkpoint(); pending = false; }
        const k = inp.dataset.k;
        if (inp.type === 'checkbox') o[k] = inp.checked ? 1 : 0;
        else if (k === 'team') o.team = +inp.value;
        else if (k === 'text') o.text = inp.value.slice(0, 40);
        else if (k === 'rotdeg') { if (inp.value !== '' && Number.isFinite(+inp.value)) o.rot = normRot(+inp.value / 90); }
        else if (inp.tagName === 'SELECT') o[k] = inp.value;
        else if (inp.value !== '' && Number.isFinite(+inp.value)) o[k] = +inp.value;
        commit();
      };
      inp.oninput = apply;
      inp.onchange = () => { apply(); this.refreshProps(); };
    });
    el.querySelectorAll('[data-door]').forEach((inp) => {
      inp.onchange = () => {
        this.checkpoint();
        o.doors = [...el.querySelectorAll('[data-door]')].filter((c) => c.checked).map((c) => c.dataset.door).join('');
        commit();
      };
    });
    el.querySelectorAll('[data-surface]').forEach((b) => { b.onclick = () => { this.checkpoint(); o.surface = b.dataset.surface; commit(); this.refreshProps(); }; });
    el.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => this.action(b.dataset.act); });
  }

  // Acts on the whole selection (one piece or a group).
  action(a) {
    const list = this.selection;
    if (!list.length) return;
    if (a === 'design') { if (this.sel?.type === 'house') this.dialogDesign(this.sel); return; }
    if (a === 'del') { this.checkpoint(); this.removeObjects([...list]); return; }
    if (a === 'dup') {
      this.checkpoint();
      const copies = list.map((o) => {
        const c = { ...o, x: o.x + 1, z: o.z + 1 }; delete c._view;
        if (c.seed !== undefined) c.seed = Math.floor(Math.random() * 1e6);
        this.level.objects.push(c); this.buildObjectView(c);
        return c;
      });
      this.setSelection(copies, copies[list.indexOf(this.sel)]); this.refreshStatus();
      return;
    }
    this.checkpoint();
    const shift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    // a group turns as one round its middle (rot + 1 turns a piece +90 degrees about y: x, z -> z, -x). R turns by the
    // top bar's turn step, Shift+R back the other way
    const turn = (shift ? -1 : 1) * this.turnStep, tc = Math.cos(turn * Math.PI / 180), ts = Math.sin(turn * Math.PI / 180);
    let cx = 0, cz = 0;
    if (a === 'rot' && list.length > 1) {
      for (const o of list) { cx += o.x; cz += o.z; }
      cx = Math.round(cx / list.length * 2) / 2; cz = Math.round(cz / list.length * 2) / 2;   // pivot on 0.5 m whatever the snap step
    }
    for (const o of list) {
      if (a === 'level') {
        // flatten the terrain under the object's footprint (+1 m) to its bottom, so buildings sit flush on slopes
        const L = this.level, b = this.objBox(o), { nx, nz } = gridOf(L);
        const i0 = Math.max(0, Math.floor((b.min.x + L.w / 2 - 1) / CELL)), i1 = Math.min(nx - 1, Math.floor((b.max.x + L.w / 2 + 1) / CELL));
        const j0 = Math.max(0, Math.floor((b.min.z + L.d / 2 - 1) / CELL)), j1 = Math.min(nz - 1, Math.floor((b.max.z + L.d / 2 + 1) / CELL));
        const y = clamp(Q(o.y), H_MIN, H_MAX);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) L.h[j * nx + i] = y;
        if (i1 >= i0 && j1 >= j0) this.touchTerrain(i0, j0, i1, j1);
        o.y = y;
        continue;
      }
      if (a === 'rot') {
        o.rot = normRot((+o.rot || 0) + turn / 90);
        if (list.length > 1) { const dx = o.x - cx, dz = o.z - cz; o.x = r2(cx + dx * tc + dz * ts); o.z = r2(cz - dx * ts + dz * tc); }
      }
      if (a === 'ground') { const y = this.terrainY(o.x, o.z); if (y !== null) o.y = y; }
      if (a === 'up') o.y += shift ? 1 : 0.1;
      if (a === 'down') o.y -= shift ? 1 : 0.1;
      o.y = r2(o.y);
      Object.assign(o, sanitizeObject(o, this.level));
    }
    if (a === 'level') {
      // other pieces resting on the levelled ground stay on it
      this.followers = this.restingObjects();
      for (const o of list) this.followers.delete(o);
      this.flushTerrain(true);
      this.followers = null;
    }
    for (const o of list) this.rebuildObject(o, false);
    this.updateSelBox();
    this.refreshProps();
  }

  // Spawns below the ground at their x/z, i.e. inside the terrain, where a player would spawn stuck or fall through.
  // The ground is the top of the terrain cell there, which is what the game collides with (solid down to the terrain
  // base); the drawn surface is smoothed up to ~0.4 m off it on slopes, so it would flag spawns that are fine.
  buriedSpawns() {
    return this.level.objects.filter((o) => {
      if (o.type !== 'spawn') return false;
      const top = this.terrainY(o.x, o.z) ?? this.groundY(o.x, o.z);
      return top !== null && o.y < top - BURIED_TOL;
    });
  }
  removeBuriedSpawns() {
    const list = this.buriedSpawns();
    if (!list.length) { this.toast('No spawns are below the ground'); return; }
    this.checkpoint();
    this.removeObjects(list);
    const blue = list.filter((o) => !o.team).length, opfor = list.filter((o) => o.team === 1).length, neutral = list.length - blue - opfor;
    const which = [blue && `${blue} Blue`, opfor && `${opfor} Opfor`, neutral && `${neutral} Neutral`].filter(Boolean).join(', ');
    this.toast(`Removed ${list.length} spawn${list.length === 1 ? '' : 's'} below the ground (${which}). Ctrl+Z brings them back.`);
  }

  refreshStatus() {
    if (!this.level) return;
    const L = this.level, objs = L.objects;
    const sa = objs.filter((o) => o.type === 'spawn' && o.team === 0).length, sb = objs.filter((o) => o.type === 'spawn' && o.team === 1).length, sn = objs.filter((o) => o.type === 'spawn' && o.team === 2).length;
    $('ed-size').textContent = `${L.w} × ${L.d} m`;
    const t = TOOL_BY_ID[this.tool];
    const hint = t.brush ? `Hold left mouse to ${this.tool === 'paint' ? 'paint' : this.tool === 'foliage' ? 'scatter plants (Shift: clear them)' : this.tool}${this.tool === 'raise' || this.tool === 'lower' ? ' (Shift: the opposite)' : ''} · Ctrl+wheel size · Shift+wheel strength`
      : t.place ? `Click to place ${t.label.toLowerCase()} · R rotates the next one · Esc to stop placing`
      : 'Click to select · drag empty ground to box-select (Shift adds) · drag to move · gizmo: arrows one axis, square across the ground · R rotate · G to ground · L level under it · PgUp/PgDn height · Del delete · Ctrl+D duplicate';
    $('ed-status').innerHTML = `<span>${escapeHtml(hint)}</span><span>Right-drag orbit · middle-drag pan · wheel zoom · WASD move</span>`
      + `<span class="${sa ? '' : 'warn'}">Blue spawns ${sa}</span><span class="${sb ? '' : 'warn'}">Opfor spawns ${sb}</span>${sn ? `<span>Neutral spawns ${sn}</span>` : ''}<span>${objs.length} objects${L.grass?.length ? ` · ${L.grass.length} grass` : ''}</span><span id="ed-pos"></span>`;
    this._posText = '';
  }

  toast(msg, bad) {
    const el = $('ed-toast');
    el.textContent = msg; el.classList.toggle('bad', !!bad);
    el.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => el.classList.remove('show'), bad ? 4000 : 1800);
  }

  // ------------------------------------------------------------------ dialogs
  openDialog(html) {
    const d = $('ed-dialog');
    d.innerHTML = `<div class="ed-dlg">${html}</div>`;
    d.classList.remove('hidden');
    return d;
  }
  closeDialog() { $('ed-dialog').classList.add('hidden'); $('ed-dialog').classList.remove('dock'); $('ed-dialog').innerHTML = ''; this.designer = null; }

  // ------------------------------------------------------------------ building designer
  // Docked at the bottom so the building stays in view; every change rebuilds it live. One undo step for the whole
  // session (Cancel puts it back as it was). Works on o.design (see level.js sanitizeDesign). Front / Back / Left /
  // Right show one side and floor at a time as seen from outside: drag an opening to move it, double-click the wall to
  // add a window. Plan shows the floor from above, front at the bottom: drag across the floor to draw an interior wall,
  // drag a wall to slide it or its round ends to stretch it, double-click a wall for a doorway. The selected interior
  // wall's openings are edited in the elevation under the plan, like a side's.
  dialogDesign(o) {
    this.checkpoint();
    const before = JSON.parse(JSON.stringify({ ...o, _view: undefined }));
    if (!o.design) { o.design = defaultDesign(o); this.refreshProps(); }
    const st = this.designer = { o, side: 'f', floor: 0, sel: -1, wall: -1, draft: null };
    const SIDE_NAMES = { f: 'Front', b: 'Back', l: 'Left', r: 'Right' };
    const d = this.openDialog('<div id="bd"></div>');
    d.classList.add('dock');
    const num = (v, a, b) => Math.max(a, Math.min(b, v));
    const plan = () => st.side === 'plan';
    // Floors past the end of a list repeat its last one. Before any edit every floor up to the top gets its own copy
    // of what it shows, so changing one floor never moves the ones above it (issue #6); "Same on all floors above"
    // is the way to copy a floor upwards.
    const spread = (fl) => { while (fl.length < Math.max(o.floors, st.floor + 1)) fl.push(JSON.parse(JSON.stringify(fl[fl.length - 1]))); return fl; };
    // interior walls of a floor; ownIw gives every floor its own copy first
    const iwFloors = () => o.design.iw || [[]];
    const iwOf = (f = st.floor) => { const fl = iwFloors(); return fl[Math.min(f, fl.length - 1)]; };
    const ownIw = () => {
      if (!o.design.iw) o.design.iw = [[]];
      return spread(o.design.iw)[st.floor];
    };
    const wallOf = () => (plan() && st.wall >= 0 ? iwOf()[st.wall] || null : null);
    const wallLen = (q) => Math.abs(q.x2 - q.x1) * o.w + Math.abs(q.z2 - q.z1) * o.d;     // metres
    const lenOf = () => (plan() ? (wallOf() ? wallLen(wallOf()) : 1) : st.side === 'f' || st.side === 'b' ? o.w : o.d);
    const floorsOf = () => (plan() ? iwFloors() : o.design.s[st.side]);
    const listOf = (f = st.floor) => { if (plan()) return wallOf()?.ops || []; const fl = floorsOf(); return fl[Math.min(f, fl.length - 1)]; };
    const maxOps = () => (plan() ? DESIGN_LIMITS.iwOps : DESIGN_LIMITS.ops);
    // the list being edited (every floor gets its own copy first, see spread)
    const own = () => {
      if (plan()) return ownIw()[st.wall].ops;
      return spread(floorsOf())[st.floor];
    };
    // Openings on one wall may not overlap or stack (issue #8): world.wall cuts them out one after another, so two
    // over each other make a broken wall. Each keeps GAP of wall to its neighbours and stays END clear of the wall's
    // ends (outside walls: past the 0.3 m corner, as the kit clamps them).
    const GAP = 0.1, endOf = () => (plan() ? 0.05 : 0.35);
    // the nearest centre to x (metres along the wall) where an opening w wide fits among the others in list (skip: its
    // own index), or null if there is no room for it
    const fitAt = (list, skip, w, x, len = lenOf(), end = endOf()) => {
      const lo = end + w / 2, hi = len - end - w / 2;
      const blocked = list.filter((_, i) => i !== skip).map((p) => [p.p * len - p.w / 2 - GAP - w / 2, p.p * len + p.w / 2 + GAP + w / 2]).sort((a, b) => a[0] - b[0]);
      const free = []; let c = lo;
      for (const [a, b] of blocked) { if (a > c - 1e-6) free.push([c, Math.min(a, hi)]); c = Math.max(c, b); }
      free.push([c, hi]);
      let best = null;
      for (const [a, b] of free) {
        if (b < a - 1e-6) continue;
        const v = num(x, a, Math.max(a, b));
        if (best === null || Math.abs(v - x) < Math.abs(best - x)) best = v;
      }
      return best;
    };
    // the indices of openings that overlap one kept before them (doors first): the kit leaves those out
    const clashes = (list, len = lenOf()) => {
      const kept = [], out = new Set();
      for (const i of list.map((_, i) => i).sort((a, b) => (list[b].b < 0.05) - (list[a].b < 0.05))) {
        const p = list[i];
        if (kept.some((k) => Math.abs(k.p - p.p) * len < (k.w + p.w) / 2 - 1e-3)) out.add(i); else kept.push(p);
      }
      return out;
    };
    // a copy of list with only the openings that fit (doors first, then windows in order; ones that don't fit where
    // they are move to the nearest room)
    const fitted = (list, len = lenOf(), end = endOf()) => {
      const out = [];
      for (const p of [...list.filter((q) => q.b < 0.05), ...list.filter((q) => q.b >= 0.05)]) {
        const x = fitAt(out, -1, p.w, p.p * len, len, end);
        if (x !== null) out.push({ ...p, p: Math.round(x / len * 1000) / 1000 });
      }
      return out;
    };
    const noRoom = () => this.toast('No room for that on this wall', true);
    // a second press on the same thing soon after the first (the designer redraws itself on a press, so the browser's
    // own dblclick, which needs both clicks on one element, never fires)
    let lastTap = null;
    const tappedTwice = (key) => {
      const now = performance.now(), twice = lastTap && lastTap.key === key && now - lastTap.t < 450;
      lastTap = twice ? null : { key, t: now };
      return twice;
    };
    const apply = (redraw = true) => {
      // the building was deleted (the selection panel stays usable beside the designer): nothing left to design
      if (!this.level.objects.includes(o)) { this.closeDialog(); this.refreshProps(); return; }
      Object.assign(o, sanitizeObject(o, this.level));
      this.rebuildObject(o);
      if (redraw) render();
    };

    // ---- plan view: from above with the front at the bottom, as you see it facing the front (so the building's left
    // is on the right). Positions are fractions of the outside size: x from the building's left, z from its front.
    const T_OUT = 0.3, IW_HALF = 0.075, SNAP = 0.25, BODY = 0.3;
    const planScale = () => Math.min(480 / o.w, 260 / o.d);
    const toSvg = (fx, fz, sc) => [(1 - fx) * o.w * sc, (1 - fz) * o.d * sc];
    const snap = (f, size, pad) => num(Math.round(f * size / SNAP) * SNAP, pad, size - pad) / size;
    // an interior wall runs along x (across) or along z; p = 0 is at its left as you look at it from the front (walls
    // across) or from the building's right (walls along), which is how the elevation shows it
    const across = (q) => q.z1 === q.z2;
    const normWall = (q) => {
      const ax = Math.abs(q.x2 - q.x1) * o.w >= Math.abs(q.z2 - q.z1) * o.d;
      if (ax) q.z2 = q.z1; else q.x2 = q.x1;
      if (ax ? q.x1 < q.x2 : q.z1 < q.z2) {
        [q.x1, q.x2, q.z1, q.z2] = [q.x2, q.x1, q.z2, q.z1];
        for (const p of q.ops) p.p = Math.round((1 - p.p) * 1000) / 1000;
      }
      return q;
    };
    // where the stairs keep interior walls out (map_kit.js house records it), as fractions; cached per shape
    let stairsKey = '', stairsArea = [];
    const stairs = () => {
      const key = [o.w, o.d, o.floors, o.roof, o.doors, o.design.fh].join('|');
      if (key === stairsKey) return stairsArea;
      const g = new THREE.Group(), w = sinkWorld(g);
      try { placeObject(w, { ...o, x: 0, y: 0, z: 0, rot: 0 }, { editor: true }); } catch { /* shown without stairs */ }
      const rec = w.buildings.find((b) => b.keepOut);
      disposeGroup(g);
      stairsKey = key;
      return (stairsArea = (rec?.keepOut || []).map(([x0, z0, x1, z1]) => [x0 / o.w + 0.5, z0 / o.d + 0.5, x1 / o.w + 0.5, z1 / o.d + 0.5]));
    };
    // Which parts of floor f can be reached on foot (a 0.25 m grid): from the outside doors on the ground floor, from
    // the stairs above it. Interior walls block a body's width round them except at doorways wide enough to pass;
    // the stairs area always counts as open (the kit cuts walls there).
    const reach = (f) => {
      const G = 0.25, nx = Math.max(1, Math.round(o.w / G)), nz = Math.max(1, Math.round(o.d / G)), n = nx * nz;
      const open = new Uint8Array(n), seen = new Uint8Array(n), area = stairs();
      const inStairs = (mx, mz) => area.some(([a, b, c, e]) => mx >= a * o.w && mx <= c * o.w && mz >= b * o.d && mz <= e * o.d);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const mx = (i + 0.5) * G, mz = (j + 0.5) * G;
        if (mx > T_OUT && mx < o.w - T_OUT && mz > T_OUT && mz < o.d - T_OUT) open[j * nx + i] = 1;
      }
      for (const q of iwOf(f)) {
        const ax = across(q), c = ax ? q.z1 * o.d : q.x1 * o.w, s1 = ax ? q.x1 * o.w : q.z1 * o.d, s2 = ax ? q.x2 * o.w : q.z2 * o.d;
        const lo = Math.min(s1, s2), hi = Math.max(s1, s2);
        const gaps = q.ops.filter((p) => p.b < 0.05 && p.t >= 1.8).map((p) => { const m = s1 + (s2 - s1) * p.p; return [m - p.w / 2 + BODY, m + p.w / 2 - BODY]; });
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
          const mx = (i + 0.5) * G, mz = (j + 0.5) * G, s = ax ? mx : mz, perp = ax ? mz : mx;
          if (Math.abs(perp - c) >= IW_HALF + BODY || s < lo - BODY || s > hi + BODY || inStairs(mx, mz)) continue;
          if (gaps.some(([g0, g1]) => s >= g0 && s <= g1)) continue;
          open[j * nx + i] = 0;
        }
      }
      const queue = [];
      const start = (mx, mz) => { const i = Math.floor(mx / G), j = Math.floor(mz / G), k = j * nx + i; if (i >= 0 && j >= 0 && i < nx && j < nz && open[k] && !seen[k]) { seen[k] = 1; queue.push(k); } };
      if (f === 0) {
        // the outside doors: cells just inside each one (see the side conventions in level.js / map_kit.js house)
        const at = { f: (p) => [(1 - p) * o.w, T_OUT + 0.1, 'x'], b: (p) => [p * o.w, o.d - T_OUT - 0.1, 'x'], l: (p) => [T_OUT + 0.1, p * o.d, 'z'], r: (p) => [o.w - T_OUT - 0.1, (1 - p) * o.d, 'z'] };
        for (const ch of DESIGN_SIDES) for (const p of o.design.s[ch][0]) {
          if (p.b >= 0.05) continue;
          const [mx, mz, axis] = at[ch](p.p);
          for (let u = -p.w / 2 + BODY; u <= p.w / 2 - BODY + 1e-6; u += G / 2) start(axis === 'x' ? mx + u : mx, axis === 'z' ? mz + u : mz);
        }
      } else {
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (inStairs((i + 0.5) * G, (j + 0.5) * G)) start((i + 0.5) * G, (j + 0.5) * G);
      }
      while (queue.length) {
        const k = queue.pop(), i = k % nx, j = (k - i) / nx;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + a, jj = j + b, kk = jj * nx + ii;
          if (ii >= 0 && jj >= 0 && ii < nx && jj < nz && open[kk] && !seen[kk]) { seen[kk] = 1; queue.push(kk); }
        }
      }
      let lost = 0, stairsSeen = false;
      for (let k = 0; k < n; k++) {
        if (open[k] && !seen[k]) lost++;
        if (seen[k] && inStairs((k % nx + 0.5) * G, (Math.floor(k / nx) + 0.5) * G)) stairsSeen = true;
      }
      return { nx, nz, G, open, seen, lost: lost * G * G, started: seen.some((v) => v), stairsSeen };
    };
    // the plan's contents (the <svg> itself stays put while dragging, so its pointer capture holds)
    const planInner = (R) => {
      const sc = planScale(), W = o.w * sc, H = o.d * sc, t = T_OUT * sc;
      let h = `<rect class="outer" x="0" y="0" width="${W}" height="${H}"/><rect class="floor" x="${t}" y="${t}" width="${W - 2 * t}" height="${H - 2 * t}"/>`;
      // floor area nobody can get to (runs of grid cells along each row)
      if (R) for (let j = 0; j < R.nz; j++) {
        for (let i = 0; i < R.nx; i++) {
          const k = j * R.nx + i;
          if (!R.open[k] || R.seen[k]) continue;
          let e = i; while (e + 1 < R.nx && R.open[k + e + 1 - i] && !R.seen[k + e + 1 - i]) e++;
          const [x0, y0] = toSvg((e + 1) * R.G / o.w, (j + 1) * R.G / o.d, sc);
          h += `<rect class="lost" x="${x0}" y="${y0}" width="${(e + 1 - i) * R.G * sc}" height="${R.G * sc}"/>`;
          i = e;
        }
      }
      for (const [a, b, c, e] of stairs()) {
        const [x0, y0] = toSvg(Math.min(1, c), Math.min(1, e), sc), [x1, y1] = toSvg(Math.max(0, a), Math.max(0, b), sc);
        h += `<rect class="stairs" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/><text class="lbl" x="${(x0 + x1) / 2}" y="${(y0 + y1) / 2 + 4}">stairs</text>`;
      }
      // this floor's outside doors and windows, on the outline
      for (const ch of DESIGN_SIDES) {
        const fl = o.design.s[ch];
        for (const p of fl[Math.min(st.floor, fl.length - 1)]) {
          const cls = p.b < 0.05 ? 'door' : 'win', w = p.w * sc;
          if (ch === 'f') h += `<rect class="${cls}" x="${p.p * W - w / 2}" y="${H - t}" width="${w}" height="${t}"/>`;
          if (ch === 'b') h += `<rect class="${cls}" x="${(1 - p.p) * W - w / 2}" y="0" width="${w}" height="${t}"/>`;
          if (ch === 'l') h += `<rect class="${cls}" x="${W - t}" y="${(1 - p.p) * H - w / 2}" width="${t}" height="${w}"/>`;
          if (ch === 'r') h += `<rect class="${cls}" x="0" y="${p.p * H - w / 2}" width="${t}" height="${w}"/>`;
        }
      }
      // interior walls (a wide invisible strip over each makes thin ones easy to grab), their openings, and the ends of
      // the selected one
      const th = Math.max(4, 2 * IW_HALF * sc);
      const wallRect = (q, cls, extra = '', grow = 0) => {
        const [xa, ya] = toSvg(q.x1, q.z1, sc), [xb, yb] = toSvg(q.x2, q.z2, sc), tt = th + grow;
        return across(q) ? `<rect class="${cls}" ${extra} x="${Math.min(xa, xb)}" y="${ya - tt / 2}" width="${Math.abs(xb - xa)}" height="${tt}"/>`
          : `<rect class="${cls}" ${extra} x="${xa - tt / 2}" y="${Math.min(ya, yb)}" width="${tt}" height="${Math.abs(yb - ya)}"/>`;
      };
      iwOf().forEach((q, i) => {
        h += wallRect(q, `iw${i === st.wall ? ' sel' : ''}`);
        const [xa, ya] = toSvg(q.x1, q.z1, sc), [xb, yb] = toSvg(q.x2, q.z2, sc);
        for (const p of q.ops) {
          const cx = xa + (xb - xa) * p.p, cy = ya + (yb - ya) * p.p, w = p.w * sc, cls = p.b < 0.05 ? 'door' : 'win';
          h += across(q) ? `<rect class="${cls} op" x="${cx - w / 2}" y="${cy - th / 2}" width="${w}" height="${th}"/>` : `<rect class="${cls} op" x="${cx - th / 2}" y="${cy - w / 2}" width="${th}" height="${w}"/>`;
        }
        h += wallRect(q, 'hit', `data-iw="${i}"`, 10);
      });
      const q = wallOf();
      if (q) for (const e of [1, 2]) { const [x, y] = toSvg(q['x' + e], q['z' + e], sc); h += `<circle class="end" data-end="${e}" cx="${x}" cy="${y}" r="6"/>`; }
      if (st.draft) h += wallRect(st.draft, 'draft');
      return h;
    };

    const render = () => {
      const D = o.design, fh = D.fh;
      st.floor = Math.min(st.floor, o.floors - 1);
      if (plan() && st.wall >= iwOf().length) st.wall = -1;
      const fl = floorsOf(), list = listOf(), len = lenOf(), q = list[st.sel];
      const inherited = st.floor >= fl.length ? Math.min(st.floor, fl.length - 1) : -1;
      const floorOpts = Array.from({ length: o.floors }, (_, f) => `<option value="${f}"${f === st.floor ? ' selected' : ''}>${f ? 'Floor ' + (f + 1) : 'Ground floor'}</option>`).join('');
      const tabs = [...Object.entries(SIDE_NAMES), ['plan', 'Plan']].map(([k, n]) => `<button data-side="${k}" class="${k === st.side ? 'active' : ''}"${k === 'plan' ? ' title="Interior walls and doorways, floor by floor, seen from above"' : ''}>${n}</button>`).join('');
      const repeats = inherited >= 0 ? ` This floor repeats ${inherited ? 'floor ' + (inherited + 1) : 'the ground floor'}: changing it gives it its own layout.` : '';
      // the elevation: a side, or in the plan the selected interior wall
      const wq = wallOf(), showElev = !plan() || wq;
      let elev = '';
      if (showElev) {
        const W = 480, sc = W / len, H = Math.max(60, Math.min(200, fh * sc)), scY = H / fh, bad = clashes(list, len);
        const rects = list.map((p, i) => {
          const x = (p.p * len - p.w / 2) * sc, y = H - p.t * scY, w = p.w * sc, h = (p.t - p.b) * scY;
          return `<rect data-op="${i}" x="${x}" y="${y}" width="${w}" height="${h}" class="${p.b < 0.05 ? 'door' : 'win'}${bad.has(i) ? ' clash' : ''}${i === st.sel ? ' sel' : ''}"/>`;
        }).join('');
        const clashNote = bad.size ? `<div class="ed-note"><span class="warn">Red: overlaps another opening and is left out of the building. Move it, or press Tidy up.</span> <button id="bd-tidy">Tidy up</button></div>` : '';
        const wins = list.filter((p) => p.b >= 0.05).length;
        const doorOff = !plan() && st.floor;
        elev = `<svg id="bd-wall" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect class="wall" x="0" y="0" width="${W}" height="${H}"/>${rects}</svg>
          ${clashNote}<div class="ed-row">
            <label class="ed-num">Windows<input type="number" id="bd-count" min="0" max="${maxOps()}" step="1" value="${wins}" title="Sets this many windows, evenly spaced (doors stay)"></label>
            <button id="bd-addwin">Add window</button><button id="bd-adddoor"${doorOff ? ' disabled title="Doors are on the ground floor"' : ''}>${plan() ? 'Add doorway' : 'Add door'}</button><button id="bd-even" title="Spreads the windows evenly along the wall (doors stay)">Space evenly</button>
          </div>
          ${q ? `<div class="ed-row bd-op">
            <label class="ed-num">From left (m)<input type="number" data-f="x" step="0.1" value="${r2(q.p * len)}"></label>
            <label class="ed-num">Width<input type="number" data-f="w" step="0.1" value="${q.w}"></label>
            <label class="ed-num">Bottom<input type="number" data-f="b" step="0.1" value="${q.b}"></label>
            <label class="ed-num">Top<input type="number" data-f="t" step="0.1" value="${q.t}"></label>
            <button id="bd-del" class="danger">Delete</button></div>` : `<div class="ed-note">Click a ${plan() ? 'doorway' : 'door'} or window to set its exact place and size.</div>`}`;
      }
      let top = '';
      if (plan()) {
        const R = reach(st.floor), sc = planScale();
        const notes = [];
        if (R.lost > 0.5 && (R.started || st.floor > 0)) notes.push(`<span class="warn">Red: ${Math.round(R.lost)} m² of this floor can't be reached${st.floor ? ' from the stairs' : ' from the outside doors'}.</span>`);
        if (st.floor === 0 && o.floors > 1 && R.started && !R.stairsSeen) notes.push(`<span class="warn">The stairs can't be reached from the outside doors.</span>`);
        if (iwOf().some((w) => w.ops.some((p) => p.b < 0.05 && p.w < 1.4))) notes.push('<span class="warn">Doorways narrower than 1.4 m may stop bots.</span>');
        top = `<div class="ed-note">Floor plan from above, front at the bottom (as you face the front, so the building's left side is on the right). Drag across the floor to draw a wall (${SNAP} m grid), drag a wall to slide it or its round ends to stretch it, double-click a wall for a doorway. Walls stop at the shaded stairs.${repeats}</div>
          <svg id="bd-plan" width="${o.w * sc}" height="${o.d * sc}" viewBox="0 0 ${o.w * sc} ${o.d * sc}">${planInner(R)}</svg>
          ${notes.length ? `<div class="ed-note">${notes.join(' ')}</div>` : ''}
          <div class="ed-row">${wq ? '<button id="bd-delwall" class="danger">Delete wall</button>' : ''}<button id="bd-clearfl" title="Removes every interior wall on this floor"${iwOf().length ? '' : ' disabled'}>Clear floor</button><button id="bd-up" title="Every floor above this one gets this floor's walls">Same on all floors above</button></div>
          ${wq ? `<div class="ed-note">This wall, ${r2(len)} m long, seen from ${across(wq) ? 'the front' : "the building's right"}: drag a doorway or window to move it.</div>` : ''}`;
      } else {
        top = `<div class="ed-note">${SIDE_NAMES[st.side]} side, ${r2(len)} m long, seen from outside. Drag a door or window to move it; double-click the wall to add a window.${repeats}</div>`;
      }
      $('bd').innerHTML = `<h3>Building designer</h3>
        <div class="ed-row bd-sides">${tabs}<select id="bd-floor">${floorOpts}</select></div>
        ${top}${elev}
        ${plan() ? '' : `<div class="ed-row">
          <button id="bd-up" title="Every floor above this one gets this floor's layout">Same on all floors above</button>
          <button id="bd-all" title="Every side gets this side's layout (positions scale with each side's length)">Copy to all sides</button>
        </div>`}
        <div class="ed-row">
          <label class="ed-num">Floor height (m)<input type="number" id="bd-fh" min="${DESIGN_LIMITS.fh[0]}" max="${DESIGN_LIMITS.fh[1]}" step="0.1" value="${fh}"></label>
          <label class="ed-num">Width<input type="number" id="bd-w" min="6" max="48" step="0.5" value="${o.w}"></label>
          <label class="ed-num">Depth<input type="number" id="bd-d" min="6" max="48" step="0.5" value="${o.d}"></label>
          <label class="ed-num">Floors<input type="number" id="bd-floors" min="1" max="10" step="1" value="${o.floors}"></label>
        </div>
        <label class="ed-sel">Building code <span class="ed-row"><input type="text" id="bd-code" readonly value="${buildingCode(o)}"><button id="bd-copy" style="flex:0 0 auto">Copy</button></span></label>
        <label class="ed-sel">Paste a code <span class="ed-row"><input type="text" id="bd-paste" placeholder="CWB1.…" spellcheck="false"><button id="bd-apply" style="flex:0 0 auto">Apply</button></span></label>
        <div class="ed-row"><button id="bd-done" class="primary">Done</button><button id="bd-reset" title="Back to the standard doors and windows, no interior walls">Classic layout</button><button id="bd-cancel">Cancel</button></div>`;
      wire();
    };
    // spreads the windows evenly over the wall that is left between the doors (and clear of the corners)
    const evenly = (list) => {
      const len = lenOf(), wins = list.filter((p) => p.b >= 0.05), doors = list.filter((p) => p.b < 0.05);
      if (!wins.length) return;
      const m = Math.max(...wins.map((p) => p.w)) / 2 + 0.3;
      const cuts = doors.map((p) => [p.p * len - p.w / 2 - m, p.p * len + p.w / 2 + m]).sort((a, b) => a[0] - b[0]);
      const free = []; let x = m + 0.2;
      for (const [a, b] of cuts) { if (a > x) free.push([x, a]); x = Math.max(x, b); }
      if (len - m - 0.2 > x) free.push([x, len - m - 0.2]);
      const F = free.reduce((s, [a, b]) => s + b - a, 0);
      wins.forEach((p, i) => {
        let u = F > 0 ? (wins.length > 1 ? i * F / (wins.length - 1) : F / 2) : 0;
        for (const [a, b] of free) { if (u <= b - a + 1e-9) { p.p = Math.round((a + u) / len * 1000) / 1000; return; } u -= b - a; }
        p.p = Math.round((i + 1) / (wins.length + 1) * 1000) / 1000;      // no free wall at all: plain spacing
      });
    };
    const wirePlan = () => {
      const svg = $('bd-plan'), sc = planScale();
      const local = (e) => { const r = svg.getBoundingClientRect(); return [1 - (e.clientX - r.left) / (o.w * sc), 1 - (e.clientY - r.top) / (o.d * sc)]; };
      const redraw = () => { svg.innerHTML = planInner(null); };
      svg.onpointerdown = (e) => {
        const t = e.target.dataset || {}, [fx0, fz0] = local(e);
        svg.setPointerCapture(e.pointerId);
        let moved = false;
        if (t.end !== undefined && wallOf()) {
          // stretch the selected wall from one end
          const q = ownIw()[st.wall], key = t.end, ax = across(q);
          svg.onpointermove = (m) => {
            moved = true;
            const [fx, fz] = local(m);
            if (ax) q['x' + key] = snap(fx, o.w, T_OUT); else q['z' + key] = snap(fz, o.d, T_OUT);
            redraw();
          };
          svg.onpointerup = () => {
            svg.onpointermove = svg.onpointerup = null;
            if (!moved) return;
            if (wallLen(q) < 0.5) { ownIw().splice(st.wall, 1); st.wall = -1; st.sel = -1; this.toast('Wall removed (too short)'); } else normWall(q);
            apply();
          };
          return;
        }
        if (t.iw !== undefined) {
          if (tappedTwice('iw' + t.iw + '|' + st.floor)) { svg.releasePointerCapture(e.pointerId); addDoorway(+t.iw, e); return; }
          // select a wall; dragging slides it sideways
          if (st.wall !== +t.iw) st.sel = -1;
          st.wall = +t.iw;
          const q0 = iwOf()[st.wall], c0 = across(q0) ? q0.z1 : q0.x1;
          svg.onpointermove = (m) => {
            const [fx, fz] = local(m);
            if (!moved && Math.hypot((fx - fx0) * o.w, (fz - fz0) * o.d) * sc < 4) return;
            moved = true;
            const q = ownIw()[st.wall];       // (a floor that repeats a lower one gets its own walls first)
            if (across(q)) q.z1 = q.z2 = snap(c0 + fz - fz0, o.d, T_OUT + IW_HALF);
            else q.x1 = q.x2 = snap(c0 + fx - fx0, o.w, T_OUT + IW_HALF);
            redraw();
          };
          svg.onpointerup = () => { svg.onpointermove = svg.onpointerup = null; if (moved) apply(); else render(); };
          return;
        }
        // draw a new wall from here
        st.wall = -1; st.sel = -1;
        svg.onpointermove = (m) => {
          const [fx, fz] = local(m), dx = Math.abs(fx - fx0) * o.w, dz = Math.abs(fz - fz0) * o.d;
          st.draft = Math.max(dx, dz) < 0.3 ? null
            : dx >= dz ? { x1: snap(fx0, o.w, T_OUT), z1: snap(fz0, o.d, T_OUT + IW_HALF), x2: snap(fx, o.w, T_OUT), z2: snap(fz0, o.d, T_OUT + IW_HALF), ops: [] }
              : { x1: snap(fx0, o.w, T_OUT + IW_HALF), z1: snap(fz0, o.d, T_OUT), x2: snap(fx0, o.w, T_OUT + IW_HALF), z2: snap(fz, o.d, T_OUT), ops: [] };
          redraw();
        };
        svg.onpointerup = () => {
          svg.onpointermove = svg.onpointerup = null;
          const q = st.draft; st.draft = null;
          if (q && wallLen(q) >= 0.5) {
            const list = ownIw();
            if (list.length >= DESIGN_LIMITS.iw) { this.toast(`A floor can have ${DESIGN_LIMITS.iw} interior walls`, true); render(); return; }
            list.push(normWall(q)); st.wall = list.length - 1;
            apply();
          } else render();
        };
      };
      const addDoorway = (i, e) => {
        st.wall = i;
        const q = ownIw()[st.wall], len = wallLen(q), [fx, fz] = local(e);
        if (q.ops.length >= DESIGN_LIMITS.iwOps) { this.toast(`A wall can have ${DESIGN_LIMITS.iwOps} openings`, true); render(); return; }
        const w = Math.min(1.4, len - 0.2);
        if (w < 0.6) { this.toast('That wall is too short for a doorway', true); render(); return; }
        const p = across(q) ? (fx - q.x1) / (q.x2 - q.x1) : (fz - q.z1) / (q.z2 - q.z1);
        const x = fitAt(q.ops, -1, w, p * len, len, 0.05);
        if (x === null) { noRoom(); render(); return; }
        q.ops.push({ p: x / len, w, b: 0, t: Math.min(2.2, o.design.fh - 0.2) });
        st.sel = q.ops.length - 1; apply();
      };
      $('bd-delwall') && ($('bd-delwall').onclick = () => { ownIw().splice(st.wall, 1); st.wall = -1; st.sel = -1; apply(); });
      $('bd-clearfl').onclick = () => { ownIw().length = 0; st.wall = -1; st.sel = -1; apply(); };
    };
    const wireElev = () => {
      const len = lenOf(), fh = o.design.fh;
      const svg = $('bd-wall'), R = () => svg.getBoundingClientRect();
      const W = svg.width.baseVal.value, H = svg.height.baseVal.value, sc = W / len, scY = H / fh;
      svg.onpointerdown = (e) => {
        const i = e.target.dataset?.op;
        if (i === undefined) {
          if (tappedTwice('wall|' + st.side + st.floor + st.wall)) { addWindow(e); return; }
          st.sel = -1; render(); return;
        }
        st.sel = +i;
        svg.querySelectorAll('[data-op]').forEach((el) => el.classList.toggle('sel', el === e.target));
        const list = own(), q = list[st.sel], x0 = e.clientX, y0 = e.clientY, p0 = q.p, b0 = q.b, t0 = q.t;
        svg.setPointerCapture(e.pointerId);
        let moved = false;
        svg.onpointermove = (m) => {
          moved = true;
          const dx = (m.clientX - x0) / sc, dy = (y0 - m.clientY) / scY;
          // along the wall in 0.1 m steps, hopping over the other openings rather than onto them
          const x = fitAt(list, st.sel, q.w, Math.round((p0 * len + dx) * 10) / 10);
          if (x !== null) q.p = x / len;
          if (q.b >= 0.05) { const h = t0 - b0, b = num(Math.round((b0 + dy) * 20) / 20, 0.05, fh - 0.1 - h); q.b = r2(b); q.t = r2(b + h); }
          const el = svg.querySelector(`[data-op="${st.sel}"]`);
          el.setAttribute('x', (q.p * len - q.w / 2) * sc); el.setAttribute('y', H - q.t * scY);
        };
        svg.onpointerup = () => { svg.onpointermove = svg.onpointerup = null; if (moved) apply(); else render(); };
      };
      // a new opening as near x (metres along the wall) as there is room for it
      const addAt = (op, x) => {
        const list = own(); if (list.length >= maxOps()) { this.toast(`A wall can have ${maxOps()} openings`, true); render(); return; }
        const at = fitAt(list, -1, op.w, x);
        if (at === null) { noRoom(); render(); return; }
        list.push({ ...op, p: at / len }); st.sel = list.length - 1; apply();
      };
      const winW = Math.max(0.5, Math.min(1.4, len - 2 * endOf() - 0.1)), doorW = Math.max(0.6, Math.min(plan() ? 1.4 : 1.8, len - 2 * endOf() - 0.1));
      const addWindow = (e) => addAt({ w: winW, b: 1, t: Math.min(2.1, fh - 0.2) }, (e.clientX - R().left) / sc);
      $('bd-count').onchange = () => {
        const list = own(), n = num(Math.round(+$('bd-count').value || 0), 0, maxOps() - list.filter((p) => p.b < 0.05).length);
        const doors = list.filter((p) => p.b < 0.05), wins = list.filter((p) => p.b >= 0.05);
        const like = wins[0] || { w: 1.4, b: 1, t: Math.min(2.1, fh - 0.2) };
        while (wins.length > n) wins.pop();
        while (wins.length < n) wins.push({ ...like });
        // as many as fit between the doors without touching
        const crowded = () => list.some((p, i) => { const x = fitAt(list, i, p.w, p.p * len); return x === null || Math.abs(x - p.p * len) > 1e-3; });
        list.length = 0; list.push(...doors, ...wins); evenly(list);
        let dropped = 0;
        while (list.some((p) => p.b >= 0.05) && crowded()) { list.splice(list.findLastIndex((p) => p.b >= 0.05), 1); evenly(list); dropped++; }
        if (dropped) this.toast(`Room for ${n - dropped} window${n - dropped === 1 ? '' : 's'} on this wall`, true);
        st.sel = -1; apply();
      };
      $('bd-addwin').onclick = () => addAt({ w: winW, b: 1, t: Math.min(2.1, fh - 0.2) }, len / 2);
      $('bd-adddoor').onclick = () => {
        if (!plan() && st.floor) return;
        addAt({ w: doorW, b: 0, t: Math.min(plan() ? 2.2 : 2.3, fh - 0.2) }, len / 2);
      };
      $('bd-even').onclick = () => { evenly(own()); apply(); };
      $('bd-del') && ($('bd-del').onclick = () => { own().splice(st.sel, 1); st.sel = -1; apply(); });
      $('bd-tidy') && ($('bd-tidy').onclick = () => {
        const list = own(), before = list.length, kept = fitted(list);
        list.length = 0; list.push(...kept); st.sel = -1; apply();
        if (kept.length < before) this.toast(`${before - kept.length} opening${before - kept.length === 1 ? '' : 's'} didn't fit and went`);
      });
      $('bd').querySelectorAll('[data-f]').forEach((inp) => {
        inp.onchange = () => {
          const q = own()[st.sel], v = +inp.value;
          if (!Number.isFinite(v)) return;
          if (inp.dataset.f === 'x' || inp.dataset.f === 'w') {
            // the nearest place the opening fits at that size; no room keeps it as it was
            const w = inp.dataset.f === 'w' ? v : q.w, x = fitAt(own(), st.sel, w, inp.dataset.f === 'x' ? v : q.p * len);
            if (x === null) { noRoom(); render(); return; }
            q.w = w; q.p = x / len;
          } else if (inp.dataset.f === 'b') { const h = q.t - q.b; q.b = v; if (v >= 0.05) q.t = v + Math.max(0.5, h); }
          else q.t = v;
          apply();
        };
      });
    };
    const wire = () => {
      $('bd').querySelectorAll('[data-side]').forEach((b) => { b.onclick = () => { st.side = b.dataset.side; st.sel = -1; st.wall = -1; render(); }; });
      $('bd-floor').onchange = () => { st.floor = +$('bd-floor').value; st.sel = -1; st.wall = -1; render(); };
      if (plan()) wirePlan();
      if ($('bd-wall')) wireElev();
      $('bd-up').onclick = () => {
        if (plan()) { ownIw(); o.design.iw.length = st.floor + 1; } else { const fl = floorsOf(); own(); fl.length = st.floor + 1; }
        apply(); this.toast(plan() ? 'Floors above have these walls' : 'Floors above use this layout');
      };
      $('bd-all') && ($('bd-all').onclick = () => {
        const fl = floorsOf();
        for (const k of DESIGN_SIDES) {
          if (k === st.side) continue;
          const kLen = k === 'f' || k === 'b' ? o.w : o.d;
          // the same layout, scaled to that side; openings only stay where they fit
          o.design.s[k] = fl.map((list) => fitted(list, kLen, 0.35));
        }
        apply(); this.toast('Every side has this layout');
      });
      const field = (id, fn) => { $(id).onchange = () => { const v = +$(id).value; if (Number.isFinite(v)) { fn(v); apply(); this.refreshProps(); } }; };
      field('bd-fh', (v) => { o.design.fh = v; });
      field('bd-w', (v) => { o.w = v; });
      field('bd-d', (v) => { o.d = v; });
      field('bd-floors', (v) => { o.floors = Math.round(v); });
      $('bd-copy').onclick = async () => {
        const inp = $('bd-code');
        try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand('copy'); }
        this.toast('Building code copied');
      };
      $('bd-apply').onclick = () => {
        const got = parseBuildingCode($('bd-paste').value);
        if (!got) { this.toast('That is not a building code', true); return; }
        Object.assign(o, got); st.sel = -1; st.wall = -1; apply(); this.refreshProps(); this.toast('Building code applied');
      };
      $('bd-reset').onclick = () => { delete o.design; apply(false); this.closeDialog(); this.refreshProps(); this.toast('Classic layout'); };
      $('bd-done').onclick = () => { this.closeDialog(); this.refreshProps(); this.refreshStatus(); };
      $('bd-cancel').onclick = () => {
        // (o keeps its _view, so rebuildObject swaps it out rather than leaving it behind as a ghost)
        for (const k of Object.keys(o)) if (k !== '_view') delete o[k];
        const { _view, ...was } = before;
        Object.assign(o, was);
        if (!before.design) delete o.design;
        this.rebuildObject(o); this.closeDialog(); this.refreshProps();
      };
    };
    render();
  }

  dialogNew() {
    const d = this.openDialog(`<h3>New level</h3>
      <label class="ed-sel">Name <input type="text" id="nl-name" maxlength="40" value="New level"></label>
      <div class="ed-row"><label class="ed-num">Width (m)<input type="number" id="nl-w" min="${SIZE_MIN}" max="${SIZE_MAX}" step="8" value="192"></label>
      <label class="ed-num">Depth (m)<input type="number" id="nl-d" min="${SIZE_MIN}" max="${SIZE_MAX}" step="8" value="192"></label></div>
      <label class="ed-sel">Starting terrain <select id="nl-base"><option value="flat">Flat ground</option><option value="hills" selected>Rolling hills</option></select></label>
      <label class="ed-sel">Background around it <select id="nl-bg">${bgOptions('mountains')}</select></label>
      <div class="ed-note">The background is scenery reaching out as far again on every side (9 × the area). You can sculpt, paint and decorate it, but players stay in the level.</div>
      <div class="ed-note">Sizes from ${SIZE_MIN} to ${SIZE_MAX} m. Kestrel Canyon is about 112 × 88. Big levels take longer to load and host.</div>
      <div class="ed-row"><button id="nl-ok" class="primary">Create</button><button id="nl-cancel">Cancel</button></div>`);
    d.querySelector('#nl-cancel').onclick = () => this.closeDialog();
    d.querySelector('#nl-ok').onclick = () => {
      if (!this.confirmDiscard()) return;
      const L = newLevel(+$('nl-w').value || 192, +$('nl-d').value || 192, { hills: $('nl-base').value === 'hills', name: $('nl-name').value.trim() || 'New level', env: this.level.env, background: $('nl-bg').value || null });
      this.closeDialog();
      this.load(L, null);
      this.dirty = true;
    };
  }

  // Add, regenerate or remove the background around the level (undoable).
  dialogBackground() {
    const has = !!this.level.bg;
    const d = this.openDialog(`<h3>Background terrain</h3>
      <div class="ed-note">Scenery around the playable area, reaching out as far again on every side (so 9 × the area in all). It has no collision: players stay inside the level's edge walls, but they see it. Sculpt and paint it with the terrain brushes, and place trees, rocks and buildings on it.${has ? ' Regenerating replaces any sculpting you did on it; choosing None removes it and everything placed on it.' : ''}</div>
      <label class="ed-sel">Landscape <select id="bg-style">${bgOptions(has ? 'hills' : 'mountains')}</select></label>
      <label class="ed-num">Seed <input type="number" id="bg-seed" value="${Math.floor(Math.random() * 1000)}" step="1"></label>
      <div class="ed-row"><button id="bg-ok" class="primary">${has ? 'Regenerate' : 'Add background'}</button><button id="bg-cancel">Cancel</button></div>`);
    d.querySelector('#bg-cancel').onclick = () => this.closeDialog();
    d.querySelector('#bg-ok').onclick = () => {
      const style = $('bg-style').value || null;
      this.checkpoint();
      makeBackground(this.level, style, (+$('bg-seed').value | 0) || 11);
      // without a background, pieces placed out on it go
      const L = this.level;
      if (!L.bg) L.objects = L.objects.filter((o) => Math.abs(o.x) <= L.w / 2 + 2 && Math.abs(o.z) <= L.d / 2 + 2);
      this.closeDialog();
      this.applyEnv(); this.rebuildTerrain(); this.rebuildAllObjects(); this.clampTarget(); this.refreshProps(); this.refreshStatus();
      this.toast(style ? 'Background ready' : 'Background removed');
    };
  }

  dialogOpen() {
    const list = LevelStore.list();
    const rows = list.length ? list.map((e) => `<div class="ed-lv" data-id="${escapeHtml(e.id)}"><div><b>${escapeHtml(e.name)}</b><small>${e.w} × ${e.d} m · ${e.objects ?? 0} objects · ${new Date(e.updated).toLocaleString()}</small></div>
      <button data-open>Open</button><button data-del class="danger">Delete</button></div>`).join('') : '<div class="ed-note">No saved levels yet. Use Save to keep the level you are working on.</div>';
    const d = this.openDialog(`<h3>Open level</h3><div class="ed-lvlist">${rows}</div><div class="ed-row"><button id="ol-cancel">Close</button></div>`);
    d.querySelector('#ol-cancel').onclick = () => this.closeDialog();
    d.querySelectorAll('.ed-lv').forEach((row) => {
      const id = row.dataset.id;
      row.querySelector('[data-open]').onclick = async () => {
        if (!this.confirmDiscard()) return;
        let L;
        try { L = await LevelStore.open(id); } catch (e) { this.toast(`Could not open: ${e.message}`, true); return; }
        this.load(L, id); this.closeDialog();
        if (L.missing?.length) this.toast(`Missing model${L.missing.length > 1 ? 's' : ''}: ${L.missing.join(', ')} (shown as red boxes)`, true);
      };
      row.querySelector('[data-del]').onclick = () => {
        const name = list.find((e) => e.id === id)?.name || 'this level';
        if (!window.confirm(`Delete “${name}” permanently? This cannot be undone.`)) return;
        LevelStore.remove(id);
        if (this.levelId === id) { this.levelId = null; this.dirty = true; }
        this.dialogOpen();
      };
    });
  }

  // ------------------------------------------------------------------ input
  typing() {
    const a = document.activeElement;
    return a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA');
  }

  bindInput() {
    const cv = this.g.canvas;
    cv.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      cv.setPointerCapture(e.pointerId);
      this.mouse.down = e.button; this.mouse.lastX = e.clientX; this.mouse.lastY = e.clientY;
      this.updateMouse(e);
      if (e.button === 0 && !this.designer) this.primaryDown(e);     // (with the building designer open the view only orbits)
    });
    cv.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      const dx = e.clientX - this.mouse.lastX, dy = e.clientY - this.mouse.lastY;
      this.mouse.lastX = e.clientX; this.mouse.lastY = e.clientY;
      this.updateMouse(e);
      if (this.marquee && this.mouse.down === 0) { this.marquee.x1 = e.clientX; this.marquee.y1 = e.clientY; this.drawMarquee(); }
      const orbit = this.mouse.down === 2 && !e.shiftKey, pan = this.mouse.down === 1 || (this.mouse.down === 2 && e.shiftKey);
      if (orbit) {
        this.cam.yaw -= dx * 0.005;
        this.cam.pitch = clamp(this.cam.pitch + dy * 0.005, 0.08, 1.52);
      } else if (pan) {
        const s = this.cam.dist * 0.0016;
        const cy = Math.cos(this.cam.yaw), sy = Math.sin(this.cam.yaw);
        this.cam.target.x -= (dx * cy + dy * sy) * s;
        this.cam.target.z -= (-dx * sy + dy * cy) * s;
        this.clampTarget();
      }
    });
    const up = (e) => {
      if (!this.active) return;
      if (this.mouse.down === 0) this.primaryUp();
      this.mouse.down = -1;
      try { cv.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { this.mouse.inCanvas = false; });
    cv.addEventListener('pointerenter', () => { this.mouse.inCanvas = true; });
    cv.addEventListener('wheel', (e) => {
      if (!this.active) return;
      e.preventDefault();
      // brush tools: Ctrl + wheel = size, Shift + wheel = strength (Shift turns the wheel sideways in Chromium)
      const dv = -Math.sign(e.deltaY || e.deltaX);
      if (TOOL_BY_ID[this.tool].brush && (e.ctrlKey || e.shiftKey)) {
        if (e.ctrlKey) this.setBrush('radius', this.brush.radius * (dv > 0 ? 1.12 : 1 / 1.12) + dv * 0.25);
        else this.stepStrength(dv);
        return;
      }
      this.cam.dist = clamp(this.cam.dist * Math.pow(1.12, Math.sign(e.deltaY)), 4, 800);
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (this.assets.open) { this.assets.key(e); return; }
      if (!$('ed-dialog').classList.contains('hidden')) return;
      if (this.typing()) { if (e.code === 'Escape' || e.code === 'Enter') document.activeElement.blur(); return; }
      this.keys.add(e.code);
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (ctrl && e.code === 'KeyY') { e.preventDefault(); this.redo(); return; }
      if (ctrl && e.code === 'KeyS') { e.preventDefault(); this.save(); return; }
      if (ctrl && e.code === 'KeyD') { e.preventDefault(); this.action('dup'); return; }
      if (ctrl) return;
      const t = TOOL_BY_ID[this.tool];
      switch (e.code) {
        case 'KeyV': this.setTool('select'); break;
        case 'KeyB': e.preventDefault(); this.assets.show(); break;
        case 'Digit1': this.setTool('raise'); break;
        case 'Digit2': this.setTool('lower'); break;
        case 'Digit3': this.setTool('flatten'); break;
        case 'Digit4': this.setTool('smooth'); break;
        case 'Digit5': this.setTool('paint'); break;
        case 'Digit6': this.setTool('foliage'); break;
        case 'Escape': if (this.marquee) this.endMarquee(true); else if (t.place || t.brush) this.setTool('select'); else this.select(null); break;
        case 'BracketLeft': this.setBrush('radius', this.brush.radius / 1.12 - 0.25); break;
        case 'BracketRight': this.setBrush('radius', this.brush.radius * 1.12 + 0.25); break;
        case 'Minus': this.stepStrength(-1); break;
        case 'Equal': this.stepStrength(1); break;
        case 'KeyR':
          if (t.place) { this.placeRot = normRot((this.placeRot || 0) + (e.shiftKey ? -1 : 1) * this.turnStep / 90); this.setTool(this.tool); } else this.action('rot');
          break;
        case 'KeyG': this.action('ground'); break;
        case 'KeyL': this.action('level'); break;
        case 'PageUp': e.preventDefault(); this.action('up'); break;
        case 'PageDown': e.preventDefault(); this.action('down'); break;
        case 'Delete': case 'Backspace': this.action('del'); break;
        case 'KeyF': if (this.sel) this.cam.target.set(this.sel.x, this.sel.y, this.sel.z); break;
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.down = -1; this.endMarquee(true); });
  }

  clampTarget() {
    const L = this.level, m = 20 + (L.bg ? Math.max(L.bg.mx, L.bg.mz) : 0);
    this.cam.target.x = clamp(this.cam.target.x, -L.w / 2 - m, L.w / 2 + m);
    this.cam.target.z = clamp(this.cam.target.z, -L.d / 2 - m, L.d / 2 + m);
  }

  updateMouse(e) {
    const r = this.g.canvas.getBoundingClientRect();
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    this.mouse.nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    this.mouse.ny = -((e.clientY - r.top) / r.height) * 2 + 1;
    this.mouse.inCanvas = true;
  }

  // What's under the cursor: the nearest of the terrain and (optionally) objects other than `skip`.
  pick(withObjects = true, skip = null) {
    this.ray.setFromCamera(new THREE.Vector2(this.mouse.nx, this.mouse.ny), this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    let best = null;
    // terrain: march along the ray against the (quantised) heightfield, then refine
    let prevT = 0, inside = false;
    for (let t = 0.5; t < 1800; t += 0.35) {
      const x = o.x + d.x * t, z = o.z + d.z * t, y = o.y + d.y * t;
      const h = this.terrainY(x, z);
      if (h === null) { if (inside) break; prevT = t; continue; }
      inside = true;
      if (y <= h) {
        let a = prevT, b = t;
        for (let i = 0; i < 10; i++) {
          const m = (a + b) / 2, hm = this.terrainY(o.x + d.x * m, o.z + d.z * m);
          if (hm !== null && o.y + d.y * m <= hm) b = m; else a = m;
        }
        const p = new THREE.Vector3(o.x + d.x * b, o.y + d.y * b, o.z + d.z * b);
        const th = this.terrainY(p.x, p.z);
        best = { t: b, point: new THREE.Vector3(p.x, th ?? p.y, p.z), normalY: 1, obj: null };
        break;
      }
      prevT = t;
    }
    if (withObjects) {
      const hits = this.ray.intersectObjects(this.objRoot.children, true);
      for (const h of hits) {
        let n = h.object;
        while (n && !n.userData.obj) n = n.parent;
        const obj = n?.userData.obj;
        if (!obj || obj === skip || (skip instanceof Set && skip.has(obj))) continue;
        if (!best || h.distance < best.t) {
          const ny = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).y : 0;
          best = { t: h.distance, point: h.point.clone(), normalY: ny, obj };
        }
        break;
      }
    }
    return best;
  }

  snapV(v) {
    const s = this.snapStep;
    return Math.round((s ? Math.round(v / s) * s : v) * 100) / 100;   // (the * 100 / 100 trims float noise like 0.30000000000000004)
  }

  newObject(t, x, y, z) {
    const o = { type: t.place, x, y, z, rot: this.placeRot || 0, ...defaultsFor(t.place), ...(t.def || {}) };
    if (this.paintSurface && SHAPES.has(o.type)) o.surface = this.paintSurface;
    // "Car (any)": a random model, the same one the preview under the cursor shows (re-rolled after each car placed)
    if (o.type === 'car' && !t.def?.model) o.model = this.nextCar ||= CAR_MODELS[Math.floor(Math.random() * CAR_MODELS.length)];
    if (['boulder', 'tree', 'bush'].includes(o.type)) o.seed = Math.floor(Math.random() * 1e6);
    if (o.type === 'tree') o.h = 7 + Math.round(Math.random() * 3 * 10) / 10;
    return sanitizeObject(o, this.level);
  }

  // placing a model the level doesn't have yet copies it into the level (false if it can't be)
  adoptModel(o) {
    if (o.type !== 'model' || this.level.models[o.model]) return true;
    const m = getModel(o.model);
    if (!m) return false;
    const used = new Set(this.level.objects.filter((x) => x.type === 'model').map((x) => x.model));
    const tris = [...used].reduce((t, id) => t + (this.level.models[id] ? modelTris(this.level.models[id]) : 0), 0) + modelTris(m);
    if (tris > MODEL_LIMITS.levelTris) { this.toast(`Too many different models in this level (${MODEL_LIMITS.levelTris.toLocaleString()} triangles in all at most)`, true); return false; }
    this.level.models[o.model] = m;
    return true;
  }

  primaryDown(e) {
    const t = TOOL_BY_ID[this.tool];
    if (t.brush) {
      const h = this.pick(false);
      if (this.tool === 'flatten' && e.altKey) {
        if (h) { this.brush.flatH = Math.round(h.point.y / 0.4) * 0.4; $('ed-flath').value = +this.brush.flatH.toFixed(1); this.toast(`Flatten height ${this.brush.flatH.toFixed(1)} m`); }
        this.mouse.down = -1;
        return;
      }
      this.checkpoint();
      this.stroke = true;
      if (this.tool === 'foliage') { this.fol = null; this.folAcc = 0; }
      else this.followers = this.restingObjects();     // what stands on the ground follows it while sculpting
      this.strokeFlatH = h ? Q(h.point.y) : this.brush.flatH;     // flatten: the height where the stroke starts
      return;
    }
    if (t.place) {
      const h = this.pick(true);
      if (!h) return;
      // stack on top of objects, otherwise sit on the terrain
      const y = h.obj && h.normalY < 0.5 ? (this.terrainY(h.point.x, h.point.z) ?? 0) : h.point.y;
      const o = this.newObject(t, this.snapV(h.point.x), Math.round(y * 100) / 100, this.snapV(h.point.z));
      if (!o || !this.adoptModel(o)) return;
      this.checkpoint();
      this.level.objects.push(o);
      this.buildObjectView(o);
      this.select(o);
      this.refreshStatus();
      if (o.type === 'car' && !t.def?.model) { this.nextCar = null; this.setTool(this.tool); }
      return;
    }
    // select / start dragging: the gizmo's handles come first, since they draw on top
    const ax = this.pickGizmo();
    if (ax && this.startGizmoDrag(ax)) return;
    const h = this.pick(true);
    if (h?.obj) {
      // Shift-click adds the piece to the selection or takes it out; a plain click on a piece of the group drags the
      // whole group (and, if it doesn't move, selects just that piece when the button comes up)
      if (e.shiftKey) { this.toggleSelect(h.obj); this.mouse.down = -1; return; }
      if (this.selection.includes(h.obj)) { this.sel = h.obj; if (this.selection.length === 1) this.updateSelBox(); else this.refreshProps(); }
      else this.select(h.obj);
      // the grab offset comes from the same pick the drag uses (it looks past the piece, at what is behind it): taken
      // from the click on the piece itself, a tall model jumped towards the cursor as soon as it was clicked
      const d = this.drag = { obj: h.obj, start: { x: h.obj.x, y: h.obj.y, z: h.obj.z }, moved: false, mx: e.clientX, my: e.clientY, ...this.groupStart() };
      const g = this.pick(true, d.skip || d.obj) || h;
      d.ox = h.obj.x - g.point.x; d.oz = h.obj.z - g.point.z;
    } else {
      // empty ground: a box selection (a click without dragging clears the selection, unless Shift is held)
      this.marquee = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, add: e.shiftKey };
    }
  }

  primaryUp() {
    if (this.stroke && this.grassDirty) this.refreshGrass();
    if (this.stroke && this.tool === 'foliage') this.refreshStatus();
    this.stroke = false;
    this.flushTerrain(true);
    this.followers = null;
    if (this.marquee) this.endMarquee();
    const d = this.drag || this.gdrag;
    if (d?.group && d.moved) this.groupEnd(d);
    if (this.drag?.group && !this.drag.moved) this.select(this.drag.obj);
    else if (d?.moved) this.refreshProps();
    this.drag = null; this.gdrag = null;
  }

  // ------------------------------------------------------------------ box selection
  marqueeRect() {
    const m = this.marquee;
    return { l: Math.min(m.x0, m.x1), t: Math.min(m.y0, m.y1), r: Math.max(m.x0, m.x1), b: Math.max(m.y0, m.y1) };
  }
  drawMarquee() {
    const el = $('ed-marquee'), q = this.marqueeRect();
    if (q.r - q.l < 4 && q.b - q.t < 4) { el.classList.add('hidden'); return; }
    el.style.left = q.l + 'px'; el.style.top = q.t + 'px'; el.style.width = (q.r - q.l) + 'px'; el.style.height = (q.b - q.t) + 'px';
    el.classList.toggle('add', this.marquee.add);
    el.classList.remove('hidden');
  }
  // Selects every object whose anchor (its foot, half a metre up) is inside the box on screen; Shift adds them to the
  // selection. A box too small to see is a click on empty ground.
  endMarquee(cancel = false) {
    const m = this.marquee;
    if (!m) return;
    this.marquee = null;
    $('ed-marquee').classList.add('hidden');
    if (cancel) return;
    const q = { l: Math.min(m.x0, m.x1), t: Math.min(m.y0, m.y1), r: Math.max(m.x0, m.x1), b: Math.max(m.y0, m.y1) };
    if (q.r - q.l < 4 && q.b - q.t < 4) { if (!m.add) this.select(null); return; }
    this.camera.updateMatrixWorld();
    const cr = this.g.canvas.getBoundingClientRect(), v = new THREE.Vector3(), inside = [];
    for (const o of this.level.objects) {
      v.set(o.x, o.y + 0.5, o.z).project(this.camera);
      if (v.z < -1 || v.z > 1) continue;                     // behind the camera / beyond the far plane
      const sx = cr.left + (v.x + 1) / 2 * cr.width, sy = cr.top + (1 - v.y) / 2 * cr.height;
      if (sx >= q.l && sx <= q.r && sy >= q.t && sy <= q.b) inside.push(o);
    }
    this.setSelection(m.add ? [...this.selection, ...inside] : inside, m.add ? this.sel : null);
    if (inside.length > 1 || (m.add && inside.length)) this.toast(`${this.selection.length} selected`);
  }

  // ------------------------------------------------------------------ terrain brushes
  applyBrush(dt) {
    const h = this.pick(false);
    if (!h) return;
    const L = this.level, { radius: R, strength: S } = this.brush;
    const shift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const tool = shift && this.tool === 'raise' ? 'lower' : shift && this.tool === 'lower' ? 'raise' : this.tool;
    const flatH = this.brush.flatFrom === 'start' ? this.strokeFlatH : this.brush.flatH;
    const cx = h.point.x, cz = h.point.z;
    if (tool === 'foliage') { this.paintFoliage(cx, cz, shift, dt); return; }
    const { nx, nz } = gridOf(L);
    const i0 = Math.max(0, Math.floor((cx + L.w / 2 - R) / CELL)), i1 = Math.min(nx - 1, Math.ceil((cx + L.w / 2 + R) / CELL));
    const j0 = Math.max(0, Math.floor((cz + L.d / 2 - R) / CELL)), j1 = Math.min(nz - 1, Math.ceil((cz + L.d / 2 + R) / CELL));
    const inPlay = i1 >= i0 && j1 >= j0;        // the brush may be out over the background only
    // smooth reads its neighbours before any cell in the brush is changed (averaging about 1 m round, ~2.5 m across)
    const sw = i1 - i0 + 1, smooth = tool === 'smooth' && inPlay ? new Float32Array(sw * (j1 - j0 + 1)) : null;
    const sr = Math.max(1, Math.round(1 / CELL));
    if (smooth) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      let s = 0, n = 0;
      for (let b = -sr; b <= sr; b++) for (let a = -sr; a <= sr; a++) {
        const ii = i + a, jj = j + b;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
        s += L.h[jj * nx + ii]; n++;
      }
      smooth[(j - j0) * sw + i - i0] = s / n;
    }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + 0.5) * CELL - L.w / 2, z = (j + 0.5) * CELL - L.d / 2;
      // a brush smaller than a cell still reaches the one under it
      const dd = Math.hypot(x - cx, z - cz) / Math.max(R, CELL * 0.75);
      if (dd >= 1) continue;
      const f = 1 - dd * dd * (3 - 2 * dd);              // smooth falloff
      const k = j * nx + i;
      switch (tool) {
        case 'raise': L.h[k] += S * f * dt; break;
        case 'lower': L.h[k] -= S * f * dt; break;
        case 'flatten': L.h[k] += (flatH - L.h[k]) * Math.min(1, f * S * dt * 1.5); break;
        case 'smooth': L.h[k] += (smooth[(j - j0) * sw + i - i0] - L.h[k]) * Math.min(1, f * S * dt * 2); break;
        case 'paint': if (dd < 0.75 || Math.random() < f * 2) L.kind[k] = this.brush.kind; break;
      }
      L.h[k] = clamp(L.h[k], H_MIN, H_MAX);
    }
    if (inPlay) this.touchTerrain(i0, j0, i1, j1);
    if (this.bgLayer) this.brushBackground(tool, cx, cz, R, S, flatH, dt);
  }

  // ------------------------------------------------------------------ foliage brush
  // Spacing index for the stroke: plants of each kind in FOL_CELL buckets, and the ground-level boxes of other pieces
  // (no plants inside buildings, cover, rocks, water or spawns).
  foliageIndex() {
    const F = { grass: new Map(), bush: new Map(), tree: new Map(), blockers: [] };
    for (const g of this.level.grass) this.folAdd(F, 'grass', g.x, g.z, g);
    for (const o of this.level.objects) {
      const fk = this.folKindOf(o);
      if (fk) { this.folAdd(F, fk, o.x, o.z, o); continue; }
      if (o.type === 'iwall' || !o._view) continue;
      const b = new THREE.Box3().setFromObject(o._view);
      if (!b.isEmpty()) F.blockers.push(b);
    }
    return F;
  }
  folAdd(F, kind, x, z, item) {
    const key = `${Math.floor(x / FOL_CELL)},${Math.floor(z / FOL_CELL)}`;
    let a = F[kind].get(key);
    if (!a) F[kind].set(key, a = []);
    a.push(item);
  }
  // is there a plant of `kind` closer than r to x, z?
  folNear(F, kind, x, z, r) {
    const i0 = Math.floor((x - r) / FOL_CELL), i1 = Math.floor((x + r) / FOL_CELL), j0 = Math.floor((z - r) / FOL_CELL), j1 = Math.floor((z + r) / FOL_CELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const a = F[kind].get(`${i},${j}`);
      if (a) for (const p of a) if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true;
    }
    return false;
  }
  // 'tree' / 'bush' for the foliage brush's plants (classic pieces, and library models that are trees or bushes)
  folKindOf(o) {
    if (o.type === 'tree' || o.type === 'bush') return o.type;
    return o.type === 'model' ? this.folModelKind?.get(o.model) || null : null;
  }
  // the ground under x, z as Auto sees it
  groundClass(x, z) {
    const kind = KINDS[this.kindAt(x, z)], env = this.level.env;
    if (env === 'snow' || kind === 'snow' || kind === 'ice') return 'snow';
    if (env === 'jungle' || kind === 'jungle' || kind === 'mud') return 'jungle';
    if (kind === 'sand') return 'sand';
    return kind === 'grass' ? 'grass' : 'rocky';
  }
  treeStyleAt(x, z) {
    if (this.brush.treeStyle !== 'auto' && this.brush.treeStyle !== 'classic') return this.brush.treeStyle;
    const g = this.groundClass(x, z);
    return g === 'snow' ? 'snowpine' : g === 'jungle' ? 'jungle' : g === 'grass' && Math.random() < 0.5 ? 'birch' : 'pine';
  }
  // what the brush plants at x, z: { style } for a classic tree / bush ('' for a bush), or { model } (a library id)
  plantAt(kind, x, z) {
    const st = kind === 'tree' ? this.brush.treeStyle : this.brush.bushStyle;
    const sets = kind === 'tree' ? LIB_TREES : LIB_BUSHES, dir = kind === 'tree' ? 'trees/' : 'plants/';
    const classic = () => ({ style: kind === 'tree' ? this.treeStyleAt(x, z) : '' });
    let set = st;
    if (st === 'classic' || TREE_STYLE_LABEL[st]?.startsWith('Classic')) return classic();
    if (st === 'auto') {
      const pick = pickOne((kind === 'tree' ? AUTO_TREES : AUTO_BUSHES)[this.groundClass(x, z)]);
      if (pick === 'c') return classic();
      if (pick.startsWith('c:')) return { style: pick.slice(2) };
      set = pick;
    }
    const key = pickOne(sets[set] || []), id = this.libByKey?.get(dir + key);
    // library trees and cacti collide as a trunk (like the classic trees); other bushes, ferns and flowers not at all
    return id ? { model: id, collide: kind === 'tree' || key.startsWith('cactus') ? 'trunk' : 'none' } : classic();             // (the library loads in the background: classic until it has)
  }

  paintFoliage(cx, cz, erase, dt) {
    const L = this.level, R = this.brush.radius, S = this.brush.strength;
    const kinds = PLANT_KINDS[this.brush.plant];
    if (erase) {
      // clear the picked kinds inside the brush
      if (kinds.includes('grass')) {
        const n = L.grass.length;
        L.grass = L.grass.filter((g) => (g.x - cx) ** 2 + (g.z - cz) ** 2 > R * R);
        if (L.grass.length !== n) { this.grassDirty = true; this.fol = null; }
      }
      for (const o of L.objects.filter((o) => kinds.includes(this.folKindOf(o)) && (o.x - cx) ** 2 + (o.z - cz) ** 2 <= R * R)) { this.removeObject(o); this.fol = null; }
    } else {
      const F = this.fol ||= this.foliageIndex();
      const [hw, hd] = [L.w / 2 + (L.bg ? L.bg.mx : 0) - 0.3, L.d / 2 + (L.bg ? L.bg.mz : 0) - 0.3];
      // tries per second: enough to fill the brush at that spacing in about a second (a full brush just stops
      // finding room)
      let want = 0;
      for (const k of kinds) want += (Math.PI * R * R) / spacingOf(k, S) ** 2 * (kinds.length > 1 ? MIX_WEIGHT[k] : 1);
      this.folAcc = (this.folAcc || 0) + Math.min(200, want * dt * 3);
      for (; this.folAcc >= 1; this.folAcc--) {
        let kind = kinds[0];
        if (kinds.length > 1) { let r = Math.random(); for (const k of kinds) { kind = k; if ((r -= MIX_WEIGHT[k]) < 0) break; } }
        const a = Math.random() * Math.PI * 2, rr = R * Math.sqrt(Math.random());
        const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
        const d = rr / R;
        if (Math.random() > (1 - d * d * (3 - 2 * d)) * 1.6) continue;      // thins out towards the rim
        if (Math.abs(x) > hw || Math.abs(z) > hd) continue;
        const y = this.groundY(x, z);
        if (y === null) continue;
        const e = 0.6, gx = (this.groundY(x + e, z) ?? y) - (this.groundY(x - e, z) ?? y), gz = (this.groundY(x, z + e) ?? y) - (this.groundY(x, z - e) ?? y);
        if (Math.hypot(gx, gz) / (2 * e) > MAX_SLOPE[kind]) continue;     // no plants up cliffs
        const pad = kind === 'tree' ? 0.8 : 0.3;
        if (F.blockers.some((b) => b.min.y < y + 1.2 && b.max.y > y - 0.5 && x > b.min.x - pad && x < b.max.x + pad && z > b.min.z - pad && z < b.max.z + pad)) continue;
        if (this.folNear(F, kind, x, z, spacingOf(kind, S))) continue;
        if (kind === 'tree' && this.folNear(F, 'bush', x, z, 1.5)) continue;
        if (kind === 'bush' && this.folNear(F, 'tree', x, z, 1.5)) continue;
        if (kind === 'grass') {
          if (L.grass.length >= MAX_GRASS) { this.toast(`The grass limit (${MAX_GRASS}) is reached`, true); this.folAcc = 0; break; }
          const g = { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, s: Math.round((0.7 + Math.random() * 0.55) * 100) / 100, t: GRASS_TINT_OF_KIND[this.kindAt(x, z)] ?? 0 };
          L.grass.push(g); this.folAdd(F, 'grass', g.x, g.z, g);
          this.grassDirty = true;
        } else {
          if (L.objects.length >= MAX_OBJECTS) { this.toast(`The object limit (${MAX_OBJECTS}) is reached`, true); this.folAcc = 0; break; }
          const p = this.plantAt(kind, x, z);
          const o = sanitizeObject(p.model
            ? { type: 'model', model: p.model, x, y: y - (kind === 'tree' ? 0.15 : 0.05), z, rot: Math.floor(Math.random() * 360), scale: Math.round((kind === 'tree' ? 0.8 + Math.random() * 0.45 : 0.8 + Math.random() * 0.4) * 100) / 100, collide: p.collide }
            : kind === 'tree'
              ? { type: 'tree', x, y: y - 0.1, z, rot: 0, h: 6 + Math.random() * 4, style: p.style, seed: Math.floor(Math.random() * 1e6) }
              : { type: 'bush', x, y: y - 0.05, z, rot: 0, w: 0.8 + Math.random() * 0.6, seed: Math.floor(Math.random() * 1e6) }, L);
          if (!o || !this.adoptModel(o)) { if (o?.type === 'model') { this.folAcc = 0; break; } continue; }
          L.objects.push(o); this.buildObjectView(o); this.folAdd(F, kind, o.x, o.z, o);
        }
      }
    }
    // the grass mesh is redrawn a few times a second while painting (and once more when the stroke ends)
    if (this.grassDirty && performance.now() - (this.lastGrass || 0) > 120) this.refreshGrass();
  }

  // the same brush on the background's coarse cells (those not hidden under the playable area)
  brushBackground(tool, cx, cz, R, S, flatH, dt) {
    const L = this.level, G = this.bgG, bg = L.bg, C = BG_CELL;
    const i0 = Math.max(0, Math.floor((cx - R - G.x0) / C)), i1 = Math.min(G.nx - 1, Math.floor((cx + R - G.x0) / C));
    const j0 = Math.max(0, Math.floor((cz - R - G.z0) / C)), j1 = Math.min(G.nz - 1, Math.floor((cz + R - G.z0) / C));
    if (i1 < i0 || j1 < j0) return;
    const sw = i1 - i0 + 1, smooth = tool === 'smooth' ? new Float32Array(sw * (j1 - j0 + 1)) : null;
    if (smooth) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      let s = 0, n = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const ii = i + a, jj = j + b;
        if (ii < 0 || jj < 0 || ii >= G.nx || jj >= G.nz) continue;
        s += bg.h[jj * G.nx + ii]; n++;
      }
      smooth[(j - j0) * sw + i - i0] = s / n;
    }
    let any = false;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (bgHole(L, G, i, j)) continue;
      const x = G.x0 + (i + 0.5) * C, z = G.z0 + (j + 0.5) * C;
      // a cell is a 4 m square: let a brush smaller than that still reach the one under it
      const dd = Math.hypot(x - cx, z - cz) / Math.max(R, C * 0.75);
      if (dd >= 1) continue;
      const f = 1 - dd * dd * (3 - 2 * dd), k = j * G.nx + i;
      switch (tool) {
        case 'raise': bg.h[k] += S * f * dt; break;
        case 'lower': bg.h[k] -= S * f * dt; break;
        case 'flatten': bg.h[k] += (flatH - bg.h[k]) * Math.min(1, f * S * dt * 1.5); break;
        case 'smooth': bg.h[k] += (smooth[(j - j0) * sw + i - i0] - bg.h[k]) * Math.min(1, f * S * dt * 2); break;
        case 'paint': if (dd < 0.75 || Math.random() < f * 2) bg.kind[k] = this.brush.kind; break;
      }
      bg.h[k] = clamp(bg.h[k], BG_H_MIN, BG_H_MAX);
      any = true;
    }
    if (any) this.touchTerrain(i0, j0, i1, j1, this.bgLayer);
  }

  // Brush preview under the cursor (rings, strength post, flatten level) and the floating size / strength / height tag.
  drawBrush(h) {
    const R = this.brush.radius, shift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const tool = shift && this.tool === 'raise' ? 'lower' : shift && this.tool === 'lower' ? 'raise' : this.tool;
    const color = tool === 'foliage' ? (shift ? 0xff9a7a : 0x8fd16a) : tool === 'lower' ? 0xff9a7a : tool === 'raise' ? 0xffe08a : tool === 'flatten' ? 0x9fe3ff : tool === 'smooth' ? 0xb8f0a0 : KIND_SWATCH[this.brush.kind];
    const ground = (loop, r, yOf) => {
      const p = loop.geometry.attributes.position;
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2, x = h.point.x + Math.cos(a) * r, z = h.point.z + Math.sin(a) * r;
        p.setXYZ(i, x, yOf(x, z), z);
      }
      p.needsUpdate = true;
      loop.material.color.set(color);
    };
    const onGround = (x, z) => (this.terrainY(x, z) ?? h.point.y) + 0.15;
    ground(this.ringOuter, R, onGround);
    ground(this.ringInner, R * 0.5, onGround);
    const flatY = this.tool === 'flatten' ? (this.stroke && this.brush.flatFrom === 'start' ? this.strokeFlatH : this.brush.flatFrom === 'start' ? Q(h.point.y) : this.brush.flatH) : null;
    this.ringFlat.visible = flatY !== null;
    if (flatY !== null) { ground(this.ringFlat, R * 0.75, () => flatY + 0.05); this.ringFlat.material.color.set(0x9fe3ff); }
    const post = this.ringPost.geometry.attributes.position;
    const len = tool === 'paint' ? 0.6 : 0.4 + this.brush.strength * 0.35;
    post.setXYZ(0, h.point.x, h.point.y + 0.1, h.point.z); post.setXYZ(1, h.point.x, h.point.y + 0.1 + (tool === 'lower' ? -1 : 1) * len, h.point.z);
    post.needsUpdate = true; this.ringPost.material.color.set(color);
    this.ring.visible = true;
    const t = TOOL_BY_ID[tool];
    let tag = `<b>${t.icon} ${t.label}</b> · ${R} m · ${tool === 'paint' ? KIND_LABEL[KINDS[this.brush.kind]] : tool === 'foliage' ? `${shift ? 'clearing ' : ''}${PLANTS[this.brush.plant].toLowerCase()}${shift ? '' : ' · density ' + this.brush.strength.toFixed(1)}` : 'strength ' + this.brush.strength.toFixed(1)}<br>ground ${h.point.y.toFixed(1)} m`;
    if (flatY !== null) tag += ` → ${flatY.toFixed(1)} m`;
    this.showTag(tag);
  }

  showTag(html) {
    const el = $('ed-cursor');
    if (!html) { el.classList.add('hidden'); return; }
    if (el.innerHTML !== html) el.innerHTML = html;
    el.classList.remove('hidden');
    el.style.transform = `translate(${this.mouse.x + 18}px, ${this.mouse.y + 14}px)`;
  }

  // ------------------------------------------------------------------ per frame
  frame(dt) {
    const g = this.g, r = g.renderer;
    // camera
    if (!this.typing()) {
      const k = this.keys, sp = this.cam.dist * (k.has('ShiftLeft') ? 1.6 : 0.7) * dt;
      let fx = 0, fz = 0;
      if (k.has('KeyW')) fz -= 1; if (k.has('KeyS')) fz += 1; if (k.has('KeyA')) fx -= 1; if (k.has('KeyD')) fx += 1;
      if (fx || fz) {
        const cy = Math.cos(this.cam.yaw), sy = Math.sin(this.cam.yaw);
        this.cam.target.x += (fx * cy + fz * sy) * sp;
        this.cam.target.z += (-fx * sy + fz * cy) * sp;
        this.clampTarget();
      }
      if (k.has('KeyQ')) this.cam.yaw += dt * 1.5;
      if (k.has('KeyE')) this.cam.yaw -= dt * 1.5;
    }
    const ty = this.terrainY(this.cam.target.x, this.cam.target.z);
    this.cam.target.y += ((ty ?? 0) - this.cam.target.y) * Math.min(1, dt * 6);
    const { yaw, pitch, dist, target } = this.cam;
    this.camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * dist, target.y + Math.sin(pitch) * dist, target.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    this.camera.lookAt(target);
    const cv = g.canvas;
    const aspect = cv.clientWidth / Math.max(1, cv.clientHeight);
    if (Math.abs(this.camera.aspect - aspect) > 1e-3) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
    this.camera.updateMatrixWorld();

    const t = TOOL_BY_ID[this.tool];
    // sculpting / painting: brushed cells go straight into the drawn terrain, and their chunks are rebuilt live
    if (this.stroke && this.mouse.down === 0) this.applyBrush(dt);
    this.flushTerrain();

    // dragging an object
    // (a group moves with the piece that was grabbed, as one: its height follows the ground under that piece)
    // (nothing moves until the cursor has travelled a few pixels, so a click only selects: no re-snap, no drop to the ground)
    if (this.drag && this.mouse.down === 0 && (this.drag.live ||= Math.hypot(this.mouse.lastX - this.drag.mx, this.mouse.lastY - this.drag.my) > 4)) {
      const d = this.drag, h = this.pick(true, d.skip || d.obj);
      if (h) {
        const o = d.obj;
        const nx = this.snapV(h.point.x + d.ox), nz = this.snapV(h.point.z + d.oz);
        let ny = o.y;
        if (this.follow) {
          ny = h.obj && h.normalY > 0.5 ? h.point.y : (this.terrainY(nx, nz) ?? o.y);
          ny = Math.round(ny * 100) / 100;
        }
        if (nx !== o.x || nz !== o.z || ny !== o.y) {
          if (!d.moved) { this.checkpoint(); d.moved = true; }
          if (d.group) this.groupMove(d, nx - d.start.x, ny - d.start.y, nz - d.start.z);
          else {
            o.x = nx; o.z = nz; o.y = ny;
            Object.assign(o, sanitizeObject(o, this.level));
            this.rebuildObject(o);
          }
        }
      }
    }

    // dragging a gizmo handle, or lighting the one under the cursor
    if (this.gdrag && this.mouse.down === 0) this.dragGizmo();
    this.updateGizmo();
    if (this.tool === 'select' && !this.gdrag && this.mouse.down === -1) {
      const hv = this.mouse.inCanvas ? this.pickGizmo() : null;
      if (hv !== this.gHover) { this.gHover = hv; this.updateGizmo(); }
    }
    const cursor = this.gdrag ? 'grabbing' : this.gHover ? 'grab' : '';
    if (this.g.canvas.style.cursor !== cursor) this.g.canvas.style.cursor = cursor;

    // cursor feedback: brush ring, or the piece about to be placed; ground height under the cursor
    this.ring.visible = false; this.ghost.visible = false;
    if (this.ghostObj) this.ghostObj.visible = false;
    let tagged = false, pos = '';
    if (this.mouse.inCanvas && this.mouse.down !== 2 && this.mouse.down !== 1) {
      const h = this.pick(!!t.place);           // objects only matter when placing (stacking on them)
      const out = h && (Math.abs(h.point.x) > this.level.w / 2 || Math.abs(h.point.z) > this.level.d / 2);
      if (h) pos = `x ${h.point.x.toFixed(1)} · z ${h.point.z.toFixed(1)} · ${h.obj ? 'top' : out ? 'background' : 'ground'} ${h.point.y.toFixed(1)} m`;
      if (t.brush && h) { this.drawBrush(h); tagged = true; }
      else if (t.place && this.ghostBox && h) {
        const y = h.obj && h.normalY < 0.5 ? (this.terrainY(h.point.x, h.point.z) ?? 0) : h.point.y;
        const at = new THREE.Vector3(this.snapV(h.point.x), Math.round(y * 100) / 100, this.snapV(h.point.z));
        this.ghost.box.copy(this.ghostBox).translate(at);
        this.ghost.visible = true;
        if (this.ghostObj) { this.ghostObj.position.copy(at); this.ghostObj.visible = true; }
      }
    }
    if (!tagged) this.showTag(null);
    if (pos !== this._posText) { this._posText = pos; const el = $('ed-pos'); if (el) el.textContent = pos; }

    r.setClearColor(this.scene.background, 1);
    r.clear();
    r.render(this.scene, this.camera);
  }
}

