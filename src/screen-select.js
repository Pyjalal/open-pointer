const api = window.readerSelection;
const area = document.getElementById('selection-area');
const box = document.getElementById('selection-rect');
const toolbar = document.getElementById('selection-toolbar');
const status = document.getElementById('region-status');
const add = document.getElementById('region-add');
const done = document.getElementById('region-done');
const follow = document.getElementById('region-follow');
const form = document.getElementById('region-explain');
const question = document.getElementById('region-question');
const send = document.getElementById('region-send');
const params = new URLSearchParams(location.search);
const explaining = params.get('mode') === 'explain';
if (params.get('mode') === 'quick') {
  document.getElementById('selection-heading').textContent = 'Drag around the passage to summarize';
}
let start;
if (explaining) {
  document.getElementById('selection-heading').textContent = 'Drag around what you want explained';
  toolbar.querySelector('strong').textContent = 'Explain on screen';
  add.parentElement.hidden = true;
  form.hidden = false;
}
if (params.get('toolbar') === 'true') {
  area.hidden = true;
  toolbar.hidden = false;
  add.disabled = done.disabled = true;
}

function position(event) {
  return { x: Math.min(innerWidth, Math.max(0, event.clientX)), y: Math.min(innerHeight, Math.max(0, event.clientY)) };
}

function rectangle(end) {
  return {
    x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
    width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y),
  };
}

area.addEventListener('pointerdown', event => {
  if (event.button !== 0 || event.target.closest('.instruction')) return;
  start = position(event);
  if (event.isTrusted) area.setPointerCapture(event.pointerId);
});
area.addEventListener('pointermove', event => {
  if (!start) return;
  const { x, y, width, height } = rectangle(position(event));
  Object.assign(box.style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' });
  box.hidden = false;
});
area.addEventListener('pointerup', event => {
  if (!start) return;
  const { x, y, width, height } = rectangle(position(event));
  start = undefined;
  box.hidden = true;
  if (width < Math.max(30, innerWidth * .025) || height < Math.max(30, innerHeight * .025)) return;
  api.send('select', { x: x / innerWidth, y: y / innerHeight, width: width / innerWidth, height: height / innerHeight });
});
area.addEventListener('pointercancel', () => { start = undefined; box.hidden = true; });
document.addEventListener('keydown', event => { if (event.key === 'Escape') api.send('cancel'); });
document.getElementById('selection-cancel').onclick = () => api.send('cancel');
document.getElementById('region-cancel').onclick = () => api.send('cancel');
add.onclick = () => api.send('add');
done.onclick = () => api.send('finish');
follow.onclick = () => api.send('follow');
form.onsubmit = event => {
  event.preventDefault();
  if (!send.disabled) api.send('explain', question.value.trim());
};
api.onState(state => {
  area.hidden = true;
  toolbar.hidden = false;
  status.textContent = state.message;
  add.disabled = state.busy || state.full;
  done.disabled = state.busy || !state.count;
  follow.hidden = !state.canFollow || explaining;
  follow.disabled = !state.following && (state.busy || !state.count || state.full);
  follow.textContent = state.following ? 'Pause scroll capture' : 'Capture as I scroll';
  follow.setAttribute('aria-pressed', String(state.following));
  send.disabled = state.busy || !state.count;
});
