const test = require('node:test'), assert = require('node:assert/strict'), mem = require('../src/core/mem');
test('friendly names, one line each', () => {
  assert.equal(mem.nameOf('C:\\Nao\\existe\\coisa.exe'), 'coisa'); assert.match(mem.nameOf(process.execPath), /node/i);
  const t = require('../src/core/ram').top(30), names = t.map((x) => x.name.toLowerCase()); assert.equal(new Set(names).size, names.length); assert.ok(t.every((x) => x.name && x.path && x.count > 0));
  assert.deepEqual(mem.merge([{ name: 'A', path: '1', bytes: 1, count: 1 }, { name: 'B', path: '2', bytes: 3, count: 1 }, { name: 'a', path: '3', bytes: 4, count: 2 }]), [{ name: 'a', path: '3', bytes: 5, count: 3 }, { name: 'B', path: '2', bytes: 3, count: 1 }]);
});
