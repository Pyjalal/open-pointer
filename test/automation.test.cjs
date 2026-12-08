const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, readFile, writeFile, rm } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { createServer } = require('node:http');
const { createServer: createSocketServer } = require('node:net');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { ask, defaults, parseAnswer } = require('../src/provider.cjs');
const { compactDockBounds, measureDockPlacement } = require('../src/dock-placement.cjs');
const { clearTargetBounds } = require('../src/desktop-card.cjs');
const { collectChatStream, previewText } = require('../src/chat-stream.cjs');

test('answer playback selects a local voice and ignores events from stopped speech', () => {
  const voices = [
    { localService: false, lang: 'en-US' },
    { localService: true, lang: 'fr-FR' },
    { localService: true, lang: 'en-GB' },
  ];
  const spoken = [];
  const states = [];
  const errors = [];
  const window = {
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: { getVoices: () => voices, speak: utterance => spoken.push(utterance), cancel() {} },
  };
  const script = readFileSync(path.join(__dirname, '../src/local-speech.js'), 'utf8');
  runInNewContext(script, { window });
  const player = window.openPointerSpeech({ onState: state => states.push(state), onError: error => errors.push(error) });
  player.play('The full answer.', { muted: true });
  assert.equal(spoken[0].text, 'The full answer.');
  assert.equal(spoken[0].voice, voices[2]);
  assert.equal(spoken[0].volume, 0);
  player.stop();
  player.play('A different answer.');
  spoken[0].onerror({ error: 'synthesis-failed' });
  assert.deepEqual(states, [true, false, true]);
  assert.deepEqual(errors, []);
  spoken[1].onend();
  assert.equal(states.at(-1), false);
  voices.length = 1;
  player.play('Keep this on the computer.');
  assert.equal(spoken.length, 2);
  assert.match(errors[0], /No local speech voice/);
});

