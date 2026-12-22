'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
let S = null;        // app state sent by the main process
let page = 'memoria';
let sheet = null;    // open sheet: { kind, ... }
let emptying = false;
let cleaning = false; // cleaning now
let scanR = null;    // result of the last cleanup check

// Spring animation: computes the curve and hands it to CSS.
(() => {
  const k = 420, c = 34, w0 = Math.sqrt(k), z = c / (2 * w0), wd = w0 * Math.sqrt(1 - z * z), T = 0.36, pts = [];
  for (let i = 0; i <= 40; i++) { const t = (i / 40) * T; pts.push((1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t))).toFixed(4)); }
  pts[40] = 1;
  document.documentElement.style.setProperty('--spring', `linear(${pts.join()})`);
  document.documentElement.style.setProperty('--t', T + 's');
})();

// ---------------------------------------------------------------- texts
const TXT = {
  min: ['Minimizar', 'Minimize'], max: ['Maximizar', 'Maximize'], rest: ['Restaurar', 'Restore'], fecharJ: ['Fechar', 'Close'],
  bandejaT: ['Fechar não desliga', 'Closing does not quit'], bandejaP: ['O Whisk continua ligado perto do relógio. Para sair de vez, use o ícone da bandeja ou Ajustes.', 'Whisk keeps running next to the clock. To quit for good, use the tray icon or Settings.'], entendi: ['Entendi', 'Got it'],
  sair: ['Sair do Whisk', 'Quit Whisk'], sairS: ['Fecha de vez. Nada mais roda sozinho.', 'Closes for good. Nothing else runs by itself.'], sairB: ['Sair', 'Quit'],
  fb: ['Enviar feedback', 'Send feedback'], fbP: ['Contar o que achei', 'Tell us what you think'],
  por: ['Criado por nekokokutan', 'Created by nekokokutan'], gratis: ['Grátis', 'Free'], autoUp: ['Atualizar sozinho', 'Update by itself'], autoUpS: ['Baixa e instala quando o PC está parado.', 'Downloads and installs while the PC is idle.'], atualizarPara: ['Atualizar para', 'Update to'],
  baixandoT: ['Baixando a versão', 'Downloading version'], podeUsar: ['Pode continuar usando. O Whisk reabre sozinho quando terminar.', 'You can keep using it. Whisk reopens by itself when done.'], esconder: ['Esconder', 'Hide'], baixandoPill: ['Baixando', 'Downloading'],
  tentar: ['Tentar de novo', 'Try again'], atualizadoPara: ['Atualizado para a', 'Updated to'],
  memoria: ['Memória', 'Memory'], limpeza: ['Limpeza', 'Cleanup'], inicio: ['Início', 'Home'], disco: ['Disco do Windows', 'Windows disk'], verLimpeza: ['Ver o que dá para limpar', 'See what can be cleaned'], fechar: ['Fechar junto', 'Close along'], ajustes: ['Ajustes', 'Settings'],
  emUso: ['em uso', 'in use'], de: ['de', 'of'], liberar: ['Liberar memória', 'Free memory'], liberando: ['Liberando…', 'Freeing…'],
  liberou: ['Liberou', 'Freed'], poucoT: ['Quase nada para liberar', 'Almost nothing to free'], poucoP: ['Isso é normal quando a memória não está cheia.', 'That is normal when memory is not full.'],
  ultima: ['Última vez', 'Last time'], agora: ['agora há pouco', 'just now'], haMin: ['min atrás', 'min ago'], haH: ['h atrás', 'h ago'], sozinho: ['sozinho', 'automatic'],
  pediu: ['Pediu para fechar', 'Asked to close'], tambem: ['Também vai pedir para fechar', 'Will also ask to close'],
  quem: ['Quem mais usa agora', 'Using the most memory now'], processos: ['processos', 'processes'], processo: ['processo', 'process'],
  honesto: ['Use antes de abrir algo pesado com a memória quase cheia. O programa em que você estava não é tocado, e nenhum é encerrado à força.', 'Use it before opening something heavy with memory almost full. The program you were in is not touched, and none is ever force-closed.'],
  temp: ['Arquivos temporários', 'Temporary files'], tempS: ['parados há mais de um dia', 'untouched for more than a day'], arquivos: ['arquivos', 'files'], limpar: ['Limpar', 'Clean'], leErro: ['Não consegui ler agora.', 'Could not read it now.'], esvaziando: ['Esvaziando…', 'Emptying…'], limparT: ['Apagar os temporários?', 'Delete the temporary files?'], limparP: ['São apagados de vez, sem passar pela lixeira.', 'They are deleted for good, without going to the recycle bin.'], recusada: ['Há uma versão nova, mas ela não passou na conferência de segurança. Nada foi baixado.', 'There is a new version, but it failed the security check. Nothing was downloaded.'], naoGravou: ['Não consegui gravar seus ajustes. Confira o espaço no disco.', 'Could not save your settings. Check your disk space.'], curto: ['Não deixa o PC mais rápido sozinho: ajuda quando a memória está quase cheia.', 'It does not make the PC faster by itself: it helps when memory is almost full.'], secoes: ['Seções', 'Sections'],
  nadaTemp: ['Nada para limpar', 'Nothing to clean'],
  lixeira: ['Lixeira', 'Recycle bin'], itens: ['itens', 'items'], vazia: ['Vazia', 'Empty'], esvaziar: ['Esvaziar', 'Empty'],
  esvaziarT: ['Esvaziar a lixeira?', 'Empty the recycle bin?'], esvaziarP: ['Tudo que está na lixeira é apagado de vez. Não dá para desfazer.', 'Everything in the bin is deleted for good. This cannot be undone.'],
  limpezaN: ['Só entra a pasta de temporários do seu usuário. O que está em uso, é recente ou parece trabalho seu (documento, projeto) fica onde está.', 'Only your user temporary folder is included. Anything in use, recent or that looks like your work (documents, projects) stays where it is.'],
  conferindo: ['Conferindo…', 'Checking…'], limpando: ['Limpando…', 'Cleaning…'], limpouT: ['Limpou', 'Cleaned'], ficaram: ['em uso ficaram', 'in use were kept'], lixeiraOk: ['Lixeira esvaziada.', 'Recycle bin emptied.'],
  fecharSw: ['Fechar estes programas ao liberar memória', 'Close these programs when freeing memory'], fecharS: ['É como clicar no X de cada um: a maioria dos programas pergunta se há algo sem salvar. O programa em que você estava não é fechado.', 'Same as clicking the X on each one: most programs ask if something is unsaved. The program you were in is not closed.'],
  programas: ['Programas', 'Programs'], adicionar: ['Adicionar programa', 'Add program'], tirar: ['Tirar', 'Remove'],
  fecharVazioT: ['Nenhum programa na lista', 'No program on the list'], fecharVazioP: ['Escolha os que você quer fechar junto, como um chat que ocupa muita memória. Vem desligado.', 'Pick the ones you want closed along, such as a chat app that eats memory. Off by default.'],
  abertos: ['Abertos agora', 'Open now'], nenhumAberto: ['Nenhum programa novo aberto agora.', 'No new program open right now.'], procurar: ['Procurar no computador…', 'Browse this computer…'], cancelar: ['Cancelar', 'Cancel'],
  geral: ['Geral', 'General'], auto: ['Liberar sozinho quando a memória encher', 'Free automatically when memory fills up'], autoS: ['No máximo a cada 10 minutos e nunca com jogo ou vídeo em tela cheia. Não fecha programas.', 'At most every 10 minutes and never with a game or video in full screen. Does not close programs.'],
  jogo: ['Modo jogo', 'Game mode'], jogoS: ['Quando um jogo abre, libera a memória uma vez e não mexe em mais nada até ele fechar.', 'When a game opens, frees memory once and touches nothing else until it closes.'], jogoS2: ['Quando um jogo abre, libera a memória e fecha os programas de Fechar junto.', 'When a game opens, frees memory and closes the Close along programs.'], jogoOn: ['Modo jogo ligado', 'Game mode on'], noJogo: ['ao abrir', 'when opening'],
  autoAt: ['Considerar cheia a partir de', 'Consider it full from'],
  iniciar: ['Abrir junto com o Windows', 'Open with Windows'], iniciarS: ['Começa escondido, perto do relógio.', 'Starts hidden, next to the clock.'], iniciarDev: ['Vale só no Whisk instalado.', 'Only works in the installed Whisk.'],
  idioma: ['Idioma', 'Language'], outrosApps: ['Conheça nossos outros apps', 'Our other apps'], sobre: ['Sobre', 'About'], procurarAt: ['Procurar atualização', 'Check for updates'], emDia: ['Você já está na versão mais nova.', 'You already have the latest version.'],
  ok: ['OK', 'Done'], atualizou: ['Atualizado. Veja o que chegou.', 'Updated. See what is new.'],
  resumo: ['Resumo', 'Summary'], vezS: ['limpeza', 'cleanup'], vezes: ['limpezas', 'cleanups'], pesou: ['O que mais tinha memória parada foi', 'Most idle memory came from'], agoraC: ['agora', 'now'], total: ['Total', 'Total'], hoje: ['Liberado hoje', 'Freed today'], semanaT: ['nesta semana', 'this week'], usoT: ['Memória nas últimas horas', 'Memory in the last hours'], marca: ['Limpeza', 'Cleanup'], juntando: ['O gráfico começa a aparecer em alguns minutos.', 'The graph will appear in a few minutes.'],
  normal: ['Normal', 'Normal'], forte: ['Agressivo', 'Aggressive'], modo: ['Modo de limpeza', 'Cleaning mode'], forteT: ['Ligar o modo agressivo?', 'Turn on aggressive mode?'], forteP: ['Ele libera bem mais e continua liberando sozinho enquanto estiver ligado. Os programas que você não está usando podem demorar um instante para voltar. Jogos, gravações, vídeos sendo exportados e o programa em uso não são tocados.', 'It frees much more and keeps freeing by itself while on. Programs you are not using may take a moment to come back. Games, recordings, videos being exported and the program in use are not touched.'], ligar: ['Ligar', 'Turn on'], forteOn: ['Continua liberando sozinho', 'Keeps freeing by itself'],
  ficaram1: ['continuam livres', 'still free'], vendo: ['Conferindo quanto continua livre…', 'Checking how much stays free…'], outrosP: ['Outros programas já pegaram espaço de novo.', 'Other programs already took space again.'], forteAt: ['Agressivo ligado', 'Aggressive on'], autoOn: ['Limpa sozinho a partir de', 'Cleans by itself from'], esperaU: ['limpando a cada minuto', 'cleaning every minute'], travado: ['Travado', 'Not responding'], fechado: ['Fechado', 'Closed'], naoToca: ['Whisk não mexe nele', 'Whisk leaves it alone'], jogoG: ['Jogo ou gravação: fica de fora da limpeza', 'Game or recording: left out of the cleaning'], soDele: ['Só deste programa', 'This program only'], trancar: ['Nunca tocar neste programa', 'Never touch this program'], soltar: ['Voltar a limpar este programa', 'Clean this program again'], espacoT: ['O que mais ocupa espaço', 'What takes the most space'], espacoS: ['Abre a tela de armazenamento do Windows, que mostra por categoria.', 'Opens the Windows storage page, which shows it by category.'], abrir: ['Abrir', 'Open'], liberarB: ['Liberar', 'Free'], fecharB: ['Fechar', 'Close'], pediuF: ['Pedi para fechar', 'Asked to close'], semJanela: ['Ele não tem janela aberta para fechar.', 'It has no open window to close.'], nadaP: ['Não havia memória parada nele.', 'It had no idle memory.'],
  limpezaG: ['Limpeza da memória', 'Memory cleaning'], nunca: ['Nunca tocar', 'Never touch'], nuncaS: ['Programas que o Whisk nunca limpa.', 'Programs Whisk never cleans.'], nuncaV: ['Nenhum programa na lista. Jogos, gravação, live e render já ficam de fora sozinhos.', 'No program on the list. Games, recording, live streaming and rendering are already left out.'], escolher: ['Escolher', 'Choose'], pronto: ['Pronto', 'Done'],
  trav: ['Avisar quando um programa travar', 'Tell me when a program freezes'], travS: ['Pergunta se você quer fechar, esperar ou abrir de novo.', 'Asks whether to close it, wait or open it again.'],
  semana: ['Semana', 'Week'], mes: ['Mês', 'Month'], ano: ['Ano', 'Year'], anterior: ['Anterior', 'Previous'], proximo: ['Próximo', 'Next'], daMem: ['Liberado na memória', 'Freed from memory'], doDisco: ['Limpo do disco', 'Cleaned from disk'], mais: ['Hora que mais limpou', 'Busiest hour'], menos: ['Hora que menos limpou', 'Least cleaned hour'], porHora: ['Por horário', 'By hour'], porProg: ['Por programa', 'By program'], maisAs: ['mais às', 'most at'], tudo: ['Ver todos', 'Show all'], outros: ['Outros', 'Others'],
  semNum: ['Nada liberado neste período', 'Nothing freed in this period'], semNumP: ['Libere a memória uma vez. O número aparece aqui cerca de 1 minuto depois, já sem o que os programas pegaram de volta.', 'Free the memory once. The number shows here about 1 minute later, without what programs took back.'], somaN: ['É a soma de cada limpeza, sem o que voltou em 1 minuto. Fica só neste PC, desde', 'The sum of every cleanup, without what came back within 1 minute. Kept only on this PC, since'], velho: ['Este período já foi resumido: os horários por programa não ficam guardados.', 'This period was already condensed: hours by program are not kept.'],
  novaT: ['Versão nova do Whisk', 'New Whisk version'], atualizar: ['Atualizar agora', 'Update now'], depois: ['Depois', 'Later'], pular: ['Pular esta versão', 'Skip this version'], mudou: ['O que mudou', 'What changed'],
};
// Tooltips: the practical effect of each option.
const TIPS = {
  memoria: ['Quanto da memória do PC está ocupada agora pelo que está aberto. Não é o espaço do disco.', 'How much of the PC memory is taken right now by what is open. It is not disk space.'],
  liberar: ['Pede ao Windows de volta a memória parada dos programas. Eles continuam abertos e podem demorar um instante na volta. Ajuda com a memória quase cheia.', 'Asks Windows to take back idle memory from programs. They stay open and may take a moment on return. Helps when memory is almost full.'],
  disco: ['Espaço já ocupado no disco onde o Windows está instalado. Quando ele enche, o PC fica lento e as atualizações falham.', 'Space already taken on the disk where Windows is installed. When it fills up, the PC slows down and updates fail.'],
  verLimpeza: ['Só abre a guia Limpeza. Nada é apagado aqui.', 'Only opens the Cleanup tab. Nothing is deleted here.'],
  quem: ['Soma tudo que cada programa abriu. Um navegador, por exemplo, abre um processo para quase toda aba.', 'Adds up everything each program opened. A browser, for example, opens a process for almost every tab.'],
  temp: ['Apaga de vez as sobras que programas deixaram na pasta temporária, só as paradas há mais de um dia. Documentos, projetos e o que está em uso ficam.', 'Permanently deletes leftovers programs put in the temporary folder, only those untouched for over a day. Documents, projects and anything in use stay.'],
  lixeira: ['Apaga de vez tudo que está na lixeira, de todos os discos. Depois não dá para restaurar.', 'Permanently deletes everything in the bin, from every disk. It cannot be restored later.'],
  fechar: ['Vale quando você manda liberar memória e no modo jogo. A liberação automática nunca fecha programas.', 'Applies when you choose to free memory and in game mode. The automatic mode never closes programs.'],
  auto: ['Faz sozinho o mesmo que o botão da tela Início, sem fechar nada, quando a memória passa do limite.', 'Does by itself the same as the button on the Home screen, without closing anything, when memory passes the limit.'],
  jogo: ['Reconhece jogos da Steam, Epic, Riot, Xbox e outras lojas, e os que o Windows já conhece. O jogo não é tocado. O Whisk precisa estar aberto, pode ser só na bandeja.', 'Knows games from Steam, Epic, Riot, Xbox and other stores, plus the ones Windows knows. The game is not touched. Whisk must be open, the tray is enough.'],
  autoAt: ['Quanto da memória precisa estar ocupada para ele agir. Com 90%, age menos vezes.', 'How much memory must be taken before it acts. At 90%, it acts less often.'],
  iniciar: ['Fica no ícone perto do relógio, pronto para usar. Só libera sozinho se a opção de cima estiver ligada.', 'Stays in the icon next to the clock, ready to use. It only frees by itself if the option above is on.'],
  autoUp: ['Espera dois minutos sem mouse nem teclado, e nunca no meio de um jogo, vídeo em tela cheia ou limpeza. Desligado, ele só avisa.', 'Waits for two minutes without mouse or keyboard, and never during a full screen game, video or a cleanup. When off, it only tells you.'],
  modo: ['Normal pega só o que está parado. Agressivo pega bem mais e segue limpando a cada minuto.', 'Normal takes only what is idle. Aggressive takes much more and keeps cleaning every minute.'],
  liberarB: ['Pede de volta a memória só deste programa. Ele continua aberto e pode demorar um instante na próxima ação.', 'Takes back memory from this program only. It stays open and may take a moment on the next action.'],
  fecharB: ['O mesmo que clicar no X dele. Se houver algo sem salvar, a maioria dos programas pergunta antes.', 'Same as clicking its X. If something is unsaved, most programs ask first.'],
  nunca: ['Nem o botão, nem o modo agressivo, nem o modo jogo tocam nesses programas.', 'Neither the button, nor aggressive mode, nor game mode touches these programs.'],
  trav: ['Só avisa depois de um tempo parado e espera mais se o programa estiver trabalhando, como num render. Nada fecha sem o seu clique.', 'Only tells after some time frozen, and waits longer if the program is working, such as rendering. Nothing closes without your click.'],
  verProg: ['Mostra só este programa nas barras de cima e por horário.', 'Shows only this program in the bars above and by hour.'],
  trancar: ['Nunca tocar: nem o botão, nem o modo agressivo, nem Fechar junto mexem neste programa. Clique de novo para tirar.', 'Never touch: the button, aggressive mode and Close along all leave this program alone. Click again to undo.'],
  hoje: ['Soma das limpezas de hoje, só com o que continuou livre depois de 1 minuto.', 'Sum of today\'s cleanups, only what was still free after 1 minute.'],
  pular: ['Não avisa mais sobre esta versão. A próxima aparece normalmente.', 'No more notices about this version. The next one shows up as usual.'],
};
// In the narrow sidebar the tooltip is the tab name; in the wide one the name is already visible.
window.tipText = (k, el) => (k === 'outro' ? el.dataset.text : k === 'nav' ? (el.querySelector('span').offsetWidth ? '' : el.getAttribute('aria-label')) : TIPS[k] ? TIPS[k][en() ? 1 : 0] : '');
const en = () => S && S.config.lang === 'en';
const T = (k) => (TXT[k] ? TXT[k][en() ? 1 : 0] : k);

