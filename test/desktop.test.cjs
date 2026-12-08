const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { test } = require('node:test');
const { _electron: electron } = require('playwright');

async function until(check, description) {
  const end = Date.now() + 6000;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await delay(25);
  }
  throw new Error('Timed out waiting for ' + description);
}

test('Windows screenshot preview works with a missing display ID', { skip: process.platform !== 'win32', timeout: 45000 }, async t => {
  const profile = await mkdtemp(path.join(tmpdir(), 'pipdesk-screenshot-'));
  let app;
  try {
    app = await electron.launch({
      executablePath: process.env.OPEN_POINTER_EXECUTABLE || require('electron'),
      args: [...(process.env.OPEN_POINTER_EXECUTABLE ? [] : ['.']), '--user-data-dir=' + profile],
      cwd: path.join(__dirname, '..'),
    });
    const page = await app.firstWindow();
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile);
    if (await app.evaluate(({ screen }) => screen.getAllDisplays().length) !== 1) {
      t.skip('This missing-ID scenario requires one active Windows display.');
      return;
    }
    async function previewScreenshot() {
      await page.getByRole('button', { name: 'Attach screen', exact: true }).click();
      await page.getByRole('button', { name: 'Preview screenshot', exact: true }).click();
      await page.waitForFunction(() => document.getElementById('preview-image').naturalWidth > 0);
      await page.getByRole('button', { name: 'Close screenshot preview', exact: true }).click();
      await page.getByRole('button', { name: 'Remove screenshot', exact: true }).click();
    }
    await previewScreenshot();
    await app.evaluate(({ desktopCapturer }) => {
      const getSources = desktopCapturer.getSources.bind(desktopCapturer);
      desktopCapturer.getSources = async options => (await getSources(options)).map(source => ({
        ...source, display_id: '',
      }));
    });
    await previewScreenshot();
  } finally {
    await app?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('Windows drawing tracking, GitHub review, screen consent and dictation', { timeout: 90000 }, async () => {
  const requests = [];
  const githubRequests = [];
  let pending;
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const data of request) chunks.push(data);
    const body = Buffer.concat(chunks).toString();
    response.setHeader('Content-Type', 'application/json');
    if (request.url.startsWith('/mock-github/')) {
      const target = request.url.slice('/mock-github'.length);
      githubRequests.push({ target, method: request.method, body: body && JSON.parse(body), key: request.headers.authorization });
      if (target === '/user') response.end(JSON.stringify({ login: 'fixture-user' }));
      else if (target.startsWith('/repos/fixture/demo/issues?')) {
        response.end(JSON.stringify([
          { number: 17, title: 'Add keyboard documentation', updated_at: '2026-06-01T09:00:00Z' },
          { number: 19, title: 'Review voice settings', updated_at: '2026-06-02T09:00:00Z' },
        ]));
      } else if (target === '/repos/fixture/demo/issues/17/comments') response.end('{"id": 123}');
      else if (target === '/repos/fixture/demo/issues') response.end('{"number": 18}');
      else { response.statusCode = 404; response.end('{}'); }
      return;
    }
    if (request.url === '/v1/audio/transcriptions') {
      requests.push({
        voice: true,
        multipart: request.headers['content-type'].startsWith('multipart/form-data;'),
        valid: body.includes('question.webm') && body.includes('whisper-1'),
      });
      response.end(JSON.stringify({ text: 'This is a reviewed draft.' }));
      return;
    }
    if (request.url !== '/v1/chat/completions') {
      response.statusCode = 404;
      response.end('{}');
      return;
    }
    const { messages, model } = JSON.parse(body);
    const input = messages.at(-1).content;
    const withImage = Array.isArray(input);
    const question = withImage ? input[0].text : input;
    requests.push({
      question, model, withImage, authorized: request.headers.authorization === 'Bearer local-mock-key',
      validImage: withImage && input[1].image_url.url.startsWith('data:image/jpeg;base64,/9j/'),
      previousImages: messages.slice(0, -1).some(message => Array.isArray(message.content)),
    });
    if (question === 'Wait for cancellation') {
      pending = response;
      return;
    }
    response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      text: withImage ? 'Look near the middle of the display.' : 'A typed answer from the local test service.',
      point: withImage ? { x: 0.55, y: 0.46, label: 'Documented location' } : null,
      steps: question === 'Where should I look?' ? [
        { x: 0.55, y: 0.46, label: 'Documented location', hint: 'Inspect this panel first.' },
        { x: 0.72, y: 0.45, label: 'Second visible control', hint: 'Check the matching control.' },
      ] : [],
      followUps: withImage ? ['What should I do next?'] : [],
    }) } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const profile = await mkdtemp(path.join(tmpdir(), 'open-pointer-qa-'));
  let app;
  try {
    app = await electron.launch({
      executablePath: process.env.OPEN_POINTER_EXECUTABLE || require('electron'),
      args: [
        ...(process.env.OPEN_POINTER_EXECUTABLE ? [] : ['.']),
        '--use-fake-device-for-media-stream', '--user-data-dir=' + profile,
      ],
      cwd: path.join(__dirname, '..'),
    });
    const page = await app.firstWindow();
    await app.evaluate(({ app }, profile) => app.setPath('userData', profile), profile);
    await app.evaluate((_electron, origin) => {
      const nativeFetch = globalThis.fetch;
      globalThis.fetch = (url, options) => nativeFetch(
        String(url).replace(/^https:\/\/api\.github\.com\//, origin + '/mock-github/'), options,
      );
    }, 'http://127.0.0.1:' + server.address().port);
    const byId = id => page.locator('#' + id);
    const press = name => page.getByRole('button', { name, exact: true }).click();
    const visible = text => page.getByText(text, { exact: true }).waitFor();
    const windowVisible = title => app.evaluate(({ BrowserWindow }, title) =>
      BrowserWindow.getAllWindows().some(window => window.getTitle() === title && window.isVisible() && !window.isMinimized()), title);
    await page.getByRole('heading', { name: 'What’s on your screen?' }).waitFor();
    const dock = await until(() => app.windows().find(window => window.url().endsWith('/dock.html')), 'floating controls');
    const revealDock = () => dock.getByRole('button', { name: 'Expand Pipdesk' }).hover();
    const dockPress = async name => {
      await revealDock();
      await dock.getByRole('button', { name, exact: true }).click();
    };
    const askCard = () => until(() => app.windows().find(window => window.url().endsWith('/desktop-card.html')), 'question card');
    await press('Meet Pip');
    const tour = await until(() => app.windows().find(window => window.url().endsWith('/tour.html')), 'offline desktop tour');
    const tourMarker = () => app.windows().find(window =>
      !window.isClosed() && window.url().includes('/marker.html'));
    const firstHint = await until(tourMarker, 'first tour drawing');
    await firstHint.getByText('Step 1 of 2', { exact: true }).waitFor();
    await firstHint.locator('.flying .pip').waitFor();
    await firstHint.emulateMedia({ reducedMotion: 'reduce' });
    await firstHint.waitForFunction(() => !document.querySelector('.flying').getAnimations().some(
      animation => animation.playState === 'running',
    ));
    const firstX = await firstHint.locator('.target').evaluate(target => parseFloat(target.style.left));
    await tour.getByRole('button', { name: 'Open checklist' }).click();
    const secondHint = await until(() => {
      const indicator = tourMarker();
      return indicator !== firstHint && indicator;
    }, 'second tour drawing');
    await secondHint.getByText('Step 2 of 2', { exact: true }).waitFor();
    assert.ok(await secondHint.locator('.target').evaluate(target => parseFloat(target.style.left)) > firstX);
    await tour.getByRole('button', { name: 'Pin checklist' }).click();
    await tour.getByText('Checklist pinned. You finished the tour.', { exact: true }).waitFor();
    await until(() => !tourMarker(), 'tour drawing to close after finishing');
    assert.equal(requests.length, 0);
    await tour.close();
    await press('Try an example');
    await visible('Pipdesk · Example');
    assert.equal(requests.length, 0);
    await press('New conversation');
    await press('Settings');
    const service = 'http://127.0.0.1:' + server.address().port + '/v1';
    assert.equal(await byId('settings-form').locator('[name=chatProvider]').inputValue(), 'claude');
    assert.equal(await byId('settings-form').locator('[name=cliModel]').inputValue(), 'claude-sonnet-5-5');
    await byId('settings-form').locator('[name=chatProvider]').selectOption('api');
    await byId('settings-form').locator('[name=chatUrl]').fill(service);
    await byId('settings-form').locator('[name=chatModel]').fill('vision-mock');
    await byId('settings-form').locator('[name=chatKey]').fill('local-mock-key');
    await byId('settings-form').locator('[name=voiceUrl]').fill(service);
    await byId('settings-form').locator('[name=githubRepo]').fill('fixture/demo');
    await byId('settings-form').locator('[name=githubKey]').fill('fixture-github-key');
    await byId('settings-form').locator('[name=proactiveGithub]').check();
    await press('Save settings');
    await byId('settings').waitFor({ state: 'hidden' });
    const stored = await readFile(path.join(profile, 'settings.json'), 'utf8');
    assert.ok(JSON.parse(stored).keys.chat);
    assert.ok(!stored.includes('local-mock-key'));
    assert.ok(!stored.includes('fixture-github-key'));
    await until(() => githubRequests.length === 2, 'automatic GitHub refresh');
    assert.match(githubRequests[1].target, /assignee=fixture-user/);
    await press('Float controls');
    await until(() => windowVisible('Pipdesk controls'), 'floating task count');
    await revealDock();
    await dock.getByText('2', { exact: true }).waitFor();
    await dockPress('Tasks 2');
    await visible('#17 · Add keyboard documentation');
    await page.locator('#suggestions-list article').filter({ hasText: '#17' })
      .getByRole('button', { name: 'Draft an update', exact: true }).click();
    const githubAction = byId('github-action');
    await githubAction.locator('[name=body]').fill('I have reviewed the keyboard documentation.');
    await press('Review on-screen');
    await visible('Comment on fixture/demo#17');
    assert.equal(githubRequests.filter(entry => entry.method === 'POST').length, 0);
    await press('Approve and send to GitHub');
    await visible('Comment posted on fixture/demo#17.');
    assert.deepEqual(githubRequests[2], {
      target: '/repos/fixture/demo/issues/17/comments', method: 'POST',
      body: { body: 'I have reviewed the keyboard documentation.' }, key: 'Bearer fixture-github-key',
    });
    await press('New issue');
    await githubAction.locator('[name=title]').fill('Write shortcut examples');
    await githubAction.locator('[name=body]').fill('Document common shortcuts.');
    await press('Review on-screen');
    await visible('Create an issue in fixture/demo');
    assert.equal(githubRequests.filter(entry => entry.method === 'POST').length, 1);
    await press('Approve and send to GitHub');
    await visible('Issue created as fixture/demo#18.');
    assert.deepEqual(githubRequests[3].body, { title: 'Write shortcut examples', body: 'Document common shortcuts.' });
    await press('Dismiss');
    await visible('No suggested tasks. Refresh to check for open issues assigned to you.');
    await press('Refresh issues');
    await until(() => githubRequests.length === 6, 'manual refresh');
    await visible('No suggested tasks. Refresh to check for open issues assigned to you.');
    await press('Close tasks');

    await byId('question').fill('What can I ask?');
    await byId('question').press('Enter');
    await visible('A typed answer from the local test service.');
    assert.equal(requests[0].withImage, false);
    assert.equal(requests[0].authorized, true);
    await press('Float controls');
    await until(() => windowVisible('Pipdesk controls'), 'floating controls to appear');
    assert.equal(await windowVisible('Pipdesk'), false);
    await dockPress('Screen');
    await until(() => windowVisible('Pipdesk'), 'assistant to reopen');
    await press('Preview screenshot');
    await visible('Screenshot preview');
    assert.equal(requests.length, 1);
    assert.ok(await byId('preview-image').evaluate(image => image.complete && image.naturalWidth > 0));
    await press('Close screenshot preview');
    await press('Remove screenshot');
    await visible('Screen off');
    const [fixture] = await Promise.all([
      app.waitForEvent('window', { predicate: window => window !== page && window !== dock }),
      app.evaluate(async ({ BrowserWindow, screen, desktopCapturer }) => {
        const display = screen.getPrimaryDisplay();
        const window = new BrowserWindow({ ...display.bounds, frame: false, show: false });
        const html = '<title>Scroll tracking test fixture</title><body style="margin:0;height:220vh;background:#13253a"><canvas id="sample" width="240" height="220" style="position:absolute;left:55vw;top:46vh;transform:translate(-50%,-50%)"></canvas><script>' +
          'const pen=document.querySelector("canvas").getContext("2d");let n=42;for(let y=0;y<220;y+=12)for(let x=0;x<240;x+=12){n=(Math.imul(n,1664525)+1013904223)>>>0;pen.fillStyle="rgb("+(n>>>24)+","+((n>>>16)&255)+","+((n>>>8)&255)+")";pen.fillRect(x,y,12,12)}' +
          '</script>';
        await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
        window.show();
        // Earlier in this test the OS capture path runs without interception. For scrolling,
        // sample an actual rendered window so another foreground app cannot hide the target.
        const systemCapture = desktopCapturer.getSources.bind(desktopCapturer);
        desktopCapturer.getSources = async options => {
          const thumbnail = (await window.capturePage()).resize(options.thumbnailSize);
          return [{ display_id: String(display.id), thumbnail }];
        };
        window.once('closed', () => { desktopCapturer.getSources = systemCapture; });
      }),
    ]);
    await fixture.locator('#sample').waitFor();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window => window.getTitle() === 'Pipdesk').focus());
    await press('Attach screen');
    await byId('attachment').waitFor();
    const visualSample = await byId('thumbnail').evaluate(async image => {
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 24;
      const pen = canvas.getContext('2d');
      pen.drawImage(image, image.naturalWidth * .55 - 20, image.naturalHeight * .46 - 20, 40, 40, 0, 0, 24, 24);
      return new Set(pen.getImageData(0, 0, 24, 24).data).size;
    });
    assert.ok(visualSample > 40, 'Captured the visual anchor in the desktop frame, colors sampled: ' + visualSample);
    await byId('question').fill('Where should I look?');
    const nextMarker = () => app.waitForEvent('window', {
      predicate: window => window !== page && window !== dock && window !== fixture, timeout: 6000,
    });
    const [marker] = await Promise.all([nextMarker(), press('Send question')]);
    await visible('Look near the middle of the display.');
    assert.equal(requests[1].validImage, true);
    assert.equal(requests[1].model, 'vision-mock');
    await marker.getByText('Documented location').waitFor({ timeout: 3500 });
    await until(() => windowVisible('Screen indication'), 'marker to appear on the desktop');
    await until(() => windowVisible('Pipdesk controls'), 'floating controls during the marker');
    await until(async () => !await windowVisible('Pipdesk'), 'assistant to minimize for drawing');
    await fixture.evaluate(() => {
      document.body.style.scrollBehavior = 'auto';
      window.scrollTo(0, Math.round(innerHeight * .16));
    });
    try {
      await until(() => marker.locator('.target').evaluate(node => !node.hidden && parseFloat(node.style.top) < 36),
        'marker to follow scrolling content');
    } catch (error) {
      const markerPosition = await marker.locator('.target').evaluate(node => ({ top: node.style.top, hidden: node.hidden }));
      const scrollY = await fixture.evaluate(() => window.scrollY);
      throw new Error(error.message + ' ' + JSON.stringify({ markerPosition, scrollY, visualSample }));
    }
    await dockPress('Dismiss marker');
    await until(() => marker.isClosed(), 'marker dismissal');
    const [replayed] = await Promise.all([
      nextMarker(), dockPress('Replay last marker'),
    ]);
    await replayed.getByText('Documented location').waitFor();
    const [next] = await Promise.all([nextMarker(), dockPress('Next guidance step')]);
    await next.getByText('Second visible control').waitFor();
    await next.getByText('Step 2 of 2', { exact: true }).waitFor();
    await until(() => dock.getByRole('button', { name: 'Next guidance step' }).isDisabled(), 'last guidance step');
    await dockPress('Dismiss marker');
    await dockPress('Ask');
    await (await askCard()).getByRole('button', { name: 'Open conversation' }).click();
    await until(() => windowVisible('Pipdesk'), 'assistant after marker replay');
    await press('What should I do next?');
    assert.equal(await byId('question').inputValue(), 'What should I do next?');
    assert.equal(requests.length, 2);
    await visible('Highlighted an approximate location. Capture again if your screen has changed.');

    await byId('question').fill('Wait for cancellation');
    await press('Send question');
    await page.waitForFunction(() => document.querySelector('.feedback').textContent === 'Waiting for vision-mock…');
    await visible('Wait for cancellation');
    await until(() => pending, 'pending chat request');
    await press('Stop');
    await visible('Request stopped. Your draft is ready to edit.');
    assert.equal(requests[2].withImage, false);
    assert.equal(requests[2].previousImages, false);
    await byId('question').fill('');
    await press('Float controls');
    await until(() => windowVisible('Pipdesk controls'), 'floating controls for dictation');
    await dockPress('Dictate');
    const voiceCard = await askCard();
    await voiceCard.getByText('Microphone on. Finish within 45 seconds.').waitFor();
    await voiceCard.getByRole('button', { name: 'Discard recording' }).click();
    await voiceCard.getByText('Recording discarded.').waitFor();
    assert.equal(requests.length, 3);
    await voiceCard.getByRole('button', { name: 'Dictate', exact: true }).click();
    await voiceCard.getByText('Microphone on. Finish within 45 seconds.').waitFor();
    await page.waitForTimeout(450);
    await voiceCard.getByRole('button', { name: 'Finish dictation' }).click();
    await voiceCard.getByText('Dictation added to your question.').waitFor();
    assert.equal(await voiceCard.locator('#card-question').inputValue(), 'This is a reviewed draft.');
    assert.deepEqual(requests[3], { voice: true, multipart: true, valid: true });
    assert.equal(requests.length, 4);

    await voiceCard.getByRole('button', { name: 'Open conversation' }).click();
    await press('Settings');
    await byId('settings-form').locator('[name=floatingControls]').uncheck();
    await byId('settings-form').locator('[name=autoPoint]').uncheck();
    await byId('settings-form').locator('[name=showCompanion]').uncheck();
    await press('Save settings');
    await byId('settings').waitFor({ state: 'hidden' });
    assert.equal(await byId('float-button').isVisible(), false);
    const prefs = JSON.parse(await readFile(path.join(profile, 'settings.json'), 'utf8')).settings;
    assert.equal(prefs.floatingControls, false);
    assert.equal(prefs.autoPoint, false);
    assert.equal(prefs.showCompanion, false);

    await press('New conversation');
    await press('Attach screen');
    await byId('attachment').waitFor();
    await byId('question').fill('Show me a point when I ask.');
    await press('Send question');
    await visible('Look near the middle of the display.');
    assert.equal(requests.length, 5);
    assert.equal(await windowVisible('Pipdesk'), true);
    assert.equal(await windowVisible('Screen indication'), false);
    const [manualMarker] = await Promise.all([nextMarker(), press('Point on screen')]);
    await manualMarker.getByText('Documented location').waitFor();
    assert.equal(await manualMarker.locator('.flying').isVisible(), false);
    assert.equal(await windowVisible('Pipdesk controls'), false);
  } finally {
    pending?.destroy();
    server.closeAllConnections();
    server.close();
    if (app) await app.close();
  }
});
