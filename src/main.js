// Whisk: releases memory and cleans temporary files.
// Nothing runs by itself unless enabled; programs are never force-closed; the foreground program is never touched.
// Started by the installer or from Installed apps: opens only the setup window, apart from the app.
require('./core/erros'); // first of all: unexpected errors go to a file, never to a dialog
if (process.argv.some((a) => a === '--setup' || a.startsWith('--setup=') || a === '--setup-uninstall')) { require('./setup/main'); return; }
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, dialog, nativeImage, powerMonitor, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');

if (process.env.WHISK_DATA) app.setPath('userData', process.env.WHISK_DATA);
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
const DEV = !app.isPackaged || !!process.env.WHISK_DATA;
app.setAppUserModelId(DEV ? 'com.nekokokutan.whisk.dev' : 'com.nekokokutan.whisk');

const storeIO = require('./core/store');
const mem = require('./core/mem');
const games = require('./core/game');
const bg = require('./core/bg');
const updater = require('./core/updater');
const { fullscreen } = require('./fullscreen');

const NAME = 'Whisk';
// "Beta" badge next to the name: controlled by "beta" in package.json.
const BETA = require('../package.json').beta === true;
const OTHERS = require('./outros/apps.json');
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const FILE = () => path.join(app.getPath('userData'), 'whisk.json');
const TEST = !!process.env.WHISK_SHOT;
const log = (...a) => { if (DEV) console.log('[whisk]', ...a); };
const L = (pt, en) => (data.config.lang === 'en' ? en : pt);

let data = storeIO.DEFAULTS(), win = null, tray = null, quitting = false, busy = false, lastAuto = 0;
const icons = new Map();
const update = { info: null, busy: false, pct: -1, error: '', applied: '' };
let saveErr = false, conta = null;
const save = () => { try { storeIO.save(FILE(), data); saveErr = false; if (conta) conta.saved(); } catch (e) { saveErr = true; log('não gravou:', e.message); } };
async function iconOf(p) {
  if (icons.has(p)) return icons.get(p);
  try { await fs.promises.access(p); } catch { return ''; }
  let url = '';
  try { const i = await app.getFileIcon(p, { size: 'large' }); if (!i.isEmpty()) url = i.toDataURL(); } catch { /* no icon: the UI shows the initial */ }
  icons.set(p, url); return url;
}
// Cached icons return at once; the others load gradually and reach the UI later.
const iconWait = new Set();
function iconNow(p) {
  if (icons.has(p)) return icons.get(p);
  if (!iconWait.has(p)) { iconWait.add(p); iconOf(p).then((url) => { if (url && win && !win.isDestroyed()) win.webContents.send('icon', { path: p, url }); }).catch(() => {}).finally(() => iconWait.delete(p)); }
  return '';
}
// Helper processes, started on demand.
const quick = bg('memória'), disk = bg('limpeza'), trash = bg('lixeira'); // a large Recycle Bin takes long to empty: must not block the others
const tempArg = () => ({ test: TEST ? process.env.WHISK_TEMP || 'fora-do-padrao' : '' });
let topNow = [], topBusy = null, scanLast = null; // last result, shown until the new one arrives
const refreshTop = () => (topBusy = topBusy || quick.call('top').then((t) => { topNow = t; }).catch((e) => log('programas:', e.message)).finally(() => { topBusy = null; }));
// Drive where Windows is installed: asks only for the free space, reads no files.
async function sysDisk() {
  const d = /^[A-Z]:$/i.test(process.env.SystemDrive || '') ? process.env.SystemDrive.toUpperCase() : 'C:';
  try { const s = await fs.promises.statfs(d + '\\'), total = s.blocks * s.bsize, used = total - s.bavail * s.bsize; return { name: d, total, used, pct: total ? Math.round((used / total) * 100) : 0 }; } catch (e) { log('disco:', e.message); return null; }
}
async function snapshot() {
  const top = topNow.map((t) => ({ ...t, icon: iconNow(t.path) })); let usage = { total: 0, avail: 0, used: 0, pct: 0 };
  try { usage = mem.usage(); } catch (e) { log('memória:', e.message); }
  const closeList = data.config.closeList.map((a) => ({ ...a, icon: iconNow(a.path) }));
  return { version: app.getVersion(), beta: BETA, packaged: app.isPackaged, others: OTHERS.map((o) => ({ id: o.id, name: o.name, text: data.config.lang === 'en' ? o.en : o.pt })), updatedTo: updatedTo(), news: newsNow(), maximized: !!normal, config: data.config, usage, top, closeList, last: data.last, game: play.game() ? play.game().name : '', lastClean: data.lastClean, disk: await sysDisk(), busy, saveErr,
    update: update.info && { version: update.info.version, changes: data.config.lang === 'en' && update.info.changesEn.length ? update.info.changesEn : update.info.changes, busy: update.busy, applied: !!update.applied, pct: update.pct, error: update.error, skipped: data.config.skipped === update.info.version } };
}
async function push() { if (win && !win.isDestroyed()) win.webContents.send('state', await snapshot()); }

