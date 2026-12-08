const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { _electron: electron } = require('playwright');

function localUrl(name) {
  const url = new URL(process.env[name]);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Use a loopback endpoint for model verification.');
  return url.href.replace(/\/$/, '');
}

function createSpeechFixture(file) {
  const speech = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
    'Add-Type -AssemblyName System.Speech',
    '$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()',
    '$format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(48000, "Sixteen", "Mono")',
    '$synth.SetOutputToWaveFile($env:OPEN_POINTER_QA_WAV, $format)',
    '$synth.Speak("Please pin the cedar checklist for me.")',
    '$synth.Dispose()',
  ].join('\n')], { env: { ...process.env, OPEN_POINTER_QA_WAV: file }, encoding: 'utf8' });
  assert.equal(speech.status, 0, speech.stderr);
  assert.equal(speech.stderr.trim(), '', speech.stderr);
}

async function until(check, description, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await delay(45);
  }
  throw new Error('Timed out waiting for ' + description);
}

const fixtureHTML = '<title>Pipdesk Local Model Fixture</title>' +
  '<body style="margin:0;height:210vh;background:#f1f5f9;color:#102a43;font:600 32px Segoe UI,sans-serif">' +
  '<header style="position:absolute;top:7vh;left:9vw;font-size:52px">PROJECT CEDAR</header>' +
  '<p style="position:absolute;top:20vh;left:9vw;margin:0">Approval code: KITE-4729</p>' +
  '<button id="draft" style="position:absolute;left:13vw;top:55vh;width:21vw;height:11vh;background:#eeb861;color:#302000;border:4px solid #583322;border-radius:16px;font:inherit">Save draft</button>' +
  '<button id="publish" style="position:absolute;left:65vw;top:38vh;width:22vw;height:11vh;background:#076a48;color:white;border:4px solid #002816;border-radius:16px;font:inherit">Publish checklist</button>' +
  '<p style="position:absolute;left:11vw;top:82vh;font-size:22px">Screen-reading test fixture</p>';

