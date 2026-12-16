// electron-builder afterPack hook: flip Electron's fuses in the packaged exe so nobody can debug or tamper with it.
//   RunAsNode off                      ELECTRON_RUN_AS_NODE=1 can't turn the exe into a plain Node runtime
//   NodeOptions env off                NODE_OPTIONS=--inspect ... is ignored
//   Node CLI inspect args off          --inspect / --inspect-brk / --inspect-port don't start the Node debugger
//   Embedded asar integrity on         an edited app.asar (say, with the anti-debug checks removed) refuses to load
//   Only load app from asar on         a loose resources/app folder next to it isn't loaded instead
// Chromium's --remote-debugging-port isn't a fuse: main.js refuses to start when it's on the command line.
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  await flipFuses(exe, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });
  console.log(`  • fuses flipped  ${path.basename(exe)}`);
};
