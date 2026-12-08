const { createInterface } = require('node:readline');
const { createConnection } = require('node:net');
const { writeFile, readFile, stat } = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { app, nativeImage } = require('electron');

const loopback = new Set(['127.0.0.1', '[::1]', 'localhost']);

function rendererCommand(command) {
  const { op, selector, value } = command;
  const isVisible = node => Boolean(node?.getClientRects().length) && getComputedStyle(node).visibility !== 'hidden';
  if (op === 'state') {
    const scope = selector ? document.querySelector(selector) : document.body;
    if (!scope) return null;
    return {
      title: document.title,
      text: scope.innerText,
      controls: [...scope.querySelectorAll('button, input, textarea, select')].filter(isVisible).map(node => ({
        id: node.id || null, name: node.name || null,
        label: node.getAttribute('aria-label') || node.labels?.[0]?.textContent.trim() || node.textContent.trim(),
        enabled: !node.disabled,
      })),
    };
  }
  const node = document.querySelector(selector);
  if (op === 'wait') {
    const visible = isVisible(node);
    const text = node?.innerText ?? node?.textContent ?? '';
    return command.hidden ? !visible : visible &&
      (command.text === undefined || text.includes(command.text)) &&
      (command.withoutText === undefined || !text.includes(command.withoutText)) &&
      (command.value === undefined || node.value === command.value) &&
      (command.focused === undefined || (document.activeElement === node) === command.focused) &&
      (command.enabled === undefined || !node.disabled === command.enabled);
  }
  if (!isVisible(node)) throw new Error('No visible element matches ' + selector);
  if (node.disabled) throw new Error('The element is disabled: ' + selector);
  if (op === 'click') node.click();
  if (op === 'hover' || op === 'leave') {
    node.dispatchEvent(new PointerEvent(op === 'hover' ? 'pointerenter' : 'pointerleave', { pointerType: 'mouse' }));
  }
  if (op === 'focus') {
    node.focus();
    // Offscreen documents update activeElement without delivering a focus-in event.
    if (!document.hasFocus() && document.activeElement === node) {
      node.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    }
  }
  if (op === 'fill') {
    if (!['INPUT', 'TEXTAREA'].includes(node.tagName) || node.readOnly) throw new Error('The element cannot be filled.');
    node.value = String(value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (op === 'select') {
    if (node.tagName !== 'SELECT' || ![...node.options].some(option => option.value === String(value))) {
      throw new Error('The select option is unavailable.');
    }
    node.value = String(value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (op === 'check') {
    if (node.type !== 'checkbox') throw new Error('Expected a checkbox.');
    if (node.checked !== Boolean(value)) node.click();
  }
  if (op === 'key') {
    const allowed = node.dispatchEvent(new KeyboardEvent('keydown', {
      key: String(command.key), shiftKey: Boolean(command.shift), bubbles: true, cancelable: true,
    }));
    if (allowed && command.key === 'Escape') {
      const dialog = node.closest('dialog') || document.querySelector('dialog[open]');
      if (dialog?.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    }
  }
  if (op === 'scroll') node.scrollBy({ top: Number(command.y) || 0, left: Number(command.x) || 0, behavior: 'instant' });
  if (op === 'drag') {
    const region = node.getBoundingClientRect();
    for (const [type, fraction] of [['pointerdown', command.from], ['pointermove', command.to], ['pointerup', command.to]]) {
      if (!Array.isArray(fraction) || fraction.length !== 2 ||
          !fraction.every(value => Number.isFinite(value) && value >= 0 && value <= 1)) throw new Error('Expected two fractional drag coordinates.');
      node.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 1, pointerType: 'mouse', clientX: region.x + fraction[0] * region.width,
        clientY: region.y + fraction[1] * region.height, button: 0,
      }));
    }
  }
  if (op === 'file') {
    if (node.type !== 'file') throw new Error('Expected a file input.');
    const transfer = new DataTransfer();
    const bytes = Uint8Array.fromBase64(command.data);
    transfer.items.add(new File([bytes], command.name, { type: command.mime }));
    node.files = transfer.files;
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return { loaded: command.name };
  }
  return {
    text: node.innerText ?? '',
    value: node.type === 'password' ? undefined : node.value,
    checked: node.type === 'checkbox' ? node.checked : undefined,
  };
}

function createAutomation(profile) {
  app.setPath('userData', profile);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('mute-audio');
  const speech = app.commandLine.getSwitchValue('open-pointer-test-speech');
  if (speech) app.commandLine.appendSwitch('use-file-for-fake-audio-capture', speech + '%noloop');
  const fixtures = new Map([
    ['https://api.github.com', app.commandLine.getSwitchValue('open-pointer-test-github')],
    ['https://api.openai.com', app.commandLine.getSwitchValue('open-pointer-test-openai')],
  ]);
  const networkFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    const url = new URL(input);
    const fixture = fixtures.get(url.origin);
    if (fixture) {
      const target = new URL(fixture);
      if (loopback.has(target.hostname)) return networkFetch(target.origin + url.pathname + url.search, options);
    }
    if (!loopback.has(url.hostname)) throw new Error('Automation only connects to loopback services.');
    return networkFetch(input, options);
  };

  let fixture;
  const display = { id: 1, label: 'Screenshot fixture', rotation: 0 };
  const visible = new Set(['panel']);
  const setVisible = (name, on) => on ? visible.add(name) : visible.delete(name);
  function updateDisplay(width, height) {
    display.bounds = { x: 0, y: 0, width, height };
    display.workArea = { ...display.bounds };
    display.size = { width, height };
  }
  updateDisplay(1280, 800);

  function setFixture(file) {
    const source = nativeImage.createFromPath(path.resolve(file));
    if (source.isEmpty()) throw new Error('Could not read the screenshot fixture.');
    const { width, height } = source.getSize();
    const factor = Math.min(1, 1600 / Math.max(width, height));
    fixture = factor < 1 ? source.resize({ width: Math.round(width * factor), height: Math.round(height * factor) }) : source;
    const size = fixture.getSize();
    updateDisplay(size.width, size.height);
    return size;
  }

  async function capture() {
    if (!fixture) throw new Error('Load a screenshot fixture before attaching a screen.');
    return fixture;
  }

  let clipboard = '';
  let fullscreen = false;
  let focusedSource = 'fixture';
  function start(windows, shortcuts, syncFullscreen, moveDock) {
    const renderOps = new Set(['state', 'wait', 'click', 'hover', 'leave', 'focus', 'fill', 'select', 'check', 'key', 'scroll', 'drag']);
    async function run(command) {
      if (!command || typeof command !== 'object' || typeof command.op !== 'string') throw new Error('Expected a command object.');
      if (command.op === 'fixture') return setFixture(command.path);
      if (command.op === 'fullscreen') {
        if (typeof command.active !== 'boolean') throw new Error('Fullscreen fixture requires an active boolean.');
        fullscreen = command.active;
        syncFullscreen();
        return fullscreen;
      }
      if (command.op === 'source-focus') {
        if (command.source !== null && typeof command.source !== 'string') throw new Error('Expected a window fixture identifier.');
        focusedSource = command.source;
        return focusedSource;
      }
      if (command.op === 'delay') {
        await delay(Math.max(0, Math.min(10000, Number(command.ms) || 0)));
        return null;
      }
      if (command.op === 'clipboard') return clipboard;
      if (command.op === 'dock-move') {
        if (![command.x, command.y].every(value => Number.isInteger(value) && Math.abs(value) < 100000)) {
          throw new Error('Expected integer dock coordinates.');
        }
        return moveDock(command.x, command.y);
      }
      if (command.op === 'windows') {
        return Object.entries(windows()).filter(([, win]) => win && !win.isDestroyed())
          .map(([name, win]) => ({ name, visible: visible.has(name), nativeVisible: win.isVisible() }));
      }
      if (command.op === 'shortcut') {
        const callback = shortcuts[command.name];
        if (!Object.hasOwn(shortcuts, command.name)) throw new Error('Unknown shortcut.');
        callback();
        return null;
      }
      if (command.op === 'close') {
        const win = windows()[command.window];
        if (!win || command.window === 'panel' || command.window === 'dock') throw new Error('This window cannot be closed by the command.');
        win.close();
        return null;
      }
      const name = command.window || 'panel';
      if (command.op === 'bounds') {
        const win = windows()[name];
        if (!win || win.isDestroyed()) throw new Error('No window named ' + name);
        if (command.handle && process.platform === 'win32') {
          const handle = win.getNativeWindowHandle();
          return { ...win.getBounds(), handle: handle.length === 8 ? handle.readBigUInt64LE().toString() : String(handle.readUInt32LE()) };
        }
        return win.getBounds();
      }
      const contents = () => {
        const win = windows()[name];
        return win && !win.isDestroyed() && !win.webContents.isLoading() ? win.webContents : null;
      };
      const evaluate = webContents => webContents.executeJavaScript('(' + rendererCommand.toString() + ')(' + JSON.stringify(command) + ')');
      if (name === 'dock' && ['click', 'wait'].includes(command.op) && !command.hidden && command.selector?.startsWith('[data-action=')) {
        const page = contents();
        if (page) {
          const runDock = operation => page.executeJavaScript('(' + rendererCommand.toString() + ')(' + JSON.stringify(operation) + ')');
          await runDock({ op: 'hover', selector: '#dock-strip' });
          for (let i = 0; i < 20 && !await runDock({ op: 'wait', selector: '#dock-controls' }); i++) await delay(20);
        }
      }
      if (command.op === 'wait') {
        const timeout = Math.max(100, Math.min(150000, Number(command.timeout) || 5000));
        const end = Date.now() + timeout;
        while (Date.now() < end) {
          const page = contents();
          if (command.selector && page) {
            try { if (await evaluate(page)) return true; }
            catch (error) {
              if (!page.isDestroyed() && contents() === page && !/frame was disposed/i.test(error.message)) throw error;
            }
          } else if (!command.selector && (command.hidden ? !page : page && visible.has(name))) {
            return true;
          }
          await delay(35);
        }
        throw new Error('Timed out waiting for ' + name + (command.selector ? ' ' + command.selector : ''));
      }
      const page = contents();
      if (!page) throw new Error('No ready window named ' + name);
      if (command.op === 'file') {
        const source = path.resolve(command.path);
        if ((await stat(source)).size > 25 * 1024 * 1024) throw new Error('The file fixture exceeds 25 MB.');
        command.name = path.basename(source);
        command.data = (await readFile(source)).toString('base64');
        command.mime = /\.pdf$/i.test(source) ? 'application/pdf' : 'application/octet-stream';
        delete command.path;
        return evaluate(page);
      }
      if (command.op === 'screenshot') {
        let screenshot;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            screenshot = await page.capturePage(undefined, { stayHidden: true, stayAwake: true });
            if (!screenshot.isEmpty()) break;
          } catch (error) {
            if (error.message !== 'UnknownVizError') throw error;
          }
          await delay(70);
        }
        if (!screenshot || screenshot.isEmpty()) throw new Error('Could not render ' + name);
        const destination = path.resolve(command.path);
        await writeFile(destination, screenshot.toPNG());
        return { path: destination, ...screenshot.getSize() };
      }
      if (renderOps.has(command.op)) return evaluate(page);
      throw new Error('Unknown command: ' + command.op);
    }

    const socket = createConnection(app.commandLine.getSwitchValue('open-pointer-test-pipe'));
    socket.once('error', error => { console.error(error.message); app.exit(1); });
    socket.once('connect', async () => {
      const lines = createInterface({ input: socket, crlfDelay: Infinity });
      let failed = false;
      const write = result => new Promise(resolve => socket.write(JSON.stringify(result) + '\n', resolve));
      await write({ ready: true });
      for await (const line of lines) {
        if (!line.trim()) continue;
        let command;
        try {
          command = JSON.parse(line);
          if (command.op === 'exit') break;
          await write({ id: command.id, ok: true, result: await run(command) });
        } catch (error) {
          failed = true;
          await write({ id: command?.id, ok: false, error: error.message });
        }
      }
      socket.end(() => app.exit(failed ? 1 : 0));
    });
  }
  return { display, setVisible, visible, capture, start,
    get fullscreen() { return fullscreen; }, get focusedSource() { return focusedSource; },
    copy: text => { clipboard = text; } };
}

module.exports = { createAutomation };
