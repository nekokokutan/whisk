// Temporary file cleanup. Only the user's own Temp folder, and only items where everything is over a day old.
// Never follows links or junctions, and leaves anything in use where it is.
const fs = require('fs'), path = require('path'), os = require('os');
const DAY = 24 * 3600 * 1000;

// Valid only for the user's ...\AppData\Local\Temp. test: test folder, accepted if its name starts with "whisk-teste-".
function tempDir(test) {
  if (test) { const t = path.resolve(test); if (!/^whisk-teste-/.test(path.basename(t))) throw new Error('pasta de teste fora do padrão'); return t; }
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), t = path.join(local, 'Temp');
  if (!path.isAbsolute(t) || !/\\AppData\\Local\\Temp$/i.test(t) || path.parse(t).root === t) throw new Error('pasta Temp fora do padrão');
  return t;
}
// Work files opened from a .zip or an attachment are sometimes saved in Temp: an item holding one is kept whole.
const WORK = /\.(docx?|xlsx?|xlsm|pptx?|odt|ods|odp|pdf|rtf|psd|psb|ai|indd|aep|aepx|prproj|blend|c4d|kra|clip|csp|sai2?|xcf|dwg|flp|als|sqlite)$/i;
const last = (st) => Math.max(st.mtimeMs, st.ctimeMs, st.birthtimeMs || 0);
// Reads a first-level Temp item with everything inside. false = recent, work file, link or unreadable: kept whole.
function whole(p, st, now, it, depth) {
  if (st.isSymbolicLink() || now - last(st) < DAY) return false;
  if (st.isFile()) { if (WORK.test(p)) return false; it.files.push(p); it.bytes += st.size; return true; }
  if (!st.isDirectory() || depth > 24) return false;
  let list; try { list = fs.readdirSync(p); } catch { return false; }
  for (const n of list) { const q = path.join(p, n); let s; try { s = fs.lstatSync(q); } catch { return false; } if (!whole(q, s, now, it, depth + 1)) return false; }
  return true;
}
function scan(dir, now = Date.now()) {
  const out = { items: [], files: [], bytes: 0 }; let list; try { list = fs.readdirSync(dir); } catch (e) { throw new Error('não consegui ler a pasta de temporários: ' + e.code); }
  for (const n of list) {
    const p = path.join(dir, n), it = { path: p, files: [], bytes: 0 }; let st; try { st = fs.lstatSync(p); } catch { continue; }
    if (whole(p, st, now, it, 0)) { out.items.push(it); for (const f of it.files) out.files.push(f); out.bytes += it.bytes; }
  }
  return out;
}
// Deletes whole items or nothing. Renames first: if a program has something inside open, Windows refuses and the item stays as it was.
// Returns { removed, bytes, kept } in files (kept = in use or protected).
function clean(dir, now = Date.now()) {
  const root = path.resolve(dir) + path.sep; let removed = 0, bytes = 0, kept = 0;
  for (const it of scan(dir, now).items) {
    if (path.dirname(path.resolve(it.path)) + path.sep !== root) { kept += it.files.length; continue; }
    const t = it.path + '.whisk-apagar';
    try { if (fs.existsSync(t)) throw new Error('já existe'); fs.renameSync(it.path, t); } catch { kept += it.files.length || 1; continue; }
    try { fs.rmSync(t, { recursive: true, force: true }); removed += it.files.length; bytes += it.bytes; } catch { kept += it.files.length; try { fs.renameSync(t, it.path); } catch { /* leftovers go in the next cleanup */ } }
  }
  return { removed, bytes, kept };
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
module.exports = { tempDir, scan, clean, bin, emptyBin, DAY };
