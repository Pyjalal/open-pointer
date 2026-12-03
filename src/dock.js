const point = document.querySelector('[data-action=point]');
for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', () => window.desktopDock.act(button.dataset.action));
}
window.desktopDock.onState(({ hasLocation, markerVisible, nextStep, companion, activity, taskCount }) => {
  const label = markerVisible ? 'Dismiss marker' : 'Replay last marker';
  point.disabled = !hasLocation && !markerVisible;
  point.title = label;
  point.setAttribute('aria-label', label);
  point.classList.toggle('active', markerVisible);
  document.querySelector('[data-action=next]').disabled = !nextStep;
  const pip = document.querySelector('.pip');
  pip.hidden = !companion;
  pip.dataset.activity = activity;
  document.querySelector('.grip-fallback').hidden = companion;
  document.querySelector('.grip').title = { idle: 'Drag to move', listening: 'Microphone is recording', thinking: 'Preparing an answer' }[activity];
  const count = document.querySelector('#task-count');
  count.hidden = !taskCount;
  count.textContent = taskCount || '';
});
