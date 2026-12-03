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
  saveSettings: call('settings-save'),
  displays: call('displays'),
  capture: call('capture'),
  clearCapture: call('clear-capture'),
  marker: call('marker'),
  desktopActivity: call('desktop-activity'),
  tour: call('tour'),
  float: call('float'),
  ask: call('ask'),
  transcribe: call('transcribe'),
  cancel: call('cancel'),
  taskState: call('tasks-state'),
  refreshTasks: call('tasks-refresh'),
  dismissTask: call('tasks-dismiss'),
  reviewGithub: call('github-review'),
  submitGithub: call('github-submit'),
  onFocusQuestion: callback => ipcRenderer.on('focus-question', () => callback()),
  onToggleDictation: callback => ipcRenderer.on('toggle-dictation', () => callback()),
  onAttachScreen: callback => ipcRenderer.on('attach-screen', () => callback()),
  onDesktopNotice: callback => ipcRenderer.on('desktop-notice', (_event, text) => callback(text)),
  onTaskState: callback => ipcRenderer.on('task-state', (_event, state) => callback(state)),
  onOpenTasks: callback => ipcRenderer.on('open-tasks', () => callback()),
});
