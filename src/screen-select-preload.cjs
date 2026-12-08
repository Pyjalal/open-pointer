const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('readerSelection', {
  send: (action, region) => ipcRenderer.send('reader-selection', action, region),
  onState: callback => ipcRenderer.on('reader-selection-state', (_event, state) => callback(state)),
});
