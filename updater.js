// Auto-updater. Runs once, when the client opens: never again until the next launch.
//
// Every push to main publishes a GitHub release (.github/workflows/release.yml, tools/release.js) holding a signed
// manifest.json, every game file named by its content hash, and ClankWar.exe. On launch we fetch the latest manifest,
// check its Ed25519 signature against PUBLIC_KEY, and compare it with what this exe is running:
//   only assets changed (models, maps, sounds...)  download them and hot-load: applied before the menu shows if they
//                                                 arrive in time, otherwise the menu reloads itself (no restart)
//   critical files changed (weapons, rules...)     download and stage them; play (range, host, join, editor) is locked
//                                                 until the client restarts, which applies them
//   the Electron side changed (shell files)        download the new ClankWar.exe, swap it in next to the old one,
//                                                 restart required (play locked meanwhile)
// Patched files live in %APPDATA%\Frontline Protocol\updates (blobs\<sha256>, active.json = manifest in effect,
// staged.json = waiting for a restart). The renderer's file:// requests go through protocol.handle('file'), which
// serves patched files from memory (hash-checked against the signed manifest at launch, so editing the files on disk
// can't change the game) and everything else from the exe. Same file:// origin, so localStorage saves are untouched.
const { app, net, protocol, ipcMain, shell, session } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');
const { fileURLToPath } = require('url');

