// Runs before `npm run dist` (the "predist" script): sets the build number in renderer/src/build.js.
// Build = BASE + number of commits, so the GitHub release of a commit and a local `npm run dist` of the same commit
// get the same number (players must match the host's build to join). A local build with uncommitted changes gets
// the next number up: the one that commit will be released as. Without git it falls back to adding one.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const BASE = 38;     // the last hand-bumped build before the repo existed
const file = path.join(__dirname, '..', 'renderer', 'src', 'build.js');
const src = fs.readFileSync(file, 'utf8');
const m = /BUILD = (\d+);/.exec(src);
if (!m) throw new Error('build.js: no "BUILD = <n>;" line');

let next;
try {
  const git = (cmd) => execSync(cmd, { cwd: path.join(__dirname, '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const commits = +git('git rev-list --count HEAD');
  const dirty = git('git status --porcelain -- . ":(exclude)renderer/src/build.js"') !== '';
  next = BASE + commits + (dirty ? 1 : 0);
  if (dirty) console.log('uncommitted changes: building as the next commit\'s number');
} catch (_) {
  next = +m[1] + 1;
}
fs.writeFileSync(file, src.replace(m[0], `BUILD = ${next};`));
console.log(`build ${next}`);
