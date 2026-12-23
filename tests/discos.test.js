const { test } = require('node:test'), A = require('assert'), D = require('../src/core/discos');
// A SMART answer: [id, value, raw] each, with its checksum.
function smart(list) { const b = Buffer.alloc(512); list.forEach(([id, value, raw], i) => { const o = 2 + i * 12; b[o] = id; b[o + 3] = value; b.writeUInt32LE(raw, o + 5); }); b[511] = (256 - (b.reduce((x, y) => x + y, 0) % 256)) % 256; return b; }
const HD = (moved, waiting) => smart([[1, 200, 0], [5, 200, moved], [9, 84, 12042], [194, 111, 32], [197, 200, waiting], [198, 200, 0]]);
function page({ warn = 0, c = 43, spare = 95, least = 10, used = 45, hours = 18750 } = {}) { const b = Buffer.alloc(512); b[0] = warn; b.writeUInt16LE(c + 273, 1); b[3] = spare; b[4] = least; b[5] = used; b.writeBigUInt64LE(BigInt(hours), 128); return b; }
test('hard disk: good with no bad sectors, caution with some, bad when the disk itself says so', () => {
  A.deepEqual(D.ata('WDC', true, false, HD(0, 0)), { state: 'good', why: [], temp: 32, hours: 12042, life: -1, sectors: 0 });
  const c = D.ata('WDC', true, false, HD(8, 3)); A.equal(c.state, 'care'); A.deepEqual(c.why, ['sectors']); A.equal(c.sectors, 11);
  const f = D.ata('WDC', true, true, HD(8, 0)); A.equal(f.state, 'bad'); A.deepEqual(f.why, ['fails', 'sectors']);
});
test('damaged or strange answers: nothing is made up', () => {
  const b = HD(0, 0); b[20] ^= 5; A.equal(D.ata('WDC', true, false, b), null); A.equal(D.ata('WDC', true, false, Buffer.alloc(512)), null); A.equal(D.ata('WDC', true, false, Buffer.alloc(20)), null);
  A.equal(D.nvme(Buffer.alloc(512)), null); A.equal(D.nvme(Buffer.alloc(10)), null); A.equal(D.ata('WDC', true, false, smart([[9, 1, 4e9], [5, 1, 0], [1, 1, 0]])).hours, -1);
});
test('SATA SSD: life where each maker writes it, and unknown makers have none', () => {
  const m = (l) => D.attrs(smart([[1, 100, 0], [12, 99, 5], ...l]));
  A.equal(D.lifeOf('Samsung SSD 870', m([[177, 88, 120]])), 88); A.equal(D.lifeOf('CT500MX500', m([[202, 71, 29]])), 71); A.equal(D.lifeOf('KINGSTON SA400', m([[231, 64, 64]])), 64); A.equal(D.lifeOf('Marca X', m([[231, 3, 3]])), -1);
  A.equal(D.lifeOf('P3-1TB', m([161, 163, 164, 167, 168, 169].map((id) => [id, 100, id === 169 ? 92 : 0]))), 92);
  const s = D.ata('Samsung SSD 870', false, false, smart([[177, 6, 900], [9, 90, 10], [190, 60, 40], [5, 100, 12]])); A.equal(s.state, 'care'); A.deepEqual(s.why, ['wearing']); A.equal(s.temp, 40);
});
test('NVMe: its own page; heat alone is not a failing disk', () => {
  A.deepEqual(D.nvme(page()), { state: 'good', why: [], temp: 43, hours: 18750, life: 55, sectors: -1 }); A.equal(D.nvme(page({ warn: 2, c: 85 })).state, 'good');
  A.deepEqual(D.nvme(page({ used: 120 })).why, ['worn']); A.equal(D.nvme(page({ used: 120 })).state, 'care'); A.equal(D.nvme(page({ warn: 4 })).state, 'bad'); A.equal(D.nvme(page({ warn: 8 })).state, 'bad'); A.deepEqual(D.nvme(page({ spare: 5 })).why, ['spare']);
});
test('one notice when it gets worse, a failing one again after a week, and a recovered one starts over', () => {
  const told = {}, x = (id, state) => ({ id, state }), T = 1e12, tell = (l, at) => { const d = D.due(l, told, at); if (d) told[d.id] = { s: d.state, at }; return d && d.id; };
  A.equal(tell([x('a', 'good'), x('b', 'care'), x('c', 'bad'), x('d', '')], T), 'c', 'the worst first'); A.equal(tell([x('b', 'care'), x('c', 'bad')], T), 'b'); A.equal(tell([x('b', 'care'), x('c', 'bad')], T + 864e5), null);
  A.equal(tell([x('b', 'bad'), x('c', 'bad')], T + 864e5), 'b', 'got worse'); A.equal(tell([x('b', 'bad'), x('c', 'bad')], T + 7.5 * 864e5), 'c'); D.due([x('b', 'good')], told, T); A.ok(!told.b);
});
test('this PC: each disk with a name and a known state, only reading', { skip: process.platform !== 'win32' }, () => { for (const d of D.read()) { A.ok(d.name); A.ok(['', 'good', 'care', 'bad'].includes(d.state)); A.match(d.id, /^[0-9a-f]{16}$/); } });
