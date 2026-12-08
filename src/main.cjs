const { app, BrowserWindow, clipboard, desktopCapturer, globalShortcut, ipcMain, Menu, safeStorage, screen, session, shell } = require('electron');
const { readFile, writeFile, rename } = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const provider = require('./provider.cjs');
const { shortScreenAnswer } = require('./answer-text.cjs');
const tracking = require('./tracking.cjs');
const github = require('./github.cjs');
const { windowsText, anchorReply, explicitTargets } = require('./screen-text.cjs');
const { createAutomation } = require('./automation.cjs');
const { parsePdf } = require('./paper-pdf.cjs');
const { indexPaper, publicPaper, chooseEvidence, findExcerpt, enumeratedAnswer, relativeMetricAnswer } = require('./paper-index.cjs');
const { analyzePaper } = require('./paper-ai.cjs');
const { screenSelection } = require('./screen-selection.cjs');
const { watchFullscreen } = require('./fullscreen-watch.cjs');
const { cameraExplanation, matchCameraArticle } = require('./visual-guides.js');
const { desktopCards } = require('./desktop-card.cjs');
const { graphics, registerGraphicScheme } = require('./graphic.cjs');
const dockPlacement = require('./dock-placement.cjs');
const { screenSource, cropRegion, fingerprint, readLines, viewText, screenTitle, excerptBox, quoteLocation, relatedPassage, citationPassages } = require('./screen-reader.cjs');
const { applyMemoryUpdate, clampMemory, loadMemory, memoryLimits, saveMemory } = require('./memory.cjs');

const shortcut = 'CommandOrControl+Alt+P';
const voiceShortcut = 'CommandOrControl+Alt+D';
const toolbarShortcut = 'CommandOrControl+Shift+F6';
const quickAskShortcut = 'CommandOrControl+Shift+F7';
const readShortcut = 'CommandOrControl+Shift+F8';
const explainShortcut = 'CommandOrControl+Shift+F9';
const automationProfile = app.commandLine.getSwitchValue('open-pointer-test-profile');
const automation = automationProfile && app.commandLine.hasSwitch('open-pointer-test-pipe')
  ? createAutomation(automationProfile) : null;
if (!automation && !app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.join(app.getPath('appData'), 'Open Pointer'));
}
registerGraphicScheme();
const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.exit(0);
const backgroundThrottling = !automation;
const screenTextHelper = app.isPackaged ? path.join(process.resourcesPath, 'screen-text.ps1') : undefined;
let panel;
let dock;
let tour;
let dockReady = false;
let revealAfterLaunch = false;
let dockExpanded = false;
let dockStripCenter = 40;
let rememberedDock;
let dockPlacementWrite;
let marker;
let markerTimer;
let trackingTimer;
let markerLanding;
let markerOwner;
let guidance;
let desktopState = 'idle';
let cardVoiceState = 'idle';
let cardVoiceOwner;
let shortcutAvailable;
let voiceShortcutAvailable;
let toolbarShortcutAvailable;
let quickAskShortcutAvailable;
let readShortcutAvailable;
let explainShortcutAvailable;
let capture;
let takingCapture = false;
let settings = { ...provider.defaults, ...(automation ? {} : provider.preferred) };
let keys = { chat: '', voice: '', github: '', paper: '' };
const jobs = new Map();
const answerJobs = ['chat', 'paper-inline', 'paper-ask'];
const dismissedIssues = new Set();
let githubIssues = [];
let githubError = '';
let githubDraft;
let suggestionTimer;
let currentRefresh;
let currentPaper;
let paperAnswers = new Map();
let readerSelection;
let fullscreenPoint;
let fullscreenReady = false;
let foregroundSource;
let stopFullscreenWatch;
let dockQuestion = false;
let cards;
let drawings;
let cardBehindSettings;

function configPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function memoryDir() {
  return path.join(app.getPath('userData'), 'memory');
}

async function memoryRead() {
  if (automation || !settings.useMemory) return { profile: '', project: '' };
  return loadMemory(memoryDir());
}

