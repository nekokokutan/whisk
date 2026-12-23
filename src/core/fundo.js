// What only an administrator may ask Windows: write out changed pages, join equal pages and drop the file cache (standby list).
// Two halves. ask(): the app asks with the Windows permission window. run(): the short-lived elevated copy does it and leaves.
const OK = 0x57480000; // the answer comes back in the exit code: this mark + MB of cache dropped
function ntdll() { return require('koffi').load('ntdll.dll'); }
function run() {
  const koffi = require('koffi'), nt = ntdll(), adv = koffi.load('advapi32.dll'), k = koffi.load('kernel32.dll');
  const set = nt.func('int32 __stdcall NtSetSystemInformation(int32 kind, _Inout_ uint8 *data, uint32 size)'), get = nt.func('int32 __stdcall NtQuerySystemInformation(int32 kind, _Out_ uint8 *data, uint32 size, _Out_ uint32 *need)');
  const token = [0]; if (!adv.func('bool __stdcall OpenProcessToken(intptr_t p, uint32 a, _Out_ intptr_t *t)')(k.func('intptr_t __stdcall GetCurrentProcess()')(), 0x28, token)) return 2;
  const luid = Buffer.alloc(8), priv = Buffer.alloc(16); if (!adv.func('bool __stdcall LookupPrivilegeValueW(str16 s, str16 n, _Out_ uint8 *l)')(null, 'SeProfileSingleProcessPrivilege', luid)) return 3;
  priv.writeUInt32LE(1, 0); luid.copy(priv, 4); priv.writeUInt32LE(2, 12); adv.func('bool __stdcall AdjustTokenPrivileges(intptr_t t, bool off, uint8 *p, uint32 n, void *o, void *r)')(token[0], false, priv, 0, null, null);
  const cache = () => { const b = Buffer.alloc(256), n = [0]; if (get(80, b, 256, n) !== 0) return -1; let pages = 0; for (let i = 0; i < 8; i++) pages += Number(b.readBigUInt64LE(40 + i * 8)); return pages * 4096; };
  const cmd = (c) => { const b = Buffer.alloc(4); b.writeInt32LE(c); return set(80, b, 4); }, before = cache();
  cmd(3); set(130, Buffer.alloc(24), 24); if (cmd(4) !== 0) return 4;
  return (OK | Math.min(0x7FFFF, Math.max(0, Math.round((before - cache()) / 1048576)))) >>> 0;
}
// Runs in the helper process: waits for the person's answer to Windows. { ok, bytes } or { ok: false, refused }.
function ask({ exe, args }) {
  const koffi = require('koffi'), s = koffi.load('shell32.dll'), k = koffi.load('kernel32.dll'), P = 'WhiskShellExec';
  const T = koffi.struct(P, { cbSize: 'uint32', fMask: 'uint32', hwnd: 'intptr_t', lpVerb: 'str16', lpFile: 'str16', lpParameters: 'str16', lpDirectory: 'str16', nShow: 'int32', hInstApp: 'intptr_t', lpIDList: 'intptr_t', lpClass: 'str16', hkeyClass: 'intptr_t', dwHotKey: 'uint32', hIcon: 'intptr_t', hProcess: 'intptr_t' });
  const i = { cbSize: koffi.sizeof(T), fMask: 0x440, lpVerb: 'runas', lpFile: exe, lpParameters: args, nShow: 0 };
  if (!s.func(`bool __stdcall ShellExecuteExW(_Inout_ ${P} *i)`)(i) || !i.hProcess) return { ok: false, refused: true };
  try { k.func('uint32 __stdcall WaitForSingleObject(intptr_t h, uint32 ms)')(i.hProcess, 60000); const c = [0]; k.func('bool __stdcall GetExitCodeProcess(intptr_t h, _Out_ uint32 *c)')(i.hProcess, c); return read(c[0]); } finally { k.func('bool __stdcall CloseHandle(intptr_t h)')(i.hProcess); }
}
const read = (code) => ((code & 0xFFF80000) >>> 0 === OK ? { ok: true, bytes: (code & 0x7FFFF) * 1048576 } : { ok: false, code });
module.exports = { run, ask, read, OK };
