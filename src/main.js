// Whisk: releases memory and cleans temporary files.
// Nothing runs by itself unless enabled; programs are never force-closed; games, recordings and live streams are never touched.
// Started by the installer or from Installed apps: opens only the setup window, apart from the app.
require('./core/erros'); // first of all: unexpected errors go to a file, never to a dialog
if (process.argv.some((a) => a === '--setup' || a.startsWith('--setup=') || a === '--setup-uninstall')) { require('./setup/main'); return; }
if (process.argv.includes('--fundo')) { let c = 9; try { c = require('./core/fundo').run(); } catch { /* 9 = could not */ } process.exit(c); } // elevated copy: one job, no window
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
const history = require('./core/history');
const updater = require('./core/updater'), reader = require('./core/leitor');
const { fullscreen } = require('./fullscreen');
const notice = require('./aviso'), uso = require('./core/uso'), hotWatch = require('./core/quente'), { createIcons } = require('./conta/cliente/icones');

const NAME = 'Whisk';
// "Beta" badge next to the name: controlled by "beta" in package.json.
const BETA = require('../package.json').beta === true;
const OTHERS = require('./outros/apps.json');
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const FILE = () => path.join(app.getPath('userData'), 'whisk.json'), PAST = () => path.join(app.getPath('userData'), 'historico.json');
const TEST = !!process.env.WHISK_SHOT;
// Test copy driven by hand (WHISK_SHOT=livre): sees and touches only the given processes.
const FREE_TEST = TEST && process.env.WHISK_SHOT === 'livre', ONLY = FREE_TEST ? String(process.env.WHISK_ONLY || '').split(',').map(Number).filter(Boolean) : null;
const log = (...a) => { if (DEV) console.log('[whisk]', ...a); };
const L = (pt, en) => (data.config.lang === 'en' ? en : pt);

const USE = () => path.join(app.getPath('userData'), 'uso.json');
// pics: a small icon of each program in the history, for when it is not installed
let use = null, useNow = null, pics = null; const meter = uso.meter();
let data = storeIO.DEFAULTS(), past = history.blank(), win = null, tray = null, quitting = false, busy = false, lastAuto = 0;
const icons = new Map();
const update = { info: null, busy: false, pct: -1, error: '', applied: '' };
let saveErr = false, conta = null;
const save = () => { try { storeIO.save(FILE(), data); saveErr = false; if (conta) conta.saved(); } catch (e) { saveErr = true; log('não gravou:', e.message); } };
const keepPast = () => { try { history.save(PAST(), past); if (use) uso.save(USE(), use); if (pics) pics.save(); } catch (e) { log('histórico:', e.message); } };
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
const quick = bg('memória'), disk = bg('limpeza', (t) => { if (win && !win.isDestroyed()) win.webContents.send('disk-tick', t); }), trash = bg('lixeira'), search = bg('arquivos'), ask7 = bg('permissão'); let deepOn = false; // a large Recycle Bin takes long to empty: must not block the others
const tempArg = () => ({ test: TEST ? process.env.WHISK_TEMP || 'fora-do-padrao' : '', strong: data.config.deep });
let topNow = [], topBusy = null, scanLast = null; // last result, shown until the new one arrives
const refreshTop = () => (topBusy = topBusy || quick.call('top', { only: ONLY }).then((t) => { topNow = t; }).catch((e) => log('programas:', e.message)).finally(() => { topBusy = null; }));
// Test folder: the programs Windows would remember come from whisk-teste-*/sobras-teste.json, paths inside the folder (or on a drive that is not there).
const leftTest = (t) => { const at = (p) => (path.isAbsolute(p) && !fs.existsSync(path.parse(p).root) ? p : path.join(t, p)); try { const j = JSON.parse(fs.readFileSync(path.join(t, 'sobras-teste.json'), 'utf8')); return { installed: j.installed, ran: j.ran.map(at), about: Object.fromEntries(Object.entries(j.about || {}).map(([k, v]) => [at(k), v])) }; } catch { return { installed: ['Outro'], ran: [at('Local\\Programs\\Fotolab\\fotolab.exe')] }; } };
let found = null, trashing = false; const listed = (p) => typeof p === 'string' && !!found && [found.big, found.old, found.left, ...found.same].some((l) => l.some((f) => f.path === p)); // only what the search showed can be opened or thrown away
// Drive where Windows is installed: asks only for the free space, reads no files.
async function sysDisk() {
  const d = /^[A-Z]:$/i.test(process.env.SystemDrive || '') ? process.env.SystemDrive.toUpperCase() : 'C:';
  try { const s = await fs.promises.statfs(d + '\\'), total = s.blocks * s.bsize, used = total - s.bavail * s.bsize; return { name: d, total, used, pct: total ? Math.round((used / total) * 100) : 0 }; } catch (e) { log('disco:', e.message); return null; }
}
// The home graph: memory use in the last hours and when something was freed.
const HOURS = 6;
function graph() { const to = Math.round(Date.now() / 60e3), first = past.mem.length ? past.mem[0][0] : to, from = Math.max(to - HOURS * 60, Math.min(first, to - 30)); return { from, to, mem: past.mem.filter((p) => p[0] >= from), marks: past.marks.filter((p) => p[0] >= from) }; }
async function snapshot() {
  const top = topNow.map((t) => ({ ...t, icon: iconNow(t.path) })); let usage = { total: 0, avail: 0, used: 0, pct: 0 };
  try { usage = mem.usage(); } catch (e) { log('memória:', e.message); }
  const closeList = data.config.closeList.map((a) => ({ ...a, icon: iconNow(a.path) })), never = data.config.never.map((a) => ({ ...a, icon: iconNow(a.path) }));
  return { version: app.getVersion(), beta: BETA, packaged: app.isPackaged, others: OTHERS.map((o) => ({ id: o.id, name: o.name, text: data.config.lang === 'en' ? o.en : o.pt })), updatedTo: updatedTo(), news: newsNow(), maximized: !!normal, config: data.config, usage, top: top.map((a) => ({ ...a, kept: isNever(a.path) })), closeList, never, graph: graph(), today: history.today(past).bytes + counting(), week: history.period(past, 'week').kb * 1024 + counting(), beat: data.config.strong ? lastBeat : null, stuck: [...stuck.values()].map((w) => w.path), last: data.last, game: play.game() ? play.game().name : '', lastClean: data.lastClean, disk: await sysDisk(), busy: busy && !busyOne, busyOne, deepOn, saveErr,
    update: update.info && { version: update.info.version, changes: data.config.lang === 'en' && update.info.changesEn.length ? update.info.changesEn : update.info.changes, busy: update.busy, applied: !!update.applied, pct: update.pct, error: update.error, skipped: data.config.skipped === update.info.version } };
}
async function push() { if (win && !win.isDestroyed()) win.webContents.send('state', await snapshot()); }

