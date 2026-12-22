// Small card in the corner of the screen: a program stopped responding. Its own window, always on top, never takes keyboard focus.
const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const W = 400, H = 220, GAP = 8;
module.exports = function notice({ icon, log, answer }) {
  let win = null, now = null, bye = null;
  const spot = () => { const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; return { x: a.x + a.width - W - GAP, y: a.y + GAP, width: W, height: H }; };
  const mine = (e) => win && !win.isDestroyed() && e.sender === win.webContents;
  const drop = () => { clearTimeout(bye); bye = setTimeout(() => { if (win && !win.isDestroyed()) win.destroy(); win = null; }, 400); };
  ipcMain.on('aviso-over', (e, on) => { if (mine(e)) win.setIgnoreMouseEvents(!on, { forward: true }); });
  ipcMain.on('aviso-answer', (e, id, what) => { if (!mine(e) || !now || now.id !== id || !['wait', 'close', 'again'].includes(what)) return; now = null; drop(); Promise.resolve(answer(id, what)).catch((err) => log('aviso:', err.message)); });
  const api = {
    reopened: '',
    open: () => !!now,
    window: () => win,
    // { id, name, icon, lang, again: can be reopened, failed: Windows did not let it close }
    async show(info) {
      clearTimeout(bye); now = info; if (win && !win.isDestroyed()) win.destroy();
      const w = win = new BrowserWindow({ ...spot(), show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, focusable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: true, icon, title: 'Whisk',
        webPreferences: { preload: path.join(__dirname, 'ui', 'aviso-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
      w.setAlwaysOnTop(true, 'screen-saver'); w.setIgnoreMouseEvents(true, { forward: true });
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault());
      await w.loadFile(path.join(__dirname, 'ui', 'aviso.html')); if (w.isDestroyed()) return;
      w.webContents.send('aviso', info); w.showInactive();
      if (info.failed) setTimeout(() => api.hide(info.id), 8000);
    },
    // The program came back, closed, or the option was turned off.
    hide(id) { if (!now || (id !== undefined && now.id !== id)) return; now = null; if (win && !win.isDestroyed()) win.webContents.send('aviso', null); drop(); },
  };
  return api;
};