// ---------------------------------------------------------------- memory release
// only: tests touch just the given processes.
async function free({ auto = false, only = null, game = null } = {}) {
  if (busy) return null;
  busy = true; updateTray(); await push();
  try {
    // Skips the foreground program. With Whisk in front, skips the program used before it.
    const self = app.getAppMetrics().map((x) => x.pid), fg = mem.foreground(), spare = [game && game.path, fg.path, await quick.call('front', { self })].filter(Boolean), before = mem.usage();
    let closed = [];
    if (data.config.closeOn && data.config.closeList.length && !auto) { closed = await quick.call('askClose', { list: data.config.closeList, spare }); if (closed.length) await new Promise((r) => setTimeout(r, 1500)); }
    const r = await quick.call('trim', { spare, only, self });
    await new Promise((r2) => setTimeout(r2, 700));
    const after = mem.usage(), freed = Math.max(0, after.avail - before.avail);
    data.last = { at: Date.now(), freed, auto, game: game ? game.name : '', closed, asked: r.asked, before: before.pct, after: after.pct };
    save();
    return data.last;
  } finally { busy = false; updateTray(); await refreshTop(); await push(); }
}
// Automatic only when enabled, above the memory limit, at most every 10 minutes and never with a fullscreen game or video.
let autoGap = 10 * 60 * 1000;
function autoBeat() {
  if (!data.config.auto || busy || TEST || play.game() || Date.now() - lastAuto < autoGap) return;
  let u; try { u = mem.usage(); } catch { return; }
  if (u.pct < data.config.autoAt) return;
  // Any monitor counts; if it can't be determined, don't release.
  try { if (fullscreen(log, null, { rects: screen.getAllDisplays().map((d) => screen.dipToScreenRect(null, d.bounds)), onError: true })) return; } catch { return; }
  lastAuto = Date.now(); // Little gain: retry in an hour instead of every 10 minutes.
  free({ auto: true }).then((r) => { autoGap = (r && r.freed >= u.total * 0.03 ? 10 : 60) * 60 * 1000; }).catch((e) => log('auto:', e.message));
}

// Game mode, only when enabled: a game opens, memory is freed once (and the user's "Close along" list, if that is on). Then nothing else runs until it closes.
const play = games.follow({ foreground: () => mem.foreground() });
let gameOnly = null; // tests touch just the given processes
async function gameBeat() {
  if (!data.config.game || (TEST && !gameOnly)) return;
  let w = ''; try { w = play.see(); } catch (e) { return log('jogo:', e.message); }
  if (!w) return;
  if (w === 'start' && !busy) await free({ game: play.game(), only: gameOnly }).catch((e) => log('jogo:', e.message)); else await push();
}

