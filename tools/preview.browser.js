// Helpers for testing in the browser preview (http://localhost:8123/renderer/index.html), from javascript_tool:
//
//   const P = await import('/tools/preview.browser.js?v=' + Date.now());
//   await P.range({ primary: 'kv47', att: { kv47: { optic: 'dot' } } });   // Firing Range with this loadout
//   P.step(60);                                    // advance 60 frames (~1 s). Needed: a hidden preview pane runs no frames
//   const sent = P.fakeMatch();                    // pretend we're in a match (team 0, id 1); `sent` collects net messages
//   P.aimAt(target.center());                      // stand still and look at a point
//   P.shoot();                                     // fire the held gun once, no spread
//
// window.game is the Game (renderer/src/game.js). Dummies: game.dummies (alive, hp, pos, center()).
// Screenshots of a hidden pane are stale; to check what's drawn, read pixels right after P.step() (see CLAUDE.md).
export const g = () => window.game;

export function step(n = 1) { const game = g(); for (let i = 0; i < n; i++) game.loop(game.last + 16.7); }

export async function range(loadout = {}) {
  const game = g();
  if (game.killcam) game.endKillcam(true);
  game.leave(true);
  game.setLoadout({ ...game.loadout, ...loadout });
  document.getElementById('btn-range').click();
  await new Promise((r) => setTimeout(r, 400));
  game.forceInput = true; game.paused = false;           // input without pointer lock, no pause menu
  document.getElementById('click-lock')?.classList.add('hidden');
  step(20);
  return game;
}

// A stand-in network: we're player 1 on team 0 in a match. Returns the array every sent message is pushed to.
export function fakeMatch() {
  const game = g(), sent = [];
  game.mode = 'mp'; game.myId = 1; game.myTeam = 0; game.phase = 'playing';
  game.net = { send: (m) => sent.push(m), sendState() {}, sendShot: (w, o, e) => sent.push({ t: 'shot', w }), close() {}, rtt: 0 };
  return sent;
}
export function endFakeMatch() { const game = g(); game.net = null; game.mode = 'range'; }

export function aimAt(point) {
  const game = g(), eye = game.player.eyePos(), d = point.clone().sub(eye).normalize();
  game.player.vel?.set(0, 0, 0);
  game.player.yaw = Math.atan2(-d.x, -d.z); game.player.pitch = Math.asin(d.y);
  game.camera.position.copy(eye); game.camera.rotation.set(game.player.pitch, game.player.yaw, 0); game.camera.updateMatrixWorld();
}

export function shoot() {
  const w = g().weapons, sp = w.spreadDeg;
  w.spreadDeg = () => 0; w.fireCd = 0; w.pumpT = 0;
  try { w.fire(g().player, false); } finally { w.spreadDeg = sp; }
}
