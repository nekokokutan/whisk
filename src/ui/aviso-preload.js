const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('aviso', { on: (fn) => ipcRenderer.on('aviso', (_e, i) => fn(i)), over: (on) => ipcRenderer.send('aviso-over', on), answer: (id, what) => ipcRenderer.send('aviso-answer', id, what) });
