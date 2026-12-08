const { contextBridge, ipcRenderer } = require('electron');

function call(channel) {
  return async (...args) => {
    const result = await ipcRenderer.invoke(channel, ...args);
    if (result.error) throw new Error(result.error);
    return result.value;
  };
}

// https://www.electronjs.org/docs/latest/tutorial/security
contextBridge.exposeInMainWorld('pointer', {
  settings: call('settings-get'),
  openPaperPdf: call('paper-open-pdf'),
  openPaperText: call('paper-open-text'),
  openPaperScreen: call('paper-screen'),
  highlightPaperExcerpt: call('paper-highlight'),
  openVisualGuideSource: call('visual-guide-source'),
  paperExcerpt: call('paper-excerpt'),
  askPaper: call('paper-ask'),
  copyAnswer: call('copy-answer'),
  checkChat: call('check-chat'),
  saveSettings: call('settings-save'),
  memoryGet: call('memory-get'),
  memorySave: call('memory-save'),
  memoryClear: call('memory-clear'),
  modelSettingsClosed: call('model-settings-closed'),
  onOpenModelSettings: callback => ipcRenderer.on('open-model-settings', () => callback()),
  onOpenVoiceSettings: callback => ipcRenderer.on('open-voice-settings', () => callback()),
  displays: call('displays'),
  capture: call('capture'),
  clearCapture: call('clear-capture'),
  marker: call('marker'),
  desktopActivity: call('desktop-activity'),
  tour: call('tour'),
  float: call('float'),
  resetDockPosition: call('reset-dock-position'),
  ask: call('ask'),
  transcribe: call('transcribe'),
  cancel: call('cancel'),
  stopCardSpeech: call('stop-card-speech'),
  taskState: call('tasks-state'),
  refreshTasks: call('tasks-refresh'),
  dismissTask: call('tasks-dismiss'),
  reviewGithub: call('github-review'),
  submitGithub: call('github-submit'),
  onFocusQuestion: callback => ipcRenderer.on('focus-question', () => callback()),
  onAttachScreen: callback => ipcRenderer.on('attach-screen', () => callback()),
  onDesktopNotice: callback => ipcRenderer.on('desktop-notice', (_event, text) => callback(text)),
  onStopPanelSpeech: callback => ipcRenderer.on('stop-panel-speech', () => callback()),
  onTaskState: callback => ipcRenderer.on('task-state', (_event, state) => callback(state)),
  onOpenTasks: callback => ipcRenderer.on('open-tasks', () => callback()),
  onReadScreen: callback => ipcRenderer.on('read-screen', (_event, result) => callback(result)),
  onDockExplanation: callback => ipcRenderer.on('dock-explanation', (_event, result) => callback(result)),
  onChatProgress: callback => ipcRenderer.on('chat-progress', (_event, text) => callback(text)),
});
