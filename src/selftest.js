// Runs only with WHISK_SHOT=<folder>: drives the real app in a hidden window, captures each screen and logs the checks.
// TEST_NODE: a node.exe for the helper processes, since the packaged app cannot run as Node.
// Memory release and "close together" only touch processes started by the test,
// cleanup runs in a test folder and the real Recycle Bin is never emptied.
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn } = require('child_process');
module.exports = async function selftest({ hotCheck, diskBeat, strongTest, hangTest, alert7, past, use, syncUse, autoUpdate, gameTest, iconOf, win, actions, data, dir, quit }) {
  fs.mkdirSync(dir, { recursive: true });
  if (!require('./escondido')()) { fs.writeFileSync(path.join(dir, 'resultado.json'), JSON.stringify({ ok: [], fail: ['RECUSADO: o teste não está numa área escondida'] })); return quit(); }
  const out = { ok: [], fail: [] }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const check = (name, cond, extra = '') => { (cond ? out.ok : out.fail).push(name + (extra ? ` (${extra})` : '')); fs.writeFileSync(path.join(dir, 'parcial.json'), JSON.stringify(out, null, 1)); };
  const js = (code) => win().webContents.executeJavaScript(code, true);
  const shot = async (name) => { await wait(650); fs.writeFileSync(path.join(dir, name + '.png'), (await win().webContents.capturePage()).toPNG()); };
  const click = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
  const kids = [];
  try {
    await new Promise((r) => (win().webContents.isLoading() ? win().webContents.once('did-finish-load', r) : r()));
    win().showInactive(); await wait(600);
    const d = data();
    check('idioma inicial vem do Windows', ['pt', 'en'].includes(d.config.lang), d.config.lang);
    await actions.set({ key: 'lang', value: 'pt' }); await wait(300);
    check('de fábrica: nada automático, nada para fechar', d.config.auto === false && d.config.closeOn === false && d.config.closeList.length === 0);

    // Memory
    await actions.refresh(); await wait(1500);
    const st = await actions.state();
    check('lê a memória do PC', st.usage.total > 1e9 && st.usage.pct > 0 && st.usage.pct <= 100, `${st.usage.pct}%`);
    check('lista quem mais usa, com ícone', st.top.length >= 3 && st.top.filter((x) => x.icon.startsWith('data:image/png')).length >= 2, st.top.map((x) => x.name).join(','));
    check('tela Memória: porcentagem, medidor e botão', await js(`/^\\d+%$/.test(document.querySelector('#pct').textContent) && !!document.querySelector('#meter i') && document.querySelector('[data-act=free]').textContent === 'Liberar memória' && document.querySelectorAll('#page .card .row').length >= 3`));
    check('Início: bloco do disco do Windows, com os números do disco', st.disk && st.disk.total > 1e9 && st.disk.pct > 0 && await js(`document.querySelectorAll('.duo .hero').length === 2 && /%$/.test(document.querySelector('#dpct').textContent) && document.querySelector('#bar h1').textContent === 'Início'`), JSON.stringify(st.disk));
    check('os dois blocos têm a mesma altura', await js(`new Set([...document.querySelectorAll('.duo .hero')].map((e) => e.offsetHeight)).size === 1`));
    { // tooltip: resting the mouse shows it, no native title, and holding doesn't trigger the button
      const ev = (type, sel, extra = '{}') => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.dispatchEvent(new PointerEvent('${type}', { bubbles: true, cancelable: true, button: 0, ...${extra} })); return 1; })()`);
      await ev('pointermove', '[data-act=free]'); await wait(250); const cedo = await js(`document.querySelector('#tip').matches(':popover-open')`); await wait(500);
      check('balão aparece com o mouse parado, não antes', !cedo && await js(`document.querySelector('#tip').matches(':popover-open') && /memória parada/.test(document.querySelector('#tip').textContent)`)); await shot('01b-balao');
      await ev('pointermove', '#bar h1'); await wait(100); check('balão some ao sair', !(await js(`document.querySelector('#tip').matches(':popover-open')`)));
      await ev('pointerdown', '[data-act=go][data-page=limpeza].btn'); await wait(600); await js(`(() => { const e = document.querySelector('[data-act=go][data-page=limpeza].btn'); e.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); e.click(); })()`); await wait(150);
      check('segurar mostra o balão e não aciona o botão', await js(`document.querySelector('#tip').matches(':popover-open') && document.querySelector('#bar h1').textContent === 'Início'`));
      await ev('pointermove', '#bar h1'); await wait(60);
      check('todo balão tem texto nos dois idiomas e nenhum title nativo', await js(`Object.values(TIPS).every((x) => x.length === 2 && x.every((y) => y.length > 20 && y.length < 190)) && ![...document.querySelectorAll('[title]')].some((x) => !x.closest('#conta'))`));
      await js(`document.querySelector('nav [data-page=ajustes]').click()`); await wait(200); await js(`document.querySelector('[data-key=closeOn], [data-key=auto]').focus()`); await actions.refresh(); await wait(200);
      check('teclado não perde o lugar quando a tela atualiza', await js(`document.activeElement.dataset.key === 'auto'`)); await click('nav [data-page=memoria]'); await wait(200); }
    { // Tab switch: drawn in the frame of the click, sliding marker, no queue on fast clicks, and frame rate under load
      const P = ['memoria', 'limpeza', 'ajustes'];
      const slide = () => js(`(async () => { const c = (p) => document.querySelector('nav [data-page=' + p + ']').click(), y = () => new DOMMatrix(getComputedStyle(document.querySelector('#mark')).transform).f, raf = () => new Promise(requestAnimationFrame), h = document.querySelector('#bar h1');
        c('${P[2]}'); await new Promise((r) => setTimeout(r, 400)); const fim = y(), t0 = h.textContent; c('${P[0]}'); const ja = h.textContent !== t0, op = +getComputedStyle(document.querySelector('#page')).opacity; await raf(); await raf(); await raf(); const meio = y();
        c('${P[1]}'); const vira = y(); await new Promise((r) => setTimeout(r, 400)); const alvo = document.querySelector('.tab.on').offsetTop;
        return { ja, op, fim, meio, vira, para: y() === alvo, uma: document.querySelector('#page').getAnimations().length }; })()`);
      const fine = (r) => r.ja && r.op >= 0.35 && r.meio < r.fim && r.meio > 0 && Math.abs(r.vira - r.meio) < 12 && r.para && r.uma === 0; let r = await slide(); for (let i = 0; i < 2 && !fine(r); i++) { await wait(1500); r = await slide(); } // a busy PC can miss the frames in the middle
      check('guia nova aparece no quadro do clique e o marcador desliza sem pular', fine(r), JSON.stringify(r));
      const medir = () => js(`(async () => { const f = []; let l = performance.now(), on = true; const tick = (n) => { f.push(n - l); l = n; if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick); for (let i = 0; i < 24; i++) { document.querySelector('nav [data-page=' + ${JSON.stringify(P)}[i % 3] + ']').click(); await new Promise((r) => setTimeout(r, 120)); } on = false; f.shift(); f.sort((a, b) => a - b); return { quadros: f.length, meio: +f[f.length >> 1].toFixed(1), p95: +f[Math.floor(f.length * .95)].toFixed(1), pior: +f[f.length - 1].toFixed(1) }; })()`);
      const livre = await medir(); const { spawn: sp } = require('child_process'), os2 = require('os');
      const carga = Array.from({ length: Math.max(2, os2.cpus().length >> 1) }, () => { const c = sp(process.env.TEST_NODE || process.execPath, ['-e', 'const f=Date.now()+6000;while(Date.now()<f);'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore' }); try { os2.setPriority(c.pid, 10); } catch { /* continue */ } return c; });
      await wait(600); const cheio = await medir(); carga.forEach((c) => c.kill());
      check('troca de guia fluida, livre e com o PC ocupado', livre.p95 < 34 && cheio.p95 < 34 && cheio.pior < 100, JSON.stringify({ livre, cheio }));
      await js(`document.querySelector('nav [data-page=${P[0]}]').click()`); await wait(400); }
    await shot('01-memoria');
    // Release: only on a process started by the test, which must stay alive.
    const kid = spawn(process.env.TEST_NODE || process.execPath, ['-e', 'const a=[];for(let i=0;i<80;i++)a.push(Buffer.alloc(1e6,1));setInterval(()=>{},1000)'], { stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }); kids.push(kid);
    await wait(1500);
    const r = await actions.free({ only: [kid.pid] }); await wait(400);
    check('liberar: pede ao processo de teste e ele continua vivo', r && r.asked === 1 && kid.exitCode === null && r.closed.length === 0, JSON.stringify(r));
    check('mostra o resultado da última vez', await js(`/^(Liberou|Quase nada)/.test((document.querySelector('#last') || {}).textContent || '')`), await js(`(document.querySelector('#last') || {}).textContent`));
    await shot('02-depois-de-liberar'); await wait(3500);
    check('depois de um tempo, conta só o que continuou livre', d.last.kept > 30e6 && d.last.kept <= d.last.freed * 1.2 && await js(`/continuam livres/.test(document.querySelector('#last').textContent) && !/^0/.test(document.querySelector('#hoje').textContent)`), JSON.stringify([d.last.freed, d.last.kept]));
    { // Aggressive mode: off, asks first, keeps going only on idle programs, and never on the listed ones
      check('modo agressivo vem desligado', d.config.strong === false && await strongTest([kid.pid]) === null);
      await click('[data-act=mode][data-key=strong]'); await wait(400); check('agressivo pergunta antes, sem vermelho', await js(`document.querySelector('#alert').open && !document.querySelector('#alert .red')`)); await shot('02b-agressivo'); await click('#alert button[value=n]'); await wait(300); check('cancelar deixa como estava', d.config.strong === false);
      await click('[data-act=mode][data-key=strong]'); await wait(300); await click('#alert button[value=y]'); await wait(500); check('agressivo oferece limpar o cache do Windows, sem fazer nada sozinho', await js(`!!document.querySelector('[data-act=deepFree]')`)); check('ligar o agressivo', d.config.strong === true && await js(`document.querySelector('[data-act=mode].on').dataset.key === 'strong'`));
      const mais = spawn(process.env.TEST_NODE || process.execPath, ['-e', 'const a=[];for(let i=0;i<80;i++)a.push(require("crypto").randomBytes(1e6));setInterval(()=>{},1000)'], { stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }); kids.push(mais); await wait(2000);
      const exeK = process.env.TEST_NODE || process.execPath; await actions.closeAdd({ path: exeK, name: 'Meu programa', list: 'never' }); const n0 = await strongTest([mais.pid]); check('nunca tocar: o agressivo respeita a lista', n0 && n0.asked === 0 && d.config.never.length === 1 && d.config.closeList.length === 0, JSON.stringify(n0)); const n1 = await actions.free({ only: [mais.pid] }); check('nunca tocar: o botão também respeita', n1.asked === 0);
      await click('nav [data-page=ajustes]'); await wait(300); await click('[data-act=never]'); await wait(400); check('nunca tocar: a folha mostra a lista', await js(`document.querySelector('#sheet').open && document.querySelectorAll('#sheet [data-act=neverRemove]').length === 1`)); await shot('02c-nunca-tocar'); await click('#sheet [data-act=neverRemove]'); await wait(400); check('nunca tocar: tira da lista e a folha continua', d.config.never.length === 0 && await js(`document.querySelector('#sheet').open && /Nenhum programa/.test(document.querySelector('#sheet').textContent)`)); await click('#sheet [data-act=close]'); await wait(300);
      const at0 = d.last.at, n2 = await strongTest([mais.pid]); check('agressivo segue limpando sozinho o que está parado', n2.asked === 1 && d.last.at === at0, JSON.stringify(n2)); const n3 = await strongTest([mais.pid]); check('e não insiste no mesmo programa', n3.asked === 0); await actions.set({ key: 'strong', value: false }); await click('nav [data-page=memoria]'); await wait(300);
      { // One click on the lock protects everywhere
        const row = (n) => `[...document.querySelectorAll('#top .row')].find((x) => x.querySelector('.ico').dataset.path && x.querySelector('.lock'))${n}`; const alvo = await js(row(`.querySelector('.lock').dataset.path`)); await js(row(`.querySelector('.lock').click()`)); await wait(500);
        const r8 = `[...document.querySelectorAll('#top .row')].find((x) => x.querySelector('.ico').dataset.path === ${JSON.stringify(alvo)})`; check('cadeado: tranca com um clique e tira os botões da linha', d.config.never.length === 1 && d.config.never[0].path === alvo && await js(`${r8}.querySelectorAll('.acts .btn').length === 0 && /não mexe/.test(${r8}.textContent)`), alvo); await shot('02d-cadeado');
        let nega = false; try { await actions.closeAdd({ path: alvo, name: 'x' }); } catch { nega = true; } check('cadeado: Fechar junto recusa o programa trancado, e nem liberar nem fechar passam', nega && await actions.freeApp({ path: alvo, only: [kid.pid] }) === null && (await actions.closeApp({ path: alvo, name: 'x' })).length === 0 && !(await actions.openApps({})).some((x) => x.path === alvo)); await js(`${r8}.querySelector('.lock').click()`); await wait(500); check('cadeado: outro clique solta', d.config.never.length === 0 && await js(`${r8}.querySelectorAll('.acts .btn').length === 2`));
        check('com o mouse na lista, nenhuma linha muda de lugar', await js(`(() => { const box = document.querySelector('#top'), m = box.matches; box.matches = () => true; const a = [{ path: 'C:\\a.exe', name: 'A', bytes: 9 }, { path: 'C:\\b.exe', name: 'B', bytes: 5 }], x = still([{ path: 'C:\\b.exe', name: 'B', bytes: 7 }, { path: 'C:\\c.exe', name: 'C', bytes: 6 }], a); box.matches = m; return x.length === 2 && x[0].closed && x[1].bytes === 7; })()`)); }
      const um = await actions.freeApp({ path: exeK, only: [kid.pid] }); check('liberar um programa só', um && um.asked === 1 && d.last.at === at0, JSON.stringify(um)); check('programas do Windows não têm botões', await js(`[...document.querySelectorAll('#page .row.top')].filter((r) => /explorer\\.exe$/i.test(r.querySelector('.ico').dataset.path)).every((r) => !r.querySelector('.acts .btn'))`));
    }

    // Cleanup, in a test folder
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-')), old = (Date.now() - 3 * 86400000) / 1000; process.env.WHISK_TEMP = temp;
    fs.mkdirSync(path.join(temp, 'sub'));
    // ctime can't be backdated: the core test covers the 1-day rule; this one covers the full UI path.
    for (const [n, sz] of [['a.tmp', 2e6], ['sub/b.log', 1e6]]) { const f = path.join(temp, n); fs.writeFileSync(f, Buffer.alloc(sz, 1)); fs.utimesSync(f, old, old); }
    // Another program's app.asar: reading the folder must not hold it, or nobody can delete it.
    const real = require('original-fs'), pack = path.join(temp, 'sub', 'app.asar'); real.copyFileSync([path.join(process.resourcesPath, 'app.asar'), path.join(process.resourcesPath, 'default_app.asar')].find((f) => real.existsSync(f)), pack);
    await click('nav [data-page=limpeza]'); await wait(900);
    const sc = { temp: await actions.scan(), bin: await actions.bin() }; await wait(300);
    check('limpeza: arquivo criado agora não entra, e a tela diz que ele fica', sc.temp.files === 0 && await js(`document.querySelector('[data-act=cleanTemp]').disabled && document.querySelector('#tempS').textContent.startsWith('Nada para limpar · ')`), JSON.stringify(sc.temp));
    { let e = ''; try { real.unlinkSync(pack); } catch (x) { e = x.code; } check('limpeza: não segura os arquivos que olhou', !e && !real.existsSync(pack), e); }
    check('limpeza: mostra a lixeira sem mexer nela', sc.bin.items >= 0 && await js(`!!document.querySelector('#binS').textContent`), JSON.stringify(sc.bin));
    await shot('03-limpeza');
    if (sc.bin.items) { await click('[data-act=emptyBin]'); await wait(400); check('esvaziar pede confirmação, com foco em Cancelar', await js(`document.querySelector('#alert').open && document.activeElement.value === 'n'`)); await shot('04-confirmar-lixeira'); await click('#alert button[value=n]'); await wait(300); }
    { const c = temp + '-cache', mk = (rel, n) => { const f = path.join(c, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(n, 1)); return f; };
      const web = mk('Local/Mozilla/Firefox/Profiles/x/cache2/a', 9e6), npm = mk('Local/npm-cache/_cacache/a', 5e6), pip = mk('Local/pip/cache/a', 4e6), login = mk('Local/Mozilla/Firefox/Profiles/x/logins.json', 1000), done = async (f) => { for (let i = 0; i < 160 && !await js(f); i++) await wait(50); return js(f); };
      await click('[data-act=deep]'); check('limpeza agressiva: liga e acha o que os programas refazem', await done(`document.querySelector('[data-act=deep]').getAttribute('aria-checked') === 'true' && !document.querySelector('[data-act=cleanTemp]').disabled`), await js(`document.querySelector('#tempS').textContent`)); await shot('48-limpeza-agressiva');
      await click('[data-act=cleanTemp]'); await wait(400); check('limpeza: mostra a lista antes de apagar', await js(`document.querySelector('#sheet').open && document.querySelectorAll('[data-part]').length >= 1`) && fs.existsSync(web) && fs.existsSync(npm)); await shot('49-limpeza-lista');
      await click('[data-part="dev:npm"]'); await wait(250); const off = await js(`!document.querySelector('[data-part="dev:npm"]').checked`), closed = await js(`document.querySelector('[data-part="web:Firefox"]').disabled`); await click('[data-act=cleanGo]'); for (let i = 0; i < 200 && fs.existsSync(pip); i++) await wait(50); await done(`!document.querySelector('#sheet').open && /limpar/.test(document.querySelector('#tempS').textContent)`);
      check('limpeza: apaga só o que ficou marcado, e o login do navegador fica', off && !fs.existsSync(pip) && fs.existsSync(npm) && fs.existsSync(login) && fs.existsSync(web) === closed, JSON.stringify({ off, closed }));
      await click('[data-act=deep]'); await done(`document.querySelector('[data-act=deep]').getAttribute('aria-checked') === 'false' && document.querySelector('#tempS').textContent.startsWith('Nada para limpar')`); fs.rmSync(c, { recursive: true, force: true }); }
    check('pasta de teste intacta', fs.existsSync(path.join(temp, 'a.tmp')) && fs.existsSync(path.join(temp, 'sub', 'b.log')));

    // Responsiveness: switching tabs non-stop while a huge folder is read. Neither the app nor the UI may freeze.
    { const big = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-')); process.env.WHISK_TEMP = big;
      for (let i = 0; i < 150; i++) { const s = path.join(big, 'p' + i); fs.mkdirSync(s); for (let j = 0; j < 200; j++) fs.writeFileSync(path.join(s, j + '.tmp'), ''); if (i % 10 === 0) await wait(1); }
      await click('nav [data-page=memoria]'); await wait(500);
      let gap = 0, last = Date.now(); const iv = setInterval(() => { const n = Date.now(); gap = Math.max(gap, n - last); last = n; }, 10);
      await js(`window.__g = 0; { let l = performance.now(); window.__iv = setInterval(() => { const n = performance.now(); window.__g = Math.max(window.__g, n - l); l = n; }, 10); } 0`);
      let slow = 0; for (let i = 0; i < 40; i++) { const t = Date.now(); await click(`nav [data-page=${['limpeza', 'fechar', 'memoria', 'ajustes'][i % 4]}]`); slow = Math.max(slow, Date.now() - t); await wait(90); }
      clearInterval(iv); const g = await js(`clearInterval(window.__iv); window.__g`);
      check('trocar de guia 40 vezes com 30 mil arquivos: nunca trava', gap < 150 && g < 150 && slow < 150, `app ${gap} ms, tela ${Math.round(g)} ms, clique ${slow} ms`);
      const t0 = Date.now(); await click('nav [data-page=limpeza]'); await wait(50); check('a guia abre na hora, com o que já se sabe', await js(`document.querySelector('#bar h1').textContent === 'Limpeza' && !!document.querySelector('#binS')`)); for (let i = 0; i < 1200 && await js(`document.querySelector('#tempS').textContent`) !== 'Nada para limpar'; i++) await wait(50);
      check('a conferência termina sozinha em segundo plano', await js(`document.querySelector('#tempS').textContent === 'Nada para limpar'`), `${Date.now() - t0} ms: ${await js(`document.querySelector('#tempS').textContent`)}`);
      fs.rmSync(big, { recursive: true, force: true }); process.env.WHISK_TEMP = temp; }

    // Close together
    await click('nav [data-page=fechar]'); await wait(400);
    check('fechar junto: vem desligado e vazio, com convite', await js(`document.querySelector('.switch').getAttribute('aria-checked') === 'false' && !!document.querySelector('.empty .btn.main')`));
    await shot('05-fechar-vazio');
    await click('.empty .btn.main'); await wait(700);
    check('folha de adicionar abre', await js(`document.querySelector('#sheet').open`)); await shot('06-adicionar'); await click('#sheet [data-act=close]'); await wait(300);
    const CM = process.env.WHISK_COBAIA || path.join(__dirname, '..', 'tests', 'cobaia.exe'); // our own small program with a window, instead of a Windows one
    check('chave desligada enquanto a lista está vazia', await js(`document.querySelector('#page .switch').disabled`)); await actions.closeAdd({ path: CM, name: 'Cobaia' });
    let dup = false; try { await actions.closeAdd({ path: CM.toUpperCase() }); } catch { dup = true; } check('recusa repetido', dup);
    let sys = false; try { await actions.closeAdd({ path: 'C:\\Windows\\explorer.exe' }); } catch { sys = true; } check('recusa programa do Windows', sys);
    let bad = false; try { await actions.closeAdd({ path: 'C:\\x\\nota.txt' }); } catch { bad = true; } check('recusa o que não é programa', bad);
    await wait(300); check('programa aparece na lista', await js(`document.querySelectorAll('#page .card .row').length === 2 && !!document.querySelector('[data-act=closeRemove]')`));
    const cm = spawn(CM, [], { stdio: 'ignore' }); kids.push(cm); let gone = false; cm.on('exit', () => { gone = true; }); await wait(2500);
    const r0 = await actions.free({ only: [kid.pid] }); await wait(600);
    check('com a chave desligada, não fecha nada', !gone && r0.closed.length === 0);
    await click('#page .switch'); await wait(400);
    check('liga a chave', d.config.closeOn === true);
    const rs = await actions.free({ only: [kid.pid] }); await wait(900);
    check('programa em que a pessoa estava: não é fechado nem estando na lista', !gone && rs.closed.length === 0, JSON.stringify(rs.closed));
    { const outra = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-teste-')), 'outra.exe'); fs.copyFileSync(CM, outra); kids.push(spawn(outra, [], { stdio: 'ignore' })); await wait(2500); } // the user is now "in" another program
    await click('nav [data-page=memoria]'); await wait(400);
    check('a tela avisa o que vai fechar antes de liberar', await js(`/Cobaia/.test((document.querySelector('#will') || {}).textContent || '')`));
    await shot('07-memoria-avisa');
    const r1 = await actions.free({ only: [kid.pid] }); await wait(1500);
    check('com a chave ligada, pede para fechar o programa da lista (aberto pelo teste) e ele fecha', gone && r1.closed.join() === 'Cobaia', JSON.stringify(r1.closed));
    await click('nav [data-page=fechar]'); await wait(300); await shot('08-fechar-lista');
    await click('[data-act=closeRemove]'); await wait(400); check('tira da lista', d.config.closeList.length === 0);

    { // A program that stops responding: our own window, frozen on purpose
      hangTest([]); await wait(900); check('travados: nada travado, nenhum aviso', !alert7.open()); const wins = () => alert7.window(), aj = (c) => wins().webContents.executeJavaScript(c, true), until = async (f, n = 120) => { for (let i = 0; i < n && !f(); i++) await wait(200); return f(); };
      const pic = async (n) => { await wait(700); fs.writeFileSync(path.join(dir, n + '.png'), (await wins().webContents.capturePage()).toPNG()); };
      const t1 = spawn(CM, ['trava'], { stdio: 'ignore' }); kids.push(t1); let fim1 = false; t1.on('exit', () => { fim1 = true; }); hangTest([t1.pid]);
      check('travados: avisa', await until(() => alert7.open())); await wait(600); check('travados: o texto diz o que se perde e dá as escolhas', await aj(`/parou de responder/.test(document.querySelector('h1').textContent) && /não foi salvo/.test(document.querySelector('p').textContent) && /Whisk/.test(document.querySelector('.from').textContent) && [...document.querySelectorAll('button')].every((b) => b.scrollWidth <= b.clientWidth) && [...document.querySelectorAll('button')].map((b) => b.textContent).join() === 'Esperar,Fechar,Fechar e abrir de novo'`), await aj(`document.body.innerText`)); check('travados: não rouba o teclado', !wins().isFocusable()); await pic('16-travado');
      await aj(`document.querySelector('[data-k=wait]').click()`); await wait(1200); check('travados: Esperar não fecha nada e some por um tempo', !fim1 && !alert7.open()); check('travados: continua travado, pergunta de novo', await until(() => alert7.open(), 40)); await aj(`document.querySelector('[data-k=wait]').click()`); await wait(700);
      check('travados: Fechar na linha do Início traz o aviso na hora', (await actions.closeApp({ path: CM, name: 'Cobaia' })).length === 1 && await until(() => alert7.open(), 10) && !fim1); await wait(500); await aj(`document.querySelector('[data-k=close]').click()`); check('travados: e o Fechar do aviso fecha', await until(() => fim1, 40)); if (!fim1) t1.kill(); await wait(1500);
      const t2 = spawn(CM, ['trava'], { stdio: 'ignore' }); kids.push(t2); let fim2 = false; t2.on('exit', () => { fim2 = true; }); hangTest([t2.pid]); await until(() => alert7.open()); await wait(600); await aj(`document.querySelector('[data-k=again]').click()`); await until(() => fim2 && alert7.reopened); check('travados: Reiniciar encerra e abre de novo o mesmo programa', fim2 && alert7.reopened.toLowerCase() === CM.toLowerCase(), alert7.reopened);
      const t3 = spawn(CM, ['trava', '11000'], { stdio: 'ignore' }); kids.push(t3); hangTest([t3.pid]); const viu = await until(() => alert7.open()); check('travados: se o programa volta sozinho, o aviso some', viu && await until(() => !alert7.open()) && t3.exitCode === null); t3.kill();
      await actions.set({ key: 'hang', value: false }); const t4 = spawn(CM, ['trava'], { stdio: 'ignore' }); kids.push(t4); hangTest([t4.pid]); await wait(10500); check('travados: desligado, não avisa', !alert7.open()); t4.kill(); await actions.set({ key: 'hang', value: true }); hangTest(null); await wait(600); }
    { // The user's files, in a test folder with its own bin
      const until = async (f, ms = 9000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await wait(150)) if (await f()) return true; return false; };
      const box = path.join(os.tmpdir(), 'whisk-teste-arquivos João'); fs.rmSync(box, { recursive: true, force: true }); const w = (n, mb, fill, days = 0) => { const p = path.join(box, n); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.alloc(mb << 20, fill)); if (days) { const x = new Date(Date.now() - days * 864e5); fs.utimesSync(p, x, x); } return p; };
      const a = w('Videos\\Viagem para a praia com um nome bem comprido para ver se corta direito no fim da linha.mp4', 24, 1), c1 = w('Imagens\\ação.png', 6, 2), c2 = w('Downloads\\ação (1).png', 6, 2), c3 = w('Documentos\\cópia de ação.png', 6, 2); w('Documentos\\Projeto\\corte.aep', 7, 3); const sobra = w('Roaming\\Fotolab\\ajustes.bin', 3, 9);
      { const cp = require('child_process'); cp.execFileSync('powershell', ['-NoProfile', '-Command', `$d=(Get-Date).AddDays(-200); Get-Item -LiteralPath '${sobra}' | % { $_.CreationTime=$d; $_.LastWriteTime=$d }`], { windowsHide: true }); }
      process.env.WHISK_FILES = box; await click('nav [data-page=limpeza]'); await wait(500); await shot('40-arquivos-antes'); await click('[data-act=files]'); check('arquivos: acha os grandes', await until(() => js(`document.querySelectorAll('.file').length === 5`))); await wait(300); await shot('41-arquivos-grandes');
      check('arquivos: nada vem marcado e o botão espera', await js(`!document.querySelector('[data-pick]:checked') && document.querySelector('[data-act=filesTrash]').disabled`)); await js(`document.querySelector('.file input').click()`); await wait(200); check('arquivos: marcar soma o tamanho', await js(`/1 marcado.*24 MB/.test(document.querySelector('.pickbar').textContent)`)); await shot('42-arquivos-marcado');
      await click('[data-act=fileTab][data-key=same]'); await wait(200); check('arquivos: um grupo de 3 iguais', await js(`document.querySelectorAll('.group').length === 1 && document.querySelectorAll('.group .file').length === 3`)); for (let i = 0; i < 2; i++) { await js(`document.querySelectorAll('.group input')[${i}].click()`); await wait(150); } check('arquivos: a última cópia não deixa marcar', await js(`document.querySelectorAll('.group input:disabled').length === 1`)); await shot('43-arquivos-repetidos');
      { const st = () => js(`(() => { const q = (s) => document.querySelectorAll(s).length; return [q('[data-pick]:checked'), q('[data-pick]'), q('.group input:disabled'), document.querySelector('[data-act=filesAll]').textContent].join('|'); })()`), all = async () => { await click('[data-act=filesAll]'); await wait(200); return st(); };
        const r = [await st(), await all(), await all()]; check('marcar tudo: nos repetidos uma cópia sempre fica, e o botão desmarca', r.join(' ') === '2|3|1|Desmarcar tudo 0|3|0|Marcar tudo 2|3|1|Desmarcar tudo', r.join(' ')); await shot('43b-repetidos-tudo');
        await click('[data-act=fileTab][data-key=big]'); await wait(200); const g = await all(); check('marcar tudo: nos grandes marca tudo, menos a última cópia', /^4\|5\|0\|Desmarcar tudo$/.test(g), g); await shot('41b-grandes-tudo'); await click('[data-act=filesTrash]'); await wait(300); check('marcar tudo: avisa quando há arquivo de projeto', await js(`/pasta de projeto/.test(document.querySelector('#alert').textContent)`)); await shot('44b-pergunta-tudo'); await js(`document.querySelector('#alert button[value=n]').click()`); await wait(200);
        const z = await all(); check('desmarcar tudo: não sobra nada marcado', /^0\|/.test(z) && await js(`document.querySelector('[data-act=filesTrash]').disabled`), z); await js(`document.querySelector('.file input').click()`); await click('[data-act=fileTab][data-key=same]'); await wait(200); await all(); }
      await click('[data-act=filesTrash]'); await wait(300); await shot('44-arquivos-pergunta'); await js(`document.querySelector('#alert button[value=y]').click()`); const left = () => [c1, c2, c3].filter((p) => fs.existsSync(p)).length; check('arquivos: vão para a Lixeira e uma cópia fica', await until(() => !fs.existsSync(a) && left() === 1) && fs.readdirSync(path.join(box, '.lixeira')).length === 3); await wait(500); await shot('45-arquivos-depois');
      check('arquivos: o que não está na busca não sai', (await actions.filesTrash({ paths: ['C:\\Windows\\notepad.exe'] })).done === 0 && fs.existsSync('C:\\Windows\\notepad.exe')); await click('[data-act=fileTab][data-key=old]'); await wait(200); await shot('46-arquivos-vazio'); await click('[data-act=fileTab][data-key=left]'); await wait(200); check('sobras: mostra a pasta do programa que saiu', await js(`document.querySelectorAll('.file').length === 1 && /Fotolab/.test(document.querySelector('.file').textContent)`)); await shot('47-sobras'); await js(`document.querySelector('.file input').click()`); await wait(150); await click('[data-act=filesTrash]'); await wait(200); await js(`document.querySelector('#alert button[value=y]').click()`); check('sobras: a pasta inteira vai para a Lixeira', await until(() => !fs.existsSync(path.dirname(sobra)))); fs.rmSync(box, { recursive: true, force: true }); }
    { // SSD too hot, with a made-up temperature
      const hot = { c: 88, limit: 85 }, t0 = Date.now(), M = 60e3; check('SSD quente: espera 2 minutos seguidos', !(await hotCheck(hot, t0)) && !(await hotCheck({ c: 60, limit: 85 }, t0 + M)) && !(await hotCheck(hot, t0 + 2 * M)) && !alert7.open()); await actions.set({ key: 'flash', value: true });
      check('SSD quente: avisa uma vez, com a borda', await hotCheck(hot, t0 + 5 * M) && alert7.open() && !!alert7.glow); await wait(900); fs.writeFileSync(path.join(dir, '48-ssd-quente.png'), (await alert7.window().webContents.capturePage()).toPNG()); if (!alert7.glow.isDestroyed()) fs.writeFileSync(path.join(dir, '49-borda.png'), (await alert7.glow.webContents.capturePage()).toPNG());
      check('SSD quente: "Não avisar mais" desliga', await (async () => { await alert7.window().webContents.executeJavaScript(`document.querySelector('[data-k=mute]').click()`, true); await wait(500); return data().config.hot === false && !alert7.open(); })()); await actions.set({ key: 'hot', value: true }); check('SSD quente: não repete antes de 1 hora', !(await hotCheck(hot, t0 + 30 * M)) && !(await hotCheck(hot, t0 + 40 * M))); await actions.set({ key: 'flash', value: false }); }
    { // Disks, made up: one of each state
      const D = (id, name, x) => ({ id: id.repeat(16), name, hdd: false, kind: 'sata', letters: [], state: '', why: [], temp: -1, hours: -1, life: -1, sectors: -1, ...x }), txt = (s) => js(`document.querySelector('${s}').textContent`);
      const l = [D('a', 'SSD Teste 1TB', { letters: ['C'], state: 'good', temp: 41, hours: 18750, life: 92 }), D('b', 'HD Teste 2TB', { hdd: true, letters: ['E', 'F'], state: 'care', why: ['sectors'], temp: 33, hours: 41200, sectors: 11 }), D('c', 'SSD Antigo', { state: 'bad', why: ['fails'], temp: 50, hours: 60000, life: 3 }), D('d', 'HD Externo', { hdd: true, kind: 'usb', letters: ['G'] })];
      process.env.WHISK_DISKS = JSON.stringify(l); await actions.set({ key: 'disk', value: true }); const d1 = await diskBeat(0); await wait(700); check('disco: avisa primeiro o que está falhando', d1 && d1.name === 'SSD Antigo' && /está falhando: SSD Antigo/.test(await alert7.window().webContents.executeJavaScript('document.body.textContent'))); fs.writeFileSync(path.join(dir, '50-disco-ruim.png'), (await alert7.window().webContents.capturePage()).toPNG());
      alert7.hide('disk'); await wait(500); const d2 = await diskBeat(0); await wait(600); fs.writeFileSync(path.join(dir, '51-disco-cuidado.png'), (await alert7.window().webContents.capturePage()).toPNG()); await alert7.window().webContents.executeJavaScript(`document.querySelector('[data-k=mute]').click()`, true); await wait(500);
      check('disco: depois o que precisa de atenção, e "Não avisar mais" desliga', d2 && d2.name === 'HD Teste 2TB' && data().config.disk === false && !alert7.open()); await actions.set({ key: 'disk', value: true }); check('disco: não repete o mesmo aviso', (await diskBeat(0)) === null);
      await click('nav [data-page=saude]'); await wait(1200); await js(`drawUse()`); await wait(300); check('disco: um de cada estado na tela', await js(`[...document.querySelectorAll('#disks .state')].map((x) => x.textContent).join()`) === 'Bom,Cuidado,Ruim,Não informa' && /92% de vida · 18\.750 horas de uso · 41 °C/.test(await txt('#disks')) && /defeito ou suspeitas: 11/.test(await txt('#disks')));
      check('disco: nada para fora', await js(`[...document.querySelectorAll('#disks *')].every((x) => x.scrollWidth <= x.clientWidth + 1 || getComputedStyle(x).display === 'inline')`)); await js(`document.querySelector('#disks').scrollIntoView({ block: 'center' })`); await wait(200); await shot('52-discos'); await actions.set({ key: 'lang', value: 'en' }); await wait(400); await js(`document.querySelector('#disks').scrollIntoView({ block: 'center' })`); await shot('52b-disks-en'); await actions.set({ key: 'lang', value: 'pt' }); process.env.WHISK_DISKS = '[]'; await js(`drawUse()`); await wait(300); await js(`drawUse()`); await click('nav [data-page=memoria]'); await wait(300); }
    { // PC health, with made-up numbers
      const U = require('./core/uso'), b = use(), OUTRO = 'c'.repeat(24), w = new Date(); b.pcs[b.me].days = {}; await click('nav [data-page=saude]'); await wait(1500); check('saúde: vazio explica o que esperar', await js(`/1 minuto/.test(document.querySelector('#page .empty').textContent) && document.querySelectorAll('.now7').length === 7`)); await shot('30-saude-vazia');
      const fill = (p, k) => { for (let i = 0; i < 300; i++) { const d = new Date(w.getFullYear(), w.getMonth(), w.getDate() - i), h = (p.days[U.dayKey(d)] = {}); for (let x = 9; x < (i ? 23 : Math.max(10, w.getHours() + 1)); x++) { const c = Math.round(k * (25 + 20 * Math.sin(x / 2 + i))), g = Math.round(k * (35 + 30 * Math.sin(x / 3 + i))); h[x] = [60, c * 60, Math.min(100, c + 30), g * 60, Math.min(100, g + 25), 55 * 60, 72, 48 + (x % 9)]; } } };
      fill(b.pcs[b.me], 1); b.pcs[b.me].name = 'CASA-TESTE'; b.pcs[OUTRO] = { name: 'NOTEBOOK-TESTE', clear: '', at: 1, days: {} }; fill(b.pcs[OUTRO], .5);
      for (const k of ['week', 'month', 'year', 'day']) { await click(`[data-act=useKind][data-key=${k}]`); await wait(400); check('saúde: barras de ' + k, await js(`document.querySelectorAll('#uso .col').length`) === { day: 24, week: 7, month: new Date(w.getFullYear(), w.getMonth() + 1, 0).getDate(), year: 12 }[k]); await shot('31-saude-' + k); }
      await click('[data-act=useMetric][data-key=gpu]'); await wait(200); check('saúde: dica com média e pico', await js(`(() => { const k = document.querySelector('#uso .col[data-use]'); k.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); const t = document.querySelector('#uso .tip'); return !t.hidden && /Média/.test(t.textContent) && /Pico/.test(t.textContent); })()`)); await shot('32-saude-dica');
      const a1 = await js(`H.all.gpu.avg`); await js(`(() => { const s = document.querySelector('[data-change=usePc]'); s.value = '${OUTRO}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(500); check('saúde: outro PC mostra só os números dele', await js(`H.id === '${OUTRO}' && H.all.gpu.avg < ${a1}`));
      check('saúde: nada cortado nem para fora', await js(`[...document.querySelectorAll('#page .now7 *, #page .stats *, #page .seg button')].every((x) => x.scrollWidth <= x.clientWidth + 1 || getComputedStyle(x).display === 'inline')`)); await js(`document.querySelector('[data-act=useClear]').scrollIntoView()`); await shot('33-saude-fim');
      { // formatted PC with no board number, and icons of programs that are not installed
        b.loose = true; b.born = U.hourOf(new Date(w.getFullYear(), w.getMonth(), w.getDate(), 23)); await js(`drawUse()`); await wait(400); await js(`document.querySelector('#form').scrollTop = 0`); check('saúde: pergunta qual é este PC', await js(`document.querySelectorAll('[data-act=useMine]').length === 2`)); await shot('36-saude-qual-pc'); await click('[data-act=useMine][data-id=""]'); await wait(500); check('saúde: respondeu, não pergunta mais', !b.loose && await js(`!document.querySelector('[data-act=useMine]')`)); await js(`(() => { const s = document.querySelector('[data-change=usePc]'); s.value = '${OUTRO}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(400);
        const v = new Map(), docs = { name: (l) => 'w' + l, list: async () => ({ owner: 'teste', tags: Object.fromEntries([...v].map(([k, x]) => [k, x.tag])) }), get: async (n) => v.get(n) || { rev: 0 }, remove: async (n) => { v.delete(n); return {}; }, put: async (n, base, data) => { const y = { rev: base + 1, tag: String(base + 1), data }; v.set(n, y); return y; } };
        const p = past(); p.apps.sumiu = { name: 'Programa removido', path: '' }; const r = await syncUse(docs); check('conta de mentira: histórico e ícones sobem sem erro e sem caminho', r && !r.error && v.size > 10 && ![...v.values()].some((x) => /[a-z]:\\\\/i.test(JSON.stringify(require('./core/uso').unpack.length ? require('zlib').inflateRawSync(x.data).toString() : ''))), JSON.stringify({ r, n: v.size })); }
      await click('[data-act=useClear]'); await wait(400); await shot('34-saude-apagar'); await js(`document.querySelector('dialog[open] .btn.main, dialog[open] .btn.red').click()`); await wait(800); check('saúde: apaga só o PC escolhido', !Object.keys(b.pcs[OUTRO].days).length && Object.keys(b.pcs[b.me].days).length > 200);
      await actions.set({ key: 'lang', value: 'en' }); await wait(700); await js(`document.querySelector('#form').scrollTop = 0`); await shot('35-saude-en'); await actions.set({ key: 'lang', value: 'pt' }); await wait(500); }
    { // Summary with made-up numbers
      const H = require('./core/history'), p = past(); for (const k of ['days', 'months', 'apps']) p[k] = {}; await click('nav [data-page=resumo]'); await wait(500); check('resumo vazio explica o que fazer', await js(`!!document.querySelector('#page .empty') && document.querySelector('#bar h1').textContent === 'Resumo'`)); await shot('17-resumo-vazio');
      const ex = [['Discord', 'C:\\x\\Discord.exe', 200], ['Navegador <b>', 'C:\\x\\nav.exe', 900], ['Editor de fotos', 'C:\\x\\foto.exe', 420], ['Música', 'C:\\x\\musica.exe', 90]], now = new Date();
      for (let i = 0; i < 40; i++) for (const h of [9, 14, 21]) { const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, h, 5).getTime(); if (t < Date.now() || i) H.add(p, { at: t, apps: ex.map(([name, q, mb], j) => ({ id: name.toLowerCase(), name, path: q, bytes: mb * 1048576 * (h === 14 ? 1.6 : 1) * (1 + ((i * 7 + j * 3) % 5) / 5) })) }); }
      H.addDisk(p, 1.4e9); p.mem = []; const m = Math.round(Date.now() / 60e3); for (let i = 300; i >= 0; i--) p.mem.push([m - i, Math.round(58 + 14 * Math.sin(i / 38) + (i % 80) / 8)]); p.marks = [[m - 240, 2.1e6], [m - 120, 1.4e6], [m - 25, 2.6e6]];
      await click('[data-act=sumKind][data-key=month]'); await wait(400); await shot('17b-resumo-mes'); await click('[data-act=sumKind][data-key=year]'); await wait(400); await shot('17c-resumo-ano'); await click('[data-act=sumKind][data-key=week]'); await wait(400);
      check('resumo: total, horas e programas', await js(`document.querySelectorAll('.stats b').length === 4 && document.querySelectorAll('.stats b')[2].textContent === '14h' && document.querySelectorAll('.pickp').length === 4 && !document.querySelector('.pickp b') && document.querySelectorAll('.hours .col').length === 24 && new Set([...document.querySelectorAll('.chart.week .col')].map((c) => c.getBoundingClientRect().top)).size === 1`)); await shot('17-resumo-semana');
      await click('.pickp[data-id=discord]'); await wait(300); check('resumo: um programa mostra os horários só dele', await js(`document.querySelector('.h2row h2').textContent === 'Por horário: Discord' && document.querySelector('.pickp.on .t').textContent === 'Discord'`));
      await js(`document.querySelectorAll('.hours .col')[14].dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))`); check('resumo: Discord às 14h, em números', await js(`/14h/.test(document.querySelector('.hours .tip').textContent) && /Discord/.test(document.querySelector('.hours .tip').textContent) && /[MG]B/.test(document.querySelector('.hours .tip').textContent)`), await js(`document.querySelector('.hours .tip').textContent`)); await js(`document.querySelector('.hours').scrollIntoView({ block: 'center' })`); await shot('17d-resumo-programa');
      await click('[data-act=sumGo]'); await wait(400); check('resumo: volta uma semana', await js(`!document.querySelectorAll('[data-act=sumGo]')[1].disabled`)); await actions.set({ key: 'lang', value: 'en' }); await wait(500); await shot('17e-summary-en'); await actions.set({ key: 'lang', value: 'pt' });
      await click('nav [data-page=memoria]'); await wait(500); check('início: gráfico com as limpezas marcadas', await js(`document.querySelectorAll('.plot .mk').length === 3 && !!document.querySelector('.linep')`)); await js(`(() => { const b = document.querySelector('#plot').getBoundingClientRect(); document.querySelector('#plot').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: b.left + b.width * (1 - 25 / 300), clientY: b.top + 20 })); })()`); check('início: passar o mouse no gráfico diz a hora e quanto saiu', await js(`/%/.test(document.querySelector('.plot .tip').textContent) && /Liberou/.test(document.querySelector('.plot .tip').textContent)`)); await shot('18-inicio'); }

    // Settings
    await click('nav [data-page=ajustes]'); await wait(400);
    { // our other apps: icons load, this app is not listed, name in bold in the tooltip, and only links from our own list open
      await js(`document.querySelector('.others').scrollIntoView({ block: 'center' })`); await wait(300);
      const o = await js(`[...document.querySelectorAll('.others button')].map((b) => ({ id: b.dataset.id, ok: b.querySelector('img').naturalWidth > 0, l: b.getAttribute('aria-label') }))`);
      check('outros apps: 8 ícones, sem o próprio app', o.length === 8 && o.every((x) => x.ok && x.l) && !o.some((x) => x.id === 'whisk'), JSON.stringify(o.map((x) => x.id)));
      await js(`(() => { const e = document.querySelector('.others [data-id=flare]'), b = e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: b.x + 9, clientY: b.y + 9 })); })()`); await wait(800);
      check('outros apps: balão com nome e descrição', (await js(`document.querySelector('#tip.on b')?.textContent + '|' + document.querySelector('#tip').textContent`)).startsWith('Flare|FlareAvisa no PC')); await shot('07z-outros-apps');
      const sh = require('electron').shell, was = sh.openExternal, urls = []; sh.openExternal = async (u) => { urls.push(u); }; await click('.others [data-id=flare]'); await wait(200); await actions.other({ id: 'https://exemplo.com' }); sh.openExternal = was;
      check('outros apps: abre só o endereço da nossa lista', urls.join() === 'https://7zone.com.br/apps/flare', urls.join());
      await js(`document.querySelector('#form').scrollTo(0, 0)`); await wait(200);
    }
    check('ajustes: automático desligado e sem o limite à vista', await js(`document.querySelector('[data-key=auto]').getAttribute('aria-checked') === 'false' && !document.querySelector('[data-change=autoAt]')`));
    await click('[data-key=auto]'); await wait(400);
    check('ligar o automático mostra o limite (85%)', d.config.auto === true && await js(`document.querySelector('[data-change=autoAt]').value === '85'`));
    await actions.set({ key: 'autoAt', value: 42 }); check('limite estranho volta para 85', d.config.autoAt === 85);
    let unk = false; try { await actions.set({ key: 'qualquer', value: 1 }); } catch { unk = true; } check('ajuste desconhecido é recusado', unk);
    await shot('09-ajustes');
    await click('[data-key=auto]'); await wait(300);
    { // Game mode with a fake game: a window of a test program inside a folder named like a store. Only test processes are touched.
      const mem = require('./core/mem'), real = mem.foreground, dirG = path.join(process.env.WHISK_DATA, 'steamapps', 'common', 'TESTE'), exe = path.join(dirG, 'JogoTESTE.exe'), W = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
      fs.mkdirSync(dirG, { recursive: true }); fs.copyFileSync(W, exe); const g = require('./core/game');
      check('modo jogo vem desligado', d.config.game === false && await js(`document.querySelector('[data-key=game]').getAttribute('aria-checked') === 'false'`));
      const kidG = spawn(exe, ['-NoProfile', '-Command', `Add-Type -A System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = 'TESTE jogo'; $f.StartPosition = 'Manual'; $f.SetBounds(0, 0, 1600, 900); $f.Show(); $f.Hide(); $f.Show(); $f.Activate(); [Windows.Forms.Application]::Run($f)`], { windowsHide: true, stdio: 'ignore' }); kids.push(kidG);
      const mine = () => mem.windows().find((x) => x.pid === kidG.pid); for (let i = 0; i < 40 && !mine(); i++) await wait(250); await wait(500);
      check('modo jogo: a janela do jogo de teste abriu', !!mine() && mine().path.toLowerCase() === exe.toLowerCase(), JSON.stringify(mine() || {}));
      mem.foreground = () => ({ hwnd: mine().hwnd, pid: kidG.pid, path: exe }); const wasLast = JSON.stringify(d.last);
      await gameTest([]); await gameTest([]); check('modo jogo desligado: nada acontece', JSON.stringify(d.last) === wasLast);
      await click('nav [data-page=ajustes]'); await wait(300); await click('[data-key=game]'); await wait(400); check('liga o modo jogo', d.config.game === true); await shot('13-modo-jogo');
      const big = g.bigWindow({ hwnd: mine().hwnd }); await gameTest([]); check('modo jogo: espera a segunda olhada', JSON.stringify(d.last) === wasLast); await gameTest([]); await wait(400);
      check('modo jogo: libera uma vez quando o jogo abre', big && d.last && d.last.game === 'JogoTESTE' && !d.last.auto, JSON.stringify([big, d.last])); const at = d.last && d.last.at;
      await click('nav [data-page=memoria]'); await wait(400); check('modo jogo: a tela diz qual jogo', await js(`document.querySelector('#game')?.textContent === 'Modo jogo ligado: JogoTESTE' && /ao abrir JogoTESTE/.test(document.querySelector('#last').textContent)`), await js(`(document.querySelector('#game')?.textContent || '') + ' / ' + (document.querySelector('#last')?.textContent || '')`)); await shot('14-jogo-aberto');
      mem.foreground = () => ({ hwnd: 0, pid: 1, path: 'C:\\Windows\\notepad.exe' }); await gameTest([]); await gameTest([]); check('modo jogo: trocar de janela não repete nem desliga', d.last.at === at && await js(`!!document.querySelector('#game')`));
      kidG.kill(); await wait(800); await gameTest([]); await wait(400); check('modo jogo: jogo fechou, volta ao normal', await js(`!document.querySelector('#game')`) && d.last.at === at);
      mem.foreground = real; await actions.set({ key: 'game', value: false }); await gameTest(null); await click('nav [data-page=ajustes]'); await wait(300);
      if (process.env.CONTA_DIR) for (const lang of ['pt', 'en']) { await actions.set({ key: 'lang', value: lang }); await wait(300); await click('#about [data-feedback]'); for (let i = 0; i < 20 && !(await js(`!!document.querySelector('.fb7[open]')`)); i++) await wait(100); await wait(500); check('feedback abre em ' + lang, await js(`(() => { const f = document.querySelector('.fb7'), r = f && f.getBoundingClientRect(); return !!f && f.open && getComputedStyle(f).opacity === '1' && r.width > 300 && r.height > 250 && f.querySelector('h3').textContent === '${lang === 'pt' ? 'Enviar feedback' : 'Send feedback'}'; })()`)); await shot('15-feedback-' + lang); await js(`document.querySelector('.fb7').close()`); await wait(200); }
      await actions.set({ key: 'lang', value: 'pt' }); await wait(200);
    }
    check('cartão Sobre e Sair nos Ajustes', await js(`!!document.querySelector('#about') && !!document.querySelector('[data-act=quit]')`));
    check('3 botões de janela, na ordem', (await js(`[...document.querySelectorAll('#bar .wb')].map((b) => b.dataset.act).join()`)) === 'winMin,winMax,winClose');
    { const b = win().getBounds(); win().setBounds({ ...b, width: 700 + 48, height: 560 + 48 }); } await wait(500);
    check('janela estreita: barra lateral só com ícones, sem rolagem horizontal', (await js(`document.querySelector('#side').offsetWidth`)) === 52 && await js(`document.querySelector('#form').scrollWidth <= document.querySelector('#form').clientWidth`));
    await shot('10-estreita');
    { const b = win().getBounds(); win().setBounds({ ...b, width: 960 + 48, height: 760 + 48 }); } await wait(500);
    await click('#bar [data-act=winMax]'); await wait(600); check('maximiza', await js(`document.documentElement.classList.contains('max')`));
    await click('#bar [data-act=winMax]'); await wait(600); check('restaura', win().getBounds().width === 960 + 48);
    await click('#bar .wb.x'); await wait(500);
    check('primeiro fechar explica a bandeja', (await js(`document.querySelector('#sheet').open && !!document.querySelector('[data-act=trayOk]')`)) && win().isVisible());
    await shot('11-aviso-bandeja');
    await click('[data-act=trayOk]'); await wait(500);
    check('Entendi guarda na bandeja e não avisa de novo', !win().isVisible() && d.config.seenTray === true);
    win().showInactive(); await wait(300);
    { const b = win().getBounds(); win().setBounds({ ...b, width: 660 + 48, height: 520 + 48 }); await wait(400); await js(`toast('Teste do aviso'); 0`); await wait(600);
const at = () => js(`(() => { const t = document.querySelector('#toast').getBoundingClientRect(), w = document.body.getBoundingClientRect(); return { ok: t.width > 0 && t.bottom <= w.bottom - 8 && t.right <= w.right && t.left >= w.left, t: t.toJSON(), w: w.toJSON() }; })()`); let q = await at(); for (let i = 0; i < 8 && !q.ok; i++) { await wait(200); q = await at(); }
      check('aviso de baixo fica inteiro dentro da janela', q.ok, JSON.stringify(q)); await shot('aviso-pequena'); win().setBounds(b); await wait(400); }
    { let e = ''; try { autoUpdate(); } catch (x) { e = String(x); } check('atualizar sozinho: a verificação de cada minuto roda sem erro', !e, e); }
    await actions.set({ key: 'lang', value: 'en' }); await wait(300);
    check('inglês', (await js(`document.querySelector('#bar h1').textContent`)) === 'Settings');
    await click('nav [data-page=memoria]'); await shot('12-english');
    check('inglês na tela de memória', await js(`document.querySelector('[data-act=free]').textContent === 'Free memory'`));
    // "What's new" after an update, and the thank-you icon in the center
    await js(`closeSheet(); document.activeElement.blur(); 0`); d.config.news = 'x'; await js(`S.news = ['Uma coisa <b>nova</b>', 'Outra']; showNews(); 0`); await wait(500);
    check('o que mudou: abre com a lista, sem virar HTML, e só uma vez', await js(`document.querySelector('#sheet').open && document.querySelectorAll('#sheet .news li').length === 2 && !document.querySelector('#sheet .news li b') && ['OK', 'Done'].includes(document.querySelector('#sheet .foot .btn').textContent)`) && d.config.news === ''); await shot('novidades'); await js(`closeSheet(); 0`); await wait(300);
    check('obrigado: ícone no centro', await js(`(() => { const x = document.createElement('dialog'); x.className = 'fb7'; x.innerHTML = '<div class="thanks"><svg viewBox="0 0 52 52"></svg><h3>a</h3></div>'; document.body.append(x); x.showModal(); const s = x.querySelector('svg').getBoundingClientRect(), b = x.getBoundingClientRect(), off = Math.abs(s.left + s.width / 2 - b.left - b.width / 2); x.remove(); return off < 2; })()`));
    if (process.env.WHISK_PRINTS) { // page screenshots: sample numbers and programs only
      win().webContents.send = () => {}; // the real state stops reaching the UI
      const G = 1073741824, ex = JSON.parse(process.env.WHISK_PRINTS), top = []; for (const [name, p, count, gb] of ex) top.push({ name, path: p, count, bytes: gb * G, icon: await iconOf(p) });
      for (const lang of ['en', 'pt']) for (const [pg, file] of [['memoria', 'home'], ['limpeza', 'cleanup'], ['fechar', 'close'], ['ajustes', 'settings']]) {
        await js(`S = { ...S, updatedTo: '', update: null, usage: { total: ${32 * G}, avail: ${11.2 * G}, used: ${20.8 * G}, pct: 65 }, disk: { name: 'C:', total: ${476 * G}, used: ${305 * G}, pct: 64 }, top: ${JSON.stringify(top)}, closeList: ${JSON.stringify(top.slice(1, 3))}, last: { at: Date.now() - 720000, freed: ${3.4 * G} }, lastClean: { at: Date.now() - 86400000 * 2, bytes: ${1.8 * G} }, config: { ...S.config, lang: '${lang}', auto: true, closeOn: true } }; page = '${pg}'; render(); document.activeElement.blur(); 0`);
        if (pg === 'limpeza') await js(`scanN++; scanR = { temp: { files: 1284, bytes: ${1.3 * G} }, bin: { items: 37, bytes: ${2.1 * G} } }; render(); 0`);
        await shot(`print-${lang}-${file}`);
      }
    }
  } catch (e) { out.fail.push('ERRO: ' + (e.stack || e)); }
  for (const k of kids) { try { k.kill(); } catch { /* already exited */ } }
  fs.writeFileSync(path.join(dir, 'resultado.json'), JSON.stringify(out, null, 1));
  quit();
};
