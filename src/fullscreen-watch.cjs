const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const path = require('node:path');

function watchFullscreen(script, change, focus) {
  if (process.platform !== 'win32') return () => {};
  const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const helper = spawn(executable, ['-NoProfile', '-NonInteractive', '-File', script, '-OwnerPid', String(process.pid)], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
  });
  const input = createInterface({ input: helper.stdout });
  input.on('line', line => {
    const foreground = /^focus (none|self|\d+:-?\d+)$/.exec(line);
    if (foreground) {
      focus?.(foreground[1] === 'none' ? null : foreground[1]);
      return;
    }
    if (line === 'none') change(null);
    const position = /^(-?\d+),(-?\d+)$/.exec(line);
    if (position) change({ x: Number(position[1]), y: Number(position[2]) });
  });
  const reset = () => { change(null); focus?.(null); };
  helper.on('error', reset);
  helper.on('exit', reset);
  return () => { input.close(); helper.kill(); };
}

module.exports = { watchFullscreen };
