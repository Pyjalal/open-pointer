const point = document.querySelector('[data-action=point]');
const strip = document.getElementById('dock-strip');
const controls = document.getElementById('dock-controls');
const activityLabel = {
  listening: 'Microphone is recording',
  transcribing: 'Transcribing dictation',
  thinking: 'Preparing an answer',
};
let collapseTimer;
let keyboardOpen = false;
function markKeyboardFocus(button) {
  controls.querySelector('.keyboard-focus')?.classList.remove('keyboard-focus');
  if (keyboardOpen && button?.matches('#dock-controls button')) button.classList.add('keyboard-focus');
}
function setKeyboardOpen(open) {
  keyboardOpen = open;
  markKeyboardFocus(document.activeElement);
}
controls.addEventListener('focusin', event => markKeyboardFocus(event.target));
controls.addEventListener('pointerdown', () => setKeyboardOpen(false));
function setExpanded(expanded) {
  clearTimeout(collapseTimer);
  window.desktopDock.act(expanded ? 'expand' : 'collapse');
}
function enabledControls() {
  return [...controls.querySelectorAll('button:not(:disabled)')];
}
function focusControl(button = enabledControls()[0]) {
  button?.focus();
  markKeyboardFocus(document.activeElement);
}
function enterKeyboardMode() {
  clearTimeout(collapseTimer);
  setKeyboardOpen(true);
  if (!controls.hidden) focusControl();
}
function releaseKeyboard() {
  clearTimeout(collapseTimer);
  setKeyboardOpen(false);
  window.desktopDock.act('release-keyboard');
}
strip.addEventListener('pointerenter', () => setExpanded(true));
strip.addEventListener('click', event => {
  if (event.detail === 0) enterKeyboardMode();
  else setKeyboardOpen(false);
  setExpanded(true);
});
document.body.addEventListener('pointerenter', () => clearTimeout(collapseTimer));
document.body.addEventListener('pointerleave', () => {
  if (!keyboardOpen) collapseTimer = setTimeout(() => setExpanded(false), 220);
});
window.addEventListener('blur', () => {
  if (!keyboardOpen) return;
  setKeyboardOpen(false);
  setExpanded(false);
});
window.desktopDock.onKeyboardOpen(enterKeyboardMode);
document.addEventListener('keydown', event => {
  if (controls.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    releaseKeyboard();
    return;
  }
  const buttons = enabledControls();
  const index = buttons.indexOf(event.target);
  let next;
  switch (event.key) {
    case 'ArrowLeft': next = index < 1 ? buttons.length - 1 : index - 1; break;
    case 'ArrowRight': next = (index + 1) % buttons.length; break;
    case 'Home': next = 0; break;
    case 'End': next = buttons.length - 1; break;
    case 'Tab': next = index + (event.shiftKey ? -1 : 1); break;
    default: return;
  }
  event.preventDefault();
  if (next < 0 || next >= buttons.length) {
    releaseKeyboard();
    return;
  }
  clearTimeout(collapseTimer);
  setKeyboardOpen(true);
  focusControl(buttons[next]);
});
for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', () => window.desktopDock.act(button.dataset.action));
}
window.desktopDock.onState(({ hasLocation, markerVisible, nextStep, companion, activity, taskCount, explaining, dictating, expanded, stripCenter }) => {
  const wasHidden = controls.hidden;
  const focused = document.activeElement;
  controls.hidden = !expanded;
  if (!expanded && !wasHidden) setKeyboardOpen(false);
  strip.style.left = stripCenter + 'px';
  strip.dataset.activity = activity;
  const status = activityLabel[activity];
  strip.setAttribute('aria-label', status ? 'Expand Pipdesk. ' + status : 'Expand Pipdesk');
  strip.title = status || 'Pipdesk';
  strip.setAttribute('aria-expanded', String(expanded));
  const label = markerVisible ? 'Dismiss marker' : 'Replay last marker';
  point.disabled = !hasLocation && !markerVisible;
  point.title = label;
  point.setAttribute('aria-label', label);
  point.classList.toggle('active', markerVisible);
  document.querySelector('[data-action=next]').disabled = !nextStep;
  if (expanded && keyboardOpen && (wasHidden || focused?.disabled)) focusControl();
  const explain = document.querySelector('[data-action=explain]');
  explain.textContent = explaining ? 'Stop' : 'Explain';
  explain.title = explaining ? 'Stop the current explanation' : 'Select an area and get an explanation';
  const dictate = document.querySelector('[data-action=dictate]');
  dictate.textContent = dictating ? 'Finish' : 'Dictate';
  dictate.setAttribute('aria-pressed', String(Boolean(dictating)));
  const pip = document.querySelector('.pip');
  pip.hidden = !companion;
  pip.dataset.activity = activity === 'transcribing' ? 'thinking' : activity;
  document.querySelector('.grip-fallback').hidden = companion;
  document.querySelector('.grip').title = status || 'Drag to move';
  const count = document.querySelector('#task-count');
  count.hidden = !taskCount;
  count.textContent = taskCount || '';
});