// ---------------------------------------------------------------- memory release
// A minute later the helper tells what is still out: only that enters the history.
const LATER = TEST && !FREE_TEST ? 3000 : 60000;
function settle(r, { count = true } = {}) {
  if (!r) return; const note = (c) => { if (!c) return; const meta = waiting.get(c.id) || { count: false }; waiting.delete(c.id); const kept = history.add(past, { at: c.at, apps: c.apps, count: meta.count }); for (const a of c.apps) keepPic(a.id, a.path); if (data.last && data.last.id === c.id) { data.last.kept = kept; try { data.last.now = mem.usage().pct; } catch { /* unknown */ } save(); } };
  waiting.set(r.id, { count, freed: r.freed });
  setTimeout(async () => { try { note(await quick.call('check', { id: r.id })); keepPast(); await push(); } catch (e) { waiting.delete(r.id); log('conferência:', e.message); } }, LATER);
}
const waiting = new Map(), counting = () => [...waiting.values()].reduce((s, w) => s + w.freed, 0); // still being checked: shown now, corrected in a minute
const never = () => data.config.never.map((a) => a.path), isNever = (p) => never().some((n) => mem.covers(n, p));
// Skips the program in use. With Whisk in front, skips the one used before it.
async function around(game) { const self = app.getAppMetrics().map((x) => x.pid), fg = mem.foreground(); return { self, front: [fg.path, await quick.call('front', { self })].filter(Boolean), game: game ? game.path : '', never: never() }; }
// only: tests touch just the given processes. app: a single program, picked by the person.
let busyOne = '';
async function free({ auto = false, only = null, game = null, app: one = '' } = {}) {
  if (busy) return null;
  if (one && isNever(one)) return null;
  if (TEST && !only) only = ONLY || [];
  busy = true; busyOne = one; updateTray(); await push();
  try {
    for (let i = 0; beating && i < 80; i++) await new Promise((r) => setTimeout(r, 100)); // one cleanup at a time, or the same memory counts twice
    const w = await around(game), before = mem.usage(); let closed = [];
    if (!one && data.config.closeOn && data.config.closeList.length && !auto) { closed = await quick.call('askClose', { list: data.config.closeList.filter((a) => !isNever(a.path)), spare: [w.game, ...w.front].filter(Boolean) }); if (closed.length) await new Promise((r) => setTimeout(r, 1500)); }
    const r = await quick.call('release', { ...w, mode: data.config.strong ? (auto || game ? 'strong' : 'max') : 'normal', only, path: one });
    const out = { id: r.id, at: r.at, freed: r.freed, kept: -1, auto, game: game ? game.name : '', closed, asked: r.asked, before: before.pct, after: mem.usage().pct };
    if (!one) { data.last = out; save(); }
    settle(r); return out;
  } finally { busy = false; busyOne = ''; updateTray(); await refreshTop(); await push(); }
}
// Any monitor counts; if it can't be determined, the answer is yes.
const filled = () => { try { return fullscreen(log, null, { rects: screen.getAllDisplays().map((d) => screen.dipToScreenRect(null, d.bounds)), onError: true }); } catch { return true; } };
// Aggressive mode keeps going: each minute, only what is idle, heavy and was not touched in the last minutes.
let beating = false, lastBeat = null, strongOnly = ONLY;
async function strongBeat() {
  if (!data.config.strong || beating || busy || play.game() || (TEST && !strongOnly) || (!TEST && filled())) return null;
  beating = true;
  try { const r = await quick.call('release', { ...(await around(null)), mode: 'beat', only: strongOnly }); if (r.asked) { settle(r, { count: false }); lastBeat = { at: r.at, freed: r.freed }; await push(); } return r; } catch (e) { log('agressivo:', e.message); return null; } finally { beating = false; }
}
// The minute beat: a point in the graph, then whatever is enabled. Written to disk every 10 minutes.
let beats = 0;
// Once a day, with nobody at the PC: temporary files untouched for two days. Only when the person turned it on.
async function tidyBeat(now = Date.now()) {
  const c = data.config; if (!c.tidy || now - (data.tidyAt || 0) < 20 * 3600e3 || disk.running('clean') || disk.running('scan')) return null; if (!TEST && (powerMonitor.getSystemIdleTime() < 300 || play.game() || filled())) return null;
  data.tidyAt = now; save();
  try { const r = await disk.call('clean', { ...tempArg(), strong: false, picks: ['temp'], idle: 2 * 86400e3 }); if (r.removed) { data.lastClean = { at: Date.now(), bytes: r.bytes }; save(); history.addDisk(past, r.bytes); keepPast(); if (scanLast) scanLast.temp = undefined; } return r; } catch (e) { log('sozinho:', e.message); return null; }
}
function minute() {
  try { history.sample(past, mem.usage().pct); } catch { /* one point less */ }
  if (++beats % 10 === 0) { history.prune(past); keepPast(); }
  if (use && data.config.usage) meter.minute(use); autoBeat(); strongBeat(); tidyBeat(); if (!TEST) diskBeat(); if (win && !win.isDestroyed() && win.isVisible()) push();
}