async function memorySave(update) {
  if (automation) throw new Error('Memory is unavailable while the test harness is running.');
  if (update?.profile === undefined && update?.project === undefined) throw new Error('Enter a note to save.');
  const current = await loadMemory(memoryDir());
  const next = {};
  for (const kind of ['profile', 'project']) {
    if (typeof update?.[kind] !== 'string') continue;
    const text = clampMemory(update[kind], memoryLimits[kind]);
    if (/https?:\/\/|\bwww\.|[a-z]:\\|file:\/\//i.test(text)) throw new Error('Remove URLs and file paths from the memory notes.');
    next[kind] = text;
  }
  await saveMemory(memoryDir(), { ...current, ...next });
  return loadMemory(memoryDir());
}

async function rememberUpdate(update) {
  if (!settings.useMemory) return;
  const current = await loadMemory(memoryDir()).catch(() => ({}));
  const next = applyMemoryUpdate(current, update);
  await saveMemory(memoryDir(), next).catch(() => console.error('Pipdesk could not save the memory update.'));
}

const dockPlacementPath = () => path.join(app.getPath('userData'), 'dock-position.json');

function saveDockPlacement(placement) {
  const work = Promise.resolve(dockPlacementWrite).catch(() => {})
    .then(async () => {
      await dockPlacement.writeDockPlacement(dockPlacementPath(), placement);
      rememberedDock = placement;
    });
  dockPlacementWrite = work;
  void work.finally(() => { if (dockPlacementWrite === work) dockPlacementWrite = undefined; }).catch(() => {});
  return work;
}

async function rememberDockPosition() {
  const position = dockPlacement.measureDockPlacement(dockDisplay(), dock.getBounds(), dockStripCenter);
  await saveDockPlacement(position);
  return position;
}

function savedDockDisplay() {
  return allDisplays().find(item => String(item.id) === rememberedDock?.display) || primaryDisplay();
}

function applyDockBounds(bounds, center, area) {
  const { clamp } = dockPlacement;
  dockStripCenter = center - bounds.x;
  dock.setBounds(bounds);
  const actual = dock.getBounds();
  const x = clamp(center - actual.width / 2, area.x, area.x + area.width - actual.width);
  const y = clamp(bounds.y + bounds.height - actual.height, area.y, area.y + area.height - actual.height);
  if (x !== actual.x || y !== actual.y) dock.setPosition(x, y);
  dockStripCenter = center - dock.getBounds().x;
  shapeDock();
  publishDock();
}

function placeCompactDock(bounds, display) {
  dockExpanded = false;
  applyDockBounds(bounds, bounds.x + bounds.width / 2, display.workArea);
}

async function resetDockPosition() {
  await saveDockPlacement(null);
  if (!dock || dock.isDestroyed()) return;
  const display = savedDockDisplay();
  placeCompactDock(dockPlacement.compactDockBounds(display), display);
}

async function loadSettings() {
  try {
    const saved = JSON.parse(await readFile(configPath(), 'utf8'));
    const chosen = automation || saved.settings?.chatProvider ? saved.settings : { ...saved.settings, ...provider.preferred };
    settings = provider.settingsFrom(chosen);
    for (const kind of Object.keys(keys)) {
      if (saved.keys?.[kind]) {
        try { keys[kind] = await safeStorage.decryptStringAsync(Buffer.from(saved.keys[kind], 'base64')); }
        catch { keys[kind] = ''; }
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Pipdesk could not read saved settings.');
  }
}

function publicSettings() {
  return {
    ...settings, shortcutAvailable, voiceShortcutAvailable, toolbarShortcutAvailable,
    quickAskShortcutAvailable, readShortcutAvailable, explainShortcutAvailable, mutedAutomation: Boolean(automation),
    hasChatKey: Boolean(keys.chat), hasVoiceKey: Boolean(keys.voice), hasGithubKey: Boolean(keys.github),
    hasPaperKey: Boolean(keys.paper), paperReady: settings.paperProvider !== 'openai' || Boolean(paperKey()),
  };
}

function paperKey() {
  return keys.paper || (automation ? '' : process.env.OPENAI_API_KEY) || '';
}

function setPaper(paper) {
  currentPaper = paper;
  paperAnswers = new Map();
  return { ...publicPaper(paper), screenViews: paper.screenSource?.views.length || 0 };
}

function requirePaper(id) {
  if (!currentPaper || currentPaper.id !== id) throw new Error('Open the paper again before continuing.');
  return currentPaper;
}

async function paperQuestion(input, signal) {
  const paper = requirePaper(input?.id);
  const answer = await answerPaper(paper, input, signal, paperAnswers);
  requirePaper(paper.id);
  return answer;
}

async function answerPaper(paper, input, signal, answers, limit = 6) {
  const engine = settings;
  const key = engine.paperProvider === 'openai' ? paperKey() : keys.chat;
  const mode = ['brief', 'critique'].includes(input.mode) ? input.mode : 'question';
  const question = String(input.question || '').trim();
  if (!question || question.length > 1200) throw new Error('Enter a paper question up to 1,200 characters.');
  const followUp = String(input.previous || '').trim().slice(0, 500);
  const previous = followUp !== question && /\b(?:that|it|those|earlier|previous|what about|how about)\b/i.test(question)
    ? followUp : '';
  const record = JSON.stringify([engine.paperProvider, engine.chatProvider, engine.cliModel, engine.chatUrl, engine.chatModel, mode, question.replace(/\s+/g, ' '), previous]);
  if (answers.has(record)) return { ...answers.get(record), cached: true };
  const evidence = chooseEvidence(paper, question, mode, previous).slice(0, limit);
  const exact = mode === 'question' && (relativeMetricAnswer(question, evidence) || enumeratedAnswer(question, evidence));
  if (exact) return {
    text: (exact.text ? '“' + exact.text + '”' : exact.labels.map((label, index) => index + 1 + '. ' + label).join('\n')) +
      ' [' + exact.source.id + ']',
    citations: [exact.source.id], uncitedSources: [], direct: true,
    inputTokens: 0, outputTokens: 0, excerptCount: 0,
  };
  if (engine.paperProvider === 'openai' && !key) throw new Error('Add an OpenAI API key or choose the current chat model in Settings.');
  const answer = await analyzePaper({ settings: engine, key, title: paper.title, question, mode, evidence, previous, signal });
  if (signal.aborted) throw new Error('Analysis stopped.');
  if (!answer.incomplete && answer.citations.length) {
    if (answers.size >= 24) answers.delete(answers.keys().next().value);
    answers.set(record, answer);
  }
  return answer;
}

function getScreenExcerpt(id, evidence) {
  const paper = requirePaper(id);
  const match = findExcerpt(paper, evidence);
  if (!match) throw new Error('This excerpt is no longer available.');
  const view = paper.screenSource?.views[match.page - 1];
  return { ...match, ...(view && { screenshot: view.dataUrl, box: excerptBox(view, match.text) }) };
}

async function readScreenPaper(displayId, returnToPanel = true) {
  const selected = await readerSelection.start(displayId, { returnToPanel });
  if (!selected) return null;
  const { paper, context } = capturedPaper(selected);
  return { paper: setPaper(paper), context };
}

function capturedPaper(selected) {
  const pages = selected.views.map((view, index) => ({ number: index + 1, text: viewText(view) }));
  const paper = indexPaper(pages, { title: screenTitle(selected.views[0]), screen: true });
  paper.screenSource = selected;
  return { paper, context: pages.map(page => page.text.slice(0, 4000)).join('\n') };
}

function compactBrief(answer, evidence) {
  const text = answer.text.replace(/\s*\[E\d+\]/g, '').replace(/[,\s]*}\s*$/, '').replace(/[,\s]+$/, '').trim();
  const words = value => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const sources = evidence.map(item => ' ' + words(item.text).join(' ') + ' ');
  const sentences = [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text)];
  const output = [];
  for (const [index, { segment }] of sentences.entries()) {
    if (answer.incomplete && index === sentences.length - 1 && !/[.!?]["'”’)]*$/.test(segment.trim())) continue;
    const tokens = words(segment);
    if (tokens.length >= 5 && sources.some(source => source.includes(' ' + tokens.join(' ') + ' '))) continue;
    const overlap = Math.max(12, Math.ceil(tokens.length * 2 / 3));
    if (tokens.some((_, index) => index + overlap <= tokens.length &&
        sources.some(source => source.includes(' ' + tokens.slice(index, index + overlap).join(' ') + ' ')))) continue;
    if (words(output.join(' ') + segment).length > 55) continue;
    if (segment.trim()) output.push(segment.trim());
    if (output.length === 3) break;
  }
  return output.join(' ');
}

async function showInlineSource(selected, box, label = box ? 'Source passage' : 'Selected passage') {
  const display = allDisplays().find(item => item.id === selected.display.id);
  if (!display || fullscreenOn(display) || takingCapture) return;
  const owner = cards.window();
  const region = selected.region;
  takingCapture = true;
  cards.hide();
  syncDock();
  clearMarker();
  try {
    if (!automation) await delay(155);
    const frame = await screenImage(display, 3200);
    if (cards.window() !== owner) return;
    if (fingerprint(cropRegion(frame, region).toPNG()) !== selected.views[0].hash) {
      throw new Error('The passage moved. Select it again to highlight it.');
    }
    const local = box || { x: 0, y: 0, width: 1, height: 1 };
    const bounds = {
      x: region.x + local.x * region.width, y: region.y + local.y * region.height,
      width: local.width * region.width, height: local.height * region.height,
    };
    const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2,
      box: bounds, label, shape: 'highlight' };
    await showDrawing(display, point, { frame: tracking.imageFrame(frame), bounds: display.bounds, rotation: display.rotation }, owner);
  } finally {
    takingCapture = false;
    if (cards.window() === owner) cards.reveal();
    syncDock();
  }
}

function setupFromCard(section = 'model') {
  cardBehindSettings = cards.window();
  cards.hide();
  showPanel();
  panel.webContents.send(section === 'voice' ? 'open-voice-settings' : 'open-model-settings');
}

function cardFailure(initial, error) {
  return {
    ...initial, working: false, canRetry: true,
    needsSetup: /service|model|api key|quota|codex|claude/i.test(error.message || '') && error.message !== 'Cancelled.',
    text: error.message === 'Cancelled.' ? 'Stopped. Your selection is ready to retry.' : error.message,
  };
}

async function quickRead(displayId = dockDisplay().id) {
  const selected = await readerSelection.start(displayId, { mode: 'quick', returnToPanel: false });
  if (selected) await openFloatingPaper(selected);
}

async function openFloatingPaper(selected) {
  if (fullscreenOn(selected.display)) return;
  if (!selected.views.length) {
    await cards.open(selected.display, selected.region, { kind: 'paper', title: 'Select readable text',
      text: selected.error || 'Zoom in and select the passage again.' });
    return;
  }
  const { paper, context } = capturedPaper(selected);
  if (selected.views.length === 1 && matchCameraArticle(context)) {
    const window = await cards.open(selected.display, selected.region, {
      kind: 'camera', title: 'Connect a Raspberry Pi camera', text: 'Raspberry Pi 4 Model B · 15-pin CSI', hasSource: true, hasPreview: true,
    }, {
      onSource: () => showInlineSource(selected),
      onPreview: () => ({ image: selected.views[0].dataUrl }),
      onClose: window => { if (markerOwner === window) clearMarker(); },
    });
    if (window) await showInlineSource(selected).catch(() => {});
    return;
  }
  const order = ['Main contribution', 'Evidence and results', 'Methods', 'Selected passage', 'Question and context', 'Limitations'];
  const readingSources = new Map();
  const lastViewIndex = selected.views.length - 1;
  const viewLabel = (label, viewIndex) => lastViewIndex ? label + ' · View ' + (viewIndex + 1) : label;
  function locate(excerpt) {
    const viewIndex = excerpt.page - 1;
    return { viewIndex, box: excerptBox(selected.views[viewIndex], excerpt.text) };
  }
  for (const label of order) {
    const excerpt = paper.brief.find(item => item.title === label)?.evidence;
    if (!excerpt || readingSources.has(excerpt.id)) continue;
    const location = locate(findExcerpt(paper, excerpt.id));
    readingSources.set(excerpt.id, { ...location, label: viewLabel(label, location.viewIndex), text: excerpt.text });
  }
  const guideSources = [...readingSources.values()];
  const references = readingSources.size ? [...readingSources.keys()] : [paper.chunks[0].id];
  const evidence = references.slice(0, 3).map(id => findExcerpt(paper, id));
  const initial = { kind: 'paper', title: 'What this passage says', text: 'Writing a short explanation…',
    working: true, hasSource: true, hasPaper: true, hasMore: true, hasPreview: true, hasSelection: true,
    hasReadingGuide: guideSources.length > 0, retryLabel: 'Retry summary' };
  const answers = new Map();
  let briefData = initial;
  let briefSource = { viewIndex: lastViewIndex };
  let readingGuideOpen = false;
  let readingIndex = 0;
  let previous = '';
  let lastQuestion;
  let paperResponse;
  let sources = [];
  let activeSource;
  let request;
  const stop = () => request?.abort();
  function drawSource(source) {
    const { viewIndex, box, label, related } = source || briefSource;
    return showInlineSource({ ...selected, views: [selected.views[viewIndex]] },
      box, related ? 'Related passage' : label);
  }
  function renderBrief() {
    activeSource = readingGuideOpen ? guideSources[readingIndex] : undefined;
    cards.update(window, { ...briefData, readingGuideOpen,
      ...(activeSource && {
        source: activeSource,
        sourceChoices: guideSources.map(item => item.label),
        sourceIndex: readingIndex,
        hasSource: Boolean(activeSource.box),
      }),
    });
  }
  function toggleReadingGuide() {
    readingGuideOpen = !readingGuideOpen;
    if (markerOwner === window) clearMarker();
    renderBrief();
  }
  async function summarize() {
    if (cards.window() !== window || request) return;
    briefData = initial;
    briefSource = { viewIndex: lastViewIndex };
    renderBrief();
    const key = settings.paperProvider === 'openai' ? paperKey() : keys.chat;
    try {
      if (settings.paperProvider === 'openai' && !key) throw new Error('Add the paper analysis API key in Settings to write a summary.');
      const { brief, answer } = await runJob('paper-inline', async signal => {
        request = jobs.get('paper-inline');
        const input = { settings, key, title: paper.title, evidence, previous: '', signal };
        let answer = await analyzePaper({ ...input, question: 'Explain the selected passage in plain language.', mode: 'inline' });
        let brief = compactBrief(answer, evidence);
        if (!brief && !signal.aborted) {
          try {
            answer = await analyzePaper({ ...input,
              question: 'What changes compared with the prior approach? Restate the change in everyday words and give one reason it matters.',
              mode: 'inline-rewrite' });
            brief = compactBrief(answer, evidence);
          } catch (error) {
            if (signal.aborted) throw error;
          }
        }
        return { brief, answer };
      });
      if (request.signal.aborted) throw new Error('Cancelled.');
      const cited = evidence.find(item => item.id === answer.citations[0]);
      if (cited) briefSource = locate(cited);
      if (cards.window() !== window) return;
      if (!readingGuideOpen) await drawSource().catch(() => {});
      if (request.signal.aborted) throw new Error('Cancelled.');
      briefData = { ...initial, working: false, canRetry: !brief, canAsk: true,
        text: brief || 'No concise summary was returned. Retry or select a slightly larger passage.' };
      renderBrief();
    } catch (error) {
      briefData = cardFailure(initial, error);
      if (guideSources.length && /^Could not reach\b/i.test(error.message || '')) {
        briefData.text = 'The reading guide is ready. Check Model settings to reconnect for a summary.';
        briefData.needsSetup = true;
      }
      renderBrief();
    } finally {
      request = undefined;
    }
  }
  async function askAboutPassage(question) {
    if (cards.window() !== window || request || !briefData) return;
    lastQuestion = question;
    paperResponse = undefined;
    sources = [];
    activeSource = undefined;
    const pending = { ...initial, title: 'About this passage', text: 'Checking the selected passage…',
      hasSource: false, hasBrief: true, hasReadingGuide: false, retryLabel: 'Retry answer' };
    cards.update(window, pending);
    if (markerOwner === window) clearMarker();
    try {
      const answer = await runJob('paper-inline', signal => {
        request = jobs.get('paper-inline');
        return answerPaper(paper, { question, previous }, signal, answers, 3);
      });
      if (request.signal.aborted) throw new Error('Cancelled.');
      if (cards.window() !== window) return;
      previous = question;
      const evidence = answer.citations.map(id => findExcerpt(paper, id)).filter(Boolean);
      const fullText = evidence.length ? answer.text.replace(/\s*\[E\d+\]/g, '').trim()
        : 'No cited answer was returned for this selection.';
      const text = shortScreenAnswer(fullText, true);
      const passages = new Map();
      let related;
      for (const [page, excerpts] of Map.groupBy(evidence, item => item.page)) {
        const viewIndex = page - 1;
        const matches = citationPassages(selected.views[viewIndex], excerpts, question, fullText);
        excerpts.forEach((excerpt, index) => passages.set(excerpt.id, { ...matches[index], viewIndex }));
        if (!related && matches[excerpts.length]) related = { ...matches[excerpts.length], viewIndex };
      }
      sources = evidence.map(item => passages.get(item.id));
      if (related) sources.push(related);
      paperResponse = { ...pending, working: false, canAsk: true, text,
        fullText: text !== fullText ? fullText : undefined,
        sourceChoices: sources.map((source, index) => viewLabel(source.related ? 'Related passage'
          : 'Citation ' + (index + 1) + (source.section ? ' · ' + source.section : ''), source.viewIndex)),
      };
      selectPaperSource(0);
    } catch (error) {
      cards.update(window, { ...cardFailure(pending, error), canAsk: true });
    } finally {
      request = undefined;
    }
  }
  function selectPaperSource(index) {
    if (!paperResponse) {
      if (!readingGuideOpen || !guideSources[index]) return;
      readingIndex = index;
      if (markerOwner === window) clearMarker();
      renderBrief();
      return;
    }
    activeSource = sources[index];
    if (markerOwner === window) clearMarker();
    cards.update(window, { ...paperResponse, source: activeSource, sourceIndex: index,
      hasSource: Boolean(activeSource?.box), sourceLabel: activeSource?.related ? 'Highlight related passage' : undefined });
  }
  function restoreBrief() {
    if (!briefData || request) return;
    lastQuestion = undefined;
    paperResponse = undefined;
    if (markerOwner === window) clearMarker();
    renderBrief();
  }
  function openPaper(nextPaper, nextContext) {
    cards.close();
    showPanel();
    panel.webContents.send('read-screen', { paper: setPaper(nextPaper), context: nextContext });
  }
  const { closeVoice, ...voiceActions } = cardDictation(() => window);
  const window = await cards.open(selected.display, selected.region, initial, {
    ...voiceActions,
    onSource: () => drawSource(activeSource),
    onEvidence: selectPaperSource,
    onReadingGuide: toggleReadingGuide,
    onPreview: () => {
      const { viewIndex, box } = activeSource || briefSource;
      return { image: selected.views[viewIndex].dataUrl, box };
    },
    onRetry: () => lastQuestion ? askAboutPassage(lastQuestion) : summarize(),
    onAsk: askAboutPassage,
    onBrief: restoreBrief,
    onStop: stop,
    onSetup: setupFromCard,
    onPaper: () => openPaper(paper, context),
    onMore: async () => {
      try {
        const next = await readerSelection.start(selected.display.id, { seed: selected, returnToPanel: false, keepCard: true });
        if (next?.views.length > selected.views.length && cards.window() === window) await openFloatingPaper(next);
      } finally {
        if (cards.window() === window) cards.reveal();
      }
    },
    onClose: window => {
      stop();
      closeVoice(window);
      if (markerOwner === window) clearMarker();
    },
  });
  if (!window) return;
  await drawSource().catch(() => {});
  await summarize();
}

async function highlightScreenExcerpt(id, evidence) {
  const { screenSource } = requirePaper(id);
  const excerpt = getScreenExcerpt(id, evidence);
  const view = screenSource?.views[excerpt.page - 1];
  const display = view && allDisplays().find(item => item.id === screenSource.display.id);
  if (!view || !display || !excerpt.box) throw new Error('This passage is available in the captured view.');
  if (JSON.stringify(screenSource.display.bounds) !== JSON.stringify(display.bounds) ||
      screenSource.display.rotation !== display.rotation || screenSource.display.scaleFactor !== display.scaleFactor) {
    throw new Error('The display changed. Use the captured view to read this passage.');
  }
  if (takingCapture) throw new Error('Another capture is in progress.');
  takingCapture = true;
  syncDock();
  clearMarker();
  if (!automation) panel.hide();
  let drawn = false;
  try {
    if (!automation) await delay(200);
    const snapshot = await screenImage(display, 3200);
    const region = screenSource.region;
    if (fingerprint(cropRegion(snapshot, region).toPNG()) !== view.hash) {
      throw new Error('That passage is no longer in the same place. Use the captured view to zoom in.');
    }
    const box = {
      x: region.x + excerpt.box.x * region.width, y: region.y + excerpt.box.y * region.height,
      width: excerpt.box.width * region.width, height: excerpt.box.height * region.height,
    };
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2, box, label: excerpt.section, shape: 'highlight' };
    const attached = { frame: tracking.imageFrame(snapshot), bounds: display.bounds, rotation: display.rotation };
    await showDrawing(display, point, attached);
    drawn = true;
  } finally {
    takingCapture = false;
    if (!drawn) showPanel();
    syncDock();
  }
}

async function saveSettings(input) {
  const next = provider.settingsFrom(input);
  const nextKeys = { ...keys };
  const storedKeys = {};
  for (const kind of Object.keys(nextKeys)) {
    if (input[kind + 'Clear']) nextKeys[kind] = '';
    else if (input[kind + 'Key']?.trim()) nextKeys[kind] = input[kind + 'Key'].trim().slice(0, 4000);
    else if (next[kind + 'Url'] !== settings[kind + 'Url']) nextKeys[kind] = '';
    if (nextKeys[kind]) {
      if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('Windows credential encryption is unavailable.');
      storedKeys[kind] = (await safeStorage.encryptStringAsync(nextKeys[kind])).toString('base64');
    }
  }
  if (next.proactiveGithub && (!next.githubRepo || !nextKeys.github)) {
    throw new Error('Enter a repository and a GitHub token to enable background suggestions.');
  }
  const file = configPath();
  await writeFile(file + '.tmp', JSON.stringify({ settings: next, keys: storedKeys }, null, 2), { mode: 0o600 });
  await rename(file + '.tmp', file);
  const integrationChanged = next.githubRepo !== settings.githubRepo || nextKeys.github !== keys.github;
  if (settings.trackDrawing && !next.trackDrawing) {
    clearMarker();
    if (capture) capture.frame = null;
  } else if (settings.showCompanion !== next.showCompanion) {
    clearMarker();
  }
  settings = next;
  keys = nextKeys;
  if (integrationChanged) {
    currentRefresh?.controller.abort();
    currentRefresh = undefined;
    githubDraft = undefined;
    githubIssues = [];
    githubError = '';
    dismissedIssues.clear();
  }
  scheduleSuggestions();
  publishTasks();
  syncDock();
  return publicSettings();
}

function taskState() {
  return {
    repo: settings.githubRepo, connected: Boolean(settings.githubRepo && keys.github),
    proactive: settings.proactiveGithub, busy: Boolean(currentRefresh), error: githubError,
    items: githubIssues.filter(issue => !dismissedIssues.has(issue.number)).slice(0, 5),
  };
}

function publishTasks() {
  if (panel && !panel.isDestroyed()) panel.webContents.send('task-state', taskState());
  publishDock();
}

function refreshSuggestions() {
  if (!settings.githubRepo || !keys.github) throw new Error('Connect a GitHub repository in Settings.');
  if (currentRefresh) return currentRefresh.promise;
  const refresh = { controller: new AbortController() };
  currentRefresh = refresh;
  githubError = '';
  refresh.promise = github.suggestions(settings.githubRepo, keys.github, refresh.controller.signal)
    .then(items => { if (currentRefresh === refresh) githubIssues = items; })
    .catch(error => { if (currentRefresh === refresh) githubError = error.message; })
    .finally(() => {
      if (currentRefresh === refresh) {
        currentRefresh = undefined;
        publishTasks();
      }
    });
  publishTasks();
  return refresh.promise;
}

function scheduleSuggestions() {
  clearInterval(suggestionTimer);
  if (!settings.proactiveGithub || !settings.githubRepo || !keys.github) return;
  void refreshSuggestions();
  suggestionTimer = setInterval(refreshSuggestions, 15 * 60 * 1000);
}

const primaryDisplay = () => automation?.display || screen.getPrimaryDisplay();
const allDisplays = () => automation ? [automation.display] : screen.getAllDisplays();

function displays() {
  const primary = primaryDisplay().id;
  return allDisplays().map((item, index) => ({
    id: String(item.id),
    label: (item.label || 'Display ' + (index + 1)) + (item.id === primary ? ' (primary)' : ''),
    primary: item.id === primary,
  }));
}

function clearMarker() {
  clearTimeout(markerTimer);
  clearTimeout(trackingTimer);
  if (marker && !marker.isDestroyed()) marker.destroy();
  marker = undefined;
  markerLanding = undefined;
  cards?.forgetTarget(markerOwner);
  markerOwner = undefined;
  automation?.setVisible('marker', false);
  publishDock();
}

function dockActivity() {
  if (cardVoiceState === 'listening' || desktopState === 'listening') return 'listening';
  if (cardVoiceState === 'thinking' || jobs.has('voice')) return 'transcribing';
  if (desktopState === 'thinking' || answerJobs.some(kind => jobs.has(kind))) return 'thinking';
  return 'idle';
}

function publishDock() {
  if (!dockReady || dock.isDestroyed()) return;
  dock.webContents.send('dock-state', {
    hasLocation: Boolean(guidance),
    markerVisible: automation ? automation.visible.has('marker') : Boolean(marker?.isVisible()),
    nextStep: Boolean(guidance && guidance.index + 1 < guidance.points.length),
    companion: settings.showCompanion,
    activity: dockActivity(),
    dictating: cardVoiceState === 'listening',
    explaining: dockQuestion,
    taskCount: taskState().items.length,
    expanded: dockExpanded,
    stripCenter: dockStripCenter,
  });
}

function layoutDock(expanded) {
  if (expanded === dockExpanded) return;
  const { workArea: area } = dockDisplay();
  const bounds = dock.getBounds();
  const compactWidth = Math.min(dockPlacement.compactWidth, area.width);
  const width = expanded ? Math.min(526, area.width) : compactWidth;
  const height = Math.min(expanded ? 64 : dockPlacement.compactHeight, area.height);
  const { clamp } = dockPlacement;
  const anchor = clamp(bounds.x + dockStripCenter, area.x + compactWidth / 2, area.x + area.width - compactWidth / 2);
  const x = clamp(anchor - width / 2, area.x, area.x + area.width - width);
  const y = clamp(bounds.y + bounds.height - height, area.y, area.y + area.height - height);
  dockExpanded = expanded;
  applyDockBounds({ x, y, width, height }, anchor, area);
}

function shapeDock() {
  if (process.platform !== 'win32') return;
  const { width, height } = dock.getContentBounds();
  const stripWidth = Math.min(72, width);
  const stripHeight = Math.min(16, height);
  // Electron converts the window shape from DIPs to native pixels.
  dock.setShape(dockExpanded ? [] : [{
    x: Math.round(Math.max(0, Math.min(dockStripCenter - stripWidth / 2, width - stripWidth))),
    y: height - stripHeight, width: stripWidth, height: stripHeight,
  }]);
}

function syncDock() {
  if (!dockReady || dock.isDestroyed() || panel.isDestroyed()) return;
  if (!automation && process.platform === 'win32' && settings.startCompact && !fullscreenReady) return;
  const inFullscreen = fullscreenOn(dockDisplay());
  if (automation) {
    const visible = settings.floatingControls && !takingCapture && !automation.visible.has('panel') && !inFullscreen;
    if (!visible) layoutDock(false);
    automation.setVisible('dock', visible);
    publishDock();
    return;
  }
  const inBackground = panel.isMinimized() || !panel.isVisible() || !panel.isFocused();
  if (settings.floatingControls && !takingCapture && inBackground && !inFullscreen) {
    publishDock();
    if (!dock.isVisible()) {
      dock.setAlwaysOnTop(false);
      dock.showInactive();
    }
    dock.setAlwaysOnTop(true, 'screen-saver');
  } else if (dock.isVisible()) {
    dock.hide();
    layoutDock(false);
  }
}

function floatPanel() {
  if (!settings.floatingControls) return;
  if (automation) {
    automation.setVisible('panel', false);
    syncDock();
  } else {
    panel.minimize();
  }
}

function focusToolbar() {
  if (!settings.floatingControls || !dockReady || dock.isDestroyed() || panel.isDestroyed() ||
      takingCapture || readerSelection?.window() || fullscreenOn(dockDisplay())) return;
  if (!automation && process.platform === 'win32' && settings.startCompact && !fullscreenReady) return;
  if (automation ? automation.visible.has('panel') : panel.isFocused()) floatPanel();
  layoutDock(true);
  if (!automation) {
    dock.show();
    dock.setAlwaysOnTop(true, 'screen-saver');
    dock.focus();
  }
  dock.webContents.send('dock-keyboard-open');
}

async function createDock() {
  rememberedDock = await dockPlacement.loadDockPlacement(dockPlacementPath());
  const display = savedDockDisplay();
  const bounds = dockPlacement.compactDockBounds(display, rememberedDock);
  dockStripCenter = bounds.width / 2;
  dock = new BrowserWindow({
    title: 'Pipdesk controls', ...bounds, frame: false, thickFrame: false, backgroundColor: '#1c1a21', show: false,
    skipTaskbar: true, resizable: false, maximizable: false,
    minimizable: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'dock-preload.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling },
  });
  dock.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  dock.webContents.on('will-navigate', event => event.preventDefault());
  function showDockStep(index) {
    const route = guidance;
    if (!route) return;
    const work = route.present ? route.present(index) : showGuidance(route.id, index);
    work.catch(error => {
      if (route.present) {
        cards.notice(route.owner, error.message);
      } else {
        if (guidance === route) guidance = undefined;
        publishDock();
        noticeFromDock(error);
      }
    });
  }
  ipcMain.on('dock-action', (event, action) => {
    if (event.sender !== dock.webContents || event.senderFrame !== event.sender.mainFrame) return;
    if (action === 'release-keyboard') {
      layoutDock(false);
      if (!automation) {
        dock.hide();
        syncDock();
      }
    } else if (action === 'expand' || action === 'collapse') {
      layoutDock(action === 'expand');
    } else if (action === 'point') {
      if (marker) {
        clearMarker();
      } else if (guidance) showDockStep(guidance.index);
    } else if (action === 'next' && guidance && guidance.index + 1 < guidance.points.length) {
      showDockStep(guidance.index + 1);
    } else if (action === 'read') {
      quickRead().catch(noticeFromDock);
    } else if (action === 'explain') {
      if (dockQuestion) jobs.get('chat')?.abort();
      else explainFromDock().catch(noticeFromDock);
    } else if (action === 'ask') {
      openQuickAsk().catch(noticeFromDock);
    } else if (action === 'dictate') {
      toggleDictation();
    } else if (['home', 'capture', 'tasks'].includes(action)) {
      showPanel();
      if (action === 'capture') panel.webContents.send('attach-screen');
      if (action === 'tasks') panel.webContents.send('open-tasks');
    }
  });
  await dock.loadFile(path.join(__dirname, 'dock.html'));
  placeCompactDock(bounds, display);
  dockReady = true;
  dock.on('move', () => {
    shapeDock();
    syncDock();
  });
  if (process.platform === 'win32' && !automation) {
    // WM_EXITSIZEMOVE is sent after a native drag, unlike the move events caused by hover layout.
    dock.hookWindowMessage(0x0232, () => {
      rememberDockPosition().catch(() => console.error('Pipdesk could not save the strip position.'));
    });
  }
  if (!automation && process.platform === 'win32') {
    const script = path.join(app.isPackaged ? process.resourcesPath : __dirname, 'fullscreen-watch.ps1');
    stopFullscreenWatch = watchFullscreen(script, point => {
      fullscreenReady = true;
      fullscreenPoint = point;
      syncFullscreen();
    }, source => { foregroundSource = source; });
  }
  syncDock();
}

function dockDisplay() {
  return automation ? automation.display : screen.getDisplayMatching(dock.getBounds());
}

function fullscreenOn(display) {
  if (automation) return automation.fullscreen;
  return Boolean(fullscreenPoint && screen.getDisplayNearestPoint(screen.screenToDipPoint(fullscreenPoint)).id === display.id);
}

function syncFullscreen() {
  const markerDisplay = markerLanding && allDisplays().find(display => display.id === markerLanding.displayId);
  if (markerDisplay && fullscreenOn(markerDisplay)) clearMarker();
  cards.syncFullscreen();
  syncDock();
}

function noticeFromDock(error) {
  if (panel.isDestroyed() || error.message === 'Cancelled.') return;
  if (!fullscreenOn(dockDisplay())) showPanel();
  panel.webContents.send('desktop-notice', error.message);
}

function displayPoint(point, region) {
  if (!region) return point;
  const projectBox = box => ({
    x: region.x + box.x * region.width, y: region.y + box.y * region.height,
    width: box.width * region.width, height: box.height * region.height,
  });
  return {
    ...point,
    x: region.x + point.x * region.width,
    y: region.y + point.y * region.height,
    ...(point.box && { box: projectBox(point.box) }),
    ...(point.labelBox && { labelBox: projectBox(point.labelBox) }),
    ...(Number.isFinite(point.fromX) && {
      fromX: region.x + point.fromX * region.width,
      fromY: region.y + point.fromY * region.height,
    }),
  };
}

async function askScreen(question, context, captureId, signal, onText) {
  if (typeof question !== 'string' || !question.trim() || question.length > 6000) throw new Error('Enter a question up to 6,000 characters.');
  if (captureId && capture?.id !== captureId) throw new Error('The capture expired. Capture your display again.');
  const attached = captureId ? capture : null;
  drawings.clearOverlay();
  const drawDisplay = (attached && allDisplays().find(item => String(item.id) === attached.displayId)) ||
    automation?.display || screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  let drafted = false;
  const turns = Array.isArray(context) ? context.slice(-10).filter(turn =>
    ['user', 'assistant'].includes(turn?.role) && typeof turn.content === 'string'
  ).map(turn => ({ role: turn.role, content: turn.content.slice(0, 12000) })) : [];
  const screenshot = attached?.image || null;
  const text = attached?.ocr || await windowsText(screenshot, signal, screenTextHelper);
  if (signal.aborted) throw new Error('Cancelled.');
  const targets = explicitTargets(question, text);
  const lines = readLines(text);
  const screenText = lines.map(line => line.text).join('\n');
  const excerpt = screenText.slice(0, 3200);
  const local = attached?.region && cameraExplanation(screenText, question,
    targets.length ? targets : explicitTargets('Point to the CAMERA connector', text));
  const memory = settings.useMemory && !automation ? await loadMemory(memoryDir()).catch(() => ({})) : undefined;
  let reply;
  try {
    reply = local || await provider.ask(settings, keys.chat, question.trim(), turns, screenshot, signal, {
      targets,
      screenText: excerpt,
      concise: Boolean(attached?.region),
      memory,
      onText,
      onGraphic: partial => {
        if (signal.aborted) return;
        drafted = true;
        drawings.draft(drawDisplay, partial, Boolean(screenshot));
      },
    });
    if (signal.aborted) throw new Error('Cancelled.');
    if (reply.memory) await rememberUpdate(reply.memory);
  } finally {
    if (drafted && !reply?.graphic) await drawings.endDraft();
  }
  const { sourceQuote, graphic, memory: update, ...modelReply } = reply;
  const answer = anchorReply(modelReply, text, question.trim());
  if (graphic) {
    const shown = await drawings.show(drawDisplay, graphic, attached?.region).catch(() => false);
    if (shown) answer.graphic = { title: graphic.title, mode: graphic.mode };
  }
  const quoted = sourceQuote && quoteLocation(text, sourceQuote, excerpt);
  const source = quoted || (answer.usedScreenText && relatedPassage(lines, excerpt, question, answer.text));
  if (source) answer.source = source;
  if (captureId && captureId === capture?.id && answer.point) {
    guidance = { id: captureId, points: (answer.steps || [answer.point]).map(point => displayPoint(point, attached.region)), index: 0 };
    publishDock();
  }
  return { ...answer, cameraGuide: attached?.region ? Boolean(local) : undefined, visualContext: screenText.slice(0, 10000) };
}

async function explainFromDock(displayId = dockDisplay().id) {
  if (jobs.has('chat')) throw new Error('Another question is already running.');
  const selected = await readerSelection.start(displayId, { mode: 'explain', returnToPanel: false });
  if (selected) await openDockQuestion(selected.display, selected);
}

async function openQuickAsk(dictate = false) {
  if (readerSelection.window() || cards.focusComposer(dictate)) return;
  if (jobs.has('chat')) throw new Error('Another question is already running.');
  const display = automation?.display || screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  if (fullscreenOn(display)) return;
  const anchor = automation
    ? { x: display.workArea.x + 24, y: display.workArea.y + 24 }
    : screen.getCursorScreenPoint();
  await openDockQuestion(display, undefined, anchor, dictate);
}

function cardDictation(getWindow) {
  let voiceRequest;
  return {
    onVoiceConfig: () => {
      if (desktopState === 'listening' || jobs.has('voice')) throw new Error('Finish the current dictation first.');
      if (settings.voiceProvider === 'whisper') return { label: 'local Whisper', wav: true };
      if (settings.voiceUrl) return { label: new URL(settings.voiceUrl).host, wav: false };
      setupFromCard('voice');
      return null;
    },
    onVoiceState: state => {
      if (!['idle', 'listening', 'thinking'].includes(state)) return;
      cardVoiceState = state;
      cardVoiceOwner = state === 'idle' ? undefined : getWindow();
      publishDock();
    },
    onTranscribe: bytes => transcribeAudio(bytes, controller => { voiceRequest = controller; }),
    onCancelVoice: () => voiceRequest?.abort(),
    closeVoice(window) {
      voiceRequest?.abort();
      if (cardVoiceOwner === window) {
        cardVoiceOwner = undefined;
        cardVoiceState = 'idle';
        publishDock();
      }
    },
  };
}

function askFromGraphic(question, display) {
  if (jobs.has('chat') || readerSelection.window() || fullscreenOn(display)) return;
  cards.close();
  openDockQuestion(display, undefined, { x: display.workArea.x + 24, y: display.workArea.y + 24 }, false, question)
    .catch(noticeFromDock);
}

async function openDockQuestion(display, selected, anchor, dictate = false, preset) {
  const { region, view, question } = selected || {};
  const id = selected ? randomUUID() : undefined;
  if (selected) {
    capture = {
      id, image: view.dataUrl, frame: settings.trackDrawing ? tracking.imageFrame(view.screen) : null,
      displayId: String(display.id), bounds: display.bounds, rotation: display.rotation,
      region, hash: view.hash, ocr: view.ocr,
    };
    guidance = undefined;
  }
  const title = selected ? 'Selected area' : 'Ask Pipdesk';
  const initial = { kind: 'answer', title, hasSelection: Boolean(selected), hasPreview: Boolean(selected),
    text: selected ? 'Preparing your explanation…' : 'Preparing your answer…', working: true };
  let request;
  let draft = question;
  let turns = [];
  let sourceSelection;
  let hasPoint = false;
  let cardData;
  let moving = false;
  const stop = () => request?.abort();
  async function draw(index = 0, focus = false) {
    if (!hasPoint && sourceSelection) {
      return showInlineSource(sourceSelection.selected, sourceSelection.box, sourceSelection.related ? 'Related passage' : undefined);
    }
    if (moving) return;
    moving = true;
    cards.hide();
    try {
      await showGuidance(id, index, window);
      if (cardData?.guide) {
        cardData.guide = { ...cardData.guide, index };
        cards.update(window, cardData);
      }
    } finally {
      moving = false;
      if (cards.window() === window) cards.reveal(focus);
    }
  }
  async function pickArea(value) {
    try {
      const crop = await readerSelection.start(display.id, { mode: 'explain', returnToPanel: false, question: value, keepCard: true });
      if (crop && cards.window() === window) await openDockQuestion(display, crop);
    } finally {
      if (cards.window() === window) cards.reveal(true);
    }
  }
  async function explain(nextQuestion = draft) {
    if (cards.window() !== window || request) return;
    draft = nextQuestion;
    cardData = undefined;
    if (guidance?.owner === window) guidance = undefined;
    if (markerOwner === window) clearMarker();
    cards.update(window, initial);
    dockQuestion = true;
    publishDock();
    try {
      const answer = await runJob('chat', signal => {
        request = jobs.get('chat');
        return askScreen(draft, turns, id, signal, text => {
          if (!signal.aborted) cards.update(window, { ...initial, text });
        });
      });
      if (request?.signal.aborted) throw new Error('Cancelled.');
      if (cards.window() !== window || panel.isDestroyed()) return;
      const camera = answer.cameraGuide;
      panel.webContents.send('dock-explanation', { question: draft, answer, id });
      turns = [...turns, { role: 'user', content: draft }, { role: 'assistant', content: answer.text }].slice(-4);
      hasPoint = Boolean(id && answer.point);
      sourceSelection = selected && answer.usedScreenText
        ? { selected: { display, region, views: [view] }, box: answer.source?.box, related: answer.source?.related } : undefined;
      let sourceLabel;
      if (sourceSelection && !hasPoint) {
        if (sourceSelection.related) sourceLabel = 'Highlight related passage';
        else if (!sourceSelection.box) sourceLabel = 'Highlight selection';
      }
      const guide = !camera && answer.steps?.length > 1 ? {
        index: 0, steps: answer.steps.map(({ label, hint }) => ({ label, hint })),
      } : undefined;
      const text = selected ? shortScreenAnswer(answer.text, true) : answer.text;
      cardData = {
        kind: camera ? 'camera' : 'answer',
        title: camera ? 'Connect a Raspberry Pi camera' : guide ? 'On-screen guide' : (id && answer.point?.label) || title,
        text, fullText: text !== answer.text ? answer.text : undefined,
        hasSource: !guide && (hasPoint || Boolean(sourceSelection)), hasDetails: true, canAsk: true,
        hasSelection: Boolean(selected), hasPreview: Boolean(selected), usedScreenText: answer.usedScreenText, source: answer.source,
        sourceLabel, guide, cameraStep: answer.cameraStep, followUps: answer.followUps,
      };
      if (guide && guidance?.id === id) {
        guidance.owner = window;
        guidance.present = index => draw(index);
      }
      cards.update(window, cardData);
      if (!fullscreenOn(display) && settings.autoPoint && (hasPoint || (sourceSelection?.box && !sourceSelection.related))) {
        await draw().catch(error => { if (guide) cards.notice(window, error.message); });
      }
    } catch (error) {
      const failure = cardFailure(initial, error);
      if (!selected && error.message === 'Cancelled.') failure.text = 'Stopped. Your question is ready to retry.';
      if (/^Could not reach\b/i.test(error.message || '')) {
        failure.text = 'Could not reach the configured model. Check Model settings and retry.';
      }
      cards.update(window, { ...failure, composing: true, draft, canRetry: false, retrying: true });
    } finally {
      request = undefined;
      dockQuestion = false;
      publishDock();
    }
  }
  const { closeVoice, ...voiceActions } = cardDictation(() => window);
  const window = await cards.open(display, region, selected ? initial : {
    kind: 'answer', title, text: 'Select an area to include part of your screen.', composing: true, hasDetails: true, dictate,
  }, {
    ...voiceActions, anchor,
    onSource: () => draw(),
    onPreview: () => view && { image: view.dataUrl, box: sourceSelection?.box },
    onStep: index => draw(index, true),
    onReselect: () => pickArea(draft),
    onAsk: explain,
    onSelect: pickArea,
    onStop: stop,
    onSetup: setupFromCard,
    onDetails: () => { cards.close(); showPanel(); },
    onClose: () => {
      stop();
      closeVoice(window);
      if (markerOwner === window) clearMarker();
      if (guidance?.owner === window) {
        delete guidance.present;
        delete guidance.owner;
        publishDock();
      }
    },
  });
  if (window && selected) await explain();
  else if (window && preset) await explain(preset);
}

async function takeCapture(displayId) {
  if (takingCapture) throw new Error('A capture is already in progress.');
  const display = allDisplays().find(item => String(item.id) === displayId);
  if (!display) throw new Error('This display was disconnected. Choose another display.');
  takingCapture = true;
  syncDock();
  clearMarker();
  const wasVisible = panel.isVisible();
  if (!automation) panel.hide();
  try {
    if (!automation) await delay(280);
    const snapshot = await screenImage(display);
    const image = 'data:image/jpeg;base64,' + snapshot.toJPEG(88).toString('base64');
    guidance = undefined;
    capture = {
      id: randomUUID(), image, frame: settings.trackDrawing ? tracking.imageFrame(snapshot) : null,
      displayId, bounds: display.bounds, rotation: display.rotation,
    };
    return { id: capture.id, image };
  } finally {
    takingCapture = false;
    if (wasVisible && panel && !panel.isDestroyed()) panel.show();
    syncDock();
  }
}

async function screenImage(display, limit = 1600) {
  if (automation) return automation.capture();
  const { width, height } = display.size;
  const scale = Math.min(limit > 1600 ? display.scaleFactor : 1, limit / Math.max(width, height));
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: Math.round(width * scale), height: Math.round(height * scale) },
  });
  const current = screen.getAllDisplays();
  const selected = current.find(item => item.id === display.id);
  if (!selected || JSON.stringify(selected.bounds) !== JSON.stringify(display.bounds) ||
      selected.rotation !== display.rotation || selected.scaleFactor !== display.scaleFactor) {
    throw new Error('The display changed. Choose a display and capture again.');
  }
  const image = screenSource(sources, display, current)?.thumbnail;
  if (!image || image.isEmpty()) throw new Error('Windows did not return an image for this display.');
  return image;
}

