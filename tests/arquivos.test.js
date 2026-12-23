const { test } = require('node:test'), A = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), F = require('../src/core/arquivos');
const MB = 1 << 20;
function place(t) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-arq João-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); const w = (n, size, fill, days = 0) => { const p = path.join(d, n); fs.mkdirSync(path.dirname(p), { recursive: true }); const b = Buffer.alloc(size, fill); b.write(n.split('\\').pop() && String(fill)); fs.writeFileSync(p, b); if (days) { const x = new Date(Date.now() - days * 864e5); fs.utimesSync(p, x, x); } return p; }; return { d, w }; }
test('finds large files, old downloads and real copies, and leaves projects, links and other folders out', (t) => {
  const { d, w } = place(t), dl = path.join(d, 'Downloads'), doc = path.join(d, 'Documents');
  const big = w('Documents\\filme.mp4', 6 * MB, 1), a = w('Documents\\foto.png', 2 * MB, 2), b = w('Downloads\\foto (1).png', 2 * MB, 2), near = w('Downloads\\outra.png', 2 * MB, 2); { const x = fs.readFileSync(near); x[MB] ^= 1; fs.writeFileSync(near, x); }
  w('Documents\\Projeto\\corte.aep', 10, 3); w('Documents\\Projeto\\Footage\\foto.png', 2 * MB, 2); w('Documents\\node_modules\\x.zip', 9 * MB, 4); w('AppData\\y.mp4', 9 * MB, 5); try { fs.symlinkSync(path.join(d, 'AppData'), path.join(doc, 'atalho'), 'junction'); } catch { /* no permission */ }
  const r = F.look({ dirs: [dl, doc, path.join(doc, 'Projeto')], downloads: dl, big: 5 * MB, now: Date.now() + 200 * 864e5 });
  A.deepEqual(r.big.map((f) => f.path), [big]); A.equal(r.same.length, 1); A.deepEqual(r.same[0].map((f) => f.path).sort(), [a, b].sort()); A.deepEqual(r.old.map((f) => f.path).sort(), [b, near].sort());
});
test('one copy always stays, and a file that changed is not touched', (t) => {
  const { d, w } = place(t), a = w('a.png', 2 * MB, 2), b = w('b.png', 2 * MB, 2), c = w('c.png', 2 * MB, 2), r = F.look({ dirs: [d], downloads: d, big: MB, now: Date.now() + 200 * 864e5 }); r.left = [];
  A.equal(F.check(r, [a, b, c]).length, 2); A.equal(F.check(r, [a, 'C:\\Windows\\notepad.exe']).length, 1); fs.appendFileSync(c, 'x'); A.deepEqual(F.check(r, [c]), []); fs.rmSync(b); A.deepEqual(F.check(r, [a]), [], 'the other two are gone or changed');
});
test('never a whole drive', () => { A.deepEqual(F.roots(['D:\\', 'C:\\', '', 'relativo', 'C:\\U\\Doc', 'C:\\U\\Doc\\Sub', 'c:\\u\\doc']).map((x) => x.toLowerCase()), ['c:\\u\\doc']); });
test('programs and games are left out of the copies, one level down, and a link to a drive is the drive', (t) => {
  const { d, w } = place(t); for (const g of ['A', 'B']) { w(`Jogos\\${g}\\jogo.exe`, 2 * MB, 7); w(`Jogos\\${g}\\x.dll`, 10, 1); w(`Jogos\\${g}\\arte\\fundo.png`, 2 * MB, 8); } w('solto.png', 2 * MB, 8); w('inst.exe', 10, 1); w('a.dll', 10, 1); w('b.png', 2 * MB, 8);
  const r = F.look({ dirs: [d], downloads: d }); A.deepEqual(r.same.map((g) => g.map((f) => path.basename(f.path)).sort()), [['b.png', 'solto.png']]);
  try { fs.symlinkSync('C:\\', path.join(d, 'raiz'), 'junction'); } catch { return; } A.deepEqual(F.roots([path.join(d, 'raiz')]), []); fs.unlinkSync(path.join(d, 'raiz'));
});
test('the copy that stays was replaced by another file of the same size and date: nothing leaves', (t) => {
  const { d, w } = place(t), a = w('a.png', 2 * MB, 2), b = w('b.png', 2 * MB, 2), r = F.look({ dirs: [d], downloads: d }); r.left = []; const s = fs.statSync(b), x = fs.readFileSync(b); x[5] ^= 1; fs.writeFileSync(b, x); fs.utimesSync(b, s.atime, s.mtime); if (fs.statSync(b).mtimeMs !== r.same[0].find((f) => f.path === b).m) return; A.deepEqual(F.check(r, [a]), []);
});
test('an exe is a copy only when it is a loose installer: not a game launcher, a portable app or a game left in a folder of the list', (t) => {
  const { d, w } = place(t); for (const g of ['A', 'B']) { w(`Jogos\\${g}\\Jogo.exe`, 2 * MB, 7); w(`Jogos\\${g}\\Engine\\Binaries\\x.dll`, 10, 1); w(`Apps\\${g}\\Portatil.exe`, 2 * MB, 9); w(`Apps\\${g}\\resources\\app.asar`, 10, 1); }
  w('Mesa\\Jogo.exe', 2 * MB, 6); w('Mesa\\UnityPlayer.dll', 10, 1); w('Down\\Jogo.exe', 2 * MB, 6); w('Down\\setup.exe', 2 * MB, 5); w('Down\\setup (1).exe', 2 * MB, 5);
  const r = F.look({ dirs: [path.join(d, 'Jogos'), path.join(d, 'Apps'), path.join(d, 'Mesa'), path.join(d, 'Down')] }); A.deepEqual(r.same.map((g) => g.map((f) => path.basename(f.path)).sort()), [['setup (1).exe', 'setup.exe']]);
});
test('the copy that stays changed only in the middle, same size and date: the other one stays too', (t) => {
  const { d, w } = place(t), a = w('a.mp4', 3 * MB, 2, 1), b = w('b.mp4', 3 * MB, 2, 1), r = F.look({ dirs: [d], big: MB }); r.left = []; A.equal(r.same[0][0].h.length, 64);
  const s = fs.statSync(b), x = fs.readFileSync(b); x[1.5 * MB] ^= 1; fs.writeFileSync(b, x); fs.utimesSync(b, s.atime, s.mtime); A.equal(fs.statSync(b).mtimeMs, s.mtimeMs); A.deepEqual(F.check(r, [a]), []);
  fs.writeFileSync(b, fs.readFileSync(a)); fs.utimesSync(b, s.atime, s.mtime); A.deepEqual(F.check(r, [a]).map((f) => f.path), [a], 'back to equal, it can leave');
});
test('a hard link frees nothing: not an old download, and counted as zero if it became one after the search', (t) => {
  const { d, w } = place(t), dl = path.join(d, 'Downloads'), a = w('Downloads\\velho.zip', 2 * MB, 3, 400), c = w('Downloads\\outro.zip', 2 * MB, 4, 400), g = w('grande.mkv', 6 * MB, 5, 1); fs.linkSync(a, path.join(dl, 'mesmo.zip'));
  const r = F.look({ dirs: [d], downloads: dl, big: 5 * MB, now: Date.now() + 400 * 864e5 }); r.left = []; A.deepEqual(r.old.map((f) => f.path), [c]);
  A.deepEqual(F.check(r, [g, c]).map((f) => f.free), [6 * MB, 2 * MB]); fs.linkSync(g, path.join(d, 'ligado.mkv')); A.deepEqual(F.check(r, [g]).map((f) => [f.path, f.free]), [[g, 0]]);
});
