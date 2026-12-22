// Tests only run on a hidden desktop. On the user's screen they refuse to open anything.
module.exports = function escondido() {
  const k = require('koffi'), u = k.load('user32.dll'), n = k.load('kernel32.dll');
  const h = u.func('intptr_t __stdcall GetThreadDesktop(uint32 t)')(n.func('uint32 __stdcall GetCurrentThreadId()')()), b = new Uint16Array(256), need = [0];
  if (!u.func('bool __stdcall GetUserObjectInformationW(intptr_t h, int32 i, _Out_ uint16 *b, uint32 n, _Out_ uint32 *need)')(h, 2, b, 512, need)) return false;
  return /^oculto_/.test(String.fromCharCode(...b.subarray(0, Math.max(0, need[0] / 2 - 1))));
};