function trackMarker(window, attached, display, anchor) {
  let previous = anchor;
  async function tick() {
    if (marker !== window) return;
    if (takingCapture) {
      trackingTimer = setTimeout(tick, 400);
      return;
    }
    const current = allDisplays().find(item => item.id === display.id);
    if (!current || JSON.stringify(current.bounds) !== JSON.stringify(attached.bounds) || current.rotation !== attached.rotation) {
      clearMarker();
      return;
    }
    let point = null;
    try {
      const frame = tracking.imageFrame(await screenImage(current));
      const match = tracking.findAnchor(anchor, frame, previous);
      if (match) {
        previous = match;
        point = tracking.shiftedPoint(anchor, match);
      }
    } catch {
      // A transient capture failure hides the drawing until the target reappears.
    }
    if (marker !== window || window.isDestroyed()) return;
    if (point) {
      markerLanding = { displayId: display.id, x: point.x, y: point.y };
      cards.keepTargetVisible(markerOwner, current, point, true);
    }
    window.webContents.send('marker-position', point);
    trackingTimer = setTimeout(tick, 400);
  }
  trackingTimer = setTimeout(tick, 450);
}

async function showGuidance(id, index, owner) {
  const route = guidance;
  if (!route || route.id !== id || !Number.isInteger(index) || !route.points[index]) {
    throw new Error('This guidance has expired. Attach your current screen and ask again.');
  }
  const attached = capture?.id === id ? capture : null;
  const display = attached && allDisplays().find(item => String(item.id) === attached.displayId);
  if (!display || JSON.stringify(display.bounds) !== JSON.stringify(attached.bounds) || display.rotation !== attached.rotation) {
    throw new Error('Capture this display again to show a current location.');
  }
  if (fullscreenOn(display)) {
    throw new Error('The drawing is ready. Leave fullscreen to show it on the page.');
  }
  const point = { ...route.points[index], index, total: route.points.length };
  if (attached.region) {
    if (takingCapture) throw new Error('A capture is already in progress.');
    takingCapture = true;
    const previousMarker = marker;
    const restoreMarker = !automation && previousMarker?.isVisible();
    if (restoreMarker) previousMarker.hide();
    const panelWasVisible = !automation && panel.isVisible() && !panel.isMinimized();
    if (panelWasVisible) panel.hide();
    syncDock();
    try {
      if (!automation) await delay(155);
      const latest = await screenImage(display, 3200);
      if (fingerprint(cropRegion(latest, attached.region).toPNG()) !== attached.hash) {
        const anchor = attached.frame && tracking.makeAnchor(attached.frame, point);
        const match = anchor && tracking.findAnchor(anchor, tracking.imageFrame(latest));
        const moved = match && tracking.shiftedPoint(anchor, match);
        if (!moved) throw new Error('The selection changed. Select that area again to show a current drawing.');
        Object.assign(point, moved);
      }
    } catch (error) {
      if (previousMarker && marker === previousMarker) {
        if (guidance === route && markerLanding?.displayId === display.id && (!markerOwner || markerOwner === owner)) clearMarker();
        else if (restoreMarker) previousMarker.showInactive();
      }
      if (panelWasVisible) showPanel();
      throw error;
    } finally {
      takingCapture = false;
      syncDock();
    }
  }
  if (guidance !== route || capture !== attached || (owner && cards.window() !== owner)) {
    throw new Error('This guidance has expired. Select the current area again.');
  }
  if (fullscreenOn(display)) throw new Error('The drawing is ready. Leave fullscreen to show it on the page.');
  route.index = index;
  await showDrawing(display, point, attached, owner);
}