// ---------------------------------------------------------------- UI actions
const SET = { lang: (v) => (v === 'en' ? 'en' : 'pt'), autoStart: Boolean, autoUpdate: Boolean, auto: Boolean, game: Boolean, closeOn: Boolean, autoAt: (v) => ([75, 85, 90].includes(+v) ? +v : 85) };
const fail = (pt, en) => Object.assign(new Error(L(pt, en)), { kind: 'user' });
const actions = {
  newsSeen: () => { data.config.news = ''; save(); },
  state: () => snapshot(),
  refresh: async () => { await refreshTop(); await push(); },
  free: async ({ only } = {}) => free({ only: TEST && Array.isArray(only) ? only : null }),
  openApps: async () => { const have = new Set(data.config.closeList.map((a) => mem.idOf(a.path))), out = []; for (const a of await quick.call('openApps')) if (!have.has(mem.idOf(a.path))) out.push({ ...a, icon: iconNow(a.path) }); return out; },
  closeAdd: async ({ path: p, name }) => {
    if (typeof p !== 'string' || !/\.exe$/i.test(p) || !path.isAbsolute(p)) throw fail('Escolha um programa (.exe).', 'Pick a program (.exe).');
    if (mem.SYSTEM.test(p)) throw fail('Esse é do Windows (ou o próprio Whisk) e não entra na lista.', 'That one belongs to Windows (or is Whisk itself) and cannot be listed.');
    if (data.config.closeList.some((a) => mem.idOf(a.path) === mem.idOf(p))) throw fail('Esse programa já está na lista.', 'That program is already on the list.');
    if (data.config.closeList.length >= 30) throw fail('A lista está cheia.', 'The list is full.');
    data.config.closeList.push({ path: p, name: String(name || path.basename(p).replace(/\.exe$/i, '')).slice(0, 60) });
    save(); updateTray(); await push(); return true;
  },
  closeBrowse: async () => {
    const r = await dialog.showOpenDialog(win, { title: L('Escolher programa', 'Choose a program'), properties: ['openFile'], filters: [{ name: L('Programas', 'Programs'), extensions: ['exe'] }] });
    return r.canceled || !r.filePaths[0] ? null : actions.closeAdd({ path: r.filePaths[0] });
  },
  closeRemove: async ({ path: p }) => { data.config.closeList = data.config.closeList.filter((a) => mem.idOf(a.path) !== mem.idOf(p)); save(); updateTray(); await push(); },
  // Cleanup: the last result shows at once; the Recycle Bin (fast) and temporary files (slow) arrive separately.
  scanLast: () => scanLast,
  bin: async () => { let b = null; try { b = await trash.call('bin'); } catch (e) { log('lixeira:', e.message); } b = b || { error: true }; scanLast = { ...scanLast, bin: b }; return b; },
  scan: async () => {
    if (disk.running('clean')) return null;
    if (disk.running('scan')) disk.cancel();
    try { const temp = await disk.call('scan', tempArg()); scanLast = { ...scanLast, temp }; return temp; } catch (e) { if (e.cancelled) return null; throw e; }
  },
  scanStop: () => { if (disk.running('scan') && !disk.running('clean')) disk.cancel(); }, // left the tab: stop reading the disk
  cleanTemp: async () => { if (disk.running('clean')) return null; if (disk.running('scan')) disk.cancel(); const r = await disk.call('clean', tempArg()); if (r.removed) { data.lastClean = { at: Date.now(), bytes: r.bytes }; save(); } if (scanLast) scanLast.temp = undefined; return r; },
  // Emptying the Recycle Bin can't be undone: the UI confirms first. Hidden tests never empty the real one.
  emptyBin: async () => { if (TEST) return true; const had = scanLast && scanLast.bin && scanLast.bin.bytes; if (!(await trash.call('emptyBin'))) throw fail('O Windows não deixou esvaziar a lixeira agora.', 'Windows did not allow emptying the bin right now.'); if (had) { data.lastClean = { at: Date.now(), bytes: had }; save(); } return true; },
  set: async ({ key, value }) => {
    if (!Object.hasOwn(SET, key)) throw new Error('Ajuste desconhecido.');
    data.config[key] = SET[key](value);
    if (key === 'game' && !data.config.game) play.stop();
    if (key === 'autoStart') applyAutoStart(); // written only on a user change: keeps what was set in Task Manager
    if (key === 'lang' || key === 'closeOn') updateTray();
    if (key === 'lang' && conta) conta.told(); // the account texts follow the language
    save(); await push();
  },
  checkUpdate: async () => { await checkUpdate(true); return update.info ? 'new' : updater.refused() ? 'refused' : 'none'; },
  skipUpdate: async () => { if (update.info) { data.config.skipped = update.info.version; save(); await push(); } },
  installUpdate: async () => { installUpdate(); },
  win: async ({ op, seen }) => {
    if (op === 'min') win.minimize();
    else if (op === 'max') toggleMax();
    else if (op === 'close') { if (seen) { data.config.seenTray = true; save(); } win.hide(); }
  },
  quit: async () => { quitting = true; app.quit(); },
  site: async () => { await shell.openExternal('https://github.com/nekokokutan/whisk'); },
  other: async ({ id }) => { const o = OTHERS.find((x) => x.id === id); if (o) await shell.openExternal(o.url); }, // the link always comes from our own list
};
ipcMain.handle('call', async (e, name, args) => {
  if (!win || e.sender !== win.webContents || !Object.hasOwn(actions, name)) return { ok: false, error: 'Ação desconhecida.' };
  try { return { ok: true, data: await actions[name](args || {}) }; } catch (err) {
    if (!err.kind) log('Erro em', name, err.stack || String(err));
    return { ok: false, error: err.kind ? err.message : L('Não deu certo. Tente de novo.', 'That did not work. Try again.'), kind: err.kind };
  }
});