const REPO = 'zarkeven/ShooterGame_test';
const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;
// Ed25519 public key; the private half is the UPDATE_SIGNING_KEY secret on GitHub (tools/release.js keygen)
const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAf7IwXC84ty6fY5DgJsLjFQDCVwS1yGUMD58Xos6+A8o=
-----END PUBLIC KEY-----`;
// CLANK_UPDATE_FEED: a folder or URL holding manifest.json + assets side by side, instead of GitHub (testing)
const FEED = process.env.CLANK_UPDATE_FEED || '';
// on in the packaged exe; from source (`npm start`) only with CLANK_UPDATE=1 or a test feed
const ENABLED = process.env.CLANK_NO_UPDATE !== '1' && (app.isPackaged || process.env.CLANK_UPDATE === '1' || !!FEED);
const LOAD_WAIT = 2500;          // ms the first page load waits for the check, so a quick asset update needs no reload
const MANIFEST_TIMEOUT = 8000;
const PORTABLE_EXE = process.env.PORTABLE_EXECUTABLE_FILE || '';   // set by electron-builder's portable launcher

const APP_ROOT = __dirname;
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg' };

let dir = '';                    // userData/updates
let active = null;               // verified manifest in effect (null: the exe's own files)
let served = new Map();          // rel path → Buffer, for every active file that differs from the exe's
let win = null;
let loadedBuild = 0;             // build the page was last loaded with
let ready = null;                // resolves when the launch check is over (any outcome)
let lastWrapper = null;          // {manifest, sig} as downloaded
const status = { enabled: ENABLED, state: ENABLED ? 'checking' : 'off', build: 0, latest: 0, kind: '', progress: 0, message: '', justUpdated: 0 };

// ------------------------------------------------------------------ helpers
function log(...a) {
  const line = `[${new Date().toISOString()}] ${a.join(' ')}`;
  console.log('[update]', ...a);
  if (dir) try { fs.appendFileSync(path.join(dir, 'update.log'), line + '\n'); } catch (_) {}
}

const bundledCache = new Map();
function bundledSha(rel) {
  if (!bundledCache.has(rel)) {
    let h = null;
    try { h = sha256(fs.readFileSync(path.join(APP_ROOT, rel))); } catch (_) {}
    bundledCache.set(rel, h);
  }
  return bundledCache.get(rel);
}
function bundledBuild() {
  try { return +(/BUILD = (\d+);/.exec(fs.readFileSync(path.join(APP_ROOT, 'renderer', 'src', 'build.js'), 'utf8')) || [])[1] || 0; } catch (_) { return 0; }
}
const effectiveBuild = () => (active ? active.build : bundledBuild());
const effectiveSha = (rel) => (active && active.files[rel] ? active.files[rel].sha : bundledSha(rel));

const safeRel = (rel) => typeof rel === 'string' && rel.length < 200 && /^[\w.\-/]+$/.test(rel) && !rel.split('/').includes('..') && !rel.startsWith('/');
function verify(wrapper) {
  if (!wrapper || typeof wrapper.manifest !== 'string' || typeof wrapper.sig !== 'string') throw new Error('malformed manifest');
  if (!crypto.verify(null, Buffer.from(wrapper.manifest), PUBLIC_KEY, Buffer.from(wrapper.sig, 'base64'))) throw new Error('bad manifest signature');
  const m = JSON.parse(wrapper.manifest);
  if (m.v !== 1 || !Number.isInteger(m.build) || !m.files || typeof m.files !== 'object') throw new Error('unknown manifest format');
  for (const [rel, f] of Object.entries(m.files)) {
    if (!safeRel(rel) || !/^[0-9a-f]{64}$/.test(f.sha) || !/^[\w.\-]+$/.test(f.a || '')) throw new Error(`bad manifest entry ${rel}`);
  }
  return m;
}
function readManifest(name) {
  const p = path.join(dir, name);
  if (!fs.existsSync(p)) return null;
  try { return verify(JSON.parse(fs.readFileSync(p, 'utf8'))); } catch (e) { log(`${name}: ${e.message}, discarded`); rm(p); return null; }
}
function rm(p) { try { fs.rmSync(p, { force: true }); } catch (_) {} }

// can this exe run that manifest's files? (same Electron, same main-process code)
function shellMatches(m) {
  const s = m.shell || {};
  if (s.electron && s.electron !== process.versions.electron) return false;
  for (const [dep, ver] of Object.entries(s.deps || {})) {
    let have = null;
    try { have = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'node_modules', dep, 'package.json'), 'utf8')).version; } catch (_) {}
    if (have !== ver) return false;
  }
  return Object.entries(s.files || {}).every(([rel, h]) => bundledSha(rel) === h);
}

// load a manifest's patched files into memory; null if any is missing or doesn't match its hash
function loadFiles(m) {
  const out = new Map();
  for (const [rel, f] of Object.entries(m.files)) {
    if (bundledSha(rel) === f.sha) continue;                 // the exe already has this exact file
    let buf = null;
    try { buf = fs.readFileSync(path.join(dir, 'blobs', f.sha)); } catch (_) {}
    if (!buf || sha256(buf) !== f.sha) { log(`build ${m.build}: ${rel} missing or altered`); return null; }
    out.set(rel, buf);
  }
  return out;
}

function setActive(m, files) {
  active = m; served = files;
  status.build = effectiveBuild();
}

// ------------------------------------------------------------------ launch (before app ready: files only)
function init() {
  status.build = bundledBuild();
  if (!ENABLED) return;
  dir = path.join(app.getPath('userData'), 'updates');
  fs.mkdirSync(path.join(dir, 'blobs'), { recursive: true });
  installSelf();

  const base = bundledBuild();
  // a restart is what applies staged files
  const staged = readManifest('staged.json');
  if (staged) {
    const cur = readManifest('active.json');
    if (staged.build > Math.max(base, cur ? cur.build : 0) && shellMatches(staged)) {
      fs.renameSync(path.join(dir, 'staged.json'), path.join(dir, 'active.json'));
      status.justUpdated = staged.build;
      log(`applied staged build ${staged.build}`);
    } else rm(path.join(dir, 'staged.json'));
  }
  const m = readManifest('active.json');
  if (m && m.build <= base) { log(`exe build ${base} ≥ patch build ${m.build}: patch dropped`); rm(path.join(dir, 'active.json')); }
  else if (m && !shellMatches(m)) log(`patch build ${m.build} is for another exe: ignored`);
  else if (m) {
    const files = loadFiles(m);
    if (files) { setActive(m, files); log(`running build ${m.build} (${files.size} patched files on exe build ${base})`); }
    else { rm(path.join(dir, 'active.json')); status.justUpdated = 0; }
  }
  if (!active) status.justUpdated = 0;
  if (status.justUpdated && status.justUpdated !== effectiveBuild()) status.justUpdated = 0;
}

// ------------------------------------------------------------------ file:// handler (after app ready)
const appRootLower = path.resolve(APP_ROOT).toLowerCase() + path.sep;
function relOf(p) {
  const abs = path.resolve(p);
  if (!abs.toLowerCase().startsWith(appRootLower)) return null;
  return abs.slice(appRootLower.length).split(path.sep).join('/');
}
function registerProtocol() {
  protocol.handle('file', (req) => {
    if (served.size) {
      let rel = null;
      try { rel = relOf(fileURLToPath(req.url)); } catch (_) {}
      const buf = rel && served.get(rel);
      if (buf) return new Response(buf, { headers: { 'content-type': MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream' } });
    }
    return net.fetch(req, { bypassCustomProtocolHandlers: true });
  });
}

// ------------------------------------------------------------------ network
async function fetchBuf(url, timeout, onBytes) {
  if (!/^https?:/i.test(url)) {           // a local test feed folder
    const buf = fs.readFileSync(url.startsWith('file:') ? fileURLToPath(url) : url);
    onBytes?.(buf.length);
    return buf;
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  try {
    const res = await net.fetch(url, { signal: ac.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const chunks = [];
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(Buffer.from(value));
      onBytes?.(value.length);
    }
    return Buffer.concat(chunks);
  } finally { clearTimeout(timer); }
}
const feedJoin = (name) => (/^https?:/i.test(FEED) ? `${FEED.replace(/\/$/, '')}/${name}` : path.join(FEED, name));
const manifestUrl = () => (FEED ? feedJoin('manifest.json') : `https://github.com/${REPO}/releases/latest/download/manifest.json`);
const assetUrl = (m, name) => (FEED ? feedJoin(name) : `https://github.com/${REPO}/releases/download/${m.tag}/${name}`);

