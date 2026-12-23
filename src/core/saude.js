// How hard the PC is working, without administrator rights: processor, video card, memory and their temperatures. Only reads.
const os = require('os'), crypto = require('crypto'), fs = require('fs'), path = require('path');
let pdh = null, last = null, disks = null, tempAt = -1e12, temp = null, kmt = null, nvml = null, heatAt = -1e12, heat = null, lh = { at: -1e12, wait: 0, v: null, busy: false };

// Share of the processor used since the previous call. -1 on the first one.
function cpu() {
  let idle = 0, all = 0; for (const c of os.cpus()) { for (const n of Object.values(c.times)) all += n; idle += c.times.idle; }
  const p = last; last = { idle, all }; return p && all > p.all ? Math.round(100 * (1 - (idle - p.idle) / (all - p.all))) : -1;
}
// The same number Task Manager shows: the busiest engine of the video card. names: "pid_1_luid_0x0_0x1_phys_0_eng_3_engtype_Copy".
function busiest(list) {
  const by = new Map(); for (const [name, v] of list) { const m = /luid_(\w+_phys_\d+_eng_\d+)_/.exec(name); if (m && Number.isFinite(v) && v > 0) by.set(m[1], (by.get(m[1]) || 0) + v); }
  return Math.min(100, Math.round(Math.max(0, ...by.values())));
}
function gpu() {
  try {
    if (pdh === false) return -1;
    if (!pdh) {
      const koffi = require('koffi'), l = koffi.load('pdh.dll'), q = [0], c = [0];
      const a = { koffi, collect: l.func('uint32 __stdcall PdhCollectQueryData(intptr_t q)'), read: l.func('uint32 __stdcall PdhGetFormattedCounterArrayW(intptr_t c, uint32 f, _Inout_ uint32 *size, _Out_ uint32 *n, _Out_ uint8 *b)') };
      if (l.func('uint32 __stdcall PdhOpenQueryW(void *s, intptr_t u, _Out_ intptr_t *q)')(null, 0, q) || l.func('uint32 __stdcall PdhAddEnglishCounterW(intptr_t q, str16 p, intptr_t u, _Out_ intptr_t *c)')(q[0], '\\GPU Engine(*)\\Utilization Percentage', 0, c)) { pdh = false; return -1; }
      pdh = { ...a, q: q[0], c: c[0] }; pdh.collect(pdh.q); return -1; // needs two readings
    }
    if (pdh.collect(pdh.q)) return -1;
    const s = [0], n = [0]; pdh.read(pdh.c, 0x200, s, n, null); if (!s[0]) return -1; s[0] += 4096; const b = Buffer.alloc(s[0]); if (pdh.read(pdh.c, 0x200, s, n, b)) return -1;
    const base = BigInt(pdh.koffi.address(b)), list = [];
    for (let i = 0; i < n[0]; i++) { if (b.readUInt32LE(i * 24 + 8) > 1) continue; const v = b.readDoubleLE(i * 24 + 16); if (!(v > 0)) continue; const at = Number(b.readBigUInt64LE(i * 24) - base); let end = at; while (end + 1 < b.length && b.readUInt16LE(end)) end += 2; list.push([b.toString('utf16le', at, end), v]); }
    return busiest(list);
  } catch { pdh = false; return -1; }
}
// Hottest SSD that tells its temperature. Asks once a minute; opening the disk with no access rights wakes nothing up.
function ssd() {
  if (Date.now() - tempAt < 55e3) return temp; tempAt = Date.now(); temp = null;
  try {
    const koffi = require('koffi'), k = koffi.load('kernel32.dll');
    disks ||= { open: k.func('intptr_t __stdcall CreateFileW(str16 p, uint32 a, uint32 s, void *x, uint32 d, uint32 f, intptr_t t)'), close: k.func('bool __stdcall CloseHandle(intptr_t h)'), ask: k.func('bool __stdcall DeviceIoControl(intptr_t h, uint32 c, uint8 *i, uint32 il, _Out_ uint8 *o, uint32 ol, _Out_ uint32 *n, void *v)') };
    for (let i = 0; i < 16; i++) {
      const h = disks.open(`\\\\.\\PhysicalDrive${i}`, 0, 3, null, 3, 0, 0); if (h === -1 || h === 0 || h === -1n) continue;
      try {
        const q = Buffer.alloc(12), o = Buffer.alloc(512), n = [0]; q.writeUInt32LE(52, 0); if (!disks.ask(h, 0x2D1400, q, 12, o, 512, n, null) || n[0] < 28 || !o.readUInt16LE(12)) continue;
        const c = o.readInt16LE(26), limit = o.readInt16LE(10); if (c > 0 && c < 130 && (!temp || c > temp.c)) temp = { c, limit: limit > 40 && limit < 130 ? limit : 70 };
      } finally { disks.close(h); }
    }
    // SATA drives answer in another way
    for (const d of require('./discos').read({ ssd: true })) if (d.temp > 0 && (d.kind !== 'nvme' || !temp) && (!temp || d.temp > temp.c)) temp = { c: d.temp, limit: 70, common: true };
  } catch { /* no temperature on this PC */ }
  return temp;
}
// ---- temperatures of processor, video card and memory. Windows gives a common program only the video card's.
// When the maker gives no limit, a common one, said on the screen.
const LIMIT = { cpu: 95, gpu: 90, mem: 85 }, ok = (c) => Number.isFinite(c) && c > 0 && c < 130;
// Video card, as Task Manager shows it: any brand, no rights needed.
function kmtTemp() {
  if (kmt === false) return -1;
  try {
    if (!kmt) { const koffi = require('koffi'), g = koffi.load('gdi32.dll'); kmt = { koffi, list: g.func('int32 __stdcall D3DKMTEnumAdapters2(_Inout_ uint8 *p)'), ask: g.func('int32 __stdcall D3DKMTQueryAdapterInfo(uint8 *p)'), close: g.func('int32 __stdcall D3DKMTCloseAdapter(uint8 *p)') }; }
    const e = Buffer.alloc(16); if (kmt.list(e)) return -1; const n = Math.min(64, e.readUInt32LE(0)); if (!n) return -1; const a = Buffer.alloc(20 * n); e.writeBigUInt64LE(BigInt(kmt.koffi.address(a)), 8); if (kmt.list(e)) return -1;
    let best = -1;
    for (let i = 0; i < Math.min(n, e.readUInt32LE(0)); i++) {
      const h = a.readUInt32LE(i * 20), perf = Buffer.alloc(64), q = Buffer.alloc(24), x = Buffer.alloc(4); q.writeUInt32LE(h, 0); q.writeInt32LE(62, 4); q.writeBigUInt64LE(BigInt(kmt.koffi.address(perf)), 8); q.writeUInt32LE(64, 16); // 62: adapter performance data
      if (!kmt.ask(q)) { const c = Math.round(perf.readUInt32LE(56) / 10); if (ok(c)) best = Math.max(best, c); } x.writeUInt32LE(h, 0); kmt.close(x);
    }
    return best;
  } catch { kmt = false; return -1; }
}
// NVIDIA's own library, only when its driver already put it in Windows.
function nvmlTemp() {
  if (nvml === false) return -1;
  try {
    if (!nvml) { const f = [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'nvml.dll'), path.join(process.env.ProgramFiles || 'C:\\Program Files', 'NVIDIA Corporation', 'NVSMI', 'nvml.dll')].find((x) => fs.existsSync(x)); if (!f) { nvml = false; return -1; } const l = require('koffi').load(f); nvml = { init: l.func('int nvmlInit_v2()'), count: l.func('int nvmlDeviceGetCount_v2(_Out_ uint32 *n)'), get: l.func('int nvmlDeviceGetHandleByIndex_v2(uint32 i, _Out_ void **d)'), temp: l.func('int nvmlDeviceGetTemperature(void *d, int s, _Out_ uint32 *t)') }; if (nvml.init()) { nvml = false; return -1; } }
    const n = [0]; if (nvml.count(n)) return -1; let best = -1; for (let i = 0; i < Math.min(8, n[0]); i++) { const d = [null], t = [0]; if (!nvml.get(i, d) && !nvml.temp(d[0], 0, t) && ok(t[0])) best = Math.max(best, t[0]); } return best;
  } catch { nvml = false; return -1; }
}
// HWiNFO with "Shared Memory Support" on: its readings, only while it runs.
function hwParse(b, now = Date.now()) {
  const out = { cpu: -1, gpu: -1, mem: -1 }; if (b.length < 44 || b.readUInt32LE(0) !== 0x53695748 || now / 1000 - Number(b.readBigInt64LE(12)) > 300) return out; // 'HWiS', and fresh
  const off = b.readUInt32LE(32), size = b.readUInt32LE(36), n = b.readUInt32LE(40), text = (o) => { const e = b.indexOf(0, o); return b.toString('latin1', o, e < 0 || e > o + 128 ? o + 128 : e); }; let rank = 9;
  for (let i = 0; i < n && off + (i + 1) * size <= b.length && size >= 292; i++) {
    const o = off + i * size; if (b.readUInt32LE(o) !== 1) continue; const name = text(o + 12), v = Math.round(b.readDoubleLE(o + 284)); if (!ok(v)) continue; // 1: temperature
    const r = ['CPU Package', 'CPU (Tctl/Tdie)', 'CPU Die (average)', 'Core Max'].indexOf(name); if (r >= 0 && r < rank) { rank = r; out.cpu = v; }
    if (/^GPU Temperature$/i.test(name)) out.gpu = Math.max(out.gpu, v); if (/DIMM|SPD Hub|Memory Temperature/i.test(name)) out.mem = Math.max(out.mem, v);
  }
  return out;
}
let hwApi = null;
function hwinfo(name = 'Global\\HWiNFO_SENS_SM2') {
  try {
    if (!hwApi) { const koffi = require('koffi'), k = koffi.load('kernel32.dll'); hwApi = { open: k.func('intptr_t __stdcall OpenFileMappingW(uint32 a, bool i, str16 n)'), view: k.func('void * __stdcall MapViewOfFile(intptr_t h, uint32 a, uint32 hi, uint32 lo, uintptr_t n)'), unview: k.func('bool __stdcall UnmapViewOfFile(void *p)'), close: k.func('bool __stdcall CloseHandle(intptr_t h)'), copy: k.func('void __stdcall RtlMoveMemory(_Out_ uint8 *d, void *s, uintptr_t n)') }; }
    const h = hwApi.open(4, false, name); if (!h) return hwParse(Buffer.alloc(0)); // 4: read only
    try { const p = hwApi.view(h, 4, 0, 0, 0); if (!p) return hwParse(Buffer.alloc(0)); try { const head = Buffer.alloc(44); hwApi.copy(head, p, 44); const all = Math.min(4 << 20, head.readUInt32LE(32) + head.readUInt32LE(36) * head.readUInt32LE(40)), b = Buffer.alloc(Math.max(44, all)); hwApi.copy(b, p, b.length); return hwParse(b); } finally { hwApi.unview(p); } } finally { hwApi.close(h); }
  } catch { return hwParse(Buffer.alloc(0)); }
}
// LibreHardwareMonitor open: its sensors in Windows' own list (WMI). Asked in the background; without it, asks again only every 10 minutes.
function lhmParse(list) {
  const out = { cpu: -1, gpu: -1, mem: -1 }, of = (re, best) => { const l = list.filter((s) => re.test(s.Identifier || '') && ok(+s.Value)); const b = l.filter((s) => best.test(s.Name || '')); return (b.length ? b : l).reduce((m, s) => Math.max(m, Math.round(+s.Value)), -1); };
  if (!Array.isArray(list)) return out; out.cpu = of(/cpu\//i, /package|tctl|core max|core average/i); out.gpu = of(/\/gpu/i, /^GPU Core$/i); out.mem = of(/dimm|\/ram\/|memory\//i, /^$/); return out;
}
function lhm() {
  const now = Date.now(); if (!lh.busy && now - lh.at > (lh.v ? 55e3 : 600e3)) {
    lh.busy = true; lh.at = now;
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -Filter \"SensorType='Temperature'\" -ErrorAction Stop | Select-Object Identifier,Name,Value | ConvertTo-Json -Compress"], { windowsHide: true, timeout: 8000 }, (err, out) => { lh.busy = false; try { const j = JSON.parse(out); lh.v = err ? null : lhmParse(Array.isArray(j) ? j : [j]); } catch { lh.v = null; } });
  }
  return lh.v || { cpu: -1, gpu: -1, mem: -1 };
}
// { cpu, gpu, mem }, each { c, limit, from } or null when this PC does not tell it. Our own reader comes first, at every reading; the other programs, once a minute.
function temps(mine = null) {
  const top = (t) => { if (!mine || !mine.live) return t; const o = { ...t }; for (const k of ['cpu', 'mem']) if (ok(mine[k])) o[k] = { c: mine[k], limit: LIMIT[k], from: 'whisk' }; return o; };
  if (Date.now() - heatAt < 55e3) return top(heat); heatAt = Date.now();
  const hw = hwinfo(), l = lhm(), x2 = require('./leitor').others(), one = (k, list) => { const x = list.find(([v]) => ok(v)); return x ? { c: x[0], limit: LIMIT[k], from: x[1] } : null; };
  let g = kmtTemp(), gf = 'windows'; if (!ok(g)) { g = nvmlTemp(); gf = 'nvml'; }
  return top(heat = { cpu: one('cpu', [[hw.cpu, 'hwinfo'], [l.cpu, 'lhm'], [x2.coretemp.cpu, 'coretemp'], [x2.afterburner.cpu, 'afterburner']]), gpu: one('gpu', [[g, gf], [hw.gpu, 'hwinfo'], [l.gpu, 'lhm']]), mem: one('mem', [[hw.mem, 'hwinfo'], [l.mem, 'lhm']]) });
}
// What identifies this PC even after a format: the number the maker wrote in the board, already scrambled. '' when the maker left it blank.
function board(raw) {
  let uuid = '', serial = '';
  for (let o = 8; o + 4 <= raw.length;) {
    const type = raw[o], len = raw[o + 1]; if (len < 4) break; let e = o + len; const text = []; while (e < raw.length && raw[e]) { const z = raw.indexOf(0, e); if (z < 0) break; text.push(raw.toString('latin1', e, z)); e = z + 1; } if (!text.length) e++;
    if (type === 1 && len >= 24) uuid = raw.toString('hex', o + 8, o + 24); if (type === 2 && len >= 8 && !serial) serial = (text[raw[o + 7] - 1] || '').trim();
    if (type === 127) break; o = e + 1;
  }
  const blank = !uuid || new Set(uuid).size < 5 || /^0{8}|^03000200|^0{24}/.test(uuid); if (/^(default string|to be filled.*|none|n\/?a|o\.?e\.?m\.?|not (applicable|specified)|system serial.*|[0.x-]*|123456789\d*)$/i.test(serial)) serial = '';
  return blank && !serial ? '' : crypto.createHash('sha256').update(`whisk|pc|${blank ? '' : uuid}|${serial}`).digest('hex').slice(0, 24);
}
function machine() {
  try { const koffi = require('koffi'), f = koffi.load('kernel32.dll').func('uint32 __stdcall GetSystemFirmwareTable(uint32 p, uint32 id, _Out_ uint8 *b, uint32 n)'), n = f(0x52534D42, 0, null, 0); if (!n) return ''; const b = Buffer.alloc(n); f(0x52534D42, 0, b, n); return board(b); } catch { return ''; }
}
async function read() { const mine = await require('./leitor').own(); return { cpu: cpu(), gpu: gpu(), mem: Math.round(100 * (1 - os.freemem() / os.totalmem())), ssd: ssd(), temps: temps(mine), reader: { live: mine.live, driver: mine.driver, sticks: mine.sticks, bare: mine.bare, old: mine.old } }; }
module.exports = { read, cpu, gpu, ssd, temps, busiest, board, machine, hwParse, hwinfo, lhmParse, kmtTemp, LIMIT };
