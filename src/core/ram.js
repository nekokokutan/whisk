// What to free, and how much really came out. One system call reads every process: private memory, processor cycles and start time.
// Memory that comes back within a minute was in use: it is not counted as freed.
const os = require('os'), mem = require('./mem'), games = require('./game');
const RECORD = /\\(obs(32|64)?|obs-browser-page|obs-ffmpeg-mux|streamlabs[^\\]*|xsplit[^\\]*|vmix(64)?|wirecast|medal[^\\]*|bandicam|action|fraps|dxtory|nvidia share|nvsphelper64|rittomi[^\\]*|vtube studio|vseeface|veadotube[^\\]*|zoom|audiodg)\.exe$/i;
const RENDER = /\\(afterfx|aerender|adobe premiere pro|adobe media encoder( \d+)?|ame|resolve|fusion|blender|ffmpeg|handbrake[^\\]*|cinema 4d|c4d|vegas\d*|houdini[^\\]*|maya|3dsmax|unrealeditor|unity|davinci[^\\]*|capcut|shotcut|kdenlive)\.exe$/i;
const SHELL = /\\(explorer|sihost|ctfmon|textinputhost|shellexperiencehost|startmenuexperiencehost|searchhost|applicationframehost|lockapp|dwm|csrss|winlogon|taskmgr)\.exe$/i;
const MB = 1048576, low = mem.idOf, wait = (ms) => new Promise((r) => setTimeout(r, ms));

let api = null, buf = Buffer.alloc(2 * MB);
function load() {
  if (api) return api;
  const koffi = require('koffi'), nt = koffi.load('ntdll.dll'), k = koffi.load('kernel32.dll');
  return api = {
    koffi, query: nt.func('int32 __stdcall NtQuerySystemInformation(int32 kind, _Out_ uint8 *data, uint32 size, _Out_ uint32 *need)'),
    open: k.func('intptr_t __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)'), close: k.func('bool __stdcall CloseHandle(intptr_t h)'), empty: k.func('bool __stdcall K32EmptyWorkingSet(intptr_t h)'),
    full: k.func('bool __stdcall QueryFullProcessImageNameW(intptr_t h, uint32 flags, _Out_ uint16 *name, _Inout_ uint32 *size)'),
  };
}
// pid -> { priv, cyc, born, name, up (parent) }. comp: what Windows spends keeping compressed memory.
function snap() {
  const a = load();
  for (let i = 0; ; i++) {
    const need = [0], s = a.query(5, buf, buf.length, need) >>> 0;
    if (s === 0) break;
    if (s !== 0xC0000004 || i > 6) throw new Error('NtQuerySystemInformation ' + s.toString(16));
    buf = Buffer.alloc(need[0] + 262144);
  }
  const base = BigInt(a.koffi.address(buf)), all = new Map(); let comp = 0;
  for (let o = 0; ;) {
    const next = buf.readUInt32LE(o), len = buf.readUInt16LE(o + 56), at = len ? Number(buf.readBigUInt64LE(o + 64) - base) : -1, pid = Number(buf.readBigUInt64LE(o + 80));
    const name = at > 0 && at + len <= buf.length ? buf.toString('utf16le', at, at + len) : '', priv = Number(buf.readBigInt64LE(o + 8));
    if (name === 'Memory Compression' || name === 'MemCompression') comp = priv;
    else all.set(pid, { pid, priv, cyc: Number(buf.readBigUInt64LE(o + 24)), born: String(buf.readBigInt64LE(o + 32)), name, up: Number(buf.readBigUInt64LE(o + 88)) });
    if (!next) break; o += next;
  }
  return { at: Date.now(), all, comp };
}
const paths = new Map(); // pid + start -> path
function pathOf(p) {
  const id = p.pid + ':' + p.born; if (paths.has(id)) return paths.get(id);
  const a = load(), h = a.open(0x1000, false, p.pid); let out = '';
  if (h) { try { const b = new Uint16Array(1024), n = [1024]; if (a.full(h, 0, b, n)) out = String.fromCharCode(...b.subarray(0, n[0])); } finally { a.close(h); } }
  if (paths.size > 4000) paths.clear(); paths.set(id, out); return out;
}
const HZ = ((os.cpus()[0] || {}).speed || 3000) * 1e6;
// Share of one core used between the two readings.
const loadOf = (a, b, secs) => (a && a.born === b.born ? Math.max(0, b.cyc - a.cyc) / (HZ * Math.max(.05, secs)) : 1);

// Which processes may give memory back. Pure, so every rule has a test.
// list: [{ pid, path, priv, load, win }]. mode: normal (only what is idle), strong (everything that is not protected), max (the button in aggressive mode: also the program in use and busy ones), beat (strong, by itself every few minutes).
function pick(list, { mode = 'normal', front = [], game = '', never = [], self = [], back = () => 0, recent = () => false, isGame = (p) => games.isGame(p, new Set()) } = {}) {
  const no = { has: (p) => never.some((n) => mem.covers(n, p)) }, fr = new Set(front.map(low).filter(Boolean)), g = low(game), group = new Map();
  for (const p of list) { const k = low(p.path), e = group.get(k) || { n: 0, load: 0 }; e.n++; e.load += p.load; group.set(k, e); }
  const out = [], kept = new Set();
  for (const p of list) {
    const k = low(p.path); if (!k || self.includes(p.pid)) continue;
    const e = group.get(k);
    if (no.has(k) || k === g || RECORD.test(k) || SHELL.test(k) || isGame(p.path) || (RENDER.test(k) && e.load >= .02) || (p.load >= .15 && mode !== 'max')) { kept.add(k); continue; }
    if (fr.has(k) && mode !== 'max') { if (e.n < 4 || p.win || p.load >= .001) { kept.add(k); continue; } } // program in use: only its sleeping parts, such as background tabs
    if (p.priv < (mode === 'normal' ? 4 : mode === 'beat' ? 20 : 1) * MB) continue;
    if (mode === 'normal' && (p.load >= .005 || back(p) >= .7)) continue;
    if (mode === 'beat' && (p.load >= .02 || back(p) >= .5 || recent(p))) continue;
    out.push(p);
  }
  return { out, kept: kept.size };
}

