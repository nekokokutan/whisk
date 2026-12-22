// Runs only with SETUP_SHOT=<folder>, in a hidden desktop: follows SETUP_DO (button names, by comma), captures every screen and logs what it says.
const fs = require('fs'), path = require('path');
module.exports = async function teste(win, dir) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), js = (c) => win.webContents.executeJavaScript(c, true), out = [];
  const say = () => js(`(() => { const s = screen7, f = document.activeElement, r = document.querySelector('#setup').getBoundingClientRect(); return { tela: s.here, act: s.act, erro: s.error, titulo: document.querySelector('h1')?.textContent, texto: document.querySelector('.page').innerText.replace(/\\s+/g, ' ').slice(0, 600), botoes: [...document.querySelectorAll('.page [data-do]')].map((b) => b.dataset.do + (b.disabled ? '!' : '')).join(), foco: f.dataset?.do || f.className || f.tagName, sobra: document.querySelector('.page').scrollHeight - document.querySelector('.page').clientHeight, caixa: [r.width, r.height].join('x'), lang: s.L, info: s.I }; })()`);
  const save = () => fs.writeFileSync(path.join(dir, 'resultado.json'), JSON.stringify(out, null, 1));
  const shot = async (n) => { const x = await say(); out.push(x); save(); await wait(450); if (win.isDestroyed()) return x; const i = await win.webContents.capturePage(), z = i.getSize(), b = i.toBitmap(), al = (px, py) => b[(py * z.width + px) * 4 + 3]; x.alfa = [al(1, 1), al(z.width - 2, z.height - 2), al(z.width >> 1, z.height >> 1)].join(); fs.writeFileSync(path.join(dir, `${n}-${x.tela}.png`), i.toPNG()); save(); return x; };
  try {
    fs.mkdirSync(dir, { recursive: true }); if (!require('../escondido')()) return win.destroy();
    if (win.webContents.isLoading()) await new Promise((r) => win.webContents.once('did-finish-load', r));
    for (let i = 0; i < 100 && !(await js('!!screen7.here')); i++) await wait(100);
    let n = 0; await shot(++n);
    for (const d of (process.env.SETUP_DO || '').split(',').filter(Boolean)) {
      if (d === 'wipe') await js(`document.querySelector('.switch').click()`); else if (d.startsWith('wait')) await wait(+d.slice(4)); else if (!(await js(`(() => { const b = document.querySelector('[data-do="${d}"]'); if (!b) return false; b.click(); return true; })()`))) { out.push({ faltou: d }); save(); break; }
      await wait(250); await shot(++n);
      let seen = new Set(); while (!win.isDestroyed() && await js(`screen7.here === 'work'`)) { const p = await js(`JSON.stringify(screen7.prog)`); if (!seen.has(p)) { seen.add(p); (out.passos ||= []).push(p); fs.appendFileSync(path.join(dir, 'passos.txt'), p + '\n'); } await wait(60); }
      if (seen.size) await shot(++n);
    }
    if (process.env.SETUP_FIM !== 'fica') { const h = await js('screen7.here'); if (h !== 'work') await js(`native.close()`); }
  } catch (e) { out.push({ quebrou: String(e.stack || e) }); save(); }
};
