// Builds .pack/leitor/WhiskTemp.exe with the C# compiler that comes with Windows.
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), IN = path.join(__dirname, 'leitor'), OUT = path.join(ROOT, '.pack', 'leitor', 'WhiskTemp.exe');
module.exports = () => {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const mods = fs.readdirSync(path.join(IN, 'modulos')).filter((f) => f.endsWith('.bin'));
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/warnaserror', `/win32icon:${path.join(__dirname, 'icon.ico')}`, '/r:System.ServiceProcess.dll', '/r:System.Core.dll', ...mods.map((m) => `/resource:${path.join(IN, 'modulos', m)},${m}`), `/out:${OUT}`, path.join(IN, 'WhiskTemp.cs')], { stdio: 'inherit', windowsHide: true });
  return OUT;
};
if (require.main === module) console.log(module.exports());
