// Memory: reads usage, lists the top programs and asks Windows to reclaim what programs are not using.
// Uses only the official call (EmptyWorkingSet). Ends no process, needs no registry change or administrator.
let api = null;
function load() {
  if (api) return api;
  const koffi = require('koffi'), v = koffi.load('version.dll'), k = koffi.load('kernel32.dll'), u = koffi.load('user32.dll'), d = koffi.load('dwmapi.dll');
  koffi.struct('WhiskMemStatus', { dwLength: 'uint32', dwMemoryLoad: 'uint32', ullTotalPhys: 'uint64', ullAvailPhys: 'uint64', ullTotalPageFile: 'uint64', ullAvailPageFile: 'uint64', ullTotalVirtual: 'uint64', ullAvailVirtual: 'uint64', ullAvailExtendedVirtual: 'uint64' });
  koffi.struct('WhiskMemCounters', { cb: 'uint32', PageFaultCount: 'uint32', PeakWorkingSetSize: 'size_t', WorkingSetSize: 'size_t', QuotaPeakPagedPoolUsage: 'size_t', QuotaPagedPoolUsage: 'size_t', QuotaPeakNonPagedPoolUsage: 'size_t', QuotaNonPagedPoolUsage: 'size_t', PagefileUsage: 'size_t', PeakPagefileUsage: 'size_t' });
  const each = koffi.proto('bool __stdcall WhiskEnumProc(intptr_t hwnd, intptr_t lp)');
  return api = {
    koffi, each,
    infoSize: v.func('uint32 __stdcall GetFileVersionInfoSizeW(str16 path, _Out_ uint32 *zero)'), infoRead: v.func('bool __stdcall GetFileVersionInfoW(str16 path, uint32 zero, uint32 size, _Out_ uint8 *data)'),
    status: k.func('bool __stdcall GlobalMemoryStatusEx(_Inout_ WhiskMemStatus *s)'),
    pids: k.func('bool __stdcall K32EnumProcesses(_Out_ uint32 *pids, uint32 cb, _Out_ uint32 *needed)'),
    open: k.func('intptr_t __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)'),
    close: k.func('bool __stdcall CloseHandle(intptr_t h)'),
    info: k.func('bool __stdcall K32GetProcessMemoryInfo(intptr_t h, _Out_ WhiskMemCounters *c, uint32 cb)'),
    empty: k.func('bool __stdcall K32EmptyWorkingSet(intptr_t h)'),
    full: k.func('bool __stdcall QueryFullProcessImageNameW(intptr_t h, uint32 flags, _Out_ uint16 *name, _Inout_ uint32 *size)'),
    fg: u.func('intptr_t __stdcall GetForegroundWindow()'),
    pidOf: u.func('uint32 __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32 *pid)'),
    enumWin: u.func('bool __stdcall EnumWindows(WhiskEnumProc *cb, intptr_t lp)'),
    visible: u.func('bool __stdcall IsWindowVisible(intptr_t hwnd)'), long: u.func('int32 __stdcall GetWindowLongW(intptr_t hwnd, int32 index)'),
    iconic: u.func('bool __stdcall IsIconic(intptr_t hwnd)'), child: u.func('intptr_t __stdcall FindWindowExW(intptr_t parent, intptr_t after, str16 cls, str16 title)'),
    owner: u.func('intptr_t __stdcall GetWindow(intptr_t hwnd, uint32 cmd)'),
    title: u.func('int32 __stdcall GetWindowTextLengthW(intptr_t hwnd)'),
    post: u.func('bool __stdcall PostMessageW(intptr_t hwnd, uint32 msg, uintptr_t w, intptr_t l)'),
    cloaked: d.func('int32 __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32 attr, _Out_ int32 *value, uint32 size)'),
  };
}
const idOf = (p) => String(p || '').toLowerCase();
function pathOfHandle(a, h) { const b = new Uint16Array(1024), n = [1024]; return a.full(h, 0, b, n) ? String.fromCharCode(...b.subarray(0, n[0])) : ''; }

// The name people know ("Google Chrome", not "chrome"): the description inside the .exe. Without one, the file name.
const names = new Map(), KEY = Buffer.from('FileDescription\0', 'utf16le');
function nameOf(p) {
  const id = idOf(p); if (names.has(id)) return names.get(id);
  let name = '';
  try {
    const a = load(), size = a.infoSize(p, [0]);
    if (size) {
      const b = Buffer.alloc(size); let i = a.infoRead(p, 0, size, b) ? b.indexOf(KEY) : -1;
      if (i >= 0) { i = (i + KEY.length + 3) & ~3; let j = i; while (j + 1 < size && b.readUInt16LE(j)) j += 2; name = b.toString('utf16le', i, j).replace(/[\u0000-\u001f®™©]+/g, ' ').replace(/\s+/g, ' ').trim(); }
    }
  } catch { /* no description */ }
  if (name.length < 2 || name.length > 48 || /\.(exe|dll)$/i.test(name)) name = String(p).split('\\').pop().replace(/\.exe$/i, '');
  names.set(id, name); return name;
}

