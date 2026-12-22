// Helper process for everything that reads processes, disk or the Recycle Bin, so the window never blocks.
const mem = require('./core/mem'), ram = require('./core/ram'), hang = require('./core/hang'), cleaner = require('./core/clean');
const ops = {
  top: ({ only }) => ram.top(8, only),
  openApps: () => mem.openApps(),
  front: ({ self }) => mem.front(self),
  askClose: ({ list, spare }) => mem.askClose(list, { spare }),
  release: (a) => ram.release(a),
  check: (a) => ram.check(a),
  hang: (a) => hang.look(a),
  hangEnd: (a) => hang.end(a),
  bin: () => cleaner.bin(),
  emptyBin: () => cleaner.emptyBin(),
  scan: ({ test }) => { const s = cleaner.scan(cleaner.tempDir(test)); return { files: s.files.length, bytes: s.bytes }; },
  clean: ({ test }) => cleaner.clean(cleaner.tempDir(test)),
};
process.parentPort.on('message', async ({ data: { id, op, args } }) => {
  try { process.parentPort.postMessage({ id, data: await ops[op](args || {}) }); } catch (e) { process.parentPort.postMessage({ id, error: String((e && e.message) || e) }); }
});