// ---------------------------------------------------------------- updates
const updatedOnce = process.argv.includes('--updated');
const updatedTo = () => (updatedOnce && process.uptime() < 120 ? app.getVersion() : ''); // the UI shows it once; it may not have been ready to listen yet
updater.setLog((m) => log(m));
// "What's new" after an update, also when it updated by itself with nobody looking. Kept until the window is really open.
let fresh = null;
async function loadNews() {
  const c = data.config; if (!c.news) return; if (c.news !== app.getVersion()) { c.news = ''; return; }
  if (!fresh) { try { fresh = await updater.news('whisk', app.getVersion()); } catch (e) { log('novidades:', e.message); return; } if (!fresh) return; } // offline: next time the window opens
  push();
}
const newsNow = () => (fresh && data.config.news && win && !win.isDestroyed() && win.isVisible() ? (data.config.lang === 'en' && fresh.en.length ? fresh.en : fresh.pt) : null);
async function checkUpdate(manual) {
  if (update.busy) return;
  try { update.info = await updater.check('whisk', app.getVersion()); update.error = ''; } catch (e) { log('atualização:', e.message); if (manual) throw fail('Não consegui falar com o GitHub. Veja a internet e tente de novo.', 'Could not reach GitHub. Check your connection and try again.'); }
  await push();
}
// One click: downloads while the app stays in use, installs silently and reopens.
let tried = '';
function autoUpdate() {
  const c = data.config, st = { on: c.autoUpdate, version: update.info && update.info.version, skipped: c.skipped, tried, busy: update.busy, working: busy || !!play.game() || disk.running('clean') || trash.running('emptyBin'), idle: powerMonitor.getSystemIdleTime(), full: false };
  if (!updater.canAuto(st)) return;
  try { st.full = fullscreen(log, null, { rects: screen.getAllDisplays().map((d) => screen.dipToScreenRect(null, d.bounds)), onError: true }); } catch { st.full = true; }
  if (updater.canAuto(st)) { tried = st.version; installUpdate(true).catch((e) => log(e.message)); }
}
async function installUpdate(auto) {
  if (!update.info || update.busy) return;
  update.busy = true; update.error = ''; update.pct = 0; await push();
  try {
    const file = await updater.download(update.info, (p) => { update.pct = p; if (win && !win.isDestroyed()) win.webContents.send('update-pct', p); });
    save();
    if (TEST) { update.busy = false; update.applied = file; return push(); }
    // The user came back during the download: keep it ready and try again later.
    if (auto && powerMonitor.getSystemIdleTime() < 60) { update.busy = false; tried = ''; return push(); }
    data.config.quietBack = !!auto && !(win && !win.isDestroyed() && win.isVisible()); save(); // it was in the tray: reopen in the tray
    try { await updater.run(file, process.env.WHISK_DATA ? ['--updated', '/S'] : undefined); } catch (e) { update.busy = false; update.error = L('O Windows não deixou abrir o instalador. Nada foi alterado.', 'Windows did not allow the installer to open. Nothing was changed.'); log(e.message); return push(); }
    quitting = true; app.quit();
  } catch (e) { update.busy = false; update.error = L('Não consegui baixar a atualização. Nada foi alterado.', 'Could not download the update. Nothing was changed.'); log(e.message); await push(); }
}

