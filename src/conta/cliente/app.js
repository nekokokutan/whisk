// Whole account in an Electron app: corner, sign-in window and settings copy. With no service address nothing turns on.
// ligarApp({ id, url, win, lang, letras, koffi, read, apply, check, empty, log, onState, test }) returns null or { client, conta, settings, start, saved }.
// saved(): call after every save of the app. test: { url, dir, pc, show }, only in test copies.
// In the preload: canto-preload.js and copia-preload.js. In the page: cartao.js, canto.js, copia-ui.js and <div id="conta">.
const { ipcMain } = require('electron');
const { createClient } = require('./conta'), { ligarConta } = require('./ligar'), { createSettings } = require('./ajustes');

function newer(a, b) { const n = (v) => String(v || 0).split('.').map((x) => parseInt(x, 10) || 0), [x, y] = [n(a), n(b)]; for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; }
function ligarApp({ id, url, win, lang, letras, koffi, read, apply, check, empty, hold, extra = () => ({}), title, feedbackAs, session, later, log = () => {}, onState = () => {}, test = null }) {
  url = (test && test.url) || url; if (!url || (test && !test.dir)) return null;
  const client = createClient({ app: id, url, koffi, ...(test ? { dir: test.dir, ...(test.pc ? { pc: test.pc } : {}) } : {}) });
  const view = () => ({ ...settings.state(), lang: lang(), ...extra() }), tell = () => { const w = win(); if (w && !w.isDestroyed() && w.webContents && !w.webContents.isDestroyed()) w.webContents.send('conta-copia', view()); };
  const settings = createSettings({ client, read, apply, check, empty, hold, log, onChange: () => tell() });
  const calls = { get: view, retry: () => { settings.run(); return view(); }, async answer(keep) { await settings.answer(keep); return view(); } };
  ipcMain.handle('conta-copia', async (e, fn, arg) => { const w = win(); if (!w || e.sender !== w.webContents || !Object.hasOwn(calls, fn)) return null; return calls[fn](arg); });
  let last = client.status().state;
  const conta = ligarConta({ client, win, lang, letras, title, feedbackAs, session, later, show: !test || test.show !== false, onChange: (s) => { if (s.state !== last) { last = s.state; settings.run(); onState(s); } } });
  return { client, conta, settings, start() { conta.start(); settings.start(); onState(client.status()); }, saved() { try { settings.changed(); } catch (e) { log('Conta:', e.message); } }, told() { conta.push(); tell(); } };
}
module.exports = { ligarApp, newer };
