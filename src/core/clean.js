// Temporary file cleanup. The user's own Temp folder, with everything inside, and in aggressive mode the caches programs make again.
// Never follows links or junctions, and leaves anything in use where it is.
const fs = require('./disk'), path = require('path'), os = require('os');
const DAY = 24 * 3600 * 1000;

// Valid only for the user's ...\AppData\Local\Temp. test: test folder, accepted if its name starts with "whisk-teste-".
function tempDir(test) {
  if (test) { const t = path.resolve(test); if (!/^whisk-teste-/.test(path.basename(t))) throw new Error('pasta de teste fora do padrão'); return t; }
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), t = path.join(local, 'Temp');
  if (!path.isAbsolute(t) || !/\\AppData\\Local\\Temp$/i.test(t) || path.parse(t).root === t) throw new Error('pasta Temp fora do padrão');
  return t;
}
// Work files opened from a .zip or an attachment are sometimes saved in Temp: the folder holding one is kept whole.
const WORK = /\.(docx?|xlsx?|xlsm|pptx?|odt|ods|odp|pdf|rtf|psd|psb|ai|indd|aep|aepx|prproj|blend|c4d|kra|clip|csp|sai2?|xcf|dwg|flp|als)$/i;
const HOUR = 3600e3, IDLE = { normal: HOUR, strong: 10 * 60e3 }, MARK = '.whisk-apagar', NONE = new Set();
const last = (st) => Math.max(st.mtimeMs, st.ctimeMs, st.birthtimeMs || 0);
const low = (p) => path.resolve(p).toLowerCase();
const look = (p) => { try { return fs.lstatSync(p); } catch { return null; } };

