const el = id => document.getElementById(id);
const api = window.pointer;
const question = el('question');
const messages = el('messages');
const display = el('display');
const settingsDialog = el('settings');
const settingsForm = el('settings-form');
const voice = window.openPointerSpeech({ onError: text => notify(text, true) });
let settings;
let attachment;
let lastCaptureId;
let captureBusy = false;
let chatBusy = false;
let streamedReply;
let recording;
let voiceState = 'idle';
let context = [];
let example = false;
let desktopActivity;
let connectionCheck = 0;

function notify(message = '', error = false) {
  const node = el('feedback');
  el('feedback-text').textContent = message;
  el('feedback-setup').hidden = !error || !/could not reach|api key|service rejected|no installed models/i.test(message);
  node.hidden = !message;
  node.classList.toggle('error', error);
}

function lockControls() {
  el('new-chat').disabled = chatBusy || voiceState !== 'idle' || captureBusy;
  el('settings-button').disabled = chatBusy || voiceState !== 'idle' || captureBusy;
  el('capture').disabled = chatBusy || voiceState !== 'idle' || captureBusy || !display.value;
  el('remove').disabled = chatBusy || captureBusy;
  el('example').disabled = chatBusy || voiceState !== 'idle' || captureBusy;
  el('desktop-tour').disabled = el('example').disabled;
  el('send').disabled = !settings || chatBusy || voiceState !== 'idle' || captureBusy || !question.value.trim();
  el('send').hidden = chatBusy || voiceState === 'transcribing';
  el('stop').hidden = !el('send').hidden;
  el('stop').disabled = false;
  el('record').disabled = chatBusy || captureBusy || ['requesting', 'transcribing'].includes(voiceState);
  el('record').setAttribute('aria-pressed', String(voiceState === 'recording'));
  el('record-label').textContent = voiceState === 'recording' ? 'Finish dictation' : 'Dictate';
  el('discard-recording').hidden = voiceState !== 'recording';
  question.readOnly = chatBusy;
  display.disabled = captureBusy;
  const activity = voiceState === 'recording' ? 'listening'
    : chatBusy || voiceState === 'transcribing' ? 'thinking' : 'idle';
  if (desktopActivity !== activity) {
    desktopActivity = activity;
    api.desktopActivity(activity).catch(onError);
  }
}

const cliLabels = { codex: 'Codex CLI', claude: 'Claude Code' };

function showChatProviderSettings() {
  const engine = settingsForm.elements.chatProvider.value;
  const cli = cliLabels[engine];
  el('chat-cli-settings').hidden = !cli;
  el('chat-api-settings').hidden = Boolean(cli);
  el('chat-cli-help').textContent = cli
    ? 'Uses the existing ' + cli + ' sign-in on this computer. Sign in with ' +
      (engine === 'codex' ? 'codex login' : 'claude auth login') + ' if needed.' : '';
}

function showVoiceProviderSettings() {
  const whisper = settingsForm.elements.voiceProvider.value === 'whisper';
  el('voice-local-settings').hidden = !whisper;
  el('voice-api-settings').hidden = whisper;
}