function flightOrigin(display) {
  if (markerLanding?.displayId === display.id) return { x: markerLanding.x, y: markerLanding.y };
  if (automation) return { x: .9, y: .9 };
  const { x, y, width, height } = display.bounds;
  if (dock?.isVisible()) {
    const dockPosition = dock.getBounds();
    const launch = dockExpanded ? { x: dockPosition.x + 26, y: dockPosition.y + 24 }
      : { x: dockPosition.x + dockStripCenter, y: dockPosition.y + dockPosition.height - 8 };
    if (screen.getDisplayNearestPoint(launch).id === display.id) {
      return { x: (launch.x - x) / width, y: (launch.y - y) / height };
    }
  }
  const mouse = screen.getCursorScreenPoint();
  if (screen.getDisplayNearestPoint(mouse).id !== display.id) return { x: .9, y: .9 };
  return { x: (mouse.x - x) / width, y: (mouse.y - y) / height };
}

async function showDrawing(display, point, attached, owner) {
  if (fullscreenOn(display)) return;
  const origin = flightOrigin(display);
  clearMarker();
  cards.keepTargetVisible(owner, display, point);
  markerLanding = { displayId: display.id, x: point.x, y: point.y };
  const window = new BrowserWindow({
    ...display.bounds, frame: false, transparent: true, show: false, movable: false,
    resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'marker-preload.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling },
  });
  marker = window;
  markerOwner = owner;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.setIgnoreMouseEvents(true);
  window.setAlwaysOnTop(true, 'screen-saver');
  if (!automation && !process.env.PIPDESK_ALLOW_CAPTURE) window.setContentProtection(true);
  try {
    await window.loadFile(path.join(__dirname, 'marker.html'), {
      query: { drawing: JSON.stringify({ point, origin, companion: settings.showCompanion }) },
    });
  } catch (error) {
    if (marker !== window) return;
    clearMarker();
    throw error;
  }
  if (marker !== window || window.isDestroyed()) return;
  if (automation) {
    automation.setVisible('marker', true);
    if (attached) automation.setVisible('panel', false);
    syncDock();
  } else if (attached && panel.isVisible()) {
    if (settings.floatingControls) panel.hide();
    else if (!panel.isMinimized()) panel.minimize();
  }
  if (!automation) window.showInactive();
  publishDock();
  const anchor = settings.trackDrawing && attached?.frame && tracking.makeAnchor(attached.frame, point);
  if (anchor) trackMarker(window, attached, display, anchor);
  markerTimer = setTimeout(clearMarker, anchor ? 45000 : 8000);
}