const HOUR = 3600e3, done = new Map(), came = new Map(); // pid + start -> when it was trimmed; the same -> { at, share that came back }
const key = (p) => p.pid + ':' + p.born;
let pending = [], seq = 0;
// Cleaned again before its minute was over: the newer cleanup takes the count over, from where the first one started.
function moved(p) { let from = p.priv; for (const x of pending) x.items = x.items.filter((i) => { if (i.pid !== p.pid || i.born !== p.born) return true; from = Math.max(from, i.from); return false; }); return from; }
const guarded = (p) => RECORD.test(p) || games.isGame(p, games.known()); // games, recording and live streaming: not even by the button on the line
// only: tests touch just these processes.
async function release({ mode = 'normal', front = [], game = '', never = [], self = [], only = null, path = '', gap = 1200, settle = 2500 } = {}) {
  const A = snap(); await wait(gap); const B = snap(), secs = (B.at - A.at) / 1000, wins = new Set(mem.windows().map((w) => w.pid)), ids = only && new Set(only);
  const list = []; for (const p of B.all.values()) { if (p.pid <= 4 || p.pid === process.pid || (ids && !ids.has(p.pid))) continue; const f = pathOf(p); if (f && (!path || (!SHELL.test(f) && (low(f) === low(path) || mem.nameOf(f) === mem.nameOf(path))))) list.push({ ...p, path: f, load: loadOf(A.all.get(p.pid), p, secs), win: wins.has(p.pid) }); }
  const now = Date.now(), picked = path ? { out: list.filter((p) => !self.includes(p.pid) && low(p.path) !== low(game) && !guarded(p.path) && !never.some((n) => mem.covers(n, p.path))), kept: 0 } // the person chose this program
    : pick(list, { isGame: (p) => games.isGame(p, games.known()), mode, front, game, never, self, recent: (p) => now - (done.get(key(p)) || 0) < 10 * 60e3, back: (p) => { const c = came.get(key(p)); return c && now - c.at < HOUR ? c.share : 0; } });
  const a = load(), items = [];
  for (const p of picked.out) { const h = a.open(0x1100, false, p.pid); if (!h) continue; try { if (a.empty(h)) { items.push({ pid: p.pid, born: p.born, path: p.path, was: p.priv, from: moved(p) }); done.set(key(p), now); } } finally { a.close(h); } }
  if (done.size > 5000) done.clear();
  await wait(settle); const C = snap(); let freed = 0;
  for (const i of items) { const n = C.all.get(i.pid); i.now = n && n.born === i.born ? n.priv : i.was; freed += Math.max(0, i.was - i.now); }
  const id = ++seq; pending.push({ id, items, comp: B.comp, at: now }); pending = pending.slice(-40);
  return { id, at: now, freed: Math.max(0, freed - Math.max(0, C.comp - B.comp)), asked: items.length, kept: picked.kept };
}
// About a minute later: what is still out, by program. Compressed memory takes some room of its own and is discounted.
function check({ id }) {
  const x = pending.find((p) => p.id === id); if (!x) return null; pending = pending.filter((p) => p !== x);
  const D = snap(), by = new Map();
  for (const i of x.items) {
    const n = D.all.get(i.pid); if (!n || n.born !== i.born) continue; // closed meanwhile: not our doing
    const e = by.get(low(i.path)) || { path: i.path, was: 0, out: 0 }; e.was += i.from; e.out += Math.max(0, i.from - n.priv); by.set(low(i.path), e); came.set(i.pid + ':' + i.born, { at: Date.now(), share: i.from ? Math.min(1, n.priv / i.from) : 0 });
  }
  const sum = [...by.values()].reduce((s, e) => s + e.out, 0), net = sum ? Math.max(0, sum - Math.max(0, D.comp - x.comp)) / sum : 0;
  if (came.size > 5000) came.clear();
  const names = new Map(); for (const e of by.values()) { const name = mem.nameOf(e.path), k = name.toLowerCase(), n = names.get(k) || { id: k, name, path: e.path, bytes: 0, top: 0 }; n.bytes += e.out * net; if (e.out > n.top) { n.top = e.out; n.path = e.path; } names.set(k, n); }
  return { id, at: x.at, bytes: Math.round(sum * net), apps: [...names.values()].map((n) => ({ id: n.id, name: n.name, path: n.path, bytes: Math.round(n.bytes) })).filter((n) => n.bytes >= MB) };
}
// Top users by private memory, the same number Task Manager shows. Same name, one line.
function top(n = 8, only = null) {
  const by = new Map();
  for (const p of snap().all.values()) { if (p.pid <= 4 || (only && !only.includes(p.pid))) continue; const f = pathOf(p); if (!f) continue; const e = by.get(low(f)) || { path: f, name: mem.nameOf(f), bytes: 0, count: 0 }; e.bytes += p.priv; e.count++; by.set(low(f), e); }
  return mem.merge([...by.values()]).slice(0, n).map((e) => ({ ...e, guarded: guarded(e.path) }));
}
module.exports = { guarded, snap, pathOf, loadOf, pick, release, check, top, RECORD, RENDER, SHELL };