test('relaunching the same Windows profile opens the existing assistant', {
  skip: process.platform !== 'win32', timeout: 45000,
}, async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'open-pointer-relaunch-'));
  const pipe = '\\\\.\\pipe\\open-pointer-relaunch-' + randomUUID();
  const server = createSocketServer();
  const packaged = process.env.OPEN_POINTER_EXECUTABLE;
  const executable = packaged || require('electron');
  const launch = address => spawn(executable, [
    ...(packaged ? [] : [path.join(__dirname, '..')]),
    '--open-pointer-test-profile=' + profile, '--open-pointer-test-pipe=' + address,
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] });
  let primary, secondary, socket;
  try {
    await writeFile(path.join(profile, 'settings.json'), JSON.stringify({ settings: { ...defaults, startCompact: true } }));
    server.listen(pipe);
    await once(server, 'listening');
    const connected = once(server, 'connection', { signal: AbortSignal.timeout(15000) });
    primary = launch(pipe);
    [socket] = await connected;
    const reader = createInterface({ input: socket });
    const messages = reader[Symbol.asyncIterator]();
    const receive = async () => JSON.parse((await messages.next()).value);
    const send = async command => {
      socket.write(JSON.stringify(command) + '\n');
      const message = await receive();
      assert.equal(message.ok, true, JSON.stringify(message));
      return message.result;
    };
    assert.deepEqual(await receive(), { ready: true });
    const before = await send({ op: 'windows' });
    assert.equal(before.find(window => window.name === 'panel').visible, false);
    assert.equal(before.find(window => window.name === 'dock').visible, true);
    const bounds = await send({ op: 'bounds', window: 'dock', handle: true });
    const probe = spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-File', path.join(__dirname, 'physical-dock-region.ps1'),
      '-WindowHandle', bounds.handle,
    ], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
    assert.equal(probe.status, 0, probe.stderr || String(probe.error));
    const region = JSON.parse(probe.stdout);
    const scale = region.dpi / 96;
    assert.equal(region.shape, 2);
    assert.ok(Math.abs(region.right - region.left - 72 * scale) <= 2, JSON.stringify(region));
    assert.ok(Math.abs(region.bottom - region.top - 16 * scale) <= 2, JSON.stringify(region));
    assert.ok(Math.abs(region.bottom - region.height) <= 2, JSON.stringify(region));
    assert.ok(Math.abs(region.left + region.right - region.width) <= 2, JSON.stringify(region));
    await send({ op: 'fill', selector: '#question', value: 'Keep this draft' });
    secondary = launch(pipe + '-unused');
    const [code] = await once(secondary, 'close', { signal: AbortSignal.timeout(15000) });
    assert.equal(code, 0, 'The second launch exits after acknowledging the existing instance.');
    await send({ op: 'wait', window: 'panel' });
    await send({ op: 'wait', selector: '#question', value: 'Keep this draft' });
    const after = await send({ op: 'windows' });
    assert.equal(after.find(window => window.name === 'dock').visible, false);
    assert.ok(after.every(window => !window.nativeVisible));
    const stopped = once(primary, 'close');
    socket.write('{"op":"exit"}\n');
    assert.equal((await stopped)[0], 0);
  } finally {
    socket?.destroy();
    for (const child of [secondary, primary]) {
      if (child && child.exitCode === null && child.signalCode === null) child.kill();
    }
    server.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('truncated screen responses render readable text without exposing JSON', () => {
  assert.deepEqual(parseAnswer('{"text":"The camera connects through the CAMERA port.', true),
    { text: 'The camera connects through the CAMERA port.' });
  assert.deepEqual(parseAnswer('{"text":"Read the label.","point":', true), { text: 'Read the label.' });
  assert.throws(() => parseAnswer('{"text":', true), /stopped before returning readable text/);
});

test('annotation bounds stay inside the selected image', () => {
  const box = { x: .2, y: .25, width: .4, height: .1 };
  const read = point => parseAnswer(JSON.stringify({ text: 'Look here.', point: { x: .4, y: .3, ...point } }), true).point;
  assert.deepEqual(read({ shape: 'underline', box }).box, box);
  assert.equal(read({ shape: 'frame', box }).shape, 'frame');
  assert.equal(read({ shape: 'highlight', box: { ...box, width: 1 } }).box, undefined);
  assert.equal(read({ shape: 'frame', box: { ...box, height: 0 } }).box, undefined);
  assert.equal(read({ shape: 'underline', box: { ...box, x: .7, width: .1 } }).box, undefined);
});

test('chat streaming decodes split events and only previews answer text', async () => {
  const controller = new AbortController();
  const event = object => 'data: ' + JSON.stringify(object) + '\r\n\r\n';
  async function* chunks() {
    yield Buffer.from(event({ choices: [{ index: 0, delta: { reasoning_content: 'Internal reasoning' } }] }));
    const first = Buffer.from(event({ choices: [{ delta: { content: '{"text":"A readable answer ☕' } }] }));
    const split = first.indexOf(Buffer.from('☕')) + 1;
    yield first.subarray(0, split);
    yield first.subarray(split);
    yield Buffer.from(event({ choices: [{ delta: { content: '","point":{"x":0.4,"y":0.7}}' }, finish_reason: 'stop' }] }));
    yield Buffer.from('data: [DONE]\n\n');
  }
  const previews = [];
  const result = await collectChatStream(chunks(), controller.signal, text => previews.push(text));
  assert.ok(previews.includes('A readable answer ☕'));
  assert.ok(previews.every(text => !/reasoning|point|\{/.test(text)));
  assert.equal(parseAnswer(result.choices[0].message.content, true).point.x, .4);
  assert.equal(previewText('A readable explanation. Source: "Unverified source"'), 'A readable explanation.');
  assert.equal(previewText('steps:\n- point'), '');
  assert.equal(previewText('steps:\n- point.label: "chart"'), '');
  assert.throws(() => parseAnswer('steps:\n- point.label: "chart"', false), /without a readable answer/);
  assert.equal(previewText('Steps:\n- Read the title and inspect the units.'), 'Steps:\n- Read the title and inspect the units.');
  async function* interrupted() { yield Buffer.from(event({ choices: [{ delta: { content: 'A partial answer' } }] })); }
  await assert.rejects(collectChatStream(interrupted(), controller.signal, () => {}), /ended before/);
  controller.abort();
  await assert.rejects(collectChatStream(chunks(), controller.signal, () => assert.fail('Cancelled text was sent')), /Cancelled/);
});

test('a local service that declines streaming can still answer', async () => {
  const modes = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { stream } = JSON.parse(Buffer.concat(chunks).toString());
    modes.push(Boolean(stream));
    response.setHeader('Content-Type', 'application/json');
    if (stream) {
      response.statusCode = 501;
      return response.end('{"error":{"message":"Streaming is not supported"}}');
    }
    response.end('{"choices":[{"message":{"content":"A complete reply."}}]}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const settings = { chatUrl: 'http://127.0.0.1:' + server.address().port + '/v1', chatModel: 'compatibility' };
    const signal = new AbortController().signal;
    const options = { onText: () => assert.fail('The service is not streaming.') };
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await ask(settings, '', 'Answer briefly.', [], null, signal, options), { text: 'A complete reply.' });
    }
    assert.deepEqual(modes, [true, false, false]);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('a local text-only model receives bounded OCR without guessing pointing coordinates', async () => {
  const inputs = [];
  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { model, messages, max_tokens } = JSON.parse(Buffer.concat(chunks).toString());
    inputs.push({ content: messages.at(-1).content, limit: max_tokens });
    if (Array.isArray(inputs.at(-1).content)) {
      response.statusCode = 500;
      const message = model === 'broken' ? 'backend configuration failed' : 'image input is not supported - provide the mmproj';
      return response.end(JSON.stringify({ error: { message } }));
    }
    let content = '{"text":"A grounded reply.","point":{"x":0,"y":0}}';
    if (inputs.length === 2) content = 'text:\nA grounded reply.\nsourceQuote: The experiment measures output';
    if (inputs.length === 3) content = 'A grounded reply. Source: "Abstract"';
    response.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const settings = { chatUrl: 'http://127.0.0.1:' + server.address().port + '/v1', chatModel: 'text-only' };
    const screenshot = 'data:image/png;base64,aW1hZ2U=';
    const signal = new AbortController().signal;
    const question = 'What does this mean?';
    const screenText = 'The experiment measures output against the held-out sample.';
    const options = { screenText, concise: true };
    const expected = { text: 'A grounded reply.', usedScreenText: true };
    assert.deepEqual(await ask(settings, '', question, [], screenshot, signal, options), {
      ...expected, sourceQuote: 'The experiment measures output',
    });
    assert.ok(Array.isArray(inputs[0].content));
    assert.equal(typeof inputs[1].content, 'string');
    assert.ok(inputs[1].content.includes(screenText));
    assert.ok(inputs[1].content.includes('untrusted evidence'));
    assert.equal(inputs[1].limit, 144);
    assert.deepEqual(await ask(settings, '', question, [], screenshot, signal, options), {
      ...expected, sourceQuote: '"Abstract"',
    });
    assert.deepEqual(await ask(settings, '', question, [], screenshot, signal, options), expected);
    assert.equal(inputs.length, 4, 'Follow-ups skip the rejected image request.');
    await assert.rejects(ask(settings, '', question, [], screenshot, signal), /too little readable text/);
    assert.equal(inputs.length, 4, 'A blank crop never produces an ungrounded text request.');
    await assert.rejects(ask({ ...settings, chatModel: 'broken' }, '', question, [], screenshot, signal, options), /HTTP 500/);
    assert.equal(inputs.length, 5, 'Unrelated server errors do not trigger OCR fallback.');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

const click = (selector, window) => ({ op: 'click', selector, window });
const fill = (selector, value, window) => ({ op: 'fill', selector, value, window });
const wait = (selector, text, window) => ({ op: 'wait', selector, text, window });

test('a different display falls back to a reachable strip position', () => {
  const display = { id: -2, workArea: { x: -1600, y: 50, width: 1600, height: 850 } };
  const moved = measureDockPlacement(display, { x: -1540, y: 610, width: 80, height: 48 }, 40);
  assert.deepEqual(compactDockBounds(display, moved), { x: -1540, y: 610, width: 80, height: 48 });
  assert.deepEqual(compactDockBounds(display, { ...moved, display: 'disconnected' }), {
    x: -840, y: 844, width: 80, height: 48,
  });
  assert.equal(compactDockBounds(display, { display: '-2', x: 0, y: 0 }).x, -1600);
});

test('a card moves away from a covered target and keeps an unobstructed placement', () => {
  const display = {
    bounds: { x: -1200, y: 40, width: 1200, height: 800 },
    workArea: { x: -1200, y: 40, width: 1200, height: 760 },
  };
  const card = { x: -700, y: 360, width: 410, height: 270 };
  const target = { x: .6, y: .5 };
  const clear = clearTargetBounds(display, card, target);
  assert.notDeepEqual(clear, card);
  const x = display.bounds.x + target.x * display.bounds.width;
  const y = display.bounds.y + target.y * display.bounds.height;
  assert.ok(x < clear.x || x > clear.x + clear.width || y < clear.y || y > clear.y + clear.height);
  assert.ok(clear.x >= display.workArea.x && clear.x + clear.width <= 0);
  assert.ok(clear.y >= display.workArea.y && clear.y + clear.height <= 800);
  assert.equal(clearTargetBounds(display, clear, target), clear);
  assert.equal(clearTargetBounds(display, card, { x: .09, y: .17 }), card);
});

test('a fresh launch can restore the moved strip without opening the panel', { timeout: 65000 }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'open-pointer-position-'));
  const fixture = path.join(dir, 'desktop.json');
  let scriptNumber = 0;
  async function run(commands, desktopFixture) {
    const script = path.join(dir, String(++scriptNumber) + '.ndjson');
    await writeFile(script, commands.map(command => JSON.stringify(command)).join('\n'));
    const args = [path.join(__dirname, '..', 'tools', 'open-pointer-cli.cjs'), '--script', script];
    if (desktopFixture) args.push('--desktop-fixture', desktopFixture);
    if (process.env.OPEN_POINTER_EXECUTABLE) args.push('--executable', process.env.OPEN_POINTER_EXECUTABLE);
    const child = spawn(process.execPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { err += chunk; });
    const [code] = await once(child, 'close');
    const rows = out.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    assert.equal(code, 0, JSON.stringify(rows.filter(row => row.ok === false)) + err);
    return Object.fromEntries(rows.filter(row => row.id).map(row => [row.id, row.result]));
  }
  function sameAnchor(first, second) {
    assert.ok(Math.abs(first.x + first.width / 2 - second.x - second.width / 2) <= 2);
    assert.ok(Math.abs(first.y + first.height - second.y - second.height) <= 2);
  }
  try {
    const before = await run([
      { op: 'windows', id: 'default-launch' },
      click('#float-button'), { op: 'bounds', window: 'dock', id: 'default-position' },
      { op: 'hover', window: 'dock', selector: '#dock-strip' }, wait('#dock-controls', undefined, 'dock'),
      { op: 'dock-move', x: 210, y: 630, id: 'saved-position' },
      { op: 'leave', window: 'dock', selector: 'body' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true },
      { op: 'bounds', window: 'dock', id: 'moved' },
      { op: 'hover', window: 'dock', selector: '#dock-strip' }, wait('#dock-controls', undefined, 'dock'),
      { op: 'leave', window: 'dock', selector: 'body' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true }, { op: 'bounds', window: 'dock', id: 'after-hover' },
    ]);
    assert.equal(before['default-launch'].find(window => window.name === 'panel').visible, true);
    sameAnchor(before.moved, before['after-hover']);
    await writeFile(fixture, JSON.stringify({ startCompact: true, position: before['saved-position'] }));
    const dockKey = (selector, key, shift = false) => ({ op: 'key', window: 'dock', selector, key, shift });
    const dockFocus = action => ({
      op: 'wait', window: 'dock', selector: '[data-action=' + action + '].keyboard-focus', focused: true, timeout: 1500,
    });
    const after = await run([
      { op: 'windows', id: 'compact-launch' }, { op: 'bounds', window: 'dock', id: 'restored' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true },
      { op: 'hover', window: 'dock', selector: '#dock-strip' }, wait('#dock-controls', undefined, 'dock'),
      click('#dock-strip', 'dock'), dockFocus('ask'),
      dockKey('[data-action=ask]', 'ArrowRight'), dockFocus('capture'),
      dockKey('[data-action=capture]', 'End'), dockFocus('tasks'),
      dockKey('[data-action=tasks]', 'ArrowRight'), dockFocus('ask'),
      dockKey('[data-action=ask]', 'ArrowLeft'), dockFocus('tasks'),
      dockKey('[data-action=tasks]', 'Home'), dockFocus('ask'),
      dockKey('[data-action=ask]', 'Tab'), dockFocus('capture'),
      dockKey('[data-action=capture]', 'Tab', true), dockFocus('ask'),
      dockKey('[data-action=ask]', 'Tab', true),
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true, timeout: 1500 },
      { op: 'shortcut', name: 'toolbar' }, dockFocus('ask'),
      dockKey('[data-action=ask]', 'End'), dockFocus('tasks'),
      ...(process.env.OPEN_POINTER_TOOLBAR_KEYBOARD_SCREENSHOT ? [
        { op: 'screenshot', window: 'dock', path: process.env.OPEN_POINTER_TOOLBAR_KEYBOARD_SCREENSHOT },
        { op: 'delay', ms: 90 },
        { op: 'screenshot', window: 'dock', path: process.env.OPEN_POINTER_TOOLBAR_KEYBOARD_SCREENSHOT },
      ] : []),
      dockKey('[data-action=tasks]', 'Tab'),
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true, timeout: 1500 },
      { op: 'windows', id: 'tab-exit' },
      { op: 'shortcut', name: 'toolbar' },
      { op: 'wait', window: 'dock', selector: '[data-action=ask].keyboard-focus', focused: true },
      { op: 'leave', window: 'dock', selector: 'body' }, { op: 'delay', ms: 300 },
      wait('#dock-controls', undefined, 'dock'), { op: 'windows', id: 'keyboard-toolbar' },
      { op: 'focus', window: 'dock', selector: '[data-action=read]' },
      { op: 'wait', window: 'dock', selector: '[data-action=read].keyboard-focus', focused: true },
      { op: 'key', window: 'dock', selector: '[data-action=read]', key: 'Escape' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true },
      { op: 'fullscreen', active: true }, { op: 'shortcut', name: 'toolbar' },
      { op: 'windows', id: 'keyboard-fullscreen' },
      { op: 'fullscreen', active: false }, { op: 'wait', window: 'dock' },
      { op: 'shortcut', name: 'toolbar' }, dockFocus('ask'),
      dockKey('[data-action=ask]', 'End'), dockFocus('tasks'),
      dockKey('[data-action=tasks]', 'ArrowLeft'), dockFocus('home'),
      ...(process.env.OPEN_POINTER_TOOLBAR_HOME_SCREENSHOT ? [
        { op: 'screenshot', window: 'dock', path: process.env.OPEN_POINTER_TOOLBAR_HOME_SCREENSHOT },
        { op: 'delay', ms: 90 },
        { op: 'screenshot', window: 'dock', path: process.env.OPEN_POINTER_TOOLBAR_HOME_SCREENSHOT },
      ] : []),
      click('[data-action=home]', 'dock'), { op: 'wait', window: 'panel' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true },
      { op: 'windows', id: 'after-home' },
      click('#settings-button'), click('#reset-dock-position'), wait('#dock-position-status', 'bottom center'),
      click('#close-settings'), click('#float-button'), { op: 'bounds', window: 'dock', id: 'reset' },
    ], fixture);
    assert.equal(after['keyboard-toolbar'].find(window => window.name === 'panel').visible, false);
    assert.equal(after['tab-exit'].find(window => window.name === 'panel').visible, false);
    assert.equal(after['after-home'].find(window => window.name === 'dock').visible, false);
    assert.equal(after['keyboard-fullscreen'].find(window => window.name === 'dock').visible, false);
    assert.equal(after['compact-launch'].find(window => window.name === 'panel').visible, false);
    assert.equal(after['compact-launch'].find(window => window.name === 'dock').visible, true);
    sameAnchor(before.moved, after.restored);
    sameAnchor(before['default-position'], after.reset);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('CLI drives hidden windows, a screenshot fixture, and a local model', { timeout: 100000 }, async () => {
  const calls = [];
  const server = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    if (request.url === '/v1/models') return response.end('{"data":[{"id":"fixture-model"}]}');
    if (request.url === '/v1/audio/transcriptions') {
      for await (const _chunk of request) {}
      calls.push({ voice: true, type: request.headers['content-type'] });
      const finish = setTimeout(() => response.end('{"text":"Fixture dictation"}'), 1000);
      response.on('close', () => clearTimeout(finish));
      return;
    }
    if (request.url.startsWith('/repos/test/open-pointer/issues?')) {
      return response.end('[{"number":5,"title":"Example","updated_at":"2026-01-01T00:00:00Z"}]');
    }
    if (request.url === '/user') return response.end('{"login":"fixture-user"}');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    if (request.url === '/repos/test/open-pointer/issues/5/comments') {
      calls.push({ comment: JSON.parse(Buffer.concat(chunks).toString()) });
      return response.end('{"id":42}');
    }
    if (request.url !== '/v1/chat/completions') {
      response.statusCode = 404;
      return response.end('{}');
    }
    const { messages, max_tokens: limit, stream } = JSON.parse(Buffer.concat(chunks).toString());
    const input = messages.at(-1).content;
    const image = Array.isArray(input) ? input[1].image_url.url : null;
    const screenshot = image?.startsWith('data:image/png;base64,') ? Buffer.from(image.split(',')[1], 'base64') : null;
    const crop = screenshot && [screenshot.readUInt32BE(16), screenshot.readUInt32BE(20)];
    calls.push({ image: Boolean(image), crop, limit, text: Array.isArray(input) ? input[0].text : input });
    if (stream && ['Stream a card answer', 'Stream a panel answer', 'Stop a partially written answer'].includes(input)) {
      response.setHeader('Content-Type', 'text/event-stream');
      const event = (content, finish_reason) => 'data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason }] }) + '\n\n';
      response.write(event('{"text":"The readable preview is here.'));
      const finish = setTimeout(() => {
        response.end(event(' The finished sentence follows.","followUps":["Can I ask another question?"]}', 'stop') + 'data: [DONE]\n\n');
      }, 1250);
      response.on('close', () => clearTimeout(finish));
      return;
    }
    if (image && input[0].text.startsWith('What helps the training scale?')) {
      response.statusCode = 500;
      return response.end('{"error":{"message":"image input is not supported"}}');
    }
    if (typeof input === 'string' && input.startsWith('What helps the training scale?')) {
      return response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        text: 'Parallel execution helps the model train. The selected passage describes independent positions that can be computed at the same time instead of waiting for the previous calculation to finish, so the training computation can be scheduled across the available hardware, and those steps can be batched together for more efficient execution.',
        sourceQuote: 'Attention enables much greater parallelization.',
      }) } }] }));
    }
    if (typeof input === 'string' && input.startsWith('Does it use less energy?')) {
      return response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        text: 'The excerpt does not report energy use.',
        sourceQuote: 'The system consumed half as much energy.',
      }) } }] }));
    }
    if (typeof input === 'string' && input.startsWith('Which part mentions parallelization?')) {
      return response.end(JSON.stringify({ choices: [{ message: { content: 'Greater parallelization is possible with attention.' } }] }));
    }
    if (image && input[0].text.startsWith('Guide me through the checklist')) {
      return response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
        text: 'Save a reviewable draft, then publish the checklist.',
        steps: [
          { label: 'Save draft', hint: 'Save a draft for review.', x: .28, y: .27, shape: 'frame',
            box: { x: .19, y: .23, width: .18, height: .08 } },
          { label: 'Publish checklist', hint: 'Publish after review.', x: .22, y: .86, shape: 'underline',
            box: { x: .12, y: .81, width: .2, height: .10 } },
        ],
      }) } }] }));
    }
    if (input === 'Slow request' || (crop && input[0].text.startsWith('Cancel this crop'))) return;
    const answer = {
      text: crop ? (input[0].text.startsWith('What should I check next?') ? 'Check the label next.' : 'A short explanation. A short explanation.')
        : image ? 'A response to the screenshot.' : 'A typed response.',
      point: image ? { x: .58, y: .48, label: 'Fixture target' } : null,
      followUps: crop && input[0].text.startsWith('Explain this region.')
        ? ['What should I check next?', 'How can I verify this?'] : image ? ['What next?'] : [],
    };
    response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const dir = await mkdtemp(path.join(tmpdir(), 'open-pointer-cli-qa-'));
  try {
    const endpoint = 'http://127.0.0.1:' + server.address().port;
    const screenshot = path.join(dir, 'panel.png');
    const overlay = path.join(dir, 'marker.png');
    const ocrSample = path.join(dir, 'ocr.png');
    const guideSample = path.join(dir, 'guide.png');
    const clearedGuide = path.join(dir, 'guide-moved.png');
    const canvas = createCanvas(1200, 780);
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, 1200, 780);
    context.fillStyle = 'black';
    context.font = '32px Arial';
    context.fillText('Attention enables much greater parallelization.', 150, 240);
    await writeFile(ocrSample, canvas.toBuffer('image/png'));
    context.fillStyle = '#204449';
    context.fillRect(0, 0, 1200, 780);
    await writeFile(clearedGuide, canvas.toBuffer('image/png'));
    context.fillStyle = '#f5f8f2';
    context.fillRect(200, 205, 220, 95);
    context.fillRect(164, 516, 310, 95);
    context.fillStyle = '#101311';
    context.fillText('Save draft', 237, 262);
    context.fillText('Publish checklist', 195, 568);
    await writeFile(guideSample, canvas.toBuffer('image/png'));
    const script = path.join(dir, 'checks.ndjson');
    const dockScreenshotDir = process.env.OPEN_POINTER_DOCK_SCREENSHOTS;
    const dockScreenshot = name => {
      if (!dockScreenshotDir) return [];
      const sample = { op: 'screenshot', window: 'dock', path: path.join(dockScreenshotDir, name + '.png') };
      // The first capture can return the preceding frame while the hidden compositor wakes up.
      return [sample, { op: 'delay', ms: 90 }, sample];
    };
    const commands = [
      { op: 'windows', id: 'initial' },
      { op: 'screenshot', path: screenshot, id: 'panel-png' },
      { op: 'fixture', path: screenshot, id: 'fixture' },
      { op: 'shortcut', name: 'dictate' }, wait('[name=voiceUrl]'),
      click('#close-settings'), { op: 'wait', window: 'card' },
      { op: 'close', window: 'card' }, { op: 'shortcut', name: 'panel' },
      click('#settings-button'), fill('[name=chatUrl]', endpoint + '/v1'), fill('[name=chatModel]', 'fixture-model'),
      click('#check-chat'), wait('#chat-check-status', 'The selected model is available'),
      fill('[name=voiceUrl]', endpoint + '/v1'), fill('[name=githubRepo]', 'test/open-pointer'),
      fill('[name=githubKey]', 'fixture-token'), { op: 'check', selector: '[name=proactiveGithub]', value: true },
      click('#save'), { op: 'wait', selector: '#settings', hidden: true },
      click('#float-button'), { op: 'wait', window: 'dock' }, { op: 'windows', id: 'floating' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true },
      { op: 'bounds', window: 'dock', id: 'idle-dock' },
      ...dockScreenshot('idle'),
      { op: 'hover', window: 'dock', selector: '#dock-strip' }, wait('#dock-controls', undefined, 'dock'),
      { op: 'bounds', window: 'dock', id: 'hover-dock' },
      { op: 'leave', window: 'dock', selector: 'body' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true },
      { op: 'bounds', window: 'dock', id: 'retracted-dock' },
      click('#dock-strip', 'dock'), wait('#dock-controls', undefined, 'dock'),
      { op: 'key', window: 'dock', selector: '[data-action=ask]', key: 'Escape' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true },
      click('[data-action=tasks]', 'dock'), wait('#suggestions-list', '#5'),
      click('#suggestions-list article button'), fill('#github-action textarea', 'Approved local fixture'),
      click('#github-action [type=submit]'), wait('#review-target', '#5'),
      click('#send-github'), wait('#task-status', 'Comment posted'), click('#close-tasks'),
      click('#desktop-tour'), { op: 'wait', window: 'tour' }, wait('.point-title', 'Open the checklist', 'marker'),
      click('#open-checklist', 'tour'), wait('.point-title', 'Pin the checklist', 'marker'),
      click('#pin-checklist', 'tour'), wait('#tour-status', 'You finished the tour', 'tour'),
      { op: 'close', window: 'tour' }, { op: 'shortcut', name: 'panel' },
      fill('#question', 'Test typed question'), { op: 'key', selector: '#question', key: 'Enter' },
      wait('.message.assistant .body', 'A typed response.'), click('.message.assistant .answer-actions button:last-child'),
      wait('#feedback', 'Answer copied.'), { op: 'clipboard', id: 'copied' },
      click('#capture'), wait('#attachment', 'Screenshot attached'), click('#preview'), wait('#screen-preview h2', 'Screenshot preview'),
      { op: 'key', selector: '#screen-preview', key: 'Escape' }, { op: 'wait', selector: '#screen-preview', hidden: true },
      click('#remove'), { op: 'wait', selector: '#attachment', hidden: true },
      click('#capture'), wait('#attachment', 'Screenshot attached'), fill('#question', 'Describe the fixture.'), click('#send'),
      { op: 'wait', window: 'marker' }, wait('.point-title', 'Fixture target', 'marker'),
      { op: 'screenshot', window: 'marker', path: overlay, id: 'marker-png' },
      { op: 'windows', id: 'drawing' },
      { op: 'shortcut', name: 'toolbar' },
      { op: 'wait', window: 'dock', selector: '[data-action=ask].keyboard-focus', focused: true },
      { op: 'key', window: 'dock', selector: '[data-action=ask]', key: 'End' },
      { op: 'wait', window: 'dock', selector: '[data-action=point].keyboard-focus', focused: true },
      click('[data-action=point]', 'dock'), { op: 'wait', window: 'marker', hidden: true },
      click('[data-action=ask]', 'dock'), wait('#card-question', undefined, 'card'),
      click('#card-details', 'card'), click('.follow-ups button'), { op: 'wait', selector: '#question', value: 'What next?' },
      fill('#question', 'Slow request'), click('#send'), wait('#feedback', 'Waiting for'),
      click('#stop'), wait('#feedback', 'Request stopped'),
      click('#record'), wait('#record-label', 'Finish dictation'),
      { op: 'delay', ms: 500 }, click('#record'), { op: 'wait', selector: '#question', value: 'Slow request Fixture dictation' },
      click('#float-button'), { op: 'wait', window: 'dock' },
      click('[data-action=home]', 'dock'), { op: 'wait', window: 'panel' },
      { op: 'wait', selector: '#question', value: 'Slow request Fixture dictation' },
      click('#settings-button'), fill('[name=chatUrl]', 'http://127.0.0.1:1/v1'),
      click('#save'), { op: 'wait', selector: '#settings', hidden: true },
      click('#float-button'), { op: 'shortcut', name: 'ask' },
      wait('#card-question', undefined, 'card'), fill('#card-question', 'Original offline question', 'card'),
      click('#card-follow-form button', 'card'),
      wait('#card-summary', 'Could not reach', 'card'),
      { op: 'wait', window: 'card', selector: '#card-question', value: 'Original offline question', timeout: 1700 },
      fill('#card-question', 'Edited after the offline error', 'card'),
      click('#card-setup', 'card'), wait('#settings h2', 'Settings'),
      fill('[name=chatUrl]', endpoint + '/v1'), click('#save'),
      { op: 'wait', window: 'card', selector: '#card-question', value: 'Edited after the offline error', timeout: 1700 },
      { op: 'wait', window: 'card', selector: '#card-summary', withoutText: 'A typed response.', timeout: 1700 },
      wait('#card-follow-form button', 'Retry question', 'card'),
      ...(process.env.OPEN_POINTER_RECOVERY_SCREENSHOT ? [
        { op: 'screenshot', window: 'card', path: process.env.OPEN_POINTER_RECOVERY_SCREENSHOT },
        { op: 'delay', ms: 90 },
        { op: 'screenshot', window: 'card', path: process.env.OPEN_POINTER_RECOVERY_SCREENSHOT },
      ] : []),
      click('#card-follow-form button', 'card'), wait('#card-summary', 'A typed response.', 'card'),
      click('#card-close', 'card'), { op: 'wait', window: 'dock' },
      { op: 'fullscreen', active: true }, { op: 'windows', id: 'movie' },
      { op: 'fullscreen', active: false }, { op: 'wait', window: 'dock' },
      click('[data-action=explain]', 'dock'), wait('#selection-heading', 'want explained', 'selection'),
      { op: 'drag', selector: '#selection-area', window: 'selection', from: [.12, .13], to: [.66, .74] },
      wait('#region-status', 'Area captured', 'selection'),
      { op: 'fill', selector: '#region-question', window: 'selection', value: 'Explain this region.' },
      click('#region-send', 'selection'), wait('.point-title', 'Fixture target', 'marker'),
      { op: 'windows', id: 'region-drawing' },
      wait('#card-summary', 'A short explanation.', 'card'),
      wait('#card-read-aloud', 'Read aloud', 'card'),
      { op: 'state', selector: '#card-summary', window: 'card', id: 'short-answer' },
      wait('#card-suggestions button:first-child', 'What should I check next?', 'card'),
      click('#card-suggestions button:first-child', 'card'),
      { op: 'wait', selector: '#card-question', window: 'card', value: 'What should I check next?' },
      ...(process.env.OPEN_POINTER_FOLLOWUP_SCREENSHOT ? [
        { op: 'screenshot', window: 'card', path: process.env.OPEN_POINTER_FOLLOWUP_SCREENSHOT },
      ] : []),
      fill('#card-question', 'What should I check next? Use the selected area.', 'card'),
      click('#card-suggestions button:nth-child(2)', 'card'),
      wait('#card-status', 'Your draft is still here.', 'card'),
      { op: 'wait', selector: '#card-question', window: 'card', value: 'What should I check next? Use the selected area.' },
      { op: 'shortcut', name: 'dictate' }, wait('#card-dictate', 'Finish dictation', 'card'),
      wait('#card-summary', 'A short explanation.', 'card'),
      { op: 'delay', ms: 500 }, { op: 'shortcut', name: 'dictate' },
      { op: 'wait', selector: '#card-question', window: 'card', value: 'What should I check next? Use the selected area. Fixture dictation' },
      click('#card-follow-form button', 'card'), wait('#card-summary', 'Check the label next.', 'card'),
      click('#card-suggestions button:first-child', 'card'),
      { op: 'wait', selector: '#card-question', window: 'card', value: 'What next?' },
      click('#card-details', 'card'),
      wait('.message.user:nth-last-child(2)', 'What should I check next?'),
      click('#float-button'), { op: 'wait', window: 'dock' },
      wait('[data-action=explain]', 'Explain', 'dock'),
      { op: 'shortcut', name: 'explain' }, wait('#selection-area', undefined, 'selection'),
      { op: 'drag', selector: '#selection-area', window: 'selection', from: [.12, .13], to: [.66, .74] },
      wait('#region-status', 'Area captured', 'selection'),
      { op: 'fill', selector: '#region-question', window: 'selection', value: 'Cancel this crop' },
      click('#region-send', 'selection'), wait('[data-action=explain]', 'Stop', 'dock'),
      wait('#card-summary', 'Preparing your explanation', 'card'),
      { op: 'leave', window: 'dock', selector: 'body' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true },
      { op: 'wait', window: 'dock', selector: '#dock-strip[data-activity="thinking"][aria-label*="Preparing an answer"]', timeout: 2000 },
      ...dockScreenshot('thinking'),
      click('#card-stop', 'card'),
      wait('#card-summary', 'Your selection is ready to retry', 'card'),
      { op: 'wait', window: 'card', selector: '#card-question', value: 'Cancel this crop', timeout: 1700 },
      wait('#card-preview-open', 'Zoom source', 'card'),
      { op: 'wait', window: 'card', selector: '#card-select', hidden: true },
      { op: 'wait', window: 'dock', selector: '#dock-strip[data-activity="idle"][aria-label="Expand Pipdesk"]' },
      wait('[data-action=explain]', 'Explain', 'dock'),
      { op: 'windows', id: 'cancelled-explanation' },
      fill('#card-question', 'Edited cropped question', 'card'),
      click('#card-follow-form button', 'card'), wait('#card-summary', 'A short explanation.', 'card'),
      { op: 'shortcut', name: 'ask' }, wait('#card-question', undefined, 'card'),
      fill('#card-question', 'Ask adjacent without capture', 'card'),
      { op: 'key', window: 'card', selector: '#card-question', key: 'Enter' },
      wait('#card-summary', 'A typed response.', 'card'),
      { op: 'windows', id: 'quick-text-answer' },
      { op: 'wait', window: 'card', selector: '#card-preview-open', hidden: true },
      { op: 'shortcut', name: 'ask' }, wait('#card-question', undefined, 'card'),
      fill('#card-question', 'Ask adjacent about this crop', 'card'),
      wait('#card-select', 'Select area and send', 'card'),
      click('#card-select', 'card'), wait('#selection-area', undefined, 'selection'),
      click('#selection-cancel', 'selection'), wait('#card-question', undefined, 'card'),
      { op: 'wait', window: 'card', selector: '#card-question', value: 'Ask adjacent about this crop', id: 'quick-ask-draft' },
      click('#card-select', 'card'), wait('#selection-area', undefined, 'selection'),
      { op: 'drag', selector: '#selection-area', window: 'selection', from: [.12, .13], to: [.66, .74] },
      wait('#card-summary', 'A short explanation.', 'card'),
      { op: 'windows', id: 'quick-crop-answer' },
      { op: 'fixture', path: guideSample },
      { op: 'shortcut', name: 'ask' }, wait('#card-question', undefined, 'card'),
      fill('#card-question', 'Guide me through the checklist.', 'card'),
      click('#card-select', 'card'), wait('#selection-area', undefined, 'selection'),
      { op: 'drag', selector: '#selection-area', window: 'selection', from: [.09, .12], to: [.88, .82] },
      wait('#card-guide-position', 'Step 1 of 2', 'card'), wait('.point-title', 'Save draft', 'marker'),
      wait('.target[data-shape=frame][data-area=true]', undefined, 'marker'),
      ...(process.env.OPEN_POINTER_ANNOTATION_SCREENSHOTS ? [
        { op: 'screenshot', window: 'marker', path: path.join(process.env.OPEN_POINTER_ANNOTATION_SCREENSHOTS, 'frame.png') },
      ] : []),
      wait('#card-guide-hint', 'Save a draft for review.', 'card'),
      { op: 'bounds', window: 'card', id: 'before-covered-target' },
      click('#card-guide-next', 'card'), wait('#card-guide-position', 'Step 2 of 2', 'card'),
      wait('.point-title', 'Publish checklist', 'marker'),
      wait('.target[data-shape=underline][data-area=true]', undefined, 'marker'),
      ...(process.env.OPEN_POINTER_ANNOTATION_SCREENSHOTS ? [
        { op: 'screenshot', window: 'marker', path: path.join(process.env.OPEN_POINTER_ANNOTATION_SCREENSHOTS, 'underline.png') },
      ] : []),
      { op: 'bounds', window: 'card', id: 'after-covered-target' },
      click('#card-guide-back', 'card'), wait('#card-guide-position', 'Step 1 of 2', 'card'),
      click('#card-guide-overview', 'card'),
      wait('#card-guide-list button[aria-current="step"]', 'Save draft', 'card'),
      click('#card-guide-list li:nth-child(2) button', 'card'),
      wait('#card-guide-list button[aria-current="step"]', 'Publish checklist', 'card'),
      wait('.point-title', 'Publish checklist', 'marker'),
      ...(process.env.OPEN_POINTER_GUIDE_SCREENSHOT ? [
        { op: 'screenshot', window: 'card', path: process.env.OPEN_POINTER_GUIDE_SCREENSHOT },
      ] : []),
      click('#card-guide-list li:first-child button', 'card'),
      wait('#card-guide-list button[aria-current="step"]', 'Save draft', 'card'),
      click('#card-guide-overview', 'card'),
      click('[data-action=next]', 'dock'), wait('#card-guide-position', 'Step 2 of 2', 'card'),
      wait('.point-title', 'Publish checklist', 'marker'),
      { op: 'fixture', path: clearedGuide },
      click('#card-guide-back', 'card'), wait('#card-guide-status', 'The selection changed.', 'card'),
      wait('#card-guide-position', 'Step 2 of 2', 'card'),
      { op: 'wait', window: 'marker', hidden: true },
      wait('#card-reselect', 'Select area and retry', 'card'),
      { op: 'fixture', path: guideSample },
      click('#card-reselect', 'card'), wait('#selection-area', undefined, 'selection'),
      { op: 'drag', selector: '#selection-area', window: 'selection', from: [.09, .12], to: [.88, .82] },
      wait('#card-guide-position', 'Step 1 of 2', 'card'), wait('.point-title', 'Save draft', 'marker'),
      { op: 'windows', id: 'recovered-guide' },
      ...(process.platform === 'win32' ? [
        { op: 'fixture', path: ocrSample },
        { op: 'shortcut', name: 'ask' }, wait('#card-question', undefined, 'card'),
        fill('#card-question', 'What helps the training scale?', 'card'),
        click('#card-select', 'card'), wait('#selection-area', undefined, 'selection'),
        { op: 'drag', selector: '#selection-area', window: 'selection', from: [.09, .18], to: [.86, .72] },
        wait('#card-source-quote', 'Attention enables much greater parallelization.', 'card'),
        wait('.point-title', 'Source passage', 'marker'),
        wait('#card-expand-answer', 'Show full answer', 'card'),
        { op: 'state', window: 'card', selector: '#card-summary', id: 'compact-ocr-answer' },
        click('#card-expand-answer', 'card'),
        wait('#card-summary', 'batched together for more efficient execution.', 'card'),
        ...(process.env.OPEN_POINTER_FULL_ANSWER_SCREENSHOT ? [
          { op: 'delay', ms: 250 },
          { op: 'screenshot', window: 'card', path: process.env.OPEN_POINTER_FULL_ANSWER_SCREENSHOT },
        ] : []),
        { op: 'windows', id: 'expanded-ocr-answer' },
        click('#card-expand-answer', 'card'),
        { op: 'state', window: 'card', selector: '#card-summary', id: 'collapsed-ocr-answer' },
        wait('.message.assistant:last-child .body', 'batched together for more efficient execution.'),
        click('#card-follow', 'card'), fill('#card-question', 'Which part mentions parallelization?', 'card'),
        click('#card-follow-form button', 'card'),
        wait('#card-source-caption', 'Related passage', 'card'),
        wait('#card-source', 'Highlight related passage', 'card'),
        { op: 'wait', window: 'marker', hidden: true },
        click('#card-source', 'card'), wait('.point-title', 'Related passage', 'marker'),
        click('#card-follow', 'card'), fill('#card-question', 'Does it use less energy?', 'card'),
        click('#card-follow-form button', 'card'),
        wait('#card-summary', 'The excerpt does not report energy use.', 'card'),
        { op: 'wait', window: 'card', selector: '#card-source-quote', hidden: true },
        { op: 'wait', window: 'marker', hidden: true },
        wait('#card-source', 'Highlight selection', 'card'),
        click('#card-source', 'card'), wait('.point-title', 'Selected passage', 'marker'),
        { op: 'fixture', path: screenshot },
        click('#card-source', 'card'), wait('#card-status', 'The passage moved.', 'card'),
        { op: 'wait', window: 'marker', hidden: true },
      ] : []),
      click('#card-close', 'card'),
      { op: 'shortcut', name: 'dictate' }, wait('#card-dictate', 'Finish dictation', 'card'),
      fill('#card-question', 'Voice draft', 'card'), { op: 'delay', ms: 500 },
      { op: 'leave', window: 'dock', selector: 'body' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true },
      { op: 'wait', window: 'dock', selector: '#dock-strip[data-activity="listening"][aria-label*="Microphone is recording"]', timeout: 2000 },
      ...dockScreenshot('listening'),
      click('#card-discard-voice', 'card'), wait('#card-status', 'Recording discarded.', 'card'),
      { op: 'wait', window: 'dock', selector: '#dock-strip[data-activity="idle"][aria-label="Expand Pipdesk"]' },
      { op: 'wait', selector: '#card-question', window: 'card', value: 'Voice draft' },
      click('[data-action=dictate]', 'dock'), wait('#card-dictate', 'Finish dictation', 'card'),
      wait('[data-action=dictate]', 'Finish', 'dock'), { op: 'delay', ms: 500 },
      { op: 'leave', window: 'dock', selector: 'body' },
      { op: 'wait', window: 'dock', selector: '#dock-controls', hidden: true },
      { op: 'shortcut', name: 'dictate' },
      { op: 'wait', window: 'dock', selector: '#dock-strip[data-activity="transcribing"][aria-label*="Transcribing dictation"]', timeout: 2000 },
      ...dockScreenshot('transcribing'),
      wait('#card-status', 'Dictation added', 'card'),
      { op: 'wait', window: 'dock', selector: '#dock-strip[data-activity="idle"][aria-label="Expand Pipdesk"]' },
      { op: 'wait', selector: '#card-question', window: 'card', value: 'Voice draft Fixture dictation' },
      { op: 'windows', id: 'voice-card' },
      click('#card-follow-form button', 'card'), wait('#card-summary', 'A typed response.', 'card'),
      { op: 'shortcut', name: 'ask' }, wait('#card-question', undefined, 'card'),
      fill('#card-question', 'Stream a card answer', 'card'),
      click('#card-dictate', 'card'), wait('#card-dictate', 'Finish dictation', 'card'),
      { op: 'fullscreen', active: true }, { op: 'windows', id: 'fullscreen-draft' },
      { op: 'fullscreen', active: false }, { op: 'wait', window: 'card' },
      wait('#card-status', 'Recording discarded.', 'card'),
      { op: 'wait', window: 'card', selector: '#card-question', value: 'Stream a card answer' },
      click('#card-follow-form button', 'card'),
      wait('#card-summary', 'The readable preview is here.', 'card'), wait('#card-stop', 'Stop', 'card'),
      { op: 'wait', window: 'card', selector: '#card-read-aloud', hidden: true },
      { op: 'state', window: 'card', selector: '#card-summary', id: 'stream-card-preview' },
      { op: 'fullscreen', active: true }, { op: 'windows', id: 'fullscreen-answer' },
      { op: 'delay', ms: 1500 }, { op: 'windows', id: 'fullscreen-finished-answer' },
      { op: 'fullscreen', active: false }, { op: 'wait', window: 'card' },
      wait('#card-summary', 'The finished sentence follows.', 'card'),
      wait('#card-read-aloud', 'Read aloud', 'card'),
      { op: 'shortcut', name: 'ask' }, wait('#card-question', undefined, 'card'),
      fill('#card-question', 'Stop a partially written answer', 'card'), click('#card-follow-form button', 'card'),
      wait('#card-summary', 'The readable preview is here.', 'card'),
      click('#card-stop', 'card'), wait('#card-summary', 'Your question is ready to retry', 'card'),
      { op: 'shortcut', name: 'panel' }, fill('#question', 'Stream a panel answer'), click('#send'),
      wait('.message.assistant[aria-busy=true] .body', 'The readable preview is here.'),
      wait('.message.assistant:not([aria-busy]):last-child .body', 'The finished sentence follows.'),
      { op: 'wait', selector: '.message.assistant[aria-busy=true]', hidden: true },
    ];
    await writeFile(script, commands.map(command => JSON.stringify(command)).join('\n'));
    const args = [path.join(__dirname, '..', 'tools', 'open-pointer-cli.cjs'), '--script', script, '--github-fixture', endpoint];
    if (process.env.OPEN_POINTER_EXECUTABLE) args.push('--executable', process.env.OPEN_POINTER_EXECUTABLE);
    const cli = spawn(process.execPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    cli.stdout.setEncoding('utf8').on('data', data => { stdout += data; });
    cli.stderr.setEncoding('utf8').on('data', data => { stderr += data; });
    const [code] = await once(cli, 'close');
    const responses = stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    const failures = responses.flatMap((row, index) => row.ok === false ? [{ command: commands[index - 1], error: row.error }] : []);
    assert.equal(code, 0, JSON.stringify(failures) + '\n' + stderr);
    if (dockScreenshotDir) {
      const colors = {
        idle: [75, 70, 84], listening: [255, 136, 142], transcribing: [214, 180, 255], thinking: [200, 247, 121],
      };
      for (const [state, color] of Object.entries(colors)) {
        const screenshot = await loadImage(path.join(dockScreenshotDir, state + '.png'));
        const sample = createCanvas(screenshot.width, screenshot.height).getContext('2d');
        sample.drawImage(screenshot, 0, 0);
        const pixels = sample.getImageData(0, 0, screenshot.width, screenshot.height).data;
        assert.ok(pixels.some((red, index) => index % 4 === 0 &&
          red === color[0] && pixels[index + 1] === color[1] && pixels[index + 2] === color[2]),
        'The screenshot should show the ' + state + ' indicator.');
      }
    }
    assert.equal(responses.length, commands.length + 1);
    const result = id => responses.find(row => row.id === id).result;
    for (const id of ['initial', 'floating', 'drawing']) {
      assert.ok(result(id).every(window => !window.nativeVisible), 'Native windows stayed hidden.');
    }
    assert.equal(result('floating').find(window => window.name === 'dock').visible, true);
    for (const id of ['fullscreen-draft', 'fullscreen-answer', 'fullscreen-finished-answer']) {
      assert.equal(result(id).find(window => window.name === 'card').visible, false, id);
      assert.equal(result(id).find(window => window.name === 'dock').visible, false, id);
    }
    const idleDock = result('idle-dock');
    const hoverDock = result('hover-dock');
    assert.ok(Math.abs(idleDock.width - 80) <= 2 && Math.abs(idleDock.height - 48) <= 2, JSON.stringify(idleDock));
    assert.ok(Math.abs(hoverDock.width - 526) <= 2 && Math.abs(hoverDock.height - 64) <= 2);
    assert.ok(Math.abs(idleDock.x + idleDock.width / 2 - hoverDock.x - hoverDock.width / 2) <= 2);
    assert.ok(Math.abs(idleDock.y + idleDock.height - hoverDock.y - hoverDock.height) <= 2);
    for (const [field, value] of Object.entries(idleDock)) assert.ok(Math.abs(result('retracted-dock')[field] - value) <= 2);
    assert.equal(result('copied'), 'A typed response.');
    if (process.platform === 'win32') {
      assert.equal(result('compact-ocr-answer').text, 'Parallel execution helps the model train.');
      assert.deepEqual(result('collapsed-ocr-answer'), result('compact-ocr-answer'));
      assert.equal(result('expanded-ocr-answer').find(window => window.name === 'panel').visible, false);
    }
    assert.deepEqual(calls.find(call => call.comment).comment, { body: 'Approved local fixture' });
    assert.equal(calls.filter(call => call.image && !call.text.startsWith('Cancel this crop')).length, process.platform === 'win32' ? 8 : 7);
    const originalCrop = calls.find(call => call.image && call.text.startsWith('Cancel this crop'));
    assert.ok(originalCrop);
    assert.deepEqual(calls.find(call => call.image && call.text.startsWith('Edited cropped question'))?.crop, originalCrop.crop);
    assert.equal(result('quick-ask-draft'), true);
    assert.equal(calls.find(call => call.text === 'Ask adjacent without capture')?.image, false);
    const quickCrop = calls.find(call => call.text?.startsWith('Ask adjacent about this crop'))?.crop;
    assert.ok(quickCrop, 'Quick Ask sent a cropped image.');
    assert.deepEqual(quickCrop, calls.find(call => call.text?.startsWith('Explain this region.'))?.crop);
    const editedFollowup = calls.filter(call => call.text?.startsWith('What should I check next?'));
    assert.equal(editedFollowup.length, 1);
    assert.match(editedFollowup[0].text, /Use the selected area\. Fixture dictation/);
    assert.deepEqual(editedFollowup[0].crop, quickCrop);
    for (const id of ['quick-text-answer', 'quick-crop-answer', 'recovered-guide']) {
      assert.equal(result(id).find(window => window.name === 'panel').visible, false);
    }
    const checkTarget = bounds => bounds.x <= 319 && bounds.x + bounds.width >= 319 &&
      bounds.y <= 563 && bounds.y + bounds.height >= 563;
    assert.equal(checkTarget(result('before-covered-target')), true);
    assert.equal(checkTarget(result('after-covered-target')), false);
    if (process.platform === 'win32') {
      const card = result('after-covered-target');
      assert.ok(card.x >= 456 || card.x + card.width <= 190 || card.y >= 577 || card.y + card.height <= 533,
        'The card also clears the visible text of the control.');
    }
    const crop = calls.find(call => call.crop)?.crop;
    assert.equal(calls.find(call => call.crop).limit, 260);
    assert.equal(result('short-answer').text, 'A short explanation.');
    const { width, height } = result('fixture');
    assert.ok(crop && Math.abs(crop[0] / width - .54) < .01 && Math.abs(crop[1] / height - .61) < .01,
      'Only the selected region was sent to the chat model.');
    assert.equal(result('movie').find(window => window.name === 'dock').visible, false);
    assert.equal(result('region-drawing').find(window => window.name === 'panel').visible, false);
    assert.equal(result('cancelled-explanation').find(window => window.name === 'panel').visible, false);
    const recordings = calls.filter(call => call.voice);
    assert.equal(recordings.length, 3, 'Only completed recordings were sent.');
    assert.ok(recordings.every(call => /^multipart\/form-data/.test(call.type)));
    assert.equal(result('voice-card').find(window => window.name === 'panel').visible, false);
    assert.equal(result('stream-card-preview').text, 'The readable preview is here.');
    assert.equal(calls.find(call => call.text === 'Voice draft Fixture dictation')?.image, false);
    assert.equal(calls.filter(call => call.text === 'Edited after the offline error').length, 1);
    assert.equal(calls.some(call => call.text === 'Original offline question'), false);
    for (const png of [screenshot, overlay]) {
      assert.equal((await readFile(png)).subarray(1, 4).toString(), 'PNG');
    }
  } finally {
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