async function openTour() {
  if (tour && !tour.isDestroyed()) {
    if (!automation) tour.focus();
    tour.webContents.send('tour-show');
    return;
  }
  const window = new BrowserWindow({
    title: 'Pip’s desktop tour', width: 650, height: 445, show: false, resizable: false,
    ...(automation && { x: 30, y: 35 }),
    backgroundColor: '#1c1825', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'tour-preload.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling },
  });
  tour = window;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.on('closed', () => {
    automation?.setVisible('tour', false);
    if (markerOwner === window) clearMarker();
    if (tour === window) tour = undefined;
  });
  await window.loadFile(path.join(__dirname, 'tour.html'));
  if (window.isDestroyed()) return;
  if (automation) {
    automation.setVisible('tour', true);
    automation.setVisible('panel', false);
    syncDock();
  } else {
    window.show();
  }
  window.webContents.send('tour-show');
}

function registerTour() {
  const tourSteps = [
    { label: 'Open the checklist', hint: 'Click the marked button to reveal the next control.' },
    { label: 'Pin the checklist', hint: 'Click the marked button to finish this tour.' },
  ];
  ipcMain.on('tour-point', (event, index, position) => {
    if (!tour || event.sender !== tour.webContents || event.senderFrame !== event.sender.mainFrame) return;
    const window = tour;
    if (index === tourSteps.length) {
      if (markerOwner === window) clearMarker();
      return;
    }
    if (!Number.isInteger(index) || !tourSteps[index] || !position || ![position.x, position.y].every(value =>
      Number.isFinite(value) && value >= 0 && value <= 1)) return;
    const content = window.getContentBounds();
    const x = Math.round(content.x + content.width * position.x);
    const y = Math.round(content.y + content.height * position.y);
    const display = automation?.display || screen.getDisplayNearestPoint({ x, y });
    const bounds = display.bounds;
    const point = {
      ...tourSteps[index], index, total: tourSteps.length,
      x: (x - bounds.x) / bounds.width, y: (y - bounds.y) / bounds.height,
    };
    showDrawing(display, point, null, window).catch(() => {
      if (!window.isDestroyed()) window.webContents.send('tour-error');
    });
  });
}

