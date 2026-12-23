// How much the PC was used, hour by hour, for up to a year. Each PC keeps its own history, so two PCs never mix.
// cell of an hour: [minutes, cpu sum, cpu peak, gpu sum, gpu peak, memory sum, memory peak, hottest SSD]. Sums are of the average of each minute; -1 = not available.
// temps, beside days and in the same shape: the hottest [processor, video card, memory] of each hour, in °C. Apart, so older versions keep reading the cells.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const V = 1, KEEP = 366, ID = /^[0-9a-f]{24}$/, CLEAR = /^\d{4}-\d\d-\d\d \d\d$/, at_ = (d, h) => `${d} ${two(h)}`, DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, INDEX = 'whisk|pcs';
const two = (n) => String(n).padStart(2, '0'), dayKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, dateOf = (k) => { const [y, m, d = 1] = k.split('-').map(Number); return new Date(y, m - 1, d); };
// tz: the PC's time zone in minutes east of UTC. Its hours are written in its own local time.
const TZ = (n) => Number.isInteger(n) && Math.abs(n) <= 840, tzHere = () => -new Date().getTimezoneOffset();
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const TOP = [60, 6000, 100, 6000, 100, 6000, 100, 130];
const cellOk = (c) => Array.isArray(c) && c.length === 8 && c[0] > 0 && c.every((n, i) => Number.isInteger(n) && n >= -1 && n <= TOP[i]);
const heatOk = (c) => Array.isArray(c) && c.length === 3 && c.every((n) => Number.isInteger(n) && n >= -1 && n <= 130) && c.some((n) => n >= 0);
const blank = () => ({ v: V, me: '', pcs: {}, seen: {} });
// Merges days: of each hour the fuller record stays. Only the PC itself writes, so this never adds twice.
function joinDays(into, from, clear = '', top = '') { for (const [d, h] of Object.entries(obj(from))) { if (!DAY.test(d)) continue; for (const [k, c] of Object.entries(obj(h))) if (/^(1?\d|2[0-3])$/.test(k) && cellOk(c) && at_(d, k) > clear && (!top || at_(d, k) <= top)) { const o = (into[d] ||= {}); if (!o[k] || c[0] > o[k][0]) o[k] = c.slice(); } } return into; }
// Of each hour the hottest stays, so merging twice changes nothing.
function joinHeat(into, from, clear = '', top = '') { for (const [d, h] of Object.entries(obj(from))) { if (!DAY.test(d)) continue; for (const [k, c] of Object.entries(obj(h))) if (/^(1?\d|2[0-3])$/.test(k) && heatOk(c) && at_(d, k) > clear && (!top || at_(d, k) <= top)) { const o = (into[d] ||= {}); o[k] = o[k] ? o[k].map((n, i) => Math.max(n, c[i])) : c.slice(); } } return into; }
const pcOf = (p) => ({ name: String(p.name || '').slice(0, 60), clear: CLEAR.test(p.clear) ? p.clear : '', at: Number.isFinite(p.at) ? p.at : 0, ...(TZ(p.tz) ? { tz: p.tz } : {}), days: joinDays({}, p.days, CLEAR.test(p.clear) ? p.clear : ''), temps: joinHeat({}, p.temps, CLEAR.test(p.clear) ? p.clear : '') });
function clean(j) { if (!j || j.v !== V) return null; const b = blank(); b.me = ID.test(j.me) ? j.me : ''; for (const [id, p] of Object.entries(obj(j.pcs))) if (ID.test(id) && p) b.pcs[id] = pcOf(p); b.seen = obj(j.seen); b.loose = j.loose === true; b.hold = CLEAR.test(j.hold) ? j.hold : ''; b.drop = Array.isArray(j.drop) ? j.drop.filter((x) => ID.test(x)) : []; b.srv = Number.isFinite(j.srv) ? j.srv : 0; b.pend = Object.fromEntries(Object.entries(obj(j.pend)).filter(([id, x]) => ID.test(id) && x && Number.isFinite(x.at) && CLEAR.test(x.clear) && (x.base === '' || CLEAR.test(x.base)))); b.born = CLEAR.test(j.born) ? j.born : ''; b.owner = typeof j.owner === 'string' ? j.owner : ''; return b; }
function load(file) { for (const f of [file, file + '.bak']) try { const b = clean(JSON.parse(fs.readFileSync(f, 'utf8'))); if (b) return b; } catch { /* try the backup */ } return blank(); }
function save(file, b) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(b)); try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch { /* optional */ } fs.renameSync(file + '.tmp', file); }
const here = (b, id, name) => { if (id) b.me = id; const p = (b.pcs[b.me] ||= { name: '', clear: '', at: 0, days: {}, temps: {} }); if (name) p.name = name; p.tz = tzHere(); return p; };