function push(patch) {
  Object.assign(status, patch);
  if (win && !win.isDestroyed()) win.webContents.send('update-status', { ...status });
}

// download every blob manifest m needs that we don't have (6 at a time)
async function fetchBlobs(m, onBytes) {
  const need = [];
  const seen = new Set();
  for (const [rel, f] of Object.entries(m.files)) {
    if (bundledSha(rel) === f.sha || seen.has(f.sha)) continue;
    seen.add(f.sha);
    const p = path.join(dir, 'blobs', f.sha);
    if (fs.existsSync(p)) { try { if (sha256(fs.readFileSync(p)) === f.sha) continue; } catch (_) {} }
    need.push(f);
  }
  const total = need.reduce((s, f) => s + (f.size || 0), 0);
  let i = 0;
  async function worker() {
    while (i < need.length) {
      const f = need[i++];
      const buf = await fetchBuf(assetUrl(m, f.a), 60000, onBytes);
      if (sha256(buf) !== f.sha) throw new Error(`download of ${f.a} doesn't match the manifest`);
      const p = path.join(dir, 'blobs', f.sha);
      fs.writeFileSync(p + '.tmp', buf);
      fs.renameSync(p + '.tmp', p);
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, need.length) }, worker));
  return { count: need.length, total };
}

// New exes: the portable launcher keeps ClankWar.exe locked while the game runs, and ends any helper process we start
// when the game exits. So the new exe is saved next to it as ClankWar-update.exe; Restart now launches that one with
// --cw-replace=<old exe>, and once the old game has exited it copies itself over ClankWar.exe (installSelf). Closing
// the game instead keeps the download: the next launch finds it (same hash) and asks for the restart straight away.
const UPDATE_EXE = PORTABLE_EXE ? PORTABLE_EXE.replace(/\.exe$/i, '') + '-update.exe' : '';
let pendingExe = '';
async function fetchExe(m, onBytes) {
  if (!PORTABLE_EXE) throw new Error('not running from the portable ClankWar.exe');
  let have = null;
  try { have = sha256(fs.readFileSync(UPDATE_EXE)); } catch (_) {}
  if (have !== m.exe.sha) {
    const buf = await fetchBuf(assetUrl(m, m.exe.a), 15 * 60000, onBytes);
    if (sha256(buf) !== m.exe.sha) throw new Error('downloaded ClankWar.exe doesn\'t match the manifest');
    fs.writeFileSync(UPDATE_EXE + '.download', buf);
    rm(UPDATE_EXE);
    fs.renameSync(UPDATE_EXE + '.download', UPDATE_EXE);
  }
  pendingExe = UPDATE_EXE;
}

