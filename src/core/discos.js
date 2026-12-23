// Health of each disk, as the disk itself tells it (SMART), without administrator rights. Only reads.
// Never guesses: a number the maker does not explain is left out, and a disk that tells nothing says so.
const crypto = require('crypto');
let api = null;
function win() {
  if (api) return api; const k = require('koffi').load('kernel32.dll');
  return api = { open: k.func('intptr_t __stdcall CreateFileW(str16 p, uint32 a, uint32 s, void *x, uint32 d, uint32 f, intptr_t t)'), close: k.func('bool __stdcall CloseHandle(intptr_t h)'), ask: k.func('bool __stdcall DeviceIoControl(intptr_t h, uint32 c, uint8 *i, uint32 il, _Out_ uint8 *o, uint32 ol, _Out_ uint32 *n, void *v)'), power: k.func('bool __stdcall GetDevicePowerState(intptr_t h, _Out_ int32 *on)') };
}
const text = (b, o) => { if (!o || o >= b.length) return ''; const e = b.indexOf(0, o); return b.toString('latin1', o, e < 0 ? b.length : e).replace(/\s+/g, ' ').trim(); };
const heat = (c) => (c > 0 && c < 120 ? c : -1), hoursOk = (h) => (h >= 0 && h < 3e5 ? h : -1);

