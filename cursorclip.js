// Keeps the mouse cursor inside a screen rectangle (Windows only), using the system's own ClipCursor call.
//
// Electron has no API for this, so a small PowerShell helper process makes the call: it reads "clip L T R B" or
// "free" lines on stdin. PowerShell and its C# compiler ship with Windows, so there's nothing extra to install.
// When the game exits the helper's stdin closes and it releases the cursor on its way out.
const { spawn } = require('child_process');

const SCRIPT = `
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class FPClip {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool ClipCursor(ref RECT r);
  [DllImport("user32.dll", EntryPoint = "ClipCursor")] public static extern bool Free(IntPtr p);
}
'@
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { [void][FPClip]::Free([IntPtr]::Zero); break }
  $p = $line.Split(' ')
  if ($p[0] -eq 'clip' -and $p.Length -eq 5) {
    $r = New-Object FPClip+RECT
    $r.L = [int]$p[1]; $r.T = [int]$p[2]; $r.R = [int]$p[3]; $r.B = [int]$p[4]
    [void][FPClip]::ClipCursor([ref]$r)
  } else { [void][FPClip]::Free([IntPtr]::Zero) }
}
`;

let proc = null, broken = false, clipped = false;

function helper() {
  if (process.platform !== 'win32' || broken) return null;
  if (proc && !proc.killed && proc.exitCode === null) return proc;
  try {
    proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
      { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
    proc.on('error', () => { broken = true; proc = null; });
    proc.on('exit', () => { proc = null; });
    proc.stdin.on('error', () => {});
  } catch (_) { broken = true; proc = null; }
  return proc;
}

// rect: {x, y, width, height} in physical screen pixels
function clip(rect) {
  const p = helper();
  if (!p) return;
  const l = Math.round(rect.x), t = Math.round(rect.y);
  p.stdin.write(`clip ${l} ${t} ${l + Math.round(rect.width)} ${t + Math.round(rect.height)}\n`);
  clipped = true;
}

function free() {
  if (!clipped || !proc) return;
  proc.stdin.write('free\n');
  clipped = false;
}

function stop() {
  if (!proc) return;
  try { proc.stdin.write('free\n'); proc.stdin.end(); } catch (_) {}
  proc = null; clipped = false;
}

module.exports = { clip, free, stop };