let k32 = null;
// Is anyone using this file? Asks to open it alone: Windows refuses when some program has it open.
function used(p) {
  const koffi = require('koffi'); if (!k32) { const l = koffi.load('kernel32.dll'); k32 = { open: l.func('intptr_t __stdcall CreateFileW(str16 p, uint32 a, uint32 s, void *x, uint32 d, uint32 f, intptr_t t)'), close: l.func('bool __stdcall CloseHandle(intptr_t h)') }; }
  const h = k32.open('\\\\?\\' + path.resolve(p), 0x80010000, 0, null, 3, 0x200000, 0); if (Number(h) === -1) return true; k32.close(h); return false;
}
// What can go inside one item: { files, bytes, all (the total found), allFiles, take: [paths], whole }. Only reads.
// Kept: links, what was touched a moment ago, folders with someone's work, folders a program is running from.
function plan(p, st, o, depth = 0) {
  const r = { files: 0, bytes: 0, all: 0, allFiles: 0, take: [], whole: false };
  if (st.isSymbolicLink()) return r;
  if (st.isFile()) { r.all = st.size; r.allFiles = 1; if (o.tick) o.tick(st.size); if (o.now - last(st) >= o.idle && !(o.work && WORK.test(p))) { r.files = 1; r.bytes = st.size; r.take = [p]; r.whole = true; } return r; }
  if (!st.isDirectory() || depth > 40) return r;
  let names; try { names = fs.readdirSync(p); } catch { return r; }
  const stop = o.keep.has(low(p)) || (o.work && names.some((n) => WORK.test(n))); let whole = !stop;
  for (const n of names) {
    const q = path.join(p, n), s = look(q); if (!s) { whole = false; continue; }
    const c = plan(q, s, o, depth + 1); r.all += c.all; r.allFiles += c.allFiles; if (!c.whole) whole = false; if (stop) continue;
    r.files += c.files; r.bytes += c.bytes; for (const t of c.take) r.take.push(t);
  }
  if (whole && (names.length || o.now - last(st) >= o.idle)) { r.take = [p]; r.whole = true; }
  return r;
}
// Reads everything inside a folder. items: the first-level ones with something to clean, the heaviest first.
function scan(dir, now = Date.now(), { idle = IDLE.normal, work = true, keep = NONE, tick = null } = {}) {
  const out = { items: [], files: 0, bytes: 0, all: 0, allFiles: 0 }, o = { now, idle, work, keep, tick }; let list; try { list = fs.readdirSync(dir); } catch (e) { throw new Error('não consegui ler a pasta de temporários: ' + e.code); }
  for (const n of list) {
    const p = path.join(dir, n), st = look(p); if (!st) continue; const r = plan(p, st, o); out.all += r.all; out.allFiles += r.allFiles;
    if (r.take.length) { out.items.push({ path: p, name: n, files: r.files, bytes: r.bytes, take: r.take }); out.files += r.files; out.bytes += r.bytes; }
  }
  out.items.sort((a, b) => b.bytes - a.bytes); return out;
}
// Deletes what the scan allowed. A folder is renamed first: Windows refuses when a program has something open anywhere inside.
// Then it goes one level down, and a folder with an open file of its own stays whole: it belongs to a running program.
function clean(dir, now = Date.now(), o = {}) {
  const root = low(dir) + path.sep, opt = { now, idle: IDLE.normal, work: true, keep: NONE, ...o }, r = { removed: 0, bytes: 0, kept: 0 }, tick = o.tick; opt.tick = null;
  const gone = (f, b) => { r.removed += f; r.bytes += b; if (tick) tick(b); };
  const drop = (p) => {
    if (!low(p).startsWith(root)) return; const st = look(p); if (!st) return; const c = plan(p, st, opt); // again: something may have changed since the scan
    if (!c.whole) { for (const t of c.take) drop(t); r.kept += c.allFiles - c.files; return; }
    if (st.isFile()) { try { if (used(p)) throw new Error('em uso'); fs.unlinkSync(p); gone(1, st.size); } catch { r.kept++; } return; }
    const t = p.endsWith(MARK) ? p : p + MARK;
    try { if (t !== p) { if (fs.existsSync(t)) throw new Error('já existe'); fs.renameSync(p, t); } } catch {
      let names = []; try { names = fs.readdirSync(p); } catch { /* counted below */ } const own = names.map((n) => path.join(p, n));
      const both = own.map((q) => [q, look(q)]), dirs = both.filter(([, s]) => s && s.isDirectory()).map(([q]) => q);
      // Busy because of the folder itself (a program works from it) or of a file right inside: nothing in it is touched.
      if (both.some(([q, s]) => s && s.isFile() && used(q)) || !dirs.some(held)) { r.kept += c.files; return; }
      for (const q of own) drop(q); return;
    }
    try { fs.rmSync(t, { recursive: true, force: true }); gone(c.files, c.bytes); } catch { const s = look(t), left = s ? plan(t, s, { ...opt, now: Infinity, work: false }) : { files: 0, bytes: 0 }; gone(c.files - left.files, c.bytes - left.bytes); r.kept += left.files; try { fs.renameSync(t, p); } catch { /* goes in the next cleanup */ } }
  };
  for (const it of scan(dir, now, opt).items) for (const t of it.take) drop(t);
  return r;
}
// Can the folder be moved? Windows says no while anything inside is open.
function held(p) { const t = p + MARK; try { if (fs.existsSync(t)) return true; fs.renameSync(p, t); } catch { return true; } try { fs.renameSync(t, p); } catch { /* the next cleanup takes it */ } return false; }
// Folders inside Temp that must not be touched: programs running from there and installers waiting for a restart.
function running(dir, exes, text = '') {
  const root = low(dir) + path.sep, out = new Set();
  for (const e of exes) { const d = path.dirname(low(e)); if (!d.startsWith(root)) continue; out.add(d); const up = path.dirname(d); if (/^(bin|x64|x86|app|resources|win-unpacked|\d[\d.]*)$/.test(path.basename(d)) && up.startsWith(root)) out.add(up); }
  const t = String(text).toLowerCase(); for (let i = t.indexOf(root); i >= 0; i = t.indexOf(root, i + 1)) { const n = t.slice(i + root.length).split(/[\\"\r\n]/)[0].trim(); if (n) out.add(root + n); }
  return out;
}
// Aggressive: what programs keep only to open faster. They make it again by themselves. No passwords, sessions, history or saved files.
const CHROMIUM = ['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache'];
function caches(env) {
  const L = env.LOCALAPPDATA || '', R = env.APPDATA || ''; if (!path.isAbsolute(L) || !path.isAbsolute(R)) return [];
  const sub = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name)); } catch { return []; } }, at = (...p) => path.join(...p), out = [];
  const add = (group, name, exe, dirs, more = {}) => { dirs = dirs.filter((d) => { const s = look(d); return s && s.isDirectory(); }); if (dirs.length) out.push({ id: `${group}:${name}`, group, name, exe, dirs, ...more }); };
  for (const [name, exe, ...p] of [['Google Chrome', 'chrome.exe', 'Google', 'Chrome'], ['Microsoft Edge', 'msedge.exe', 'Microsoft', 'Edge'], ['Brave', 'brave.exe', 'BraveSoftware', 'Brave-Browser'], ['Vivaldi', 'vivaldi.exe', 'Vivaldi']]) { const u = at(L, ...p, 'User Data'); add('web', name, exe, [...sub(u).flatMap((d) => CHROMIUM.map((c) => at(d, c))), at(u, 'ShaderCache'), at(u, 'GrShaderCache')]); }
  for (const n of ['Opera Stable', 'Opera GX Stable']) add('web', n.replace(' Stable', ''), 'opera.exe', [at(L, 'Opera Software', n), at(R, 'Opera Software', n)].flatMap((d) => [d, at(d, 'Default')]).flatMap((d) => CHROMIUM.map((c) => at(d, c))));
  add('web', 'Firefox', 'firefox.exe', sub(at(L, 'Mozilla', 'Firefox', 'Profiles')).flatMap((d) => [at(d, 'cache2'), at(d, 'startupCache')]));
  for (const [name, exe, d] of [['Discord', 'discord.exe', 'discord'], ['Slack', 'slack.exe', 'Slack'], ['Visual Studio Code', 'code.exe', 'Code']]) add('apps', name, exe, [...CHROMIUM, ...(d === 'Code' ? ['CachedData', 'CachedExtensionVSIXs'] : [])].map((c) => at(R, d, c)));
  add('dev', 'npm', '', [at(L, 'npm-cache', '_cacache')]); add('dev', 'pip', '', [at(L, 'pip', 'cache')]); add('dev', 'Yarn', '', [at(L, 'Yarn', 'Cache')]);
  add('win', 'thumbs', '', [at(L, 'Microsoft', 'Windows', 'Explorer')], { only: /^(thumbcache|iconcache)_.*\.db$/i });
  add('win', 'errors', '', [at(L, 'CrashDumps'), at(L, 'Microsoft', 'Windows', 'WER', 'ReportArchive'), at(L, 'Microsoft', 'Windows', 'WER', 'ReportQueue')]);
  return out;
}
const inside = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
// open: names of the programs running now. An open program is using its own cache: it is left for later.
function weigh(c, open = NONE, tick = null) {
  const r = { id: c.id, group: c.group, name: c.name, files: 0, bytes: 0, open: !!c.exe && open.has(c.exe) }, o = { now: Infinity, idle: 0, work: false, keep: NONE, tick };
  for (const d of c.dirs) for (const n of inside(d)) { if (c.only && !c.only.test(n)) continue; const p = path.join(d, n), s = look(p); if (!s) continue; const x = plan(p, s, o); r.files += x.files; r.bytes += x.bytes; } return r;
}
function empty(c, open = NONE, tick = null) {
  const sum = { removed: 0, bytes: 0, kept: 0 }; if (c.exe && open.has(c.exe)) return sum;
  for (const d of c.dirs) if (c.only) { for (const n of inside(d)) { const p = path.join(d, n), s = look(p); if (!c.only.test(n) || !s || !s.isFile()) continue; try { if (used(p)) throw new Error('em uso'); fs.unlinkSync(p); sum.removed++; sum.bytes += s.size; if (tick) tick(s.size); } catch { sum.kept++; } } }
    else { const r = clean(d, Infinity, { idle: 0, work: false, tick }); for (const k of Object.keys(sum)) sum[k] += r[k]; }
  return sum;
}
// Recycle Bin: size, item count and emptying, all through Windows.
let sh = null;
function shell() {
  if (sh) return sh;
  const koffi = require('koffi'), s = koffi.load('shell32.dll');
  koffi.struct('WhiskBin', { cbSize: 'uint32', i64Size: 'int64', i64NumItems: 'int64' });
  return sh = { query: s.func('int32 __stdcall SHQueryRecycleBinW(str16 root, _Inout_ WhiskBin *info)'), empty: s.func('int32 __stdcall SHEmptyRecycleBinW(intptr_t hwnd, str16 root, uint32 flags)') };
}
function bin() { const i = { cbSize: 24 }; return shell().query(null, i) === 0 ? { bytes: Number(i.i64Size), items: Number(i.i64NumItems) } : null; } // null = could not be read
function emptyBin() { const r = shell().empty(0, null, 1 | 2 | 4); return r === 0 || r === -2147418113; } // no confirmation, progress or sound; an empty bin counts as success
module.exports = { tempDir, scan, clean, running, caches, weigh, empty, used, IDLE, bin, emptyBin, DAY };