// ATA: 30 attributes of 12 bytes, and a checksum. null when it is not that.
function attrs(b) {
  if (b.length < 512 || b.subarray(0, 512).reduce((x, y) => x + y, 0) % 256) return null;
  const m = new Map(); for (let i = 0; i < 30; i++) { const o = 2 + i * 12; if (b[o]) m.set(b[o], { value: b[o + 3], low: b.readUInt16LE(o + 5), raw: b.readUInt32LE(o + 5), byte: b[o + 5] }); }
  return m.size >= 3 ? m : null;
}
// Life left of a SATA SSD, in %. Each maker writes it in a different place; an unknown one gives -1.
function lifeOf(model, m) {
  const v = (id) => (m.has(id) && m.get(id).value <= 100 ? m.get(id).value : -1);
  if (/samsung/i.test(model)) return v(177); if (/crucial|micron|^ct\d/i.test(model)) return v(202); if (/intel/i.test(model)) return v(233); if (/kingston/i.test(model)) return v(231);
  if ([161, 163, 164, 167, 168, 169].every((id) => m.has(id))) { const r = m.get(169).raw; return r <= 100 ? r : -1; } // Silicon Motion controllers, used by many brands
  return -1;
}
// why: what is wrong, in codes the screen turns into words. state: good, care, bad.
function ata(model, hdd, failing, b) {
  const m = attrs(b); if (!m) return null; const low = (id) => (m.has(id) ? m.get(id).low : 0), life = hdd ? -1 : lifeOf(model, m), t = m.get(194) || m.get(190), h = m.get(9);
  const moved = low(5), waiting = low(197), lost = low(198), why = [];
  if (failing) why.push('fails'); if (life === 0) why.push('worn'); else if (life > 0 && life <= 10) why.push('wearing'); if (hdd && (moved || waiting || lost)) why.push('sectors');
  return { state: failing ? 'bad' : why.length ? 'care' : 'good', why, temp: t ? heat(t.byte) : -1, hours: h ? hoursOk(h.raw) : -1, life, sectors: hdd ? moved + waiting + lost : -1 };
}
// NVMe: the health page every drive must have. used can pass 100%.
function nvme(d) {
  if (d.length < 176) return null; const warn = d[0], spare = d[3], least = d[4], used = d[5], c = d.readUInt16LE(1) - 273; if (!d.readUInt16LE(1) || spare > 100) return null;
  const why = [], life = Math.max(0, 100 - used); if (warn & 0x0c) why.push('fails'); if (warn & 1 || (least && spare < least)) why.push('spare'); if (warn & 0x10) why.push('fails'); // bit 1 is only heat, which has its own notice
  const bad = why.length > 0; if (life === 0) why.push('worn'); else if (life <= 10) why.push('wearing');
  return { state: bad ? 'bad' : why.length ? 'care' : 'good', why: [...new Set(why)], temp: heat(c), hours: hoursOk(Number(d.readBigUInt64LE(128))), life, sectors: -1 };
}
function letters(a) {
  const by = new Map(); for (let i = 67; i <= 90; i++) {
    const c = String.fromCharCode(i), h = a.open(`\\\\.\\${c}:`, 0, 3, null, 3, 0, 0); if (h === -1 || h === 0) continue;
    try { const o = Buffer.alloc(512), n = [0]; if (a.ask(h, 0x560000, null, 0, o, 512, n, null)) for (let j = 0; j < Math.min(20, o.readUInt32LE(0)); j++) { const d = o.readUInt32LE(8 + j * 24); by.set(d, [...(by.get(d) || []), c]); } } finally { a.close(h); }
  } return by;
}
// One entry per disk. state '' = this disk does not tell. asleep: a hard disk that is resting is not woken up. ssd: only those, for the temperature of every minute.
function read({ ssd = false } = {}) {
  if (process.platform !== 'win32') return []; const a = win(), by = ssd ? new Map() : letters(a), out = [];
  for (let i = 0; i < 32; i++) {
    const h = a.open(`\\\\.\\PhysicalDrive${i}`, 0, 3, null, 3, 0, 0); if (h === -1 || h === 0) continue;
    try {
      const q = Buffer.alloc(12), o = Buffer.alloc(1024), n = [0]; if (!a.ask(h, 0x2D1400, q, 12, o, 1024, n, null) || n[0] < 32) continue;
      const bus = o.readUInt32LE(28), name = [text(o, o.readUInt32LE(12)), text(o, o.readUInt32LE(16))].filter((x) => x && !/^(ata|nvme)$/i.test(x)).join(' ') || `#${i}`; if ([14, 15, 16].includes(bus)) continue; // virtual disks and storage pools have no health of their own
      const p = Buffer.alloc(64); q.writeUInt32LE(7, 0); const hdd = bus !== 17 && a.ask(h, 0x2D1400, q, 12, p, 64, n, null) && n[0] > 8 ? !!p[8] : false, on = [1]; if (ssd && hdd) continue;
      const d = { id: crypto.createHash('sha256').update(`whisk|disk|${name}|${text(o, o.readUInt32LE(24))}`).digest('hex').slice(0, 16), name, hdd, kind: bus === 17 ? 'nvme' : bus === 7 ? 'usb' : 'sata', letters: by.get(i) || [], state: '', why: [], temp: -1, hours: -1, life: -1, sectors: -1 }; out.push(d);
      if (hdd && a.power(h, on) && !on[0]) { d.asleep = true; continue; }
      let r = null;
      if (bus === 17) { const x = Buffer.alloc(560), y = Buffer.alloc(560); [50, 0, 3, 2, 2, 0, 40, 512].forEach((v, j) => x.writeUInt32LE(v, j * 4)); if (a.ask(h, 0x2D1400, x, 560, y, 560, n, null) && n[0] >= 560) r = nvme(y.subarray(48)); } // property 50: a page of the device; 3 = NVMe, page 2 = health
      else { const y = Buffer.alloc(516); if (a.ask(h, 0x2D1100, null, 0, y, 516, n, null) && n[0] >= 516) r = ata(name, hdd, !!y.readUInt32LE(0), y.subarray(4)); }
      if (r) Object.assign(d, r);
    } finally { a.close(h); }
  }
  return out;
}
// One notice when a disk gets worse, never the same one twice; a failing disk is told again after a week. told: id -> { s, at }, kept on this PC.
function due(list, told, now = Date.now()) {
  for (const d of list) if (d.state === 'good') delete told[d.id];
  const worse = (d) => { const o = told[d.id]; return !o || (d.state === 'bad' && (o.s !== 'bad' || now - o.at > 7 * 864e5)); };
  return list.filter((d) => (d.state === 'bad' || d.state === 'care') && worse(d)).sort((a, b) => (b.state === 'bad') - (a.state === 'bad'))[0] || null;
}
module.exports = { read, due, ata, nvme, attrs, lifeOf };