// Readings of a few seconds become one minute, and each minute goes into its hour.
// An hour that repeats (clocks going back) can't hold more than 60 minutes: from then on each minute joins the average and peaks of the 60.
function meter() {
  let l = []; const over = new Map(); // minutes past 60 in an hour, while the app runs
  return {
    add(r) { l.push(r); },
    minute(b, at = Date.now()) {
      const got = l; l = []; if (!got.length || !b.me) return null;
      const avg = (k) => { const v = got.map((r) => r[k]).filter((n) => n >= 0); return v.length ? Math.round(v.reduce((s, n) => s + n, 0) / v.length) : -1; }, hot = Math.max(-1, ...got.map((r) => (r.ssd ? r.ssd.c : -1)));
      const now = new Date(at), h = ((b.pcs[b.me].days[dayKey(now)] ||= {})), k = now.getHours(), c = (h[k] ||= [0, 0, -1, 0, -1, 0, -1, -1]), key = at_(dayKey(now), k), e = c[0] >= 60 ? (over.get(key) || 0) + 1 : 0;
      if (e) over.set(key, e); else c[0]++;
      for (const [i, n] of [[1, avg('cpu')], [3, avg('gpu')], [5, avg('mem')]]) if (n >= 0) { const s = Math.max(0, c[i]); c[i] = Math.min(TOP[i], e ? Math.round((s * (59 + e) + 60 * n) / (60 + e)) : s + n); c[i + 1] = Math.max(c[i + 1], n); } c[7] = Math.max(c[7], hot);
      const heat = ['cpu', 'gpu', 'mem'].map((x) => Math.max(-1, ...got.map((r) => (r.temps && r.temps[x] ? r.temps[x].c : -1)))); if (heat.some((n) => n >= 0)) joinHeat((b.pcs[b.me].temps ||= {}), { [dayKey(now)]: { [k]: heat } }); return c;
    },
  };
}
// Drops the hours up to the one in which the person deleted the history.
const trim = (p, gone) => { for (const o of [p.days, p.temps || {}]) for (const [d, h] of Object.entries(o)) { for (const k of Object.keys(h)) if (gone(at_(d, k))) delete h[k]; if (!Object.keys(h).length) delete o[d]; } };
function cut(p) { if (p.clear) trim(p, (x) => x <= p.clear); }
// Drops the hours after top.
function later(p, top) { if (top) trim(p, (x) => x > top); }
// A deletion made with the clock ahead would erase everything until that date: it becomes a deletion of now.
const hourOf = (d) => at_(dayKey(d), d.getHours()), tame = (b, now) => { const lim = hourOf(new Date(now.getTime() + 26 * 3600e3)); for (const p of Object.values(b.pcs)) if (p.clear > lim) p.clear = hourOf(now); };
function prune(b, now = new Date()) { since(b); if (!b.owner || +now >= b.srv) tame(b, now); const k = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - KEEP)); for (const p of Object.values(b.pcs)) { trim(p, (x) => x < k); cut(p); } }
const lastOf = (p) => Object.entries(p.days).flatMap(([d, h]) => Object.keys(h).map((k) => at_(d, k))).sort().pop() || '';
// Which PCs could be this one before the format: the ones that stopped before this one began. One still in use is another PC.
const olds = (b) => Object.entries(b.pcs).filter(([id, p]) => id !== b.me && Object.keys(p.days).length && (!b.born || lastOf(p) <= b.born)).map(([id, p]) => ({ id, name: p.name, last: lastOf(p).slice(0, 10), days: Object.keys(p.days).length }));
// PC without a board number: the person tells which one in the account it is. '' = none of them, it is a new PC.
function adopt(b, id) {
  b.loose = false; if (!id || id === b.me || !b.pcs[id]) return false; const old = b.pcs[b.me], p = b.pcs[id]; joinDays(p.days, old.days, p.clear); joinHeat((p.temps ||= {}), old.temps, p.clear); p.name = old.name; p.at = Date.now();
  b.me = id; old.days = {}; old.temps = {}; old.clear = at_(dayKey(new Date()), 23); return true;
}
// The hour of a moment in that PC's own clock, so a deletion made in another time zone cuts the same moment.
const hourFor = (b, id, ms) => { const z = id === b.me ? undefined : b.pcs[id].tz; if (!TZ(z)) return hourOf(new Date(ms)); const d = new Date(ms + z * 60e3); return at_(d.toISOString().slice(0, 10), d.getUTCHours()); };
// Deletes one PC's history. It starts again in the next hour. The moment travels, so the other copies delete theirs too.
// With the clock behind, what counts is the newest moment known: the newest hour there was, or the server's time at the last copy.
// pend: the next copy with the server's time moves it to the hour it really happened.
function clear(b, id, now = new Date()) {
  const p = b.pcs[id]; if (!p) return false; const base = [lastOf(p), b.srv ? hourFor(b, id, b.srv) : ''].sort().pop(), t = hourFor(b, id, +now);
  if (id !== b.me) b.drop = [...new Set([...(b.drop || []), id])]; p.days = {}; p.temps = {}; p.clear = base > t ? base : t; p.at = now.getTime(); b.pend = { ...b.pend, [id]: { at: +now, base, clear: p.clear } }; return true;
}
// Offline deletions, once the server's time is known: the clock's error is taken out, and none can be later than now.
// On this PC, an hour measured since then came after it too.
const msOf = (k) => { const [d, h] = k.split(' '), x = dateOf(d); x.setHours(+h); return +x; }, firstOf = (p) => Object.entries(p.days).flatMap(([d, h]) => Object.keys(h).map((k) => at_(d, k))).sort()[0] || '';
function settle(b, srv, now) {
  for (const [id, x] of Object.entries(b.pend || {})) {
    const p = b.pcs[id]; if (!p || p.clear !== x.clear) continue; let c = hourFor(b, id, Math.min(x.at + (srv - now), srv)); const f = id === b.me ? firstOf(p) : '';
    if (f && f <= c) c = hourOf(new Date(msOf(f) - 3600e3)); p.clear = c > x.base ? c : x.base; cut(p);
  }
  b.pend = {};
}
// Even offline: an hour this PC measured after its own deletion, but before the deletion's moment, means the clock was ahead then.
// The deletion moves back to just before it, never before what existed when it was made.
function since(b) { const p = b.pcs[b.me], x = (b.pend || {})[b.me]; if (!p || !x || p.clear !== x.clear) return; const f = firstOf(p); if (!f || f > p.clear) return; const c = hourOf(new Date(msOf(f) - 3600e3)); p.clear = x.clear = c > x.base ? c : x.base; }

