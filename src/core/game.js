// Is the program in front a game? Uses what Windows already knows: its own list of games (Game Bar) and the folders of the game stores.
// Only reads: nothing is hooked, injected or opened inside the game, so anti-cheat has nothing to complain about.
const STORES = /\\(steamapps\\common|epic games|riot games|xboxgames|gog galaxy\\games|gog games|ubisoft game launcher\\games|ea games|origin games|rockstar games|battlestate games)\\/i;
const NOT = /\\(steamvr|wallpaper_engine|blender|obs studio|soundpad|aseprite|krita|godot engine|rpg maker[^\\]*|launcher|riot client)\\|\\[^\\]*(launcher|crash|setup|install|unins|anticheat|battleye|webhelper|redist)[^\\]*\.exe$|\\(riotclient|leagueclient)[^\\]*\.exe$/i;
const low = (p) => String(p || '').toLowerCase();
// known: Set with the lowercase paths from Windows' list.
function isGame(path, known) { return !!path && !NOT.test(path) && (known.has(low(path)) || STORES.test(path)); }

let api = null;
function load() {
  if (api) return api;
  const koffi = require('koffi'), a = koffi.load('advapi32.dll'), u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll');
  koffi.struct('WhiskGRect', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' }); koffi.struct('WhiskGMon', { cbSize: 'uint32', rc: 'WhiskGRect', work: 'WhiskGRect', flags: 'uint32' });
  return api = {
    open: a.func('int32 __stdcall RegOpenKeyExW(intptr_t root, str16 path, uint32 opt, uint32 access, _Out_ intptr_t *key)'), shut: a.func('int32 __stdcall RegCloseKey(intptr_t key)'),
    each: a.func('int32 __stdcall RegEnumKeyExW(intptr_t key, uint32 i, _Out_ uint16 *name, _Inout_ uint32 *len, void *r, void *c, void *cl, void *t)'),
    value: a.func('int32 __stdcall RegGetValueW(intptr_t key, str16 sub, str16 name, uint32 flags, void *type, _Out_ uint16 *data, _Inout_ uint32 *bytes)'),
    rect: u.func('bool __stdcall GetWindowRect(intptr_t h, _Out_ WhiskGRect *r)'), mon: u.func('intptr_t __stdcall MonitorFromWindow(intptr_t h, uint32 f)'), info: u.func('bool __stdcall GetMonitorInfoW(intptr_t m, _Inout_ WhiskGMon *i)'),
    proc: k.func('intptr_t __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)'), wait: k.func('uint32 __stdcall WaitForSingleObject(intptr_t h, uint32 ms)'), close: k.func('bool __stdcall CloseHandle(intptr_t h)'), exit: k.func('bool __stdcall GetExitCodeProcess(intptr_t h, _Out_ uint32 *code)'),
  };
}
const text = (b) => { const i = b.indexOf(0); return String.fromCharCode(...b.subarray(0, i < 0 ? b.length : i)); };
// HKCU\System\GameConfigStore: read only.
function windowsList() {
  const a = load(), out = new Set(), key = [0]; if (a.open(-2147483647, 'System\\GameConfigStore\\Children', 0, 0x20019, key) !== 0) return out;
  try {
    for (let i = 0; i < 5000; i++) {
      const n = new Uint16Array(256), len = [256]; if (a.each(key[0], i, n, len, null, null, null, null) !== 0) break;
      const v = new Uint16Array(1024), size = [2048]; if (a.value(key[0], text(n), 'MatchedExeFullPath', 2, null, v, size) === 0) { const p = low(text(v)); if (/\.exe$/.test(p)) out.add(p); }
    }
  } finally { a.shut(key[0]); }
  return out;
}
// The window in front takes a good part of its monitor: leaves out desktop pets and tiny tools sold as games.
function bigWindow({ hwnd: h }) {
  const a = load(), r = {}, i = { cbSize: 40, rc: {}, work: {}, flags: 0 }; if (!h || !a.rect(h, r) || !a.info(a.mon(h, 2), i)) return false;
  return (r.right - r.left) * (r.bottom - r.top) >= (i.rc.right - i.rc.left) * (i.rc.bottom - i.rc.top) * 0.3;
}
function alive(pid) {
  const a = load(), h = a.proc(0x1000, false, pid); if (!h) return false;
  try { const c = [0]; return !a.exit(h, c) || c[0] === 259; } finally { a.close(h); }
}

// Follows one game at a time. see(): what to do now, 'start', 'end' or ''. A game that reopens within two minutes (launchers, crashes) is not a new start.
function follow({ foreground, big = bigWindow, list = windowsList, live = alive, now = Date.now }) {
  let game = null, cand = '', last = { path: '', at: -1e12 }, known = new Set(), readAt = -1e12; const seen = new Map(); // path -> last time it was checked
  function game_(path) {
    if (now() - readAt > 60e3 && (!seen.has(path) || now() - seen.get(path) > 60e3)) { try { known = list(); } catch { /* keep the previous list */ } readAt = now(); }
    if (seen.size > 300) seen.clear(); seen.set(path, now()); return isGame(path, known);
  }
  return {
    game: () => game,
    stop() { game = null; cand = ''; },
    see() {
      if (game) { if (live(game.pid)) return ''; last = { path: game.path, at: now() }; game = null; return 'end'; }
      const f = foreground(); if (!f.path || !game_(f.path) || !big(f)) { cand = ''; return ''; }
      if (cand !== f.path) { cand = f.path; return ''; } // twice in a row: ignores windows that only flash by
      cand = ''; const again = last.path === f.path && now() - last.at < 120e3;
      game = { pid: f.pid, path: f.path, name: f.path.split('\\').pop().replace(/\.exe$/i, '').replace(/-Win64-Shipping$/i, '') }; return again ? 'again' : 'start';
    },
  };
}
let cache = null, cacheAt = -1e12;
function known() { if (Date.now() - cacheAt > 60e3) { cacheAt = Date.now(); try { cache = windowsList(); } catch { /* keep the previous list */ } } return cache || new Set(); }
module.exports = { known, isGame, windowsList, bigWindow, alive, follow };
