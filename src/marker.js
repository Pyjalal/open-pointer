const target = document.querySelector('.target');
const label = document.querySelector('.point-title');
const hint = document.querySelector('.hint');
const step = document.querySelector('.step');
const sprite = document.querySelector('.flying');
const pip = sprite.querySelector('.pip');
const canvas = document.querySelector('canvas');
const pen = canvas.getContext('2d');
const { point: initialPoint, origin, companion } = JSON.parse(new URLSearchParams(location.search).get('drawing'));
let currentPoint = initialPoint;

function landing(point) {
  const x = point.x * innerWidth + (point.x > .65 ? -36 : 25);
  const y = point.y * innerHeight + (point.y > .12 ? -49 : 28);
  return {
    x: Math.max(6, Math.min(innerWidth - 40, x)),
    y: Math.max(6, Math.min(innerHeight - 38, y)),
  };
}

function draw(point) {
  currentPoint = point;
  const scale = devicePixelRatio;
  canvas.width = Math.round(innerWidth * scale);
  canvas.height = Math.round(innerHeight * scale);
  target.hidden = !point;
  sprite.hidden = !point || !companion;
  if (!point) return;
  const { x, y, shape } = point;
  target.dataset.shape = shape || 'ring';
  target.style.left = Math.max(.015, Math.min(.985, x)) * 100 + '%';
  target.style.top = Math.max(.025, Math.min(.975, y)) * 100 + '%';
  target.classList.toggle('left', x > .65);
  target.classList.toggle('above', y > .8);
  label.textContent = point.label;
  hint.textContent = point.hint || '';
  hint.hidden = !point.hint;
  step.hidden = !(point.total > 1);
  step.textContent = point.total > 1 ? 'Step ' + (point.index + 1) + ' of ' + point.total : '';
  const stop = landing(point);
  sprite.style.left = stop.x + 'px';
  sprite.style.top = stop.y + 'px';
  if (shape !== 'arrow' && shape !== 'line') return;

  pen.scale(scale, scale);
  const endX = x * innerWidth;
  const endY = y * innerHeight;
  const startX = point.fromX * innerWidth;
  const startY = point.fromY * innerHeight;
  const angle = Math.atan2(endY - startY, endX - startX);
  pen.beginPath();
  pen.moveTo(startX, startY);
  pen.lineTo(endX, endY);
  if (shape === 'arrow') {
    for (const side of [-1, 1]) {
      pen.moveTo(endX, endY);
      pen.lineTo(endX - 18 * Math.cos(angle + side * .55), endY - 18 * Math.sin(angle + side * .55));
    }
  }
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  pen.lineWidth = 8;
  pen.strokeStyle = '#262e1d';
  pen.stroke();
  pen.lineWidth = 4;
  pen.strokeStyle = '#c8f779';
  pen.stroke();
}

draw(currentPoint);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
if (companion && !reducedMotion.matches) {
  const stop = landing(currentPoint);
  const dx = origin.x * innerWidth - stop.x - 17;
  const dy = origin.y * innerHeight - stop.y - 16;
  const lift = Math.min(115, Math.max(36, Math.hypot(dx, dy) * .16));
  document.body.classList.add('launching');
  pip.classList.add('is-flying');
  const flight = sprite.animate([
    { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.78)' },
    { transform: 'translate(' + dx * .52 + 'px,' + (dy * .5 - lift) + 'px) rotate(-12deg) scale(1.1)' },
    { transform: 'translate(0,-10px) scale(1.05)', offset: .88 },
    { transform: 'translate(0,0) scale(1)' },
  ], { duration: 660, easing: 'cubic-bezier(.26,.68,.3,1)' });
  const onMotionChange = event => { if (event.matches) flight.finish(); };
  reducedMotion.addEventListener('change', onMotionChange);
  flight.onfinish = () => {
    document.body.classList.remove('launching');
    pip.classList.remove('is-flying');
    reducedMotion.removeEventListener('change', onMotionChange);
  };
}
window.addEventListener('resize', () => draw(currentPoint));
window.screenDrawing.onPosition(draw);
