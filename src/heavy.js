// Helper process for everything that reads processes, disk or the Recycle Bin, so the window never blocks.
const mem = require('./core/mem'), cleaner = require('./core/clean');
const ops = {
  top: () => mem.top(8),
  openApps: () => mem.openApps(),
  front: ({ self }) => mem.front(self),
  askClose: ({ list, spare }) => mem.askClose(list, { spare }),
  trim: ({ spare, only, self }) => mem.trim({ spare, only, self }),
  bin: () => cleaner.bin(),
  emptyBin: () => cleaner.emptyBin(),
  scan: ({ test }) => { const s = cleaner.scan(cleaner.tempDir(test)); return { files: s.files.length, bytes: s.bytes }; },
  clean: ({ test }) => cleaner.clean(cleaner.tempDir(test)),
};
process.parentPort.on('message', ({ data: { id, op, args } }) => {
  try { process.parentPort.postMessage({ id, data: ops[op](args || {}) }); } catch (e) { process.parentPort.postMessage({ id, error: String((e && e.message) || e) }); }
});
