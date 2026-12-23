// Small icons of programs in the account, so history still looks right after a format, before the program is installed again.
// One icon per program, sent once, encrypted like everything else. Used by Tikko; made to be used by Whisk too.
//
//   const saved = createIcons({ file, app: 'tikko' });
//   saved.put(path, dataUrl)     keeps the icon of a program of this PC (does nothing when it is already there)
//   saved.get(path)              data URL or ''; also accepts what portable(path) returns
//   saved.drop(path)             the person deleted the program: the icon goes away here and in the account
//   await saved.sync(client.docs, { include: (path key) => true })   include: which of this PC's icons may go; see keyOf
// file: { v, owner, seen: { part: tag }, icons: { key: { i: base64 PNG, c, x } } }   key: scrambled path; got: already in this account
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { portable, pack, unpack } = require('./tempos');
const PARTS = 8, BIG = 12 * 1024, MOST = 600, KEY = /^[0-9a-f]{12}$/, B64 = /^[A-Za-z0-9+/]+=*$/, HEAD = 'data:image/png;base64,';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex'), obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const keyOf = (p) => sha('icone|' + portable(p)).slice(0, 12), partOf = (k) => parseInt(k[0], 16) % PARTS;
const good = (x) => (x && x.x ? { c: Math.max(0, Math.floor(+x.c) || 0), x: 1 } : x && typeof x.i === 'string' && x.i.length <= BIG * 1.4 && B64.test(x.i) && x.i.startsWith('iVBOR') ? { i: x.i, c: Math.max(0, Math.floor(+x.c) || 0) } : null);
const wins = (a, b) => !b || a.c > b.c || (a.c === b.c && (a.i || '') > (b.i || '')); // the same answer on every PC

function createIcons({ file, app }) {
  let st = { v: 1, owner: '', seen: {}, got: {}, icons: {} }, dirty = false, busy = null;
  for (const f of [file, file + '.bak']) try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j.v !== 1) throw new Error('formato'); st = { v: 1, owner: String(j.owner || ''), seen: obj(j.seen), got: obj(j.got), icons: {} }; for (const [k, x] of Object.entries(obj(j.icons))) { const y = KEY.test(k) && good(x); if (y) st.icons[k] = y; } break; } catch { /* tries the copy; without one, starts empty: icons come back by themselves */ }
  const get = (p) => { const x = st.icons[keyOf(p)]; return x && x.i ? HEAD + x.i : ''; };
  function put(p, url) {
    const k = keyOf(p), was = st.icons[k]; if (!p || (was && was.i) || typeof url !== 'string' || !url.startsWith(HEAD)) return false; const y = good({ i: url.slice(HEAD.length), c: was ? was.c + 1 : 1 });
    if (!y || Object.keys(st.icons).length >= MOST) return false; st.icons[k] = y; dirty = true; return true;
  }
  function drop(p) { const k = keyOf(p), was = st.icons[k]; if (!was || was.x) return; if (st.got[k]) st.icons[k] = { c: was.c + 1, x: 1 }; else delete st.icons[k]; dirty = true; }
  function save() { if (!dirty) return; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(st)); try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch { /* the copy is optional */ } fs.renameSync(file + '.tmp', file); dirty = false; }
  const merge = (icons) => { let n = 0; for (const [k, x] of Object.entries(obj(icons))) { const y = KEY.test(k) && good(x); if (!y) continue; if (!st.got[k]) { st.got[k] = 1; dirty = true; } if (wins(y, st.icons[k])) { st.icons[k] = y; dirty = true; n++; } } return n; };
  async function run(docs, include) {
    const l = await docs.list(); if (l.error) return { error: l.error }; let news = 0;
    if (st.owner !== l.owner) { st.owner = l.owner; st.seen = {}; st.got = {}; dirty = true; } // another account: what came from the previous one is not sent to it
    for (let i = 0; i < PARTS; i++) {
      const name = docs.name(`icones/${app}/${i}`), mine = () => Object.fromEntries(Object.entries(st.icons).filter(([k, x]) => partOf(k) === i && (st.got[k] || (!x.x && include(k)))).sort(([a], [b]) => (a < b ? -1 : 1)));
      const same = (icons) => { const a = mine(), b = obj(icons); return Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, x]) => b[k] && b[k].i === x.i && !b[k].x === !x.x && b[k].c === x.c); };
      if ((st.seen[name] || {}).tag === (l.tags[name] || '') && (st.seen[name] || {}).n === sha(JSON.stringify(mine()))) continue;
      for (let turn = 0; ; turn++) {
        const r = await docs.get(name); if (r.error) return { error: r.error, news }; let there = {};
        if (r.rev) { try { there = obj(unpack(r.data).icons); } catch { return { error: 'damaged', news }; } news += merge(there); }
        const note = (tag) => { st.seen[name] = { tag, n: sha(JSON.stringify(mine())) }; dirty = true; }; if (same(there)) { if (r.rev) note(r.tag); else note(''); break; }
        const out = mine(), x = await docs.put(name, r.rev || 0, pack({ icons: out })); if (!x.error) { for (const k of Object.keys(out)) st.got[k] = 1; note(x.tag); break; }
        if (x.error !== 'newer' || turn >= 6) return { error: x.error, news }; await new Promise((ok) => setTimeout(ok, 30 + Math.random() * 100 * (turn + 1)));
      }
    }
    save(); return { news };
  }
  const sync = (docs, { include = () => true } = {}) => (busy ||= run(docs, include).finally(() => { busy = null; }));
  return { get, put, drop, save, sync, keyOf, size: () => Object.keys(st.icons).length };
}
module.exports = { createIcons, keyOf };
