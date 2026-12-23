const { test } = require('node:test'), A = require('assert'), hotWatch = require('../src/core/quente');
const HOT = { c: 72, limit: 70 }, COOL = { c: 50, limit: 70 }, M = 60e3, T = 1.8e12;
test('hot SSD: one notice after two minutes, again only after an hour', () => {
  const due = hotWatch(); A.equal(due(HOT, T), false); A.equal(due(HOT, T + M), false); A.equal(due(HOT, T + 2 * M), true); A.equal(due(HOT, T + 3 * M), false); A.equal(due(HOT, T + 59 * M), false); A.equal(due(HOT, T + 62 * M), true);
});
test('hot SSD: cooling down starts the two minutes again', () => { const due = hotWatch(); due(HOT, T); due(COOL, T + M); A.equal(due(HOT, T + 2 * M), false); A.equal(due(HOT, T + 4 * M), true); });
test('hot SSD during a fullscreen game: waits, then tells right after it ends', () => {
  const due = hotWatch(); let full = true; const busy = () => full; due(HOT, T, busy);
  for (let t = 2 * M; t <= 40 * M; t += 10e3) A.equal(due(HOT, T + t, busy), false, 'nothing over the game');
  full = false; A.equal(due(HOT, T + 40 * M + 10e3, busy), true); A.equal(due(HOT, T + 41 * M, busy), false);
});
test('hot SSD: the game ended after the SSD cooled down, nothing to tell', () => { const due = hotWatch(), busy = () => true; due(HOT, T, busy); due(HOT, T + 5 * M, busy); A.equal(due(COOL, T + 6 * M), false); A.equal(due(HOT, T + 7 * M), false); });
test('hot SSD: the screen is checked only when a notice is due', () => { const due = hotWatch(); let asked = 0; const busy = () => { asked++; return false; }; due(HOT, T, busy); due(HOT, T + M, busy); due(COOL, T + 2 * M, busy); A.equal(asked, 0); });
test('four switches: the SSD choice already made stays, the new ones start on', () => {
  const store = require('../src/core/store'), f = require('path').join(require('os').tmpdir(), `whisk-quente-${process.pid}.json`); require('fs').writeFileSync(f, JSON.stringify({ config: { hot: false } }));
  const c = store.load(f).config; A.equal(c.hot, false); A.deepEqual([c.hotCpu, c.hotGpu, c.hotMem], [true, true, true]); require('fs').rmSync(f);
});
test('each part waits its own two minutes', () => { const cpu = hotWatch(), gpu = hotWatch(); cpu(HOT, T); A.equal(gpu(HOT, T + 2 * M), false); A.equal(cpu(HOT, T + 2 * M), true); A.equal(gpu(HOT, T + 4 * M), true); });
