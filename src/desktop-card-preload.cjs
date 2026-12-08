const { contextBridge, ipcRenderer } = require('electron');
const send = (action, value) => ipcRenderer.invoke('desktop-card-action', action, value);

contextBridge.exposeInMainWorld('desktopCard', {
  send,
  onData: callback => ipcRenderer.on('desktop-card-data', (_event, data) => callback(data)),
  onNotice: callback => ipcRenderer.on('desktop-card-notice', (_event, message) => callback(message)),
  onDictate: callback => ipcRenderer.on('desktop-card-dictate', () => callback()),
  onFullscreen: callback => ipcRenderer.on('desktop-card-fullscreen', (_event, active) => callback(active)),
  onStopSpeech: callback => ipcRenderer.on('desktop-card-stop-speech', () => callback()),
});
contextBridge.exposeInMainWorld('pointer', { openVisualGuideSource: () => send('camera-source') });
