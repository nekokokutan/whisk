// Everything the tests write to Temp goes in one folder, removed at the end even when a test fails.
const fs = require('fs'), os = require('os'), path = require('path');
if (!process.env.WHISK_CAIXA) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'whisk-caixa-')); process.env.WHISK_CAIXA = d; process.env.TEMP = process.env.TMP = d;
  process.on('exit', () => { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* something still open: Whisk itself takes it later */ } });
}
