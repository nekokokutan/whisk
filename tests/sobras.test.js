const { test } = require('node:test'), A = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), S = require('../src/core/sobras');
test('offers only what a program that is gone left behind, and nothing in doubt', (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-sobras ')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); const local = path.join(d, 'Local'), roaming = path.join(d, 'Roaming'), pf = path.join(d, 'Program Files');
  const w = (p, days) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'.repeat(2000)); const x = new Date(Date.now() - days * 864e5); fs.utimesSync(p, x, x); };
  w(path.join(roaming, 'Fotolab', 'a.cfg'), 300); w(path.join(local, 'Foto Lab', 'cache.bin'), 300); w(path.join(roaming, 'Musicbox', 'a'), 300); w(path.join(roaming, 'Notas', 'a'), 300); w(path.join(roaming, 'Microsoft', 'a'), 300); w(path.join(roaming, 'Desconhecido', 'a'), 300); w(path.join(pf, 'Viva', 'viva.exe'), 300); w(path.join(roaming, 'Viva', 'a'), 300); w(path.join(roaming, 'Recente', 'a'), 1);
  const ran = [path.join(pf, 'Fotolab', 'bin', 'fotolab.exe'), path.join(local, 'Programs', 'Musicbox', 'm.exe'), path.join(pf, 'Notas', 'n.exe'), path.join(pf, 'Microsoft', 'x.exe'), path.join(pf, 'Viva', 'old.exe'), path.join(pf, 'Recente', 'r.exe'), path.join(d, 'Downloads', 'Desconhecido', 'setup.exe')], later = Date.now() + 200 * 864e5;
  const go = (installed, now) => S.look({ local, roaming, programs: [pf], menus: [], test: { installed, ran }, now }).map((x) => path.basename(x.path)).sort();
  A.deepEqual(go(['Musicbox Player 3', 'Notas'], later), ['Foto Lab', 'Fotolab', 'Recente']); A.deepEqual(S.look({ local, roaming, programs: [pf], menus: [], test: { installed: ['Musicbox', 'Notas'], ran }, now: later }).map((x) => `${path.basename(x.path)}:${x.kind}`).sort(), ['Foto Lab:local', 'Fotolab:roaming', 'Recente:roaming'], 'says which one is settings and which one is data of this PC'); A.deepEqual(go(['Musicbox', 'Notas'], Date.now()), [], 'created just now: still in use'); A.deepEqual(go([], later), [], 'list of programs not readable'); A.deepEqual(go(['Notas', 'Musicbox', 'Fotolab Pro', 'Recente'], later), []);
  w(path.join(d, 'Portateis', 'Fotolab', 'fotolab.exe'), 5); ran.push(path.join(d, 'Portateis', 'Fotolab', 'fotolab.exe')); A.deepEqual(go(['Musicbox', 'Notas'], later), ['Recente'], 'it still runs from another folder');
});
test('a program that moved deep into another folder, sits on an unplugged drive or behind a broken link keeps its data', (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-sobras ')); t.after(() => { try { fs.unlinkSync(path.join(d, 'Program Files', 'Movido')); } catch {} fs.rmSync(d, { recursive: true, force: true }); }); const local = path.join(d, 'Local'), roaming = path.join(d, 'Roaming'), pf = path.join(d, 'Program Files');
  const w = (p, days) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'.repeat(2000)); const x = new Date(Date.now() - days * 864e5); fs.utimesSync(p, x, x); return p; };
  for (const n of ['Portatil', 'Pendrive', 'Movido', 'Antigo']) w(path.join(roaming, n, 'a.cfg'), 300);
  const deep = w(path.join(d, 'Apps', 'Portatil', 'bin', 'run.exe'), 5); fs.mkdirSync(pf, { recursive: true }); fs.symlinkSync('Q:\\Movido', path.join(pf, 'Movido'), 'junction');
  const ran = [path.join(local, 'Programs', 'Portatil', 'portatil.exe'), deep, path.join(local, 'Programs', 'Pendrive', 'p.exe'), 'Q:\\Pendrive\\p.exe', path.join(pf, 'Movido', 'm.exe'), path.join(pf, 'Antigo', 'a.exe')];
  A.deepEqual(S.look({ local, roaming, programs: [pf], menus: [], test: { installed: ['Outro'], ran }, now: Date.now() + 200 * 864e5 }).map((x) => path.basename(x.path)), ['Antigo']);
});
test('a program that changed its name keeps its old folder when anything ties the two', (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-sobras ')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); const local = path.join(d, 'Local'), roaming = path.join(d, 'Roaming'), pf = path.join(d, 'Program Files');
  const w = (p, days, body = 'x'.repeat(2000)) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); const x = new Date(Date.now() - days * 864e5); fs.utimesSync(p, x, x); return p; };
  for (const n of ['Fotolab', 'Pintor', 'Gravador', 'Planilha', 'Antigo']) w(path.join(roaming, n, 'a.cfg'), 300);
  const old = (n) => path.join(pf, n, n.toLowerCase() + '.exe'), now = (n, body) => w(path.join(d, 'Apps', n, n.toLowerCase() + '.exe'), 5, body);
  const studio = now('Estudio'), arte = now('Arte'), voz = now('Voz', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(300), Buffer.from('\\Gravador\\settings.json', 'utf16le')])), conta = now('Contas'); w(path.join(d, 'Apps', 'Contas', 'resources', 'app.asar'), 5, '{"name":"planilha"}'); const outra = now('Outra');
  const ran = [old('Fotolab'), studio, old('Pintor'), arte, old('Gravador'), voz, old('Planilha'), conta, old('Antigo'), outra];
  const about = { [old('Fotolab')]: { company: 'Fotos Ltda.' }, [studio]: { company: 'Fotos Ltda.' }, [arte]: { name: 'Pintor Studio' }, [old('Antigo')]: { company: 'Antiga Soft' }, [outra]: { company: 'Outra Firma' } };
  A.deepEqual(S.look({ local, roaming, programs: [pf], menus: [], test: { installed: ['Outro'], ran, about }, now: Date.now() + 200 * 864e5 }).map((x) => path.basename(x.path)), ['Antigo']);
});
test('saved games, or a program living in the folder, are never offered', (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-sobras ')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); const local = path.join(d, 'Local'), roaming = path.join(d, 'Roaming'), pf = path.join(d, 'Program Files');
  const w = (p) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'.repeat(2000)); const x = new Date(Date.now() - 300 * 864e5); fs.utimesSync(p, x, x); };
  w(path.join(roaming, 'Jogoum', 'Saves', 'slot1.dat')); w(path.join(roaming, 'Jogodois', 'perfil', 'quick.sav')); w(path.join(local, 'Ferramenta', 'ferramenta.exe')); w(path.join(roaming, 'Antigo', 'a.cfg'));
  const ran = ['Jogoum', 'Jogodois', 'Ferramenta', 'Antigo'].map((n) => path.join(pf, n, 'x.exe')), found = S.look({ local, roaming, programs: [pf], menus: [], test: { installed: ['Outro'], ran }, now: Date.now() + 200 * 864e5 });
  A.deepEqual(found.map((x) => path.basename(x.path)), ['Antigo']); w(path.join(roaming, 'Antigo', 'SaveGames', 'a')); A.equal(S.measure(found[0].path), null, 'a save that shows up later keeps it too');
});
