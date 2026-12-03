const { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, Menu, safeStorage, screen, session } = require('electron');
const { readFile, writeFile, rename } = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const provider = require('./provider.cjs');
const tracking = require('./tracking.cjs');
const github = require('./github.cjs');

const shortcut = 'CommandOrControl+Alt+P';
const voiceShortcut = 'CommandOrControl+Alt+D';
let panel;
let dock;
let tour;
let dockReady = false;
let marker;
let markerTimer;
let trackingTimer;
let markerLanding;
let markerOwner;
let guidance;
let desktopState = 'idle';
let shortcutAvailable;
let voiceShortcutAvailable;
let capture;
let takingCapture = false;
let settings = { ...provider.defaults };
let keys = { chat: '', voice: '', github: '' };
const jobs = new Map();
const dismissedIssues = new Set();
let githubIssues = [];
let githubError = '';
let githubDraft;
let suggestionTimer;
let currentRefresh;

function configPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

async function loadSettings() {
  try {
    const saved = JSON.parse(await readFile(configPath(), 'utf8'));
    settings = provider.settingsFrom(saved.settings);
    for (const kind of Object.keys(keys)) {
      if (saved.keys?.[kind]) {
        try { keys[kind] = await safeStorage.decryptStringAsync(Buffer.from(saved.keys[kind], 'base64')); }
        catch { keys[kind] = ''; }
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Open Pointer could not read saved settings.');
  }
}

function publicSettings() {
  return {
    ...settings, shortcutAvailable, voiceShortcutAvailable,
    hasChatKey: Boolean(keys.chat), hasVoiceKey: Boolean(keys.voice), hasGithubKey: Boolean(keys.github),
  };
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

function displays() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((item, index) => ({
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
  markerOwner = undefined;
  publishDock();
}

function publishDock() {
  if (!dockReady || dock.isDestroyed()) return;
  dock.webContents.send('dock-state', {
    hasLocation: Boolean(guidance),
    markerVisible: Boolean(marker?.isVisible()),
    nextStep: Boolean(guidance && guidance.index + 1 < guidance.points.length),
    companion: settings.showCompanion,
    activity: desktopState,
    taskCount: taskState().items.length,
  });
}

function syncDock() {
  if (!dockReady || dock.isDestroyed() || panel.isDestroyed()) return;
  const inBackground = panel.isMinimized() || !panel.isVisible() || !panel.isFocused();
  if (settings.floatingControls && !takingCapture && inBackground) {
    publishDock();
    if (!dock.isVisible()) dock.showInactive();
  } else if (dock.isVisible()) {
    dock.hide();
  }
}

async function createDock() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = 414;
  const height = 56;
  dock = new BrowserWindow({
    title: 'Open Pointer controls', width, height, x: area.x + area.width - width - 18,
    y: area.y + area.height - height - 18, frame: false, transparent: true, show: false,
    alwaysOnTop: true, skipTaskbar: true, resizable: false, maximizable: false,
    minimizable: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'dock-preload.cjs'), sandbox: true, contextIsolation: true },
  });
  dock.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  dock.setContentProtection(true);
  dock.webContents.on('will-navigate', event => event.preventDefault());
  ipcMain.on('dock-action', (event, action) => {
    if (event.sender !== dock.webContents || event.senderFrame !== event.sender.mainFrame) return;
    if (action === 'point') {
      if (marker) {
        clearMarker();
      } else if (guidance) {
        showGuidance(guidance.id, guidance.index).catch(error => {
          guidance = undefined;
          publishDock();
          showPanel();
          panel.webContents.send('desktop-notice', error.message);
        });
      }
    } else if (action === 'next' && guidance && guidance.index + 1 < guidance.points.length) {
      showGuidance(guidance.id, guidance.index + 1).catch(error => {
        showPanel();
        panel.webContents.send('desktop-notice', error.message);
      });
    } else if (['ask', 'capture', 'dictate', 'tasks'].includes(action)) {
      showPanel();
      if (action === 'capture') panel.webContents.send('attach-screen');
      if (action === 'dictate') panel.webContents.send('toggle-dictation');
      if (action === 'tasks') panel.webContents.send('open-tasks');
    }
  });
  await dock.loadFile(path.join(__dirname, 'dock.html'));
  dockReady = true;
  syncDock();
}

async function takeCapture(displayId) {
  if (takingCapture) throw new Error('A capture is already in progress.');
  const display = screen.getAllDisplays().find(item => String(item.id) === displayId);
  if (!display) throw new Error('This display was disconnected. Choose another display.');
  takingCapture = true;
  syncDock();
  clearMarker();
  const wasVisible = panel.isVisible();
  panel.hide();
  try {
    await delay(280);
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

async function screenImage(display) {
  const { width, height } = display.size;
  const scale = Math.min(1, 1600 / Math.max(width, height));
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: Math.round(width * scale), height: Math.round(height * scale) },
  });
  const image = sources.find(item => item.display_id === String(display.id))?.thumbnail;
  if (!image || image.isEmpty()) throw new Error('Windows did not return an image for this display.');
  return image;
}

function trackMarker(window, attached, display, anchor) {
  let previous = anchor;
  async function tick() {
    if (marker !== window) return;
    const current = screen.getAllDisplays().find(item => item.id === display.id);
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
    if (point) markerLanding = { displayId: display.id, x: point.x, y: point.y };
    window.webContents.send('marker-position', point);
    trackingTimer = setTimeout(tick, 400);
  }
  trackingTimer = setTimeout(tick, 450);
}

async function showGuidance(id, index) {
  if (!guidance || guidance.id !== id || !Number.isInteger(index) || !guidance.points[index]) {
    throw new Error('This guidance has expired. Attach your current screen and ask again.');
  }
  const attached = capture?.id === id ? capture : null;
  const display = attached && screen.getAllDisplays().find(item => String(item.id) === attached.displayId);
  if (!display || JSON.stringify(display.bounds) !== JSON.stringify(attached.bounds) || display.rotation !== attached.rotation) {
    throw new Error('Capture this display again to show a current location.');
  }
  const point = { ...guidance.points[index], index, total: guidance.points.length };
  guidance.index = index;
  await showDrawing(display, point, attached);
}

function flightOrigin(display) {
  if (markerLanding?.displayId === display.id) return { x: markerLanding.x, y: markerLanding.y };
  const { x, y, width, height } = display.bounds;
  if (dock?.isVisible()) {
    const dockPosition = dock.getBounds();
    const launch = { x: dockPosition.x + 26, y: dockPosition.y + 27 };
    if (screen.getDisplayNearestPoint(launch).id === display.id) {
      return { x: (launch.x - x) / width, y: (launch.y - y) / height };
    }
  }
  const mouse = screen.getCursorScreenPoint();
  if (screen.getDisplayNearestPoint(mouse).id !== display.id) return { x: .9, y: .9 };
  return { x: (mouse.x - x) / width, y: (mouse.y - y) / height };
}

async function showDrawing(display, point, attached, owner) {
  const origin = flightOrigin(display);
  clearMarker();
  markerLanding = { displayId: display.id, x: point.x, y: point.y };
  const window = new BrowserWindow({
    ...display.bounds, frame: false, transparent: true, show: false, movable: false,
    resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'marker-preload.cjs'), sandbox: true, contextIsolation: true },
  });
  marker = window;
  markerOwner = owner;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.setIgnoreMouseEvents(true);
  window.setAlwaysOnTop(true, 'screen-saver');
  window.setContentProtection(true);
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
  if (attached && panel.isVisible()) {
    if (settings.floatingControls) panel.hide();
    else if (!panel.isMinimized()) panel.minimize();
  }
  window.showInactive();
  publishDock();
  const anchor = settings.trackDrawing && attached?.frame && tracking.makeAnchor(attached.frame, point);
  if (anchor) trackMarker(window, attached, display, anchor);
  markerTimer = setTimeout(clearMarker, anchor ? 45000 : 8000);
}

