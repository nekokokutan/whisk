// electron-builder "beforePack": prepares .pack/src, the only source that goes into the installer.
// Set PACK_TESTS=1 to keep the self-test in the package (test builds only).
'use strict';
const fs = require('fs'), path = require('path'), strip = require('./strip');
const ROOT = path.join(__dirname, '..'), SRC = path.join(ROOT, 'src'), OUT = path.join(ROOT, '.pack', 'src');
const TEST_FILES = ['selftest.js', 'escondido.js', 'setup/teste.js'];

module.exports = async () => {
  require('./leitor')();
  const tests = process.env.PACK_TESTS === '1';
  fs.rmSync(path.join(ROOT, '.pack', 'src'), { recursive: true, force: true });
  for (const rel of fs.readdirSync(SRC, { recursive: true }).map((x) => x.split(path.sep).join('/'))) {
    const from = path.join(SRC, rel), to = path.join(OUT, rel);
    if (!fs.statSync(from).isFile() || /\.bak/.test(rel) || (!tests && TEST_FILES.includes(rel))) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const fn = strip[path.extname(rel).slice(1)];
    if (!fn) { fs.copyFileSync(from, to); continue; }
    let text = fs.readFileSync(from, 'utf8');
    if (!tests && rel.endsWith('.js')) text = text.replace(/process\.env\.(TIKKO|WHISK|SETUP)_SHOT\b/g, 'undefined');
    fs.writeFileSync(to, fn(text, rel));
  }
};