function register(channel, work) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!panel || event.sender !== panel.webContents || event.senderFrame !== event.sender.mainFrame) {
      return { error: 'This request did not come from the main window.' };
    }
    try { return { value: await work(...args) }; }
    catch (error) { return { error: error.message || 'Something went wrong.' }; }
  });
}

async function runJob(kind, work) {
  if (jobs.has(kind)) throw new Error('A request is already running.');
  const controller = new AbortController();
  jobs.set(kind, controller);
  const updatesDock = kind === 'voice' || answerJobs.includes(kind);
  if (updatesDock) publishDock();
  try { return await work(controller.signal); }
  finally {
    jobs.delete(kind);
    if (updatesDock) publishDock();
  }
}

function showPanel() {
  if (readerSelection?.window()) return;
  if (automation) automation.setVisible('panel', true);
  else {
    if (panel.isMinimized()) panel.restore();
    panel.show();
    panel.focus();
  }
  syncDock();
  panel.webContents.send('focus-question');
}

function toggleDictation() {
  openQuickAsk(true).catch(noticeFromDock);
}

function transcribeAudio(bytes, onStart) {
  return runJob('voice', signal => {
    if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 4000000) {
      throw new Error('The recording was empty or too large.');
    }
    onStart?.(jobs.get('voice'));
    return provider.transcribe(settings, keys.voice, bytes, signal);
  });
}

