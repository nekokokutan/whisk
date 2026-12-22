// Updates against a local server (127.0.0.1): nothing goes online and nothing is installed.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const EXE = Buffer.from('instalador de mentira '.repeat(5000));
const SHA = crypto.createHash('sha256').update(EXE).digest('hex');
let srv, base, manifest;

test.before(async () => {
  srv = http.createServer((q, r) => {
    if (q.url === '/version.json') { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify(manifest)); }
    if (q.url === '/Whisk-Setup-9.9.9.exe') { r.setHeader('content-length', EXE.length); return r.end(EXE); }
    r.statusCode = 404; r.end();
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${srv.address().port}/`;
  process.env.WHISK_TEST_UPDATE = base + 'version.json';
});
test.after(() => srv.close());
const up = () => require('../src/core/updater');
const kp = crypto.generateKeyPairSync('ed25519'), PUB = kp.publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64');
const sign = (product, t) => ({ ...t, sig_key: 'teste', sig: crypto.sign(null, Buffer.from(`7zone-update-v1\n${product}\n${t.version}\n${t.url}\n${t.sha256}`), kp.privateKey).toString('base64') });
const entry = (o = {}, resign = true) => { up().addTestKey('teste', PUB); const t = { version: '9.9.9', url: base + 'Whisk-Setup-9.9.9.exe', sha256: SHA, changes: { pt: ['Uma coisa nova', 'Outra'] } }; const s1 = sign('whisk', t); return { whisk: resign ? sign('whisk', { ...t, ...o }) : { ...s1, ...o } }; };

test('acha versão nova com a lista do que mudou', async () => {
  manifest = entry();
  const i = await up().check('whisk', '1.0.0');
  assert.equal(i.version, '9.9.9'); assert.deepEqual(i.changes, ['Uma coisa nova', 'Outra']);
});
test('mesma versão ou mais velha: nada', async () => {
  manifest = entry({ version: '1.0.0' }); assert.equal(await up().check('whisk', '1.0.0'), null);
  manifest = entry({ version: '0.9.0' }); assert.equal(await up().check('whisk', '1.0.0'), null);
});
test('produto que não está no arquivo: nada', async () => { manifest = { outro: {} }; assert.equal(await up().check('whisk', '1.0.0'), null); });
test('link de fora do GitHub do dono é recusado', async () => {
  manifest = entry({ url: 'https://github.com/outra-pessoa/x/releases/download/v9/Whisk-Setup-9.9.9.exe' }); assert.equal(await up().check('whisk', '1.0.0'), null);
  manifest = entry({ url: 'https://exemplo.com/Tikko.exe' }); assert.equal(await up().check('whisk', '1.0.0'), null);
});
test('sem SHA-256 válido é recusado', async () => { manifest = entry({ sha256: 'abc' }); assert.equal(await up().check('whisk', '1.0.0'), null); });
test('baixa, confere o SHA-256 e mostra o progresso', async () => {
  manifest = entry(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-t-')); const pcts = [];
  const f = await up().download(await up().check('whisk', '1.0.0'), (p) => pcts.push(p), dir);
  assert.ok(fs.readFileSync(f).equals(EXE)); assert.equal(pcts.at(-1), 100);
});
test('arquivo adulterado é apagado e não abre', async () => {
  manifest = entry({ sha256: 'a'.repeat(64) }); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-t-'));
  await assert.rejects(up().download(await up().check('whisk', '1.0.0'), () => {}, dir), /SHA-256/);
  assert.deepEqual(fs.readdirSync(dir), []);
});
test('cancelar no meio para o download e não deixa arquivo', async () => {
  manifest = entry(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-t-')), i = await up().check('whisk', '1.0.0');
  await assert.rejects(up().download(i, () => { throw new Error('cancelled'); }, dir), /cancelled/); assert.deepEqual(fs.readdirSync(dir), []);
});
test('sem a variável de teste, endereço local não vale', () => {
  const keep = process.env.WHISK_TEST_UPDATE; delete process.env.WHISK_TEST_UPDATE;
  assert.equal(up().pick(entry(), 'whisk', '1.0.0'), null); process.env.WHISK_TEST_UPDATE = keep;
});

test('vetores de teste da 7ZONE', () => {
  const v = JSON.parse(fs.readFileSync(path.join(__dirname, 'vetores-teste.json'), 'utf8'));
  assert.ok(v.casos.length >= 6);
  for (const c of v.casos) assert.equal(up().signed(c.produto, c.entrada, v.chave_publica_teste), c.aceitar, c.nome);
});
test('sem assinatura, com chave desconhecida ou com campo trocado depois de assinar: nada', async () => {
  manifest = entry(); delete manifest.whisk.sig; assert.equal(await up().check('whisk', '1.0.0'), null);
  manifest = entry({ sig_key: 'zz' }, false); assert.equal(await up().check('whisk', '1.0.0'), null);
  manifest = entry({ version: '9.9.10' }, false); assert.equal(await up().check('whisk', '1.0.0'), null);
  manifest = entry({ sha256: 'b'.repeat(64) }, false); assert.equal(await up().check('whisk', '1.0.0'), null);
  manifest = entry({ sig_key: '__proto__' }, false); assert.equal(await up().check('whisk', '1.0.0'), null);
});
test('chave de teste não vale para link do GitHub; k1 e k2 embutidas', () => {
  const t = sign('whisk', { version: '9.9.9', url: 'https://github.com/nekokokutan/whisk/releases/download/v9.9.9/Whisk-Setup-9.9.9.exe', sha256: SHA });
  assert.equal(up().pick({ whisk: t }, 'whisk', '1.0.0'), null);
  assert.deepEqual(Object.keys(up().KEYS), ['k1', 'k2']);
});
test('produto fora da lista fixa: nada', async () => { manifest = entry(); manifest.tikko = manifest.whisk; assert.equal(await up().check('tikko', '1.0.0'), null); });

test('atualizar sozinho: só com o PC parado, sem nada no meio, uma vez por versão', () => {
  const { canAuto } = require('../src/core/updater'), ok = { on: true, version: '1.0.1', skipped: '', tried: '', busy: false, working: false, idle: 200, full: false };
  assert.equal(canAuto(ok), true);
  for (const x of [{ on: false }, { version: null }, { skipped: '1.0.1' }, { tried: '1.0.1' }, { busy: true }, { working: true }, { idle: 30 }, { full: true }]) assert.equal(canAuto({ ...ok, ...x }), false, JSON.stringify(x));
});
