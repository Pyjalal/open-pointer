const api = window.desktopCard;
const el = id => document.getElementById(id);
let cameraGuide;
let composing = false;
let canAsk = false;
let voiceState = 'idle';
let recording;
let fullscreen = false;
let voiceGeneration = 0;
let guide;
let guideBusy = false;
let guideError = false;
const follow = el('card-follow');
const form = el('card-follow-form');
const field = el('card-question');
const suggestions = el('card-suggestions');
const answerText = el('card-summary');
const expandAnswer = el('card-expand-answer');
const sourcePicker = el('card-source-picker');
const readAloud = el('card-read-aloud');
const playback = window.openPointerSpeech({
  onError: voiceStatus,
  onState: playing => {
    readAloud.textContent = playing ? 'Stop audio' : 'Read aloud';
    readAloud.setAttribute('aria-pressed', String(playing));
  },
});
let answer = {};
let answerExpanded = false;
const select = el('card-select');
const dictate = el('card-dictate');
const discardVoice = el('card-discard-voice');
const stepBack = el('card-guide-back');
const stepShow = el('card-guide-show');
const stepNext = el('card-guide-next');
const stepDisclosure = el('card-guide-disclosure');
const stepList = el('card-guide-list');
const reselect = el('card-reselect');
function voiceStatus(text) {
  const status = el('card-status');
  status.textContent = text;
  status.hidden = !text;
}
function renderGuide() {
  el('card-guide').hidden = !guide;
  if (!guide) return;
  const { index, steps } = guide;
  const { label, hint } = steps[index];
  el('card-guide-position').textContent = 'Step ' + (index + 1) + ' of ' + steps.length;
  el('card-guide-title').textContent = label;
  el('card-guide-hint').textContent = hint || '';
  el('card-guide-hint').hidden = !hint;
  stepBack.disabled = guideBusy || index === 0;
  stepNext.disabled = guideBusy || index + 1 >= steps.length;
  stepShow.disabled = reselect.disabled = guideBusy;
  reselect.hidden = !guideError;
  for (const [step, button] of [...stepList.querySelectorAll('button')].entries()) {
    if (step === index) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
    button.setAttribute('aria-disabled', String(guideBusy));
  }
}
function buildGuideList(steps) {
  stepDisclosure.open = false;
  stepList.replaceChildren(...steps.map(({ label }, index) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = () => guideAction('step', index);
    item.append(button);
    return item;
  }));
}
function guideNotice(message) {
  guideError = Boolean(message);
  const status = el('card-guide-status');
  status.textContent = message;
  status.hidden = !message;
  renderGuide();
  if (message && guide) fitContent();
}
function fitContent() {
  requestAnimationFrame(() => {
    const main = document.querySelector('main');
    const overflow = main.scrollHeight - main.clientHeight;
    if (overflow > 0) api.send('fit', innerHeight + overflow + 8).catch(() => {});
  });
}
function renderAnswer() {
  answerText.textContent = (answerExpanded ? answer.fullText : answer.text) || '';
  expandAnswer.hidden = !answer.fullText;
  expandAnswer.setAttribute('aria-expanded', String(answerExpanded));
  expandAnswer.textContent = answerExpanded ? 'Show short answer' : 'Show full answer';
}
function speechText(data) {
  return data.canAsk && !data.working && !data.canRetry ? (data.fullText || data.text) : '';
}
readAloud.onclick = async () => {
  if (playback.playing) {
    playback.stop();
    return;
  }
  const text = speechText(answer);
  if (!text || voiceState !== 'idle' || fullscreen) return;
  voiceStatus('');
  await api.send('speech-start').catch(() => {});
  if (text === speechText(answer) && voiceState === 'idle' && !fullscreen) playback.play(text, { muted: answer.muted });
};
api.onStopSpeech(playback.stop);
window.addEventListener('pagehide', playback.stop);
expandAnswer.onclick = async () => {
  answerExpanded = !answerExpanded;
  renderAnswer();
  await api.send('answer-expanded', answerExpanded).catch(() => {});
  fitContent();
};
async function guideAction(action, index) {
  if (guideBusy || !guide) return;
  guideBusy = true;
  if (action === 'step') guideNotice('');
  renderGuide();
  try { await api.send(action, index); }
  catch (error) { guideNotice(error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')); }
  finally {
    guideBusy = false;
    renderGuide();
  }
}
stepBack.onclick = () => guideAction('step', guide.index - 1);
stepNext.onclick = () => guideAction('step', guide.index + 1);
stepShow.onclick = () => guideAction('step', guide.index);
reselect.onclick = () => guideAction('reselect');
stepDisclosure.ontoggle = () => { if (stepDisclosure.open) fitContent(); };
sourcePicker.onchange = () => api.send('evidence', Number(sourcePicker.value)).catch(error => voiceStatus(error.message));
api.onNotice(guideNotice);
function syncVoiceControls() {
  const active = voiceState !== 'idle';
  dictate.hidden = !(composing || canAsk) || form.hidden;
  dictate.disabled = active && voiceState !== 'recording';
  dictate.textContent = voiceState === 'recording' ? 'Finish dictation' : 'Dictate';
  dictate.setAttribute('aria-pressed', String(voiceState === 'recording'));
  discardVoice.hidden = dictate.hidden || !['recording', 'transcribing'].includes(voiceState);
  discardVoice.textContent = voiceState === 'transcribing' ? 'Stop dictation' : 'Discard recording';
  form.querySelector('button[type=submit]').disabled = active;
  select.disabled = active;
  el('card-details').disabled = active;
  el('card-brief').disabled = active;
  el('card-paper').disabled = active;
  el('card-more-views').disabled = active || Boolean(answer.working);
  readAloud.disabled = active;
  follow.disabled = active;
}
function setVoiceState(state) {
  voiceState = state;
  syncVoiceControls();
  const activity = state === 'recording' ? 'listening' : state === 'transcribing' ? 'thinking' : 'idle';
  api.send('voice-state', activity).catch(() => {});
}
async function startDictation() {
  if (!(composing || canAsk) || fullscreen) return;
  if (voiceState === 'recording') {
    recording?.finish();
    return;
  }
  if (voiceState !== 'idle') return;
  playback.stop();
  toggleFollowup(true);
  const generation = voiceGeneration;
  setVoiceState('requesting');
  try {
    const voice = await api.send('voice-config');
    if (!voice || generation !== voiceGeneration) return;
    voiceStatus('Requesting microphone access…');
    recording = await window.openPointerMicrophone(voice);
    if (generation !== voiceGeneration) recording.finish(true);
    else {
      setVoiceState('recording');
      voiceStatus('Microphone on. Finish within 45 seconds.');
    }
    const bytes = await recording.result;
    if (!bytes || generation !== voiceGeneration) {
      voiceStatus('Recording discarded.');
      return;
    }
    setVoiceState('transcribing');
    voiceStatus('Transcribing with ' + voice.label + '…');
    const transcript = await api.send('transcribe', bytes);
    field.value = [field.value.trim(), transcript].filter(Boolean).join(' ').slice(0, field.maxLength);
    field.dispatchEvent(new Event('input'));
    voiceStatus('Dictation added to your question.');
  } catch (error) {
    const message = error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');
    if (message === 'Cancelled.') voiceStatus('Dictation stopped.');
    else if (error.name === 'NotAllowedError' || error.name === 'NotFoundError') voiceStatus('Microphone unavailable. Check Windows microphone access.');
    else voiceStatus(message);
  } finally {
    recording = undefined;
    setVoiceState('idle');
    field.focus();
  }
}
dictate.onclick = startDictation;
api.onDictate(startDictation);
api.onFullscreen(active => {
  fullscreen = active;
  if (!active) return;
  playback.stop();
  voiceGeneration++;
  if (voiceState === 'requesting' || voiceState === 'recording') recording?.finish(true);
});
discardVoice.onclick = () => {
  if (voiceState === 'recording') recording?.finish(true);
  if (voiceState === 'transcribing') api.send('cancel-voice').catch(error => voiceStatus(error.message));
};
field.addEventListener('input', () => {
  select.textContent = field.value.trim() ? 'Select area and send' : 'Select area';
});
function toggleFollowup(open) {
  form.hidden = !open;
  follow.setAttribute('aria-expanded', String(open));
  syncVoiceControls();
  if (open) {
    field.focus();
    fitContent();
  }
}
function renderSuggestions(prompts) {
  suggestions.hidden = !prompts.length;
  const existing = [...suggestions.children];
  if (existing.length === prompts.length && existing.every((button, index) => button.textContent === prompts[index])) return;
  suggestions.replaceChildren(...prompts.map(prompt => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = prompt;
    button.setAttribute('aria-controls', form.id);
    button.onclick = () => {
      if (field.value.trim() && field.value !== prompt) {
        voiceStatus('Your draft is still here. Clear it to use this suggestion.');
      } else {
        voiceStatus('');
        field.value = prompt;
        field.dispatchEvent(new Event('input'));
      }
      toggleFollowup(true);
    };
    return button;
  }));
}
follow.onclick = () => toggleFollowup(form.hidden);
field.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  form.requestSubmit();
});
form.onsubmit = event => {
  event.preventDefault();
  if (voiceState !== 'idle') return;
  const question = field.value.trim();
  if (!question) return;
  field.value = '';
  field.dispatchEvent(new Event('input'));
  voiceStatus('');
  toggleFollowup(false);
  api.send('ask', question).catch(error => {
    if (!field.value) {
      field.value = question;
      field.dispatchEvent(new Event('input'));
      toggleFollowup(true);
    }
    voiceStatus(error.message);
  });
};
select.onclick = async () => {
  if (voiceState !== 'idle') return;
  select.disabled = true;
  try {
    await api.send('select', field.value.trim());
  } catch (error) {
    el('card-status').textContent = error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');
    el('card-status').hidden = false;
  } finally {
    syncVoiceControls();
  }
};

