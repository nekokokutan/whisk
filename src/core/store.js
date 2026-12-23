// Single file, written with a rename: a power cut never leaves it half written.
const fs = require('fs'), path = require('path');

const DEFAULTS = () => ({
  // auto, strong, deep, tidy, closeOn and game are off by default: nothing is freed or closed unless the user asks. hang only tells.
  config: { lang: '', autoStart: false, auto: false, autoAt: 85, strong: false, deep: false, tidy: false, never: [], hang: true, usage: true, hot: true, hotCpu: true, hotGpu: true, hotMem: true, disk: true, flash: false, closeOn: false, game: false, closeList: [], skipped: '', autoUpdate: true, quietBack: false, news: '', seenTray: false },
  lastClean: null, // last cleanup: { at, bytes }
  last: null, // last release: { at, freed }
  disks: {}, // disks already told about: id -> { s: state, at }
});
function load(file) {
  const base = DEFAULTS();
  for (const f of [file, file + '.bak']) {
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8')), c = { ...base.config, ...j.config };
      for (const k of ['closeList', 'never']) c[k] = (Array.isArray(c[k]) ? c[k] : []).filter((a) => a && typeof a.path === 'string' && typeof a.name === 'string').slice(0, 30);
      return { config: c, last: j.last && typeof j.last.freed === 'number' ? j.last : null, lastClean: j.lastClean && typeof j.lastClean.bytes === 'number' ? j.lastClean : null, disks: Object.fromEntries(Object.entries(j.disks && typeof j.disks === 'object' ? j.disks : {}).filter(([k, v]) => /^[0-9a-f]{16}$/.test(k) && v && ['care', 'bad'].includes(v.s) && v.at > 0).slice(0, 40)) };
    } catch { /* try the backup; without one, start empty */ }
  }
  return base;
}
function save(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch { /* the backup is optional */ }
  fs.renameSync(tmp, file);
}
module.exports = { DEFAULTS, load, save };
