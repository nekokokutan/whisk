const test = require('node:test'), assert = require('node:assert/strict');
// Both read Windows with koffi in the same process: a type name used twice breaks whichever loads last.
test('memory, game and fullscreen work together, in any order', () => {
  const { execFileSync } = require('node:child_process'), run = (a, b) => execFileSync(process.execPath, ['-e', `
    const log = []; const m = require('./src/core/mem'), g = require('./src/core/game'), { fullscreen } = require('./src/fullscreen');
    const T = () => { m.usage(); m.openApps(); g.windowsList(); g.bigWindow(m.foreground()); g.alive(process.pid); }, F = () => fullscreen((...x) => log.push(x.join(' ')), null, { rects: [{ x: 0, y: 0, width: 100, height: 100 }], onError: true });
    ${a}(); ${b}(); if (log.length) { console.error(log.join()); process.exit(3); }`], { cwd: require('node:path').join(__dirname, '..'), stdio: 'pipe' });
  assert.doesNotThrow(() => run('T', 'F')); assert.doesNotThrow(() => run('F', 'T'));
});
test('fullscreen: a failure answers what the caller asked for', () => { // the automatic update must not run when it can't tell
  const Module = require('node:module'), f = require.resolve('../src/fullscreen'), real = Module._load; delete require.cache[f];
  Module._load = function (n, ...r) { if (n === 'koffi') throw new Error('x'); return real.call(this, n, ...r); };
  try { const { fullscreen } = require(f); assert.equal(fullscreen(() => {}, null, { onError: true }), true); assert.equal(fullscreen(() => {}), false); } finally { Module._load = real; delete require.cache[f]; }
});