function applySettings() {
  const url = new URL(settings.chatUrl);
  const cli = cliLabels[settings.chatProvider];
  const local = !cli && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  const provider = el('provider-name');
  provider.textContent = cli || (local ? 'On this computer' : url.host);
  provider.parentElement.classList.toggle('remote', !local);
  provider.parentElement.title = cli ? (settings.cliModel || 'Default model') + ' · ' + cli : settings.chatModel + ' · ' + url.host;
  el('hotkey').querySelector('kbd').textContent = settings.shortcutAvailable ? 'Ctrl Alt P' : 'Unavailable';
  el('voice-hotkey').querySelector('kbd').textContent = settings.voiceShortcutAvailable ? 'Ctrl Alt D' : 'Unavailable';
  el('toolbar-hotkey').querySelector('kbd').textContent = settings.toolbarShortcutAvailable ? 'Ctrl Shift F6' : 'Unavailable';
  el('quick-ask-hotkey').querySelector('kbd').textContent = settings.quickAskShortcutAvailable ? 'Ctrl Shift F7' : 'Unavailable';
  el('read-hotkey').querySelector('kbd').textContent = settings.readShortcutAvailable ? 'Ctrl Shift F8' : 'Unavailable';
  el('explain-hotkey').querySelector('kbd').textContent = settings.explainShortcutAvailable ? 'Ctrl Shift F9' : 'Unavailable';
  el('float-button').hidden = !settings.floatingControls;
  el('dock-note').textContent = cli ? 'An attached screenshot is sent through ' + cli + ' when you send.' : local
    ? 'Your screenshot is shared with the local chat service when you send.'
    : 'Your screenshot is sent to ' + url.host + ' when you send.';
}

function openSettings() {
  if (!settings || settingsDialog.open) return;
  settingsForm.reset();
  for (const name of ['chatProvider', 'cliModel', 'chatUrl', 'chatModel', 'voiceProvider', 'voiceUrl', 'voiceModel',
    'whisperExecutable', 'whisperWeights', 'githubRepo', 'paperProvider']) {
    settingsForm.elements.namedItem(name).value = settings[name];
  }
  for (const name of ['readAloud', 'floatingControls', 'startCompact', 'autoPoint', 'trackDrawing', 'showCompanion', 'proactiveGithub', 'useMemory']) {
    settingsForm.elements.namedItem(name).checked = settings[name];
  }
  el('chat-clear').hidden = !settings.hasChatKey;
  el('voice-clear').hidden = !settings.hasVoiceKey;
  el('github-clear').hidden = !settings.hasGithubKey;
  el('paper-clear').hidden = !settings.hasPaperKey;
  el('settings-error').textContent = '';
  el('dock-position-status').hidden = true;
  settingsForm.elements.startCompact.disabled = !settingsForm.elements.floatingControls.checked;
  loadMemoryNotes().catch(() => {});
  const forget = el('memory-clear-button');
  delete forget.dataset.confirming;
  forget.textContent = 'Forget everything';
  resetConnectionCheck();
  showChatProviderSettings();
  showVoiceProviderSettings();
  settingsDialog.showModal();
  settingsForm.querySelector('.settings-scroll').scrollTop = 0;
}

function resetConnectionCheck() {
  connectionCheck++;
  el('chat-check-status').textContent = '';
  el('chat-models').replaceChildren();
}

function memoryStatus(message) {
  el('memory-status').textContent = message;
}

async function loadMemoryNotes() {
  const memory = await api.memoryGet();
  memoryStatus('');
  settingsForm.elements.memoryProfile.value = memory.profile;
  settingsForm.elements.memoryProject.value = memory.project;
}

async function saveMemoryNotes() {
  const control = el('memory-save-button');
  control.disabled = true;
  memoryStatus('Saving…');
  try {
    const memory = await api.memorySave({
      profile: settingsForm.elements.memoryProfile.value,
      project: settingsForm.elements.memoryProject.value,
    });
    settingsForm.elements.memoryProfile.value = memory.profile;
    settingsForm.elements.memoryProject.value = memory.project;
    memoryStatus('Saved.');
  } catch (error) {
    memoryStatus(error.message);
  } finally {
    control.disabled = false;
  }
}

async function clearMemoryNotes() {
  const control = el('memory-clear-button');
  if (control.dataset.confirming !== 'yes') {
    control.dataset.confirming = 'yes';
    control.textContent = 'Forget everything — confirm';
    memoryStatus('Choose again to permanently clear both notes.');
    return;
  }
  control.disabled = true;
  try {
    await api.memoryClear();
    await loadMemoryNotes();
    memoryStatus('Memory cleared.');
  } catch (error) {
    memoryStatus(error.message);
  } finally {
    delete control.dataset.confirming;
    control.textContent = 'Forget everything';
    control.disabled = false;
  }
}

