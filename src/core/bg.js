// Talks to the helper process (heavy.js). Starts on demand, restarts after a crash and can be cancelled.
const { utilityProcess } = require('electron'), path = require('path');
module.exports = function bg(name, onTick) {
  let child = null, n = 0; const wait = new Map();
  const drop = (c, msg) => { if (child !== c) return; child = null; for (const w of wait.values()) w.no(Object.assign(new Error(msg), { cancelled: msg === 'cancelado' })); wait.clear(); };
  function start() {
    const c = child = utilityProcess.fork(path.join(__dirname, '..', 'heavy.js'), [], { serviceName: `Whisk ${name}`, stdio: 'ignore' });
    c.on('message', ({ id, data, error, tick }) => { if (tick) { if (onTick && child === c) onTick(tick); return; } const w = wait.get(id); if (!w) return; wait.delete(id); if (error) w.no(new Error(error)); else w.ok(data); });
    c.on('exit', () => drop(c, 'o processo à parte fechou'));
  }
  return {
    call(op, args) { if (!child) start(); return new Promise((ok, no) => { const id = ++n; wait.set(id, { ok, no, op }); child.postMessage({ id, op, args }); }); },
    running: (op) => [...wait.values()].some((w) => w.op === op),
    cancel() { const c = child; if (!c) return; drop(c, 'cancelado'); c.kill(); },
    pid: () => (child ? child.pid : 0),
  };
};
