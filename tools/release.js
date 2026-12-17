// Auto-update feed builder (run by .github/workflows/release.yml after `npm run dist`).
//
//   node tools/release.js pack <outDir>     signed manifest.json + one file per game file (named by content hash) + ClankWar.exe
//   node tools/release.js keygen <keyFile>  new Ed25519 signing key; prints the public key to paste into updater.js
//   node tools/release.js list              shows how every shipped file is classified (no key needed)
//
// Every shipped file gets a kind, which decides what the client does when it changes (updater.js):
//   asset     models, maps, buildings, terrain, sounds, animations, styles: hot-loaded on the main menu, no restart
//   critical  weapon balance, rules, netcode, engine, menus: downloaded, then play is locked until the client restarts
//   version   build.js: follows whichever of the two the rest of the release needs
//   shell     the Electron side (main.js, updater.js, ...) and the Electron version: can't be patched, so the whole
//             ClankWar.exe is downloaded and swapped in, restart required
// Anything not listed below is critical, so a new file is safe by default. Move a file to ASSET only if nothing
// outside the asset list depends on a new export of it, and it doesn't change gameplay rules.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const ASSET = [
  /^renderer\/style\.css$/,
  /^renderer\/src\/(models|usermodels|zombiemodel|buildings|vehicles)\.js$/,     // gun / soldier / building / car models
  /^renderer\/src\/assetlib\.js$/,                                                  // level editor model library (data only, made by tools/bake-assets.js)
  /^renderer\/src\/maplib\.js$/,                                                    // the library models the built-in maps use (data only, tools/bake-maplib.js)
  /^renderer\/src\/(maps|map_[a-z0-9_]+|trench|terrain)\.js$/,                     // maps, map kit, terrain + props
  /^renderer\/src\/(voicelines|audio)\.js$/,                                        // announcer + sounds
  /^renderer\/src\/(reloadanim|reload3p)\.js$/,                                     // reload animations
];
const VERSION = ['renderer/src/build.js'];
// files only the exe can bring (they run before the updater, or are the updater), and the main process's npm
// dependencies, compared by version (electron-builder rewrites their package.json files, so no hashes)
const SHELL = ['main.js', 'preload.js', 'cursorclip.js', 'updater.js'];
const SHELL_DEPS = ['ws'];
// patchable files shipped in the exe (must stay in step with package.json build.files)
const PATCHABLE = ['server.js', 'node_modules/three/build/three.module.js'];

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(rel(p));
  }
  return out;
}

function kindOf(file) {
  if (VERSION.includes(file)) return 'version';
  if (ASSET.some((re) => re.test(file))) return 'asset';
  return 'critical';
}

function gameFiles() {
  return [...walk(path.join(ROOT, 'renderer')), ...PATCHABLE].sort();
}

function buildNumber() {
  const m = /BUILD = (\d+);/.exec(fs.readFileSync(path.join(ROOT, 'renderer/src/build.js'), 'utf8'));
  if (!m) throw new Error('renderer/src/build.js: no "BUILD = <n>;" line');
  return +m[1];
}

function pack(outDir) {
  const key = process.env.UPDATE_SIGNING_KEY;
  if (!key) throw new Error('UPDATE_SIGNING_KEY is not set (the Ed25519 private key PEM, a GitHub Actions secret)');
  const exePath = path.join(ROOT, 'dist', 'ClankWar.exe');
  if (!fs.existsSync(exePath)) throw new Error('dist/ClankWar.exe is missing: run `npm run dist` first');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const build = buildNumber();
  const files = {};
  for (const f of gameFiles()) {
    const buf = fs.readFileSync(path.join(ROOT, f));
    const h = sha256(buf);
    const a = `f-${h.slice(0, 32)}`;          // release asset name: content-addressed, flat (asset names can't hold '/')
    files[f] = { sha: h, size: buf.length, kind: kindOf(f), a };
    const dst = path.join(outDir, a);
    if (!fs.existsSync(dst)) fs.writeFileSync(dst, buf);
  }
  const shell = {
    electron: require(path.join(ROOT, 'node_modules/electron/package.json')).version,
    files: Object.fromEntries(SHELL.map((f) => [f, sha256(fs.readFileSync(path.join(ROOT, f)))])),
    deps: Object.fromEntries(SHELL_DEPS.map((d) => [d, require(path.join(ROOT, 'node_modules', d, 'package.json')).version])),
  };
  const exe = fs.readFileSync(exePath);
  fs.writeFileSync(path.join(outDir, 'ClankWar.exe'), exe);

  const manifest = JSON.stringify({
    v: 1,
    build,
    tag: `build-${build}`,
    commit: process.env.GITHUB_SHA || '',
    date: new Date().toISOString(),
    exe: { a: 'ClankWar.exe', sha: sha256(exe), size: exe.length },
    shell,
    files,
  });
  const sig = crypto.sign(null, Buffer.from(manifest), crypto.createPrivateKey(key)).toString('base64');
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ manifest, sig }));
  const counts = {};
  for (const f of Object.values(files)) counts[f.kind] = (counts[f.kind] || 0) + 1;
  console.log(`build ${build}: ${Object.keys(files).length} files (${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')}) + exe → ${rel(outDir)}`);
}

function keygen(file) {
  if (!file) throw new Error('usage: node tools/release.js keygen <private-key-file>');
  if (fs.existsSync(file)) throw new Error(`${file} exists: not overwriting a signing key`);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }));
  console.log(`private key → ${file} (set it as the UPDATE_SIGNING_KEY secret; never commit it)\npublic key for updater.js PUBLIC_KEY:\n${publicKey.export({ type: 'spki', format: 'pem' })}`);
}

const [cmd, arg] = process.argv.slice(2);
if (require.main !== module) { /* required as a library */ }
else if (cmd === 'pack') pack(path.resolve(arg || path.join(ROOT, 'dist', 'release')));
else if (cmd === 'keygen') keygen(arg);
else if (cmd === 'list') { for (const f of gameFiles()) console.log(`${kindOf(f).padEnd(8)} ${f}`); for (const f of SHELL) console.log(`shell    ${f}`); for (const d of SHELL_DEPS) console.log(`shell    npm ${d}`); }
else { console.error('usage: node tools/release.js pack <outDir> | keygen <keyFile> | list'); process.exit(1); }

module.exports = { kindOf, gameFiles, SHELL };
