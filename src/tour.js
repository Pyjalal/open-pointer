const openButton = document.getElementById('open-checklist');
const pinButton = document.getElementById('pin-checklist');
const showHint = document.getElementById('show-hint');
const restart = document.getElementById('restart-tour');
const status = document.getElementById('tour-status');
let stage = 0;

function hint() {
  if (stage === 2) return window.pipTour.point(stage);
  requestAnimationFrame(() => {
    const target = (stage === 0 ? openButton : pinButton).getBoundingClientRect();
    window.pipTour.point(stage, {
      x: (target.x + target.width / 2) / innerWidth,
      y: (target.y + target.height / 2) / innerHeight,
    });
  });
}

function render() {
  openButton.disabled = stage !== 0;
  pinButton.disabled = stage !== 1;
  showHint.hidden = stage === 2;
  restart.hidden = stage !== 2;
  status.textContent = [
    'Follow Pip to open and pin the checklist.',
    'Checklist opened. Follow Pip to the pin button.',
    'Checklist pinned. You finished the tour.',
  ][stage];
  hint();
}

openButton.addEventListener('click', () => { stage = 1; render(); pinButton.focus(); });
pinButton.addEventListener('click', () => { stage = 2; render(); restart.focus(); });
showHint.addEventListener('click', hint);
restart.addEventListener('click', () => { stage = 0; render(); openButton.focus(); });
window.pipTour.onShow(hint);
window.pipTour.onError(() => { status.textContent = 'The screen hint could not open. Try again or use the checklist buttons.'; });
