// Electron entry point: creates the game window and (optionally) hosts the LAN server.
const { app, BrowserWindow, ipcMain, Menu, screen, dialog } = require('electron');
const path = require('path');
const os = require('os');
const cursorClip = require('./cursorclip');

// The game was renamed Frontline Protocol → Clank War. Electron keeps localStorage (classes, settings, levels) in
// %APPDATA%\<productName>, so pin it to the old folder or every player's saves would vanish.
app.setPath('userData', path.join(app.getPath('appData'), 'Frontline Protocol'));

// Auto-update on launch (updater.js): patched game files, staged critical updates, exe swaps. The LAN server module
// comes from it too (updater.loadServer), since a release can patch server.js.
const updater = require('./updater');
updater.init();

// ---------------------------------------------------------------- developer console lock-out
// Nobody gets a developer console or a debugger into the game:
//   - launched with a debugging switch (--remote-debugging-port for chrome://inspect, --inspect, ...): refuse to start
//   - the Node debugger, NODE_OPTIONS and run-as-Node are switched off inside the exe (fuses: tools/fuses.js)
//   - DevTools is disabled in the window; its shortcuts, or any page or DevTools window we didn't create (e.g. opened
//     over a debugging port), kick you from the match and close the game ("Nice try.")
const DEBUG_SWITCHES = ['remote-debugging-port', 'remote-debugging-pipe', 'remote-debugging-address', 'remote-allow-origins',
  'remote-debugging-targets', 'inspect', 'inspect-brk', 'inspect-port', 'inspect-publish-uid', 'debug', 'debug-brk', 'debug-port',
  'auto-open-devtools-for-tabs'];
function debugLaunch() {
  if (DEBUG_SWITCHES.some((s) => app.commandLine.hasSwitch(s))) return true;
  const bad = (a) => /^-{1,2}(remote-debugging|remote-allow-origins|inspect|debug)/i.test(String(a));
  if (process.argv.some(bad) || process.execArgv.some(bad)) return true;
  if (/--(inspect|debug)/i.test(process.env.NODE_OPTIONS || '')) return true;
  return false;
}
const DEBUG_LAUNCH = debugLaunch();
if (DEBUG_LAUNCH) {
  // no game window is ever made, so a debugger has nothing to inspect. The synchronous box blocks the main thread
  // (a debugger can't create a page meanwhile), then we exit hard.
  app.whenReady().then(() => {
    dialog.showMessageBoxSync({ type: 'warning', title: 'Clank War', message: 'Nice try.', buttons: ['OK'], noLink: true });
    app.exit(1);
  });
}

let win = null;
let server = null;
let confine = false;     // keep the mouse inside the window (in a match), while the window has focus

// Clip the cursor to the window's content area, or release it when we shouldn't hold it.
function applyClip() {
  if (!win || win.isDestroyed() || !confine || !win.isFocused() || win.isMinimized()) { cursorClip.free(); return; }
  cursorClip.clip(screen.dipToScreenRect(win, win.getContentBounds()));
}

// Someone went for the developer console: kick them from the match (the renderer tells the server), say so, close.
let quitting = false;
async function niceTry(reason = 'developer console') {
  if (quitting) return;
  quitting = true;
  confine = false; cursorClip.free();           // let the mouse reach the OK button
  if (win && !win.isDestroyed()) {
    win.webContents.send('dev-detected', reason);
    await new Promise((r) => setTimeout(r, 250));  // time for the kick message to go out
    if (win.isFullScreen()) win.setFullScreen(false);
    await dialog.showMessageBox(win, { type: 'warning', title: 'Clank War', message: 'Nice try.', buttons: ['OK'], noLink: true });
  }
  app.quit();
}

function lanAddresses() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const a of ifs[name] || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  return out;
}

// any web page or DevTools window that isn't our game window (a debugger opening a new target, a DevTools front
// end) gets destroyed on the spot, and its maker kicked
let ownContents = null;
app.on('web-contents-created', (_e, wc) => {
  if (ownContents === null) { ownContents = wc; return; }    // the game window's page is the first one we make
  if (wc === ownContents) return;
  setImmediate(() => { try { wc.close?.(); wc.destroy?.(); } catch (_) {} });
  niceTry('developer console');
});

function createWindow() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 960,
    minHeight: 540,
    backgroundColor: '#0b0d10',
    title: 'Clank War',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      devTools: false,       // no developer console for anyone (F12 / Ctrl+Shift+I do nothing)
    },
  });
  updater.loadWindow(win, path.join(__dirname, 'renderer', 'index.html'));
  // follow the window around; let go whenever it loses focus (Alt+Tab, Win key, another app)
  for (const ev of ['focus', 'move', 'resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen']) win.on(ev, applyClip);
  for (const ev of ['blur', 'minimize', 'hide']) win.on(ev, () => cursorClip.free());
  win.on('closed', () => { cursorClip.stop(); win = null; });
  // Windows drops a clip on some focus changes; refresh it while we should hold it
  setInterval(() => { if (confine && win && !win.isDestroyed() && win.isFocused()) applyClip(); }, 1000);
  // belt and braces: DevTools somehow open, or a debugger attached through the Chrome DevTools Protocol
  win.webContents.on('devtools-opened', () => niceTry());
  setInterval(() => {
    if (!win || win.isDestroyed()) return;
    if (win.webContents.isDevToolsOpened() || win.webContents.debugger.isAttached()) niceTry();
  }, 500);
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
    // F12, Ctrl+Shift+I / J / C (the DevTools shortcuts): DevTools is disabled, and pressing one closes the game
    const devKey = input.key === 'F12' || ((input.control || input.meta) && input.shift && ['i', 'j', 'c'].includes(String(input.key).toLowerCase()));
    if (input.type === 'keyDown' && devKey) { e.preventDefault(); niceTry(); }
  });
}

ipcMain.handle('host-start', async (_e, opts) => {
  if (server) return { ok: true, port: server.port, ips: lanAddresses() };
  if (updater.restartPending()) return { ok: false, error: 'Restart the game to finish updating first' };
  try {
    const { GameServer } = updater.loadServer();
    server = new GameServer({ port: (opts && opts.port) || 27015, build: updater.effectiveBuild() });
    await server.start();
    return { ok: true, port: server.port, ips: lanAddresses() };
  } catch (err) {
    server = null;
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
});

ipcMain.handle('host-stop', async () => {
  if (server) { server.stop(); server = null; }
  return { ok: true };
});

ipcMain.handle('lan-ips', async () => lanAddresses());
ipcMain.handle('confine-cursor', async (_e, on) => { confine = !!on; applyClip(); });
ipcMain.handle('quit', async () => app.quit());
ipcMain.handle('toggle-fullscreen', async () => { if (win) win.setFullScreen(!win.isFullScreen()); });

if (!DEBUG_LAUNCH) app.whenReady().then(() => { updater.start(); createWindow(); });
app.on('before-quit', () => cursorClip.stop());
app.on('window-all-closed', () => {
  cursorClip.stop();
  if (server) server.stop();
  app.quit();
});