// ---------------------------------------------------------------- window, tray, startup
// Shows the real state: the user may have changed it in Task Manager while the app was open.
function readAutoStart() { if (!DEV) data.config.autoStart = !!app.getLoginItemSettings({ path: process.execPath, args: ['--hidden'] }).executableWillLaunchAtLogin; }
function applyAutoStart() { if (!DEV) app.setLoginItemSettings({ openAtLogin: !!data.config.autoStart, path: process.execPath, args: ['--hidden'] }); }
function showWindow() {
  if (!win || win.isDestroyed()) return createWindow(true);
  if (win.isMinimized()) win.restore();
  readAutoStart(); win.show(); win.focus(); loadNews(); push(); refreshTop().then(push);
}
const GAP = 24, MIN = { w: 640, h: 520 };
let normal = null;
function toggleMax() {
  if (!win || win.isDestroyed()) return;
  if (normal) { win.setBounds(normal); normal = null; }
  else { normal = win.getBounds(); win.setBounds(screen.getDisplayMatching(normal).workArea); }
  push();
}
let rz = null;
ipcMain.on('rz', (e, m) => {
  if (!win || e.sender !== win.webContents || normal || !m) return;
  if (m.op === 'start' && /^[nsew]{1,2}$/.test(String(m.edge))) { rz = { edge: m.edge, b: win.getBounds(), p: screen.getCursorScreenPoint() }; return; }
  if (m.op === 'end') { rz = null; return; }
  if (m.op !== 'move' || !rz) return;
  const p = screen.getCursorScreenPoint(), dx = p.x - rz.p.x, dy = p.y - rz.p.y, b = { ...rz.b }, mw = MIN.w + 2 * GAP, mh = MIN.h + 2 * GAP;
  if (rz.edge.includes('e')) b.width = Math.max(mw, rz.b.width + dx);
  if (rz.edge.includes('s')) b.height = Math.max(mh, rz.b.height + dy);
  if (rz.edge.includes('w')) { b.width = Math.max(mw, rz.b.width - dx); b.x = rz.b.x + rz.b.width - b.width; }
  if (rz.edge.includes('n')) { b.height = Math.max(mh, rz.b.height - dy); b.y = rz.b.y + rz.b.height - b.height; }
  win.setBounds(b);
});
function createWindow(show) {
  const area = screen.getPrimaryDisplay().workArea; // small screen: the window opens fully inside it
  win = new BrowserWindow({ width: Math.max(MIN.w + 2 * GAP, Math.min(960 + 2 * GAP, area.width)), height: Math.max(MIN.h + 2 * GAP, Math.min(760 + 2 * GAP, area.height)), show: false, title: NAME, icon: ICON,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, maximizable: false,
    webPreferences: { preload: path.join(__dirname, 'ui', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.removeMenu();
  if (process.env.WHISK_DATA) { win.on('page-title-updated', (e) => e.preventDefault()); win.setTitle('Whisk (TESTE)'); }
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => { if (show) win.show(); });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    if (!data.config.seenTray && win.isVisible()) return win.webContents.send('ask-close');
    win.hide();
  });
  try { win.hookWindowMessage(0x00A3, () => toggleMax()); } catch (e) { log('sem dois cliques:', e.message); }
}
const willClose = () => { const n = data.config.closeOn ? data.config.closeList.length : 0; return n ? (n === 1 ? L('1 programa', '1 program') : L(`${n} programas`, `${n} programs`)) : ''; };
// From the tray the window is hidden: the result shows as a Windows notification.
async function trayFree() {
  let body; try { const r = await free(); if (!r) return; const gb = r.freed / 1073741824; body = r.freed < 50 * 1048576 ? L('Quase nada para liberar. É normal quando a memória não está cheia.', 'Almost nothing to free. That is normal when memory is not full.') : L(`Liberou ${gb.toFixed(1).replace('.', ',')} GB.`, `Freed ${gb.toFixed(1)} GB.`); } catch (e) { log(e.message); body = L('Não deu certo. Tente de novo.', 'That did not work. Try again.'); }
  if (!TEST && Notification.isSupported()) new Notification({ title: NAME, body, icon: ICON, silent: true }).show();
}
function updateTray() {
  if (!tray) return;
  tray.setToolTip(NAME);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: L(`Abrir o ${NAME}`, `Open ${NAME}`), click: showWindow },
    { label: busy ? L('Liberando…', 'Freeing…') : willClose() ? L(`Liberar memória e pedir para fechar ${willClose()}`, `Free memory and ask ${willClose()} to close`) : L('Liberar memória agora', 'Free memory now'), enabled: !busy, click: trayFree },
    { type: 'separator' },
    { label: L('Sair', 'Quit'), click: () => { quitting = true; app.quit(); } },
  ]));
}
app.on('second-instance', showWindow);
app.on('window-all-closed', () => { /* stays in the tray */ });
app.on('before-quit', () => { quitting = true; save(); });

