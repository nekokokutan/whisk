const { test } = require('node:test'), A = require('assert'), U = require('../src/core/uso'), S = require('../src/core/saude');
const P1 = 'a'.repeat(23) + '1', P2 = 'b'.repeat(23) + '2', NOW = new Date(2026, 11, 22, 15, 30);
const cell = (m, c = 20) => [m, m * c, c + 10, m * 5, 40, m * 50, 60, 48];
function cloud(owner = 'x', now = 0) { const v = new Map(); let t = 0; return { v, docs: { name: (l) => 'w' + l, async list() { return { owner, now, tags: Object.fromEntries([...v].map(([k, x]) => [k, x.tag])) }; }, async remove(n) { v.delete(n); return {}; }, async get(n) { const x = v.get(n); return x ? { ...x } : { rev: 0 }; }, async put(n, base, data) { const x = v.get(n); if ((x ? x.rev : 0) !== base) return { error: 'newer' }; const y = { rev: base + 1, tag: `${base + 1}.${++t}`, data }; v.set(n, y); return y; } } }; }
const book = (id, name, days = {}) => { const b = U.load('Z:/nao/existe.json'); U.here(b, id, name); b.pcs[id].days = days; return b; };
test('readings become minutes and hours, average and peak', () => {
  const b = book(P1, 'Casa'), m = U.meter(); for (const c of [10, 30]) m.add({ cpu: c, gpu: -1, mem: 50, ssd: { c: 47 } }); m.minute(b, NOW); m.add({ cpu: 60, gpu: 80, mem: 52, ssd: null }); m.minute(b, NOW);
  const r = U.period(b, P1, 'day', '', NOW), h = r.bars[15]; A.equal(h.min, 2); A.deepEqual(h.cpu, { avg: 40, top: 60 }); A.deepEqual(h.gpu.top, 80); A.equal(h.hot, 47); A.equal(r.bars.length, 24); A.ok(r.bars[16].future); A.equal(m.minute(b, NOW), null);
});
test('no video card reading: says it does not know instead of zero', () => { const b = book(P1, 'x'), m = U.meter(); m.add({ cpu: 5, gpu: -1, mem: 5, ssd: null }); m.minute(b, NOW); A.equal(U.period(b, P1, 'week', '', NOW).all.gpu, null); });
test('formatted PC: the history comes back, and the new hours join', async () => {
  const c = cloud(), a = book(P1, 'Casa', { '2026-11-03': { 9: cell(60) }, '2026-12-22': { 10: cell(30) } }); A.deepEqual(await U.sync(a, c.docs, NOW), { got: 0, sent: 3 }); A.deepEqual(await U.sync(a, c.docs, NOW), { got: 0, sent: 0 });
  const n = book(P1, 'DESKTOP-NOVO', { '2026-12-22': { 10: cell(5), 15: cell(20) } }); await U.sync(n, c.docs, NOW);
  A.equal(n.pcs[P1].days['2026-11-03'][9][0], 60); A.equal(n.pcs[P1].days['2026-12-22'][10][0], 30); A.equal(n.pcs[P1].days['2026-12-22'][15][0], 20); A.equal(n.pcs[P1].name, 'DESKTOP-NOVO');
  await U.sync(a, c.docs, NOW); A.equal(a.pcs[P1].days['2026-12-22'][15][0], 20);
});
test('two PCs see each other and never mix', async () => {
  const c = cloud(), a = book(P1, 'Casa', { '2026-12-22': { 10: cell(30, 10) } }), b = book(P2, 'Note', { '2026-12-22': { 10: cell(40, 70) } }); await U.sync(a, c.docs, NOW); await U.sync(b, c.docs, NOW); await U.sync(a, c.docs, NOW);
  for (const x of [a, b]) { A.equal(U.period(x, P1, 'day', '', NOW).all.cpu.avg, 10); A.equal(U.period(x, P2, 'day', '', NOW).all.cpu.avg, 70); A.equal(x.pcs[P2].name, 'Note'); }
});
test('deleted on one PC: gone everywhere and does not come back', async () => {
  const c = cloud(), a = book(P1, 'Casa', { '2026-12-22': { 10: cell(30) } }), b = book(P2, 'Note', { '2026-12-22': { 10: cell(40) } }); await U.sync(a, c.docs, NOW); await U.sync(b, c.docs, NOW); U.clear(b, P1, NOW); await U.sync(b, c.docs, NOW); await U.sync(a, c.docs, NOW); await U.sync(b, c.docs, NOW);
  a.pcs[P1].days['2026-12-22'] = { 16: cell(5) }; await U.sync(a, c.docs, NOW); A.deepEqual(Object.keys(a.pcs[P1].days['2026-12-22']), ['16']); a.pcs[P1].days = {}; A.deepEqual(b.pcs[P1].days, {}); A.deepEqual(Object.keys(U.unpack(c.v.get(`wwhisk|${P1}|2026-12`).data).data['2026-12-22']), ['16']); A.equal(b.pcs[P2].days['2026-12-22'][10][0], 40);
});
test('another account: PCs of the previous one leave', async () => { const a = book(P1, 'Casa', { '2026-12-22': { 10: cell(30) } }), b = book(P2, 'Note'), c = cloud('x'); await U.sync(a, c.docs, NOW); await U.sync(b, c.docs, NOW); A.ok(b.pcs[P1]); await U.sync(b, cloud('y').docs, NOW); A.ok(!b.pcs[P1]); });
test('a year at most, and damaged data stays out', () => { const b = book(P1, 'x', { '2025-12-01': { 1: cell(60) }, '2026-01-05': { 1: cell(60) } }); U.prune(b, NOW); A.deepEqual(Object.keys(b.pcs[P1].days), ['2026-01-05']); A.deepEqual(U.joinDays({}, { '2026-01-01': { 99: cell(1), 3: [1, 2], 4: cell(60) }, lixo: 5 }), { '2026-01-01': { 4: cell(60) } }); });
test('busiest engine, adding the programs of each one', () => A.equal(S.busiest([['pid_1_luid_0x0_0x1_phys_0_eng_0_engtype_3D', 30], ['pid_2_luid_0x0_0x1_phys_0_eng_0_engtype_3D', 25.4], ['pid_1_luid_0x0_0x1_phys_0_eng_3_engtype_Copy', 50]]), 55));
test('board number: blank ones do not count, good ones are scrambled', () => {
  const s = (uuid, serial) => { const one = Buffer.alloc(27); one[0] = 1; one[1] = 27; Buffer.from(uuid, 'hex').copy(one, 8); const two = Buffer.alloc(8); two[0] = 2; two[1] = 8; two[7] = 1; return Buffer.concat([Buffer.alloc(8), one, Buffer.from([0, 0]), two, Buffer.from(serial + '\0\0'), Buffer.from([127, 4, 0, 0, 0, 0])]); };
  A.equal(S.board(s('f'.repeat(32), 'Default string')), ''); A.equal(S.board(s('03000200040005000006000700080009', 'To be filled by O.E.M.')), ''); const x = S.board(s('4c4c4544004b3510805ac7c04f5a3132', 'ABC123')); A.match(x, /^[0-9a-f]{24}$/); A.notEqual(x, S.board(s('4c4c4544004b3510805ac7c04f5a3133', 'ABC123')));
});
test('what each program freed comes back after a format, by name only, and is never added twice', async () => {
  const H = require('../src/core/history'), c = cloud(), old = H.blank(), at = new Date(2026, 11, 22, 10).getTime(), ram = (p) => ({ month: (m) => H.monthOf(p, m), cut: (k) => H.cut(p, k), join: (x, k) => H.joinMonth(p, x, k) });
  H.add(old, { at, apps: [{ id: 'discord', name: 'Discord', path: 'C:\\segredo\\Discord.exe', bytes: 200 * 1048576 }] }); const a = book(P1, 'Casa'); await U.sync(a, c.docs, NOW, ram(old));
  for (const x of c.v.values()) A.ok(!JSON.stringify(U.unpack(x.data)).includes('segredo'));
  const novo = H.blank(), b = book(P1, 'Novo'); for (let i = 0; i < 3; i++) await U.sync(b, c.docs, NOW, ram(novo)); const r = H.period(novo, 'week', '', NOW); A.equal(r.kb, 200 * 1024); A.equal(r.apps[0].name, 'Discord');
  U.clear(b, P1, NOW); H.wipe(novo); await U.sync(b, c.docs, NOW, ram(novo)); await U.sync(a, c.docs, NOW, ram(old)); await U.sync(b, c.docs, NOW, ram(novo)); A.equal(H.period(novo, 'week', '', NOW).kb, 0); A.equal(H.period(old, 'week', '', NOW).kb, 0);
});
test('board without a number: the person chooses the old PC and the history goes on', async () => {
  const c = cloud(), a = book(P1, 'Casa', { '2026-12-01': { 9: cell(60) } }); await U.sync(a, c.docs, NOW); const n = book(P2, 'Novo', { '2026-12-22': { 14: cell(20) } }); n.loose = true; await U.sync(n, c.docs, NOW);
  A.ok(U.adopt(n, P1)); await U.sync(n, c.docs, NOW); A.equal(n.me, P1); A.deepEqual(Object.keys(n.pcs[P1].days).sort(), ['2026-12-01', '2026-12-22']); await U.sync(a, c.docs, NOW); A.equal(a.pcs[P1].days['2026-12-22'][14][0], 20); A.deepEqual(Object.keys((a.pcs[P2] || { days: {} }).days), []);
});
const H2 = require('../src/core/history'), ramOf = (p) => ({ month: (m, a) => H2.monthOf(p, m, a), unite: (t, m, a, k) => H2.unite(p, t, m, a, k), cut: (k) => H2.cut(p, k), join: (x, k) => H2.joinMonth(p, x, k) });
test('another person signs in: what was measured before is not sent, and coming back loses nothing', async () => {
  const x = cloud('x'), y = cloud('y'), b = book(P1, 'Casa', { '2026-12-20': { 9: cell(60) } }), p = H2.blank(); H2.add(p, { at: +new Date(2026, 11, 20, 9), apps: [{ id: 'segredo.exe', name: 'Segredo', path: 'x', bytes: 9e6 }] });
  await U.sync(b, x.docs, NOW, ramOf(p)); await U.sync(b, y.docs, NOW, ramOf(p)); const seen = [...y.v.values()].map((d) => JSON.stringify(U.unpack(d.data))).join(); A.ok(!/Segredo|2026-12-20/.test(seen), seen);
  b.pcs[P1].days['2026-12-23'] = { 10: cell(50) }; const L = new Date(2026, 11, 23, 12); await U.sync(b, y.docs, L, ramOf(p)); A.ok(/2026-12-23/.test([...y.v.values()].map((d) => JSON.stringify(U.unpack(d.data))).join()));
  await U.sync(b, x.docs, L, ramOf(p)); const back = [...x.v.values()].map((d) => JSON.stringify(U.unpack(d.data))).join(); A.ok(/2026-12-20/.test(back) && /Segredo/.test(back)); A.ok(!/2026-12-23/.test(back));
});
test('wrong clock: nothing is sent, a deletion in the future becomes now, a deletion in the past still counts', async () => {
  const c = cloud('x', +NOW), b = book(P1, 'Casa', { '2026-12-22': { 10: cell(30) } }); A.equal((await U.sync(b, c.docs, new Date(2028, 0, 1))).error, 'clock'); await U.sync(b, c.docs, NOW);
  U.clear(b, P1, new Date(2010, 0, 1)); await U.sync(b, c.docs, NOW); A.deepEqual(b.pcs[P1].days, {}); U.clear(b, P1, new Date(2027, 5, 1)); await U.sync(b, c.docs, NOW); b.pcs[P1].days['2026-12-22'] = { 16: cell(9) }; U.prune(b, NOW); A.equal(b.pcs[P1].days['2026-12-22'][16][0], 9);
});
test('deleting an old PC empties it in the account, and what is older than a year leaves', async () => {
  const c = cloud('x', +NOW), a = book(P1, 'Velho', { '2026-11-03': { 9: cell(60) } }), p = H2.blank(); H2.add(p, { at: +new Date(2026, 10, 3, 9), apps: [{ id: 'a', name: 'A', path: '', bytes: 9e6 }] }); await U.sync(a, c.docs, NOW, ramOf(p)); A.equal(c.v.size, 3);
  const b = book(P2, 'Novo'); await U.sync(b, c.docs, NOW); U.clear(b, P1, NOW); await U.sync(b, c.docs, NOW); A.deepEqual([...c.v.keys()], ['wwhisk|pcs']); await U.sync(a, c.docs, NOW, ramOf(p)); A.deepEqual(a.pcs[P1].days, {}); A.equal(c.v.size, 1);
  await c.docs.put('wwhisk|' + P1 + '|2025-08', 0, U.pack({ data: {} })); await U.sync(b, c.docs, NOW); A.equal(c.v.size, 1);
});
test('which PC is this: only the ones that stopped before this one began', () => {
  const b = book(P2, 'Novo', { '2026-12-22': { 15: cell(5) } }); b.born = '2026-12-22 14'; b.pcs[P1] = { name: 'Velho', clear: '', at: 0, days: { '2026-12-20': { 9: cell(9) } } }; const P3 = 'd'.repeat(24); b.pcs[P3] = { name: 'Notebook', clear: '', at: 0, days: { '2026-12-22': { 15: cell(9) } } };
  A.deepEqual(U.olds(b), [{ id: P1, name: 'Velho', last: '2026-12-20', days: 1 }]);
});
test('deleted with the clock ahead, then fixed, offline and with an account: goes on measuring', () => {
  const b = book(P1, 'Casa'); b.owner = 'x'; b.srv = +NOW - 1000; U.clear(b, P1, new Date(2027, 5, 1)); U.prune(b, NOW); b.pcs[P1].days['2026-12-22'] = { 16: cell(9) }; U.prune(b, NOW); A.ok(b.pcs[P1].days['2026-12-22']); 
  U.clear(b, P1, new Date(2010, 0, 1)); const k = b.pcs[P1].clear; U.prune(b, new Date(2010, 0, 1)); A.equal(b.pcs[P1].clear, k, 'clock behind does not weaken the deletion');
});
test('deleting another PC with the clock a day behind: what it measured until the real moment stays deleted', async () => {
  const c = cloud('x', +NOW), a = book(P1, 'Casa', { '2026-12-20': { 10: cell(30) } }), b = book(P2, 'Note'); await U.sync(a, c.docs, NOW); await U.sync(b, c.docs, NOW);
  a.pcs[P1].days['2026-12-22'] = { 14: cell(30) }; await U.sync(a, c.docs, NOW);
  U.clear(b, P1, new Date(2026, 11, 21, 9)); A.equal(b.pcs[P1].clear, '2026-12-22 15'); await U.sync(b, c.docs, NOW); await U.sync(a, c.docs, NOW); await U.sync(b, c.docs, NOW);
  A.deepEqual(a.pcs[P1].days, {}); A.deepEqual(b.pcs[P1].days, {});
});
test('deleted offline with the clock an hour behind: the next copy moves it to the real hour', async () => {
  const c = cloud('x'), srv = { t: +NOW - 5 * 3600e3 }, docs = { ...c.docs, list: async () => ({ ...(await c.docs.list()), now: srv.t }) }, early = new Date(srv.t);
  const a = book(P1, 'Casa', { '2026-12-22': { 10: cell(30) } }), b = book(P2, 'Note'); await U.sync(a, docs, early); await U.sync(b, docs, early);
  Object.assign(a.pcs[P1].days['2026-12-22'], { 14: cell(30), 15: cell(20) }); srv.t = +NOW; await U.sync(a, docs, NOW);
  const late = new Date(+NOW - 3600e3); U.clear(b, P1, late); A.equal(b.pcs[P1].clear, '2026-12-22 14'); await U.sync(b, docs, late); A.equal(b.pcs[P1].clear, '2026-12-22 15');
  await U.sync(a, docs, NOW); A.deepEqual(a.pcs[P1].days, {}); A.deepEqual(U.load('Z:/nao/existe.json').pend, undefined);
});
test('deleted offline with the clock ahead, fixed before the copy: the hours measured since then stay', async () => {
  const c = cloud('x', +NOW), a = book(P1, 'Casa', { '2026-12-22': { 9: cell(30) } }); await U.sync(a, c.docs, NOW);
  U.clear(a, P1, new Date(+NOW + 10 * 3600e3)); a.pcs[P1].days['2026-12-22'] = { 16: cell(20), 17: cell(5) }; const t = new Date(2026, 11, 22, 17, 10);
  const d = { ...c.docs, list: async () => ({ ...(await c.docs.list()), now: +t }) }; await U.sync(a, d, t); A.equal(a.pcs[P1].clear, '2026-12-22 15'); A.deepEqual(Object.keys(a.pcs[P1].days['2026-12-22']), ['16', '17']);
});
test('an offline deletion is kept across a restart until the next copy', () => {
  const f = require('path').join(require('os').tmpdir(), `uso-pend-${process.pid}.json`), b = book(P1, 'Casa', { '2026-12-22': { 9: cell(30) } }); U.clear(b, P1, NOW); U.save(f, b);
  const x = U.load(f); A.deepEqual(x.pend[P1], { at: +NOW, base: '2026-12-22 09', clear: '2026-12-22 15' }); for (const e of ['', '.bak']) require('fs').rmSync(f + e, { force: true });
});
test('PCs in other time zones: a deletion cuts the same moment on both', async () => {
  const z = -NOW.getTimezoneOffset(), pair = async (shift, days) => { const c = cloud('x', +NOW), a = book(P1, 'Longe', { '2026-12-22': days }), b = book(P2, 'Note'); a.pcs[P1].tz = z + shift; await U.sync(a, c.docs, NOW); await U.sync(b, c.docs, NOW); A.equal(b.pcs[P1].tz, z + shift); U.clear(b, P1, NOW); await U.sync(b, c.docs, NOW); await U.sync(a, c.docs, NOW); return { a, b, c }; };
  const east = await pair(180, { 16: cell(30), 17: cell(30) }); A.equal(east.b.pcs[P1].clear, '2026-12-22 18'); A.deepEqual(east.a.pcs[P1].days, {}, 'measured before the deletion, in its own clock');
  const west = await pair(-180, { 11: cell(30) }); A.equal(west.b.pcs[P1].clear, '2026-12-22 12'); west.a.pcs[P1].days['2026-12-22'] = { 13: cell(20), 14: cell(20) }; await U.sync(west.a, west.c.docs, NOW); await U.sync(west.b, west.c.docs, NOW);
  A.deepEqual(Object.keys(west.b.pcs[P1].days['2026-12-22']), ['13', '14'], 'measured after the deletion, in its own clock');
});
test('time zone: each PC writes its own, and a damaged one is ignored', () => { const b = book(P1, 'x'); A.equal(b.pcs[P1].tz, -new Date().getTimezoneOffset()); b.pcs[P2] = { name: 'y', clear: '', at: 0, tz: 9999, days: {} }; A.equal(U.hourOf(NOW), '2026-12-22 15'); U.clear(b, P2, NOW); A.equal(b.pcs[P2].clear, '2026-12-22 15'); });
test('clocks going back: the repeated hour keeps the readings of both, in the same format', () => {
  const b = book(P1, 'Casa'), m = U.meter(), at = new Date(2026, 9, 25, 1, 0); for (const [cpu, ssd] of [[10, 40], [50, 61]]) for (let i = 0; i < 60; i++) { m.add({ cpu, gpu: -1, mem: 30, ssd: { c: ssd } }); m.minute(b, at); }
  const c = b.pcs[P1].days['2026-10-25'][1]; A.equal(c[0], 60); A.equal(c[2], 50); A.equal(c[7], 61); A.equal(Math.round(c[1] / 60), 30); A.equal(Math.round(c[5] / 60), 30);
  A.deepEqual(U.joinDays({}, b.pcs[P1].days), b.pcs[P1].days, 'still a valid hour');
  const h = U.period(b, P1, 'day', '2026-10-25', at).bars[1]; A.deepEqual(h.cpu, { avg: 30, top: 50 }); A.equal(h.hot, 61);
});
test('hours in the future, from a clock that was ahead, leave only when the server confirms the clock', async () => {
  const fut = () => ({ '2026-12-22': { 10: cell(30), 15: cell(20), 17: cell(5), 21: cell(9) }, '2027-03-01': { 9: cell(60) } }), keys = (b) => Object.entries(b.pcs[P1].days).flatMap(([d, h]) => Object.keys(h).map((k) => `${d} ${k}`));
  const off = book(P1, 'Casa', fut()); off.owner = 'x'; off.srv = +NOW - 1000; U.prune(off, NOW); A.equal(keys(off).length, 5, 'offline: nothing leaves');
  const behind = book(P1, 'Casa', fut()); A.deepEqual(await U.sync(behind, cloud('x', +NOW).docs, new Date(+NOW - 3 * 3600e3)), { error: 'clock' }); A.equal(keys(behind).length, 5, 'clock behind: refused, nothing leaves');
  const old = book(P1, 'Casa', fut()); await U.sync(old, cloud('x', 0).docs, NOW); A.equal(keys(old).length, 5, 'server without time: nothing leaves');
  const c = cloud('x', +NOW), a = book(P1, 'Casa', fut()); await U.sync(a, c.docs, NOW); A.deepEqual(keys(a), ['2026-12-22 10', '2026-12-22 15', '2026-12-22 17']);
  A.deepEqual(Object.keys(U.unpack(c.v.get(`wwhisk|${P1}|2026-12`).data).data['2026-12-22']), ['10', '15', '17']);
});
test('hours in the future already in the account do not come back', async () => {
  const c = cloud('x', +NOW); await c.docs.put(`wwhisk|${P1}|2026-12`, 0, U.pack({ data: { '2026-12-22': { 9: cell(40), 23: cell(50) } } })); const a = book(P1, 'Casa', { '2026-12-22': { 10: cell(30) } }); await U.sync(a, c.docs, NOW);
  A.deepEqual(Object.keys(a.pcs[P1].days['2026-12-22']), ['9', '10']); A.deepEqual(Object.keys(U.unpack(c.v.get(`wwhisk|${P1}|2026-12`).data).data['2026-12-22']), ['9', '10']);
});
test('deleted with the clock 20 hours ahead, no account: the hours measured after it stay', () => {
  const a = book(P1, 'Casa', { '2026-12-22': { 10: cell(30) } }); U.clear(a, P1, new Date(+NOW + 20 * 3600e3)); a.pcs[P1].days['2026-12-22'] = { 16: cell(40) }; a.pcs[P1].days['2026-12-23'] = { 9: cell(40) }; U.prune(a, NOW);
  A.equal(a.pcs[P1].clear, '2026-12-22 15'); A.deepEqual(Object.keys(a.pcs[P1].days), ['2026-12-22', '2026-12-23']);
});
test('after a deletion, a clock that goes back never brings back what existed', async () => {
  const c = cloud('x', +NOW - 3600e3), a = book(P1, 'Casa', { '2026-12-22': { 10: cell(30), 14: cell(30) } }); await U.sync(a, c.docs, new Date(+NOW - 3600e3)); U.clear(a, P1, NOW); A.equal(a.pcs[P1].clear, '2026-12-22 15');
  a.pcs[P1].days['2010-01-01'] = { 9: cell(10) }; U.prune(a, new Date(2010, 0, 1, 9, 30)); A.equal(a.pcs[P1].clear, '2026-12-22 14', 'the newest hour that existed'); A.deepEqual(U.joinDays({}, U.unpack(c.v.get(`wwhisk|${P1}|2026-12`).data).data, a.pcs[P1].clear), {}, 'nothing in the account is newer');
});
test('temperatures: the hottest of each hour, per bar and for the period', () => {
  const b = book(P1, 'Casa'), m = U.meter(), r = (cpu, gpu) => ({ cpu: 10, gpu: 5, mem: 40, ssd: { c: 45 }, temps: { cpu: cpu == null ? null : { c: cpu }, gpu: { c: gpu }, mem: null } });
  m.add(r(60, 50)); m.add(r(72, 48)); m.minute(b, NOW); m.add(r(null, 66)); m.minute(b, NOW); m.add(r(55, 40)); m.minute(b, new Date(2026, 11, 22, 16, 5));
  A.deepEqual(b.pcs[P1].temps, { '2026-12-22': { 15: [72, 66, -1], 16: [55, 40, -1] } }); const d = U.period(b, P1, 'day', '', NOW); A.deepEqual(d.bars[15].heat, { cpu: 72, gpu: 66, mem: -1 }); A.deepEqual(d.all.heat, { cpu: 72, gpu: 66, mem: -1 }); A.equal(d.bars[3].heat.cpu, -1);
  A.deepEqual(U.period(b, P1, 'month', '', NOW).bars[21].heat.gpu, 66);
});
test('temperatures in the account: older versions keep reading every hour, and a formatted PC gets them back', async () => {
  const c = cloud('x', +NOW), a = book(P1, 'Casa', { '2026-12-22': { 10: cell(30), 11: cell(20) } }); a.pcs[P1].temps = { '2026-12-22': { 10: [70, 60, 45] } }; await U.sync(a, c.docs, NOW);
  const data = U.unpack(c.v.get(`wwhisk|${P1}|2026-12`).data).data; A.deepEqual(Object.keys(data), ['2026-12-22', 't']); A.deepEqual(U.joinDays({}, data), a.pcs[P1].days, 'what an older version reads: the same hours'); A.ok(Object.values(data['2026-12-22']).every((x) => x.length === 8));
  const n = book(P1, 'NOVO'); await U.sync(n, c.docs, NOW); A.deepEqual(n.pcs[P1].temps, { '2026-12-22': { 10: [70, 60, 45] } }); await U.sync(n, c.docs, NOW); A.deepEqual(U.unpack(c.v.get(`wwhisk|${P1}|2026-12`).data).data.t, { '2026-12-22': { 10: [70, 60, 45] } }, 'never added twice');
  const old = { v: 1, me: P1, pcs: { [P1]: { name: 'x', clear: '', at: 0, days: { '2026-12-22': { 9: cell(10) } } } } }; const f = require('path').join(require('os').tmpdir(), `uso-old-${process.pid}.json`); require('fs').writeFileSync(f, JSON.stringify(old)); const l = U.load(f); A.deepEqual(l.pcs[P1].temps, {}); A.equal(l.pcs[P1].days['2026-12-22'][9][0], 10); require('fs').rmSync(f);
});
test('temperatures leave with the history: deleting, a year old, and damaged ones', () => {
  const b = book(P1, 'Casa', { '2026-12-22': { 10: cell(5) } }); b.pcs[P1].temps = { '2025-11-01': { 3: [50, 50, 50] }, '2026-12-22': { 10: [60, 61, 62] } }; U.prune(b, NOW); A.deepEqual(Object.keys(b.pcs[P1].temps), ['2026-12-22']);
  U.clear(b, P1, NOW); A.deepEqual(b.pcs[P1].temps, {}); const f = require('path').join(require('os').tmpdir(), `uso-heat-${process.pid}.json`);
  require('fs').writeFileSync(f, JSON.stringify({ v: 1, me: P1, pcs: { [P1]: { name: 'x', clear: '', at: 0, days: {}, temps: { '2026-12-22': { 1: [200, 1, 1], 2: [-1, -1, -1], 3: [40, 'x', 1], 4: [40, -1, -1] }, lixo: 1 } } } })); A.deepEqual(U.load(f).pcs[P1].temps, { '2026-12-22': { 4: [40, -1, -1] } }); require('fs').rmSync(f);
});