for (const action of ['close', 'source', 'paper', 'brief', 'reading-guide', 'more-views', 'details', 'stop', 'retry', 'setup']) {
  el('card-' + action).onclick = async () => {
    const status = el('card-status');
    status.hidden = true;
    try { await api.send(action); }
    catch (error) { status.textContent = error.message.replace(/^Error invoking remote method '[^']+': Error: /, ''); status.hidden = false; }
  };
}

api.onData(data => {
  const startsComposing = data.composing && !composing;
  composing = Boolean(data.composing);
  canAsk = Boolean(data.canAsk);
  if (data.guide && !guide) buildGuideList(data.guide.steps);
  guide = data.guide;
  if (!guide) guideError = false;
  renderGuide();
  el('card-kind').textContent = data.usedScreenText ? 'Answer from screen text'
    : data.kind === 'paper' ? (data.hasBrief ? 'Paper answer' : 'Paper brief')
      : data.title === 'Ask Pipdesk' ? 'Pipdesk' : 'On-screen explanation';
  const title = el('card-title');
  title.dataset.answerTitle = data.title;
  if (el('card-preview').hidden) title.textContent = data.title;
  if (data.fullText !== answer.fullText) answerExpanded = false;
  if (speechText(data) !== speechText(answer)) playback.stop();
  answer = data;
  renderAnswer();
  readAloud.hidden = !speechText(data);
  const sourceChoices = data.sourceChoices || [];
  el('card-citation').hidden = !data.source?.text;
  el('card-source-caption').textContent = data.source?.related ? 'Related passage'
    : sourceChoices.length === 1 ? sourceChoices[0] : 'Quoted from selection';
  el('card-source-quote').textContent = data.source?.text || '';
  sourcePicker.hidden = sourceChoices.length < 2;
  if (sourceChoices.length !== sourcePicker.options.length ||
      sourceChoices.some((name, index) => name !== sourcePicker.options[index].text)) {
    sourcePicker.replaceChildren(...sourceChoices.map((name, index) => new Option(name, String(index))));
  }
  sourcePicker.value = String(data.sourceIndex ?? 0);
  const sourceButton = el('card-source');
  sourceButton.hidden = !data.hasSource;
  sourceButton.textContent = data.sourceLabel || 'Highlight source';
  el('card-preview-open').hidden = !data.hasPreview || (data.working && !data.readingGuideOpen);
  el('card-paper').hidden = !data.hasPaper;
  const readingGuide = el('card-reading-guide');
  readingGuide.hidden = !data.hasReadingGuide;
  readingGuide.textContent = data.readingGuideOpen ? 'Hide reading guide' : 'Reading guide';
  readingGuide.setAttribute('aria-expanded', String(Boolean(data.readingGuideOpen)));
  el('card-brief').hidden = !data.hasBrief || Boolean(data.working);
  el('card-more-views').hidden = !data.hasMore;
  el('card-details').hidden = !data.hasDetails;
  select.hidden = !composing || data.hasSelection;
  el('card-stop').hidden = !data.working;
  el('card-retry').hidden = !data.canRetry;
  el('card-setup').hidden = !data.needsSetup;
  follow.hidden = !canAsk;
  follow.textContent = data.kind === 'paper' && !data.hasBrief ? 'Ask about this passage' : 'Ask a follow-up';
  renderSuggestions(canAsk ? data.followUps || [] : []);
  if (startsComposing) {
    if (typeof data.draft === 'string') {
      field.value = data.draft;
      field.dispatchEvent(new Event('input'));
    }
    toggleFollowup(true);
  }
  if (follow.hidden && !composing) toggleFollowup(false);
  form.querySelector('button[type=submit]').textContent = data.retrying ? 'Retry question' : 'Send';
  form.querySelector('label').textContent = composing || !data.hasSelection ? 'Your question' : 'Question about this selection';
  const retry = el('card-retry');
  retry.textContent = data.retryLabel || (!data.hasBrief && (data.hasSelection || data.kind === 'paper')
    ? 'Retry selection' : 'Retry question');
  el('card-summary').setAttribute('aria-busy', String(Boolean(data.working)));
  const stage = el('card-camera');
  stage.hidden = data.kind !== 'camera';
  if (!stage.hidden) {
    cameraGuide ||= window.openPointerGuides.mount(stage);
    if (Number.isInteger(data.cameraStep)) cameraGuide.selectStep(data.cameraStep);
  }
  syncVoiceControls();
  if (startsComposing && data.dictate) void startDictation();
  if (data.source?.text || data.guide || data.followUps?.length) fitContent();
});