test('running Windows app against local open-weight models', { timeout: 420000 }, async t => {
  const chatUrl = localUrl('OPEN_POINTER_LIVE_CHAT_URL');
  const chatModel = process.env.OPEN_POINTER_LIVE_CHAT_MODEL;
  const voiceUrl = localUrl('OPEN_POINTER_LIVE_VOICE_URL');
  const voiceModel = process.env.OPEN_POINTER_LIVE_VOICE_MODEL || 'base.en';
  assert.ok(chatModel, 'Set OPEN_POINTER_LIVE_CHAT_MODEL.');
  const profile = await mkdtemp(path.join(tmpdir(), 'open-pointer-model-qa-'));
  const sample = path.join(profile, 'speech.wav');
  let app;
  try {
    createSpeechFixture(sample);
    app = await electron.launch({
      cwd: path.join(__dirname, '..'),
      executablePath: process.env.OPEN_POINTER_EXECUTABLE || require('electron'),
      args: [
        ...(process.env.OPEN_POINTER_EXECUTABLE ? [] : ['.']),
        '--user-data-dir=' + profile,
        '--use-fake-device-for-media-stream',
        '--use-file-for-fake-audio-capture=' + sample + '%noloop',
      ],
    });
    const page = await app.firstWindow();
    await app.evaluate(({ app }, path) => app.setPath('userData', path), profile);
    const press = name => page.getByRole('button', { name, exact: true }).click();
    const question = page.locator('#question');
    const results = page.locator('#messages .assistant:not([aria-busy]) .body');
    const settings = page.locator('#settings-form');
    await press('Settings');
    for (const [name, value] of Object.entries({ chatUrl, chatModel, voiceUrl, voiceModel })) {
      await settings.locator('[name=' + name + ']').fill(value);
    }
    await press('Check chat connection');
    await page.getByText('Connected. The selected model is available.', { exact: true }).waitFor();
    await settings.locator('[name=chatModel]').fill('not-an-installed-model');
    await page.getByText('Connected. Choose a listed model in the Model field.', { exact: true }).waitFor();
    await settings.locator('[name=chatModel]').fill(chatModel);
    await settings.locator('[name=autoPoint]').uncheck();
    await press('Save settings');
    await page.locator('#settings').waitFor({ state: 'hidden' });

    async function ask(text) {
      const previous = await results.count();
      const start = performance.now();
      await question.fill(text);
      await press('Send question');
      await until(async () => {
        if (await results.count() > previous) return true;
        const error = page.locator('#feedback.error');
        if (await error.isVisible()) throw new Error(await error.innerText());
        return false;
      }, 'model response', 125000);
      const reply = await results.last().textContent();
      return { reply, seconds: ((performance.now() - start) / 1000).toFixed(2) };
    }

    await t.test('typed chat, follow-up context and Windows read-aloud', async () => {
      const initial = await ask('Remember the project codename Orchid Telescope for this conversation. Reply with only the codename.');
      assert.match(initial.reply, /orchid telescope/i);
      const followUp = await ask('What was the project codename I gave you in my first message? Reply with only that codename.');
      assert.match(followUp.reply, /orchid telescope/i);
      assert.equal(await page.getByRole('button', { name: 'Point on screen', exact: true }).count(), 0);
      await page.waitForFunction(() => speechSynthesis.getVoices().some(voice => voice.localService));
      await page.evaluate(() => {
        const speak = speechSynthesis.speak.bind(speechSynthesis);
        speechSynthesis.speak = utterance => {
          utterance.volume = 0;
          utterance.addEventListener('start', () => { document.body.dataset.speechStarted = 'yes'; });
          speak(utterance);
        };
      });
      await page.getByRole('button', { name: 'Read aloud', exact: true }).last().click();
      await page.waitForFunction(() => document.body.dataset.speechStarted === 'yes');
      await page.getByRole('button', { name: 'Stop audio', exact: true }).last().click();
      t.diagnostic('Text chat: ' + initial.seconds + 's cold, ' + followUp.seconds + 's follow-up.');
    });

    await t.test('live vision reads the desktop and grounds the actual control', async () => {
      await press('New conversation');
      const target = await app.evaluate(async ({ BrowserWindow, screen, desktopCapturer }, html) => {
        const display = screen.getPrimaryDisplay();
        const win = new BrowserWindow({ ...display.bounds, frame: false, show: false });
        await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
        win.show();
        const desktopSources = desktopCapturer.getSources.bind(desktopCapturer);
        // Send only the rendered test window to the live models, even if another app takes focus.
        desktopCapturer.getSources = async options => {
          const thumbnail = (await win.capturePage()).resize(options.thumbnailSize);
          return [{ display_id: String(display.id), thumbnail }];
        };
        win.once('closed', () => { desktopCapturer.getSources = desktopSources; });
        return win.id;
      }, fixtureHTML);
      const fixture = await until(() => app.windows().find(window => window.url().startsWith('data:text/html')), 'vision fixture');
      try {
        const rect = await fixture.locator('#publish').evaluate(button => {
          const box = button.getBoundingClientRect();
          return { left: box.left / innerWidth, right: box.right / innerWidth, top: box.top / innerHeight, bottom: box.bottom / innerHeight };
        });
        async function captureFixture() {
          await press('Attach screen');
          await page.getByRole('button', { name: 'Preview screenshot' }).waitFor();
          const colors = await page.locator('#thumbnail').evaluate(async image => {
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const pen = canvas.getContext('2d');
            pen.drawImage(image, image.naturalWidth * .67, image.naturalHeight * .4, 4, 4, 0, 0, 1, 1);
            return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3);
          });
          const [r, g, b] = colors;
          assert.ok(g > r + 30 && g > b + 20, 'The captured fixture target should be green. Found RGB ' + colors);
        }
        await captureFixture();
        await press('Preview screenshot');
        await press('Close screenshot preview');
        const response = await ask('Read the exact approval code shown on the page. Also point at the center of the green Publish checklist button so I can find it.');
        assert.match(response.reply, /kite[\s-]*4729/i, response.reply);
        const markerButton = page.getByRole('button', { name: 'Point on screen', exact: true });
        assert.ok(await markerButton.isVisible(), 'Model named the code but did not return usable pointing coordinates.');
        await markerButton.click();
        const overlay = await until(() => app.windows().find(window => window.url().includes('/marker.html') && !window.isClosed()), 'model-driven overlay');
        const { point } = JSON.parse(new URL(overlay.url()).searchParams.get('drawing'));
        await overlay.locator('.pip').waitFor();
        t.diagnostic('Vision: ' + response.seconds + 's; marker ' +
          JSON.stringify({ label: point.label, x: point.x, y: point.y, textAnchored: point.textAnchored }) +
          '; actual button ' + JSON.stringify(rect));
        assert.ok(point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom,
          'The marker must land inside the button bounds.');
        assert.equal(point.textAnchored, true, 'Windows OCR should anchor the matching button label.');
        await app.evaluate(({ BrowserWindow }) => {
          const panel = BrowserWindow.getAllWindows().find(window => window.getTitle() === 'Pipdesk');
          panel?.show();
          panel?.focus();
        });
        await captureFixture();
        const guide = await ask('Guide me through these two visible controls in this exact order: first Save draft, then Publish checklist. Both buttons are visible now and stay on the same page. Give one on-screen step per button.');
        t.diagnostic('Multi-step vision: ' + guide.seconds + 's; ' + guide.reply);
        const steps = page.locator('.guide-steps').last();
        assert.deepEqual((await steps.locator('button').allTextContents()).map(text => text.toLowerCase()), ['save draft', 'publish checklist']);
        await steps.getByRole('button', { name: 'Publish checklist', exact: false }).click();
        const nextOverlay = await until(() => app.windows().find(window =>
          window !== overlay && window.url().includes('/marker.html') && !window.isClosed()), 'second live guide step');
        await nextOverlay.getByText('Step 2 of 2', { exact: true }).waitFor();
      } finally {
        await app.evaluate(({ BrowserWindow }, id) => {
          BrowserWindow.fromId(id)?.destroy();
          const panel = BrowserWindow.getAllWindows().find(window => window.getTitle() === 'Pipdesk');
          panel?.show();
          panel?.focus();
        }, target);
      }
    });

    await t.test('Whisper transcribes a recorded microphone draft', async () => {
      await press('New conversation');
      const start = performance.now();
      await press('Dictate');
      await page.getByRole('button', { name: 'Finish dictation', exact: true }).waitFor();
      await delay(4600);
      await press('Finish dictation');
      await until(async () => {
        if ((await question.inputValue()).trim()) return true;
        const error = page.locator('#feedback.error');
        if (await error.isVisible()) throw new Error(await error.innerText());
        return false;
      }, 'local transcription', 45000);
      const transcript = await question.inputValue();
      assert.match(transcript, /pin the cedar checklist/i, transcript);
      assert.equal(await results.count(), 0);
      t.diagnostic('Dictation: ' + ((performance.now() - start) / 1000).toFixed(2) + 's including audio playback; ' + transcript);
    });
  } finally {
    if (app) await app.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
