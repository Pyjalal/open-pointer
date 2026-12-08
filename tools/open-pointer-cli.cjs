const { spawn } = require('node:child_process');
const { createReadStream } = require('node:fs');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { once } = require('node:events');
const { createServer } = require('node:net');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');
const { extractFile } = require('@electron/asar');
const { defaults } = require('../src/provider.cjs');
const { savedDockPlacement } = require('../src/dock-placement.cjs');

const root = path.join(__dirname, '..');
const { values } = parseArgs({ options: {
  script: { type: 'string' },
  speech: { type: 'string' },
  'github-fixture': { type: 'string' },
  'openai-fixture': { type: 'string' },
  executable: { type: 'string' },
  'desktop-fixture': { type: 'string' },
  help: { type: 'boolean' },
} });

async function main() {
  if (values.help) {
    process.stdout.write('Usage: npm --silent run cli -- [--script commands.ndjson] [--speech fixture.wav] [--github-fixture URL] [--openai-fixture URL] [--desktop-fixture layout.json] [--executable Pipdesk.exe]\n');
    return;
  }
  for (const key of ['github-fixture', 'openai-fixture']) {
    if (!values[key]) continue;
    const target = new URL(values[key]);
    if (!['127.0.0.1', '[::1]', 'localhost'].includes(target.hostname) ||
        !['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
      throw new Error('A service fixture must be a loopback HTTP endpoint.');
    }
  }
  const executable = values.executable ? path.resolve(values.executable) : require('electron');
  if (values.executable) {
    try {
      const archive = path.join(path.dirname(executable), 'resources', 'app.asar');
      const main = extractFile(archive, 'src/main.cjs').toString('utf8');
      if (!main.includes('open-pointer-test-pipe')) throw new Error('Missing automation entry point.');
    } catch {
      throw new Error('This executable does not support hidden Pipdesk automation. Build a new Windows package first.');
    }
  }
  const profile = await mkdtemp(path.join(os.tmpdir(), 'open-pointer-cli-'));
  const pipe = process.platform === 'win32' ? '\\\\.\\pipe\\open-pointer-' + randomUUID() : path.join(profile, 'automation.sock');
  const server = createServer();
  let electron;
  let inputLines;
  let socket;
  try {
    if (values['desktop-fixture']) {
      const fixture = JSON.parse(await readFile(path.resolve(values['desktop-fixture']), 'utf8'));
      const settings = { ...defaults, floatingControls: fixture.floatingControls !== false, startCompact: fixture.startCompact === true };
      const position = savedDockPlacement(fixture.position);
      await Promise.all([
        writeFile(path.join(profile, 'settings.json'), JSON.stringify({ settings })),
        writeFile(path.join(profile, 'dock-position.json'), JSON.stringify(position)),
      ]);
    }
    server.listen(pipe);
    await once(server, 'listening');
    const connected = once(server, 'connection', { signal: AbortSignal.timeout(18000) });
    const args = [
      ...(values.executable ? [] : [root]),
      '--open-pointer-test-profile=' + profile,
      '--open-pointer-test-pipe=' + pipe,
      ...(values.speech ? ['--open-pointer-test-speech=' + path.resolve(values.speech)] : []),
      ...(values['github-fixture'] ? ['--open-pointer-test-github=' + values['github-fixture']] : []),
      ...(values['openai-fixture'] ? ['--open-pointer-test-openai=' + values['openai-fixture']] : []),
    ];
    electron = spawn(executable, args, {
      cwd: process.cwd(), stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true,
    });
    const stopped = once(electron, 'close');
    [socket] = await Promise.race([
      connected,
      stopped.then(([code]) => { throw new Error('Electron exited before automation became ready (' + code + ').'); }),
    ]);
    server.close();
    const received = once(socket, 'end');
    socket.pipe(process.stdout, { end: false });
    const input = values.script ? createReadStream(path.resolve(values.script)) : process.stdin;
    inputLines = createInterface({ input, crlfDelay: Infinity });
    const sending = (async () => {
      for await (const line of inputLines) {
        if (socket.destroyed) break;
        if (!socket.write(line + '\n')) await once(socket, 'drain');
      }
      if (!socket.destroyed) socket.write('{"op":"exit"}\n');
    })();
    sending.catch(() => electron.kill());
    const [code] = await stopped;
    await received;
    inputLines.close();
    process.exitCode = code ?? 1;
  } finally {
    inputLines?.close();
    socket?.destroy();
    if (server.listening) server.close();
    if (electron && electron.exitCode === null && electron.signalCode === null) electron.kill();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