app.whenReady().then(async () => {
  data = storeIO.load(FILE());
  // Language picked in the installer: applied once over the current one, then the note is deleted.
  try { const f = path.join(app.getPath('userData'), 'idioma'), l = fs.readFileSync(f, 'utf8').trim(); if (l === 'pt' || l === 'en') { data.config.lang = l; save(); } fs.unlinkSync(f); } catch { /* no note */ }
  if (updatedOnce) data.config.news = app.getVersion();
  if (!data.config.lang) data.config.lang = /^pt/i.test(app.getLocale()) ? 'pt' : 'en';
  const hidden = process.argv.includes('--hidden') || (data.config.quietBack && process.argv.includes('--updated')); data.config.quietBack = false;
  if (!process.env.WHISK_NO_TRAY) { try { tray = new Tray(nativeImage.createFromPath(ICON.replace(/png$/, 'ico'))); tray.on('click', showWindow); updateTray(); } catch (e) { log('sem bandeja:', e.message); } }
  createWindow(!hidden && !TEST);
  refreshTop().then(push);
  // A development copy never touches the real sign-in folder, which every app shares.
  if (app.isPackaged || process.env.WHISK_DATA) conta = require('./conta/conta-whisk').ligar({ app, win: () => (win && !win.isDestroyed() && !win.webContents.isDestroyed() ? win : null), data: () => data, defaults: storeIO.DEFAULTS, lang: () => data.config.lang, save, changed: () => { updateTray(); if (conta) conta.told(); push(); }, log, test: process.env.WHISK_DATA ? { url: process.env.CONTA_URL, dir: process.env.CONTA_DIR, pc: process.env.CONTA_PC } : null });
  if (conta) conta.start();
  readAutoStart();
  // An open window follows usage every 2 s; hidden, the app checks once a minute, and only with automatic cleanup on.
  setInterval(() => { if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) { try { win.webContents.send('tick', mem.usage()); } catch { /* keep the previous number */ } } }, 2000);
  setInterval(autoBeat, 60000);
  if (!TEST) setInterval(gameBeat, 5000); // with game mode off, returns at once
  if (!TEST) { setTimeout(loadNews, 3000); setTimeout(() => checkUpdate().catch(() => {}), 15000); setInterval(() => checkUpdate().catch(() => {}), 6 * 3600 * 1000); setInterval(autoUpdate, 60000); }
  if (TEST) require('./selftest')({ autoUpdate, gameTest: async (only) => { gameOnly = only; await gameBeat(); }, iconOf, app, win: () => win, actions, data: () => data, dir: process.env.WHISK_SHOT, quit: () => { quitting = true; app.quit(); } });
});
