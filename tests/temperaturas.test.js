const { test } = require('node:test'), A = require('assert'), S = require('../src/core/saude');
// A HWiNFO shared memory block: header, then readings of 316 bytes.
function block(list, { sig = 0x53695748, poll = Date.now() / 1000 } = {}) {
  const size = 316, b = Buffer.alloc(44 + size * list.length); b.writeUInt32LE(sig, 0); b.writeBigInt64LE(BigInt(Math.round(poll)), 12); b.writeUInt32LE(44, 32); b.writeUInt32LE(size, 36); b.writeUInt32LE(list.length, 40);
  list.forEach(([type, name, v], i) => { const o = 44 + i * size; b.writeUInt32LE(type, o); b.write(name, o + 12, 'latin1'); b.write('custom ' + name, o + 140, 'latin1'); b.writeDoubleLE(v, o + 284); }); return b;
}
test('HWiNFO: processor, video card and memory by their English names', () => {
  A.deepEqual(S.hwParse(block([[1, 'Core Max', 81], [1, 'CPU Package', 77.6], [2, 'CPU Package', 1.2], [1, 'GPU Temperature', 61], [1, 'DIMM[0] Temperature', 44], [1, 'DIMM[2] Temperature', 47.4], [1, 'Motherboard', 39]])), { cpu: 78, gpu: 61, mem: 47 });
  A.deepEqual(S.hwParse(block([[1, 'CPU (Tctl/Tdie)', 70], [1, 'SPD Hub Temperature', 51]])), { cpu: 70, gpu: -1, mem: 51 });
});
test('HWiNFO closed, stale or damaged: nothing is made up', () => {
  const none = { cpu: -1, gpu: -1, mem: -1 }; A.deepEqual(S.hwParse(block([[1, 'CPU Package', 70]], { sig: 0x44414544 })), none); A.deepEqual(S.hwParse(block([[1, 'CPU Package', 70]], { poll: Date.now() / 1000 - 900 })), none);
  A.deepEqual(S.hwParse(Buffer.alloc(10)), none); A.deepEqual(S.hwParse(block([[1, 'CPU Package', 0], [1, 'GPU Temperature', 255], [1, 'DIMM[0] Temperature', NaN]])), none); const b = block([[1, 'CPU Package', 70]]); b.writeUInt32LE(999, 40); A.deepEqual(S.hwParse(b), { cpu: 70, gpu: -1, mem: -1 });
});
test('HWiNFO: read from its shared memory, only reading', { skip: process.platform !== 'win32' }, () => {
  const koffi = require('koffi'), k = koffi.load('kernel32.dll'), make = k.func('intptr_t __stdcall CreateFileMappingW(intptr_t f, void *s, uint32 p, uint32 hi, uint32 lo, str16 n)'), view = k.func('void * __stdcall MapViewOfFile(intptr_t h, uint32 a, uint32 hi, uint32 lo, uintptr_t n)'), put = k.func('void __stdcall RtlMoveMemory(void *d, uint8 *s, uintptr_t n)'), unview = k.func('bool __stdcall UnmapViewOfFile(void *p)'), close = k.func('bool __stdcall CloseHandle(intptr_t h)');
  const b = block([[1, 'CPU Package', 66], [1, 'DIMM[1] Temperature', 41]]), name = `Local\\whisk-teste-hw-${process.pid}`, h = make(-1, null, 4, 0, b.length, name), p = view(h, 2, 0, 0, 0); put(p, b, b.length);
  try { A.deepEqual(S.hwinfo(name), { cpu: 66, gpu: -1, mem: 41 }); A.deepEqual(S.hwinfo(name + '-nao-existe'), { cpu: -1, gpu: -1, mem: -1 }); } finally { unview(p); close(h); }
});
test('LibreHardwareMonitor: the package or Tctl wins over single cores, memory by its sticks', () => {
  A.deepEqual(S.lhmParse([{ Identifier: '/amdcpu/0/temperature/2', Name: 'Core (Tctl/Tdie)', Value: 72.4 }, { Identifier: '/amdcpu/0/temperature/3', Name: 'CCD1 (Tdie)', Value: 80 }, { Identifier: '/gpu-nvidia/0/temperature/0', Name: 'GPU Core', Value: 58 }, { Identifier: '/gpu-nvidia/0/temperature/2', Name: 'GPU Hot Spot', Value: 70 }, { Identifier: '/memory/dimm/0/temperature/0', Name: 'DIMM #1', Value: 43 }, { Identifier: '/lpc/nct6798d/temperature/1', Name: 'CPU', Value: 40 }]), { cpu: 72, gpu: 58, mem: 43 });
  A.deepEqual(S.lhmParse([{ Identifier: '/intelcpu/0/temperature/1', Name: 'CPU Core #1', Value: 61 }, { Identifier: '/intelcpu/0/temperature/2', Name: 'CPU Core #2', Value: 66 }]), { cpu: 66, gpu: -1, mem: -1 }); A.deepEqual(S.lhmParse(null), { cpu: -1, gpu: -1, mem: -1 });
});
test('the temperatures say where they came from, and a common limit where the maker gives none', () => {
  const t = S.temps(); for (const k of ['cpu', 'gpu', 'mem']) A.ok(t[k] === null || (t[k].c > 0 && t[k].c < 130 && t[k].limit === S.LIMIT[k] && ['windows', 'nvml', 'hwinfo', 'lhm', 'coretemp', 'afterburner'].includes(t[k].from)), k);
  A.deepEqual(S.LIMIT, { cpu: 95, gpu: 90, mem: 85 });
});
