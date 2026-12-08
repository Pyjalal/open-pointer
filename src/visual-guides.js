(() => {
  'use strict';

  const source = 'https://www.raspberrypi.com/documentation/accessories/camera-software.html#install-a-raspberry-pi-camera';
  const steps = [
    {
      title: 'Disconnect power',
      text: 'Shut down the Pi and unplug USB-C power before opening the connector. Use the standard 15-pin cable supplied with the camera for a Raspberry Pi 4 Model B.',
      tag: 'USB-C POWER',
      latch: 0, insertion: 0, focus: [-34, 26, 3], zoom: 1,
    },
    {
      title: 'Open the camera connector',
      text: 'Find CAMERA between the micro-HDMI connectors and the audio jack. Gently lift the small locking flap and tilt it away from the slot.',
      tag: 'CAMERA / CSI',
      latch: 1, insertion: 0, focus: [2, 19, 5], zoom: 1.25,
    },
    {
      title: 'Seat the ribbon cable',
      text: 'Slide the ribbon straight into the slot with its exposed metal contacts facing away from the flap. Keep the ribbon flat at the connector and avoid sharp bends.',
      tag: 'METAL CONTACTS',
      latch: 1, insertion: 1, focus: [2, 19, 8], zoom: 1.25,
    },
    {
      title: 'Close the locking flap',
      text: 'Hold the ribbon straight while tilting the flap back toward it. Press the flap evenly into place. If the camera end came loose, reseat its contacts toward the camera board.',
      tag: 'LOCKING FLAP',
      latch: 0, insertion: 1, focus: [2, 19, 5], zoom: 1.25,
    },
    {
      title: 'Power on and test',
      text: 'Reconnect power. On current Raspberry Pi OS, run this on the Pi to check whether the camera is detected.',
      command: 'rpicam-hello --list-cameras',
      tag: 'CAMERA MODULE',
      latch: 0, insertion: 1, focus: [-14, -30, 14], zoom: 1,
    },
  ];

  const otherBoard = /\b(?:raspberr[yv]\s*p[il1]|pi)\s*(?:[1235](?:a|b)?|zero|400|500)\b|\bcompute module\b/i;

  function match(value) {
    const text = String(value || '').toLowerCase().normalize('NFKC').replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ');
    if (!/\braspberr[yv]\s*p[il1]\b/.test(text)) return false;
    const topic = text.slice(0, 300);
    if (/\b(?:usb webcam|usb camera)\b/.test(topic) && !/\b(?:csi|camera ribbon)\b/.test(text)) return false;
    if (otherBoard.test(topic)
      && !/\b(?:raspberr[yv]\s*p[il1]|pi)\s*4(?:b)?\b/.test(topic)) return false;
    return /\b(?:camera\s+modu[l1i]e|camera\s+(?:cable|connector|ribbon)|csi\s+(?:camera|port|connector)|cam(?:era)?\s+ribbon)\b/.test(text)
      && /\b(?:connect\w*|attach\w*|install\w*|insert\w*|seat\w*|ribbon|csi)\b/.test(text);
  }

  function cameraQuestion(question) {
    const text = question.trim().toLowerCase();
    if (otherBoard.test(text) || /\b(?:22|40)[ -]?pin\b|\b(?:usb(?:-c)?|hdmi|ethernet|audio|power|display|gpio|fan)\s+(?:port|socket|connector|cable)\b/.test(text)) return null;
    if (text.startsWith('explain what this shows')) return 'connector';
    if (/\b(?:which way|which side|orientation|which direction)\b/.test(text) &&
        /\b(?:ribbon|cable|contacts?|flap)\b/.test(text)) return 'orientation';
    if (/\b(?:how|steps?|walk me through)\b/.test(text) &&
        /\b(?:connect|install|attach|insert|seat|fit)\b/.test(text) &&
        /\b(?:camera|ribbon|cable|this socket|the socket|csi)\b/.test(text)) return 'connect';
    if (/\b(?:what|which)\b.*\b(?:plugs|goes|connects|fits)\b.*\b(?:socket|connector|port|csi)\b/.test(text) ||
        /\b(?:what|which)(?: kind of| type of)? (?:camera |ribbon )?cable\b/.test(text)) return 'connector';
    if (/\b(?:camera (?:connector|socket|port)|csi(?: socket| port| connector)?)\b/.test(text) &&
        /\b(?:purpose|what does|what is|what it is|where is|point to|point at)\b/.test(text)) return 'connector';
    return null;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      matchCameraArticle: match,
      cameraExplanation(context, question, targets) {
        if (!match(context)) return null;
        const intent = cameraQuestion(question);
        if (!intent) return null;
        const point = targets.find(item => /^camera connector$/i.test(item.label));
        const answers = {
          connector: 'The CAMERA connector is the socket on the Raspberry Pi 4 Model B that carries data from the camera module. The separate 15-pin ribbon cable plugs into it.',
          connect: 'Disconnect power first. Open the CAMERA locking flap, slide the 15-pin cable straight in with its contacts facing away from the flap, and close the flap to lock it.',
          orientation: 'On the Raspberry Pi 4 board, slide the ribbon in with its metal contacts facing away from the locking flap. At the camera end, the contacts face toward the camera board.',
        };
        return {
          ...(point && { point }),
          text: answers[intent],
          ...(intent === 'orientation' && { cameraStep: 2 }),
        };
      },
    };
    return;
  }

  const green = ['#42a376', '#24724f', '#1a553a'];
  const metal = ['#cad8d7', '#859a9f', '#576c73'];
  const black = ['#3b434a', '#292f35', '#1a2024'];
  const white = ['#e5e1cb', '#b9b8a5', '#95998e'];
  const gold = ['#edcc7e', '#a8863b', '#7f6024'];
  const boardLayout = {
    display: [-29, -15, 0, 2.5, 17, 2.2, white],
    processor: [-14, -7, 0, 16, 15, 1.7, metal],
    ram: [5, -13, 0, 13, 10, 1.6, black],
    powerController: [-17, 4, 0, 5, 5, 1.5, black],
    wirelessShield: [-29, 5, 0, 8, 8, 1.4, metal],
    usbController: [15, -7, 0, 8, 8, 1.6, black],
    ethernetController: [19, 8, 0, 7, 7, 1.6, black],
    power: [-34, 28, 0, 9, 8, 3.3, metal],
    hdmiFirst: [-20, 28, 0, 8, 9, 3, metal],
    hdmiSecond: [-8, 28, 0, 8, 9, 3, metal],
    audio: [11, 27, 0, 8, 11, 6, black],
    ethernet: [37, -14, 0, 19, 15, 13, metal],
    usb3: [37, 2, 0, 19, 13, 13, metal],
    usb2: [37, 18, 0, 19, 13, 13, metal],
    gpio: [-8, -25, 0, 52, 5, 1.8, black],
  };
  const neutral = { x: .37, y: .94, zoom: 1 };
  const limit = (value, min, max) => Math.min(max, Math.max(min, value));
  const lerp = (before, after, progress) => before + (after - before) * progress;

  function draw(canvas, pose, motion, tag, tagTarget) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
    if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const grid = 21;
    const lighting = ctx.createRadialGradient(width / 2, height * .45, 8, width / 2, height / 2, Math.max(width, height) * .62);
    lighting.addColorStop(0, '#232e2d');
    lighting.addColorStop(1, '#12181b');
    ctx.fillStyle = lighting;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#728e8636';
    for (let y = grid; y < height; y += grid) {
      for (let x = grid; x < width; x += grid) ctx.fillRect(x, y, 1, 1);
    }

    const scale = Math.min(width / 132, height / 121) * pose.zoom * motion.zoom;
    const cosYaw = Math.cos(pose.x);
    const sinYaw = Math.sin(pose.x);
    const cosTilt = Math.cos(pose.y);
    const sinTilt = Math.sin(pose.y);
    const scene = [];
    const camera = ([x, y, z]) => {
      const a = x * cosYaw - y * sinYaw;
      const b = x * sinYaw + y * cosYaw;
      return [a, b * sinTilt - z * cosTilt, b * cosTilt + z * sinTilt];
    };
    const [focusX, focusY] = camera(motion.focus);
    const project = ([x, y, z]) => {
      const [a, b, depth] = camera([x, y, z]);
      const distance = 215 / (215 - depth);
      return [width / 2 + (a - focusX * .46) * distance * scale, height / 2 + (b - focusY * .42) * distance * scale, depth];
    };
    function face(points, color, line, floor = false) {
      const projected = points.map(project);
      const depth = projected.reduce((sum, point) => sum + point[2], 0) / projected.length - (floor ? 255 : 0);
      scene.push({ projected, depth, color, line });
    }
    function solid(footprint, base, height3d, colors, floor = false) {
      const bottom = footprint.map(([x, y]) => [x, y, base]);
      const top = footprint.map(([x, y]) => [x, y, base + height3d]);
      for (let i = 0; i < footprint.length; i++) {
        const j = (i + 1) % footprint.length;
        face([bottom[i], bottom[j], top[j], top[i]], colors[i % 2 + 1], null, floor);
      }
      face(top, colors[0], null, floor);
    }
    function box(x, y, z, w, h, thick, colors) {
      solid([[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]], z, thick, colors);
    }
    function circle(x, y, radius, segments = 20) {
      return Array.from({ length: segments }, (_, index) => {
        const angle = index * 2 * Math.PI / segments;
        return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
      });
    }
    function disk(x, y, z, radius, color) {
      face(circle(x, y, radius).map(([a, b]) => [a, b, z]), color);
    }
    function portMouth(x, y, z, w, h, color) {
      face([[x - w / 2, y, z - h / 2], [x + w / 2, y, z - h / 2],
        [x + w / 2, y, z + h / 2], [x - w / 2, y, z + h / 2]], color);
    }
    const boardOutline = [[-42, -26], [-40, -28], [40, -28], [42, -26], [42, 26], [40, 28], [-40, 28], [-42, 26]];
    solid(boardOutline, -1.7, 1.7, green, true);
    for (const x of [-38, 20]) {
      for (const y of [-24, 24]) {
        disk(x, y, .04, 2.5, '#d0ad55');
        disk(x, y, .06, 1.45, '#202729');
      }
    }
    for (const args of Object.values(boardLayout)) box(...args);
    for (const x of [-34, -20, -8, 11]) {
      portMouth(x, x === 11 ? 32.55 : x === -34 ? 32.05 : 32.55, x === 11 ? 3 : 1.6, x === 11 ? 4 : 5.8, x === 11 ? 3.7 : 1.4, '#353d44');
    }
    for (const [y, color] of [[-14, '#20292b'], [2, '#338aa6'], [18, '#2d343a']]) {
      for (const z of y === -14 ? [6.6] : [3.3, 10]) {
        const end = 46.55;
        face([[end, y - 5.1, z - 2.3], [end, y + 5.1, z - 2.3],
          [end, y + 5.1, z + 2.3], [end, y - 5.1, z + 2.3]], color);
      }
    }
    for (let column = 0; column < 20; column++) {
      const x = -32 + column * 2.5;
      for (const y of [-26, -24]) box(x, y, 1.7, .55, .58, 2.6, gold);
      const a = column % 4;
      box(-23 + column * 1.82, 8.2 + a * 1.45, .05, .8, .95, .4 + a * .19, column % 2 ? black : white);
      const traceX = -35 + column * 3.25;
      face([[traceX, -20.5, .025], [traceX + 1.3, -19.2, .025], [traceX + 1.3, -16.9 + a, .025]], null, '#c5e2a44f');
      face([[traceX, 15 + a, .025], [traceX + 2.1, 15 + a, .025], [traceX + 3.65, 16.55 + a, .025]], null, '#12674768');
    }
    box(-14, -7, 1.72, 11, 9, .23, ['#d6e1df', '#a3b5b5', '#9faaaa']);

    const port = { x: 2.5, y: 19 };
    box(port.x, port.y, 0, 4.3, 18.1, 2.8, white);
    box(port.x, port.y, 2.72, 1.25, 15, .1, black);
    const flapLift = motion.latch * 3.5;
    const hinge = port.x + 1.9;
    const latch = [[hinge, 10, 2.83], [hinge, 28, 2.83],
      [hinge + .4 + .27 * flapLift, 28, 3.13 + flapLift],
      [hinge + .4 + .27 * flapLift, 10, 3.13 + flapLift]];
    face(latch, '#b8844e', '#e8c58f');

    const ribbonOffset = 8 * (1 - motion.insertion);
    const curve = [
      [port.x-.2, port.y, 3 + ribbonOffset], [port.x-.2, port.y, 8 + ribbonOffset * .8],
      [2.25, 18.5, 14 + ribbonOffset * .6], [1.8, 17.5, 20 + ribbonOffset * .4],
      [.2, 14, 24 + ribbonOffset * .2], [-2.6, 7, 27], [-6.3, -2, 27.4],
      [-10.4, -13, 25], [-13.7, -23, 21], [-15, -32, 19],
    ];
    const ribbon = (index, side) => {
      const [x, y, z] = curve[index];
      const twist = limit((index - 2) / 5, 0, 1) * Math.PI / 2;
      return [x + side * Math.sin(twist), y + side * Math.cos(twist), z];
    };
    for (let i = 0; i < curve.length - 1; i++) {
      face([ribbon(i, -6), ribbon(i + 1, -6), ribbon(i + 1, 6), ribbon(i, 6)],
        i === 0 ? '#e3c98d' : i % 2 ? '#e9e9d9' : '#dddccc', '#b6af8f');
      for (let n = 1; n < 15; n++) {
        const side = n * .78 - 5.85;
        face([ribbon(i, side), ribbon(i + 1, side)], null, i === 0 ? '#a88137' : '#c9bf9c90');
      }
    }
    solid([[-26, -48], [-6, -48], [-6, -29], [-26, -29]], 18, 1.45, green);
    for (const x of [-24, -8]) {
      for (const y of [-46, -31]) {
        disk(x, y, 19.46, 1.15, '#ddbd68');
        disk(x, y, 19.48, .63, '#1d252a');
      }
    }
    box(-16, -39, 19.46, 10, 10, 2.7, black);
    solid(circle(-16, -39, 4.05), 22.15, 3.3, ['#343e43', '#242d32', '#141a1f']);
    disk(-16, -39, 25.46, 2.8, '#141c25');
    disk(-16, -39, 25.48, 1.9, '#547778');
    disk(-16.32, -39.44, 25.5, .78, '#a9d8c5');

    if (tag === steps[0].tag) {
      box(-34, 38, 0, 6, 6, 2.5, metal);
      box(-34, 43, -1, 9, 6, 4.5, black);
    }

    scene.sort((a, b) => a.depth - b.depth);
    for (const { projected, color, line } of scene) {
      ctx.beginPath();
      ctx.moveTo(projected[0][0], projected[0][1]);
      for (const [x, y] of projected.slice(1)) ctx.lineTo(x, y);
      if (color) {
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
      }
      if (line) {
        ctx.lineWidth = .65;
        ctx.strokeStyle = line;
        ctx.stroke();
      }
    }

    const [x, y] = project(tagTarget);
    if (x < 8 || x > width - 8 || y < 8 || y > height - 8) return;
    ctx.textBaseline = 'middle';
    ctx.font = '600 10px system-ui, sans-serif';
    const capsuleWidth = ctx.measureText(tag).width + 20;
    const capsuleX = limit(x + 34, 12, width - capsuleWidth - 12);
    const capsuleY = limit(y + 24, 12, height - 35);
    ctx.strokeStyle = '#c8ed93';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 18, capsuleY + 11);
    ctx.lineTo(capsuleX, capsuleY + 11);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#caee96';
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(capsuleX, capsuleY, capsuleWidth, 22, 6);
    ctx.fillStyle = '#26372b';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e4f9c7';
    ctx.fillText(tag, capsuleX + 10, capsuleY + 11);
  }

  const node = (tag, value, className) => {
    const element = document.createElement(tag);
    if (value) element.textContent = value;
    if (className) element.className = className;
    return element;
  };

  function button(id, text, action) {
    const control = node('button', text);
    control.type = 'button';
    control.id = id;
    control.addEventListener('click', action);
    return control;
  }

  function mount(container) {
    let index = 0, animation = 0, drag;
    const pose = { ...neutral };
    let motion = steps[0];
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const layout = node('div', '', 'visual-guide-layout');
    const stage = node('div', '', 'visual-guide-stage');
    const canvas = node('canvas');
    canvas.className = 'visual-guide-canvas';
    canvas.id = 'visual-guide-canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '3D Raspberry Pi 4 Model B and camera module. Use arrow keys to rotate, plus or minus to zoom, and Home to reset.');
    const tools = node('div', '', 'visual-guide-tools');
    const controls = node('div', '', 'visual-guide-controls');
    function render() {
      const target = index === 2 ? [2.3, 16, 8] : index === 4 ? [-16, -39, 25] : steps[index].focus;
      draw(canvas, pose, motion, steps[index].tag, target);
      canvas.dataset.view = [pose.x, pose.y, pose.zoom].map(value => value.toFixed(2)).join(',');
    }
    function zoom(by) {
      pose.zoom = limit(pose.zoom + by, .7, 1.95);
      render();
    }
    function reset() {
      Object.assign(pose, neutral);
      render();
    }
    for (const [id, label, accessible, action] of [
      ['visual-guide-zoom-in', '+', 'Zoom in', () => zoom(.15)],
      ['visual-guide-zoom-out', '−', 'Zoom out', () => zoom(-.15)],
      ['visual-guide-reset', 'Reset view', 'Reset view', reset],
    ]) {
      const control = button(id, label, action);
      control.setAttribute('aria-label', accessible);
      controls.append(control);
    }
    tools.append(node('small', 'Drag to rotate'), controls);
    stage.append(canvas, tools);

    const detail = node('section', '', 'visual-guide-detail');
    const numbered = node('ol', '', 'visual-guide-steps');
    numbered.setAttribute('aria-label', 'Installation steps');
    const selectors = steps.map(({ title }, i) => {
      const item = node('li');
      const control = button('visual-guide-step-' + (i + 1), String(i + 1), () => step(i));
      control.setAttribute('aria-label', (i + 1) + '. ' + title);
      item.append(control);
      numbered.append(item);
      return control;
    });
    const description = node('div', '', 'visual-guide-description');
    description.setAttribute('aria-live', 'polite');
    const heading = node('h3');
    heading.id = 'visual-guide-step-title';
    const text = node('p');
    const code = node('code');
    description.append(heading, text, code);
    const guideSource = button('visual-guide-source', 'Raspberry Pi installation docs ↗', async () => {
      try { await window.pointer.openVisualGuideSource(); }
      catch { fallback.hidden = false; }
    });
    const fallback = node('p', source);
    fallback.className = 'visual-guide-source-url';
    fallback.hidden = true;
    const navigation = node('div', '', 'visual-guide-navigation');
    const back = button('visual-guide-back', 'Back', () => step(index - 1));
    const next = button('visual-guide-next', 'Next step', () => step(index + 1));
    navigation.append(back, next);
    detail.append(numbered, description, navigation, guideSource, fallback);
    layout.append(stage, detail);
    container.replaceChildren(layout);

    function step(target) {
      if (target < 0 || target >= steps.length) return;
      index = target;
      const newStep = steps[index];
      heading.textContent = newStep.title;
      text.textContent = newStep.text;
      code.hidden = !newStep.command;
      code.textContent = newStep.command || '';
      back.disabled = index === 0;
      next.disabled = index === steps.length - 1;
      for (const [i, selector] of selectors.entries()) {
        if (i === index) selector.setAttribute('aria-current', 'step');
        else selector.removeAttribute('aria-current');
      }
      cancelAnimationFrame(animation);
      if (reduced.matches || motion === newStep) {
        motion = newStep;
        render();
        return;
      }
      const start = performance.now();
      const previous = motion;
      function tick(now) {
        const time = limit((now - start) / 520, 0, 1);
        const amount = 1 - (1 - time) ** 3;
        motion = {
          latch: lerp(previous.latch, newStep.latch, amount),
          insertion: lerp(previous.insertion, newStep.insertion, amount),
          zoom: lerp(previous.zoom, newStep.zoom, amount),
          focus: previous.focus.map((value, i) => lerp(value, newStep.focus[i], amount)),
        };
        render();
        if (time < 1) animation = requestAnimationFrame(tick);
        else motion = newStep;
      }
      animation = requestAnimationFrame(tick);
    }

    function rotate(x, y) {
      pose.x += x;
      pose.y = limit(pose.y + y, .21, 1.52);
      render();
    }
    canvas.addEventListener('pointerdown', event => {
      if (drag || event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      if (event.isTrusted) canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      rotate((event.clientX - drag.x) / 125, (event.clientY - drag.y) / 165);
      drag.x = event.clientX;
      drag.y = event.clientY;
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(name, event => { if (drag?.id === event.pointerId) drag = null; });
    }
    canvas.addEventListener('keydown', event => {
      const keys = {
        ArrowUp: () => rotate(0, -.12), ArrowDown: () => rotate(0, .12),
        ArrowLeft: () => rotate(-.15, 0), ArrowRight: () => rotate(.15, 0),
        '+': () => zoom(.15), '=': () => zoom(.15), '-': () => zoom(-.15), Home: reset,
      };
      if (!Object.hasOwn(keys, event.key)) return;
      event.preventDefault();
      keys[event.key]();
    });
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    step(0);
    return {
      selectStep: step,
      dispose() {
        cancelAnimationFrame(animation);
        observer.disconnect();
      },
    };
  }

  function open() {
    if (document.getElementById('visual-guide')?.open) return;
    const dialog = node('dialog');
    dialog.id = 'visual-guide';
    dialog.setAttribute('aria-labelledby', 'visual-guide-title');
    const header = node('header');
    const labels = node('div');
    const title = node('h2', 'Connect a Raspberry Pi camera');
    title.id = 'visual-guide-title';
    const subtitle = node('p', 'Raspberry Pi 4 Model B · 15-pin CSI');
    labels.append(title, subtitle);
    const close = button('visual-guide-close', '×', () => dialog.close());
    close.setAttribute('aria-label', 'Close 3D walkthrough');
    close.className = 'icon-button';
    header.append(labels, close);
    const body = node('div');
    dialog.append(header, body);
    document.body.append(dialog);
    dialog.showModal();
    const guide = mount(body);
    dialog.addEventListener('close', () => {
      guide.dispose();
      dialog.remove();
    }, { once: true });
  }

  window.openPointerGuides = Object.freeze({ match, open, mount });
})();
