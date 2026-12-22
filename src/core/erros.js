// Unexpected errors go to erros.txt in the data folder. Otherwise Electron shows an error dialog.
const fs = require('fs'), path = require('path');
const { app } = require('electron');
let n = 0;
function anota(e) {
  if (n++ > 200) return; // a repeating error must not fill the disk
  try {
    const f = path.join(app.getPath('userData'), 'erros.txt'), txt = `${new Date().toISOString()} ${app.getVersion()} ${(e && e.stack) || e}\n`;
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (fs.existsSync(f) && fs.statSync(f).size > 256 * 1024) fs.writeFileSync(f, txt); else fs.appendFileSync(f, txt);
  } catch { /* nowhere to log */ }
}
process.on('uncaughtException', anota);
process.on('unhandledRejection', anota);
module.exports = anota;