async function openTour() {
  if (tour && !tour.isDestroyed()) {
    tour.focus();
    tour.webContents.send('tour-show');
    return;
  }
  const window = new BrowserWindow({
    title: 'Pip’s desktop tour', width: 650, height: 445, show: false, resizable: false,
    backgroundColor: '#1c1825', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'tour-preload.cjs'), sandbox: true, contextIsolation: true },
  });
  tour = window;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.on('closed', () => {
    if (markerOwner === window) clearMarker();
    if (tour === window) tour = undefined;
  });
  await window.loadFile(path.join(__dirname, 'tour.html'));
  if (window.isDestroyed()) return;
  window.show();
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
    const display = screen.getDisplayNearestPoint({ x, y });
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
  try { return await work(controller.signal); }
  finally { jobs.delete(kind); }
}

function showPanel() {
  if (panel.isMinimized()) panel.restore();
  panel.show();
  panel.focus();
  syncDock();
  panel.webContents.send('focus-question');
}

app.whenReady().then(async () => {
  await loadSettings();
  Menu.setApplicationMenu(null);
  panel = new BrowserWindow({
    title: 'Open Pointer', width: 1090, height: 790, minWidth: 620, minHeight: 600,
    backgroundColor: '#141416', autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true },
  });
  panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel.webContents.on('will-navigate', event => event.preventDefault());
  const canUseMicrophone = (contents, permission, mediaTypes) =>
    contents === panel?.webContents && permission === 'media' && mediaTypes.every(type => type === 'audio');
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) =>
    canUseMicrophone(contents, permission, [details.mediaType]));
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(canUseMicrophone(contents, permission, details.mediaTypes || ['unknown'])));
  shortcutAvailable = globalShortcut.register(shortcut, showPanel);
  voiceShortcutAvailable = globalShortcut.register(voiceShortcut, () => {
    showPanel();
    panel.webContents.send('toggle-dictation');
  });
  register('settings-get', publicSettings);
  register('tour', openTour);
  registerTour();
  register('settings-save', input => runJob('settings', () => saveSettings(input)));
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
  register('float', () => {
    if (settings.floatingControls) panel.minimize();
  });
  register('marker', (id, index = 0) => showGuidance(id, index));
  register('desktop-activity', value => {
    if (!['idle', 'listening', 'thinking'].includes(value)) return;
    desktopState = value;
    publishDock();
  });
  register('ask', (question, context, captureId) => runJob('chat', async signal => {
    if (typeof question !== 'string' || !question.trim() || question.length > 6000) throw new Error('Enter a question up to 6,000 characters.');
    if (captureId && capture?.id !== captureId) throw new Error('The capture expired. Capture your display again.');
    const turns = Array.isArray(context) ? context.slice(-10).filter(turn =>
      ['user', 'assistant'].includes(turn?.role) && typeof turn.content === 'string'
    ).map(turn => ({ role: turn.role, content: turn.content.slice(0, 12000) })) : [];
    const answer = await provider.ask(settings, keys.chat, question.trim(), turns, captureId ? capture.image : null, signal);
    if (captureId && captureId === capture?.id && answer.point) {
      guidance = { id: captureId, points: answer.steps || [answer.point], index: 0 };
      publishDock();
    }
    return answer;
  }));
  register('transcribe', bytes => runJob('voice', signal => {
    if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 4000000) {
      throw new Error('The recording was empty or too large.');
    }
    return provider.transcribe(settings, keys.voice, bytes, signal);
  }));
  register('cancel', kind => jobs.get(kind)?.abort());
  panel.once('ready-to-show', () => panel.show());
  for (const event of ['focus', 'blur', 'minimize', 'restore', 'show', 'hide']) panel.on(event, syncDock);
  panel.on('closed', () => {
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
  scheduleSuggestions();
}).catch(error => { console.error(error); app.exit(1); });

app.on('will-quit', () => globalShortcut.unregisterAll());