// we are the new exe, started by the old one's Restart now: copy ourselves over it once its launcher lets go
function installSelf() {
  const arg = process.argv.find((a) => a.startsWith('--cw-replace='));
  if (!arg || !PORTABLE_EXE) return;
  const target = path.resolve(arg.slice('--cw-replace='.length));
  // only ever the game exe in our own folder
  if (path.dirname(target).toLowerCase() !== path.dirname(path.resolve(PORTABLE_EXE)).toLowerCase() || !/\.exe$/i.test(target)) return;
  let tries = 0;
  const attempt = () => {
    try { fs.copyFileSync(PORTABLE_EXE, target); log(`installed the new exe as ${path.basename(target)}`); }
    catch (e) { if (++tries < 120) setTimeout(attempt, 500); else log(`couldn't replace ${path.basename(target)}: ${e.code || e.message}`); }
  };
  setTimeout(attempt, 300);
}

function gcBlobs() {
  const keep = new Set();
  for (const name of ['active.json', 'staged.json']) {
    const m = readManifest(name);
    if (m) for (const f of Object.values(m.files)) keep.add(f.sha);
  }
  for (const f of fs.readdirSync(path.join(dir, 'blobs'))) if (!keep.has(f)) rm(path.join(dir, 'blobs', f));
}

async function check() {
  const cur = effectiveBuild();
  let m;
  try {
    const wrapper = JSON.parse((await fetchBuf(manifestUrl(), MANIFEST_TIMEOUT)).toString('utf8'));
    m = verify(wrapper);
    lastWrapper = wrapper;
  } catch (e) {
    log(`check failed: ${e.message}`);
    push({ state: 'error', message: 'Couldn\'t check for updates' });
    return;
  }
  push({ latest: m.build });
  if (m.build <= cur) {
    log(`up to date (build ${cur}, latest ${m.build})`);
    if (UPDATE_EXE && path.resolve(UPDATE_EXE) !== path.resolve(PORTABLE_EXE)) rm(UPDATE_EXE);     // an installed exe update
    push({ state: 'current' });
    return;
  }

  // what the new build changes compared with what we're running
  const changed = Object.keys(m.files).filter((rel) => m.files[rel].sha !== effectiveSha(rel));
  const kind = !shellMatches(m) ? 'exe' : changed.some((rel) => m.files[rel].kind === 'critical') ? 'restart' : 'hot';
  log(`build ${m.build} available (running ${cur}): ${kind}, ${changed.length} files changed`);
  push({ state: 'downloading', kind, progress: 0 });

  let got = 0;
  const total = kind === 'exe' ? m.exe.size : changed.reduce((s, rel) => s + (m.files[rel].size || 0), 0);
  const onBytes = (n) => { got += n; push({ progress: total ? Math.min(1, got / total) : 0 }); };
  try {
    if (kind === 'exe') {
      await fetchExe(m, onBytes);
      log(`ClankWar.exe build ${m.build} ready as ${path.basename(UPDATE_EXE)}`);
      push({ state: 'restart', kind });
      return;
    }
    const { count } = await fetchBlobs(m, onBytes);
    const files = loadFiles(m);
    if (!files) throw new Error('downloaded files failed verification');
    if (kind === 'hot') {
      writeManifest('active.json', m);
      setActive(m, files);
      log(`hot-loaded build ${m.build} (${count} files downloaded)`);
      if (!win || loadedBuild === 0) push({ state: 'current', justUpdated: m.build });    // page not loaded yet: it gets them now
      else push({ state: 'hot', justUpdated: m.build });                                  // renderer reloads on the menu
    } else {
      writeManifest('staged.json', m);
      log(`staged build ${m.build} (${count} files downloaded), restart required`);
      push({ state: 'restart', kind });
    }
    gcBlobs();
  } catch (e) {
    log(`update failed: ${e.message}`);
    if (kind === 'exe') push({ state: 'manual', message: !PORTABLE_EXE ? 'not running from ClankWar.exe' : /EACCES|EPERM|EBUSY|EROFS/.test(e.code || '') ? 'its folder can\'t be written to' : 'the download failed' });
    else push({ state: 'error', message: 'Update download failed' });
  }
}

