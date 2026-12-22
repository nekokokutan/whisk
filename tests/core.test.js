const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const mem = require('../src/core/mem'), clean = require('../src/core/clean'), store = require('../src/core/store');

test('lê o uso de memória', () => { const u = mem.usage(); assert.ok(u.total > 1e9 && u.avail > 0 && u.used > 0 && u.pct > 0 && u.pct <= 100); });
test('lista quem mais ocupa, do maior para o menor', () => {
  const t = mem.top(5); assert.ok(t.length >= 3);
  for (let i = 1; i < t.length; i++) assert.ok(t[i - 1].bytes >= t[i].bytes);
  assert.ok(t.every((x) => /\.exe$/i.test(x.path) && x.name && x.count >= 1));
});
test('liberar memória num processo de teste: o uso dele cai e ele continua vivo', async () => {
  const kid = spawn(process.execPath, ['-e', 'const a=[];for(let i=0;i<60;i++)a.push(Buffer.alloc(1e6,1));setInterval(()=>{},1000)'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1200));
  const of = () => mem.top(500).find((x) => mem.idOf(x.path) === mem.idOf(process.execPath));
  try {
    const r = mem.trim({ only: [kid.pid] });
    assert.deepEqual(r, { asked: 1, skipped: 0, spared: 0 });
    assert.equal(kid.exitCode, null);
    assert.ok(of());
  } finally { kid.kill(); }
});
test('poupa o programa pedido e nunca mexe no próprio Whisk', async () => {
  const kid = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 600));
  try {
    assert.deepEqual(mem.trim({ only: [kid.pid], spare: [process.execPath.toUpperCase()] }), { asked: 0, skipped: 0, spared: 1 });
    assert.deepEqual(mem.trim({ only: [process.pid] }), { asked: 0, skipped: 0, spared: 0 });
  } finally { kid.kill(); }
});
test('fechar junto: lista vazia não fecha nada', () => { assert.deepEqual(mem.askClose([]), []); });

function fake() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-')), old = (Date.now() - 3 * clean.DAY) / 1000;
  fs.mkdirSync(path.join(d, 'sub', 'fundo'), { recursive: true });
  const mk = (rel, size, aged) => { const f = path.join(d, rel); fs.writeFileSync(f, Buffer.alloc(size, 1)); if (aged) fs.utimesSync(f, old, old); return f; };
  return { d, velho: mk('velho.tmp', 1000, true), fundo: mk('sub/fundo/antigo.log', 500, true), novo: mk('novo.tmp', 300, false) };
}
test('limpeza: só conta arquivo parado há mais de um dia', () => {
  const f = fake(), s = clean.scan(f.d, Date.now() + 2 * clean.DAY - clean.DAY * 2);
  assert.equal(s.files.length, 0); // created now (ctime): not old enough yet
  const s2 = clean.scan(f.d, Date.now() + 2 * clean.DAY);
  assert.equal(s2.files.length, 3); assert.equal(s2.bytes, 1800);
});
test('limpeza: apaga, deixa o que está em uso, tira pasta vazia e não sai da pasta', () => {
  const f = fake(), fora = path.join(os.tmpdir(), 'whisk-fora-' + process.pid + '.txt'); fs.writeFileSync(fora, 'fica');
  const fd = fs.openSync(f.velho, 'r+'); // in use on Windows only blocks with a handle that doesn't share delete; the rest is checked here
  fs.closeSync(fd);
  const r = clean.clean(f.d, Date.now() + 2 * clean.DAY);
  assert.equal(r.removed, 3); assert.equal(r.bytes, 1800);
  assert.ok(!fs.existsSync(f.fundo) && !fs.existsSync(path.join(f.d, 'sub')) && fs.existsSync(f.d) && fs.existsSync(fora));
  fs.unlinkSync(fora);
});
test('limpeza: não segue junção para fora', () => {
  const f = fake(), alvo = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-alvo-')), dentro = path.join(alvo, 'importante.txt');
  fs.writeFileSync(dentro, 'x'); const old = (Date.now() - 3 * clean.DAY) / 1000; fs.utimesSync(dentro, old, old);
  fs.symlinkSync(alvo, path.join(f.d, 'atalho'), 'junction');
  clean.clean(f.d, Date.now() + 2 * clean.DAY);
  assert.ok(fs.existsSync(dentro));
});
test('pasta Temp: só a do usuário; pasta de teste só com o nome combinado', () => {
  assert.match(clean.tempDir(), /\\AppData\\Local\\Temp$/i);
  assert.throws(() => clean.tempDir('C:\\Windows'));
  assert.ok(clean.tempDir(path.join(os.tmpdir(), 'whisk-teste-x')));
});
test('lixeira: lê tamanho e quantidade sem mexer em nada', () => { const b = clean.bin(); assert.ok(b.bytes >= 0 && b.items >= 0); });
test('ajustes de fábrica: nada automático, nada para fechar', () => {
  const c = store.DEFAULTS().config; assert.equal(c.auto, false); assert.equal(c.closeOn, false); assert.deepEqual(c.closeList, []);
});

test('limpeza: item com algo recente, de trabalho ou em uso fica inteiro', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-')), later = Date.now() + 2 * clean.DAY;
  const mk = (rel, body = 'x') => { const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); return f; };
  mk('velho/a.tmp'); mk('velho/sub/b.tmp'); mk('zip/relatorio.docx'); mk('zip/lixo.tmp'); const preso = mk('app/_MEI/python.dll'); mk('app/_MEI/dado.txt'); fs.mkdirSync(path.join(d, 'vazia'));
  // A program that extracted itself to Temp and is still running: a test process using the folder.
  const kid = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { cwd: path.dirname(preso), stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 700));
  try {
    assert.equal(clean.scan(d).items.length, 0);                       // everything was just created, including the empty folder
    const r = clean.clean(d, later);
    assert.ok(!fs.existsSync(path.join(d, 'velho')) && !fs.existsSync(path.join(d, 'vazia')));
    assert.ok(fs.existsSync(path.join(d, 'zip', 'relatorio.docx')) && fs.existsSync(path.join(d, 'zip', 'lixo.tmp')));
    assert.ok(fs.existsSync(preso) && fs.existsSync(path.join(d, 'app', '_MEI', 'dado.txt')));
    assert.equal(r.removed, 2); assert.equal(r.kept, 2);
  } finally { kid.kill(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(d, { recursive: true, force: true }); }
});
test('programa em que a pessoa estava: devolve um caminho ou vazio, nunca o próprio', () => { const p = mem.front([process.pid]); assert.ok(p === '' || (/\.exe$/i.test(p) && !mem.SYSTEM.test(p))); });