async function call(name, args) {
  const r = await window.app.call(name, args);
  if (!r.ok) throw Object.assign(new Error(r.error), { kind: r.kind });
  return r.data;
}
let toastGone, toastTimer;
function toast(t) {
  const e = $('#toast');
  if (e.matches(':popover-open')) e.hidePopover();
  e.showPopover(); e.textContent = t; e.getBoundingClientRect(); e.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.remove('on'), 2800);
  clearTimeout(toastGone); toastGone = setTimeout(() => e.hidePopover(), 3400);
}

// ---------------------------------------------------------------- rendering
const I = (d) => `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const W = (d) => `<svg viewBox="0 0 12 12" aria-hidden="true">${d}</svg>`;
const WIN = { min: W('<path d="M1.5 6h9"/>'), max: W('<rect x="2" y="2" width="8" height="8" rx="1.8"/>'), rest: W('<rect x="1.5" y="3.5" width="7" height="7" rx="1.6"/><path d="M4 1.5h5a1.5 1.5 0 0 1 1.5 1.5v5"/>'), x: W('<path d="M2 2l8 8M10 2l-8 8"/>') };
const LOGO = '../../build/icon.png';
const ICONS = {
  inicio: I('<path d="M3 8.200 9 3.200l6 5v6.300H11v-4H7v4H3z"/>'),
  memoria: I('<rect x="3" y="5" width="12" height="8" rx="1.600"/><path d="M6 5V3M9 5V3M12 5V3M6 15v-2M9 15v-2M12 15v-2"/>'),
  limpeza: I('<path d="M3.500 5.500h11M7 5.500V3.800h4v1.700M5 5.500l.700 9h6.600l.700-9"/>'),
  resumo: I('<path d="M3 15.500h12M4.500 12.500v-3M9 12.500v-9M13.500 12.500v-6"/>'),
  fechar: I('<rect x="2.500" y="3.500" width="13" height="11" rx="2"/><path d="m7 7 4 4M11 7l-4 4"/>'),
  ajustes: I('<path d="M2.500 5.500h6M12.500 5.500h3M2.500 12.500h3M9.500 12.500h6"/><circle cx="10.500" cy="5.500" r="2"/><circle cx="7.500" cy="12.500" r="2"/>'),
};
const num = (n, d) => n.toLocaleString(en() ? 'en-US' : 'pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const size = (b) => (b >= 1000 * 1048576 ? `${num(b / 1073741824, 1)} GB` : b >= 1048576 ? `${num(b / 1048576, 0)} MB` : b > 0 ? `${num(Math.max(1, b / 1024), 0)} KB` : '0 MB');
const ago = (at) => { const m = Math.floor((Date.now() - at) / 60000); return m < 1 ? T('agora') : m < 60 ? `${m} ${T('haMin')}` : `${Math.floor(m / 60)} ${T('haH')}`; };
const sw = (on, act, data, label, dis) => `<button type="button" class="switch" role="switch" aria-checked="${!!on}" data-act="${act}" ${data} aria-label="${esc(label)}" ${dis ? 'disabled' : ''}></button>`;
const ico = (a) => `<span class="ico" data-path="${esc(a.path || '')}">${a.icon ? `<img src="${esc(a.icon)}" alt="">` : esc((a.name || '?')[0].toUpperCase())}</span>`;
const PAGES = ['memoria', 'resumo', 'limpeza', 'fechar', 'ajustes'];
const name = (k) => (k === 'memoria' ? 'inicio' : k);
const two = (n) => String(n).padStart(2, '0'), hour = (h) => (en() ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : `${h}h`), kb = (n) => size(n * 1024);
const dateOf = (k) => { const [y, m = 1, d = 1] = k.split('-').map(Number); return new Date(y, m - 1, d); }, dt = (k, o) => dateOf(k).toLocaleDateString(en() ? 'en-US' : 'pt-BR', o);
const seg = (list, on, act, label, tip) => `<div class="seg" role="group" aria-label="${label}" ${tip ? `data-tip="${tip}"` : ''}>${list.map(([k, t]) => `<button class="${k === on ? 'on' : ''}" aria-pressed="${k === on}" data-act="${act}" data-key="${k}">${t}</button>`).join('')}</div>`;
// Memory in the last hours: one line, with a dot at each cleanup.
function graph() {
  const g = S.graph, w = g.to - g.from, x = (m) => ((m - g.from) / w) * 100, y = (p) => 100 - p, runs = []; let last = -99;
  for (const p of g.mem) { if (p[0] - last > 5) runs.push([]); runs[runs.length - 1].push(p); last = p[0]; }
  const near = (m) => g.mem.reduce((b, p) => (!b || Math.abs(p[0] - m) < Math.abs(b[0] - m) ? p : b), null), pt = (p) => `${x(p[0]).toFixed(2)} ${y(p[1])}`;
  const marks = [3, 2, 1, 0].map((i) => `<small>${i ? clockOf(g.to - (w / 3) * i) : T('agoraC')}</small>`).join('');
  const body = g.mem.length < 3 ? `<p class="none">${T('juntando')}</p>` : `<div class="plot" id="plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${runs.map((r) => `<path class="fillp" d="M${x(r[0][0]).toFixed(2)} 100L${r.map(pt).join('L')}L${x(r[r.length - 1][0]).toFixed(2)} 100z"/><path class="linep" d="M${r.map(pt).join('L')}"/>`).join('')}</svg>${g.marks.map(([m]) => { const n = near(m); return n ? `<i class="mk" style="left:${x(m).toFixed(2)}%;top:${y(n[1])}%"></i>` : ''; }).join('')}<u hidden></u><div class="tip" hidden></div></div>
    <div class="axis">${marks}</div>`;
  return `<div class="card use"><div class="usehead"><span data-tip="hoje"><small>${T('hoje')}</small><b id="hoje">${size(S.today)}</b></span><span class="s">${size(S.week)} ${T('semanaT')}</span><span class="sp"></span>${g.marks.length && g.mem.length >= 3 ? `<span class="key"><i></i>${T('marca')}</span>` : ''}</div>${body}</div>`;
}
const clockOf = (m) => new Date(m * 60e3).toLocaleTimeString(en() ? 'en-US' : 'pt-BR', { hour: 'numeric', minute: '2-digit' });
document.addEventListener('pointermove', (e) => {
  const p = $('#plot'); if (!p) return; const t = $('.tip', p), l = $('u', p), on = e.target.closest('#plot'); t.hidden = l.hidden = !on; if (!on) return;
  const g = S.graph, b = p.getBoundingClientRect(), m = g.from + ((e.clientX - b.left) / b.width) * (g.to - g.from), n = g.mem.reduce((a, q) => (Math.abs(q[0] - m) < Math.abs(a[0] - m) ? q : a), g.mem[0]), k = g.marks.filter((q) => Math.abs(q[0] - n[0]) <= 3).reduce((s, q) => s + q[1], 0), x = ((n[0] - g.from) / (g.to - g.from)) * b.width;
  t.innerHTML = `<b>${clockOf(n[0])}</b><span>${T('emUso')}</span><em>${n[1]}%</em>${k ? `<span>${T('liberou')}</span><em>${kb(k)}</em>` : ''}`; l.style.left = x + 'px'; t.style.left = (x + 12 + t.offsetWidth > b.width ? x - 12 - t.offsetWidth : x + 12) + 'px';
});

// ---------------------------------------------------------------- summary
let per = { kind: 'week', at: '' }, R = null, only = ''; // only: program picked in the list
async function loadSum() { const q = per, r = await call('summary', q); if (q !== per) return; R = r; if (r.now && per.at) per = { kind: per.kind, at: '' }; if (only && !r.apps.some((a) => a.id === only)) only = ''; }
const drawSum = async () => { await loadSum(); if (page === 'resumo') render(); };
function title(r) { if (r.kind === 'year') return r.from.slice(0, 4); if (r.kind === 'month') return dt(r.from, { month: 'long', year: 'numeric' }); const o = { day: 'numeric', month: 'short' }; return `${dt(r.from, o)} – ${dt(r.to, o)}`; }
// Bars of one color. by: programs behind each bar, for the tooltip.
function bars(list, { cls = '', cap }) {
  const max = Math.max(1, ...list.map((b) => b.kb)), H = 96;
  return `<div class="chart ${cls}"><div class="cols">${list.map((b, i) => `<div class="col ${b.now ? 'now' : ''}" ${b.future ? '' : `data-bar="${i}" role="img" aria-label="${esc(`${b.name}: ${kb(b.kb)}`)}"`}><div class="bar">${cap && b.kb ? `<b>${kb(b.kb)}</b>` : ''}${b.kb ? `<i style="height:${Math.max(2, Math.round((b.kb / max) * H))}px"></i>` : ''}</div><small>${b.foot}</small></div>`).join('')}</div><div class="tip" hidden></div></div>`;
}
const nameOf = (id) => (R.apps.find((a) => a.id === id) || { name: id }).name;
function dayBars() { return R.bars.map((b, i) => ({ ...b, kb: only ? b.by[only] || 0 : b.kb, name: dt(b.date, R.kind === 'year' ? { month: 'long', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long' }), foot: R.kind === 'week' ? dt(b.date, { weekday: 'short' }).replace('.', '') : R.kind === 'month' ? (i === 0 || (i + 1) % 5 === 0 ? i + 1 : '') : dt(b.date, { month: 'short' }).replace('.', '') })); }
function hourBars() { return R.hours.map((b, h) => ({ ...b, kb: only ? b.by[only] || 0 : b.kb, name: hour(h), foot: h % 6 === 0 ? hour(h) : '' })); }
document.addEventListener('pointerover', (e) => {
  for (const c of document.querySelectorAll('.chart')) { const t = $('.tip', c), k = e.target.closest('.col[data-bar]'), on = k && c.contains(k); t.hidden = !on; if (!on) continue;
    const b = (c.classList.contains('hours') ? hourBars() : dayBars())[+k.dataset.bar], l = Object.entries(b.by).filter(([id]) => !only || id === only).sort((x, y) => y[1] - x[1]), more = l.slice(5).reduce((s, x) => s + x[1], 0);
    t.innerHTML = `<b>${esc(b.name)}</b>${l.slice(0, 5).map(([id, n]) => `<span><u class="one">${esc(nameOf(id))}</u></span><em>${kb(n)}</em>`).join('')}${more ? `<span>${T('outros')}</span><em>${kb(more)}</em>` : ''}${l.length === 1 ? '' : `<span>${T('total')}</span><em>${kb(b.kb)}</em>`}`;
    const box = c.getBoundingClientRect(), r = k.getBoundingClientRect(), x = r.left - box.left; t.style.left = (x + r.width + 6 + t.offsetWidth <= box.width ? x + r.width + 6 : Math.max(0, x - t.offsetWidth - 6)) + 'px'; }
});
const level = (p) => (p >= 90 ? 'hot' : p >= 75 ? 'warm' : '');

const WINDOWS = /\\(explorer|dwm|sihost|ctfmon|textinputhost|shellexperiencehost|startmenuexperiencehost|searchhost|applicationframehost|lockapp|taskmgr|whisk|electron|svchost|runtimebroker|vmmem[^\\]*)(\.exe)?$/i; // no buttons for what belongs to Windows
const LOCK = I('<rect x="4" y="8" width="10" height="7" rx="2"/><path d="M6 8V6a3 3 0 0 1 6 0v2"/>'), UNLOCK = I('<rect x="4" y="8" width="10" height="7" rx="2"/><path d="M6 8V5.500a3 3 0 0 1 5.800-1"/>');
const work = new Map(), low = (p) => String(p || '').toLowerCase(); // path -> what the last click on that line did
function topRow(a) {
  const k = low(a.path), kept = a.kept, hung = S.stuck.some((x) => low(x) === k), w = work.get(k), data = `data-path="${esc(a.path)}" data-name="${esc(a.name)}"`;
  const sub = a.closed ? T('fechado') : hung ? T('travado') : kept ? T('naoToca') : a.guarded ? T('jogoG') : w ? w : a.count > 1 ? `${a.count} ${T('processos')}` : '';
  const acts = a.closed || WINDOWS.test(a.path) ? '' : `${kept ? '' : `<button class="btn" ${a.guarded ? 'hidden' : ''} data-act="freeApp" ${data} data-tip="liberarB" ${S.busy || S.busyOne ? 'disabled' : ''}>${S.busyOne === a.path ? T('liberando') : T('liberarB')}</button><button class="btn" data-act="closeApp" ${data} data-tip="fecharB">${T('fecharB')}</button>`}<button class="wb lock ${kept ? 'on' : ''}" data-act="lock" ${data} data-tip="trancar" aria-pressed="${kept}" aria-label="${esc(`${T(kept ? 'soltar' : 'trancar')}: ${a.name}`)}">${kept ? LOCK : UNLOCK}</button>`;
  return `<div class="row top ${a.closed ? 'gone' : ''}">${ico(a)}<span class="grow"><span class="t one">${esc(a.name)}</span>${sub ? `<span class="s one ${hung ? 'bad' : ''}">${esc(sub)}</span>` : ''}</span><span class="clock">${a.closed ? '' : size(a.bytes)}</span><span class="acts">${acts}</span></div>`;
}
// With the mouse over the list, no line moves: numbers change in place and a program that closed keeps its line.
function still(next, prev) {
  const box = $('#top'); if (!prev || !box || !box.matches(':hover')) return next;
  const by = new Map(next.map((a) => [low(a.path), a])); return prev.map((a) => by.get(low(a.path)) || { ...a, closed: true });
}
const pages = {
  memoria() {
    const u = S.usage, c = S.config, l = S.last, will = c.closeOn && S.closeList.length;
    const got = l && l.freed >= 50 * 1048576, fresh = l && l.kept === -1 && Date.now() - l.at < 90e3, extra = l ? `${l.auto ? ` (${T('sozinho')})` : l.game ? ` ${T('noJogo')} ${l.game}` : ''}` : '';
    const last = l ? `<b>${esc(`${got ? `${T('liberou')} ${size(l.freed)}` : T('poucoT')}${extra}`)}</b><span>${esc([got && fresh ? T('vendo') : got && l.kept >= 0 ? `${size(l.kept)} ${T('ficaram1')}` : '', fresh ? '' : ago(l.at), l.closed && l.closed.length ? `${T('pediu')}: ${l.closed.join(', ')}` : ''].filter(Boolean).join(' · '))}</span>${got && l.kept > 200 * 1048576 && l.now > l.before ? `<span>${T('outrosP')}</span>` : ''}` : '';
    const on = [c.strong ? `${T('forteAt')}, ${S.beat ? `${T('liberou').toLowerCase()} ${size(S.beat.freed)} · ${ago(S.beat.at)}` : T('esperaU')}` : '', c.auto && !c.strong ? `${T('autoOn')} ${c.autoAt}%` : ''].filter(Boolean)[0];
    const k = S.disk, lc = S.lastClean;
    return `<div class="duo">
        <section class="hero"><h2>${T('memoria')}</h2><span class="clock" id="pct" data-tip="memoria">${u.pct}%</span><div class="meter ${level(u.pct)}" id="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${u.pct}" aria-label="${T('memoria')}"><i style="width:${u.pct}%"></i></div>
          <p id="usage">${size(u.used)} ${T('de')} ${size(u.total)} ${T('emUso')}</p>
          <div class="foot2"><button class="btn main big" data-act="free" data-tip="liberar" ${S.busy ? 'disabled' : ''}>${S.busy ? T('liberando') : T('liberar')}</button>${seg([['normal', T('normal')], ['strong', T('forte')]], c.strong ? 'strong' : 'normal', 'mode', T('modo'), 'modo')}<p class="s" id="last">${last}</p>${on ? `<p class="s" id="on"><i class="dot on"></i>${esc(on)}</p>` : ''}${S.game ? `<p class="s" id="game">${T('jogoOn')}: ${esc(S.game)}</p>` : ''}${will ? `<p class="s" id="will">${T('tambem')}: ${esc(S.closeList.map((a) => a.name).join(', '))}</p>` : ''}</div></section>
        <section class="hero"><h2>${T('disco')}${k ? ` ${esc(k.name)}` : ''}</h2>${k ? `<span class="clock" id="dpct" data-tip="disco">${k.pct}%</span><div class="meter ${k.pct >= 95 ? 'hot' : k.pct >= 90 ? 'warm' : ''}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${k.pct}" aria-label="${T('disco')}"><i style="width:${k.pct}%"></i></div>
          <p id="dusage">${size(k.used)} ${T('de')} ${size(k.total)} ${T('emUso')}</p>` : `<p>${T('leErro')}</p>`}
          <div class="foot2"><button class="btn big" data-act="go" data-page="limpeza" data-tip="verLimpeza">${T('verLimpeza')}</button>${lc ? `<p class="s" id="lastC">${T('ultima')}: ${T('limpouT').toLowerCase()} ${size(lc.bytes)} · ${ago(lc.at)}</p>` : ''}</div></section></div>
      ${graph()}
      <h2 data-tip="quem">${T('quem')}</h2><div class="card" id="top">${S.top.map(topRow).join('')}</div>
      <p class="note">${T('honesto')}</p>`;
  },
  resumo() {
    if (!R) return '';
    const r = R, l = r.apps, i = l.findIndex((a) => a.id === only), pick = i >= 0 ? l[i] : null, nav = (k, at, d) => `<button class="wb nav" data-act="sumGo" data-at="${at}" aria-label="${T(k)}" ${at ? '' : 'disabled'}>${I(d)}</button>`;
    const head = `<div class="sumbar">${seg([['week', T('semana')], ['month', T('mes')], ['year', T('ano')]], r.kind, 'sumKind', T('resumo'))}<span class="sp"></span>${nav('anterior', r.prev, '<path d="m11 4-5 5 5 5"/>')}<b>${esc(title(r))}</b>${nav('proximo', r.next, '<path d="m7 4 5 5-5 5"/>')}</div>`;
    if (!r.kb && !r.disk) return `${head}<div class="empty small"><img src="${LOGO}" alt=""><div><b>${T('semNum')}</b><p>${T('semNumP')}</p></div></div>`;
    const st = (k, v) => `<span><small>${T(k)}</small><b>${v}</b></span>`;
    return `${head}<div class="card"><div class="stats">${pick ? `${st('soDele', esc(pick.name))}${st('daMem', kb(pick.kb))}${pick.best >= 0 ? st('mais', hour(pick.best)) : ''}` : `${st('daMem', kb(r.kb))}${st('doDisco', kb(r.disk))}${st('mais', r.most >= 0 ? hour(r.most) : '–')}${r.least >= 0 ? st('menos', hour(r.least)) : ''}`}</div>${pick ? `<button class="link" data-act="sumApp" data-id="">${T('tudo')}</button>` : r.kb ? `<p class="s">${r.n ? `${num(r.n, 0)} ${T(r.n === 1 ? 'vezS' : 'vezes')}. ` : ''}${T('pesou')} ${esc(l[0].name)}.</p>` : ''}${bars(dayBars(), { cls: r.kind, cap: r.kind !== 'month' })}</div>
      ${r.kb ? `<div class="h2row"><h2>${T('porHora')}${pick ? `: ${esc(pick.name)}` : ''}</h2>${pick ? `<button class="link" data-act="sumApp" data-id="">${T('tudo')}</button>` : ''}</div><div class="card">${pick && pick.best === undefined ? `<p class="none">${T('velho')}</p>` : bars(hourBars(), { cls: 'hours' })}</div>
      <h2>${T('porProg')}</h2><div class="card">${l.slice(0, 12).map((a) => `<button class="row top pickp ${a.id === only ? 'on' : ''}" data-tip="verProg" data-act="sumApp" data-id="${esc(a.id)}" aria-pressed="${a.id === only}">${ico(a)}<span class="grow"><span class="t one">${esc(a.name)}</span>${a.best === undefined ? '' : `<span class="s one">${T('maisAs')} ${hour(a.best)}</span>`}</span><span class="share"><i style="width:${Math.max(2, Math.round((a.kb / l[0].kb) * 100))}%"></i></span><span class="clock">${kb(a.kb)}</span></button>`).join('')}</div>` : ''}
      <p class="note">${T('somaN')} ${dt(r.since || r.from, { day: 'numeric', month: 'long', year: 'numeric' })}.</p>`;
  },
  limpeza() {
    const r = scanR || {}, t = r.temp, b = r.bin;
    return `<div class="card">
        <div class="row top"><span class="grow" data-tip="temp"><span class="t">${T('temp')}</span><span class="s" id="tempS">${cleaning ? T('limpando') : !t ? T('conferindo') : t.error ? T('leErro') : t.files ? `${num(t.files, 0)} ${T('arquivos')} ${T('tempS')} · ${size(t.bytes)}` : T('nadaTemp')}</span></span>${t && t.error ? `<button class="btn" data-act="retry">${T('tentar')}</button>` : `<button class="btn" data-act="cleanTemp" data-tip="temp" ${cleaning || !t || !t.files ? 'disabled' : ''}>${T('limpar')}</button>`}</div>
        <div class="row top"><span class="grow" data-tip="lixeira"><span class="t">${T('lixeira')}</span><span class="s" id="binS">${emptying ? T('esvaziando') : !b ? T('conferindo') : b.error ? T('leErro') : b.items ? `${num(b.items, 0)} ${T('itens')} · ${size(b.bytes)}` : T('vazia')}</span></span><button class="btn red" data-act="emptyBin" data-tip="lixeira" ${emptying || !b || !b.items ? 'disabled' : ''}>${T('esvaziar')}</button></div>
        <div class="row top"><span class="grow"><span class="t">${T('espacoT')}</span><span class="s">${T('espacoS')}</span></span><button class="btn" data-act="storage">${T('abrir')}</button></div></div>
      <p class="note">${T('limpezaN')}</p>`;
  },
  fechar() {
    const c = S.config, l = S.closeList;
    return `<div class="card"><div class="row top"><span class="grow" data-tip="fechar"><span class="t">${T('fecharSw')}</span><span class="s">${T('fecharS')}</span></span>${sw(c.closeOn, 'set', 'data-key="closeOn"', T('fecharSw'), !l.length && !c.closeOn)}</div></div>
      ${l.length ? `<h2>${T('programas')}</h2><div class="card">${l.map((a) => `<div class="row top">${ico(a)}<span class="grow"><span class="t one">${esc(a.name)}</span></span><button class="btn" data-act="closeRemove" data-path="${esc(a.path)}">${T('tirar')}</button></div>`).join('')}</div>`
        : `<div class="empty small"><img src="${LOGO}" alt=""><div><b>${T('fecharVazioT')}</b><p>${T('fecharVazioP')}</p></div><button class="btn main" data-act="addOpen">${T('adicionar')}</button></div>`}`;
  },
  ajustes() {
    const c = S.config;
    return `<h2>${T('limpezaG')}</h2><div class="card">
        <div class="row"><span class="grow" data-tip="auto"><span class="t">${T('auto')}</span><span class="s">${T('autoS')}</span></span>${sw(c.auto, 'set', 'data-key="auto"', T('auto'))}</div>
        ${c.auto ? `<div class="row"><span class="grow" data-tip="autoAt">${T('autoAt')}</span><select data-change="autoAt" aria-label="${T('autoAt')}">${[75, 85, 90].map((v) => `<option value="${v}" ${c.autoAt === v ? 'selected' : ''}>${v}%</option>`).join('')}</select></div>` : ''}
        <div class="row"><span class="grow" data-tip="jogo"><span class="t">${T('jogo')}</span><span class="s">${T(c.closeOn && S.closeList.length ? 'jogoS2' : 'jogoS')}</span></span>${sw(c.game, 'set', 'data-key="game"', T('jogo'))}</div>
        <div class="row"><span class="grow" data-tip="nunca"><span class="t">${T('nunca')}</span><span class="s">${S.never.length ? esc(S.never.map((a) => a.name).join(', ')) : T('nuncaS')}</span></span><button class="btn" data-act="never">${T('escolher')}</button></div></div>
      <h2>${T('geral')}</h2><div class="card">
        <div class="row"><span class="grow" data-tip="trav"><span class="t">${T('trav')}</span><span class="s">${T('travS')}</span></span>${sw(c.hang, 'set', 'data-key="hang"', T('trav'))}</div>
        <div class="row"><span class="grow" data-tip="iniciar"><span class="t">${T('iniciar')}</span><span class="s">${S.packaged ? T('iniciarS') : T('iniciarDev')}</span></span>${sw(c.autoStart, 'set', 'data-key="autoStart"', T('iniciar'), !S.packaged)}</div>
        <div class="row"><span class="grow" data-tip="autoUp"><span class="t">${T('autoUp')}</span><span class="s">${T('autoUpS')}</span></span>${sw(S.config.autoUpdate, 'set', 'data-key="autoUpdate"', T('autoUp'))}</div>
        <div class="row"><span class="grow">${T('idioma')}</span><select data-change="lang" aria-label="${T('idioma')}"><option value="pt" ${c.lang === 'pt' ? 'selected' : ''}>Português</option><option value="en" ${c.lang === 'en' ? 'selected' : ''}>English</option></select></div></div>
      ${window.contaAjustes ? contaAjustes() : ''}<h2>${T('sobre')}</h2><div class="card" id="about"><img src="${LOGO}" alt=""><div class="grow"><b>Whisk ${esc(S.version)}${S.beta ? ' <i class="beta">beta</i>' : ''}</b><div>${T('por')}</div><div class="s">${T('gratis')}</div><button class="link" data-act="site">github.com/nekokokutan/whisk</button></div><div class="side2"><button class="btn" data-act="upCheck">${T('procurarAt')}</button>${window.contaFeedback ? `<button class="btn" data-feedback="idea">${T('fb')}</button>` : ''}</div></div>
      <h2>${T('outrosApps')}</h2><div class="card others">${S.others.map((o) => `<button data-act="other" data-id="${esc(o.id)}" data-tip="outro" data-name="${esc(o.name)}" data-text="${esc(o.text)}" aria-label="${esc(`${o.name}. ${o.text}`)}"><img src="../outros/${esc(o.id)}.png" alt="" draggable="false"></button>`).join('')}</div>
      <div class="card"><div class="row"><span class="grow"><span class="t">${T('sair')}</span><span class="s">${T('sairS')}</span></span><button class="btn red" data-act="quit">${T('sairB')}</button></div></div>`;
  },
};
const sheets = {
  never() {
    return `<div class="head"><h3 id="sheet-title" class="grow">${T('nunca')}</h3></div>${S.never.length ? `<div class="card pick">${S.never.map((a) => `<div class="row">${ico(a)}<span class="grow"><span class="t one">${esc(a.name)}</span></span><button class="btn" data-act="neverRemove" data-path="${esc(a.path)}">${T('tirar')}</button></div>`).join('')}</div>` : `<p>${T('nuncaV')}</p>`}
      <div class="foot"><button class="btn left" data-act="neverAdd">${T('adicionar')}</button><button class="btn main" data-act="close">${T('pronto')}</button></div>`;
  },
  add() {
    const l = sheet.list;
    return `<div class="head"><h3 id="sheet-title" class="grow">${T('adicionar')}</h3></div>
      <h4>${T('abertos')}</h4>${l == null ? '' : l.length ? `<div class="card pick">${l.map((a, i) => `<button class="row" data-act="addPick" data-i="${i}">${ico(a)}<span class="grow"><span class="t one">${esc(a.name)}</span></span></button>`).join('')}</div>` : `<p>${T('nenhumAberto')}</p>`}
      <div class="foot"><button class="btn left" data-act="addBrowse">${T('procurar')}</button><button class="btn" data-act="close">${T('cancelar')}</button></div>`;
  },
  news() {
    return `<div class="uphead"><img src="${LOGO}" alt=""><div class="grow"><h3 id="sheet-title">Whisk ${esc(S.version)}</h3><p>${T('atualizou')}</p></div></div><div class="news"><div class="newsh"><b>${T('mudou')}</b>${window.contaFeedback ? `<button class="link" data-feedback="praise">${T('fbP')}</button>` : ''}</div><ul>${sheet.list.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>
      <div class="foot"><button class="btn main" data-act="close">${T('ok')}</button></div>`;
  },
  up() {
    const u = S.update;
    if (!u) return '';
    const news = u.changes.length ? `<div class="news"><div class="newsh"><b>${T('mudou')}</b>${window.contaFeedback ? `<button class="link" data-feedback="praise">${T('fbP')}</button>` : ''}</div><ul>${u.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>` : '';
    const head = (t, p) => `<div class="uphead"><img src="${LOGO}" alt=""><div class="grow"><h3 id="sheet-title">${t}</h3><p>${p}</p></div></div>`;
    if (u.busy) return `${head(`${T('baixandoT')} ${esc(u.version)}`, T('podeUsar'))}
      <div class="uprow"><div class="upbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.max(0, u.pct)}" id="pctB"><i id="pctI" style="width:${Math.max(0, u.pct)}%"></i></div><span class="val" id="pctN">${Math.max(0, u.pct)}%</span></div>${news}
      <div class="foot"><button class="btn main" data-act="close">${T('esconder')}</button></div>`;
    return `${head(T('novaT'), `${esc(S.version)} → ${esc(u.version)}`)}${news}
      ${u.error ? `<p class="err" role="alert" style="margin-top:12px">${esc(u.error)}</p>` : ''}
      <div class="foot"><button class="btn left" data-act="upSkip" data-tip="pular">${T('pular')}</button><button class="btn" data-act="close">${T('depois')}</button><button class="btn main" data-act="upInstall">${u.error ? T('tentar') : T('atualizar')}</button></div>`;
  },
  tray() {
    return `<div class="head"><span class="ico"><img src="${LOGO}" alt="" style="width:40px;height:40px"></span><h3 id="sheet-title" class="grow">${T('bandejaT')}</h3></div><p>${T('bandejaP')}</p>
      <div class="foot"><button class="btn main" data-act="trayOk">${T('entendi')}</button></div>`;
  },
};

let shown = ''; // tab currently drawn
function render() {
  if (!S) return;
  const had = focused();
  document.documentElement.classList.toggle('max', !!S.maximized);
  $('#brand .beta').hidden = !S.beta;
  document.documentElement.lang = en() ? 'en' : 'pt-BR';
  patch($('#nav'), '<i id="mark"></i>' + PAGES.map((k, i) => `<button class="tab ${k === page ? 'on' : ''} ${k === 'ajustes' ? 'gap' : ''}" data-act="go" data-page="${k}" ${k === page ? 'aria-current="page"' : ''} data-tip="nav" aria-label="${T(name(k))}">${ICONS[name(k)]}<span>${T(name(k))}</span></button>`).join(''));
  mark();
  const u = S.update, pill = $('#updPill');
  pill.className = u && (!u.skipped || u.busy) ? (u.busy ? 'on busy' : 'on') : '';
  if (u) {
    const pc = Math.max(0, u.pct), txt = u.busy ? `${T('baixandoPill')} ${pc}%` : `${T('atualizarPara')} ${u.version}`;
    pill.style.setProperty('--p', pc + '%');
    patch(pill, `<span>${esc(txt)}</span>${u.busy ? `<i class="fill"><b>${esc(txt)}</b></i>` : ''}${I('<path d="M9 3v9M5 8.5l4 4 4-4M4 15h10"/>')}`);
    pill.setAttribute('aria-label', txt);
  } else pill.innerHTML = '';
  $('#np').setAttribute('aria-label', `${T('memoria')} ${S.usage.pct}%`);
  patch($('#np'), `<span class="ico">${ICONS.memoria}</span><div><b class="one">${T('memoria')} <span id="npP">${S.usage.pct}%</span></b><small class="one" id="npT">${size(S.usage.used)} ${T('de')} ${size(S.usage.total)}</small></div>`);
  const tools = page === 'fechar' && S.closeList.length ? `<button class="btn main" data-act="addOpen">${T('adicionar')}</button><span class="gapw"></span>` : '';
  const wb = (k, act2, cls = '') => `<button class="wb ${cls}" data-act="${act2}" aria-label="${T(k)}">${WIN[k === 'fecharJ' ? 'x' : k]}</button>`;
  patch($('#bar'), `<h1>${T(name(page))}</h1><span class="sp"></span>${tools}${wb('min', 'winMin')}${wb(S.maximized ? 'rest' : 'max', 'winMax')}${wb('fecharJ', 'winClose', 'x')}`);
  $('#nav').setAttribute('aria-label', T('secoes'));
  const keep = $('#form').scrollTop;
  if (shown === page) patch($('#page'), pages[page]()); else { $('#page').innerHTML = pages[page](); shown = page; }
  $('#form').scrollTop = keep;
  if (sheet) drawSheet();
  refocus(had);
}
// Keeps the keyboard focus when the UI is redrawn.
const KEYS = ['act', 'key', 'page', 'path', 'i', 'change'];
function focused() { const e = document.activeElement; if (!e || !e.dataset || !(e.dataset.act || e.dataset.change)) return null; return { box: e.closest('dialog, #side, #main'), sel: KEYS.filter((k) => e.dataset[k] !== undefined).map((k) => `[data-${k}="${CSS.escape(e.dataset[k])}"]`).join('') }; }
function refocus(h) { if (!h || !h.box || !h.box.isConnected || (document.activeElement && document.activeElement !== document.body)) return; const e = h.box.querySelector(h.sel); if (e) e.focus({ preventScroll: true }); }
function drawSheet(focus) {
  const d = $('#sheet'), html = sheets[sheet.kind]();
  d.className = sheet.kind === 'up' ? 'up' : '';
  if (!html) return closeSheet();
  const typing = document.activeElement && document.activeElement.id === 'rename' ? document.activeElement.value : null;
  if (focus || !d.open) $('#sheet-body').innerHTML = html; else patch($('#sheet-body'), html);
  if (typing != null && $('#rename')) { $('#rename').value = typing; $('#rename').focus(); }
  if (!d.open) d.showModal();
  if (focus) ($('#sheet input') || $('#sheet .btn.main') || $('#sheet button')).focus();
}
function open(next) { sheet = next; drawSheet(true); }
function closeSheet() { sheet = null; const d = $('#sheet'); if (d.open) d.close(); }
function ask(title, text, yes, calm) {
  return new Promise((res) => {
    $('#alert-body').innerHTML = `<h3 id="alert-title">${esc(title)}</h3><p>${esc(text)}</p><div class="foot"><button class="btn" value="n" autofocus>${T('cancelar')}</button><button class="btn ${calm ? 'main' : 'red'}" value="y">${esc(yes)}</button></div>`;
    const d = $('#alert'); let ok = false;
    d.querySelectorAll('button').forEach((b) => (b.onclick = () => { ok = b.value === 'y'; d.close(); }));
    d.addEventListener('close', () => res(ok), { once: true });
    d.showModal();
  });
}
// Shows what is known at once, then the Recycle Bin, then the temporary files. Leaving the tab cancels.
let scanN = 0;
const showScan = (n) => { if (n === scanN && page === 'limpeza') render(); };
async function rescan() {
  const n = ++scanN;
  scanR = { ...(await call('scanLast')) }; showScan(n);
  call('bin').then((bin) => { if (n !== scanN) return; scanR = { ...scanR, bin }; showScan(n); }).catch(() => {});
  try { const temp = await call('scan'); if (temp && n === scanN) { scanR = { ...scanR, temp }; showScan(n); } } catch (err) { if (n === scanN) { scanR = { ...scanR, temp: { error: true } }; showScan(n); } }
}
// ---------------------------------------------------------------- actions
const acts = {
  go(d) { if (page === d.page) return; if (page === 'limpeza') { scanN++; call('scanStop'); } const down = PAGES.indexOf(d.page) > PAGES.indexOf(page); page = d.page; render(); $('#form').scrollTop = 0; enter($('#page'), down); if (page === 'limpeza') rescan(); if (page === 'memoria') call('refresh'); if (page === 'resumo') drawSum(); },
  close() { closeSheet(); },
  winMin: () => call('win', { op: 'min' }),
  winMax: () => call('win', { op: 'max' }),
  winClose() { if (!S.config.seenTray) return open({ kind: 'tray' }); return call('win', { op: 'close' }); },
  async trayOk() { closeSheet(); await call('win', { op: 'close', seen: true }); },
  quit: () => call('quit'),
  site: () => call('site'),
  other: (d) => call('other', { id: d.id }),
  async mode(d) { const on = d.key === 'strong'; if (on === S.config.strong) return; if (on && !(await ask(T('forteT'), T('forteP'), T('ligar'), true))) return; await call('set', { key: 'strong', value: on }); },
  async freeApp(d) { const k = low(d.path); work.delete(k); const r = await call('freeApp', { path: d.path }); if (!r) return; work.set(k, r.freed >= 5 * 1048576 ? `${T('liberou')} ${size(r.freed)}` : T('nadaP')); render(); setTimeout(() => { work.delete(k); if (page === 'memoria' && !sheet) render(); }, 20000); },
  lock: (d, el) => call(el.getAttribute('aria-pressed') === 'true' ? 'closeRemove' : 'closeAdd', { path: d.path, name: d.name, list: 'never' }),
  retry: () => rescan(), storage: () => call('storage'),
  async closeApp(d) { const hung = S.stuck.some((x) => low(x) === low(d.path)); const r = await call('closeApp', { path: d.path, name: d.name }); if (hung) return; if (r.length) { work.set(low(d.path), T('pediuF')); render(); setTimeout(() => work.delete(low(d.path)), 8000); } else toast(T('semJanela')); },
  never() { open({ kind: 'never' }); }, async neverRemove(d) { await call('closeRemove', { path: d.path, list: 'never' }); drawSheet(); },
  async neverAdd() { open({ kind: 'add', list: null, to: 'never' }); const mine = sheet, l = await call('openApps', { list: 'never' }); if (sheet === mine) { sheet.list = l; drawSheet(); } },
  sumKind(d) { per = { kind: d.key, at: '' }; return drawSum(); }, sumGo(d) { per = { kind: per.kind, at: d.at }; return drawSum(); }, sumApp(d) { only = d.id === only ? '' : d.id; render(); },
  async free() { const r = await call('free'); if (!r) return; toast(r.freed >= 50 * 1048576 ? `${T('liberou')} ${size(r.freed)}` : `${T('poucoT')}. ${T('poucoP')}`); },
  async cleanTemp() { if (!(await ask(T('limparT'), T('limparP'), T('limpar')))) return; cleaning = true; render(); let r; try { r = await call('cleanTemp'); } finally { cleaning = false; render(); } if (!r) return; toast(`${T('limpouT')} ${size(r.bytes)}${r.kept ? ` · ${num(r.kept, 0)} ${T('ficaram')}` : ''}`); if (page === 'limpeza') await rescan(); },
  async emptyBin() { if (!(await ask(T('esvaziarT'), T('esvaziarP'), T('esvaziar')))) return; emptying = true; render(); try { await call('emptyBin'); } finally { emptying = false; render(); } toast(T('lixeiraOk')); if (page === 'limpeza') await rescan(); },
  async addOpen() { open({ kind: 'add', list: null }); const mine = sheet; const l = await call('openApps'); if (sheet === mine) { sheet.list = l; drawSheet(); } },
  async addPick(d) { const a = sheet.list[+d.i], to = sheet.to; await call('closeAdd', { path: a.path, name: a.name, list: to }); if (to) open({ kind: to }); else closeSheet(); },
  async addBrowse() { const to = sheet.to; if (await call('closeBrowse', { list: to })) { if (to) open({ kind: to }); else closeSheet(); } },
  closeRemove: (d) => call('closeRemove', { path: d.path }),
  set(d, el) { return call('set', { key: d.key, value: el.getAttribute('aria-checked') !== 'true' }); },
  async upCheck() { const r = await call('checkUpdate'); if (r === 'new') open({ kind: 'up' }); else toast(T(r === 'refused' ? 'recusada' : 'emDia')); },
  upOpen() { open({ kind: 'up' }); },
  async upSkip() { await call('skipUpdate'); closeSheet(); },
  upInstall: () => call('installUpdate'),
};
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  try { await acts[el.dataset.act](el.dataset, el); } catch (err) { toast(err.message); }
});
document.addEventListener('change', async (e) => {
  const k = e.target.dataset && e.target.dataset.change;
  if (!k) return;
  try { await call('set', { key: k, value: e.target.value }); } catch (err) { toast(err.message); }
});
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && !e.altKey && /^[1-5]$/.test(e.key) && !sheet) { e.preventDefault(); acts.go({ page: PAGES[+e.key - 1] }); }
  if (e.key === 'Enter' && e.target.closest('dialog') && !e.target.closest('button, select')) { const m = e.target.closest('dialog').querySelector('.btn.main:not(:disabled)'); if (m) { e.preventDefault(); m.click(); } }
}, true);
$('#sheet').addEventListener('close', () => { sheet = null; });

// The top list refreshes every 10 s, only with the tab visible and nothing open over it.
setInterval(() => { if (S && page === 'memoria' && !sheet && !S.busy && document.visibilityState === 'visible') call('refresh').catch(() => {}); }, 10000);
// Every 2 s only the numbers change: the page is not redrawn.
window.app.onTick((u) => {
  if (!S) return;
  S.usage = u;
  const a = $('#npP'), b = $('#npT'); if (a) a.textContent = u.pct + '%'; if (b) b.textContent = `${size(u.used)} ${T('de')} ${size(u.total)}`;
  if (page !== 'memoria') return;
  const p = $('#pct'), m = $('#meter'), t = $('#usage');
  if (p) p.textContent = u.pct + '%'; if (m) { m.className = 'meter ' + level(u.pct); m.setAttribute('aria-valuenow', u.pct); m.firstElementChild.style.width = u.pct + '%'; } if (t) t.textContent = `${size(u.used)} ${T('de')} ${size(u.total)} ${T('emUso')}`;
});
window.app.onPct((p) => { if (p < 0) return; const e = $('#pctI'), n = $('#pctN'), b = $('#pctB'); if (e) e.style.width = p + '%'; if (n) n.textContent = p + '%'; if (b) b.setAttribute('aria-valuenow', p); const pill = $('#updPill'); if (S.update && S.update.busy) { S.update.pct = p; const t = `${T('baixandoPill')} ${p}%`; pill.style.setProperty('--p', p + '%'); pill.querySelectorAll('span, .fill b').forEach((x) => (x.textContent = t)); pill.title = t; pill.setAttribute('aria-label', t); } });
// Icons arrive gradually: replaces only the image.
window.app.onIcon(({ path: p, url }) => {
  for (const l of [S && S.top, S && S.closeList, S && S.never, R && R.apps, sheet && sheet.list]) for (const a of l || []) if (a.path === p) a.icon = url;
  for (const e of document.querySelectorAll('.ico[data-path]')) if (e.dataset.path === p) { const i = new Image(); i.alt = ''; i.src = url; e.replaceChildren(i); }
});
window.app.onAskClose(() => { if (!sheet) acts.winClose(); });
// Waits for a free screen: never on top of another box.
function showNews() { if (!S.news || sheet || document.querySelector('dialog[open]')) return; const list = S.news; S.news = null; call('newsSeen'); open({ kind: 'news', list }); }
let toldUpdated = false, saveTold = false;
const told = (s) => { if (s.updatedTo && !toldUpdated) { toldUpdated = true; toast(`${T('atualizadoPara')} ${s.updatedTo}`); } };
window.app.onState((s) => { const was = S && S.update && S.update.busy; s.top = still(s.top, S && S.top); S = s; showNews(); if (s.saveErr && !saveTold) toast(T('naoGravou')); saveTold = !!s.saveErr; if (was && s.update && s.update.error && !sheet) open({ kind: 'up' }); told(s); if (page === 'resumo') drawSum(); else render(); });
call('state').then((s) => { S = s; render(); showNews(); told(s); });

// Resize borders: the window is transparent, so the app changes its size.
document.querySelectorAll('.rz').forEach((h) => {
  h.addEventListener('pointerdown', (e) => { if (e.button) return; h.setPointerCapture(e.pointerId); window.app.rz({ op: 'start', edge: h.dataset.edge }); });
  h.addEventListener('pointermove', (e) => { if (h.hasPointerCapture(e.pointerId)) window.app.rz({ op: 'move' }); });
  const end = (e) => { if (h.hasPointerCapture(e.pointerId)) h.releasePointerCapture(e.pointerId); window.app.rz({ op: 'end' }); };
  h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
});