function showModelCatalogStatus() {
  const models = [...el('chat-models').options];
  const selected = settingsForm.elements.chatModel.value.trim();
  el('chat-check-status').textContent = models.some(option => option.value === selected)
    ? 'Connected. The selected model is available.'
    : models.length ? 'Connected. Choose a listed model in the Model field.'
      : 'Connected. The service reported no installed models.';
}

async function checkChatConnection() {
  const fields = settingsForm.elements;
  const engine = fields.chatProvider.value;
  if (engine === 'api' && !fields.chatUrl.reportValidity()) return;
  const id = ++connectionCheck;
  const control = el('check-chat');
  const status = el('chat-check-status');
  control.disabled = true;
  status.textContent = 'Checking model availability…';
  try {
    const models = await api.checkChat({
      url: fields.chatUrl.value, engine,
      key: fields.chatKey.value, forget: fields.chatClear.checked,
    });
    if (id !== connectionCheck) return;
    if (models.status) {
      status.textContent = models.status;
      return;
    }
    el('chat-models').replaceChildren(...models.map(model => new Option(model, model)));
    showModelCatalogStatus();
  } catch (error) {
    if (id === connectionCheck) status.textContent = error.message;
  } finally {
    control.disabled = false;
  }
}

function setAttachment(next) {
  attachment = next;
  el('attachment').hidden = !next;
  el('context-name').textContent = next ? 'Screenshot attached' : 'Screen off';
  el('context-help').textContent = next ? 'Review or remove it before sending.' : 'Attach a screenshot when your question needs it.';
  el('display-name').textContent = next?.label ?? '';
  for (const id of ['preview-image', 'thumbnail']) {
    if (next) el(id).src = next.image;
    else el(id).removeAttribute('src');
  }
}

function scrollToLatest() {
  const viewport = el('viewport');
  viewport.scrollTop = viewport.scrollHeight;
}

async function speak(text) {
  await api.stopCardSpeech().catch(() => {});
  voice.play(text, { muted: settings?.mutedAutomation });
}

function button(label, callback) {
  const control = document.createElement('button');
  control.type = 'button';
  control.textContent = label;
  control.addEventListener('click', callback);
  return control;
}

async function pointAt(captureId, index = 0) {
  if (lastCaptureId !== captureId) throw new Error('This screenshot was replaced. Attach the current screen and ask again.');
  await api.marker(captureId, index);
  notify('Highlighted an approximate location. Capture again if your screen has changed.');
}

