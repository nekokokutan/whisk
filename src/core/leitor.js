// Processor and memory temperatures: Whisk's own optional reader (build/leitor, over the PawnIO driver) and, without it,
// other programs that are open and already share theirs. Everything here only reads, and never waits long.
const fs = require('fs'), path = require('path');
const DRIVER = { version: '2.2.0', exe: 'https://github.com/namazso/PawnIO.Setup/releases/download/2.2.0/PawnIO_setup.exe', sha256: '1f519a22e47187f70a1379a48ca604981c4fcf694f4e65b734aaa74a9fba3032' };
const REV = 2; // revision of build/leitor/WhiskTemp.cs: an older one installed is offered an update
const none = () => ({ cpu: -1, mem: -1 }), believable = (c) => Number.isFinite(c) && c >= 5 && c <= 125; // outside this it is a wrong reading, not a temperature
let api = null;
function win() {
  if (api) return api; const koffi = require('koffi'), k = koffi.load('kernel32.dll'), v = koffi.load('advapi32.dll');
  return api = { koffi, open: k.func('intptr_t __stdcall OpenFileMappingW(uint32 a, bool i, str16 n)'), view: k.func('void * __stdcall MapViewOfFile(intptr_t h, uint32 a, uint32 hi, uint32 lo, uintptr_t n)'), unview: k.func('bool __stdcall UnmapViewOfFile(void *p)'), close: k.func('bool __stdcall CloseHandle(intptr_t h)'), copy: k.func('void __stdcall RtlMoveMemory(_Out_ uint8 *d, void *s, uintptr_t n)'),
    event: k.func('intptr_t __stdcall OpenEventW(uint32 a, bool i, str16 n)'), set: k.func('bool __stdcall SetEvent(intptr_t h)'), clock: k.func('uint64 __stdcall GetTickCount64()'), reg: v.func('int32 __stdcall RegGetValueW(intptr_t k, str16 s, str16 v, uint32 f, void *t, _Out_ uint8 *d, _Inout_ uint32 *n)') };
}
// A shared block of another program, copied out. null when that program is not open. size(head) says how much to take.
function shared(names, head, size) {
  const a = win(); for (const n of names) {
    const h = a.open(4, false, n); if (!h) continue; // 4: read only
    try { const p = a.view(h, 4, 0, 0, 0); if (!p) continue; try { const b = Buffer.alloc(head); a.copy(b, p, head); const all = Math.min(4 << 20, size ? size(b) : head); if (all <= head) return b; const w = Buffer.alloc(all); a.copy(w, p, all); return w; } finally { a.unview(p); } } finally { a.close(h); }
  } return null;
}
// ---- our reader. See Board in build/leitor/WhiskTemp.cs. now: ms since Windows started, which also counts sleep.
function parse(b, now) {
  const out = { ...none(), live: false, driver: false, sticks: 0, bare: false, old: false }; if (!b || b.length < 64 || b.readUInt32LE(0) !== 0x504D5457 || b.readUInt32LE(4) !== 1) return out;
  const age = now - Number(b.readBigUInt64LE(16)); if (b.readUInt32LE(8) % 2 || !b.readUInt32LE(8) || age < 0 || age > 20000) return out; // half written, never written, or old
  const c = (o) => { const v = b.readInt32LE(o) / 10; return believable(v) ? Math.round(v) : -1; }, n = Math.min(7, b.readUInt32LE(32)); out.live = true; const about = b.readUInt32LE(12); out.driver = !!(about & 1); out.bare = !!(about & 2); out.old = ((about >>> 16) & 255) < REV; out.cpu = c(24); out.sticks = (about >>> 8) & 255;
  for (let i = 0; i < n; i++) out.mem = Math.max(out.mem, c(36 + i * 4)); return out;
}
const board = () => shared(['Global\\WhiskTemp'], 64), count = (b) => (b ? b.readUInt32LE(8) : -1), nap = (ms) => new Promise((r) => setTimeout(r, ms));
// Asks for a new reading and gives it up to a second; after that, whatever is still fresh.
async function own() {
  try {
    const a = win(), first = board(); if (!first) return parse(null, 0); const h = a.event(2, false, 'Global\\WhiskTemp-ask'); if (!h) return parse(null, 0); try { a.set(h); } finally { a.close(h); } // 2: only to set it
    for (let i = 0; i < 10; i++) { await nap(100); const b = board(), n = count(b); if (n !== count(first) && n % 2 === 0) return parse(b, Number(a.clock())); } return parse(board(), Number(a.clock()));
  } catch { return parse(null, 0); }
}
// ---- Core Temp, while it is open.
function coreTemp(b) {
  const out = none(); if (!b || b.length < 2688) return out; const n = Math.min(256, b.readUInt32LE(1536) * Math.max(1, b.readUInt32LE(1540))); let best = -1;
  for (let i = 0; i < n; i++) { let t = b.readFloatLE(1544 + i * 4); if (b[2685]) { const tj = b.readUInt32LE(1024); if (tj < 60 || tj > 125) continue; t = tj - t; } else if (b[2684]) t = (t - 32) / 1.8; if (believable(t)) best = Math.max(best, Math.round(t)); } out.cpu = best; return out;
}
// ---- MSI Afterburner, while it is open and showing the processor temperature.
function afterburner(b, now = Date.now()) {
  const out = none(); if (!b || b.length < 32 || b.readUInt32LE(0) !== 0x4D41484D) return out; const off = b.readUInt32LE(8), n = b.readUInt32LE(12), size = b.readUInt32LE(16); if (size < 1324 || now / 1000 - b.readUInt32LE(20) > 60) return out;
  for (let i = 0; i < n && off + (i + 1) * size <= b.length; i++) { const o = off + i * size, t = b.readFloatLE(o + 1300); if (b.readUInt32LE(o + 1320) === 0x80 && believable(t)) out.cpu = Math.round(t); } return out;
}
function others() {
  let c = none(), m = none(); try { c = coreTemp(shared(['CoreTempMappingObjectEx', 'Global\\CoreTempMappingObjectEx'], 2688)); } catch { /* not there */ }
  try { m = afterburner(shared(['MAHMSharedMemory', 'Global\\MAHMSharedMemory'], 32, (h) => h.readUInt32LE(8) + h.readUInt32LE(12) * h.readUInt32LE(16))); } catch { /* not there */ }
  return { coretemp: c, afterburner: m };
}
// Is the reader installed, and which PawnIO this PC has ('' = none).
function reg(key, name) { const a = win(), b = Buffer.alloc(512), n = [512]; return a.reg(-2147483646, key, name, 0x10000 | 0xFFFF, null, b, n) ? null : b.subarray(0, n[0]); } // HKLM, 64-bit view
function state() {
  try { const v = reg('SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\PawnIO', 'DisplayVersion'), s = reg('SYSTEM\\CurrentControlSet\\Services\\WhiskTemp', 'ImagePath'), d = reg('SYSTEM\\CurrentControlSet\\Services\\WhiskTemp', 'DeleteFlag'); return { on: !!s && !d, driver: v ? v.toString('utf16le').replace(/\0.*$/s, '') : '' }; } catch { return { on: false, driver: '' }; }
}
// ---- turning on and off, from the window's process. One question from Windows; cancelling it changes nothing.
const EXE = () => { const p = process.resourcesPath && path.join(process.resourcesPath, 'leitor', 'WhiskTemp.exe'); return p && fs.existsSync(p) ? p : path.join(__dirname, '..', '..', '.pack', 'leitor', 'WhiskTemp.exe'); };
const CODES = { 0: 'ok', 3010: 'restart', 5: 'denied', 10: 'system', 20: 'driver', 21: 'driver', 22: 'driver', 30: 'service', 31: 'service', 32: 'service', 33: 'service', 40: 'leftover' };
function elevated(args, hwnd) {
  const { koffi } = win(), T = koffi.types && api.info ? api.info : (api.info = koffi.struct('WhiskShellExec', { cbSize: 'uint32', fMask: 'uint32', hwnd: 'intptr_t', lpVerb: 'str16', lpFile: 'str16', lpParameters: 'str16', lpDirectory: 'str16', nShow: 'int32', hInstApp: 'intptr_t', lpIDList: 'intptr_t', lpClass: 'str16', hkeyClass: 'intptr_t', dwHotKey: 'uint32', hIcon: 'intptr_t', hProcess: 'intptr_t' }));
  if (!api.shell) { api.shell = koffi.load('shell32.dll').func('__stdcall', 'ShellExecuteExW', 'bool', [koffi.inout(koffi.pointer(T))]); const k = koffi.load('kernel32.dll'); api.wait = k.func('uint32 __stdcall WaitForSingleObject(intptr_t h, uint32 ms)'); api.code = k.func('bool __stdcall GetExitCodeProcess(intptr_t h, _Out_ uint32 *c)'); }
  const i = { cbSize: koffi.sizeof(T), fMask: 0x40 | 0x400 | 0x100, hwnd, lpVerb: 'runas', lpFile: EXE(), lpParameters: args, lpDirectory: null, nShow: 0, hInstApp: 0, lpIDList: 0, lpClass: null, hkeyClass: 0, dwHotKey: 0, hIcon: 0, hProcess: 0 };
  return new Promise((ok) => api.shell.async(i, (err, yes) => {
    if (err || !yes || !i.hProcess) return ok(Number(i.hInstApp) === 5 ? 'cancelled' : 'start');
    api.wait.async(i.hProcess, 240000, (e, r) => { const c = [0]; api.code(i.hProcess, c); api.close(i.hProcess); ok(e || r ? 'slow' : CODES[c[0]] || 'unknown'); });
  }));
}
const enough = (v) => { const [a, b] = String(v).split('.').map(Number); return a > 2 || (a === 2 && b >= 1); }; // 2.0 was still refused by FACEIT
// download(info) comes from updater.js: it only gives back a file whose SHA-256 is the expected one.
async function on(download, hwnd, step = () => {}) {
  let f = ''; if (!enough(state().driver)) { step('baixando'); try { f = await download(DRIVER); } catch (e) { return { r: 'download', why: e.message }; } }
  try { step('permissao'); return { r: await elevated(`ligar "${f}"`, hwnd) }; } finally { if (f) try { fs.rmSync(path.dirname(f), { recursive: true, force: true }); } catch { /* Whisk's own cleaning takes it */ } }
}
const off = async (hwnd) => ({ r: await elevated('remover', hwnd) });
module.exports = { REV, own, others, parse, coreTemp, afterburner, state, on, off, enough, believable, DRIVER, EXE };
