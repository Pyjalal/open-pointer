const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, readFile, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createCanvas } = require('@napi-rs/canvas');
const { indexPaper, chooseEvidence, enumeratedAnswer, relativeMetricAnswer } = require('../src/paper-index.cjs');
const { localAnswer } = require('../src/paper-ai.cjs');

test('a reported numerical comparison keeps its qualifier and cites the matching source', () => {
  const question = 'What throughput improvement does the abstract report compared with Transformers?';
  const source = { id: 'E3', page: 2, text: 'At batch size 8, the model has 5× higher throughput than Transformers.' };
  assert.deepEqual(relativeMetricAnswer(question, [source]), { text: source.text, source });
  assert.equal(relativeMetricAnswer(question, [{ ...source, text: 'The model does not have 5x higher throughput than Transformers.' }]), null);
  assert.equal(relativeMetricAnswer(question, [source, { ...source, text: 'At batch size 2, the model has 2x higher throughput than Transformers.' }]), null);
  assert.equal(relativeMetricAnswer(question.replace('Transformers', 'LSTMs'), [source]), null);
  assert.equal(relativeMetricAnswer('What explains the throughput improvement compared with Transformers?', [source]), null);
});

test('local paper answers unwrap JSON and recover readable text from a truncated response', () => {
  const evidence = [{ id: 'E2' }];
  assert.equal(localAnswer('{"answer":"A cited claim.","citations":["E2", "E404"]}', evidence), 'A cited claim.\n\n[E2]');
  assert.equal(localAnswer('{"answer":"A cited claim [E2].\\n\\nA caveat.\\n\\nAnother paragraph', evidence),
    'A cited claim [E2].\n\nA caveat.');
  assert.equal(localAnswer('{"answer":', evidence), '');
  assert.equal(localAnswer('Plain text [E2].', evidence), 'Plain text [E2].');
});

function fixturePdf(pages) {
  const streams = pages.map((lines, index) => {
    const text = lines.map(line => '(' + line.replace(/[()\\]/g, '\\$&') + ') Tj T*').join('\n');
    const stream = 'BT /F1 13 Tf 18 TL 60 735 Td\n' + text + '\nET';
    const pageNumber = 4 + index * 2;
    return [
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (pageNumber + 1) + ' 0 R >>',
      '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream',
    ];
  });
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => (4 + i * 2) + ' 0 R').join(' ') + '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...streams.flat(),
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return offset;
  });
  const start = Buffer.byteLength(pdf);
  pdf += 'xref\n0 ' + (offsets.length + 1) + '\n0000000000 65535 f \n';
  for (const offset of offsets) pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + (offsets.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n';
  return Buffer.from(pdf);
}

test('paper retrieval prioritizes evidence and keeps excerpts bounded', () => {
  const paper = indexPaper([
    { number: 1, text: 'Cedar Benchmark\nAbstract\nWe propose a repeatable protocol to evaluate trees across several sites.' },
    { number: 2, text: 'Methods\nAtlas was the benchmark for the Cedar dataset.\n\nResults\nAtlas performance reached 86 percent.' },
    { number: 3, text: 'Limitations\nThe study only covered a single season and cannot generalize to winter.' },
    { number: 4, text: 'References\nAtlas Cedar repeated words in bibliographic entries are excluded.' },
  ]);
  const evidence = chooseEvidence(paper, 'Which benchmark was used on the Cedar dataset?', 'question');
  assert.equal(evidence[0].page, 2);
  assert.match(evidence[0].text, /Atlas was the benchmark/);
  assert.ok(evidence.length <= 6 && evidence.every(item => item.text.length <= 620));
  assert.equal(paper.brief.find(item => item.title === 'Limitations').evidence.page, 3);
  assert.equal(paper.chunks.some(chunk => chunk.page === 4), false);
});

