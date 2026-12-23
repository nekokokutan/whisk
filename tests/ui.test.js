// The page script runs here with a stand-in for the window: only the parts that build markup or place things are checked.
const { test } = require('node:test'), A = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
function load() {
  const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : any()), apply: () => any(), construct: () => any(), set: () => true });
  const c = { console, setInterval: () => 0, setTimeout: () => 0, clearTimeout() {}, CSS: { escape: (x) => x }, Intl, Date, Math, JSON, patch() {}, mark() {}, document: any(), navigator: any(), matchMedia: any(), localStorage: any(), addEventListener() {} };
  c.window = new Proxy(c, { get: (t, k) => (k in t ? t[k] : any()), set: (t, k, v) => ((t[k] = v), true) });
  vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'ui.js'), 'utf8'), c);
  const run = (code, vars = {}) => { Object.assign(c, { __: vars }); return vm.runInContext(code, c); };
  run('S = { config: { lang: "pt", usage: true }, graph: { mem: [], marks: [] } }'); return run;
}
const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
test('chart tooltip: above the bars, centered, and never out of the visible page', () => {
  const ui = load(), place = (bar, view, w = 180, h = 90) => {
    const t = { offsetWidth: w, offsetHeight: h, style: {} }, cols = { getBoundingClientRect: () => rect(16, 200, 600, 140) }, c = { getBoundingClientRect: () => rect(0, 186, 632, 170), querySelector: () => cols }, k = { getBoundingClientRect: () => bar };
    ui('{ const d = document; document = { querySelector: () => ({ getBoundingClientRect: () => __.view }) }; try { tipAt(__.t, __.c, __.k); } finally { document = d; } }', { t, c, k, view }); return { x: parseInt(t.style.left, 10), y: parseInt(t.style.top, 10) };
  };
  const mid = place(rect(300, 200, 20, 140), rect(0, 0, 700, 800)); A.equal(mid.x, 310 - 90); A.ok(186 + mid.y + 90 <= 200, 'it ends above the bars, so no bar is covered');
  const edge = place(rect(600, 200, 20, 140), rect(0, 0, 700, 800)); A.ok(edge.x + 180 <= 632, 'the last bar: the tip stays inside');
  const first = place(rect(16, 200, 20, 140), rect(0, 0, 700, 800)); A.ok(first.x >= 0);
  const top = place(rect(300, 200, 20, 140), rect(0, 150, 700, 650)); A.ok(186 + top.y >= 340, 'no room above: under the bars');
});
test('keyboard: one bar of each chart in the Tab order, the current one, and the arrows know the others', () => {
  const ui = load(), html = ui('bars(__.l, {})', { l: [{ kb: 5, by: {}, name: 'seg', foot: 's' }, { kb: 9, by: {}, name: 'ter', foot: 't', now: true }, { kb: 0, by: {}, name: 'qua', foot: 'q', future: true }] });
  A.equal((html.match(/tabindex="0"/g) || []).length, 1); A.match(html, /data-bar="1" tabindex="0"/); A.match(html, /data-bar="0" tabindex="-1"/);
  A.equal(ui('roving(__.l, (b) => b.ok, -1)', { l: [{ ok: 1 }, { ok: 1 }, {}] }), 1, 'no current bar: the last one with data'); A.ok(ui('KEYS.includes("use") && KEYS.includes("bar")'), 'the focus stays on the bar when the page is redrawn');
  ui('H = { kind: "day", bars: [{ hour: 0, cpu: { avg: 5, top: 9 }, hot: 41, min: 60 }, { hour: 1, now: true, cpu: { avg: 7, top: 20 }, hot: -1, min: 30 }], all: {}, pcs: [] }; metric = "cpu"');
  const use = ui('useBars()'); A.equal((use.match(/tabindex="0"/g) || []).length, 1); A.match(use, /data-use="1" tabindex="0"/); A.match(use, /41 °C, Tempo medido 1h/, 'what the tooltip says, the screen reader says too');
});
test('your files: each Show button says which file, and an empty tab keeps the bar out of its message', () => {
  const ui = load(), f = { path: 'C:\\Users\\Ana\\Videos\\filme.mp4', size: 6 << 20, at: Date.now(), m: 1 };
  ui('mine = __.r; picks.clear(); picks.add(__.f.path); fileTab = "big"', { r: { big: [f], old: [], same: [], left: [] }, f });
  const full = ui('pages.files()'); A.match(full, /aria-label="Abrir pasta: filme\.mp4"/); A.match(full, /class="card pickbar "/);
  const empty = ui('fileTab = "old"; pages.files()'); A.match(empty, /class="card pickbar flat"/); A.match(empty, /Nada por aqui/);
});
test('copies: the drive and the whole way to the folder show, the folder stands out, and the user folders have their Windows names', () => {
  const ui = load(), g = ['C:\\Users\\Ana\\Pictures\\Viagem\\2023\\Praia\\foto.jpg', 'C:\\Users\\Ana\\Desktop\\Imprimir\\foto.jpg', 'D:\\Fotos\\foto.jpg'].map((p) => ({ path: p, size: 2 << 20, at: Date.now(), m: 1 }));
  const html = ui('mine = __.r; picks.clear(); fileTab = "same"; pages.files()', { r: { big: [], old: [], same: [g], left: [] } });
  A.match(html, /C:<\/b>Imagens › Viagem › 2023 › <b>Praia</); A.match(html, /C:<\/b>Área de Trabalho › <b>Imprimir</); A.match(html, /D:<\/b><b>Fotos</);
  A.match(ui('mine = __.r; fileTab = "big"; pages.files()', { r: { big: [{ path: 'D:\\solto.zip', size: 2 << 20, at: 1, m: 1 }], old: [], same: [], left: [] } }), /D:<\/b><b>fora de pastas</);
});
test('after moving to the bin, no box stays ticked on screen when nothing is picked', () => {
  const ui = load(), boxes = [{ dataset: { pick: 'a' }, checked: true }, { dataset: { pick: 'b' }, checked: false }];
  ui('{ const d = document; document = new Proxy(d, { get: (t, k) => (k === "querySelectorAll" ? (s) => (s === "[data-pick]" ? __.boxes : []) : t[k]) }); try { S = { ...S, usage: { pct: 1, used: 1, total: 2 }, closeList: [], never: [], top: [], config: { lang: "pt" } }; page = "limpeza"; mine = null; picks.clear(); picks.add("b"); try { render(); } catch (e) { __.e = String(e); } } finally { document = d; } }', { boxes });
  A.deepEqual(boxes.map((b) => b.checked), [false, true]);
});
test('the question says which file and that a leftover is a whole folder', () => {
  const ui = load(), v = (p) => ({ path: p, size: 1, at: 1, m: 1 }), r = { big: [], old: [], same: [[v('C:\\Users\\Ana\\Videos\\Ferias 2024\\Viagem.mp4'), v('C:\\Users\\Ana\\Pictures\\Backup\\Viagem.mp4')]], left: [{ path: 'C:\\Users\\Ana\\AppData\\Roaming\\Fotolab', name: 'Fotolab', size: 1, at: 1 }, { path: 'C:\\Users\\Ana\\AppData\\Local\\Fotolab', name: 'Fotolab', size: 1, at: 1 }] };
  const l = ui('mine = __.r; picks.clear(); for (const x of [...__.r.same[0], ...__.r.left]) picks.add(x.path); pickNames()', { r });
  A.deepEqual([...l], ['Viagem.mp4 (Ferias 2024)', 'Viagem.mp4 (Backup)', 'Pasta Fotolab (Roaming)', 'Pasta Fotolab (Local)']);
  A.deepEqual([...ui('picks.clear(); picks.add(__.p); pickNames()', { p: r.left[0].path })], ['Pasta Fotolab'], 'alone, no folder needed');
});
test('a short window (the smallest at 150%) does not keep the bar fixed over the list', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'whisk.css'), 'utf8'), m = css.match(/@container win \(max-height: (\d+)px\) \{ \.pickbar \{ position: static;/);
  A.ok(m, 'the bar stops being fixed in a short window'); A.ok(+m[1] >= 568 / 1.5, 'the smallest window at 150% is short');
});