const START = { day: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()), week: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()), month: (d) => new Date(d.getFullYear(), d.getMonth(), 1), year: (d) => new Date(d.getFullYear(), 0, 1) };
const step = (k, d, n) => (k === 'day' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + n) : k === 'week' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * n) : k === 'month' ? new Date(d.getFullYear(), d.getMonth() + n, 1) : new Date(d.getFullYear() + n, 0, 1));
const box = () => ({ min: 0, s: [0, 0, 0], n: [0, 0, 0], top: [-1, -1, -1], hot: -1, heat: [-1, -1, -1] });
function put(x, c) { x.min += c[0]; for (let i = 0; i < 3; i++) if (c[2 + 2 * i] >= 0) { x.s[i] += c[1 + 2 * i]; x.n[i] += c[0]; x.top[i] = Math.max(x.top[i], c[2 + 2 * i]); } x.hot = Math.max(x.hot, c[7]); }
const show = (x) => ({ min: x.min, hot: x.hot, heat: { cpu: x.heat[0], gpu: x.heat[1], mem: x.heat[2] }, ...Object.fromEntries(['cpu', 'gpu', 'mem'].map((k, i) => [k, x.n[i] ? { avg: Math.round(x.s[i] / x.n[i]), top: x.top[i] } : null])) });
// Bars of a day (hours), week and month (days) or year (months), with average and peak of each.
function period(b, id, kind, at = '', now = new Date()) {
  if (!Object.hasOwn(START, kind)) kind = 'day'; const days = (b.pcs[id] || { days: {} }).days, start = START[kind], cur = start(now), first = Object.keys(days).sort()[0]; let min = first ? start(dateOf(first)) : cur; if (min > cur) min = cur;
  let s = DAY.test(at) ? start(dateOf(at)) : cur; if (s > cur) s = cur; if (s < min) s = min; const end = step(kind, s, 1), bars = new Map(), all = box(), today = dayKey(now);
  if (kind === 'day') for (let h = 0; h < 24; h++) bars.set(String(h), { date: dayKey(s), hour: h, x: box(), now: dayKey(s) === today && h === now.getHours(), future: dayKey(s) === today && h > now.getHours() });
  else for (let d = s; d < end; d = kind === 'year' ? step('month', d, 1) : step('day', d, 1)) { const k = kind === 'year' ? dayKey(d).slice(0, 7) : dayKey(d), n = today.slice(0, k.length); bars.set(k, { date: k, x: box(), now: k === n, future: k > n }); }
  const from = dayKey(s), to = dayKey(step('day', end, -1)); let hot = null;
  for (const [d, h] of Object.entries(days)) if (d >= from && d <= to) for (const [k, c] of Object.entries(h)) { put(all, c); put(bars.get(kind === 'day' ? k : kind === 'year' ? d.slice(0, 7) : d).x, c); if (c[7] >= 0 && (!hot || c[7] > hot.c)) hot = { c: c[7], date: d, hour: +k }; }
  for (const [d, h] of Object.entries((b.pcs[id] || {}).temps || {})) if (d >= from && d <= to) for (const [k, c] of Object.entries(h)) { const bar = bars.get(kind === 'day' ? k : kind === 'year' ? d.slice(0, 7) : d); for (const x of [all, bar && bar.x]) if (x) x.heat = x.heat.map((n, i) => Math.max(n, c[i])); }
  return { kind, id, from, to, prev: s > min ? dayKey(step(kind, s, -1)) : '', next: s < cur ? dayKey(step(kind, s, 1)) : '', bars: [...bars.values()].map(({ x, ...r }) => ({ ...r, ...show(x) })), all: show(all), hot, since: first || '' };
}

