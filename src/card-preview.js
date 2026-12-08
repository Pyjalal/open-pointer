(() => {
  const api = window.desktopCard;
  const get = id => document.getElementById(id);
  const preview = get('card-preview');
  const viewport = get('card-preview-viewport');
  const stage = get('card-preview-image');
  const image = get('card-preview-frame');
  const mark = get('card-preview-mark');
  const open = get('card-preview-open');
  const back = get('card-preview-back');
  const zoomIn = get('card-preview-in');
  const zoomOut = get('card-preview-out');
  const levels = [1, 1.5, 2, 3, 4];
  let level = 0;
  let drag;
  let markCenter;

  function resize(center) {
    if (preview.hidden || !image.naturalWidth) return;
    const fit = Math.min(viewport.clientWidth, viewport.clientHeight * image.naturalWidth / image.naturalHeight);
    stage.style.width = Math.max(1, Math.floor(fit * levels[level])) + 'px';
    if (center) {
      viewport.scrollLeft = stage.offsetWidth * center.x - viewport.clientWidth / 2;
      viewport.scrollTop = stage.offsetHeight * center.y - viewport.clientHeight / 2;
    }
  }

  function changeZoom(next) {
    const center = level && next ? {
      x: stage.offsetWidth > viewport.clientWidth ? (viewport.scrollLeft + viewport.clientWidth / 2) / stage.offsetWidth : .5,
      y: stage.offsetHeight > viewport.clientHeight ? (viewport.scrollTop + viewport.clientHeight / 2) / stage.offsetHeight : .5,
    } : (next && markCenter) || { x: .5, y: .5 };
    level = next;
    get('card-preview-scale').textContent = level ? (levels[level] * 100) + '%' : 'Fit';
    zoomOut.disabled = level === 0;
    zoomIn.disabled = level === levels.length - 1;
    resize(center);
  }

  async function close() {
    if (preview.hidden) return;
    drag = undefined;
    markCenter = undefined;
    preview.hidden = true;
    document.querySelector('main').hidden = false;
    document.querySelector('footer').hidden = false;
    const title = get('card-title');
    title.textContent = title.dataset.answerTitle;
    image.removeAttribute('src');
    await api.send('close-preview');
    open.focus();
  }

  function showError(error) {
    const status = get('card-status');
    status.hidden = false;
    status.textContent = error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');
  }

  open.onclick = async () => {
    open.disabled = true;
    let shown = false;
    try {
      const { image: source, box } = await api.send('open-preview');
      mark.hidden = !box;
      markCenter = box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : undefined;
      if (box) {
        for (const [property, value] of Object.entries({ left: box.x, top: box.y, width: box.width, height: box.height })) {
          mark.style[property] = (value * 100) + '%';
        }
      }
      get('card-title').textContent = 'Captured area';
      document.querySelector('main').hidden = true;
      document.querySelector('footer').hidden = true;
      preview.hidden = false;
      shown = true;
      image.src = source;
      changeZoom(0);
      await image.decode();
      if (preview.hidden) return;
      resize();
      back.focus();
    } catch (error) {
      if (shown && preview.hidden) return;
      if (!preview.hidden) await close();
      showError(error);
    } finally {
      open.disabled = false;
    }
  };
  back.onclick = () => close().catch(showError);
  zoomIn.onclick = () => changeZoom(Math.min(level + 1, levels.length - 1));
  zoomOut.onclick = () => changeZoom(Math.max(level - 1, 0));
  get('card-preview-fit').onclick = () => changeZoom(0);
  new ResizeObserver(() => resize()).observe(viewport);

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !preview.hidden) {
      event.preventDefault();
      back.click();
    }
  });
  viewport.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || level === 0) return;
    if (event.isTrusted) viewport.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
  });
  viewport.addEventListener('pointermove', event => {
    if (!drag) return;
    viewport.scrollLeft = drag.left - event.clientX + drag.x;
    viewport.scrollTop = drag.top - event.clientY + drag.y;
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    viewport.addEventListener(event, () => { drag = undefined; });
  }
})();
