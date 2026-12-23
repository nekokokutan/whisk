const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('app', {
  call: (name, args) => ipcRenderer.invoke('call', name, args),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onTick: (fn) => ipcRenderer.on('tick', (_e, s) => fn(s)),
  rz: (m) => ipcRenderer.send('rz', m),
  onAskClose: (fn) => ipcRenderer.on('ask-close', () => fn()),
  onDisk: (fn) => ipcRenderer.on('disk-tick', (_e, t) => fn(t)),
  onIcon: (fn) => ipcRenderer.on('icon', (_e, i) => fn(i)),
  onPct: (fn) => ipcRenderer.on('update-pct', (_e, p) => fn(p)),
});

contextBridge.exposeInMainWorld('contaCanto', { call: (fn, arg) => ipcRenderer.invoke('conta-canto', fn, arg), on: (fn) => ipcRenderer.on('conta-canto', (_e, s) => fn(s)) });

contextBridge.exposeInMainWorld('contaCopia', { call: (fn, arg) => ipcRenderer.invoke('conta-copia', fn, arg), on: (fn) => ipcRenderer.on('conta-copia', (_e, s) => fn(s)) });
