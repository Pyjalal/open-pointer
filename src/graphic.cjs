const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const scheme = 'pipdesk-graphic';
const partition = 'pipdesk-graphic';
const titleBar = 34;
const fence = '\x60\x60\x60';
const library = path.join(__dirname, '..', 'node_modules', 'three');
const contentPolicy = [
  "default-src 'none'", "script-src 'unsafe-inline' " + scheme + ':', "style-src 'unsafe-inline'",
  'img-src data: blob:', 'font-src data:', 'media-src data: blob:', 'worker-src blob:',
  "form-action 'none'", "base-uri 'none'",
].join('; ');
const importMap = JSON.stringify({ imports: {
  three: scheme + '://lib/three.module.js',
  'three/addons/': scheme + '://lib/addons/',
} });

const clamp = (value, low, high, fallback) =>
  Number.isFinite(Number(value)) && Number(value) > 0 ? Math.min(high, Math.max(low, Math.round(Number(value)))) : fallback;

function wantsGraphic(question) {
  return /\b(?:draw(?:ing)?|diagram|chart|plot|sketch|visuali[sz]\w*|illustrat\w*|3-?d|three[- ]dimensional|animat\w*|overlay|flow ?chart|mind ?map|timeline|infographic|simulat\w*|show me (?:a|an|how|what|the))\b/i
    .test(String(question || ''));
}

function graphicRules(hasScreen) {
  return [
    'You can also draw. When the user asks for a diagram, chart, drawing, visual explanation, overlay, animation, or 3D model or scene, or when a picture clearly explains better than words, end your reply with exactly one fenced ' + fence + 'html block placed after everything else. Pipdesk renders it live on the user\'s desktop. Skip the block for ordinary questions.',
    'The block is a self-contained HTML fragment with inline <style> and <script>. Nothing loads from the network, so use no external scripts, stylesheets, fonts, or images. Use inline SVG for diagrams and canvas for animation. For 3D, use <script type="module"> with import * as THREE from "three" and import { OrbitControls } from "three/addons/controls/OrbitControls.js"; both are available locally. Make 3D scenes interactive with orbit and zoom, give them lights, and handle window resize. Never use alert, prompt, storage, or forms.',
    'By default the graphic opens in a floating panel with a dark background (#1c1825). Use light text (#f3f0fa), the accent #b89cff, fill the whole viewport, and label the parts clearly. Start the block with an HTML comment such as <!-- title: Water cycle; width: 640; height: 460 --> to name and size the panel.',
    ...(hasScreen ? ['To draw directly over what the user sees, add mode: overlay to that comment. The overlay is transparent, click-through, and exactly covers the attached image. Position marks with percentages that match the image, so left: 40% is 40% across it. Keep overlays sparse, with high-contrast outlined text.',
      'The JSON object still comes first and the html block follows it.'] : []),
    'When a scene or diagram has distinct parts, make each part clickable and call window.pipdesk.ask("a short, complete question about that part") on click, so the user can ask about it. Show a pointer cursor over clickable parts.',
    'When you include a graphic, keep the written text to one or two short sentences.',
  ];
}

function splitGraphic(content) {
  const open = new RegExp('(^|\\n)[ \\t]*' + fence + 'html[^\\n]*\\n', 'i').exec(content);
  if (!open) return { rest: content };
  const start = open.index + open[0].length;
  const close = content.lastIndexOf(fence);
  const before = content.slice(0, open.index);
  if (close < start) return { rest: before, truncated: true };
  return { rest: (before + '\n' + content.slice(close + 3)).trim(), html: content.slice(start, close) };
}

function draftBlock(raw) {
  const open = new RegExp('(^|\n)[ \t]*' + fence + 'html[^\n]*\n', 'i').exec(raw);
  if (!open) return '';
  return raw.slice(open.index + open[0].length).replace(new RegExp('\n?[ \t]*`{1,3}\s*$'), '');
}

function draftHtml(partial) {
  const script = partial.search(/<script\b/i);
  return (script >= 0 ? partial.slice(0, script) : partial).replace(/<[^>]*$/, '');
}

