// "Account" card in Settings and the question about which settings to use.
// In the app's settings page: ${window.contaAjustes ? contaAjustes() : ''}. The app's name comes from the window title.
(() => {
  const APP = document.title;
  const TX = {
    pt: { h: 'Conta', copy: 'Cópia dos ajustes', same: 'Salva na conta', saving: 'Salvando…', later: 'Sem conexão. Tentamos de novo sozinhos.', update: `A cópia é de uma versão mais nova. Atualize o ${APP}.`, wait: 'Escolha qual usar', pick: 'Escolher', again: 'Tentar agora',
      arriveT: 'Trazer seus ajustes?', arriveP: `Sua conta tem os ajustes do ${APP}.`, bring: 'Trazer', chooseT: 'Quais ajustes usar?', chooseP: 'Os deste PC e os da conta estão diferentes. Os que você não escolher são substituídos.', theirs: 'Usar os da conta', mine: 'Usar os deste PC', no: 'Agora não' },
    en: { h: 'Account', copy: 'Settings copy', same: 'Saved to your account', saving: 'Saving…', later: 'No connection. It will try again by itself.', update: `The copy is from a newer version. Update ${APP}.`, wait: 'Choose which one to use', pick: 'Choose', again: 'Try now',
      arriveT: 'Bring your settings?', arriveP: `Your account has your ${APP} settings.`, bring: 'Bring them', chooseT: `Which settings should ${APP} use?`, chooseP: 'This PC and your account have different settings. The ones you don’t choose are replaced.', theirs: 'Use my account’s', mine: 'Use this PC’s', no: 'Not now' },
  };
  let v = null, asked = false, dlg = null; const t = () => TX[v?.lang === 'en' ? 'en' : 'pt'], waiting = () => v.step === 'choose' || v.step === 'arrive';
  window.contaAjustes = () => {
    if (!v || v.step === 'off') return ''; const x = t(), b = waiting() ? ['ask', x.pick] : v.step === 'later' ? ['retry', x.again] : null;
    return `<h2>${x.h}</h2><div class="card"><div class="row"><span class="grow"><span class="t">${x.copy}</span><span class="s">${waiting() ? x.wait : x[v.step]}</span></span>${b ? `<button class="btn" data-conta="${b[0]}">${b[1]}</button>` : ''}</div></div>`;
  };
  function ask() {
    const x = t(), arrive = v.step === 'arrive'; if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'contaAsk'; dlg.setAttribute('aria-labelledby', 'contaAskT'); document.body.append(dlg); }
    const acts = arrive ? [['no', x.no, ''], ['there', x.bring, 'main']] : [['no', x.no, 'left'], ['here', x.mine, ''], ['there', x.theirs, '']];
    dlg.innerHTML = `<div class="sheet"><h3 id="contaAskT">${arrive ? x.arriveT : x.chooseT}</h3><p style="margin-top:6px">${arrive ? x.arriveP : x.chooseP}</p><div class="foot">${acts.map(([k, l, c]) => `<button class="btn ${c}" data-conta="${k}">${l}</button>`).join('')}</div></div>`;
    if (!dlg.open) dlg.showModal();
  }
  document.addEventListener('click', async (e) => {
    const k = e.target.closest?.('[data-conta]')?.dataset.conta; if (!k) return;
    if (k === 'ask') ask(); else if (k === 'retry') draw(await contaCopia.call('retry')); else { dlg.close(); if (k !== 'no') draw(await contaCopia.call('answer', k)); }
  });
  function draw(s) {
    if (!s) return; v = s; if (typeof render === 'function') render();
    if (!waiting()) { asked = false; if (dlg?.open) dlg.close(); } else if (!asked && ![...document.querySelectorAll('dialog')].some((d) => d.open)) { asked = true; ask(); }
  }
  contaCopia.on(draw); contaCopia.call('get').then(draw, () => {});
})();
