// What was freed, by day, hour and program, and the memory graph. Stays on this PC only. Sizes are kept in KB.
// days: { 'YYYY-MM-DD': { n, disk, h: { hour: { id: KB } } } }   recent days, in full
//       { n, disk, a: { id: KB }, t: { hour: KB } }              older days, merged: programs and hours apart
// months: { 'YYYY-MM': same as a merged day }
const fs = require('fs'), path = require('path');
const two = (n) => String(n).padStart(2, '0'), dayKey = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const dateOf = (k) => { const [y, m = 1, d = 1] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const blank = () => ({ v: 1, since: '', apps: {}, days: {}, months: {}, mem: [], marks: [] });
const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {}), pos = (n) => (Number.isFinite(n) && n > 0 ? n : 0);
function clean(j) {
  const b = blank(); if (!j || j.v !== 1) return null;
  b.since = /^\d{4}-\d\d-\d\d$/.test(j.since) ? j.since : '';
  for (const [id, a] of Object.entries(obj(j.apps))) if (a && typeof a.name === 'string') b.apps[id] = { name: a.name.slice(0, 80), path: typeof a.path === 'string' ? a.path : '' };
  const cell = (c) => Object.fromEntries(Object.entries(obj(c)).filter(([, n]) => pos(n)));
  for (const [box, re] of [['days', /^\d{4}-\d\d-\d\d$/], ['months', /^\d{4}-\d\d$/]]) for (const [k, raw] of Object.entries(obj(j[box]))) if (re.test(k)) {
    const d = obj(raw);
    const e = { n: pos(d.n), disk: pos(d.disk) }; if (d.h) e.h = Object.fromEntries(Object.entries(obj(d.h)).filter(([h]) => +h >= 0 && +h < 24).map(([h, c]) => [h, cell(c)])); else { e.a = cell(d.a); e.t = Object.fromEntries(Object.entries(cell(d.t)).filter(([h]) => +h >= 0 && +h < 24)); } b[box][k] = e;
  }
  const pts = (l) => (Array.isArray(l) ? l.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) : []);
  b.mem = pts(j.mem).slice(-1500); b.marks = pts(j.marks).slice(-300); return b;
}
function load(file) { for (const f of [file, file + '.bak']) { try { const b = clean(JSON.parse(fs.readFileSync(f, 'utf8'))); if (b) return b; } catch { /* try the backup; without one, start empty */ } } return blank(); }
function save(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(data));
  try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch { /* the backup is optional */ } fs.renameSync(file + '.tmp', file);
}
const dayOf = (data, now) => { const k = dayKey(now); if (!data.since) data.since = k; const d = data.days[k] || (data.days[k] = { n: 0, disk: 0, h: {} }); if (!d.h) d.h = {}; return d; };
// apps: [{ id, name, path, bytes }], already without what came back.
function add(data, { at = Date.now(), apps = [], count = true } = {}) {
  const now = new Date(at), d = dayOf(data, now), h = now.getHours(), c = d.h[h] || (d.h[h] = {}); let sum = 0;
  for (const a of apps) { const kb = Math.round(a.bytes / 1024); if (kb <= 0) continue; c[a.id] = (c[a.id] || 0) + kb; sum += kb; data.apps[a.id] = { name: a.name, path: a.path }; }
  if (!Object.keys(c).length) delete d.h[h];
  if (count && sum >= 1024) d.n++; if (sum >= 1024) data.marks.push([Math.round(at / 60e3), sum]); data.marks = data.marks.slice(-300); return sum * 1024;
}
const addDisk = (data, bytes, at = Date.now()) => { if (bytes > 0) dayOf(data, new Date(at)).disk += Math.round(bytes / 1024); };
// If the clock went back, what is in the future is dropped.
function sample(data, pct, at = Date.now()) { const m = Math.round(at / 60e3), l = data.mem; while (l.length && l[l.length - 1][0] > m + 2) l.pop(); if (l.length && l[l.length - 1][0] >= m) return; l.push([m, pct]); while (l.length && l[0][0] < m - 24 * 60) l.shift(); }
const sumOf = (c) => Object.values(c || {}).reduce((s, n) => s + n, 0), dayKb = (d) => (d ? (d.h ? Object.values(d.h).reduce((s, c) => s + sumOf(c), 0) : sumOf(d.a)) : 0);
const today = (data, now = new Date()) => { const d = data.days[dayKey(now)]; return { bytes: dayKb(d) * 1024, n: d ? d.n : 0 }; };
const merged = (d) => { if (!d.h) return d; const o = { n: d.n, disk: d.disk, a: {}, t: {} }; for (const [h, c] of Object.entries(d.h)) for (const [id, kb] of Object.entries(c)) { o.a[id] = (o.a[id] || 0) + kb; o.t[h] = (o.t[h] || 0) + kb; } return o; };
// After two months a day keeps programs and hours apart; after 13 months, days become months.
function prune(data, now = new Date(), { full = 62, keep = 400 } = {}) {
  const lim = (n) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n)), f = lim(full), k0 = lim(keep).slice(0, 7);
  for (const [k, d] of Object.entries(data.days)) {
    if (k.slice(0, 7) < k0) { const m = data.months[k.slice(0, 7)] || (data.months[k.slice(0, 7)] = { n: 0, disk: 0, a: {}, t: {} }), o = merged(d); m.n += o.n; m.disk += o.disk; for (const b of ['a', 't']) for (const [i, kb] of Object.entries(o[b])) m[b][i] = (m[b][i] || 0) + kb; delete data.days[k]; }
    else if (k < f && d.h) data.days[k] = merged(d);
  }
  const used = new Set(); for (const box of [data.days, data.months]) for (const d of Object.values(box)) for (const c of d.h ? Object.values(d.h) : [d.a]) for (const id of Object.keys(c || {})) used.add(id);
  for (const id of Object.keys(data.apps)) if (!used.has(id)) delete data.apps[id];
}
const START = { week: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()), month: (d) => new Date(d.getFullYear(), d.getMonth(), 1), year: (d) => new Date(d.getFullYear(), 0, 1) };
const step = (kind, d, n) => (kind === 'week' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * n) : kind === 'month' ? new Date(d.getFullYear(), d.getMonth() + n, 1) : new Date(d.getFullYear() + n, 0, 1));
// at: any day in the period ('' = now). Out of range falls back to the nearest one.
function period(data, kind, at = '', now = new Date()) {
  if (!Object.hasOwn(START, kind)) kind = 'week';
  const start = START[kind], cur = start(now), first = [...Object.keys(data.days), ...(kind === 'week' ? [] : Object.keys(data.months))].sort()[0]; let min = first ? start(dateOf(first)) : cur; if (min > cur) min = cur;
  let s = /^\d{4}-\d\d-\d\d$/.test(at) ? start(dateOf(at)) : cur; if (s > cur) s = cur; if (s < min) s = min;
  const end = step(kind, s, 1), from = dayKey(s), to = dayKey(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1)), t0 = dayKey(now), bars = new Map();
  for (let d = s; d < end; d = kind === 'year' ? step('month', d, 1) : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) { const k = kind === 'year' ? dayKey(d).slice(0, 7) : dayKey(d), n = t0.slice(0, k.length); bars.set(k, { date: k, kb: 0, by: {}, future: k > n, now: k === n }); }
  const hours = Array.from({ length: 24 }, () => ({ kb: 0, by: {} })), apps = new Map(); let n = 0, disk = 0;
  const app = (id) => apps.get(id) || apps.set(id, { id, kb: 0, h: {} }).get(id), plus = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  const take = (d, bar) => {
    n += d.n; disk += d.disk;
    if (d.h) for (const [h, c] of Object.entries(d.h)) for (const [id, kb] of Object.entries(c)) { const a = app(id); a.kb += kb; plus(a.h, h, kb); hours[h].kb += kb; plus(hours[h].by, id, kb); bar.kb += kb; plus(bar.by, id, kb); }
    else { for (const [id, kb] of Object.entries(d.a)) { app(id).kb += kb; bar.kb += kb; plus(bar.by, id, kb); } for (const [h, kb] of Object.entries(d.t)) hours[h].kb += kb; }
  };
  for (const [k, d] of Object.entries(data.days)) if (k >= from && k <= to) take(d, bars.get(kind === 'year' ? k.slice(0, 7) : k));
  let whole = false; if (kind !== 'week') for (const [k, d] of Object.entries(data.months)) if (k >= from.slice(0, 7) && k <= to.slice(0, 7)) { whole = kind === 'month'; take(d, bars.get(k) || { kb: 0, by: {} }); }
  const used = hours.map((h, i) => ({ h: i, kb: h.kb })).filter((h) => h.kb > 0).sort((a, b) => b.kb - a.kb);
  const list = [...apps.values()].sort((a, b) => b.kb - a.kb).map((a) => ({ ...a, name: (data.apps[a.id] || {}).name || a.id, path: (data.apps[a.id] || {}).path || '', best: Object.entries(a.h).sort((x, y) => y[1] - x[1]).map(([h]) => +h)[0] }));
  let all = 0; for (const b of ['days', 'months']) for (const d of Object.values(data[b])) all += dayKb(d);
  return { kind, from, to, now: +s === +cur, prev: s > min ? dayKey(step(kind, s, -1)) : '', next: s < cur ? dayKey(step(kind, s, 1)) : '', bars: [...bars.values()], hours, kb: list.reduce((t, a) => t + a.kb, 0), n, disk, apps: list, whole,
    most: used.length ? used[0].h : -1, least: used.length > 2 ? used[used.length - 1].h : -1, all, since: data.since };
}
// ---- copy in the account: one month at a time, only names. Of each number the largest stays, so sending or bringing twice never adds twice.
// after: 'YYYY-MM-DD HH', only the days after that one (the account changed there).
function monthOf(data, m, after = '') {
  const days = {}, apps = {}; for (const [k, d] of Object.entries(data.days).sort()) if (k.startsWith(m) && k > after.slice(0, 10)) { days[k] = d; for (const c of d.h ? Object.values(d.h) : [d.a]) for (const id of Object.keys(c || {})) apps[id] = (data.apps[id] || { name: id }).name; }
  return { days, apps: Object.fromEntries(Object.entries(apps).sort()) };
}
const most = (into, from) => { for (const [k, n] of Object.entries(from || {})) into[k] = Math.max(into[k] || 0, n); return into; };
// clear: 'YYYY-MM-DD HH', the moment in which the person deleted everything.
function joinMonth(data, got, clear = '') {
  const g = clean({ v: 1, days: obj(got).days, apps: Object.fromEntries(Object.entries(obj(obj(got).apps)).map(([id, name]) => [id, { name, path: '' }])) });
  for (const [k, d] of Object.entries(g.days)) {
    if (clear && k < clear.slice(0, 10)) continue; if (clear && k === clear.slice(0, 10)) { if (!d.h) continue; for (const h of Object.keys(d.h)) if (+h <= +clear.slice(11)) delete d.h[h]; if (!Object.keys(d.h).length) continue; }
    const o = data.days[k]; if (!o) { data.days[k] = d; continue; }
    o.n = Math.max(o.n, d.n); o.disk = Math.max(o.disk, d.disk);
    if (o.h && d.h) for (const [h, c] of Object.entries(d.h)) o.h[h] = most(o.h[h] || {}, c); else if (d.h) { const t = merged(d); if (dayKb(o) <= sumOf(t.a)) data.days[k] = d; } else if (!o.h) { most(o.a, d.a); most(o.t, d.t); }
  }
  for (const [id, a] of Object.entries(g.apps)) data.apps[id] ||= a; const f = Object.keys(data.days).sort()[0]; if (f && (!data.since || f < data.since)) data.since = f; return data;
}
const unite = (data, there, m, after, clear) => { const b = blank(); joinMonth(b, there, clear); joinMonth(b, monthOf(data, m, after), clear); return monthOf(b, m); };
const wipe = (data) => Object.assign(data, blank());
// Deleted from another PC: drops what was here up to that moment.
function cut(data, clear) {
  const day = clear.slice(0, 10), hour = +clear.slice(11), min = dateOf(day).setHours(hour + 1) / 60e3;
  for (const k of Object.keys(data.days)) if (k < day) delete data.days[k]; else if (k === day) { const d = data.days[k]; for (const h of Object.keys(d.h || {})) if (+h <= hour) delete d.h[h]; d.n = Object.keys(d.h || {}).length; d.disk = 0; if (!d.n) delete data.days[k]; }
  for (const k of Object.keys(data.months)) if (k <= day.slice(0, 7)) delete data.months[k]; data.marks = data.marks.filter((m) => m[0] >= min); data.since = Object.keys(data.days).sort()[0] || '';
}
module.exports = { cut, unite, monthOf, joinMonth, wipe, blank, load, save, add, addDisk, sample, today, prune, period, dayKey };
