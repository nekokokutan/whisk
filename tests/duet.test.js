const { test } = require('node:test'), A = require('assert'), mem = require('../src/core/mem'), H = require('../src/core/history'), hang = require('../src/core/hang'), ram = require('../src/core/ram');
test('a protected program stays protected after an update and with its helpers', () => {
  const d = 'C:\\Users\\Ana\\AppData\\Local\\Discord\\app-1.0.9001\\Discord.exe';
  A.ok(mem.covers(d, 'C:\\Users\\Ana\\AppData\\Local\\Discord\\app-1.0.9002\\Discord.exe')); A.ok(mem.covers(d, 'C:\\Users\\Ana\\AppData\\Local\\Discord\\app-1.0.9002\\ajuda.exe'));
  A.ok(!mem.covers(d, 'C:\\Users\\Ana\\AppData\\Local\\Slack\\app-4.1.0\\slack.exe')); A.ok(!mem.covers('C:\\Program Files\\solto.exe', 'C:\\Program Files\\Outro\\x.exe')); A.ok(!mem.covers('C:\\java\\bin\\javaw.exe', 'D:\\outro\\javaw.exe')); A.ok(!mem.covers('', ''));
});
test('damaged history keeps the good days', () => {
  const fs = require('fs'), f = require('path').join(fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'w7-')), 'h.json');
  fs.writeFileSync(f, JSON.stringify({ v: 1, days: { '2026-12-20': null, '2026-12-21': { n: 1, disk: 0, a: { x: 5 }, t: { 14: 5, 99: 7 } } }, apps: { x: { name: 'X', path: '' }, y: { name: 'Y', path: '' } } }));
  const h = H.load(f); A.equal(h.days['2026-12-21'].a.x, 5); A.equal(h.days['2026-12-21'].t[99], undefined); H.period(h, 'week', '', new Date(2026, 11, 22)); H.prune(h, new Date(2026, 11, 22)); A.deepEqual(Object.keys(h.apps), ['x']);
});
test('clock set back: the graph goes on', () => { const d = { mem: [[1000, 5], [9000, 6]] }; H.sample(d, 7, 1005 * 60e3); A.deepEqual(d.mem, [[1000, 5], [1005, 7]]); });
test('open again only where the file alone is enough', () => { A.ok(hang.reopens('C:\\Program Files\\X\\x.exe')); A.ok(!hang.reopens('C:\\java\\javaw.exe')); A.ok(!hang.reopens('D:\\steamapps\\common\\J\\j.exe')); });
test('recording and games are guarded', () => { A.ok(ram.guarded('C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe')); A.ok(!ram.guarded('C:\\Program Files\\X\\x.exe')); });
