const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('screenDrawing', {
  onPosition: callback => ipcRenderer.on('marker-position', (_event, point) => callback(point)),
});