function addMessage(role, text, options = {}) {
  el('welcome').hidden = true;
  messages.parentElement.classList.add('active');
  const article = document.createElement('article');
  article.className = 'message ' + role;
  const author = document.createElement('span');
  author.className = 'author';
  author.textContent = role === 'user' ? 'You' : 'Pipdesk';
  if (options.sample) author.textContent += ' · Example';
  if (options.captureId && role === 'user') author.textContent += ' · Screenshot';
  if (role === 'assistant' && options.usedScreenText) author.textContent += ' · Answer from screen text';
  const body = document.createElement('p');
  body.className = 'body';
  body.textContent = text;
  article.append(author, body);
  if (options.progress) {
    article.setAttribute('aria-busy', 'true');
  } else if (role === 'assistant') {
    if (options.source?.text) {
      const quote = document.createElement('blockquote');
      quote.className = 'screen-source-quote';
      const label = document.createElement('strong');
      label.textContent = options.source.related ? 'Related passage' : 'Quoted from selection';
      quote.append(label, document.createElement('br'), options.source.text);
      article.append(quote);
    }
    const actions = document.createElement('div');
    actions.className = 'answer-actions';
    if (options.point && options.captureId) {
      const point = button(options.steps ? 'Start on-screen guide' : 'Point on screen', () => pointAt(options.captureId).catch(onError));
      point.className = 'point';
      point.title = options.point.label;
      actions.append(point);
    }
    if (options.captureId && (options.cameraGuide ?? window.openPointerGuides?.match(options.visualContext || ''))) {
      actions.append(button('Open 3D camera walkthrough', () => window.openPointerGuides.open()));
    }
    actions.append(button('Read aloud', () => speak(text)), button('Stop audio', () => voice.stop()));
    actions.append(button('Copy', async () => {
      try { await api.copyAnswer(text); notify('Answer copied.'); }
      catch { notify('Could not copy the answer.', true); }
    }));
    article.append(actions);
    if (options.steps) {
      const guide = document.createElement('ol');
      guide.className = 'guide-steps';
      for (const [index, location] of options.steps.entries()) {
        const item = document.createElement('li');
        const show = button(location.label, () => pointAt(options.captureId, index).catch(onError));
        show.title = 'Show step ' + (index + 1) + ' on screen';
        item.append(show);
        if (location.hint) {
          const description = document.createElement('p');
          description.textContent = location.hint;
          item.append(description);
        }
        guide.append(item);
      }
      article.append(guide);
    }
    if (options.followUps?.length) {
      const followUps = document.createElement('div');
      followUps.className = 'answer-actions follow-ups';
      followUps.setAttribute('aria-label', 'Suggested follow-up questions');
      for (const prompt of options.followUps) {
        followUps.append(button(prompt, () => {
          if (chatBusy || captureBusy || voiceState !== 'idle') return;
          if (question.value.trim()) return notify('Send or clear your current draft before using a follow-up.');
          question.value = prompt;
          question.focus();
          lockControls();
        }));
      }
      article.append(followUps);
    }
  }
  messages.append(article);
  scrollToLatest();
  return article;
}

function showWelcome() {
  messages.replaceChildren();
  messages.parentElement.classList.remove('active');
  el('welcome').hidden = false;
}

async function reloadDisplays() {
  const previous = display.value;
  const list = await api.displays();
  display.replaceChildren(...list.map(item => new Option(item.label, item.id)));
  display.value = list.find(item => item.id === previous)?.id || list.find(item => item.primary)?.id || '';
  lockControls();
}

function onError(error) {
  notify(error.message || 'Something went wrong.', true);
}

async function captureDisplay() {
  if (el('capture').disabled) return;
  captureBusy = true;
  const id = display.value;
  const label = display.selectedOptions[0]?.textContent || 'Display';
  lockControls();
  notify('Capturing ' + label + '…');
  try {
    const result = await api.capture(id);
    lastCaptureId = result.id;
    setAttachment({ ...result, label });
    notify();
    question.focus();
  } catch (error) {
    onError(error);
    await reloadDisplays();
  } finally {
    captureBusy = false;
    lockControls();
  }
}

async function sendQuestion(event) {
  event.preventDefault();
  if (el('send').disabled || !settings) return;
  const text = question.value.trim();
  const image = attachment;
  if (example) {
    showWelcome();
    example = false;
  }
  chatBusy = true;
  question.value = '';
  lockControls();
  notify('Waiting for ' + (cliLabels[settings.chatProvider] || settings.chatModel) + '…');
  const sent = addMessage('user', text, { captureId: image?.id });
  try {
    const answer = await api.ask(text, context, image?.id);
    streamedReply?.remove();
    context.push({ role: 'user', content: text }, { role: 'assistant', content: answer.text });
    context = context.slice(-10);
    addMessage('assistant', answer.text, { ...answer, captureId: image?.id });
    setAttachment(undefined);
    notify();
    if (settings.readAloud) speak(answer.text);
    if (settings.autoPoint && image && answer.point) pointAt(image.id).catch(onError);
  } catch (error) {
    streamedReply?.remove();
    sent.remove();
    if (!messages.childElementCount) showWelcome();
    question.value = text;
    if (error.message === 'Cancelled.') notify('Request stopped. Your draft is ready to edit.');
    else onError(error);
  } finally {
    streamedReply = undefined;
    chatBusy = false;
    lockControls();
    question.focus();
  }
}