app.on('second-instance', () => {
  if (!dockReady) revealAfterLaunch = true;
  else if (panel && !panel.isDestroyed()) showPanel();
});

if (primaryInstance) app.whenReady().then(async () => {
  await loadSettings();
  Menu.setApplicationMenu(null);
  panel = new BrowserWindow({
    title: 'Pipdesk', width: 1090, height: 790, minWidth: 620, minHeight: 600,
    backgroundColor: '#141416', autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling, offscreen: Boolean(automation) },
  });
  panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel.webContents.on('will-navigate', event => event.preventDefault());
  drawings = graphics({ automation, fullscreenOn, backgroundThrottling, onAsk: askFromGraphic });
  cards = desktopCards(automation, fullscreenOn, () => panel.webContents.send('stop-panel-speech'));
  readerSelection = screenSelection({
    automation,
    getDisplay: id => allDisplays().find(item => String(item.id) === String(id)),
    reading: () => takingCapture,
    snapshot: display => screenImage(display, 3200),
    recognize: (image, signal) => windowsText(image, signal, screenTextHelper),
    sourceFocus: () => automation ? automation.focusedSource : foregroundSource,
    suspend: keepCard => {
      takingCapture = true;
      if (keepCard) cards.hide();
      else cards.close();
      clearMarker();
      if (!automation) panel.hide();
      else automation.setVisible('panel', false);
      syncDock();
    },
    resume: returnToPanel => {
      takingCapture = false;
      if (!panel.isDestroyed() && returnToPanel) showPanel();
      else syncDock();
    },
  });
  const canUseMicrophone = (contents, permission, mediaTypes) =>
    (contents === panel?.webContents || cards.canRecord(contents)) &&
    permission === 'media' && mediaTypes.length > 0 && mediaTypes.every(type => type === 'audio');
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) =>
    canUseMicrophone(contents, permission, [details.mediaType]));
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(canUseMicrophone(contents, permission, details.mediaTypes || ['unknown'])));
  shortcutAvailable = Boolean(automation) || globalShortcut.register(shortcut, showPanel);
  voiceShortcutAvailable = Boolean(automation) || globalShortcut.register(voiceShortcut, toggleDictation);
  toolbarShortcutAvailable = Boolean(automation) || globalShortcut.register(toolbarShortcut, focusToolbar);
  const quickAsk = () => openQuickAsk().catch(noticeFromDock);
  quickAskShortcutAvailable = Boolean(automation) || globalShortcut.register(quickAskShortcut, quickAsk);
  const shortcutDisplay = () => automation?.display.id || screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id;
  const readHere = () => quickRead(shortcutDisplay()).catch(noticeFromDock);
  const explainHere = () => explainFromDock(shortcutDisplay()).catch(noticeFromDock);
  readShortcutAvailable = Boolean(automation) || globalShortcut.register(readShortcut, readHere);
  explainShortcutAvailable = Boolean(automation) || globalShortcut.register(explainShortcut, explainHere);
  register('settings-get', publicSettings);
  register('paper-open-pdf', (name, bytes) => runJob('paper-import', async () => {
    const parsed = await parsePdf(bytes);
    return setPaper(indexPaper(parsed.pages, { ...parsed, name: String(name || 'Paper.pdf').slice(0, 200) }));
  }));
  register('paper-open-text', (title, value) => {
    if (typeof value !== 'string' || value.length > 250000 || !value.trim()) {
      throw new Error('Paste up to 250,000 characters of paper text.');
    }
    return setPaper(indexPaper([{ number: null, text: value }], {
      title: typeof title === 'string' ? title.slice(0, 200) : '',
    }));
  });
  register('paper-excerpt', getScreenExcerpt);
  register('paper-screen', displayId => runJob('paper-import', () => readScreenPaper(displayId)));
  register('paper-highlight', highlightScreenExcerpt);
  register('visual-guide-source', () => {
    if (!automation) return shell.openExternal('https://www.raspberrypi.com/documentation/accessories/camera-software.html#install-a-raspberry-pi-camera');
  });
  register('paper-ask', input => runJob('paper-ask', signal => paperQuestion(input, signal)));
  register('copy-answer', text => {
    if (typeof text !== 'string' || text.length > 12000) throw new Error('Could not copy the answer.');
    if (automation) automation.copy(text);
    else clipboard.writeText(text);
  });
  register('check-chat', input => runJob('chat-check', signal => provider.checkChat(input, settings, keys.chat, signal)));
  register('tour', openTour);
  registerTour();
  register('settings-save', input => runJob('settings', () => saveSettings(input)));
  register('memory-get', memoryRead);
  register('memory-save', update => runJob('memory', () => memorySave(update)));
  register('memory-clear', () => runJob('memory', () => {
    if (automation) throw new Error('Memory is unavailable while the test harness is running.');
    return saveMemory(memoryDir(), {});
  }));
  register('model-settings-closed', () => {
    if (!cardBehindSettings) return;
    const window = cardBehindSettings;
    cardBehindSettings = undefined;
    if (cards.window() !== window) return;
    if (automation) automation.setVisible('panel', false);
    else panel.hide();
    cards.reveal(true);
    syncDock();
  });
  register('tasks-state', taskState);
  register('tasks-refresh', refreshSuggestions);
  register('tasks-dismiss', number => {
    if (githubIssues.some(issue => issue.number === number)) dismissedIssues.add(number);
    publishTasks();
  });
  register('github-review', input => {
    if (!settings.githubRepo || !keys.github) throw new Error('Connect a GitHub repository in Settings.');
    githubDraft = { ...github.prepare(input, settings.githubRepo), id: randomUUID() };
    return githubDraft;
  });
  register('github-submit', id => runJob('github-write', async signal => {
    const draft = githubDraft;
    if (!draft || draft.id !== id) throw new Error('Review this draft again before sending.');
    githubDraft = undefined;
    const result = await github.execute(draft, keys.github, signal);
    if (draft.repo === settings.githubRepo && draft.kind === 'comment') {
      dismissedIssues.add(result.number);
      publishTasks();
    }
    return result;
  }));
  register('displays', displays);
  register('capture', takeCapture);
  register('clear-capture', () => { capture = undefined; guidance = undefined; clearMarker(); });
  register('float', floatPanel);
  register('marker', (id, index = 0) => showGuidance(id, index));
  register('desktop-activity', value => {
    if (!['idle', 'listening', 'thinking'].includes(value)) return;
    desktopState = value;
    publishDock();
  });
  register('ask', (question, context, captureId) => runJob('chat', signal => askScreen(question, context, captureId, signal, text => {
    if (!signal.aborted && !panel.isDestroyed()) panel.webContents.send('chat-progress', text);
  })));
  register('transcribe', bytes => transcribeAudio(bytes));
  register('cancel', kind => jobs.get(kind)?.abort());
  register('stop-card-speech', () => cards.stopSpeech());
  register('reset-dock-position', resetDockPosition);
  if (settings.startCompact && automation) automation.setVisible('panel', false);
  if (!settings.startCompact && !automation) panel.once('ready-to-show', () => panel.show());
  for (const event of ['focus', 'blur', 'minimize', 'restore', 'show', 'hide']) panel.on(event, syncDock);
  panel.on('closed', () => {
    readerSelection.close();
    cards.close();
    drawings.clear();
    stopFullscreenWatch?.();
    for (const job of jobs.values()) job.abort();
    currentRefresh?.controller.abort();
    clearInterval(suggestionTimer);
    if (dock && !dock.isDestroyed()) dock.destroy();
    if (tour && !tour.isDestroyed()) tour.destroy();
    clearMarker();
    app.quit();
  });
  await panel.loadFile(path.join(__dirname, 'index.html'));
  await createDock();
  if (revealAfterLaunch) showPanel();
  scheduleSuggestions();
  automation?.start(() => ({ panel, dock, marker, tour, graphic: drawings.window(), card: cards.window(), selection: readerSelection.window() }),
    { panel: showPanel, toolbar: focusToolbar, ask: quickAsk, dictate: toggleDictation, read: readHere, explain: explainHere },
    syncFullscreen,
    async (x, y) => {
      dock.setPosition(x, y);
      await rememberDockPosition();
      return dockPlacement.loadDockPlacement(dockPlacementPath());
    });
}).catch(error => { console.error(error); app.exit(1); });

app.on('will-quit', () => { if (!automation) globalShortcut.unregisterAll(); });
app.on('before-quit', event => {
  if (!dockPlacementWrite) return;
  event.preventDefault();
  void dockPlacementWrite.catch(() => {}).finally(() => app.quit());
});