// ---- account. docs: { list(), get(name), put(name, base, data), name(label) }. One file per PC and month, plus the list of PCs. Everything is encrypted before leaving.
const pack = (o) => zlib.deflateRawSync(Buffer.from(JSON.stringify({ v: V, app: 'whisk', ...o })), { level: 9 });
const unpack = (d) => { const o = JSON.parse(zlib.inflateRawSync(d, { maxOutputLength: 8 << 20 })); if (o.v !== V || o.app !== 'whisk') throw new Error('format'); return o; };
const months = (now, n = 13, skip = 0) => Array.from({ length: n }, (_, i) => i + skip).map((i) => dayKey(new Date(now.getFullYear(), now.getMonth() - i, 1)).slice(0, 7));
const monthDays = (p, m, o = p.days) => Object.fromEntries(Object.entries(o || {}).filter(([d]) => d.startsWith(m)).sort());
const listOf = (b) => Object.fromEntries(Object.entries(b.pcs).sort().map(([id, p]) => [id, { name: p.name, clear: p.clear, at: p.at, ...(TZ(p.tz) ? { tz: p.tz } : {}) }]));
function joinList(b, list) { for (const [id, q] of Object.entries(obj(list))) { if (!ID.test(id) || !q) continue; const n = pcOf({ ...q, days: {} }), p = (b.pcs[id] ||= { ...n, days: {} }); if (n.at > p.at && id !== b.me) p.name = n.name; if (id !== b.me && TZ(n.tz)) p.tz = n.tz; p.at = Math.max(p.at, n.at); if (n.clear > p.clear) { p.clear = n.clear; cut(p); } } }
// ram: { month(m), join(data, clear) }, what was freed by program on this PC.
async function sync(b, docs, now = new Date(), ram = null) {
  const l = await docs.list(); if (l.error) return { error: l.error }; if (l.now && Math.abs(l.now - now) > 2 * 3600e3) return { error: 'clock' }; if (l.now) { b.srv = l.now; settle(b, l.now, +now); } tame(b, now); // dates decide what is deleted: with a wrong clock nothing is sent
  // Hours later than now were measured with the clock ahead. Only with the clock confirmed by the server, so a clock behind never erases real hours.
  const t = Math.max(+now, l.now || 0), top = (id) => (!l.now ? '' : id === b.me || TZ(b.pcs[id].tz) ? hourFor(b, id, t + 2 * 3600e3) : hourOf(new Date(t + 26 * 3600e3)));
  for (const [id, p] of Object.entries(b.pcs)) later(p, top(id));
  if (b.owner !== l.owner) { const other = !!b.owner; b.owner = l.owner; b.seen = {}; if (other) { b.hold = hourOf(now); b.drop = []; for (const id of Object.keys(b.pcs)) if (id !== b.me) delete b.pcs[id]; } } // another account: the other PCs were not of this person, and what this PC measured before is not sent to it
  let got = 0, sent = 0;
  // Brings, merges and sends back only if something is missing there. mine: this PC is the one that writes it.
  async function both(label, mine, take, make) {
    const n = docs.name(label), tag = l.tags[n] || ''; const s = b.seen[n]; if (!tag && !mine) return ''; const text = () => hash(JSON.stringify(make(null)));
    if (s && s.tag === tag && (!mine || s.text === text())) return '';
    for (let i = 0; i < 6; i++) {
      let r = { rev: 0 }, there = '', old = null; if (tag || i) { r = await docs.get(n); if (r.error) return r.error; if (r.rev) { let o; try { o = unpack(r.data); } catch { return 'damaged'; } take(o); got++; old = o.data; there = JSON.stringify(old); } }
      const data = make(old); if (there === JSON.stringify(data) || !mine) { b.seen[n] = { tag: r.tag || '', text: text() }; return ''; }
      if (label !== INDEX && !Object.keys(data.days || data).filter((k) => k !== 't').length) { if (r.rev) { const x = await docs.remove(n); if (x && x.error) return x.error; sent++; } delete b.seen[n]; return ''; } // deleted: no empty file stays there
      const x = await docs.put(n, r.rev || 0, pack({ data })); if (!x.error) { b.seen[n] = { tag: x.tag, text: text() }; sent++; return ''; } if (x.error !== 'newer') return x.error;
    }
    return 'newer';
  }
  const before = (b.pcs[b.me] || {}).clear; let e = await both(INDEX, true, (o) => joinList(b, o.data), () => listOf(b)); if (e) return { error: e, got, sent };
  if (ram && b.pcs[b.me].clear !== before) ram.cut(b.pcs[b.me].clear);
  const gone = async (labels) => { for (const x of labels) { const n = docs.name(x); if (!l.tags[n]) continue; const r = await docs.remove(n); if (r && r.error) return r.error; delete b.seen[n]; delete l.tags[n]; } return ''; }, two2 = (id, ms) => ms.flatMap((m) => [`whisk|${id}|${m}`, `whisk|ram|${id}|${m}`]);
  for (const id of b.drop || []) { e = await gone(months(now).map((m) => `whisk|ram|${id}|${m}`)); if (e) return { error: e, got, sent }; } b.drop = [];
  if (l.now) for (const id of Object.keys(b.pcs)) { e = await gone(two2(id, months(now, 18, 13))); if (e) return { error: e, got, sent }; } // older than a year: leaves the account too
  const after = (days) => (b.hold ? Object.fromEntries(Object.entries(days).map(([d, h]) => [d, Object.fromEntries(Object.entries(h).filter(([k]) => at_(d, k) > b.hold))]).filter(([, h]) => Object.keys(h).length)) : days), sorted = (o) => Object.fromEntries(Object.entries(o).sort()), month = (days, t) => (Object.keys(t).length ? { ...days, t } : days); // t: the temperatures, a key older versions skip
  for (const [id, p] of Object.entries(b.pcs)) for (const m of months(now)) { const me = id === b.me, there = !!l.tags[docs.name(`whisk|${id}|${m}`)], mine = me ? there || Object.keys(after(monthDays(p, m))).length > 0 : there && p.clear.slice(0, 7) >= m; e = await both(`whisk|${id}|${m}`, mine, (o) => { joinDays(p.days, o.data, p.clear, top(id)); joinHeat((p.temps ||= {}), obj(o.data).t, p.clear, top(id)); }, (old) => (me ? month(sorted(joinDays(after(monthDays(p, m)), old, p.clear, top(id))), sorted(joinHeat(after(monthDays(p, m, p.temps || {})), obj(old).t, p.clear, top(id)))) : monthDays(p, m))); if (e) return { error: e, got, sent }; }
  const quiet = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 62)).slice(0, 7), hold = b.hold || '', cl = b.pcs[b.me].clear;
  if (ram) for (const m of months(now)) { const l1 = `whisk|ram|${b.me}|${m}`, n = docs.name(l1), has = !!l.tags[n]; if (has && m < quiet && (b.seen[n] || {}).tag === l.tags[n] && cl.slice(0, 7) < m) continue; // old months no longer change
    e = await both(l1, has || Object.keys(ram.month(m, hold).days).length > 0, (o) => ram.join(o.data, cl), (old) => (old && hold ? ram.unite(old, m, hold, cl) : ram.month(m, hold))); if (e) return { error: e, got, sent }; }
  prune(b, now); return { got, sent };
}
const hash = (t) => require('crypto').createHash('sha256').update(t).digest('hex').slice(0, 16);
module.exports = { adopt, olds, hourOf, load, save, here, meter, prune, clear, period, sync, joinDays, pack, unpack, dayKey };