async function startVoice() {
  if (el('record').disabled) return;
  if (voiceState === 'recording') {
    recording?.finish();
    return;
  }
  const wav = settings?.voiceProvider === 'whisper';
  if (!wav && !settings?.voiceUrl) {
    openSettings();
    settingsForm.elements.namedItem('voiceUrl').focus();
    return;
  }
  voice.stop();
  voiceState = 'requesting';
  lockControls();
  notify('Requesting microphone access…');
  try {
    await api.stopCardSpeech();
    recording = await window.openPointerMicrophone({ wav });
    voiceState = 'recording';
    lockControls();
    notify('Microphone on · Finish dictation when you’re ready (45 seconds max).');
    const bytes = await recording.result;
    if (!bytes) {
      notify('Recording discarded.');
      return;
    }
    voiceState = 'transcribing';
    lockControls();
    notify('Transcribing with ' + (wav ? 'local Whisper' : new URL(settings.voiceUrl).host) + '…');
    const transcript = await api.transcribe(bytes);
    question.value = [question.value.trim(), transcript].filter(Boolean).join(' ').slice(0, 6000);
    notify('Dictation added to your draft.');
  } catch (error) {
    if (voiceState === 'requesting') notify('Microphone unavailable. Check Windows microphone permissions or type your question.', true);
    else if (error.message === 'Cancelled.') notify('Dictation stopped.');
    else onError(error);
  } finally {
    recording = undefined;
    voiceState = 'idle';
    lockControls();
    question.focus();
  }
}

