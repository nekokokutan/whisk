// Updates from GitHub: version.json has the newest version and its .exe (with SHA-256) in Releases.
// The .exe only runs if the SHA-256 matches and the link is on the official GitHub account.
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');

const MANIFEST = 'https://raw.githubusercontent.com/nekokokutan/ae-plugins/main/version.json';
const OWNER = 'https://github.com/nekokokutan/';

function cmpVer(a, b) {
  const x = String(a).split('.'), y = String(b).split('.');
  for (let i = 0; i < 4; i++) { const d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}

function get(url, { timeout = 15000, hops = 0 } = {}) {
  return new Promise((resolve, reject) => {
    if (hops > 5) return reject(new Error('muitos redirecionamentos'));
    const req = (testUrl() && LOCAL.test(url) ? require('http') : https).get(url, { headers: { 'user-agent': 'Whisk' }, timeout }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(get(new URL(res.headers.location, url).toString(), { timeout, hops: hops + 1 }));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
      resolve(res);
    });
    req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
    req.on('error', reject);
  });
}

// What's new: up to 8 short lines.
const list = (a) => (Array.isArray(a) ? a : []).map((x) => String(x ?? '').trim().slice(0, 160)).filter(Boolean).slice(0, 8);
// 7ZONE signature (7zone-update-v1): every version.json entry is signed with Ed25519.
// Public keys k1 (active) and k2 (spare). No valid signature, no update.
const KEYS = { k1: 'inTpGmg9rQP+2O+AoIX9WtU2bKcjnwO3d91axZ9A6YA=', k2: '6D69UcqIODrF/dZGx6svUwrwQWH7P3/gP+YPQqWX/qI=' };
const PRODUCTS = ['whisk'];
const testKeys = {};
let log = () => {};
function signed(product, t, keys) {
  try {
    const raw = Buffer.from(String(keys[t.sig_key] || ''), 'base64'), sig = Buffer.from(String(t.sig || ''), 'base64');
    if (!Object.hasOwn(keys, String(t.sig_key)) || raw.length !== 32 || sig.length !== 64) return false;
    const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]), format: 'der', type: 'spki' });
    const msg = `7zone-update-v1\n${product}\n${t.version}\n${t.url}\n${String(t.sha256).toLowerCase()}`;
    return crypto.verify(null, Buffer.from(msg, 'utf8'), key, sig);
  } catch { return false; }
}
// { version, exe, sha256, notes, changes } for a newer, signed version on the official account; otherwise null
let refused = false; // there was a newer version, but it failed the checks
function pick(manifest, product, current, keys = KEYS) {
  refused = false;
  const t = manifest && Object.hasOwn(manifest, product) && manifest[product];
  if (!t || typeof t !== 'object' || typeof t.version !== 'string' || typeof t.url !== 'string' || typeof t.sha256 !== 'string' || !/^\d+(\.\d+){0,3}$/.test(t.version) || cmpVer(current, t.version) >= 0) return null;
  const exe = t.url, sha256 = t.sha256.toLowerCase();
  const local = !!testUrl() && LOCAL.test(exe);
  if (!(exe.startsWith(OWNER) || local) || !/\.exe$/i.test(exe) || !/^[0-9a-f]{64}$/.test(sha256)) { log(`atualização ${t.version} recusada: link ou sha256 fora do padrão`); refused = true; return null; }
  if (!signed(product, t, local ? { ...keys, ...testKeys } : keys)) { log(`atualização ${t.version} recusada: sem assinatura válida (sig_key=${String(t.sig_key).slice(0, 12)})`); refused = true; return null; }
  return { version: t.version, exe, sha256, notes: String(t.notes || '').slice(0, 300), changesEn: list(t.changes?.en), changes: list(t.changes?.pt).length ? list(t.changes.pt) : list([t.notes]) };
}

// Tests only: local server instead of GitHub, accepted on 127.0.0.1 only.
const LOCAL = /^http:\/\/127\.0\.0\.1:\d+\//;
const testUrl = () => (process.env.WHISK_TEST_UPDATE && LOCAL.test(process.env.WHISK_TEST_UPDATE) ? process.env.WHISK_TEST_UPDATE : '');

async function manifest(url = testUrl() || MANIFEST) {
  const res = await get(url, { timeout: 10000 });
  let body = '';
  for await (const c of res) { body += c; if (body.length > 256 * 1024) throw new Error('version.json grande demais'); }
  return JSON.parse(body);
}
const check = async (product, current, url) => (PRODUCTS.includes(product) ? pick(await manifest(url), product, current) : null);
// After an update: what changed in the running version.
async function news(product, current) { const t = (await manifest())[product]; return t && t.version === current && list(t.changes?.pt).length ? { pt: list(t.changes.pt), en: list(t.changes.en) } : null; }

async function download(info, onProgress = () => {}, dir = path.join(os.tmpdir(), 'Whisk-update')) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, info.exe.split('/').pop().replace(/[^\w.-]/g, '_') || 'Whisk-Setup.exe');
  const res = await get(info.exe, { timeout: 30000 });
  const total = +res.headers['content-length'] || 0;
  const hash = crypto.createHash('sha256');
  let got = 0, last = -1;
  const count = new Transform({ transform(c, _e, cb) { try { hash.update(c); got += c.length; const p = total ? Math.floor((got * 100) / total) : -1; if (p !== last) { last = p; onProgress(p); } } catch (e) { return cb(e); } cb(null, c); } }); // onProgress may throw to cancel
  try { await pipeline(res, count, fs.createWriteStream(file)); } // disk full, file locked or connection lost
  catch (e) { try { fs.unlinkSync(file); } catch { /* never created */ } throw e; }
  if (hash.digest('hex') !== info.sha256) { try { fs.unlinkSync(file); } catch {} throw new Error('o arquivo baixado não confere (SHA-256); nada foi aberto'); }
  return file;
}

// Installs silently over the current version and reopens (--force-run). Data lives outside the program folder.
const SILENT = ['--updated', '/S', '--force-run'];

// Tests only: throwaway key, valid just for installers served from 127.0.0.1.
const addTestKey = (name, b64) => { if (testUrl()) testKeys[name] = b64; };
// Resolves only after the installer has really started (antivirus or permissions may block it).
const run = (file, args = SILENT) => new Promise((ok, no) => { const c = require('child_process').spawn(file, args, { detached: true, stdio: 'ignore' }); c.once('error', no); c.once('spawn', () => { c.unref(); ok(); }); });
// Automatic update: only when enabled, with the PC idle, nothing in fullscreen, no work in progress, and once per version.
const canAuto = ({ on, version, skipped, tried, busy, working, idle, full }) => !!(on && version && version !== skipped && version !== tried && !busy && !working && idle >= 120 && !full);
const setLog = (fn) => { log = fn; };
module.exports = { canAuto, run, refused: () => refused, KEYS, signed, addTestKey, setLog, news, SILENT, testUrl, MANIFEST, cmpVer, pick, check, download };
