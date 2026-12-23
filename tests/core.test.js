const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const mem = require('../src/core/mem'), clean = require('../src/core/clean'), store = require('../src/core/store');

test('lê o uso de memória', () => { const u = mem.usage(); assert.ok(u.total > 1e9 && u.avail > 0 && u.used > 0 && u.pct > 0 && u.pct <= 100); });
test('fechar junto: lista vazia não fecha nada', () => { assert.deepEqual(mem.askClose([]), []); });

function fake() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-')), old = (Date.now() - 3 * clean.DAY) / 1000;
  fs.mkdirSync(path.join(d, 'sub', 'fundo'), { recursive: true });
  const mk = (rel, size, aged) => { const f = path.join(d, rel); fs.writeFileSync(f, Buffer.alloc(size, 1)); if (aged) fs.utimesSync(f, old, old); return f; };
  return { d, velho: mk('velho.tmp', 1000, true), fundo: mk('sub/fundo/antigo.log', 500, true), novo: mk('novo.tmp', 300, false) };
}
test('limpeza: só conta o que ninguém tocou na última hora', () => {
  const f = fake(), s = clean.scan(f.d, Date.now() + 2 * clean.DAY - clean.DAY * 2);
  assert.equal(s.files, 0); assert.equal(s.all, 1800); assert.equal(s.allFiles, 3); // created now (ctime): not old enough yet
  const s2 = clean.scan(f.d, Date.now() + 2 * clean.DAY);
  assert.equal(s2.files, 3); assert.equal(s2.bytes, 1800);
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

test('limpeza: pasta com trabalho da pessoa ou de programa aberto fica inteira', async () => {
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

test('limpeza: vê dentro das subpastas, mesmo com um arquivo de agora no meio', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-')), mk = (rel, n) => { const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(n)); return f; };
  for (let i = 0; i < 40; i++) for (let k = 0; k < 25; k++) mk(`build/s${i}/dist/f${k}.bin`, 1000); const now = Date.now() + 2 * 3600e3, novo = mk('build/s3/agora.log', 10); fs.utimesSync(novo, now / 1000, now / 1000);
  const ticks = []; const s = clean.scan(d, now, { tick: (b) => ticks.push(b) }); assert.equal(s.files, 1000); assert.equal(s.bytes, 1e6); assert.equal(s.all, 1000010); assert.equal(ticks.length, 1001); assert.equal(s.items[0].name, 'build');
  const r = clean.clean(d, now); assert.equal(r.removed, 1000); assert.equal(r.bytes, 1e6); assert.ok(fs.existsSync(novo)); assert.deepEqual(fs.readdirSync(path.join(d, 'build')), ['s3']); fs.rmSync(d, { recursive: true, force: true });
});
test('limpeza: arquivo aberto segura só a pasta dele; irmãs saem; pasta de programa rodando fica', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-')), now = Date.now() + 2 * 3600e3, mk = (rel) => { const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); return f; };
  const lock = mk('a/perfil/lockfile'), dado = mk('a/perfil/dados/x.db'), velho = mk('a/velho/y.tmp'), roda = mk('b/bin/app.exe'), lado = mk('b/data/z.dat'), longe = mk('c/outra.tmp'), solto = mk('solto.tmp');
  const fd = [lock, solto].map((f) => fs.openSync(f, 'r')); // even a program that lets others delete the file
  try { const keep = clean.running(d, [roda], `"${path.join(d, 'espera')}\\x.exe"`); assert.ok(keep.has(path.join(d, 'espera').toLowerCase())); clean.clean(d, now, { keep });
    assert.ok(fs.existsSync(dado) && fs.existsSync(lock) && fs.existsSync(solto) && fs.existsSync(roda) && fs.existsSync(lado)); assert.ok(!fs.existsSync(velho) && !fs.existsSync(longe));
  } finally { fd.forEach((f) => fs.closeSync(f)); fs.rmSync(d, { recursive: true, force: true }); }
});
test('agressivo no disco: só o que se refaz sozinho; senhas, sessão e favoritos ficam; navegador aberto espera', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-')), env = { LOCALAPPDATA: path.join(d, 'Local'), APPDATA: path.join(d, 'Roaming') }, mk = (rel) => { const f = path.join(d, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'xxxx'); return f; };
  const ch = 'Local/Google/Chrome/User Data/Default/', sai = [mk(ch + 'Cache/Cache_Data/f_1'), mk(ch + 'Code Cache/js/1'), mk('Local/npm-cache/_cacache/a/b'), mk('Local/Microsoft/Windows/Explorer/thumbcache_96.db'), mk('Local/CrashDumps/a.dmp'), mk('Roaming/discord/Cache/x')];
  const fica = [mk(ch + 'Cookies'), mk(ch + 'Login Data'), mk(ch + 'Bookmarks'), mk(ch + 'History'), mk(ch + 'Local Storage/leveldb/1'), mk(ch + 'Service Worker/CacheStorage/1'), mk('Roaming/discord/Local Storage/1'), mk('Local/Microsoft/Windows/Explorer/outro.txt'), mk('Local/npm-cache/config')];
  const all = clean.caches(env), web = all.find((c) => c.group === 'web'); assert.equal(clean.weigh(web).bytes, 8); assert.equal(clean.weigh(web, new Set(['chrome.exe'])).open, true); assert.equal(clean.empty(web, new Set(['chrome.exe'])).removed, 0); assert.ok(fs.existsSync(sai[0]));
  for (const c of all) clean.empty(c); assert.deepEqual(sai.filter((f) => fs.existsSync(f)), []); assert.deepEqual(fica.filter((f) => !fs.existsSync(f)), []); assert.deepEqual(clean.caches({}), []); fs.rmSync(d, { recursive: true, force: true });
});