// ---------------------------------------------------------------- how much the PC is used
// A reading every 10 seconds, in the helper process. With the option off it only reads while the person looks at the page.
let watching = 0;
// SSD at the limit its maker set for two minutes in a row: one card, and again only after an hour.
// A fullscreen game or video waits: the card and the red edge would cover it, and could pull a game out of fullscreen. The SSD slows itself down to cool, so the notice can wait.
// Each part has its own switch. One card at a time: another hot part waits for it to close.
const HOT = { ssd: 'hot', cpu: 'hotCpu', gpu: 'hotGpu', mem: 'hotMem' }, hotDue = Object.fromEntries(Object.keys(HOT).map((k) => [k, hotWatch()])), hotId = (k) => (k === 'ssd' ? 'hot' : `hot-${k}`);
const covered = () => (TEST ? !!process.env.WHISK_FULL && fs.existsSync(process.env.WHISK_FULL) : filled()); // tests: a file stands for the game
async function hotCheck(t, now = Date.now(), kind = 'ssd') {
  if (!hotDue[kind](data.config[HOT[kind]] ? t : null, now, () => alert7.open() || covered())) return false;
  if (data.config.flash) alert7.flash(); await alert7.show({ id: hotId(kind), hot: kind, name: String(t.c), lang: data.config.lang }); return true;
}
const heatTest = () => Object.fromEntries(String(process.env.WHISK_HEAT).split(',').map((x) => x.split(':')).map(([k, v]) => [k, +v > 0 ? { c: +v, limit: { cpu: 95, gpu: 90, mem: 85 }[k], from: 'teste' } : null])); // tests: "cpu:97,gpu:-1,mem:50"
async function healthBeat() {
  if (!use || (!data.config.usage && !Object.values(HOT).some((k) => data.config[k]) && Date.now() > watching)) return;
  try { const r = await quick.call('health'); if (TEST && process.env.WHISK_SSD) r.ssd = { c: +process.env.WHISK_SSD, limit: 70 }; if (TEST && process.env.WHISK_HEAT) r.temps = heatTest(); if (r.cpu < 0) setTimeout(healthBeat, 1200); if (TEST && process.env.WHISK_READER_SAYS) r.reader = JSON.parse(process.env.WHISK_READER_SAYS); useNow = { ...r, at: Date.now() }; if (data.config.usage) meter.add(r); hotCheck(r.ssd); for (const k of ['cpu', 'gpu', 'mem']) hotCheck(r.temps && r.temps[k], Date.now(), k); } catch (e) { log('uso:', e.message); }
}
let reading = '', readerErr = '', fakeReader = { on: false, driver: '' };
const readerNow = () => ({ ...(TEST ? fakeReader : reader.state()), step: reading, error: readerErr, live: !!(useNow && useNow.reader && useNow.reader.live), ...(({ sticks = 0, bare = false, old = false }) => ({ sticks, bare, old }))((useNow && useNow.reader) || {}) });
async function readerDo(what) {
  if (reading) return null; reading = what === 'on' ? 'baixando' : 'permissao'; readerErr = ''; let out;
  try {
    if (TEST) { out = { r: process.env.WHISK_READER || 'ok' }; await new Promise((r) => setTimeout(r, 300)); if (out.r === 'ok') fakeReader = what === 'on' ? { on: true, driver: '2.2.0' } : { on: false, driver: '' }; }
    else { const hwnd = win && !win.isDestroyed() ? Number(win.getNativeWindowHandle().readBigUInt64LE(0)) : 0, dir = path.join(app.getPath('temp'), 'Whisk-leitor'); out = what === 'on' ? await reader.on((i) => updater.download(i, () => {}, dir), hwnd, (s) => { reading = s; }) : await reader.off(hwnd); }
  } catch (e) { out = { r: 'unknown', why: e.message }; }
  reading = ''; if (!['ok', 'cancelled'].includes(out.r)) { readerErr = out.r; log('leitor:', what, out.r, out.why || ''); }
  await healthBeat(); return out.r;
}
// Health of the disks: once an hour, or when the page opens. A disk getting worse is told once, when nothing covers the screen.
let disksNow = null, disksAt = 0, disksBusy = false;
async function diskBeat(max = 3600e3) {
  if (!disksBusy && Date.now() - disksAt > max && (data.config.disk || max < 3600e3)) {
    disksBusy = true; disksAt = Date.now();
    try { const l = TEST ? JSON.parse(process.env.WHISK_DISKS || '[]') : await quick.call('disks'), old = new Map((disksNow || []).map((d) => [d.id, d])); disksNow = l.map((d) => (d.asleep && old.has(d.id) ? { ...old.get(d.id), letters: d.letters } : d)); } catch (e) { log('discos:', e.message); } finally { disksBusy = false; }
  }
  if (!data.config.disk || !disksNow || alert7.open() || covered()) return null;
  const d = require('./core/discos').due(disksNow, data.disks); if (!d) return null;
  data.disks[d.id] = { s: d.state, at: Date.now() }; save(); await alert7.show({ id: 'disk', disk: d.state, name: d.letters.length ? `${d.name} (${d.letters.map((x) => x + ':').join(' ')})` : d.name, lang: data.config.lang }); return d;
}
async function keepPic(id, p) { if (!pics || !p || pics.get(id)) return; const url = await iconOf(p); if (!url) return; const i = nativeImage.createFromDataURL(url); pics.put(id, (i.getSize().width > 32 ? i.resize({ width: 32, height: 32, quality: 'best' }) : i).toDataURL()); }
async function startUse() {
  pics = createIcons({ file: path.join(app.getPath('userData'), 'icones.json'), app: 'whisk' }); for (const [id, a] of Object.entries(past.apps)) keepPic(id, a.path);
  use = uso.load(USE()); let id = ''; if (!TEST) try { id = await quick.call('machine'); } catch (e) { log('placa:', e.message); }
  if (!id && !use.me) { use.loose = true; use.born = uso.hourOf(new Date()); } uso.here(use, id || use.me || require('crypto').randomBytes(12).toString('hex'), require('os').hostname()); uso.prune(use); healthBeat(); setTimeout(syncUse, 20000);
}
// Goes to the account, encrypted, when the person is signed in and keeps the history on. Without the account everything stays here.
let syncing = false, copy = { on: false, error: '' }; // copy: how the last one went, shown on the page
async function syncUse(docs = null) {
  if (!use || syncing || !data.config.usage) return null; docs ||= conta && conta.client.docsOf('w'); if (!docs) return null; syncing = true;
  try { const r = await uso.sync(use, docs, new Date(), { month: (m, after) => history.monthOf(past, m, after), unite: (there, m, after, clear) => history.unite(past, there, m, after, clear), cut: (k) => { history.cut(past, k); const left = history.monthOf(past, '').apps; for (const a of Object.keys(past.apps)) if (!left[a]) pics.drop(a); }, join: (x, clear) => history.joinMonth(past, x, clear) }); copy = { on: r.error !== 'signed-out', error: r.error || '' }; if (r.error && r.error !== 'signed-out') log('histórico na conta:', r.error); if (!r.error) { const mine = new Set((use.hold ? Object.keys(past.days).filter((d) => d > use.hold.slice(0, 10)).flatMap((d) => Object.keys(history.monthOf(past, d).apps)) : Object.keys(past.apps)).slice(-300).map(pics.keyOf)); const x = await pics.sync(docs, { include: (k) => mine.has(k) }); if (x.error) log('ícones na conta:', x.error); } if (r.got || r.sent) { keepPast(); push(); } return r; } catch (e) { log('histórico na conta:', e.message); return null; } finally { syncing = false; }
}