function parseGraphic(meta, html, hasScreen) {
  const details = meta && typeof meta === 'object' ? { ...meta } : {};
  const markup = typeof html === 'string' && html.trim() ? html : details.html;
  if (typeof markup !== 'string' || !markup.trim() || markup.length > 300000) return null;
  const note = /^\s*<!--([\s\S]*?)-->/.exec(markup);
  for (const pair of note ? note[1].split(';') : []) {
    const [key, ...value] = pair.split(':');
    const name = key.trim().toLowerCase();
    if (['title', 'mode', 'width', 'height'].includes(name) && value.length) details[name] = value.join(':').trim();
  }
  const overlay = hasScreen && String(details.mode).toLowerCase() === 'overlay';
  return {
    html: markup.trim(),
    title: String(details.title || 'Graphic').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Graphic',
    mode: overlay ? 'overlay' : 'panel',
    width: clamp(details.width, 280, 1100, 600),
    height: clamp(details.height, 200, 800, 440),
  };
}

function graphicDocument(graphic) {
  const overlay = graphic.mode === 'overlay';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Graphic</title>' +
    '<script type="importmap">' + importMap + '</script>' +
    '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:' + (overlay ? 'transparent' : '#1c1825') +
    ';color:#f3f0fa;font:14px/1.4 "Segoe UI",system-ui,sans-serif}body{position:relative}canvas{display:block}</style>' +
    '<script>window.pipdesk={ask:function(q){parent.postMessage({pipdeskAsk:String(q).slice(0,300)},"*")}};</script>' +
    '</head><body>' + graphic.html + '</body></html>';
}