el('settings-button').onclick = openSettings;
el('provider-settings').onclick = openSettings;
el('feedback-setup').onclick = openSettings;
el('check-chat').onclick = checkChatConnection;
settingsForm.elements.chatProvider.addEventListener('change', () => {
  resetConnectionCheck();
  showChatProviderSettings();
});
settingsForm.elements.voiceProvider.addEventListener('change', showVoiceProviderSettings);
for (const field of ['chatUrl', 'chatKey', 'chatClear']) {
  settingsForm.elements.namedItem(field).addEventListener('input', resetConnectionCheck);
}
settingsForm.elements.chatModel.addEventListener('input', () => {
  if (el('chat-models').options.length) showModelCatalogStatus();
});
el('float-button').onclick = () => api.float().catch(onError);
el('memory-save-button').onclick = () => saveMemoryNotes();
el('memory-clear-button').onclick = () => clearMemoryNotes();
settingsForm.elements.floatingControls.addEventListener('change', () => {
  settingsForm.elements.startCompact.disabled = !settingsForm.elements.floatingControls.checked;
});
el('reset-dock-position').onclick = async () => {
  const status = el('dock-position-status');
  const control = el('reset-dock-position');
  control.disabled = true;
  try {
    await api.resetDockPosition();
    status.textContent = 'Strip moved to the bottom center.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    status.hidden = false;
    control.disabled = false;
  }
};
el('close-settings').onclick = () => settingsDialog.close();
settingsDialog.addEventListener('cancel', event => { if (el('save').disabled) event.preventDefault(); });
settingsForm.onsubmit = async event => {
  event.preventDefault();
  const data = new FormData(settingsForm);
  const clear = ['chatClear', 'voiceClear', 'githubClear', 'paperClear', 'readAloud', 'floatingControls', 'startCompact', 'autoPoint', 'trackDrawing', 'showCompanion', 'proactiveGithub', 'useMemory'];
  el('save').disabled = true;
  el('close-settings').disabled = true;
  el('settings-error').textContent = '';
  try {
    const oldChat = [settings.chatUrl, settings.chatModel, settings.chatProvider, settings.cliModel];
    settings = await api.saveSettings({ ...Object.fromEntries(data), ...Object.fromEntries(clear.map(name => [name, data.has(name)])) });
    applySettings();
    if (!el('feedback-setup').hidden && ([settings.chatUrl, settings.chatModel, settings.chatProvider, settings.cliModel].some((value, i) => value !== oldChat[i]) ||
        data.get('chatKey')?.trim() || data.has('chatClear'))) notify();
    if (!settings.readAloud) voice.stop();
    settingsDialog.close();
    question.focus();
  } catch (error) {
    el('settings-error').textContent = error.message;
  } finally {
    el('save').disabled = false;
    el('close-settings').disabled = false;
  }
};
el('capture').onclick = () => captureDisplay().catch(onError);
el('record').onclick = () => startVoice().catch(onError);
el('discard-recording').onclick = () => {
  if (voiceState === 'recording') recording?.finish(true);
};
el('preview').onclick = () => el('screen-preview').showModal();
el('remove').onclick = () => {
  setAttachment(undefined);
  lastCaptureId = undefined;
  api.clearCapture().catch(onError);
};
el('new-chat').onclick = () => {
  showWelcome();
  setAttachment(undefined);
  lastCaptureId = undefined;
  question.value = '';
  context = [];
  example = false;
  voice.stop();
  notify();
  api.clearCapture().catch(onError);
  lockControls();
  question.focus();
};
el('example').onclick = () => {
  example = true;
  addMessage('user', 'How do I freeze the first row in this spreadsheet?', { sample: true });
  addMessage('assistant', 'In Excel, open the View tab, then select Freeze Panes → Freeze Top Row. Scroll down to check that the headers stay visible.\n\nWith a screenshot attached, a vision model can also suggest a place to look on your display.', { sample: true });
};
el('desktop-tour').onclick = () => api.tour().catch(onError);
el('stop').onclick = () => {
  el('stop').disabled = true;
  api.cancel(chatBusy ? 'chat' : 'voice').catch(onError);
};
el('composer').onsubmit = sendQuestion;
question.addEventListener('input', lockControls);
question.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    el('composer').requestSubmit();
  }
});
document.querySelectorAll('[data-prompt]').forEach(control => {
  control.onclick = () => {
    question.value = control.dataset.prompt;
    question.focus();
    lockControls();
  };
});
api.onFocusQuestion(() => {
  if (!settingsDialog.open && !el('screen-preview').open) question.focus();
});
api.onAttachScreen(() => {
  if (!settingsDialog.open && !el('screen-preview').open) captureDisplay().catch(onError);
});
api.onDockExplanation(({ question: text, answer, id }) => {
  if (example) { showWelcome(); example = false; }
  if (el('papers').open) el('papers').close();
  lastCaptureId = id;
  addMessage('user', text, { captureId: id });
  addMessage('assistant', answer.text, { ...answer, captureId: id });
  context.push({ role: 'user', content: text }, { role: 'assistant', content: answer.text });
  context = context.slice(-10);
  if (settings?.readAloud) speak(answer.text);
});
api.onChatProgress(text => {
  if (!chatBusy) return;
  if (!streamedReply) streamedReply = addMessage('assistant', text, { progress: true });
  else streamedReply.querySelector('.body').textContent = text;
  scrollToLatest();
});
api.onDesktopNotice(message => notify(message, true));
api.onStopPanelSpeech(() => voice.stop());
api.onOpenModelSettings(openSettings);
api.onOpenVoiceSettings(() => {
  openSettings();
  settingsForm.elements.namedItem('voiceUrl').focus();
});
settingsDialog.addEventListener('close', () => api.modelSettingsClosed().catch(onError));
window.addEventListener('focus', () => reloadDisplays().catch(onError));
lockControls();
Promise.all([api.settings(), reloadDisplays()]).then(([initial]) => {
  settings = initial;
  applySettings();
  lockControls();
}).catch(onError);
