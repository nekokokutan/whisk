// Programs that stopped responding. Windows itself says whether a window hangs; this decides when it is worth telling.
const mem = require('./mem'), ram = require('./ram'), games = require('./game');
// Busy is not stuck: a render or a big file being opened also freezes the window.
function patience({ path, load }, quick = false) {
  if (quick) return 1500; // tests
  if (ram.RENDER.test(path)) return load >= .01 ? Infinity : 120e3;
  if (load >= .05) return 180e3;
  return games.isGame(path, games.known()) ? 60e3 : 20e3;
}
function follow({ now = Date.now, quick = false } = {}) {
  const seen = new Map();
  // list: [{ pid, born, path, load, hung }]. Returns { stuck: [new ones], back: [pids that recovered or closed] }.
  return {
    see(list) {
      const t = now(), out = { stuck: [], back: [] }, hung = new Map(); for (const w of list) if (w.hung) hung.set(w.pid + ':' + w.born, w);
      for (const [k, s] of seen) if (!hung.has(k)) { seen.delete(k); if (s.told) out.back.push(s.pid); }
      for (const [k, w] of hung) {
        const s = seen.get(k) || seen.set(k, { pid: w.pid, at: t, calm: t, told: false }).get(k), limit = patience(w, quick);
        if (limit === Infinity) s.calm = t; // working: the count starts over
        if (!s.told && t - s.calm >= limit) { s.told = true; out.stuck.push(w); }
      }
      return out;
    },
  };
}
let api = null, last = null, f = null;
function load() {
  if (api) return api;
  const koffi = require('koffi'), u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll');
  let ghost = () => 0; try { ghost = u.func('intptr_t __stdcall HungWindowFromGhostWindow(intptr_t h)'); } catch { /* older Windows */ }
  mem.usage(); const proto = koffi.proto('bool __stdcall WhiskHangProc(intptr_t hwnd, intptr_t lp)');
  return api = { koffi, proto, ghost, hung: u.func('bool __stdcall IsHungAppWindow(intptr_t h)'), each: u.func('bool __stdcall EnumWindows(WhiskHangProc *cb, intptr_t lp)'), visible: u.func('bool __stdcall IsWindowVisible(intptr_t h)'), title: u.func('int32 __stdcall GetWindowTextLengthW(intptr_t h)'), owner: u.func('intptr_t __stdcall GetWindow(intptr_t h, uint32 cmd)'),
    pid: u.func('uint32 __stdcall GetWindowThreadProcessId(intptr_t h, _Out_ uint32 *pid)'), cls: u.func('int32 __stdcall GetClassNameW(intptr_t h, _Out_ uint16 *n, int32 m)'), open: k.func('intptr_t __stdcall OpenProcess(uint32 a, bool i, uint32 p)'), close: k.func('bool __stdcall CloseHandle(intptr_t h)'), kill: k.func('bool __stdcall TerminateProcess(intptr_t h, uint32 code)'), wait: k.func('uint32 __stdcall WaitForSingleObject(intptr_t h, uint32 ms)') };
}
function hungPids() {
  const a = load(), pids = new Set();
  const cb = a.koffi.register((h) => {
    if (!a.visible(h) || a.owner(h, 4)) return true;
    const n = new Uint16Array(16), c = String.fromCharCode(...n.subarray(0, a.cls(h, n, 16))); if (c === 'Ghost') h = a.ghost(h) || h; // the frozen picture Windows shows on top of a stuck window
    if (!a.hung(h) || a.title(h) <= 0) return true;
    const p = [0]; a.pid(h, p); if (p[0] > 4) pids.add(p[0]); return true;
  }, a.koffi.pointer(a.proto));
  try { a.each(cb, 0); } finally { a.koffi.unregister(cb); }
  return pids;
}
function look({ self = [], only = null, quick = false } = {}) {
  if (!f) f = follow({ quick }); const pids = new Set([...hungPids()].filter((p) => !self.includes(p) && (!only || only.includes(p))));
  if (!pids.size) { last = null; return f.see([]); }
  const s = ram.snap(), secs = last ? (s.at - last.at) / 1000 : 1, list = [];
  for (const pid of pids) { const p = s.all.get(pid); if (!p) continue; const path = ram.pathOf(p); if (!path || ram.SHELL.test(path) || mem.SYSTEM.test(path)) continue; list.push({ pid, born: p.born, path, name: mem.nameOf(path), again: reopens(path), load: last ? ram.loadOf(last.all.get(pid), p, secs) : 1, hung: true }); }
  last = s; return f.see(list);
}
// Reopening only the .exe is enough for common programs, not for these.
const reopens = (p) => !/\\windowsapps\\|\\(javaw?|pythonw?|node|cmd|powershell|pwsh|rundll32|dllhost|mshta|msedgewebview2)\.exe$/i.test(p) && !games.isGame(p, games.known());
// Ends the stuck program and the processes it started from the same folder. Only after the person's click.
function end({ pid, born }) {
  const a = load(), s = ram.snap(), p = s.all.get(pid); if (!p || p.born !== born) return { gone: true };
  if (!hungPids().has(pid)) return { back: true }; // it answered again before the click
  const wins = new Set(mem.windows().map((w) => w.pid)); // a game or another program with its own window is left alone
  const dir = mem.idOf(ram.pathOf(p)).replace(/[^\\]+$/, ''), kill = [pid]; for (let i = 0; i < kill.length; i++) for (const x of s.all.values()) if (x.up === kill[i] && !kill.includes(x.pid) && !wins.has(x.pid) && !games.isGame(ram.pathOf(x), games.known()) && BigInt(x.born) >= BigInt(s.all.get(kill[i]).born) && dir && mem.idOf(ram.pathOf(x)).startsWith(dir)) kill.push(x.pid);
  let ok = false; for (const id of kill) { const h = a.open(0x100001, false, id); if (!h) continue; try { const r = a.kill(h, 1); if (id === pid) ok = r && a.wait(h, 5000) === 0; } finally { a.close(h); } }
  return { ok };
}
module.exports = { reopens, patience, follow, look, end };
