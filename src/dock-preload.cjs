const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopDock', {
  act: action => ipcRenderer.send('dock-action', action),
  onState: callback => ipcRenderer.on('dock-state', (_event, state) => callback(state)),
  onKeyboardOpen: callback => ipcRenderer.on('dock-keyboard-open', () => callback()),
});
