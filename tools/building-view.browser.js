// Look at a map's building models in the browser preview (http://localhost:8123/renderer/index.html):
//
//   const V = await import('/tools/building-view.browser.js?v=' + Date.now());
//   await V.load('marrow');                    // starts the Firing Range, then swaps in that map (no bots, no server)
//   V.list()                                   // [{id, model, center}] of every building on the map
//   V.look('marrow:corner.a', {dist: 16, yaw: 0.6, h: 6});   // orbit camera on a building and render one frame
//   V.eye([x, y, z], [tx, ty, tz])            // or put the camera anywhere
//   V.swap('marrow:corner.a', 'blockout')      // swap its model live (any MODELS key; collision is untouched)
//
// Frames don't run while the pane is hidden: look()/eye() render one frame themselves. Show the pane to screenshot.
export async function load(id) {
  const P = await import('/tools/preview.browser.js?v=' + Date.now());
  const { MAPS } = await import('/renderer/src/maps.js');
  const game = await P.range();
  game.dummies?.forEach((d) => d.model && (d.model.visible = false));
  game.world.clear();
  const meta = MAPS[id](game.world);
  game.applyEnvironment(meta);
  document.getElementById('hud')?.classList.add('hidden');
  document.getElementById('click-lock')?.classList.add('hidden');
  // while viewing, the game's frame loop only redraws the view camera (no input, no viewmodel)
  if (!game._viewLoop) {
    const orig = game.loop;
    game._viewLoop = true;
    game.loop = function (t) { if (!window.__view) return orig.call(this, t); requestAnimationFrame((tt) => this.loop(tt)); this.last = t; render(); };
  }
  window.__view = true;
  return game.world.buildings.map((b) => b.id);
}

export function list() {
  return window.game.world.buildings.map((b) => {
    const bb = new (window.game.camera.position.constructor)();
    const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (const q of b.boxes) for (let i = 0; i < 3; i++) { box.min[i] = Math.min(box.min[i], q.min.getComponent(i)); box.max[i] = Math.max(box.max[i], q.max.getComponent(i)); }
    bb.set((box.min[0] + box.max[0]) / 2, box.min[1], (box.min[2] + box.max[2]) / 2);
    return { id: b.id, model: b.modelUsed, center: bb.toArray().map((v) => +v.toFixed(1)), size: [0, 1, 2].map((i) => +(box.max[i] - box.min[i]).toFixed(1)) };
  });
}

export function render() {
  const game = window.game;
  if (window.__viewCam) { game.camera.position.copy(window.__viewCam.p); game.camera.lookAt(window.__viewCam.t); }
  game.camera.updateMatrixWorld();
  game.scene.updateMatrixWorld(true);
  game.renderer.render(game.scene, game.camera);
}
export function stop() { window.__view = false; window.__viewCam = null; }

export function eye(pos, target) {
  const T = window.game.camera.position.constructor;
  window.__viewCam = { p: new T(...pos), t: new T(...target) };
  render();
}

export function look(id, { dist = 16, yaw = 0.7, h = 5, ty = 2 } = {}) {
  const b = list().find((x) => x.id === id);
  if (!b) return null;
  const [x, y, z] = b.center;
  eye([x + Math.sin(yaw) * dist, y + h, z + Math.cos(yaw) * dist], [x, y + ty, z]);
  return b;
}

export async function swap(id, model) {
  const { swapBuilding } = await import('/renderer/src/buildings.js');
  const ok = swapBuilding(window.game.world, id, model);
  render();
  return ok;
}

// average brightness (0-255) of a screen rectangle (fractions of the canvas), read right after a fresh render:
// compare a building's model against 'blockout' to keep facades about as bright as before (readability)
export function luma(x0 = 0.4, y0 = 0.4, x1 = 0.6, y1 = 0.6) {
  render();
  const src = window.game.canvas || window.game.renderer.domElement, c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const ctx = c.getContext('2d'); ctx.drawImage(src, 0, 0);
  const d = ctx.getImageData(Math.floor(x0 * c.width), Math.floor(y0 * c.height), Math.max(1, Math.floor((x1 - x0) * c.width)), Math.max(1, Math.floor((y1 - y0) * c.height))).data;
  let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return +(s / (d.length / 4)).toFixed(1);
}