function libraryFile(pathname) {
  const name = decodeURIComponent(pathname).replace(/^\/+/, '');
  if (!/^[\w./-]+\.js$/.test(name) || name.includes('..')) return null;
  const root = name.startsWith('addons/') ? path.join(library, 'examples', 'jsm') : path.join(library, 'build');
  const file = path.resolve(root, name.replace(/^addons\//, ''));
  return file.startsWith(root + path.sep) ? file : null;
}

function panelBounds(display, graphic) {
  const area = display.workArea;
  const width = Math.min(graphic.width, area.width - 48);
  const height = Math.min(graphic.height + titleBar, area.height - 48);
  return {
    x: Math.round(area.x + area.width - width - 28), y: Math.round(area.y + (area.height - height) / 2), width, height,
  };
}

function overlayBounds(display, region) {
  const { x, y, width, height } = display.bounds;
  if (!region) return { x, y, width, height };
  return {
    x: Math.round(x + region.x * width), y: Math.round(y + region.y * height),
    width: Math.max(1, Math.round(region.width * width)), height: Math.max(1, Math.round(region.height * height)),
  };
}

function registerGraphicScheme() {
  require('electron').protocol.registerSchemesAsPrivileged([
    { scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  ]);
}

function graphics({ automation, fullscreenOn, backgroundThrottling = true, onAsk }) {
  const { BrowserWindow, ipcMain, session } = require('electron');
  const documents = new Map();
  let current;
  let timer;
  let store;
  let opening;
  let askedAt = 0;

  const fromShell = event => current && event.sender === current.webContents && event.senderFrame === event.sender.mainFrame;
  const page = (graphic, drafting) => graphicDocument(drafting ? { ...graphic, html: draftHtml(graphic.html) } : graphic);

  function prepare() {
    if (store) return store;
    store = session.fromPartition(partition);
    store.setPermissionCheckHandler(() => false);
    store.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    store.webRequest.onBeforeRequest((details, callback) =>
      callback({ cancel: !/^(?:file|data|blob|devtools|pipdesk-graphic):/i.test(details.url) }));
    store.protocol.handle(scheme, async request => {
      const url = new URL(request.url);
      const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      if (url.hostname === 'view') {
        const body = documents.get(url.pathname.slice(1));
        if (!body) return new Response('Not found', { status: 404 });
        return new Response(body, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': contentPolicy } });
      }
      const file = url.hostname === 'lib' && libraryFile(url.pathname);
      const source = file && await readFile(file).catch(() => null);
      if (!source) return new Response('Not found', { status: 404 });
      return new Response(source, { headers: { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' } });
    });
    ipcMain.on('graphic-close', event => { if (fromShell(event)) clear(); });
    ipcMain.on('graphic-ask', (event, question) => {
      if (!fromShell(event) || current.drafting || typeof question !== 'string' || !question.trim()) return;
      if (Date.now() - askedAt < 1500) return;
      askedAt = Date.now();
      onAsk?.(question.replace(/\s+/g, ' ').trim().slice(0, 300), current.display);
    });
    return store;
  }

  function clear() {
    clearTimeout(timer);
    const window = current;
    current = undefined;
    if (!window) return;
    documents.delete(window.graphicId);
    automation?.setVisible('graphic', false);
    if (!window.isDestroyed()) window.destroy();
  }

  function refresh(window, graphic, drafting) {
    documents.set(window.graphicId, page(graphic, drafting));
    window.drafting = drafting;
    window.version = (window.version || 0) + 1;
    window.webContents.send('graphic-update', { title: graphic.title, drafting, version: window.version });
  }

  async function open(display, graphic, region, drafting) {
    clear();
    const overlay = graphic.mode === 'overlay';
    const id = randomUUID();
    documents.set(id, page(graphic, drafting));
    const window = new BrowserWindow({
      ...(overlay ? overlayBounds(display, region) : panelBounds(display, graphic)),
      title: graphic.title, frame: false, transparent: true, show: false, hasShadow: !overlay,
      resizable: !overlay, movable: !overlay, focusable: !overlay, skipTaskbar: true, alwaysOnTop: true,
      minWidth: 240, minHeight: 160, maximizable: false, fullscreenable: false,
      webPreferences: {
        preload: path.join(__dirname, 'graphic-preload.cjs'), session: prepare(), sandbox: true, contextIsolation: true,
        nodeIntegration: false, webviewTag: false, backgroundThrottling,
      },
    });
    Object.assign(window, { graphicId: id, drafting, display, panelSize: [graphic.width, graphic.height] });
    current = window;
    const source = scheme + '://view/' + id;
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('will-frame-navigate', event => { if (!event.url.startsWith(source)) event.preventDefault(); });
    window.webContents.on('will-attach-webview', event => event.preventDefault());
    window.on('closed', () => { if (current === window) clear(); });
    window.setAlwaysOnTop(true, overlay ? 'screen-saver' : 'floating');
    if (overlay) window.setIgnoreMouseEvents(true);
    if (!automation && !process.env.PIPDESK_ALLOW_CAPTURE) window.setContentProtection(true);
    try {
      await window.loadFile(path.join(__dirname, 'graphic.html'), {
        query: { id, title: graphic.title, mode: graphic.mode, drafting: drafting ? '1' : '' },
      });
    } catch (error) {
      if (current === window) clear();
      throw error;
    }
    if (current !== window || window.isDestroyed()) return false;
    if (automation) automation.setVisible('graphic', true);
    else window.showInactive();
    if (overlay) timer = setTimeout(clear, 30000);
    return true;
  }

  async function show(display, graphic, region) {
    await opening;
    if (fullscreenOn(display)) { clear(); return false; }
    const window = current;
    if (window?.drafting && !window.isDestroyed() && graphic.mode === 'panel') {
      if (window.panelSize.join() !== [graphic.width, graphic.height].join()) {
        const now = window.getBounds();
        const next = panelBounds(display, graphic);
        window.setBounds({ x: now.x + now.width - next.width, y: now.y, width: next.width, height: next.height });
      }
      refresh(window, graphic, false);
      return true;
    }
    return open(display, graphic, region, false);
  }

  function draft(display, partial, hasScreen) {
    if (opening || fullscreenOn(display)) return;
    if (!partial.includes('-->') && partial.length < 400) return;
    const graphic = parseGraphic(null, partial, hasScreen);
    if (!graphic || graphic.mode !== 'panel') return;
    if (current?.drafting && !current.isDestroyed()) { refresh(current, graphic, true); return; }
    opening = open(display, graphic, undefined, true).catch(() => {}).finally(() => { opening = undefined; });
  }

  return {
    show, clear, draft,
    endDraft: async () => { await opening; if (current?.drafting) clear(); },
    clearOverlay: () => { if (current && !current.isResizable()) clear(); },
    window: () => current,
  };
}

module.exports = {
  graphics, registerGraphicScheme, wantsGraphic, graphicRules, splitGraphic, parseGraphic, graphicDocument, draftBlock, draftHtml,
  libraryFile, panelBounds, overlayBounds, contentPolicy,
};
