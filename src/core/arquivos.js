// Looks at the user's own folders (Downloads, Desktop, Documents, Pictures, Videos, Music) for what takes most space: large files, old downloads and copies.
// Only reads. Nothing is chosen for the person, and what they pick goes to the Recycle Bin (main.js).
const fs = require('./disk'), path = require('path'), crypto = require('crypto');
const MB = 1 << 20, DAY = 864e5, SKIP = /^(\.|\$|node_modules$|appdata$|system volume information$)/i;
const PROJECT = /\.(aep|aepx|prproj|blend|c4d|flp|als|uproject|unity|sln|drp|veg|kdenlive|psd|psb|indd|dwg)$/i; // a project looks for its files where they are: copies inside its folder are not offered
const COPY = /\.(jpe?g|png|gif|webp|bmp|tiff?|heic|raw|cr2|nef|arw|mp4|mov|mkv|avi|webm|wmv|m4v|mp3|wav|flac|ogg|m4a|aac|zip|rar|7z|iso|pdf|docx?|xlsx?|pptx?|epub|exe|msi)$/i;
const RUN = /\.(exe|msi)$/i, PART = /^(resources|locales|engine|binaries|bin|lib|plugins|redist|.+_data)$/i; // an exe next to these is a program, not an installer
const inside = (p, d) => p.toLowerCase().startsWith(d.toLowerCase().replace(/\\+$/, '') + path.sep);
const real = (d) => { try { return fs.realpathSync.native(d); } catch { return path.resolve(d); } }; // Documents can be a link to another drive
// A drive root or a folder inside another one of the list is left out.
const roots = (dirs) => { const l = [...new Map(dirs.filter((d) => d && path.isAbsolute(d)).map(real).filter((d) => path.parse(path.resolve(d)).root !== path.resolve(d)).map((d) => [path.resolve(d).toLowerCase(), path.resolve(d)])).values()]; return l.filter((d) => !l.some((o) => o !== d && inside(d, o))); };
function walk(root, each) {
  const pile = [[root, false, 0]];
  while (pile.length) {
    const [dir, was, depth] = pile.pop(); let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    const has = (r) => list.some((e) => r.test(e.name)), runs = has(/\.exe$/i) && (has(/\.(dll|pak|dat|bin|asar)$/i) || has(PART)), program = depth > 0 && runs; // a program or game breaks without its files
    const project = was || program || list.some((e) => e.isFile() ? PROJECT.test(e.name) : /^\.git$/i.test(e.name));
    for (const e of list) {
      const p = path.join(dir, e.name); if (SKIP.test(e.name)) continue; let s = null, k = e; if (e.isSymbolicLink()) { try { k = s = fs.lstatSync(p); } catch { continue; } if (s.isSymbolicLink()) continue; } // OneDrive files look like links in the listing, but are not
      if (k.isDirectory()) { if (depth < 24) pile.push([p, project && depth > 0, depth + 1]); continue; } if (!k.isFile()) continue;
      if (!s) try { s = fs.lstatSync(p); } catch { continue; } if (s.size < MB || !s.blocks) continue; // no blocks: the file is only in the cloud, it takes no space here
      each({ path: p, size: s.size, at: Math.max(s.birthtimeMs || 0, s.mtimeMs), m: s.mtimeMs, ino: `${s.dev}:${s.ino}`, links: s.nlink, project, run: RUN.test(e.name) && (depth > 0 || runs) }); // only a loose installer counts as a copy
    }
  }
}
function ends(f) { const h = fs.openSync(f.path, 'r'); try { const n = 65536, b = Buffer.alloc(n * 2), a = fs.readSync(h, b, 0, n, 0), z = fs.readSync(h, b, a, n, Math.max(0, f.size - n)); return crypto.createHash('sha1').update(b.subarray(0, a + z)).digest('hex'); } finally { fs.closeSync(h); } }
function whole(f) { const h = fs.openSync(f.path, 'r'), x = crypto.createHash('sha256'), b = Buffer.allocUnsafe(4 * MB); let at = 0; try { for (;;) { const n = fs.readSync(h, b, 0, b.length, at); if (!n) break; x.update(b.subarray(0, n)); at += n; } if (at !== f.size) throw new Error('mudou'); return x.digest('hex'); } finally { fs.closeSync(h); } }
const split = (list, key) => { const m = new Map(); for (const f of list) { let k; try { k = key(f); } catch { continue; } if (m.has(k)) m.get(k).push(f); else m.set(k, [f]); } return [...m.values()].filter((g) => g.length > 1); };
// Same size, then same ends, then every byte. most: how much is read in full, largest first; what was not read is not called a copy.
function copies(files, most = 40 * 1024 * MB) {
  const l = files.filter((f) => COPY.test(f.path) && !f.project && !f.run && f.links === 1), out = []; let left = most;
  for (const g of split(l, (f) => f.size).sort((a, b) => b[0].size - a[0].size)) for (const e of split(g, ends)) { const cost = e[0].size * e.length; if (cost > left) continue; left -= cost; out.push(...split(e, (f) => (f.h = whole(f)))); } // h: kept to check the copy that stays, byte by byte
  return out.map((g) => g.sort((a, b) => a.at - b.at || a.path.length - b.path.length)).sort((a, b) => b[0].size * (b.length - 1) - a[0].size * (a.length - 1));
}
function look({ dirs, downloads = '', now = Date.now(), big = 100 * MB, old = 180 }) {
  const files = [], seen = new Set(); for (const d of roots(dirs)) walk(d, (f) => { if (!seen.has(f.ino)) { seen.add(f.ino); files.push(f); } });
  const show = ({ path: p, size, at, m, project, h }) => ({ path: p, size, at, m, project, ...(h ? { h } : {}) }), top = (l, n) => l.sort((a, b) => b.size - a.size).slice(0, n).map(show), dl = downloads ? real(downloads).toLowerCase() : '';
  return { big: top(files.filter((f) => f.size >= big && f.links === 1), 100), old: top(files.filter((f) => dl && f.links === 1 && path.dirname(f.path).toLowerCase() === dl && now - f.at > old * DAY), 200), same: copies(files).slice(0, 60).map((g) => g.slice(0, 20).map(show)) };
}
// Before throwing away: still the same file, and of each group of copies at least one stays. free: bytes that really come back.
function check(found, picks) {
  const { measure } = require('./sobras'), dirs = found.left.filter((d) => { if (!picks.includes(d.path)) return false; try { if (!fs.lstatSync(d.path).isDirectory()) return false; } catch { return false; } const m = measure(d.path); return !!m && m.bytes === d.size && m.at === d.at; }); // a folder that changed since then stays
  const all = new Map([...found.big, ...found.old, ...found.same.flat()].map((f) => [f.path, f])), same = (f) => { try { const s = fs.lstatSync(f.path); return s.isFile() && s.size === f.size && s.mtimeMs === f.m; } catch { return false; } };
  const ok = new Set(picks.filter((p) => all.has(p) && same(all.get(p))));
  const twin = (a, b) => { try { return same(a) && ends(a) === ends(b) && (!a.h || whole(a) === a.h); } catch { return false; } }; // the one that stays is read in full: same size and date is not enough
  for (const g of found.same) if (g.some((f) => ok.has(f.path)) && !g.some((f) => !ok.has(f.path) && twin(f, g.find((x) => ok.has(x.path))))) ok.delete(g.find((f) => ok.has(f.path)).path);
  const free = (f) => { try { return fs.lstatSync(f.path).nlink > 1 ? 0 : f.size; } catch { return 0; } }; // a hard link frees nothing
  return [...dirs.map((d) => ({ ...d, free: d.size })), ...[...ok].map((p) => ({ ...all.get(p), free: free(all.get(p)) }))];
}
module.exports = { look, check, roots, copies };
