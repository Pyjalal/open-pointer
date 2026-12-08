const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('graphicWindow', {
  close: () => ipcRenderer.send('graphic-close'),
  ask: question => ipcRenderer.send('graphic-ask', question),
  onUpdate: callback => ipcRenderer.on('graphic-update', (_event, state) => callback(state)),
});
