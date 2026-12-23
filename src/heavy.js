// Helper process for everything that reads processes, disk or the Recycle Bin, so the window never blocks.
const mem = require('./core/mem'), ram = require('./core/ram'), hang = require('./core/hang'), health = require('./core/saude'), files = require('./core/arquivos'), cleaner = require('./core/clean');
// What is running now: Temp folders in use by programs, installers waiting for a restart and which caches are busy.
function around(dir) {
  const exes = [...ram.snap().all.values()].map((p) => ram.pathOf(p)).filter(Boolean); let wait = '';
  for (const k of ['HKCU', 'HKLM']) try { wait += require('child_process').execFileSync(`${process.env.SystemRoot}\\System32\\reg.exe`, ['query', `${k}\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce`], { encoding: 'utf8', windowsHide: true, timeout: 5000 }); } catch { /* nothing waiting */ }
  return { keep: cleaner.running(dir, exes, wait), open: new Set(exes.map((e) => e.split('\\').pop().toLowerCase())) };
}
// Tells how far it is, a few times a second: with hundreds of thousands of files it takes a while.
function counter(op) { let bytes = 0, files = 0, at = Date.now(); return (b) => { bytes += b; files++; if (Date.now() - at < 250) return; at = Date.now(); process.parentPort.postMessage({ tick: { op, bytes, files } }); }; }
const cacheEnv = (test) => (test ? { LOCALAPPDATA: `${cleaner.tempDir(test)}-cache\\Local`, APPDATA: `${cleaner.tempDir(test)}-cache\\Roaming` } : process.env);
const ops = {
  top: ({ only }) => ram.top(8, only),
  openApps: () => mem.openApps(),
  front: ({ self }) => mem.front(self),
  askClose: ({ list, spare }) => mem.askClose(list, { spare }),
  release: (a) => ram.release(a),
  check: (a) => ram.check(a),
  health: () => health.read(),
  disks: () => require('./core/discos').read(),
  machine: () => health.machine(),
  hang: (a) => hang.look(a),
  hangEnd: (a) => hang.end(a),
  files: ({ left, ...a }) => { const r = files.look(a); try { r.left = left ? require('./core/sobras').look(left) : []; } catch { r.left = []; } return r; },
  filesCheck: ({ found, picks }) => files.check(found, picks),
  fundo: (a) => require('./core/fundo').ask(a),
  bin: () => cleaner.bin(),
  emptyBin: () => cleaner.emptyBin(),
  scan: ({ test, strong }) => {
    const d = cleaner.tempDir(test), a = around(d), tick = counter('scan'), s = cleaner.scan(d, Date.now(), { idle: cleaner.IDLE[strong ? 'strong' : 'normal'], keep: a.keep, tick });
    return { files: s.files, bytes: s.bytes, all: s.all, top: s.items.slice(0, 4).map((i) => ({ name: i.name, bytes: i.bytes })), rest: strong ? cleaner.caches(cacheEnv(test)).map((c) => cleaner.weigh(c, a.open, tick)).filter((c) => c.bytes >= 1048576) : [] };
  },
  // picks: 'temp' and the ids of the caches the person left checked.
  clean: ({ test, strong, picks = ['temp'], idle = 0 }) => {
    const d = cleaner.tempDir(test), a = around(d), tick = counter('clean'), sum = { removed: 0, bytes: 0, kept: 0 }, add = (r) => { for (const k of Object.keys(sum)) sum[k] += r[k]; };
    if (picks.includes('temp')) add(cleaner.clean(d, Date.now(), { idle: idle || cleaner.IDLE[strong ? 'strong' : 'normal'], keep: a.keep, tick }));
    if (strong) for (const c of cleaner.caches(cacheEnv(test))) if (picks.includes(c.id)) add(cleaner.empty(c, a.open, tick));
    return sum;
  },
};
process.parentPort.on('message', async ({ data: { id, op, args } }) => {
  try { process.parentPort.postMessage({ id, data: await ops[op](args || {}) }); } catch (e) { process.parentPort.postMessage({ id, error: String((e && e.message) || e) }); }
});
