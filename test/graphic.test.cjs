const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const { ask, defaults, parseAnswer } = require('../src/provider.cjs');
const { previewText } = require('../src/chat-stream.cjs');
const {
  wantsGraphic, splitGraphic, parseGraphic, graphicDocument, libraryFile, panelBounds, overlayBounds, contentPolicy,
} = require('../src/graphic.cjs');

const fence = '\x60\x60\x60';
const block = html => fence + 'html\n' + html + '\n' + fence;

test('only drawing requests ask a local model for a graphic', () => {
  for (const question of ['Draw a diagram of the water cycle', 'Show me a 3D model of a benzene ring',
    'Visualize how TCP handshakes work', 'animate a pendulum', 'Make a flowchart of this process']) {
    assert.equal(wantsGraphic(question), true, question);
  }
  for (const question of ['Where is the save button?', 'What does this error mean?', 'How do I withdraw cash?']) {
    assert.equal(wantsGraphic(question), false, question);
  }
});

test('a trailing html block becomes a panel graphic and leaves the answer text clean', () => {
  const answer = parseAnswer('Here is the cycle.\n\n' + block('<!-- title: Water cycle; width: 640; height: 5000 -->\n<svg></svg>'), false);
  assert.equal(answer.text, 'Here is the cycle.');
  assert.deepEqual({ ...answer.graphic, html: undefined },
    { html: undefined, title: 'Water cycle', mode: 'panel', width: 640, height: 800 });
  assert.match(answer.graphic.html, /<svg><\/svg>$/);
});

test('JSON answers keep their point and gain the graphic that follows', () => {
  const reply = JSON.stringify({ text: 'Marked it.', point: { x: .4, y: .3, label: 'Save' } }) + '\n' +
    block('<!-- title: Marks; mode: overlay -->\n<div style="left:40%"></div>');
  const answer = parseAnswer(reply, true);
  assert.equal(answer.point.label, 'Save');
  assert.equal(answer.graphic.mode, 'overlay');
  assert.equal(parseAnswer(reply, false).graphic.mode, 'panel');
});

test('a graphic alone still produces readable text, and a cut-off block is dropped', () => {
  const alone = parseAnswer(block('<canvas></canvas>'), false);
  assert.equal(alone.text, 'Drawn on your screen.');
  assert.equal(alone.graphic.title, 'Graphic');
  const cut = parseAnswer('A partial drawing.\n' + fence + 'html\n<svg><circle', false);
  assert.deepEqual(cut, { text: 'A partial drawing.' });
  assert.deepEqual(parseAnswer('Plain answer.', false), { text: 'Plain answer.' });
});

test('script template literals with fences do not end the block early', () => {
  const html = '<script>const s = `' + fence + '`;</script><p>ok</p>';
  assert.equal(splitGraphic('Text\n' + block(html)).html.trim(), html);
  assert.equal(parseGraphic(null, '', false), null);
  assert.equal(parseGraphic({ html: 'x'.repeat(300001) }, undefined, false), null);
  assert.equal(parseGraphic({ html: '<b>hi</b>', title: 'From JSON', mode: 'overlay' }, undefined, true).mode, 'overlay');
});

test('the streamed preview never shows graphic code', () => {
  assert.equal(previewText('The cycle has four stages.\n\n' + fence + 'html\n<svg>'), 'The cycle has four stages.');
  assert.equal(previewText('The cycle has four stages.\n' + fence + 'ht'), 'The cycle has four stages.');
});

