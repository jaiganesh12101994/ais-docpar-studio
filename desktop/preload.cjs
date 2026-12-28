const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('docparDesktop', {
  setTitleBar: (color) => ipcRenderer.send('title-bar', String(color)),
  readyToClose: (saved) => ipcRenderer.send('ready-to-close', saved === true),
});
