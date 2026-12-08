const { BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');

const clamp = (point, min, max) => Math.round(Math.max(min, Math.min(max, point)));
const acceptsQuestion = data => data.composing || data.canAsk;

function overlapArea(first, second) {
  return Math.max(0, Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x)) *
    Math.max(0, Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y));
}

function cardBounds(display, region, camera, anchor) {
  const work = display.workArea;
  const bounds = display.bounds;
  const width = Math.min(camera ? 780 : 410, work.width);
  const height = Math.min(camera ? 555 : 266, work.height);
  if (anchor) return {
    x: clamp(anchor.x + 16, work.x, work.x + work.width - width),
    y: clamp(anchor.y + 16, work.y, work.y + work.height - height),
    width, height,
  };
  const left = bounds.x + region.x * bounds.width;
  const top = bounds.y + region.y * bounds.height;
  const right = left + region.width * bounds.width;
  const bottom = top + region.height * bounds.height;
  const candidates = [[right + 14, top], [left - width - 14, top],
    [left, bottom + 14], [left, top - height - 14]].map(([x, y]) => ({
    x: clamp(x, work.x, work.x + work.width - width),
    y: clamp(y, work.y, work.y + work.height - height),
  }));
  const selected = { x: left, y: top, width: right - left, height: bottom - top };
  candidates.sort((a, b) => overlapArea({ ...a, width, height }, selected) - overlapArea({ ...b, width, height }, selected));
  return { ...candidates[0], width, height };
}

function clearTargetBounds(display, current, point) {
  const { workArea: work, bounds } = display;
  const x = bounds.x + point.x * bounds.width;
  const y = bounds.y + point.y * bounds.height;
  const padding = point.shape === 'highlight' ? 44 : 28;
  const area = ['frame', 'underline'].includes(point.shape) ? point.labelBox || point.box : point.box || point.labelBox;
  const margin = area === point.labelBox ? 22 : 8;
  const left = area ? Math.min(x - padding, bounds.x + area.x * bounds.width - margin) : x - padding;
  const top = area ? Math.min(y - padding, bounds.y + area.y * bounds.height - margin) : y - padding;
  const right = area ? Math.max(x + padding, bounds.x + (area.x + area.width) * bounds.width + margin) : x + padding;
  const bottom = area ? Math.max(y + padding, bounds.y + (area.y + area.height) * bounds.height + margin) : y + padding;
  const occupied = { x: left, y: top, width: right - left, height: bottom - top };
  const initial = overlapArea(current, occupied);
  if (!initial) return current;
  const { width, height } = current;
  const candidates = [[right + 6, current.y], [left - width - 6, current.y],
    [current.x, bottom + 6], [current.x, top - height - 6]].map(([nextX, nextY]) => ({
    x: clamp(nextX, work.x, work.x + work.width - width),
    y: clamp(nextY, work.y, work.y + work.height - height),
    width, height,
  }));
  const distance = candidate => Math.abs(candidate.x - current.x) + Math.abs(candidate.y - current.y);
  candidates.sort((a, b) => overlapArea(a, occupied) - overlapArea(b, occupied) || distance(a) - distance(b));
  return overlapArea(candidates[0], occupied) < initial ? candidates[0] : current;
}