test('the graphic page blocks the network and maps three.js to bundled files', () => {
  const page = graphicDocument({ html: '<p id="x">hi</p>', mode: 'panel' });
  assert.match(page, /<script type="importmap">.*"three":"pipdesk-graphic:\/\/lib\/three\.module\.js"/);
  assert.match(page, /background:#1c1825/);
  assert.match(graphicDocument({ html: '', mode: 'overlay' }), /background:transparent/);
  assert.match(contentPolicy, /default-src 'none'/);
  assert.doesNotMatch(contentPolicy, /https?:|connect-src|unsafe-eval/);
  const root = path.join(__dirname, '..', 'node_modules', 'three');
  assert.equal(libraryFile('/three.module.js'), path.join(root, 'build', 'three.module.js'));
  assert.equal(libraryFile('/addons/controls/OrbitControls.js'), path.join(root, 'examples', 'jsm', 'controls', 'OrbitControls.js'));
  for (const bad of ['/../package.json', '/addons/../../package.json', '/%2e%2e/secret.js', '/three.module.css', '/a b.js']) {
    assert.equal(libraryFile(bad), null, bad);
  }
});

test('panels stay inside the work area and overlays cover the selection', () => {
  const display = { bounds: { x: 0, y: 0, width: 1000, height: 800 }, workArea: { x: 0, y: 0, width: 1000, height: 760 } };
  const panel = panelBounds(display, { width: 1100, height: 800 });
  assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= 1000 && panel.y + panel.height <= 760);
  assert.deepEqual(overlayBounds(display), display.bounds);
  assert.deepEqual(overlayBounds(display, { x: .1, y: .25, width: .5, height: .5 }), { x: 100, y: 200, width: 500, height: 400 });
});

test('a local model is offered drawing only on request, with room to write it', async () => {
  const bodies = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    bodies.push(JSON.parse(Buffer.concat(chunks).toString()));
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ choices: [{ message: { content: 'Stages shown.\n' + block('<svg></svg>') }, finish_reason: 'stop' }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const settings = { ...defaults, chatUrl: 'http://127.0.0.1:' + server.address().port + '/v1' };
    const signal = new AbortController().signal;
    const drawn = await ask(settings, '', 'Draw a diagram of the water cycle', [], null, signal, { concise: true });
    assert.equal(drawn.graphic.mode, 'panel');
    assert.match(bodies[0].messages[0].content, /You can also draw/);
    assert.doesNotMatch(bodies[0].messages[0].content, /mode: overlay/);
    assert.equal(bodies[0].max_tokens, 12000);
    await ask(settings, '', 'What does this error mean?', [], null, signal, { concise: true });
    assert.doesNotMatch(bodies[1].messages[0].content, /You can also draw/);
    assert.equal(bodies[1].max_tokens, 260);
  } finally {
    server.close();
  }
});

test('a graphic still being written renders its markup without half-written script', () => {
  const { draftBlock, draftHtml } = require('../src/graphic.cjs');
  const raw = 'Here.\n' + fence + 'html\n<!-- title: Cell -->\n<svg><circle r="3"/><te';
  assert.equal(draftHtml(draftBlock(raw)), '<!-- title: Cell -->\n<svg><circle r="3"/>');
  assert.equal(draftHtml('<p>a</p><script>let x = "<b>'), '<p>a</p>');
  assert.equal(draftBlock('No graphic yet.'), '');
  assert.equal(draftBlock('a\n' + block('<p>x</p>')), '<p>x</p>');
  assert.match(graphicDocument({ html: '', mode: 'panel' }), /window\.pipdesk=\{ask:/);
});

test('Claude Code partial messages accumulate into streamed text', () => {
  const { textDeltas } = require('../src/cli-model.cjs');
  const seen = [];
  const feed = textDeltas(text => seen.push(text));
  const delta = text => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
  const lines = delta('Hello') + '\n' + JSON.stringify({ type: 'system', note: 'text_delta' }) + '\n' + delta(' world') + '\n';
  feed(lines.slice(0, 40));
  feed(lines.slice(40));
  feed('not json text_delta\n');
  assert.equal(seen.at(-1), 'Hello world');
  assert.ok(seen.length <= 2);
});

test('Sonnet 5.5 through Claude Code is the shipped preference', () => {
  const { preferred } = require('../src/provider.cjs');
  assert.deepEqual(preferred, { chatProvider: 'claude', cliModel: 'claude-sonnet-5-5' });
});
