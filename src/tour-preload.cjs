const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pipTour', {
  point: (index, position) => ipcRenderer.send('tour-point', index, position),
  onShow: callback => ipcRenderer.on('tour-show', () => callback()),
  onError: callback => ipcRenderer.on('tour-error', () => callback()),
});
