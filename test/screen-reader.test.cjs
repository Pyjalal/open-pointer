const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, readFile, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createCanvas } = require('@napi-rs/canvas');
const { screenSource, appendView, viewText, excerptBox, readingOrder, screenTitle, quoteLocation, relatedPassage, citationPassages } = require('../src/screen-reader.cjs');
const { indexPaper } = require('../src/paper-index.cjs');

test('screen capture handles missing IDs without substituting another monitor', () => {
  const primary = { id: 11 };
  const secondary = { id: 22 };
  const source = { display_id: '' };
  const other = { display_id: '22' };
  assert.equal(screenSource([source], primary, [primary]), source);
  assert.equal(screenSource([{ display_id: '0' }], primary, [primary]).display_id, '0');
  assert.equal(screenSource([other, source], primary, [primary, secondary]), source);
  assert.equal(screenSource([other, source], secondary, [primary, secondary]), other);
  assert.equal(screenSource([source], secondary, [primary, secondary]), undefined);
  assert.equal(screenSource([source, { display_id: '' }], primary, [primary, secondary]), undefined);
});

test('a relevant uncited line is offered separately from the model citation', () => {
  const line = (text, top) => ({ text, top, left: .1, right: .85, bottom: top + .03 });
  const cited = line('The experiment measured performance on a standard benchmark.', .2);
  const relevant = line('Tiling reduces memory accesses in the exact attention algorithm.', .35);
  const passages = citationPassages({ lines: [cited, relevant] }, [{ text: cited.text, section: 'Abstract' }],
    'How does tiling help exact attention?', 'Tiling reduces memory accesses.');
  assert.equal(passages[0].text, cited.text);
  assert.equal(passages[0].section, 'Abstract');
  assert.equal(passages[1].related, true);
  assert.equal(passages[1].text, relevant.text);
  assert.equal(passages[1].box.y, .35);
});

test('adjacent OCR captures retain novel text and preserve highlight coordinates', () => {
  const line = (text, top) => ({ text, top, left: .1, right: .8, bottom: top + .03 });
  const views = [];
  const repeated = 'Across all plots, researcher agreement was high.';
  appendView(views, { hash: 'a', lines: [line('Methods', .1), line(repeated, .42)] });
  assert.equal(appendView(views, { hash: 'b', lines: [line(repeated, .1), line('The sample covered one season.', .2)] }), true);
  assert.equal(viewText(views[1]), 'The sample covered one season.');
  assert.equal(appendView(views, { hash: 'c', lines: views[1].lines }), false);
  const box = excerptBox(views[1], 'The sample covered one season.');
  assert.equal(box.y, .2);
  assert.equal(excerptBox(views[1], 'An unrelated paragraph.'), null);
});

test('visible two-column paper text keeps its header and reads column by column', () => {
  const line = (text, left, right, top) => ({ text, left, right, top, bottom: top + .025 });
  const lines = [line('Title across both columns', .13, .88, .05)];
  for (let index = 0; index < 5; index++) {
    lines.push(line('Left ' + index, .07, .43, .15 + index * .07));
    lines.push(line('Right ' + index, .55, .9, .156 + index * .07));
  }
  const ordered = readingOrder(lines).map(item => item.text);
  assert.equal(ordered[0], 'Title across both columns');
  assert.equal(ordered[5], 'Left 4');
  assert.equal(ordered[6], 'Right 0');
});

test('a fragment of body text is not used as the title of a screen reading', () => {
  const view = text => ({ lines: [{ text }] });
  assert.equal(screenTitle(view('Researchers spend a great deal of time reading research pa-')), 'Screen reading');
  assert.equal(screenTitle(view('How to Read a Paper')), 'How to Read a Paper');
});

test('a cropped paragraph without headings still produces a source-backed reading passage', () => {
  const text = 'Scientific articles are easier to scan by looking at their figures and reading the captions carefully.';
  const paper = indexPaper([{ number: 1, text }], { screen: true });
  assert.equal(paper.brief[0].title, 'Selected passage');
  assert.equal(paper.brief[0].evidence.text, text);
  assert.equal(paper.brief[0].evidence.page, 1);
});

