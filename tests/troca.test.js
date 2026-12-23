// The redraw keeps elements that match; a file box must stay with its file and show its real state.
const { test } = require('node:test'), A = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
class El {
  constructor(name, attrs = {}, kids = []) { this.nodeType = 1; this.nodeName = name; this.kids = []; this.at = new Map(Object.entries(attrs)); this.checked = this.at.has('checked'); kids.forEach((k) => this.append(k)); }
  get id() { return this.at.get('id') || ''; }
  get dataset() { return Object.fromEntries([...this.at].filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5), v])); }
  get attributes() { return [...this.at].map(([name, value]) => ({ name, value })); }
  getAttribute(k) { return this.at.has(k) ? this.at.get(k) : null; } hasAttribute(k) { return this.at.has(k); } setAttribute(k, v) { this.at.set(k, v); } removeAttribute(k) { this.at.delete(k); }
  get firstChild() { return this.kids[0] || null; } get nextSibling() { const l = this.up ? this.up.kids : []; return l[l.indexOf(this) + 1] || null; }
  append(k) { if (k.up) k.remove(); k.up = this; this.kids.push(k); } remove() { const l = this.up.kids; l.splice(l.indexOf(this), 1); this.up = null; }
  replaceWith(k) { const l = this.up.kids, i = l.indexOf(this); if (k.up) k.remove(); k.up = this.up; l[i] = k; this.up = null; }
}
function load() { const c = { document: { activeElement: null }, matchMedia: () => ({ matches: true }), addEventListener() {} }; vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'troca.js'), 'utf8'), c); return c; }
const row = (p, on) => new El('DIV', {}, [new El('INPUT', { type: 'checkbox', 'data-pick': p, ...(on ? { checked: '' } : {}) })]);
test('a file box is not reused for another file, and a ticked box shows the state the page asks for', () => {
  const T = load(), page = new El('DIV', {}, [row('C:\\old.msi', true)]), box = page.kids[0].kids[0];
  T.sync(page, new El('DIV', {}, [row('C:\\big.pdf', false)])); A.notEqual(page.kids[0].kids[0], box, 'another file gets another box'); A.equal(page.kids[0].kids[0].checked, false);
  const same = page.kids[0].kids[0]; same.checked = true; T.sync(page, new El('DIV', {}, [row('C:\\big.pdf', false)])); A.equal(page.kids[0].kids[0], same); A.equal(same.checked, false, 'ticked by a click, then not picked: shown empty');
  T.sync(page, new El('DIV', {}, [row('C:\\big.pdf', true)])); A.equal(same.checked, true);
});