// ---------------------------------------------------------------- programs that stopped responding
// Only tells. Nothing is closed without the person's click.
const AGAIN = TEST && !FREE_TEST ? 2500 : 120e3; let hangOnly = ONLY, looking = false; const stuck = new Map(); // pid -> program
async function hangBeat() {
  if (looking || !data.config.hang || (TEST && !hangOnly)) return;
  looking = true;
  try {
    const r = await quick.call('hang', { self: app.getAppMetrics().map((x) => x.pid), only: hangOnly, quick: TEST && !FREE_TEST });
    for (const w of r.stuck) stuck.set(w.pid, w); if (r.stuck.length || r.back.length) push();
    for (const pid of r.back) { stuck.delete(pid); alert7.hide(pid); }
    const next = [...stuck.values()].find((w) => !w.shown && !(w.later > Date.now())); if (!next || alert7.open()) return;
    if (!TEST && filled() && mem.idOf(mem.foreground().path) !== mem.idOf(next.path)) return; // a game or video is on: wait, unless it is the one that froze
    next.shown = true; await alert7.show({ id: next.pid, name: next.name, icon: await iconOf(next.path), lang: data.config.lang, again: next.again });
  } catch (e) { log('travados:', e.message); } finally { looking = false; }
}
const alert7 = notice({ icon: ICON, log, answer: async (pid, what) => {
  if (pid === 'disk') { if (what === 'mute') await actions.set({ key: 'disk', value: false }); return; }
  const part = Object.keys(HOT).find((k) => hotId(k) === pid); if (part) { if (what === 'mute') await actions.set({ key: HOT[part], value: false }); return; }
  const w = stuck.get(pid); if (!w) return; if (what === 'wait') { w.shown = false; w.later = Date.now() + AGAIN; return; } // still frozen in two minutes: asks again
  stuck.delete(pid);
  const r = await quick.call('hangEnd', { pid: w.pid, born: w.born }).catch((e) => { log('fechar travado:', e.message); return {}; });
  setTimeout(() => refreshTop().then(push), 500); if (r.back) return;
  if (!r.ok && !r.gone) return alert7.show({ id: 0, name: w.name, icon: await iconOf(w.path), lang: data.config.lang, failed: true });
  if (what === 'again') { if (TEST) alert7.reopened = w.path; else { const err = await shell.openPath(w.path); if (err) log('reabrir:', err); } }
} });
// Automatic only when enabled, above the memory limit, at most every 10 minutes and never with a fullscreen game or video.
let autoGap = 10 * 60 * 1000;
function autoBeat() {
  if (!data.config.auto || busy || TEST || play.game() || Date.now() - lastAuto < autoGap) return;
  let u; try { u = mem.usage(); } catch { return; }
  if (u.pct < data.config.autoAt) return;
  if (filled()) return;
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
const SET = { lang: (v) => (v === 'en' ? 'en' : 'pt'), autoStart: Boolean, autoUpdate: Boolean, auto: Boolean, game: Boolean, closeOn: Boolean, strong: Boolean, deep: Boolean, tidy: Boolean, hang: Boolean, usage: Boolean, hot: Boolean, hotCpu: Boolean, hotGpu: Boolean, hotMem: Boolean, disk: Boolean, flash: Boolean, autoAt: (v) => ([75, 85, 90].includes(+v) ? +v : 85) };
const fail = (pt, en) => Object.assign(new Error(L(pt, en)), { kind: 'user' });
const actions = {
  newsSeen: () => { data.config.news = ''; save(); },
  state: () => snapshot(),
  refresh: async () => { await refreshTop(); await push(); },
  free: async ({ only } = {}) => free({ only: TEST && Array.isArray(only) ? only : null }),
  // One program of the list, by the person's click. Closing is the same as its X: it can still ask to save.
  freeApp: async ({ path: p, only } = {}) => { if (typeof p !== 'string' || !path.isAbsolute(p)) return null; return free({ app: p, only: TEST && Array.isArray(only) ? only : null }); },
  closeApp: async ({ path: p, name }) => { if (typeof p !== 'string' || !path.isAbsolute(p) || mem.SYSTEM.test(p) || isNever(p) || (TEST && !/\\(cobaias\\[^\\]+|cobaia|outra[^\\]*)\.exe$/i.test(p))) return []; const h = [...stuck.values()].find((w) => mem.idOf(w.path) === mem.idOf(p)); if (h) { alert7.hide(h.pid); h.shown = false; h.later = 0; await hangBeat(); return [name]; } // frozen: it cannot answer a polite request, so the card asks what to do
    const r = await quick.call('askClose', { list: [{ path: p, name: String(name || '') }], spare: [] }); setTimeout(() => refreshTop().then(push), 2000); return r; },
  usage: ({ pc, kind, at } = {}) => {
    if (!use) return null; watching = Date.now() + 25000; if (!useNow || Date.now() - useNow.at > 9000) healthBeat(); diskBeat(TEST ? 0 : 5 * 60e3);
    const id = Object.hasOwn(use.pcs, String(pc)) ? String(pc) : use.me;
    return { ...uso.period(use, id, String(kind), String(at || '')), me: use.me, ask: use.loose ? uso.olds(use) : [], live: useNow, reader: readerNow(), disks: disksNow, copy, pcs: Object.entries(use.pcs).filter(([k, p]) => k === use.me || Object.keys(p.days).length).map(([k, p]) => ({ id: k, name: p.name })) };
  },
  // The optional reader of the processor's temperature. Tests never touch Windows: WHISK_READER holds what it would answer.
  readerOn: async () => readerDo('on'),
  readerOff: async () => readerDo('off'),
  usageMine: async ({ pc } = {}) => { if (!use || !use.loose) return false; uso.adopt(use, String(pc || '')); keepPast(); syncUse(); return true; },
  usageClear: async ({ pc } = {}) => { if (!use || !uso.clear(use, String(pc))) return false; if (String(pc) === use.me) { for (const id of Object.keys(past.apps)) if (pics) pics.drop(id); history.wipe(past); waiting.clear(); } keepPast(); await push(); syncUse(); return true; },
  summary: ({ kind, at } = {}) => { const r = history.period(past, String(kind), String(at || '')); return { ...r, apps: r.apps.map((a) => ({ ...a, icon: (a.path && iconNow(a.path)) || (pics ? pics.get(a.id) : '') })) }; },
  openApps: async ({ list } = {}) => { const have = new Set([...data.config.never, ...(list === 'never' ? [] : data.config.closeList)].map((a) => mem.idOf(a.path))), out = []; for (const a of await quick.call('openApps')) if (!have.has(mem.idOf(a.path))) out.push({ ...a, icon: iconNow(a.path) }); return out; },
  closeAdd: async ({ path: p, name, list }) => {
    const box = list === 'never' ? data.config.never : data.config.closeList;
    if (typeof p !== 'string' || !/\.exe$/i.test(p) || !path.isAbsolute(p)) throw fail('Escolha um programa (.exe).', 'Pick a program (.exe).');
    if (mem.SYSTEM.test(p)) throw fail('Esse é do Windows (ou o próprio Whisk) e não entra na lista.', 'That one belongs to Windows (or is Whisk itself) and cannot be listed.');
    if (box.some((a) => mem.idOf(a.path) === mem.idOf(p))) throw fail('Esse programa já está na lista.', 'That program is already on the list.');
    if (list !== 'never' && isNever(p)) throw fail('Esse programa está em Nunca tocar. Tire de lá primeiro.', 'That program is in Never touch. Remove it there first.');
    if (box.length >= 30) throw fail('A lista está cheia.', 'The list is full.');
    box.push({ path: p, name: String(name || mem.nameOf(p)).slice(0, 60) });
    if (list === 'never') data.config.closeList = data.config.closeList.filter((a) => !mem.covers(p, a.path));
    save(); updateTray(); await push(); return true;
  },
  closeBrowse: async ({ list } = {}) => {
    const r = await dialog.showOpenDialog(win, { title: L('Escolher programa', 'Choose a program'), properties: ['openFile'], filters: [{ name: L('Programas', 'Programs'), extensions: ['exe'] }] });
    return r.canceled || !r.filePaths[0] ? null : actions.closeAdd({ path: r.filePaths[0], list });
  },
  closeRemove: async ({ path: p, list }) => { const k = list === 'never' ? 'never' : 'closeList'; data.config[k] = data.config[k].filter((a) => mem.idOf(a.path) !== mem.idOf(p)); save(); updateTray(); await push(); },
  // Cleanup: the last result shows at once; the Recycle Bin (fast) and temporary files (slow) arrive separately.
  scanLast: () => scanLast,
  bin: async () => { let b = null; try { b = await trash.call('bin'); } catch (e) { log('lixeira:', e.message); } b = b || { error: true }; scanLast = { ...scanLast, bin: b }; return b; },
  scan: async () => {
    if (disk.running('clean')) return null;
    if (disk.running('scan')) disk.cancel();
    try { const temp = await disk.call('scan', tempArg()); scanLast = { ...scanLast, temp }; return temp; } catch (e) { if (e.cancelled) return null; throw e; }
  },
  // Windows asks for permission each time; nothing with that power stays installed. Never in the middle of a game, recording or live stream.
  deepFree: async () => {
    if (TEST || deepOn) return null; if (play.game() || filled()) throw fail('Feche o jogo ou a tela cheia antes.', 'Close the game or the full screen program first.'); deepOn = true; await push();
    try { const r = await ask7.call('fundo', { exe: process.execPath, args: app.isPackaged ? '--fundo' : `"${app.getAppPath()}" --fundo` }); if (!r.ok && !r.refused) throw fail('O Windows não deixou limpar o cache agora.', 'Windows did not allow cleaning the cache now.'); return r; } finally { deepOn = false; ask7.cancel(); await push(); }
  },
  scanStop: () => { if (disk.running('scan') && !disk.running('clean')) disk.cancel(); }, // left the tab: stop reading the disk
  cleanTemp: async ({ picks } = {}) => { if (disk.running('clean')) return null; picks = Array.isArray(picks) ? picks.filter((p) => typeof p === 'string').slice(0, 40) : ['temp']; if (disk.running('scan')) disk.cancel(); const r = await disk.call('clean', { ...tempArg(), picks }); if (r.removed) { data.lastClean = { at: Date.now(), bytes: r.bytes }; save(); history.addDisk(past, r.bytes); keepPast(); } if (scanLast) scanLast.temp = undefined; return r; },
  // The user's own files: only looks. What they pick goes to the Recycle Bin, never straight out. Hidden tests use their own folder and their own bin.
  filesLast: () => found,
  files: async () => {
    if (search.running('files')) return null; const at = (k) => { try { return app.getPath(k); } catch { return ''; } }, box = process.env.WHISK_FILES || '', t = TEST && /^whisk-teste-/.test(path.basename(box)) ? box : '';
    if (TEST && !t) return { big: [], old: [], same: [], left: [] }; const e = process.env, seen = Object.values(past.apps).map((a) => a.path).filter(Boolean), start = (b) => path.join(b || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    try { found = await search.call('files', t ? { dirs: [t], downloads: path.join(t, 'Downloads'), big: 5 << 20, old: 180, left: { local: path.join(t, 'Local'), roaming: path.join(t, 'Roaming'), programs: [path.join(t, 'Program Files')], menus: [], test: leftTest(t) } } : { dirs: ['downloads', 'desktop', 'documents', 'pictures', 'videos', 'music'].map(at), downloads: at('downloads'), left: { local: e.LOCALAPPDATA, roaming: e.APPDATA, programs: [e.ProgramFiles, e['ProgramFiles(x86)']], menus: [start(e.APPDATA), start(e.ProgramData)], seen } }); search.cancel(); return found; } catch (e) { if (e.cancelled) return null; throw e; }
  },
  filesStop: () => { if (search.running('files')) search.cancel(); },
  fileShow: ({ path: p } = {}) => { if (!TEST && listed(p)) shell.showItemInFolder(p); },
  filesTrash: async ({ paths } = {}) => {
    if (!found || !Array.isArray(paths) || trashing) return null; trashing = true; let done = 0, bytes = 0; const gone = new Set();
    try {
      for (const f of await search.call('filesCheck', { found, picks: paths.filter(listed) })) try { if (TEST) { const b = path.join(process.env.WHISK_FILES, '.lixeira'); fs.mkdirSync(b, { recursive: true }); fs.renameSync(f.path, path.join(b, `${done}-${path.basename(f.path)}`)); } else await shell.trashItem(f.path); done++; bytes += f.free ?? f.size; gone.add(f.path); } catch (e) { log('lixeira, um arquivo ficou:', e.message); }
    } finally { trashing = false; search.cancel(); }
    const left = (l) => l.filter((f) => !gone.has(f.path)); found = { left: left(found.left), big: left(found.big), old: left(found.old), same: found.same.map(left).filter((g) => g.length > 1) }; return { done, bytes, kept: paths.length - done, found };
  },
  // Emptying the Recycle Bin can't be undone: the UI confirms first. Hidden tests never empty the real one.
  emptyBin: async () => { if (TEST) return true; const had = scanLast && scanLast.bin && scanLast.bin.bytes; if (!(await trash.call('emptyBin'))) throw fail('O Windows não deixou esvaziar a lixeira agora.', 'Windows did not allow emptying the bin right now.'); if (had) { data.lastClean = { at: Date.now(), bytes: had }; save(); history.addDisk(past, had); keepPast(); } return true; },
  set: async ({ key, value }) => {
    if (!Object.hasOwn(SET, key)) throw new Error('Ajuste desconhecido.');
    data.config[key] = SET[key](value);
    if (key === 'game' && !data.config.game) play.stop();
    for (const [k, c] of Object.entries(HOT)) if (key === c && !data.config[c]) alert7.hide(hotId(k));
    if (key === 'hang' && !data.config.hang) { stuck.clear(); alert7.hide(); }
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
  storage: async () => { if (!TEST) await shell.openExternal('ms-settings:storagesense'); }, // Windows' own page of what takes disk space
  site: async () => { await shell.openExternal('https://github.com/nekokokutan/whisk'); },
  other: async ({ id }) => { const o = OTHERS.find((x) => x.id === id); if (o) await shell.openExternal(o.url + (data.config.lang === 'en' ? '?lang=en' : '')); }, // the link always comes from our own list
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
if (updatedOnce) setTimeout(() => { const d = path.join(require('os').tmpdir(), 'Whisk-update'); try { for (const n of fs.readdirSync(d)) if (/\.exe$/i.test(n)) try { fs.unlinkSync(path.join(d, n)); } catch { /* still open: the cleanup takes it */ } } catch { /* nothing left behind */ } }, 90e3); // the installer that brought this version is done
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
  st.full = filled();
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
app.on('before-quit', () => { quitting = true; save(); keepPast(); });

app.whenReady().then(async () => {
  data = storeIO.load(FILE()); if (data.last) delete data.last.id; past = history.load(PAST()); history.prune(past); try { history.sample(past, mem.usage().pct); } catch { /* next minute */ }
  // Language picked in the installer: applied once over the current one, then the note is deleted.
  try { const f = path.join(app.getPath('userData'), 'idioma'), l = fs.readFileSync(f, 'utf8').trim(); if (l === 'pt' || l === 'en') { data.config.lang = l; save(); } fs.unlinkSync(f); } catch { /* no note */ }
  if (updatedOnce) data.config.news = app.getVersion();
  if (!data.config.lang) data.config.lang = /^pt/i.test(app.getLocale()) ? 'pt' : 'en';
  const hidden = process.argv.includes('--hidden') || (data.config.quietBack && process.argv.includes('--updated')); data.config.quietBack = false; if (updatedOnce) save(); // kept even if the PC restarts before the window is opened
  if (!process.env.WHISK_NO_TRAY) { try { tray = new Tray(nativeImage.createFromPath(ICON.replace(/png$/, 'ico'))); tray.on('click', showWindow); updateTray(); } catch (e) { log('sem bandeja:', e.message); } }
  createWindow(!hidden && (!TEST || FREE_TEST));
  refreshTop().then(push);
  // A development copy never touches the real sign-in folder, which every app shares.
  if (app.isPackaged || process.env.WHISK_DATA) conta = require('./conta/conta-whisk').ligar({ app, win: () => (win && !win.isDestroyed() && !win.webContents.isDestroyed() ? win : null), data: () => data, defaults: storeIO.DEFAULTS, lang: () => data.config.lang, save, changed: () => { updateTray(); if (conta) conta.told(); push(); }, log, test: process.env.WHISK_DATA ? { url: process.env.CONTA_URL, dir: process.env.CONTA_DIR, pc: process.env.CONTA_PC } : null });
  if (conta) conta.start();
  readAutoStart();
  // An open window follows usage every 2 s; hidden, the app checks once a minute, and only with automatic cleanup on.
  setInterval(() => { if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized()) { try { win.webContents.send('tick', mem.usage()); } catch { /* keep the previous number */ } } }, 2000);
  startUse(); setInterval(healthBeat, 10000); setInterval(() => syncUse(), 30 * 60e3); setInterval(minute, 60000);
  setInterval(hangBeat, TEST ? 700 : 4000); // with the option off, returns at once
  if (!TEST) setInterval(gameBeat, 5000); // with game mode off, returns at once
  if (!TEST) { setTimeout(loadNews, 3000); setTimeout(() => checkUpdate().catch(() => {}), 15000); setInterval(() => checkUpdate().catch(() => {}), 6 * 3600 * 1000); setInterval(autoUpdate, 60000); }
  if (TEST && !FREE_TEST) require('./selftest')({ hotCheck, diskBeat, strongTest: (only) => { strongOnly = only; return strongBeat(); }, hangTest: (only) => { hangOnly = only; }, alert7, past: () => past, use: () => use, syncUse, autoUpdate, gameTest: async (only) => { gameOnly = only; await gameBeat(); }, iconOf, app, win: () => win, actions, data: () => data, dir: process.env.WHISK_SHOT, quit: () => { quitting = true; app.quit(); } });
});