test('a supporting quote must be unique and match the supplied OCR text', () => {
  const text = 'Attention enables much greater parallelization.';
  const words = text.split(' ').map((text, index) => ({
    text, left: .1 + index * .1, right: .17 + index * .1, top: .3, bottom: .34,
  }));
  const location = quoteLocation([words], 'attention enables much greater', text);
  assert.equal(location.text, 'Attention enables much greater');
  assert.equal(location.box.x, .1);
  assert.ok(Math.abs(location.box.width - .37) < .001);
  assert.equal(quoteLocation([words, words], text, text), null);
  assert.equal(quoteLocation([words], 'Attention reduces memory usage significantly', text), null);
  assert.equal(quoteLocation([words], text, 'The supplied excerpt stopped earlier.'), null);
});

test('a related passage must match topical answer terms at a distinctive location', () => {
  const line = (text, top) => ({ text, top, left: .2, right: .8, bottom: top + .04 });
  const lines = [
    line('Previous sequence models used recurrence and convolution.', .1),
    line('The Transformer architecture is based solely on attention mechanisms.', .2),
    line('The experiments covered two machine translation tasks.', .3),
  ];
  const question = 'What replaces recurrence in the Transformer?';
  const answer = 'The Transformer uses attention mechanisms.';
  const text = lines.map(item => item.text).join('\n');
  const passage = relatedPassage(lines, text, question, answer);
  assert.equal(passage.text, lines[1].text);
  assert.equal(passage.related, true);
  assert.equal(passage.box.y, .2);
  assert.equal(relatedPassage(lines, text, 'What did power cost?', 'Energy use declined substantially.'), null);
  assert.equal(relatedPassage(lines, lines[0].text, question, answer), null);
  assert.equal(relatedPassage([...lines, line(lines[1].text, .6)], text, question, answer), null);
});

function fixture(lines, excluded) {
  const canvas = createCanvas(1200, 780);
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#151515';
  context.font = '26px Arial';
  lines.forEach((line, index) => context.fillText(line, 140, 115 + index * 44));
  if (excluded) context.fillText('EXCLUDED', 1044, 115);
  return canvas.toBuffer('image/png');
}

const wait = (selector, text, window) => ({ op: 'wait', selector, text, window, timeout: 14000 });
const click = (selector, window) => ({ op: 'click', selector, window });
const drag = { op: 'drag', window: 'selection', selector: '#selection-area', from: [.08, .09], to: [.8, .85] };

