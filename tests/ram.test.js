const test = require('node:test'), assert = require('node:assert/strict'), { spawn } = require('child_process');
const ram = require('../src/core/ram'), MB = 1048576, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const P = (pid, path, mb = 100, load = 0, win = false) => ({ pid, born: '1', path: `C:\\x\\${path}`, priv: mb * MB, load, win }), pids = (list, o) => ram.pick(list, o).out.map((p) => p.pid);
test('lê todos os processos de uma vez', () => { const s = ram.snap(), me = s.all.get(process.pid); assert.ok(s.all.size > 20 && me.priv > MB && /node/i.test(me.name)); assert.equal(ram.pathOf(me).toLowerCase(), process.execPath.toLowerCase()); });
test('lista quem mais ocupa, do maior para o menor', () => { const t = ram.top(5); assert.ok(t.length >= 3 && t.every((x) => /\.exe$/i.test(x.path) && x.name && x.count >= 1)); for (let i = 1; i < t.length; i++) assert.ok(t[i - 1].bytes >= t[i].bytes); });
test('normal: só o que está parado, e não insiste em quem pega tudo de volta', () => {
  const l = [P(1, 'chat.exe'), P(2, 'musica.exe', 100, .03), P(3, 'mini.exe', 2), P(4, 'volta.exe')];
  assert.deepEqual(pids(l, { back: (p) => (p.pid === 4 ? .9 : 0) }), [1]);
  assert.deepEqual(pids(l, { mode: 'strong' }), [1, 2, 3, 4]);
  assert.deepEqual(pids(l, { mode: 'beat', recent: (p) => p.pid === 1 }), [4]);
});
test('nunca toca: jogo, gravação, live, Windows, lista da pessoa e o próprio Whisk', () => {
  const l = [P(1, 'jogo.exe'), P(2, 'obs64.exe'), P(3, 'Rittomi Studio.exe'), P(4, 'explorer.exe'), P(5, 'meu.exe'), P(6, 'whisk.exe'), P(7, 'steamapps\\common\\a\\outro.exe'), P(8, 'ocupado.exe', 100, .5), P(9, 'livre.exe')];
  for (const mode of ['normal', 'strong', 'beat']) assert.deepEqual(pids(l, { mode, game: 'c:\\X\\JOGO.exe', never: ['C:\\x\\MEU.EXE'], self: [6] }), [9], mode);
});
test('botão no agressivo: pega também o programa em uso e os ocupados; jogo, live, render e a lista ficam', () => {
  const l = [P(1, 'editor.exe', 900, .4, true), P(2, 'obs64.exe', 900, .1), P(3, 'AfterFX.exe', 900, .5), P(4, 'jogo.exe', 900, .5), P(5, 'meu.exe', 900, 0), P(6, 'nav.exe', 30, .3)];
  assert.deepEqual(pids(l, { mode: 'max', front: ['C:\\x\\editor.exe'], game: 'C:\\x\\jogo.exe', never: ['C:\\x\\meu.exe'] }), [1, 6]);
});
test('permissão do Windows: a resposta volta no código de saída', () => { const f = require('../src/core/fundo'); assert.deepEqual(f.read((f.OK | 6400) >>> 0), { ok: true, bytes: 6400 * 1048576 }); assert.equal(f.read(9).ok, false); assert.equal(f.read(0).ok, false); });
test('render trabalhando fica; parado, pode', () => { assert.deepEqual(pids([P(1, 'AfterFX.exe', 900, 0), P(2, 'AfterFX.exe', 100, .4)], { mode: 'strong' }), []); assert.deepEqual(pids([P(1, 'AfterFX.exe', 900, 0)]), [1]); });
test('programa em uso: só as partes paradas de quem tem várias', () => {
  const tabs = [P(1, 'nav.exe', 300, .1, true), P(2, 'nav.exe', 200, 0), P(3, 'nav.exe', 200, 0), P(4, 'nav.exe', 200, .002)], front = ['C:\\x\\nav.exe'];
  assert.deepEqual(pids(tabs, { front }), [2, 3]); assert.deepEqual(pids([P(1, 'editor.exe', 900, 0, true), P(2, 'editor.exe', 50, 0)], { front, }), [1, 2]); assert.deepEqual(pids([P(1, 'editor.exe', 900, 0, true), P(2, 'editor.exe', 50, 0)], { front: ['C:\\x\\editor.exe'], mode: 'strong' }), []);
});
test('conta só o que continuou fora: programa parado e programa que usa a memória', { timeout: 30000 }, async () => {
  const run = (code) => spawn(process.execPath, ['-e', `const b=[];for(let i=0;i<120;i++)b.push(require('crypto').randomBytes(1048576));${code}`], { stdio: 'ignore', windowsHide: true });
  const calm = run('setInterval(()=>{},1000)'), busy = run('setInterval(()=>{for(const x of b)for(let o=0;o<x.length;o+=4096)x[o]^=1},300)'); await wait(2500);
  try {
    const r = await ram.release({ mode: 'strong', only: [calm.pid], gap: 300, settle: 300 }); assert.equal(r.asked, 1); assert.equal(calm.exitCode, null); await wait(1500);
    const c = ram.check({ id: r.id }); assert.ok(c.bytes > 40 * MB, `calmo ${c.bytes / MB}`); assert.equal(c.apps.length, 1); assert.equal(ram.check({ id: r.id }), null);
    const r2 = await ram.release({ mode: 'strong', only: [busy.pid], gap: 300, settle: 100, path: process.execPath }); await wait(1500); const c2 = ram.check({ id: r2.id }); assert.ok(c2.bytes < 40 * MB, `usado ${c2.bytes / MB}`);
  } finally { calm.kill(); busy.kill(); }
});