test('numbered list entries remain available around a matching passage', () => {
  const detail = ' This explanation supplies context for applying the checklist to a new article and comparing it to other work.';
  const paper = indexPaper([{ number: 1, text: [
    'Checklist for reading research',
    'Introduction',
    'The five labels are:',
    '1. Category:' + detail,
    '2. Context:' + detail,
    '3. Correctness:' + detail,
    '4. Contributions:' + detail.repeat(2),
    '5. Clarity:' + detail,
  ].join('\n') }]);
  const selected = chooseEvidence(paper, 'List all five labels in the checklist.', 'question');
  assert.match(selected.map(row => row.text).join(' '), /4\. Contributions:.*5\. Clarity:/);
  assert.ok(selected.filter(row => /\d\. (?:Contributions|Clarity):/.test(row.text))
    .every(row => row.section === 'Introduction' && row.page === 1));
});

test('a complete, explicitly named list is answered verbatim from its excerpt', () => {
  const source = {
    id: 'E7', page: 1,
    text: 'We use three lenses: 1. Context: read related work. 2. Evidence: inspect the results. 3. Limits: test assumptions.',
  };
  assert.deepEqual(enumeratedAnswer('What are the three lenses?', [source]).labels, ['Context', 'Evidence', 'Limits']);
  assert.deepEqual(enumeratedAnswer('List the 3 lenses.', [source]).labels, ['Context', 'Evidence', 'Limits']);
  assert.equal(enumeratedAnswer('List the two lenses.', [source]), null);
  assert.equal(enumeratedAnswer('What are the three caveats?', [source]), null);
  const split = [{ ...source, id: 'E8', text: source.text.slice(source.text.indexOf('1.')) },
    { ...source, text: 'We use three lenses:' }];
  assert.deepEqual(enumeratedAnswer('What are the three lenses?', split).labels, ['Context', 'Evidence', 'Limits']);
});
test('hidden Papers view supports offline PDF brief, cited local chat and optional OpenAI', { timeout: 100000 }, async () => {
  const requests = [];
  const server = createServer(async (req, res) => {
    const bytes = [];
    for await (const part of req) bytes.push(part);
    const payload = JSON.parse(Buffer.concat(bytes).toString());
    const openai = req.url === '/v1/responses';
    const input = JSON.parse(openai ? payload.input : payload.messages.at(-1).content);
    const earlierInline = requests.filter(item => item.input.mode === 'inline').length;
    requests.push({ url: req.url, payload, input });
    const source = input.excerpts.find(item => item.text.includes('Atlas')) || input.excerpts[0];
    if (input.mode === 'inline' && earlierInline === 2) {
      res.writeHead(503);
      res.end();
      return;
    }
    const repair = input.question.startsWith('What changes compared with the prior approach?');
    const text = repair ? (earlierInline === 1
      ? 'The authors compare a shared field protocol across multiple research plots. This makes their sampling results easier to compare. [' + source.id + ']'
      : source.text + ' [' + source.id + ']')
      : input.mode === 'inline' ? (earlierInline <= 1
      ? source.text + ' [' + source.id + ']'
      : 'The authors compare a shared field protocol across multiple research plots. This makes their sampling results easier to compare. [' + source.id + ']')
      : input.question === 'What is the protocol for?'
      ? 'The protocol makes measurements comparable across research plots. ' + ['standardized measurements', 'growing season']
        .map(words => input.excerpts.find(excerpt => excerpt.text.toLowerCase().includes(words)))
        .filter(Boolean).map(excerpt => '[' + excerpt.id + ']').join(' ')
      : input.question === 'Can you verify an unsupported claim?'
      ? 'A fabricated result with no citation.'
      : 'Atlas was used [' + source.id + ']. [E999]';
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(openai ? {
      output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text }] }],
      usage: { input_tokens: 240, output_tokens: 31 },
    } : {
      choices: [{ message: { content: text }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 246, completion_tokens: 29 },
    }));
  });
  const dir = await mkdtemp(path.join(tmpdir(), 'open-pointer-paper-qa-'));
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const endpoint = 'http://127.0.0.1:' + server.address().port;
    const pdf = path.join(dir, 'cedar.pdf');
    const png = path.join(dir, 'papers.png');
    const script = path.join(dir, 'papers.ndjson');
    const sourceImage = path.join(dir, 'browser-view.png');
    const canvas = createCanvas(1200, 780);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1200, 780);
    ctx.fillStyle = '#111';
    ctx.font = '28px Arial';
    [
      'Cedar protocol field study',
      'Abstract',
      'We propose a protocol to evaluate cedar plots across two sites.',
      'The protocol uses standardized measurements so field teams can compare',
      'growth patterns without changing the sampling strategy between locations.',
      'Methods',
      'The protocol calls for measuring each plot again after a full growing season.',
    ].forEach((line, i) => ctx.fillText(line, 120, 118 + 49 * i));
    await writeFile(sourceImage, canvas.toBuffer('image/png'));
    await writeFile(pdf, fixturePdf([
      ['Cedar Field Study', 'Abstract', 'We propose a protocol to evaluate plots across two sites.'],
      ['Methods', 'Atlas was the benchmark for the Cedar dataset.', 'Results', 'Accuracy reached 86 percent against the baseline.'],
      ['Limitations', 'The study only covered a single growing season.'],
    ]));
    const click = selector => ({ op: 'click', selector });
    const fill = (selector, value) => ({ op: 'fill', selector, value });
    const wait = (selector, text) => ({ op: 'wait', selector, text, timeout: 12000 });
    const commands = [
      click('#settings-button'), fill('[name=chatUrl]', endpoint + '/v1'), fill('[name=chatModel]', 'local-test'),
      click('#save'), { op: 'wait', selector: '#settings', hidden: true },
      click('#papers-button'), { op: 'file', selector: '#paper-file', path: pdf },
      wait('#papers-title', 'Cedar Field Study'), wait('#paper-meta', '3 pages'),
      wait('#paper-brief', 'single growing season'), { op: 'state', selector: '#paper-privacy', id: 'destination' },
      { op: 'screenshot', path: png, id: 'offline' },
      fill('#paper-question', 'Which benchmark used the Cedar dataset?'), click('#paper-send'),
      wait('#paper-conversation', 'Atlas was used'), click('.paper-turn p button'), wait('#paper-citation-label', 'p. 2'),
      wait('#paper-citation-text', 'Atlas was the benchmark'), click('#close-paper-evidence'),
      click('#paper-summarize'), wait('#paper-conversation', 'Summarize the research question'),
      click('#paper-summarize'), wait('#paper-conversation', 'Reused this answer without an API call.'),
      fill('#paper-question', 'Can you verify an unsupported claim?'), click('#paper-send'),
      wait('#paper-conversation', 'The model returned no usable citations.'),
      click('#close-papers'), click('#settings-button'), { op: 'select', selector: '[name=paperProvider]', value: 'openai' },
      fill('[name=paperKey]', 'fixture-openai-key'), click('#save'), { op: 'wait', selector: '#settings', hidden: true },
      click('#papers-button'), click('#paper-critique'), wait('#paper-conversation', 'Critique the methods'),
      { op: 'state', selector: '#paper-conversation', id: 'conversation' },
      click('#paper-import summary'), fill('#paper-title', 'Pasted study'),
      fill('#paper-text', 'Abstract\nThis study evaluates the consistency of two reading protocols across a semester.'),
      click('#paper-open-text'), wait('#papers-title', 'Pasted study'),
    ];
    if (process.platform === 'win32') {
      const quickRead = [
        { op: 'click', selector: '[data-action=read]', window: 'dock' },
        { op: 'wait', selector: '#selection-area', window: 'selection' },
        { op: 'drag', selector: '#selection-area', window: 'selection', from: [.06, .07], to: [.94, .67] },
      ];
      const card = (selector, text) => ({ op: 'wait', selector, text, timeout: 15000, window: 'card' });
      commands.push(
        click('#close-papers'), click('#settings-button'), { op: 'select', selector: '[name=paperProvider]', value: 'chat' },
        click('#save'), { op: 'wait', selector: '#settings', hidden: true },
        { op: 'fixture', path: sourceImage }, click('#float-button'), { op: 'wait', window: 'dock' },
        ...quickRead, card('#card-summary', 'authors compare a shared field protocol'),
        { op: 'state', selector: '#card-summary', id: 'paraphrase', window: 'card' },
        { op: 'wait', window: 'marker', selector: '.point-title' }, { op: 'windows', id: 'inline-layout' },
        { op: 'click', window: 'card', selector: '#card-reading-guide' },
        card('#card-source-picker', 'Methods'),
        { op: 'select', window: 'card', selector: '#card-source-picker', value: '1' },
        card('#card-source-quote', 'growing season'),
        { op: 'click', window: 'card', selector: '#card-source' },
        { op: 'wait', window: 'marker', selector: '.point-title', text: 'Methods' },
        { op: 'windows', id: 'reading-guide-layout' },
        { op: 'click', window: 'card', selector: '#card-reading-guide' },
        { op: 'wait', window: 'card', selector: '#card-citation', hidden: true },
        { op: 'bounds', window: 'card', id: 'before-zoom' },
        { op: 'click', window: 'card', selector: '#card-preview-open' },
        card('#card-title', 'Captured area'), card('#card-preview-frame'),
        { op: 'bounds', window: 'card', id: 'zoomed-card' },
        { op: 'click', window: 'card', selector: '#card-preview-in' },
        card('#card-preview-scale', '150%'),
        { op: 'click', window: 'card', selector: '#card-preview-fit' },
        card('#card-preview-scale', 'Fit'),
        { op: 'key', window: 'card', selector: '#card-preview-viewport', key: 'Escape' },
        card('#card-title', 'What this passage says'),
        { op: 'bounds', window: 'card', id: 'after-zoom' },
        { op: 'click', window: 'card', selector: '#card-follow' },
        { op: 'fill', window: 'card', selector: '#card-question', value: 'What is the protocol for?' },
        { op: 'click', window: 'card', selector: '#card-follow-form button' },
        card('#card-summary', 'makes measurements comparable'),
        card('#card-source-quote', 'protocol'),
        card('#card-source-picker', 'Citation 2'),
        { op: 'select', window: 'card', selector: '#card-source-picker', value: '1' },
        card('#card-source-quote', 'growing season'),
        { op: 'click', window: 'card', selector: '#card-source' },
        { op: 'wait', window: 'marker', selector: '.point-title', text: 'Source passage' },
        { op: 'select', window: 'card', selector: '#card-source-picker', value: '0' },
        card('#card-source-quote', 'protocol'),
        { op: 'windows', id: 'inline-question-layout' },
        { op: 'click', window: 'card', selector: '#card-brief' },
        card('#card-summary', 'authors compare a shared field protocol'),
        { op: 'click', window: 'card', selector: '#card-follow' },
        { op: 'fill', window: 'card', selector: '#card-question', value: 'What is the protocol for?' },
        { op: 'click', window: 'card', selector: '#card-follow-form button' },
        card('#card-summary', 'makes measurements comparable'),
        { op: 'click', window: 'card', selector: '#card-brief' },
        card('#card-summary', 'authors compare a shared field protocol'),
        { op: 'click', window: 'card', selector: '#card-more-views' },
        { op: 'wait', window: 'selection', selector: '#region-status', text: '1 view captured' },
        { op: 'click', window: 'selection', selector: '#region-cancel' },
        card('#card-summary', 'authors compare a shared field protocol'),
        { op: 'click', window: 'card', selector: '#card-close' }, { op: 'wait', window: 'card', hidden: true },
        ...quickRead, card('#card-summary', 'No concise summary'),
        { op: 'state', selector: '#card-summary', id: 'verbatim', window: 'card' },
        { op: 'click', window: 'card', selector: '#card-retry' }, card('#card-summary', 'HTTP 503'),
        { op: 'click', window: 'card', selector: '#card-reading-guide' },
        card('#card-source-picker', 'Methods'),
        { op: 'click', window: 'card', selector: '#card-setup' }, wait('#settings h2', 'Settings'),
        click('#close-settings'), { op: 'wait', selector: '#settings', hidden: true },
        { op: 'click', window: 'card', selector: '#card-retry' }, card('#card-summary', 'authors compare a shared field protocol'),
        { op: 'click', window: 'card', selector: '#card-paper' }, wait('#papers-title', 'Cedar protocol field study'),
      );
    }
    await writeFile(script, commands.map(command => JSON.stringify(command)).join('\n'));
    const args = [path.join(__dirname, '..', 'tools', 'open-pointer-cli.cjs'), '--script', script, '--openai-fixture', endpoint];
    if (process.env.OPEN_POINTER_EXECUTABLE) args.push('--executable', process.env.OPEN_POINTER_EXECUTABLE);
    const cli = spawn(process.execPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    cli.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
    cli.stderr.setEncoding('utf8').on('data', chunk => { err += chunk; });
    const [code] = await once(cli, 'close');
    const rows = out.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    const failures = rows.flatMap((row, index) => row.ok === false ? [{ command: commands[index - 1], error: row.error }] : []);
    assert.equal(code, 0, JSON.stringify({
      failures, cards: rows.filter(row => ['paraphrase', 'verbatim'].includes(row.id)),
      citedTestExcerpts: requests.find(item => item.input.question === 'What is the protocol for?')?.input.excerpts,
    }) + err);
    assert.match(rows.find(row => row.id === 'destination').result.text, /Local model/);
    assert.doesNotMatch(rows.find(row => row.id === 'conversation').result.text, /E999/);
    assert.doesNotMatch(rows.find(row => row.id === 'conversation').result.text, /fabricated result/);
    assert.deepEqual(requests.slice(0, 4).map(item => item.url), ['/v1/chat/completions', '/v1/chat/completions', '/v1/chat/completions', '/v1/responses']);
    if (process.platform === 'win32') {
      assert.equal(requests.filter(request => request.input.mode === 'inline').length, 4);
      const rewrites = requests.filter(request => request.input.question.startsWith('What changes compared with the prior approach?'));
      assert.equal(rewrites.length, 2);
      assert.ok(rewrites.every(request => request.payload.max_tokens === 140 && request.input.excerpts.length <= 3));
      assert.ok(requests.filter(request => request.input.mode === 'inline').every(request =>
        request.input.excerpts.length <= 3 && request.payload.max_tokens === 210));
      const layout = rows.find(row => row.id === 'inline-layout').result;
      assert.equal(layout.find(window => window.name === 'panel').visible, false);
      assert.equal(layout.find(window => window.name === 'marker').visible, true);
      const questionLayout = rows.find(row => row.id === 'inline-question-layout').result;
      assert.equal(questionLayout.find(window => window.name === 'panel').visible, false);
      const guideLayout = rows.find(row => row.id === 'reading-guide-layout').result;
      assert.equal(guideLayout.find(window => window.name === 'panel').visible, false);
      assert.equal(guideLayout.find(window => window.name === 'marker').visible, true);
      const paperFollowUps = requests.filter(request => request.input.question === 'What is the protocol for?');
      assert.equal(paperFollowUps.length, 1);
      assert.ok(paperFollowUps[0].input.excerpts.length <= 3);
      const bounds = id => rows.find(row => row.id === id).result;
      assert.ok(bounds('zoomed-card').width > bounds('before-zoom').width);
      assert.ok(bounds('zoomed-card').height > bounds('before-zoom').height);
      for (const [edge, value] of Object.entries(bounds('before-zoom'))) {
        assert.ok(Math.abs(bounds('after-zoom')[edge] - value) <= 2);
      }
    }
    assert.ok(requests.every(item => item.input.excerpts.length <= 6 && item.input.excerpts.every(excerpt => excerpt.text.length <= 620)));
    assert.equal(requests[0].payload.model, 'local-test');
    assert.equal(requests[3].payload.store, false);
    assert.equal(requests[3].payload.reasoning.effort, 'low');
    assert.equal((await readFile(png)).subarray(1, 4).toString(), 'PNG');
  } finally {
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