function desktopCards(automation, fullscreenOn, stopPanelSpeech) {
  let current;
  function stopSpeech(window = current?.window) {
    if (window && !window.isDestroyed()) window.webContents.send('desktop-card-stop-speech');
  }
  function sendData(session) {
    session.window.webContents.send('desktop-card-data', { ...session.data, muted: Boolean(automation) });
  }
  function syncVisibility(focus = false) {
    const session = current;
    if (!session?.ready || session.window.isDestroyed()) return;
    const { window } = session;
    const fullscreen = fullscreenOn(session.display);
    if (session.fullscreen !== fullscreen) {
      session.fullscreen = fullscreen;
      window.webContents.send('desktop-card-fullscreen', fullscreen);
    }
    const visible = session.wantsVisible && !fullscreen;
    if (automation) automation.setVisible('card', visible);
    else if (!visible) window.hide();
    else if (focus) {
      window.show();
      window.focus();
      window.setAlwaysOnTop(true, 'screen-saver');
    } else if (!window.isVisible()) {
      window.showInactive();
      window.setAlwaysOnTop(true, 'screen-saver');
    }
  }
  function avoid(bounds, target) {
    return target ? clearTargetBounds(target.display, bounds, target.point) : bounds;
  }
  function resizeHeight(session, height) {
    const bounds = session.window.getBounds();
    const work = session.display.workArea;
    const y = Math.max(work.y, Math.min(bounds.y, work.y + work.height - height));
    session.window.setBounds(avoid({ ...bounds, y, height }, session.target));
  }
  function restoreAnswerHeight(session) {
    if (!session.answerHeight) return;
    resizeHeight(session, session.answerHeight);
    session.answerHeight = undefined;
  }
  function restorePreview(session) {
    if (!session.previewBounds) return;
    const bounds = session.previewBounds;
    session.previewBounds = undefined;
    if (!session.window.isDestroyed()) session.window.setBounds(avoid(bounds, session.target));
  }
  function close() {
    const session = current;
    current = undefined;
    if (!session) return;
    automation?.setVisible('card', false);
    if (!session.window.isDestroyed()) {
      stopSpeech(session.window);
      session.window.hide();
      setTimeout(() => {
        if (!session.window.isDestroyed()) session.window.destroy();
      }, 120).unref();
    }
  }
  ipcMain.handle('desktop-card-action', async (event, action, value) => {
    const session = current;
    if (!session || event.sender !== session.window.webContents || event.senderFrame !== session.window.webContents.mainFrame) return;
    if (action === 'close') close();
    if (action === 'speech-start') stopPanelSpeech();
    if (action === 'source') await session.onSource?.();
    if (action === 'reading-guide' && session.data.hasReadingGuide) session.onReadingGuide?.();
    if (action === 'evidence' && Number.isInteger(value) && session.data.sourceChoices?.[value]) session.onEvidence?.(value);
    if (action === 'open-preview' && session.data.hasPreview) {
      const preview = session.onPreview?.();
      if (!preview?.image?.startsWith('data:image/png;base64,')) throw new Error('The saved selection is unavailable.');
      session.previewBounds ||= session.window.getBounds();
      session.window.setBounds(cardBounds(session.display, session.region, true));
      return preview;
    }
    if (action === 'close-preview') restorePreview(session);
    if (action === 'answer-expanded' && session.data.fullText && !session.previewBounds) {
      if (value === true) session.answerHeight ||= session.window.getBounds().height;
      if (value === false) restoreAnswerHeight(session);
    }
    if (action === 'step' && Number.isInteger(value) && session.data.guide?.steps[value]) await session.onStep?.(value);
    if (action === 'reselect' && session.data.guide) await session.onReselect?.();
    if (action === 'paper') await session.onPaper?.();
    if (action === 'brief' && session.data.hasBrief && !session.data.working) await session.onBrief?.();
    if (action === 'more-views' && session.data.hasMore && !session.data.working) await session.onMore?.();
    if (action === 'details') await session.onDetails?.();
    if (action === 'retry' && session.data.canRetry) await session.onRetry?.();
    if (action === 'stop' && session.data.working) session.onStop?.();
    if (acceptsQuestion(session.data)) {
      if (action === 'voice-config') {
        stopPanelSpeech();
        return session.onVoiceConfig?.();
      }
      if (action === 'transcribe') return session.onTranscribe?.(value);
      if (action === 'voice-state') session.onVoiceState?.(value);
      if (action === 'cancel-voice') session.onCancelVoice?.();
    }
    if (action === 'fit' && !session.previewBounds &&
        (session.data.source?.text || session.data.guide || acceptsQuestion(session.data)) && Number.isFinite(value)) {
      const work = session.display.workArea;
      const height = Math.min(440, work.height, Math.ceil(value));
      if (session.window.getBounds().height < height) resizeHeight(session, height);
    }
    if (action === 'setup' && session.data.needsSetup) session.onSetup?.();
    if (action === 'select' && session.data.composing && !session.data.hasSelection && typeof value === 'string' && value.length <= 500) {
      await session.onSelect?.(value.trim());
    }
    if (action === 'ask' && acceptsQuestion(session.data) && typeof value === 'string' && value.trim() && value.length <= 500) {
      await session.onAsk?.(value.trim());
    }
    if (action === 'camera-source' && session.data.kind === 'camera' && !automation) {
      await shell.openExternal('https://www.raspberrypi.com/documentation/accessories/camera-software.html#install-a-raspberry-pi-camera');
    }
  });
  return {
    close,
    stopSpeech,
    window: () => current?.window,
    canRecord: contents => Boolean(current && acceptsQuestion(current.data) &&
      !fullscreenOn(current.display) && current.window.webContents === contents),
    notice: (window, message) => {
      if (current?.window === window && !window.isDestroyed()) window.webContents.send('desktop-card-notice', message);
    },
    syncFullscreen: () => syncVisibility(),
    keepTargetVisible: (window, display, point, tracking = false) => {
      if (!window || current?.window !== window || window.isDestroyed()) return;
      current.target = { display, point };
      if (current.previewBounds || (tracking && window.isFocused())) return;
      const bounds = window.getBounds();
      const clear = avoid(bounds, current.target);
      if (clear !== bounds) window.setPosition(clear.x, clear.y);
    },
    forgetTarget: window => {
      if (current && current.window === window) current.target = undefined;
    },
    hide: () => {
      if (!current) return;
      current.wantsVisible = false;
      syncVisibility();
    },
    focusComposer: dictate => {
      if (!current || current.window.isDestroyed() ||
          !(current.data.composing || (dictate && current.data.canAsk))) return false;
      if (fullscreenOn(current.display)) return true;
      current.wantsVisible = true;
      syncVisibility(true);
      if (dictate) current.window.webContents.send('desktop-card-dictate');
      return true;
    },
    reveal: (focus = false) => {
      if (!current) return;
      current.wantsVisible = true;
      syncVisibility(focus);
    },
    async open(display, region, data, actions = {}) {
      close();
      const window = new BrowserWindow({
        ...cardBounds(display, region, data.kind === 'camera', actions.anchor),
        title: 'Pipdesk desktop explanation', frame: false, show: false,
        skipTaskbar: true, minimizable: false, maximizable: false, resizable: false,
        backgroundColor: '#1b1d21', hasShadow: true,
        webPreferences: {
          preload: path.join(__dirname, 'desktop-card-preload.cjs'), sandbox: true, contextIsolation: true,
          offscreen: Boolean(automation), backgroundThrottling: false,
        },
      });
      const session = { ...actions, display, region, window, data, wantsVisible: true, ready: false };
      current = session;
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', event => event.preventDefault());
      window.webContents.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown' && input.key === 'Escape' && !session.previewBounds) {
          event.preventDefault();
          close();
        }
      });
      window.on('closed', () => {
        if (current === session) current = undefined;
        if (!current) automation?.setVisible('card', false);
        actions.onClose?.(window);
      });
      try { await window.loadFile(path.join(__dirname, 'desktop-card.html')); }
      catch (error) { if (current === session) close(); throw error; }
      if (current !== session || window.isDestroyed()) return;
      session.ready = true;
      syncVisibility(Boolean(data.composing));
      sendData(session);
      return window;
    },
    update(window, data) {
      if (!current || current.window !== window || window.isDestroyed()) return false;
      if (data.fullText !== current.data.fullText && !current.previewBounds) restoreAnswerHeight(current);
      if (!current.previewBounds && current.region && data.kind === 'camera' && !current.beforeCamera) {
        current.beforeCamera = window.getBounds();
        window.setBounds(avoid(cardBounds(current.display, current.region, true), current.target));
      } else if (!current.previewBounds && data.kind !== 'camera' && !data.working && current.beforeCamera) {
        window.setBounds(avoid(current.beforeCamera, current.target));
        current.beforeCamera = undefined;
      }
      current.data = data;
      sendData(current);
      return true;
    },
  };
}

module.exports = { cardBounds, clearTargetBounds, desktopCards };
