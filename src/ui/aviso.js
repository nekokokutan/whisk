'use strict';
const TXT = {
  t: ['{n} parou de responder', '{n} stopped responding'], s: ['Se fechar agora, o que não foi salvo nele se perde.', 'If you close it now, unsaved work in it is lost.'],
  wait: ['Esperar', 'Wait'], close: ['Fechar', 'Close'], again: ['Fechar e abrir de novo', 'Close and reopen'],
  fT: ['Não consegui fechar o {n}', 'Could not close {n}'], fS: ['O Windows não deixou. Tente pelo Gerenciador de Tarefas.', 'Windows did not allow it. Try Task Manager.'], ok: ['OK', 'OK'],
  hT: ['O SSD está quente demais: {n} °C', 'The SSD is too hot: {n} °C'], hS: ['Pause cópias grandes e jogos um pouco, e veja se as saídas de ar do PC estão livres.', 'Pause large copies and games for a while, and check that nothing blocks the PC air vents.'], mute: ['Não avisar mais', 'Do not tell me again'],
  dTbad: ['Este disco está falhando: {n}', 'This disk is failing: {n}'], dSbad: ['Copie seus arquivos importantes para outro lugar hoje. Ele pode parar a qualquer momento.', 'Copy your important files somewhere else today. It can stop at any moment.'],
  dTcare: ['Este disco precisa de atenção: {n}', 'This disk needs attention: {n}'], dScare: ['Ele mostra sinais de desgaste. Guarde uma cópia dos seus arquivos importantes em outro lugar.', 'It shows signs of wear. Keep a copy of your important files somewhere else.'],
  hTcpu: ['O processador está quente demais: {n} °C', 'The processor is too hot: {n} °C'], hTgpu: ['A placa de vídeo está quente demais: {n} °C', 'The video card is too hot: {n} °C'], hTmem: ['A memória está quente demais: {n} °C', 'The memory is too hot: {n} °C'],
  hS2: ['Pause um pouco o que pesa, como jogos e renders, e veja se as saídas de ar do PC estão livres.', 'Pause heavy work for a while, such as games and renders, and check that nothing blocks the PC air vents.'],
};
const part = (i) => (i.hot === true || i.hot === 'ssd' ? '' : i.hot); // which part is hot: '' = the SSD
const card = document.querySelector('#card'); let id = null;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
window.aviso.on((i) => {
  if (!i) { id = null; card.classList.add('out'); return window.aviso.over(false); }
  id = i.id; const T = (k) => TXT[k][i.lang === 'en' ? 1 : 0].replace('{n}', i.name); document.documentElement.lang = i.lang === 'en' ? 'en' : 'pt-BR';
  const top = el('div', 'top'), ico = el('span', 'ico', i.icon ? '' : i.hot ? '°C' : i.disk ? '!' : (i.name || '?')[0].toUpperCase()), box = el('div'), foot = el('div', 'foot');
  if (i.icon) { const m = new Image(); m.src = i.icon; m.alt = ''; ico.append(m); }
  box.append(el('h1', '', T(i.disk ? 'dT' + i.disk : i.hot ? 'hT' + part(i) : i.failed ? 'fT' : 't')), el('p', '', T(i.disk ? 'dS' + i.disk : i.hot ? (part(i) ? 'hS2' : 'hS') : i.failed ? 'fS' : 's'))); top.append(ico, box);
  for (const [k, cls] of i.hot || i.disk ? [['mute', ''], ['ok', 'main']] : i.failed ? [['ok', 'main']] : [['wait', ''], ['close', 'red'], ...(i.again ? [['again', '']] : [])]) { const b = el('button', cls, T(k)); b.dataset.k = k; b.onclick = () => { if (id === null) return; window.aviso.answer(id, k === 'ok' ? 'wait' : k); id = null; card.classList.add('out'); }; foot.append(b); }
  const from = el('div', 'from'), logo = new Image(); logo.src = '../../build/icon.png'; logo.alt = ''; from.append(logo, el('span', '', 'Whisk'));
  card.replaceChildren(from, top, foot); card.className = ''; card.hidden = false;
});
// Outside the card, clicks go through to what is underneath.
let over = false; document.addEventListener('mousemove', (e) => { const on = !!e.target.closest('#card') && id !== null; if (on !== over) { over = on; window.aviso.over(on); } });
document.addEventListener('mouseleave', () => { over = false; window.aviso.over(false); });