test('hidden screen reading crops, combines scroll views, highlights passages and opens a 3D guide', {
  skip: process.platform !== 'win32', timeout: 110000,
}, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'open-pointer-screen-reader-'));
  try {
    const first = path.join(dir, 'first.png');
    const second = path.join(dir, 'second.png');
    const camera = path.join(dir, 'camera.png');
    const unrelated = path.join(dir, 'unrelated.png');
    const screen = path.join(dir, 'reader-review.png');
    const script = path.join(dir, 'workflow.ndjson');
    await writeFile(first, fixture([
      'Cedar Field Survey', 'Abstract',
      'We propose a new protocol for testing forest surveys.',
      'The study compares the selected methods across two sites.',
      'Methods', 'We measured growth with two independent field teams.',
    ], true));
    await writeFile(second, fixture([
      'We measured growth with two independent field teams.',
      'Results', 'Accuracy reached 86 percent against the baseline.',
      'Limitations', 'The results reflect a single growing season.',
    ]));
    await writeFile(camera, fixture([
      'Raspberry Pi 4 Model B camera installation',
      'Connect the Camera Module to the CAMERA connector.',
      'Install the 15-pin ribbon cable while the board is off.',
      'CAMERA connector',
    ]));
    await writeFile(unrelated, fixture(['Raspberry Pi 5 Camera Module', 'Connect the camera ribbon to CAM/DISP0.']));
    const load = file => ({ op: 'fixture', path: file });
    const begin = [click('#paper-open-screen'), wait('#selection-area', undefined, 'selection')];
    const dockBegin = [click('[data-action=read]', 'dock'), wait('#selection-area', undefined, 'selection')];
    const commands = [
      load(first), click('#float-button'), { op: 'wait', window: 'dock' }, ...dockBegin,
      { op: 'key', selector: '#selection-area', key: 'Escape', window: 'selection' },
      { op: 'wait', window: 'selection', hidden: true }, { op: 'windows', id: 'dock-cancelled' },
      ...dockBegin, drag, wait('#card-more-views', 'Capture more views', 'card'),
      { op: 'wait', window: 'card', selector: '#card-more-views', enabled: true },
      click('#card-more-views', 'card'), wait('#region-status', '1 view captured', 'selection'),
      load(second), click('#region-add', 'selection'), wait('#region-status', '2 views captured', 'selection'),
      click('#region-done', 'selection'), wait('#card-reading-guide', undefined, 'card'),
      click('#card-reading-guide', 'card'), wait('#card-source-picker', 'Evidence and results · View 2', 'card'),
      { op: 'select', window: 'card', selector: '#card-source-picker', value: '1' },
      wait('#card-source-quote', '86 percent', 'card'),
      click('#card-preview-open', 'card'), wait('#card-preview-mark', undefined, 'card'),
      click('#card-preview-back', 'card'),
      click('#card-source', 'card'), wait('.point-title', 'Evidence and results', 'marker'),
      load(first), click('#card-source', 'card'), wait('#card-status', 'passage moved', 'card'),
      { op: 'windows', id: 'floating-scroll' },
      click('#card-paper', 'card'), wait('#paper-meta', '2 captured views'),
      click('#close-papers'),
      { op: 'shortcut', name: 'panel' }, click('#papers-button'), ...begin, drag, wait('#region-status', '1 view captured', 'selection'),
      { op: 'windows', id: 'selection-hidden' }, click('#region-add', 'selection'),
      wait('#region-status', 'already captured', 'selection'),
      click('#region-follow', 'selection'), wait('#region-follow', 'Pause scroll capture', 'selection'),
      load(second), wait('#region-status', '2 views captured', 'selection'),
      load(first), { op: 'delay', ms: 1050 }, wait('#region-status', '2 views captured', 'selection'),
      load(second), { op: 'source-focus', source: 'different-window' },
      wait('#region-status', 'source window changed', 'selection'),
      wait('#region-follow', 'Capture as I scroll', 'selection'),
      { op: 'source-focus', source: 'fixture' }, click('#region-done', 'selection'),
      wait('#papers-title', 'Cedar Field Survey'), wait('#paper-meta', '2 captured views'),
      { op: 'wait', selector: '#paper-send', enabled: true },
      wait('#paper-brief', '86 percent'), { op: 'state', selector: '#paper-brief', id: 'brief' },
      click('#paper-start-guide'), wait('#paper-guide-step', 'Question and context'),
      click('#paper-guide-next'), wait('#paper-guide-step', 'Main contribution'),
      click('#paper-brief section:nth-child(4) button'), wait('#paper-citation-label', 'View 2'),
      wait('#paper-view-box'), click('#paper-zoom'), wait('#paper-zoom', 'Fit captured view'),
      { op: 'screenshot', path: screen }, click('#paper-highlight'),
      wait('.point-title', 'Results', 'marker'), { op: 'windows', id: 'marker-hidden' },
      { op: 'shortcut', name: 'panel' }, load(first), click('#paper-highlight'),
      wait('#paper-highlight-status', 'no longer in the same place'),
      ...begin, drag, wait('#region-status', '1 view captured', 'selection'),
      click('#region-follow', 'selection'), wait('#region-follow', 'Pause scroll capture', 'selection'),
      load(unrelated), wait('#region-status', 'overlap the last view', 'selection'),
      click('#region-done', 'selection'), wait('#paper-meta', '1 captured view'),
      load(unrelated), ...begin, drag, wait('#region-status', '1 view captured', 'selection'),
      click('#region-done', 'selection'), wait('#papers-title', 'Raspberry Pi 5'),
      { op: 'wait', selector: '#paper-visual-guide', hidden: true },
      load(camera), ...begin, drag, wait('#region-status', '1 view captured', 'selection'),
      click('#region-done', 'selection'), wait('#paper-visual-guide', 'Open 3D camera walkthrough'),
      click('#paper-visual-guide'), wait('#visual-guide[open]'), wait('#visual-guide-step-title', 'Disconnect power'),
      click('#visual-guide-next'), wait('#visual-guide-step-title', 'Open the camera connector'),
      click('#visual-guide-step-3'), wait('#visual-guide-step-title', 'Seat the ribbon cable'),
      click('#visual-guide-zoom-in'), click('#visual-guide-zoom-out'), click('#visual-guide-reset'),
      click('#visual-guide-step-5'), wait('#visual-guide-step-title', 'Power on and test'),
      click('#visual-guide-close'), wait('#papers-title', 'Raspberry Pi 4 Model B'),
      click('#close-papers'), click('#float-button'), { op: 'wait', window: 'dock' },
      click('[data-action=explain]', 'dock'), wait('#selection-area', undefined, 'selection'),
      drag, wait('#region-status', 'Area captured', 'selection'),
      { op: 'fill', selector: '#region-question', window: 'selection', value: 'What goes into this socket?' },
      click('#region-send', 'selection'), wait('.point-title', 'CAMERA connector', 'marker'),
      wait('#card-title', 'Connect a Raspberry Pi camera', 'card'),
      wait('#visual-guide-step-title', 'Disconnect power', 'card'),
      click('#visual-guide-next', 'card'), wait('#visual-guide-step-title', 'Open the camera connector', 'card'),
      click('#card-follow', 'card'),
      { op: 'fill', selector: '#card-question', window: 'card', value: 'Which way should the ribbon face?' },
      click('#card-follow-form button', 'card'),
      wait('#card-summary', 'contacts facing away', 'card'),
      wait('#visual-guide-step-title', 'Seat the ribbon cable', 'card'),
      { op: 'windows', id: 'desktop-camera' },
      click('#card-details', 'card'),
      wait('.message.assistant .body', 'The separate 15-pin ribbon cable plugs into it.'),
    ];
    await writeFile(script, commands.map(command => JSON.stringify(command)).join('\n'));
    const args = [path.join(__dirname, '..', 'tools', 'open-pointer-cli.cjs'), '--script', script];
    if (process.env.OPEN_POINTER_EXECUTABLE) args.push('--executable', process.env.OPEN_POINTER_EXECUTABLE);
    const child = spawn(process.execPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', data => { stdout += data; });
    child.stderr.setEncoding('utf8').on('data', data => { stderr += data; });
    const [code] = await once(child, 'close');
    const results = stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    const failures = results.flatMap((item, index) => item.ok === false ? [[commands[index - 1], item.error]] : []);
    assert.equal(code, 0, JSON.stringify(failures) + '\n' + stderr);
    const result = id => results.find(item => item.id === id).result;
    assert.doesNotMatch(result('brief').text, /EXCLUDED/);
    assert.equal(result('dock-cancelled').find(win => win.name === 'panel').visible, false);
    assert.equal(result('floating-scroll').find(win => win.name === 'panel').visible, false);
    assert.equal(result('desktop-camera').find(win => win.name === 'panel').visible, false);
    for (const id of ['selection-hidden', 'marker-hidden']) assert.ok(result(id).every(win => !win.nativeVisible));
    assert.equal((await readFile(screen)).subarray(1, 4).toString(), 'PNG');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
