// Tikko's times in the account: they add up across PCs, survive a format and never count twice.
//
// Every time Tikko opens it gets a new random session number. Only it writes in that session, and only the total ("today, in After: 3,600 s"),
// never "add 60 more". Merging two copies keeps the largest value of each session; showing adds the sessions. So sending twice, merging out of
// order, restoring a backup or cloning the disk does not change the result: the old session is the same, and what comes later is another one.
//
// book: { v, owner, seen: { name: { tag, hash } }, apps: { id: { k, n, c, x } }, months: { 'YYYY-MM': { session: { 'DD': { id: [active, idle, clearedActive, clearedIdle] } } } } }
//   fresh: sessions from before the sign-in not yet compared with the ones in the account; seed: their seed; old: the old times are already in
//   id = full path. Only the view joins the same program from different PCs: on the same PC, C: and D: stay apart.
//   day "00" = an old month that only had the total.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const V = 1, DAY = 864e5, FIRST = '2025-01-01', APPS = 'programas';
const two = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));

// The same program on two PCs: drops the drive letter, the Windows user's name and the programs folder. Years stay apart (After 2025 and 2026).
function portable(id) {
  return String(id || '').toLowerCase().replace(/\//g, '\\').replace(/^[a-z]:/, '').replace(/^\\users\\[^\\]+\\/, '~\\').replace(/^\\program files( \(x86\))?\\/, '\\').replace(/^.*\\steamapps\\common\\/, 'steam\\').replace(/^\\+/, '');
}
const appId = (id) => sha(String(id || '').toLowerCase().replace(/\//g, '\\')).slice(0, 12);

const RUN = /^[A-Za-z0-9_-]{8,40}$/, MONTH = /^\d{4}-(0[1-9]|1[0-2])$/, AID = /^[0-9a-f]{12}$/;
const num = (n, max) => (Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : 0);
// Merges "from" into "into", keeping the largest of each number. Odd data is ignored.
function joinMonth(into, from) {
  for (const [run, days] of Object.entries(obj(from))) {
    if (!RUN.test(run)) continue;
    for (const [d, cells] of Object.entries(obj(days))) {
      if (!/^(0\d|[12]\d|3[01])$/.test(d)) continue; const max = d === '00' ? 32 * 86400 : 90000;
      for (const [id, c] of Object.entries(obj(cells))) {
        if (!AID.test(id) || !Array.isArray(c)) continue;
        const cell = (((into[run] ||= {})[d] ||= {})[id] ||= [0, 0, 0, 0]); for (let i = 0; i < 4; i++) cell[i] = Math.max(cell[i], num(c[i], max));
      }
    }
  }
  return into;
}
function joinApps(into, from) { for (const [id, a] of Object.entries(obj(from))) { if (!AID.test(id) || !a || typeof a.k !== 'string') continue; const b = into[id], n = { k: a.k.slice(0, 400), n: String(a.n || '').slice(0, 60), c: num(a.c, 1e9), x: a.x ? 1 : 0 }; if (!b || n.c > b.c || (n.c === b.c && stable(n) > stable(b))) into[id] = n; } return into; }
const pack = (o) => zlib.deflateRawSync(Buffer.from(stable({ v: V, ...o })), { level: 9 });
const unpack = (b) => { const o = JSON.parse(zlib.inflateRawSync(b, { maxOutputLength: 32 << 20 })); if (o.v !== V) throw Object.assign(new Error('formato'), { code: 'format' }); return o; };

// docs: { list(), get(name), put(name, base, data), name(label) } from the account (see client.docs). Without docs everything works on this PC only.
function createTimes({ file, docs = null, now = Date.now, rand = () => crypto.randomBytes(9).toString('base64url') }) {
  const session = () => 'r' + rand(); // a leading 'L' is only for times from before the sign-in
  const blank = (owner = '') => ({ v: V, owner, seen: {}, fresh: [], seed: '', old: false, foreign: {}, apps: {}, months: {} });
  let book = load(file), run = session(), sent = false, skew = 0, busy = null, list = []; // list: this PC's programs, from the last view

  function load(f) {
    for (const p of [f, f + '.bak']) try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); if (j.v > V) throw new Error('formato mais novo'); const b = blank(typeof j.owner === 'string' ? j.owner : ''); b.seen = obj(j.seen); b.foreign = obj(j.foreign); b.fresh = Array.isArray(j.fresh) ? j.fresh.filter((x) => RUN.test(x)) : []; b.seed = typeof j.seed === 'string' ? j.seed : ''; b.old = j.old === true; joinApps(b.apps, j.apps); for (const [m, r] of Object.entries(obj(j.months))) if (MONTH.test(m)) joinMonth(b.months[m] = {}, r); return b; } catch { /* tries the copy */ }
    for (const p of [f, f + '.bak']) if (fs.existsSync(p)) { fs.copyFileSync(p, `${f}.estragado-${Date.now()}`); break; } // never throws away what could not be read
    return blank();
  }
  function save(f = file, b = book) { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = `${f}.tmp`, h = fs.openSync(t, 'w'); try { fs.writeFileSync(h, JSON.stringify(b)); fs.fsyncSync(h); } finally { fs.closeSync(h); } try { if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak'); } catch { /* the copy is only a safety net */ } fs.renameSync(t, f); }
  const time = () => new Date(now() + skew);
  const cellAt = (k, r, id) => ((((book.months[k.slice(0, 7)] ||= {})[r] ||= {})[k.slice(8)] ||= {})[id] ||= [0, 0, 0, 0]);
  const each = (fn) => { for (const [m, runs] of Object.entries(book.months)) for (const [r, days] of Object.entries(runs)) for (const [d, cells] of Object.entries(days)) for (const [id, c] of Object.entries(cells)) fn(c, id, m, d, r); };

  function track(app, name) { const id = appId(app), a = book.apps[id]; if (!a || a.x) book.apps[id] = { k: portable(app), n: String(name || '').slice(0, 60), c: (a ? a.c : 0) + 1, x: 0 }; return id; }
  function rename(app, name) { const id = track(app, name), a = book.apps[id], n = String(name).slice(0, 60); if (a.n !== n) { a.n = n; a.c++; } }
  function count(app, idle, secs = 1, name = '') { cellAt(dayKey(time()), run, track(app, name))[idle ? 1 : 0] += secs; }
  // Clear: remembers how far it had counted and hides only that. What is counted later, here or on another PC, shows normally.
  function reset(app) { const all = together(app); each((c, i) => { if (all.includes(i)) { c[2] = c[0]; c[3] = c[1]; } }); }
  function remove(app) { const all = together(app); reset(app); if (!all.length) all.push(track(app, '')); for (const id of all) { const a = book.apps[id]; if (a) { a.x = 1; a.c++; } } }

  // Which times make up one program on screen. Copies that were ever seen together in a session, or in this PC's list, are separate;
  // the others with the same relative path are the same program on another PC. Returns id -> group.
  function groups(mine) {
    const key = new Map(Object.entries(book.apps).map(([id, a]) => [id, a.k])), here = new Map(); for (const a of mine) { const id = appId(a.id || a.path); key.set(id, portable(a.id || a.path)); here.set(id, a); }
    const runs = { here: new Set(here.keys()) }; each((_c, id, _m, _d, r) => { (runs[r] ||= new Set()).add(id); if (!key.has(id)) key.set(id, id); });
    const apart = new Set(); for (const ids of Object.values(runs)) { const by = {}; for (const id of ids) (by[key.get(id)] ||= []).push(id); for (const l of Object.values(by)) if (l.length > 1) l.forEach((id) => apart.add(id)); }
    const main = {}; for (const id of [...apart].sort()) main[key.get(id)] ||= id;
    return { here, of: new Map([...key].map(([id, k]) => [id, apart.has(id) ? id : main[k] || '~' + k])) };
  }
  function together(app) { const id = AID.test(app) && book.apps[app] ? app : appId(app), { of } = groups(AID.test(app) ? list : [...list.filter((a) => appId(a.id || a.path) !== id), { id: app }]), g = of.get(id); return [...of].filter(([i, x]) => x === g && book.apps[i]).map(([i]) => i); }

  // Times from before the sign-in (Tikko's added days and months). They go in only once: after that the book counts by itself.
  // since: the day Tikko started counting in the book. Its own file keeps adding, so from then on it is already in the book.
  function importOld(data) {
    if (book.old) return null; book.old = true; const until = /^\d{4}-\d\d-\d\d$/.test(data.since) ? data.since : '~';
    const cells = new Map(), put = (box, i, f) => { for (const [k, cell] of Object.entries(obj(data[box]))) for (const [id, s] of Object.entries(obj(cell))) { if (!f.test(k) || !num(s, 1e9) || k >= until.slice(0, k.length)) continue; const day = k.length === 7 ? k + '-00' : k, a = appId(id), q = `${day}|${a}`; if (!cells.has(q)) cells.set(q, [0, 0]); cells.get(q)[i] += Math.floor(s); } };
    const D = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/; put('days', 0, D); put('idleDays', 1, D); put('months', 0, MONTH); put('idleMonths', 1, MONTH); if (!cells.size) return null;
    for (const a of data.apps || []) if (a && (a.id || a.path)) track(a.id || a.path, a.name);
    const same = twin(cells), id = same || 'L' + rand(); putOld(id, cells); if (!same) { book.fresh.push(id); book.seed = data.seed ? 'L' + sha('tikko|' + data.seed).slice(0, 15) : ''; } return id;
  }
  // Same origin = exactly equal seconds on days already closed. Two different PCs do not match like that.
  function twin(cells, not = '') {
    const hits = {}; each((c, id, m, d, r) => { if (r[0] !== 'L' || r === not) return; const o = cells.get(`${m}-${d}|${id}`); if (o && o[0] === c[0] && o[1] === c[1]) hits[r] = (hits[r] || 0) + (c[0] + c[1] >= 600 ? 3 : c[0] + c[1] >= 60 ? 1 : 0); });
    const best = Object.entries(hits).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]; return best && best[1] >= 3 ? best[0] : '';
  }
  // A month is in days or only in the total, never both: what the session already has wins.
  // An old session does not grow: from its last day on, Tikko's file may already include what the book counted.
  function putOld(id, cells) {
    let end = ''; each((_c, _a, m, d, r) => { if (r === id && `${m}-${d}` > end) end = `${m}-${d}`; });
    const had = {}; for (const [m, runs] of Object.entries(book.months)) if (runs[id]) had[m] = '00' in runs[id] ? 'total' : 'dias';
    for (const [q, o] of cells) { const [k, a] = q.split('|'); if (end && k >= end) continue; const kind = k.endsWith('-00') ? 'total' : 'dias', m = k.slice(0, 7); if ((had[m] ||= kind) !== kind) continue; const c = cellAt(k, id, a), max = kind === 'total' ? 32 * 86400 : 90000; for (let i = 0; i < 4; i++) c[i] = Math.max(c[i], num(o[i] || 0, max)); }
  }
  // After downloading the account: times of this PC that were already there (backup restored after a format) become the same session.
  function settle() {
    const has = (id) => Object.values(book.months).some((runs) => runs[id]);
    for (const id of book.fresh) {
      const cells = new Map(); each((c, a, m, d, r) => { if (r === id) cells.set(`${m}-${d}|${a}`, [...c]); });
      const same = twin(cells, id) || book.seed; if (!same || !cells.size) continue; const known = has(same);
      for (const [m, runs] of Object.entries(book.months)) { if (!runs[id]) continue; if (!known) runs[same] = runs[id]; delete runs[id]; if (!Object.keys(runs).length) delete book.months[m]; } if (known) putOld(same, cells);
    }
    book.seed = '';
    book.fresh = [];
  }

  // In the format Tikko's Summary already uses. mine: this PC's program list, to keep its ids.
  function view(mine = []) {
    list = mine; const out = { days: {}, idleDays: {}, months: {}, idleMonths: {}, apps: [] }, { here, of } = groups(mine), own = new Map([...here].map(([id, a]) => [of.get(id), a])), sum = {}, first = {};
    each((c, id, m, d) => { const on = Math.max(0, c[0] - c[2]), off = Math.max(0, c[1] - c[3]); if (!on && !off) return; const g = of.get(id), k = d === '00' ? m : `${m}-${d}`, s = (sum[g] ||= [0, 0]); if (!first[g] || id < first[g]) first[g] = id; s[0] += on; s[1] += off;
      for (const [box, v] of d === '00' ? [['months', on], ['idleMonths', off]] : [['days', on], ['idleDays', off]]) if (v) { const cell = (out[box][k] ||= {}); cell[g] = (cell[g] || 0) + v; } });
    const label = (g) => (own.has(g) ? own.get(g).id : first[g]); for (const box of ['days', 'idleDays', 'months', 'idleMonths']) for (const k of Object.keys(out[box])) out[box][k] = Object.fromEntries(Object.entries(out[box][k]).map(([g, v]) => [label(g), v]));
    for (const [g, a] of own) out.apps.push({ ...a, total: (sum[g] || [0])[0], idle: (sum[g] || [0, 0])[1] });
    for (const g of Object.keys(sum)) if (!own.has(g)) { const a = book.apps[first[g]] || {}, n = a.n || Object.entries(book.apps).filter(([i, x]) => x.n && of.get(i) === g).map(([, x]) => x.n)[0]; out.apps.push({ id: first[g], path: '', k: a.k || '', name: n || a.k || first[g], total: sum[g][0], idle: sum[g][1], elsewhere: true }); }
    return out;
  }

  // Times with no owner go to the account that signs in. If the book already belongs to another account it is kept aside and the new one opens its own.
  function setOwner(owner) {
    if (!owner || book.owner === owner) return; if (!book.owner) { book.owner = owner; book.seen = {}; book.foreign = {}; save(); return; }
    const other = (o) => file.replace(/(\.json)?$/, `-${sha(o).slice(0, 16)}.json`); const old = book.old; save(other(book.owner)); const f = other(owner); book = fs.existsSync(f) ? load(f) : blank(owner); book.owner = owner; book.old ||= old; run = session(); sent = false; save();
  }

  // Very wrong clock: uses the server time and fixes what has not gone up yet. Time zones do not matter, the comparison is in universal time.
  function fixClock(server) {
    const off = server - now(), big = Math.abs(off) > DAY / 2, shift = big ? Math.round((off - skew) / DAY) : 0, today = dayKey(new Date(server)), last = dayKey(new Date(server + 2 * DAY));
    const moves = []; each((c, id, m, d, r) => { if (d === '00' || r[0] === 'L') return; const k = `${m}-${d}`; if (shift && r === run && !sent) { const t = new Date(+m.slice(0, 4), +m.slice(5) - 1, +d + shift); moves.push([k, dayKey(t), id, r]); } else if (k < FIRST || k > last) moves.push([k, today, id, r]); });
    const taken = moves.map(([k, to, id, r]) => { const box = book.months[k.slice(0, 7)][r][k.slice(8)], c = box[id]; delete box[id]; return [to < FIRST || to > last ? today : to, r, id, c]; });
    for (const [to, r, id, c] of taken) { const n = cellAt(to, r, id); for (let i = 0; i < 4; i++) n[i] += c[i]; }
    for (const [m, runs] of Object.entries(book.months)) { for (const [r, days] of Object.entries(runs)) { for (const d of Object.keys(days)) if (!Object.keys(days[d]).length) delete days[d]; if (!Object.keys(days).length) delete runs[r]; } if (!Object.keys(runs).length) delete book.months[m]; }
    if (big !== !!skew || (big && shift)) { run = session(); sent = false; } skew = big ? off : 0;
  }

  async function syncOnce() {
    const l = await docs.list(); if (l.error) return { error: l.error }; setOwner(l.owner); if (Number.isFinite(l.now)) fixClock(l.now); save();
    const names = new Map(); let pulled = 0, pushed = 0;
    const known = () => { for (const x of [APPS, ...Object.keys(book.months)]) names.set(docs.name(x), x); for (const n of Object.keys(l.tags)) if (!names.has(n) && !book.foreign[n]) names.set(n, ''); };
    const hash = (label) => sha(stable(label === APPS ? { apps: book.apps } : { month: label, runs: book.months[label] || {} }));
    async function pull(name) { // brings and merges; returns what is there
      const r = await docs.get(name); if (r.error || !r.rev) return { ...r, there: '' }; let o, label = names.get(name), there; try { o = unpack(r.data); } catch (e) { return { error: e.code === 'format' ? 'format' : 'damaged' }; } // cannot open: neither erases nor overwrites
      if (!o.apps && !o.month) { book.foreign[name] = 1; return { foreign: true }; } // another piece of the account (icons, Whisk's history): not ours, never read again
      const is = o.apps ? APPS : MONTH.test(o.month) ? o.month : ''; if (!is || docs.name(is) !== name) return { error: 'damaged' }; if (!label) names.set(name, label = is);
      if (is === APPS) { joinApps(book.apps, o.apps); there = sha(stable({ apps: o.apps })); } else { joinMonth(book.months[is] ||= {}, o.runs); there = sha(stable({ month: is, runs: o.runs })); }
      pulled++; return { rev: r.rev, tag: r.tag, there };
    }
    async function push(name) {
      for (let i = 0; ; i++) {
        const r = await pull(name); if (r.error || r.foreign) return r.error || ''; const label = names.get(name); if (!label) return ''; const h = hash(label); if (h === r.there) { book.seen[name] = { tag: r.tag, hash: h }; return ''; }
        if ((book.months[label] || {})[run]) sent = true; // before sending: it may have arrived even without an answer
        const x = await docs.put(name, r.rev, pack(label === APPS ? { apps: book.apps } : { month: label, runs: book.months[label] })); if (!x.error) { book.seen[name] = { tag: x.tag, hash: h }; pushed++; return ''; }
        if (x.error !== 'newer' || i >= 8) return x.error; await new Promise((ok) => setTimeout(ok, 20 + Math.random() * 80 * (i + 1))); // another PC saved just now: merges again
      }
    }
    known(); let error = '';
    // First downloads everything that changed, only then sends. That way what is already in the account is recognized first.
    const down = new Set(); for (const name of [...names.keys()]) if (l.tags[name] && (book.seen[name] || {}).tag !== l.tags[name]) { const r = await pull(name); if (r.error) { error = r.error; if (['net', 'signed-out', 'key-changed'].includes(error)) { save(); return { error, pulled, pushed }; } down.add(name); } }
    if (!error) settle(); save(); if (error && book.fresh.length) return { error, pulled, pushed }; known(); // without comparing everything the old times do not go up
    for (const [name, label] of names) { if (down.has(name)) continue; const seen = book.seen[name]; if (seen && seen.tag === (l.tags[name] || '') && seen.hash === hash(label)) continue; const e = await push(name); if (e) { error = e; if (['net', 'signed-out', 'key-changed'].includes(e)) break; } }
    save(); return error ? { error, pulled, pushed } : { pulled, pushed };
  }
  const sync = () => (docs ? (busy ||= syncOnce().finally(() => { busy = null; })) : Promise.resolve({ error: 'off' }));
  return { count, track, rename, reset, remove, importOld, view, sync, save, get book() { return book; }, get run() { return run; } };
}
module.exports = { createTimes, portable, appId, joinMonth, joinApps, pack, unpack };
