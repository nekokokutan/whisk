const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), H = require('../src/core/history');
const MB = 1048576, at = (y, m, d, h = 12) => new Date(y, m - 1, d, h, 5).getTime(), A = (id, mb) => ({ id, name: id.toUpperCase(), path: 'C:\\x\\' + id + '.exe', bytes: mb * MB });
test('soma por dia, hora e programa; semana, mês e ano', () => {
  const d = H.blank(), now = new Date(2026, 11, 22, 20);
  H.add(d, { at: at(2026, 12, 22, 14), apps: [A('discord', 200), A('nav', 300)] }); H.add(d, { at: at(2026, 12, 22, 14), apps: [A('discord', 100)], count: false }); H.add(d, { at: at(2026, 12, 21, 9), apps: [A('nav', 50)] }); H.add(d, { at: at(2026, 12, 20, 22), apps: [A('nav', 100)] }); H.add(d, { at: at(2026, 11, 3, 8), apps: [A('nav', 10)] }); H.addDisk(d, 5 * MB, at(2026, 12, 22));
  assert.deepEqual(H.today(d, now), { bytes: 600 * MB, n: 1 });
  const w = H.period(d, 'week', '', now); assert.equal(w.kb, 750 * 1024); assert.equal(w.n, 3); assert.equal(w.disk, 5 * 1024); assert.equal(w.most, 14); assert.equal(w.least, 9); assert.equal(w.bars.length, 7); assert.equal(w.bars[2].by.discord, 300 * 1024);
  assert.equal(w.hours[14].by.discord, 300 * 1024); const x = w.apps.find((a) => a.id === 'discord'); assert.equal(x.best, 14); assert.equal(x.name, 'DISCORD'); assert.ok(w.prev && !w.next);
  assert.equal(H.period(d, 'month', '', now).kb, 750 * 1024); assert.equal(H.period(d, 'year', '', now).kb, 760 * 1024); assert.equal(H.period(d, 'month', '2026-11-05', now).kb, 10 * 1024); assert.equal(H.period(d, 'month', '1999-01-01', now).from, '2026-11-01');
});
test('resumir os dias antigos não muda nenhuma soma', () => {
  const d = H.blank(), now = new Date(2026, 11, 22); for (let i = 0; i < 700; i += 3) { const t = new Date(2026, 11, 22 - i, i % 24, 5).getTime(); H.add(d, { at: t, apps: [A('nav', 10 + (i % 7)), A('chat', 5)] }); H.addDisk(d, 3 * MB, t); }
  const all = (x) => { const y = [2025, 2026].map((n) => H.period(x, 'year', n + '-05-05', now)); return JSON.stringify([y.map((p) => [p.kb, p.n, p.disk, p.bars.map((b) => b.kb), p.apps.map((a) => [a.id, a.kb]), p.hours.map((h) => h.kb)])]); };
  const before = all(d), big = JSON.stringify(d).length; H.prune(d, now); assert.equal(all(d), before); assert.ok(JSON.stringify(d).length < big); assert.ok(Object.keys(d.months).length > 5); H.prune(d, now); assert.equal(all(d), before);
});
test('grava, volta pela cópia e ignora lixo', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'whisk João Mônica ')), 'historico.json'), d = H.blank(); H.add(d, { apps: [A('nav', 9)] }); H.sample(d, 40); H.sample(d, 41); assert.equal(d.mem.length, 1); H.save(f, d); assert.deepEqual(H.load(f), JSON.parse(JSON.stringify(d))); H.save(f, d); fs.writeFileSync(f, '{ruim'); assert.equal(H.today(H.load(f)).bytes, 9 * MB);
  fs.writeFileSync(f, JSON.stringify({ v: 1, days: { x: 1, '2026-01-01': { n: -5, h: { 99: { a: 1 }, 3: { a: 'x', b: 7 } } } }, mem: [1, [1, 'a'], [2, 3]] })); const r = H.load(f); assert.deepEqual(r.days, { '2026-01-01': { n: 0, disk: 0, h: { 3: { b: 7 } } } }); assert.deepEqual(r.mem, [[2, 3]]);
});
test('quase nada não vira marca no gráfico', () => { const d = H.blank(); H.add(d, { apps: [A('nav', .5)] }); assert.equal(d.marks.length, 0); H.add(d, { apps: [A('nav', 5)] }); assert.equal(d.marks.length, 1); });
