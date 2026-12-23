// Folders left behind by programs that were uninstalled. Only offers one when Windows remembers a program that ran from an install folder,
// that folder is gone, nothing installed has a similar name, and a data folder with exactly that name has been still for six months. Any doubt: not offered.
const fs = require('./disk'), path = require('path');
const DAY = 864e5, STILL = 180, norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(x64|x86|64-?bit|32-?bit|version|versao)\b/g, '').replace(/[^a-z0-9]/g, '');
// Names too common, or shared by many programs: never.
const NEVER = new Set('microsoft windows google mozilla adobe apple nvidia nvidiacorporation amd intel realtek common commonfiles packages programs temp cache caches crashdumps connecteddevicesplatform publishers virtualstore comms placeholdertilelogofolder d3dscache history java oracle python node nodejs npm npmcache nuget pip electron squirreltemp update updater launcher setup install installer uninstall helper service app apps application bin data client server tools steam epicgames epic valve unity unrealengine ubisoft electronicarts eagames riotgames rockstargames blizzard battlenet 7zone whisk tikko flare nowbar rittomi nexus documents games'.split(' '));

let api = null;
function reg() {
  if (api) return api; const a = require('koffi').load('advapi32.dll');
  return api = { open: a.func('int32 __stdcall RegOpenKeyExW(intptr_t root, str16 path, uint32 opt, uint32 access, _Out_ intptr_t *key)'), shut: a.func('int32 __stdcall RegCloseKey(intptr_t key)'), key: a.func('int32 __stdcall RegEnumKeyExW(intptr_t key, uint32 i, _Out_ uint16 *name, _Inout_ uint32 *len, void *r, void *c, void *cl, void *t)'), name: a.func('int32 __stdcall RegEnumValueW(intptr_t key, uint32 i, _Out_ uint16 *name, _Inout_ uint32 *len, void *r, void *t, void *d, void *n)'), value: a.func('int32 __stdcall RegGetValueW(intptr_t key, str16 sub, str16 name, uint32 flags, void *type, _Out_ uint16 *data, _Inout_ uint32 *bytes)') };
}
const HKCU = -2147483647, HKLM = -2147483646, text = (b, n) => Buffer.from(b.buffer, 0, n * 2).toString('utf16le').replace(/\0.*$/s, '');
function inKey(root, sub, view, use) { const r = reg(), k = [0]; if (r.open(root, sub, 0, 0x20019 | view, k) !== 0) return []; try { return use(r, k[0]); } finally { r.shut(k[0]); } }
const keys = (root, sub, view) => inKey(root, sub, view, (r, k) => { const out = [], b = new Uint16Array(512); for (let i = 0; ; i++) { const n = [512], e = r.key(k, i, b, n, null, null, null, null); if (e === 259) return out; if (e === 0) out.push(text(b, n[0])); else if (e !== 234) return out; } });
const names = (root, sub) => inKey(root, sub, 0, (r, k) => { const out = [], b = new Uint16Array(16384); for (let i = 0; ; i++) { const n = [16384], e = r.name(k, i, b, n, null, null, null, null); if (e === 259) return out; if (e === 0) out.push(text(b, n[0])); else if (e !== 234) return out; } });
const get = (root, sub, name, view) => { const b = new Uint16Array(2048), n = [4096]; return reg().value(root, sub, name, 0x6 | (view === 0x100 ? 0x10000 : view === 0x200 ? 0x20000 : 0), null, b, n) === 0 ? text(b, n[0] / 2) : ''; };
// What Windows says is installed: null when it cannot be read, and then nothing is offered.
function installed(menus) {
  const out = [], U = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'; let read = 0;
  for (const [root, view] of [[HKLM, 0x100], [HKLM, 0x200], [HKCU, 0]]) for (const k of keys(root, U, view)) { read++; const s = `${U}\\${k}`; out.push(k, get(root, s, 'DisplayName', view), get(root, s, 'Publisher', view), path.basename(get(root, s, 'InstallLocation', view).replace(/[\\"]+$/, ''))); }
  const walk = (d, n) => { let l; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of l) { if (e.isDirectory() && n < 4) { walk(path.join(d, e.name), n + 1); } else if (/\.(lnk|url|appref-ms)$/i.test(e.name)) out.push(e.name.replace(/\.[^.]+$/, '')); } }; for (const m of menus) walk(m, 0);
  return read ? out : null;
}
// Programs that ran at some point, as Windows keeps them: full path of each .exe.
const MUI = 'Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache';
function ran() {
  const a = names(HKCU, MUI).map((n) => n.replace(/\.(FriendlyAppName|ApplicationCompany)$/, '')), b = names(HKCU, 'Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Compatibility Assistant\\Store');
  return [...new Set([...a, ...b].filter((p) => /^[a-z]:\\.+\.exe$/i.test(p)))];
}
// Company and name Windows saw on an .exe when it ran. A program that changed its name usually keeps one of them.
const about = (exe, test) => (test ? (test.about || {})[exe] || {} : { company: get(HKCU, MUI, exe + '.ApplicationCompany', 0), name: get(HKCU, MUI, exe + '.FriendlyAppName', 0) });
// The folder of the program itself: the first one below a place where programs are installed. '' when it did not run from one.
function home(exe, bases) { for (const b of bases) if (exe.toLowerCase().startsWith(b.toLowerCase() + '\\')) { const r = exe.slice(b.length + 1).split('\\'); return r.length > 1 ? path.join(b, r[0]) : ''; } return ''; }
const similar = (n, all) => all.some((x) => x && (x === n || (x.length >= 4 && n.includes(x)) || (n.length >= 4 && x.includes(n))));
// Saved games, or a program living there: a reason to keep it.
const KEEP = /^(saves?|saved|save ?games?|saved ?games?|save ?data|game ?saves?)$|\.(exe|dll|sys|sav|save|sl2|ess)$/i;
// Size and newest date of everything inside. null = link, saved game, program, unreadable or too large to be sure: not offered.
function measure(dir) { let bytes = 0, at = 0, n = 0; const pile = [dir]; while (pile.length) { const d = pile.pop(); let l; try { l = fs.readdirSync(d); } catch { return null; } for (const e of l) { if (KEEP.test(e)) return null; const p = path.join(d, e); let s; try { s = fs.lstatSync(p); } catch { return null; } if (s.isSymbolicLink() || ++n > 200000) return null; if (s.isDirectory()) pile.push(p); else { bytes += s.size; at = Math.max(at, s.mtimeMs, s.birthtimeMs || 0); } } } return { bytes, at, files: n }; }
// Whether something is at p. A broken link, an unplugged drive or an error is "maybe": counted as there.
function there(p) { try { fs.lstatSync(p); return true; } catch (e) { return !['ENOENT', 'ENOTDIR'].includes(e.code) || !fs.existsSync(path.parse(p).root); } }
// Every name a program that is still here may go by: the .exe, its folders up to four levels, its install folder.
const called = (exe, bases) => { const l = [path.basename(exe, path.extname(exe)), path.basename(home(exe, bases))]; for (let d = path.dirname(exe), i = 0; i < 4 && d !== path.dirname(d); d = path.dirname(d), i++) l.push(path.basename(d)); return l; };
function look({ local, roaming, programs, menus, seen = [], test = null, now = Date.now() }) {
  const have = test ? test.installed : installed(menus); if (!have || !have.length) return []; const all = [...new Set(have.map(norm))].filter((x) => x.length >= 3), past = [...(test ? test.ran : ran()), ...seen], bases = [path.join(local, 'Programs'), ...programs, local, roaming].filter(Boolean), gone = new Map();
  const firms = new Set(); for (const exe of past) if (there(exe)) { const a = about(exe, test); firms.add(norm(a.company)); all.push(...[...called(exe, bases), a.name].map(norm).filter((x) => x.length >= 4 && !NEVER.has(x))); } // still here, maybe in another folder or on a drive that is not plugged in
  const kin = (exe) => { const a = about(exe, test); return [a.company, a.name].map(norm).some((x) => x.length >= 4 && (firms.has(x) || similar(x, all))); }; // same company or name as something still here: maybe renamed
  for (const exe of past) { const h = home(exe, bases); if (!h) continue; const n = norm(path.basename(h)); if (n.length < 4 || NEVER.has(n) || !fs.existsSync(path.parse(h).root) || there(h) || similar(n, all) || kin(exe)) continue; gone.set(n, path.basename(h)); }
  const out = []; for (const b of [local, roaming]) { let l; try { l = fs.readdirSync(b, { withFileTypes: true }); } catch { continue; } for (const e of l) { const n = norm(e.name); if (!e.isDirectory() || e.isSymbolicLink() || !gone.has(n)) continue; const p = path.join(b, e.name), m = measure(p); if (m && m.files && now - m.at > STILL * DAY) out.push({ path: p, name: gone.get(n), size: m.bytes, at: m.at, kind: b === roaming ? 'roaming' : 'local' }); } }
  return named(out, past.filter((x) => there(x) && !/^[a-z]:\\windows\\/i.test(x))).sort((a, b) => b.size - a.size);
}
// A program that changed its name still has the old folder name written inside it. Read what is still here (the .exe and an Electron app.asar)
// and drop any folder named there. Too much to read: nothing is offered.
function named(out, exes, most = 1536 << 20) {
  if (!out.length) return out; const left = new Set(out), seek = out.map((o) => [o, ...[path.basename(o.path), path.basename(o.path).toLowerCase()].flatMap((n) => [Buffer.from(n, 'utf8'), Buffer.from(n, 'utf16le')])]);
  for (const exe of new Set(exes)) for (const f of [exe, path.join(path.dirname(exe), 'resources', 'app.asar')]) { let b; try { const z = fs.statSync(f).size; if (z > 64 << 20) continue; if ((most -= z) < 0) return []; b = fs.readFileSync(f); } catch { continue; } for (const [o, ...k] of seek) if (left.has(o) && k.some((x) => b.indexOf(x) >= 0)) left.delete(o); }
  return [...left];
}
module.exports = { look, measure, home, similar, norm };
