const { test, before } = require('node:test'), A = require('assert'), { execFileSync } = require('child_process'), L = require('../src/core/leitor'), S = require('../src/core/saude');
let exe; before(() => { exe = require('../build/leitor')(); });
const calc = (...a) => execFileSync(exe, ['conta', ...a], { encoding: 'utf8', windowsHide: true }).trim().split(/\r?\n/).map(Number), hex = (n) => (n >>> 0).toString(16);
test('AMD: the register in degrees, with the shift of newer chips and the one of the first Ryzens', () => {
  const r = (c, flags = 0) => hex(((c * 8) << 21) | flags);
  A.deepEqual(calc(`amd:${r(62)}:Ryzen 7 5700X`, `amd:${r(101, 0x80000)}:Ryzen 7 5700X`, `amd:${r(101, 0x30000)}:Ryzen 9 7900X`, `amd:${r(70)}:Ryzen 7 1700X`, `amd:${r(60)}:Ryzen 7 2700X`), [620, 520, 520, 500, 500]);
  A.deepEqual(calc('amd:0:x', 'amd:ffffffff:x', `amd:${r(3)}:x`, `amd:${r(130)}:x`), [-1, -1, -1, -1], 'nothing believable, nothing shown');
});
test('Intel: how far below its limit the chip is; without a valid limit or reading, nothing', () => {
  A.deepEqual(calc('tj:640000', 'tj:0', 'tj:ff0000', 'intel:88280000:100', 'intel:8280000:100', 'intel:88280000:-1', 'intel:80000000:100'), [100, -1, -1, 600, -1, -1, 1000]);
});
test('memory: DDR4 and DDR5 in their own formats, and below zero is refused', () => { A.deepEqual(calc('ddr4:a8c2', 'ddr4:0019', 'ddr5:02a8', 'ddr5:1ff0', 'ddr4:0000', 'ddr5:0000'), [425, -1, 425, -1, -1, -1]); });
test('a DDR4 stick says if it was made with a sensor; half a description says nothing', () => { A.deepEqual(calc('spd:1123:50c:0', 'spd:1123:50c:80', 'spd:1123:50b:80', 'spd:0:0:0', 'spd:ffffffff:50c:80'), [0, 1, -1, -1, -1]); });
test('the middle of three: an odd number, high or low, never gets out', () => { A.deepEqual(calc('meio:1f4:1100:510', 'meio:1f4:-1:510', 'meio:1f4:505:-1'), [510, 500, 500]); });
const board = ({ n = 2, at = 1000, cpu = 625, sticks = [], driver = 1 } = {}) => { const b = Buffer.alloc(64); b.writeUInt32LE(0x504D5457, 0); b.writeUInt32LE(1, 4); b.writeUInt32LE(n, 8); b.writeUInt32LE(driver, 12); b.writeBigUInt64LE(BigInt(at), 16); b.writeInt32LE(cpu, 24); b.writeInt32LE(-1, 28); b.writeUInt32LE(sticks.length, 32); sticks.forEach((s, i) => b.writeInt32LE(s, 36 + i * 4)); return b; };
test('our reader: fresh and whole, or nothing (also after sleep, when the clock jumped)', () => {
  A.deepEqual(L.parse(board({ sticks: [410, 435, -1] }), 3000), { cpu: 63, mem: 44, live: true, driver: true, sticks: 0, bare: false, old: true });
  for (const [b, now] of [[null, 0], [Buffer.alloc(64), 0], [board({ n: 3 }), 1500], [board({ n: 0 }), 1500], [board(), 1000 + 8 * 3600e3], [board({ at: 9000 }), 1000]]) A.equal(L.parse(b, now).live, false);
  const p = L.parse(board({ driver: 1 | 2 | 4 << 8 | L.REV << 16 }), 1500); A.deepEqual([p.driver, p.bare, p.sticks, p.old, p.mem], [true, true, 4, false, -1]);
  for (const cpu of [-1, 0, 20, 1300, 99999]) A.equal(L.parse(board({ cpu }), 1500).cpu, -1);
});
test('Core Temp: the hottest core, also in Fahrenheit or as distance to the limit', () => {
  const ct = (t, { f = 0, d = 0, tj = 100 } = {}) => { const b = Buffer.alloc(2688); b.writeUInt32LE(tj, 1024); b.writeUInt32LE(t.length, 1536); b.writeUInt32LE(1, 1540); t.forEach((x, i) => b.writeFloatLE(x, 1544 + i * 4)); b[2684] = f; b[2685] = d; return b; };
  A.equal(L.coreTemp(ct([51, 58, 55])).cpu, 58); A.equal(L.coreTemp(ct([122, 140], { f: 1 })).cpu, 60); A.equal(L.coreTemp(ct([40, 35], { d: 1 })).cpu, 65); A.equal(L.coreTemp(ct([0, 999, NaN])).cpu, -1); A.equal(L.coreTemp(null).cpu, -1); A.equal(L.coreTemp(ct([40], { d: 1, tj: 0 })).cpu, -1);
});
test('Afterburner: only the processor temperature, only while it is fresh', () => {
  const ab = (l, at) => { const b = Buffer.alloc(32 + l.length * 1324); [0x4D41484D, 0x20000, 32, l.length, 1324, at].forEach((v, i) => b.writeUInt32LE(v, i * 4)); l.forEach(([id, v], i) => { b.writeFloatLE(v, 32 + i * 1324 + 1300); b.writeUInt32LE(id, 32 + i * 1324 + 1320); }); return b; };
  A.equal(L.afterburner(ab([[0, 71], [0x80, 64.4]], 1000), 1010e3).cpu, 64); A.equal(L.afterburner(ab([[0, 71]], 1000), 1010e3).cpu, -1); A.equal(L.afterburner(ab([[0x80, 64]], 1000), 2000e3).cpu, -1); A.equal(L.afterburner(ab([[0x80, 3.4e38]], 1000), 1010e3).cpu, -1); A.equal(L.afterburner(Buffer.alloc(8)).cpu, -1);
});
test('our reader comes first, and without it the others stay', () => {
  const t = S.temps({ live: true, cpu: 61, mem: 40 }); A.deepEqual([t.cpu.c, t.cpu.from, t.mem.c], [61, 'whisk', 40]); const u = S.temps({ live: false, cpu: 99, mem: 99 }); A.ok(!u.cpu || u.cpu.from !== 'whisk');
});
test('PawnIO older than 2.1 is not enough', () => { A.deepEqual(['', '1.9', '2.0.1', '2.1.0', '2.2.0', '3.0'].map(L.enough), [false, false, false, true, true, true]); });
