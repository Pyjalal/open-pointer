const { BrowserWindow, ipcMain } = require('electron');
const { setTimeout: delay } = require('node:timers/promises');
const path = require('node:path');
const { regionLimit, cropRegion, fingerprint, readLines, readingOrder, ocrImage, appendView, sharedReadingLine } = require('./screen-reader.cjs');

function screenSelection({ automation, getDisplay, reading, snapshot, recognize, suspend, resume, sourceFocus }) {
  let active;

  function dispose(state, error, result) {
    if (active !== state) return;
    active = undefined;
    clearTimeout(state.follow?.timer);
    state.follow = undefined;
    state.controller.abort();
    const window = state.window;
    if (window && !window.isDestroyed()) {
      window.hide();
      setTimeout(() => {
        if (!window.isDestroyed()) window.destroy();
      }, 120).unref();
    }
    automation?.setVisible('selection', false);
    resume(state.returnToPanel);
    if (error) state.reject(error);
    else state.resolve(result ?? null);
  }

  async function openWindow(state, toolbar) {
    const area = state.display.workArea;
    const width = Math.min(348, area.width);
    const height = state.mode === 'explain' ? 162 : 172;
    const useLeft = state.region && state.region.x > 1 - state.region.x - state.region.width;
    const useTop = state.region && state.region.y > 1 - state.region.y - state.region.height;
    const bounds = toolbar ? {
      x: useLeft ? area.x : area.x + area.width - width,
      y: useTop ? area.y : area.y + area.height - height,
      width, height,
    } : state.display.bounds;
    const window = new BrowserWindow({
      ...bounds, title: 'Pipdesk screen reader', show: false, frame: false, transparent: !toolbar,
      backgroundColor: toolbar ? '#202027' : '#00000000',
      alwaysOnTop: true, skipTaskbar: true, resizable: false, movable: toolbar, hasShadow: toolbar,
      webPreferences: {
        preload: path.join(__dirname, 'screen-select-preload.cjs'), sandbox: true,
        contextIsolation: true, offscreen: Boolean(automation), backgroundThrottling: !automation,
      },
    });
    state.window = window;
    window.setAlwaysOnTop(true, 'screen-saver');
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        dispose(state);
      }
    });
    window.on('closed', () => {
      if (state.window === window) dispose(state);
    });
    await window.loadFile(path.join(__dirname, 'screen-select.html'), { query: { toolbar: String(toolbar), mode: state.mode } });
    if (active !== state) return;
    if (automation) automation.setVisible('selection', true);
    else if (!toolbar) {
      window.show();
      window.focus();
    }
  }

  function status(state, message) {
    if (active === state && !state.window.isDestroyed()) {
      state.window.webContents.send('reader-selection-state', {
        busy: state.busy, count: state.views.length, full: state.views.length >= regionLimit,
        following: Boolean(state.follow), canFollow: process.platform === 'win32', message,
      });
    }
  }

  function stopFollowing(state) {
    clearTimeout(state.follow?.timer);
    state.follow = undefined;
  }

  function readingStatus(state) {
    const count = state.views.length;
    const countText = count === 1 ? '1 view captured.' : count + ' views captured.';
    if (count >= regionLimit) return countText + ' Capture limit reached.';
    return countText + (state.follow ? ' Pause briefly after each scroll.' : ' Scroll, then capture the next view.');
  }

  async function captureFrame(state) {
    const display = getDisplay(state.display.id);
    if (!display || JSON.stringify(display.bounds) !== JSON.stringify(state.display.bounds) ||
        display.rotation !== state.display.rotation || display.scaleFactor !== state.display.scaleFactor) {
      throw Object.assign(new Error('The display changed. Select the area again.'), { code: 'DISPLAY_CHANGED' });
    }
    const screen = await snapshot(display);
    const image = cropRegion(screen, state.region);
    const png = image.toPNG();
    return { screen, image, png, hash: fingerprint(png) };
  }

  function toolbarOverlaps(state) {
    if (automation) return false;
    const { x, y, width, height } = state.display.bounds;
    const region = state.region;
    const toolbar = state.window.getBounds();
    const left = x + width * region.x;
    const top = y + height * region.y;
    return toolbar.x < left + width * region.width && toolbar.x + toolbar.width > left &&
      toolbar.y < top + height * region.height && toolbar.y + toolbar.height > top;
  }

  async function followScroll(state, follow) {
    try {
      if (active !== state || state.follow !== follow || state.busy) return;
      const focus = sourceFocus();
      if (focus === 'self') return;
      if (follow.source && focus !== follow.source) {
        stopFollowing(state);
        status(state, 'Capture paused because the source window changed.');
        return;
      }
      if (!focus) return;
      if (toolbarOverlaps(state)) {
        stopFollowing(state);
        status(state, 'Move the reader controls away from the selection, then turn on capture again.');
        return;
      }
      const frame = await captureFrame(state);
      if (active !== state || state.follow !== follow || state.busy || sourceFocus() !== focus) return;
      if (state.views.some(view => view.hash === frame.hash)) {
        follow.source ||= focus;
        follow.previous = undefined;
        return;
      }
      const stable = frame.hash === follow.previous;
      follow.previous = frame.hash;
      if (stable && frame.hash !== follow.attempted) {
        follow.attempted = frame.hash;
        await captureView(state, frame, follow, focus);
      }
    } catch (error) {
      if (active === state && state.follow === follow) {
        stopFollowing(state);
        status(state, error.message || 'Automatic capture stopped.');
      }
    } finally {
      if (active === state && state.follow === follow) {
        follow.timer = setTimeout(() => { void followScroll(state, follow); }, 450);
      }
    }
  }

  async function captureView(state, frame, follow, focus) {
    if (state.busy || state.views.length >= regionLimit) return;
    state.busy = true;
    if (!state.question) status(state, 'Reading the selected area locally…');
    let details;
    try {
      if (!frame && !automation) {
        state.window.hide();
        await delay(190, undefined, { signal: state.controller.signal });
      }
      const { screen, image, png, hash } = frame || await captureFrame(state);
      if (state.views.some(view => view.hash === hash)) {
        details = 'This view is already captured. Scroll before adding another.';
      } else {
        if (active !== state) return;
        if (!automation && state.mode !== 'quick' && !state.question) state.window.showInactive();
        const enlarged = ocrImage(image);
        const prefix = 'data:image/png;base64,';
        const dataUrl = prefix + png.toString('base64');
        const ocrData = enlarged === image ? dataUrl : prefix + enlarged.toPNG().toString('base64');
        const ocr = await recognize(ocrData, state.controller.signal);
        const lines = readingOrder(readLines(ocr, true));
        if (active !== state) return;
        if (follow) {
          if (state.follow !== follow) return;
          if (sourceFocus() !== focus || !sharedReadingLine(state.views.at(-1).lines, lines)) {
            stopFollowing(state);
            details = 'Capture paused. Scroll back to overlap the last view, or capture manually.';
            return;
          }
          follow.source ||= focus;
        }
        if (state.mode === 'explain') {
          state.views.push({ dataUrl, hash, ocr, screen });
          if (state.question) {
            dispose(state, undefined, { view: state.views[0], region: state.region, display: state.display, question: state.question });
            return;
          }
          details = 'Area captured. Ask a question or choose Explain.';
        } else if (!lines.length || lines.map(line => line.text).join(' ').length < 30) {
          details = 'Too little readable text. Zoom in or capture a larger area.';
        } else if (!appendView(state.views, { dataUrl, hash, lines })) {
          details = 'This text is already captured. Scroll before adding another.';
        }
        if (state.views.length >= regionLimit) stopFollowing(state);
      }
    } catch (error) {
      if (error.code === 'DISPLAY_CHANGED') {
        dispose(state, error);
        return;
      }
      details = error.message || 'This view could not be captured.';
    } finally {
      if (active === state) {
        state.busy = false;
        if (state.mode === 'quick') {
          dispose(state, undefined, { views: state.views, region: state.region, display: state.display, error: details });
        } else if (state.question) {
          dispose(state, new Error(details || 'This area could not be captured.'));
        } else {
          status(state, details || readingStatus(state));
          if (!automation && !state.window.isVisible()) state.window.showInactive();
        }
      }
    }
  }

  ipcMain.on('reader-selection', (event, action, region) => {
    const state = active;
    if (!state?.window || event.sender !== state.window.webContents || event.senderFrame !== state.window.webContents.mainFrame) return;
    if (action === 'cancel') {
      dispose(state);
    } else if (action === 'select' && !state.region) {
      state.region = region;
      if (state.mode === 'quick' || state.question) {
        void captureView(state);
        return;
      }
      const previous = state.window;
      previous.hide();
      openWindow(state, true).then(() => active === state && captureView(state))
        .catch(error => dispose(state, error)).finally(() => {
          if (!previous.isDestroyed()) previous.destroy();
        });
    } else if (action === 'add' && state.region && state.mode === 'read') {
      void captureView(state);
    } else if (action === 'follow' && process.platform === 'win32' && state.region && state.mode === 'read') {
      if (state.follow) {
        stopFollowing(state);
        status(state, readingStatus(state));
      } else if (!state.busy && state.views.length > 0 && state.views.length < regionLimit) {
        if (!sourceFocus()) {
          status(state, 'Windows could not identify a source window. Capture each view manually.');
          return;
        }
        const follow = { source: undefined, previous: undefined, attempted: undefined, timer: undefined };
        state.follow = follow;
        status(state, 'Click the paper, then pause briefly after each scroll.');
        void followScroll(state, follow);
      }
    } else if (action === 'finish' && state.mode === 'read' && !state.busy && state.views.length) {
      dispose(state, undefined, { views: state.views, region: state.region, display: state.display });
    } else if (action === 'explain' && state.mode === 'explain' && !state.busy && state.views.length && typeof region === 'string') {
      const question = region.slice(0, 500).trim() || 'Explain what this shows in simple terms and point to one clearly visible key component.';
      dispose(state, undefined, { view: state.views[0], region: state.region, display: state.display, question });
    }
  });

  return {
    window: () => active?.window,
    close: () => { if (active) dispose(active); },
    start: (displayId, { mode = 'read', returnToPanel = true, question, keepCard = false, seed } = {}) => {
      if (active || reading()) throw new Error('A screen capture is already in progress.');
      const display = getDisplay(displayId);
      if (!display) throw new Error('Choose a connected display.');
      return new Promise((resolve, reject) => {
        const state = { resolve, reject, display, mode, returnToPanel, question,
          region: seed?.region, views: seed ? [...seed.views] : [], controller: new AbortController() };
        active = state;
        suspend(keepCard);
        openWindow(state, Boolean(seed)).then(() => {
          if (active !== state || !seed) return;
          status(state, readingStatus(state));
          if (!automation) state.window.showInactive();
        }).catch(error => dispose(state, error));
      });
    },
  };
}

module.exports = { screenSelection };