// the signed wrapper is saved exactly as downloaded, so it's re-verified at the next launch
function writeManifest(name, m) {
  if (!lastWrapper || JSON.parse(lastWrapper.manifest).build !== m.build) throw new Error('no signed manifest to save');
  const p = path.join(dir, name);
  fs.writeFileSync(p + '.tmp', JSON.stringify(lastWrapper));
  fs.renameSync(p + '.tmp', p);
}

// ------------------------------------------------------------------ public API (main.js)
function start() {
  if (!ENABLED) { ready = Promise.resolve(); return; }
  registerProtocol();
  ready = check().catch((e) => log(`check crashed: ${e.stack || e}`));
}

// load the game page: waits briefly for the launch check so a quick asset update applies without a reload
async function loadWindow(w, file) {
  win = w;
  await Promise.race([ready, new Promise((r) => setTimeout(r, LOAD_WAIT))]);
  loadedBuild = effectiveBuild();
  if (status.state === 'hot') status.state = 'current';
  await w.loadFile(file);
}

// play is locked while a restart is pending
const restartPending = () => status.state === 'restart' || status.state === 'manual';

// the LAN server module: the patched server.js if this build changed it, else the exe's
let serverMod = null;
function loadServer() {
  if (serverMod) return serverMod;
  const buf = served.get('server.js');
  if (!buf) return (serverMod = require(path.join(APP_ROOT, 'server.js')));
  const file = path.join(APP_ROOT, 'server.js');
  const m = new Module(file, module);
  m.filename = file;
  m.paths = module.paths;                  // resolve 'ws' from the exe's node_modules
  m._compile(buf.toString('utf8'), file);
  return (serverMod = m.exports);
}

function restart() {
  log('restarting to apply the update');
  if (pendingExe) app.relaunch({ execPath: pendingExe, args: [`--cw-replace=${PORTABLE_EXE}`] });
  else if (PORTABLE_EXE) app.relaunch({ execPath: PORTABLE_EXE, args: [] });
  else app.relaunch();
  app.exit(0);
}

ipcMain.handle('update-status', () => ({ ...status }));
ipcMain.handle('update-apply', async () => {         // renderer is on the menu: hot-load the new assets now
  if (!win || win.isDestroyed() || effectiveBuild() === loadedBuild) return false;
  loadedBuild = effectiveBuild();
  status.state = 'current';
  await session.defaultSession.clearCache();
  win.webContents.reloadIgnoringCache();
  return true;
});
ipcMain.handle('update-restart', () => restart());
ipcMain.handle('update-open-page', () => shell.openExternal(RELEASES_PAGE));

module.exports = { init, start, loadWindow, loadServer, effectiveBuild, restartPending, status };