// { total, avail, used, pct } in bytes
function usage() {
  const a = load(), s = { dwLength: 64 };
  if (!a.status(s)) throw new Error('GlobalMemoryStatusEx');
  const total = Number(s.ullTotalPhys), avail = Number(s.ullAvailPhys);
  return { total, avail, used: total - avail, pct: Math.round(((total - avail) / total) * 100) };
}
function allPids() {
  const a = load(), buf = new Uint32Array(8192), need = [0];
  if (!a.pids(buf, buf.byteLength, need)) return [];
  return [...buf.subarray(0, need[0] / 4)].filter((p) => p > 4);
}
function foreground() {
  const a = load(), h = a.fg(); if (!h) return { pid: 0, path: '' };
  const p = [0]; a.pidOf(h, p); if (!p[0]) return { pid: 0, path: '' };
  const hp = a.open(0x1000, false, p[0]); if (!hp) return { pid: p[0], path: '' };
  try { return { hwnd: h, pid: p[0], path: pathOfHandle(a, hp) }; } finally { a.close(hp); }
}
// Top memory users, adding up the processes of each program: [{ path, name, bytes, count }]. The same name is one line, with the path that uses the most.
function top(n = 8) {
  const a = load(), by = new Map();
  for (const pid of allPids()) {
    const h = a.open(0x1000, false, pid); if (!h) continue; // system programs that Windows hides are left out
    try {
      const c = {}; if (!a.info(h, c, 72)) continue;
      const p = pathOfHandle(a, h); if (!p) continue;
      const k = idOf(p), e = by.get(k) || { path: p, name: nameOf(p), bytes: 0, count: 0 };
      e.bytes += Number(c.WorkingSetSize); e.count++; by.set(k, e);
    } finally { a.close(h); }
  }
  return merge([...by.values()]).slice(0, n);
}
function merge(list) {
  const out = new Map();
  for (const x of [...list].sort((p, q) => q.bytes - p.bytes)) { const k = x.name.toLowerCase(), e = out.get(k); if (e) { e.bytes += x.bytes; e.count += x.count; } else out.set(k, { ...x }); }
  return [...out.values()].sort((p, q) => q.bytes - p.bytes);
}
// Asks each program to release idle memory. Skips Whisk and every process of the foreground program,
// so the user's current work or game doesn't stutter.
// only: restricts it to these pids (used by the tests). Returns { asked, skipped, spared }.
function trim({ spare = [], only = null, self = [] } = {}) {
  const a = load(), keep = new Set(spare.map(idOf).filter(Boolean)); let asked = 0, skipped = 0, spared = 0;
  for (const pid of only || allPids()) {
    if (pid === process.pid || self.includes(pid)) continue;
    const h = a.open(0x1000 | 0x0100, false, pid); // query + set quota: the minimum for the call
    if (!h) { skipped++; continue; }
    try {
      if (keep.size && keep.has(idOf(pathOfHandle(a, h)))) { spared++; continue; }
      if (a.empty(h)) asked++; else skipped++;
    } finally { a.close(h); }
  }
  return { asked, skipped, spared };
}
// Visible main windows with the program path: [{ hwnd, pid, path }]
function windows() {
  const a = load(), out = [], paths = new Map();
  const cb = a.koffi.register((h) => {
    if (!a.visible(h) || a.owner(h, 4) || (a.long(h, -20) & 0x80)) return true;
    const p = [0]; a.pidOf(h, p); if (!p[0] || p[0] === process.pid) return true;
    const full = (id) => { if (!paths.has(id)) { const hp = a.open(0x1000, false, id); paths.set(id, hp ? pathOfHandle(a, hp) : ''); if (hp) a.close(hp); } return paths.get(id); };
    if (/\\applicationframehost\.exe$/i.test(full(p[0]))) { const c = a.child(h, 0, 'Windows.UI.Core.CoreWindow', null), q = [0]; if (c) { a.pidOf(c, q); if (q[0]) p[0] = q[0]; } } // Store app: use the real program
    if (!paths.has(p[0])) { const hp = a.open(0x1000, false, p[0]); paths.set(p[0], hp ? pathOfHandle(a, hp) : ''); if (hp) a.close(hp); }
    if (paths.get(p[0])) out.push({ hwnd: h, pid: p[0], path: paths.get(p[0]), titled: a.title(h) > 0, iconic: a.iconic(h), cloaked: (() => { const c = [0]; return a.cloaked(h, 14, c, 4) === 0 && !!c[0]; })() });
    return true;
  }, a.koffi.pointer(a.each));
  try { a.enumWin(cb, 0); } finally { a.koffi.unregister(cb); }
  return out;
}
const SYSTEM = /\\(explorer|applicationframehost|textinputhost|systemsettings|shellexperiencehost|searchhost|startmenuexperiencehost|lockapp|whisk|electron)\.exe$/i;
// For the "close together" picker: programs with a visible window.
function openApps() {
  const out = new Map();
  for (const w of windows()) { if (!w.titled || w.cloaked || SYSTEM.test(w.path) || out.has(idOf(w.path))) continue; out.set(idOf(w.path), { path: w.path, name: nameOf(w.path) }); }
  return [...out.values()].sort((x, y) => x.name.localeCompare(y.name));
}
// The program used before Whisk was opened: the first real window from top to bottom.
function front(self = []) { const w = windows().find((x) => x.titled && !x.cloaked && !x.iconic && !SYSTEM.test(x.path) && !self.includes(x.pid)); return w ? w.path : ''; }
// Asks to close, like clicking the X: the program can still offer to save. Never forced.
// Never closes the foreground program. Returns the names of those that were asked.
function askClose(list, { spare = [] } = {}) {
  const a = load(), want = new Map(list.map((x) => [idOf(x.path), x.name])), keep = new Set(spare.map(idOf)), done = new Set();
  for (const w of windows()) { const k = idOf(w.path); if (!want.has(k) || keep.has(k) || SYSTEM.test(w.path)) continue; if (a.post(w.hwnd, 0x0010, 0, 0)) done.add(want.get(k)); }
  return [...done];
}
module.exports = { nameOf, merge, front, usage, top, trim, foreground, openApps, askClose, windows, idOf, SYSTEM };
