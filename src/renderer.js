const el = id => document.getElementById(id);
const api = window.pointer;
const question = el('question');
const messages = el('messages');
const display = el('display');
const settingsDialog = el('settings');
const settingsForm = el('settings-form');
const voice = window.speechSynthesis;
let settings;
let attachment;
let lastCaptureId;
let captureBusy = false;
let chatBusy = false;
let recording;
let discardRecording = false;
let voiceState = 'idle';
let context = [];
let example = false;
let desktopActivity;

function notify(message = '', error = false) {
  const node = el('feedback');
  node.textContent = message;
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

function applySettings() {
  const url = new URL(settings.chatUrl);
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  const provider = el('provider-name');
  provider.textContent = local ? 'On this computer' : url.host;
  provider.parentElement.classList.toggle('remote', !local);
  provider.parentElement.title = settings.chatModel + ' · ' + url.host;
  el('hotkey').querySelector('kbd').textContent = settings.shortcutAvailable ? 'Ctrl Alt P' : 'Unavailable';
  el('voice-hotkey').querySelector('kbd').textContent = settings.voiceShortcutAvailable ? 'Ctrl Alt D' : 'Unavailable';
  el('float-button').hidden = !settings.floatingControls;
  el('dock-note').textContent = local
    ? 'Your screenshot is shared with the local chat service when you send.'
    : 'Your screenshot is sent to ' + url.host + ' when you send.';
}

function openSettings() {
  if (!settings || settingsDialog.open) return;
  settingsForm.reset();
  for (const name of ['chatUrl', 'chatModel', 'voiceUrl', 'voiceModel', 'githubRepo']) {
    settingsForm.elements.namedItem(name).value = settings[name];
  }
  for (const name of ['readAloud', 'floatingControls', 'autoPoint', 'trackDrawing', 'showCompanion', 'proactiveGithub']) {
    settingsForm.elements.namedItem(name).checked = settings[name];
  }
  el('chat-clear').hidden = !settings.hasChatKey;
  el('voice-clear').hidden = !settings.hasVoiceKey;
  el('github-clear').hidden = !settings.hasGithubKey;
  el('settings-error').textContent = '';
  settingsDialog.showModal();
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

function speak(text) {
  const localVoice = voice?.getVoices().find(item => item.localService && item.lang.toLowerCase().startsWith('en')) ||
    voice?.getVoices().find(item => item.localService);
  if (!localVoice) return notify('No local speech voice is available in Windows.', true);
  voice.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = localVoice;
  utterance.onerror = event => {
    if (!['interrupted', 'canceled'].includes(event.error)) notify('Windows could not read this answer aloud.', true);
  };
  voice.speak(utterance);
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
  author.textContent = role === 'user' ? 'You' : 'Open Pointer';
  if (options.sample) author.textContent += ' · Example';
  if (options.captureId && role === 'user') author.textContent += ' · Screenshot';
  const body = document.createElement('p');
  body.className = 'body';
  body.textContent = text;
  article.append(author, body);
  if (role === 'assistant') {
    const actions = document.createElement('div');
    actions.className = 'answer-actions';
    if (options.point && options.captureId) {
      const point = button(options.steps ? 'Start on-screen guide' : 'Point on screen', () => pointAt(options.captureId).catch(onError));
      point.className = 'point';
      point.title = options.point.label;
      actions.append(point);
    }
    actions.append(button('Read aloud', () => speak(text)), button('Stop audio', () => voice?.cancel()));
    actions.append(button('Copy', async () => {
      try { await navigator.clipboard.writeText(text); notify('Answer copied.'); }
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
  notify('Waiting for ' + settings.chatModel + '…');
  const sent = addMessage('user', text, { captureId: image?.id });
  try {
    const answer = await api.ask(text, context, image?.id);
    context.push({ role: 'user', content: text }, { role: 'assistant', content: answer.text });
    context = context.slice(-10);
    addMessage('assistant', answer.text, { ...answer, captureId: image?.id });
    setAttachment(undefined);
    notify();
    if (settings.readAloud) speak(answer.text);
    if (settings.autoPoint && image && answer.point) pointAt(image.id).catch(onError);
  } catch (error) {
    sent.remove();
    if (!messages.childElementCount) showWelcome();
    question.value = text;
    if (error.message === 'Cancelled.') notify('Request stopped. Your draft is ready to edit.');
    else onError(error);
  } finally {
    chatBusy = false;
    lockControls();
    question.focus();
  }
}

async function startVoice() {
  if (el('record').disabled) return;
  if (voiceState === 'recording') {
    if (recording?.state === 'recording') recording.stop();
    return;
  }
  if (!settings?.voiceUrl) {
    openSettings();
    settingsForm.elements.namedItem('voiceUrl').focus();
    return;
  }
  voice?.cancel();
  voiceState = 'requesting';
  lockControls();
  notify('Requesting microphone access…');
  let stream;
  try {
    const mimeType = 'audio/webm;codecs=opus';
    if (!window.MediaRecorder?.isTypeSupported(mimeType)) throw new Error('WebM microphone recording is unavailable.');
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const recorder = new MediaRecorder(stream, { mimeType });
    recording = recorder;
    discardRecording = false;
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      clearTimeout(timer);
      stream.getTracks().forEach(track => track.stop());
      recording = undefined;
      if (discardRecording) {
        voiceState = 'idle';
        lockControls();
        notify('Recording discarded.');
        question.focus();
        return;
      }
      voiceState = 'transcribing';
      lockControls();
      notify('Transcribing with ' + new URL(settings.voiceUrl).host + '…');
      try {
        const bytes = await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer();
        const transcript = await api.transcribe(bytes);
        question.value = [question.value.trim(), transcript].filter(Boolean).join(' ').slice(0, 6000);
        notify('Dictation added to your draft.');
      } catch (error) {
        if (error.message === 'Cancelled.') notify('Dictation stopped.');
        else onError(error);
      } finally {
        voiceState = 'idle';
        lockControls();
        question.focus();
      }
    };
    recorder.onerror = () => notify('The microphone stopped unexpectedly.', true);
    recorder.start();
    const timer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 45000);
    voiceState = 'recording';
    lockControls();
    notify('Microphone on · Finish dictation when you’re ready (45 seconds max).');
  } catch {
    stream?.getTracks().forEach(track => track.stop());
    voiceState = 'idle';
    lockControls();
    notify('Microphone unavailable. Check Windows microphone permissions or type your question.', true);
  }
}

el('settings-button').onclick = openSettings;
el('float-button').onclick = () => api.float().catch(onError);
el('close-settings').onclick = () => settingsDialog.close();
settingsDialog.addEventListener('cancel', event => { if (el('save').disabled) event.preventDefault(); });
settingsForm.onsubmit = async event => {
  event.preventDefault();
  const data = new FormData(settingsForm);
  const clear = ['chatClear', 'voiceClear', 'githubClear', 'readAloud', 'floatingControls', 'autoPoint', 'trackDrawing', 'showCompanion', 'proactiveGithub'];
  el('save').disabled = true;
  el('close-settings').disabled = true;
  el('settings-error').textContent = '';
  try {
    settings = await api.saveSettings({ ...Object.fromEntries(data), ...Object.fromEntries(clear.map(name => [name, data.has(name)])) });
    applySettings();
    if (!settings.readAloud) voice?.cancel();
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
  if (recording?.state !== 'recording') return;
  discardRecording = true;
  recording.stop();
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
  voice?.cancel();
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
api.onToggleDictation(() => {
  if (!settingsDialog.open && !el('screen-preview').open) startVoice().catch(onError);
});
api.onAttachScreen(() => {
  if (!settingsDialog.open && !el('screen-preview').open) captureDisplay().catch(onError);
});
api.onDesktopNotice(message => notify(message, true));
window.addEventListener('focus', () => reloadDisplays().catch(onError));
lockControls();
Promise.all([api.settings(), reloadDisplays()]).then(([initial]) => {
  settings = initial;
  applySettings();
  lockControls();
}).catch(onError);
