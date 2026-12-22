'use strict';
const TXT = {
  t: ['{n} parou de responder', '{n} stopped responding'], s: ['Se fechar agora, o que não foi salvo nele se perde.', 'If you close it now, unsaved work in it is lost.'],
  wait: ['Esperar', 'Wait'], close: ['Fechar', 'Close'], again: ['Fechar e abrir de novo', 'Close and reopen'],
  fT: ['Não consegui fechar o {n}', 'Could not close {n}'], fS: ['O Windows não deixou. Tente pelo Gerenciador de Tarefas.', 'Windows did not allow it. Try Task Manager.'], ok: ['OK', 'OK'],
};
const card = document.querySelector('#card'); let id = null;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
window.aviso.on((i) => {
  if (!i) { id = null; card.classList.add('out'); return window.aviso.over(false); }
  id = i.id; const T = (k) => TXT[k][i.lang === 'en' ? 1 : 0].replace('{n}', i.name); document.documentElement.lang = i.lang === 'en' ? 'en' : 'pt-BR';
  const top = el('div', 'top'), ico = el('span', 'ico', i.icon ? '' : (i.name || '?')[0].toUpperCase()), box = el('div'), foot = el('div', 'foot');
  if (i.icon) { const m = new Image(); m.src = i.icon; m.alt = ''; ico.append(m); }
  box.append(el('h1', '', T(i.failed ? 'fT' : 't')), el('p', '', T(i.failed ? 'fS' : 's'))); top.append(ico, box);
  for (const [k, cls] of i.failed ? [['ok', 'main']] : [['wait', ''], ['close', 'red'], ...(i.again ? [['again', '']] : [])]) { const b = el('button', cls, T(k)); b.dataset.k = k; b.onclick = () => { if (id === null) return; window.aviso.answer(id, k === 'ok' ? 'wait' : k); id = null; card.classList.add('out'); }; foot.append(b); }
  const from = el('div', 'from'), logo = new Image(); logo.src = '../../build/icon.png'; logo.alt = ''; from.append(logo, el('span', '', 'Whisk'));
  card.replaceChildren(from, top, foot); card.className = ''; card.hidden = false;
});
// Outside the card, clicks go through to what is underneath.
let over = false; document.addEventListener('mousemove', (e) => { const on = !!e.target.closest('#card') && id !== null; if (on !== over) { over = on; window.aviso.over(on); } });
document.addEventListener('mouseleave', () => { over = false; window.aviso.over(false); });
