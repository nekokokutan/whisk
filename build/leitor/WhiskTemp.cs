// Whisk's temperature reader: a small Windows service that asks the PawnIO driver for the processor and memory
// temperatures and shares only those numbers. It takes no commands: a program can only ask for "one more reading".
// Built with the C# compiler that comes with Windows (C# 5), so it needs nothing installed.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

[assembly: AssemblyTitle("Whisk - leitor de temperatura")]
[assembly: AssemblyProduct("Whisk")]
[assembly: AssemblyCompany("7ZONE")]
[assembly: AssemblyVersion("2.0.0.0")]
[assembly: AssemblyFileVersion("2.0.0.0")]

static class Win {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern SafeFileHandle CreateFileW(string p, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr t);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool DeviceIoControl(SafeFileHandle h, uint code, byte[] i, int il, byte[] o, int ol, out int n, IntPtr ov);
  [DllImport("kernel32.dll")] public static extern ulong GetTickCount64();
  [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentThread();
  [DllImport("kernel32.dll")] public static extern UIntPtr SetThreadAffinityMask(IntPtr t, UIntPtr mask);
}

// One PawnIO module, loaded in its own handle.
sealed class Module : IDisposable {
  const uint Load = (41394u << 16) | (0x821 << 2), Run = (41394u << 16) | (0x841 << 2);
  readonly SafeFileHandle h;
  Module(SafeFileHandle x) { h = x; }
  // null when the driver is not there, or when the module says it is for other hardware.
  public static Module Open(string name) {
    byte[] bin; using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)) { if (s == null) return null; bin = new byte[s.Length]; int at = 0, n; while (at < bin.Length && (n = s.Read(bin, at, bin.Length - at)) > 0) at += n; }
    var h = Win.CreateFileW(@"\\?\GLOBALROOT\Device\PawnIO", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero); int r;
    if (h.IsInvalid) { h.Dispose(); return null; }
    if (!Win.DeviceIoControl(h, Load, bin, bin.Length, null, 0, out r, IntPtr.Zero)) { h.Dispose(); return null; }
    return new Module(h);
  }
  public static bool Driver() { using (var h = Win.CreateFileW(@"\\?\GLOBALROOT\Device\PawnIO", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) return !h.IsInvalid; }
  public bool Call(string fn, long[] input, long[] output) {
    var i = new byte[32 + input.Length * 8]; Encoding.ASCII.GetBytes(fn, 0, Math.Min(31, fn.Length), i, 0); Buffer.BlockCopy(input, 0, i, 32, input.Length * 8);
    var o = new byte[output.Length * 8]; int n; if (!Win.DeviceIoControl(h, Run, i, i.Length, o, o.Length, out n, IntPtr.Zero) || n < o.Length) return false;
    Buffer.BlockCopy(o, 0, output, 0, o.Length); return true;
  }
  public bool Read(string fn, long arg, out long v) { var o = new long[1]; bool ok = Call(fn, new[] { arg }, o); v = o[0]; return ok; }
  public void Dispose() { h.Dispose(); }
}

// The arithmetic, apart from the hardware, so the tests can check it. Tenths of a degree; None = no believable number.
static class Calc {
  public const int None = -1;
  public static int Ok(int t) { return t >= 50 && t <= 1200 ? t : None; }
  public static int Amd(uint raw, string name) {
    if (raw == 0 || raw == 0xFFFFFFFF) return None; int t = (int)(raw >> 21) * 125 / 100;
    if ((raw & 0x80000) != 0 || (raw & 0x30000) == 0x30000) t -= 490;
    if (Has(name, "1600X", "1700X", "1800X")) t -= 200; else if (Has(name, "Threadripper 19", "Threadripper 29")) t -= 270; else if (Has(name, "2700X")) t -= 100;
    return Ok(t);
  }
  static bool Has(string s, params string[] l) { foreach (var x in l) if (s != null && s.IndexOf(x, StringComparison.OrdinalIgnoreCase) >= 0) return true; return false; }
  // Degrees at which the maker slows the chip down; the reading is how far below it the chip is.
  public static int Tj(long target) { int t = (int)(target >> 16) & 0xFF; return t >= 60 && t <= 125 ? t : None; }
  public static int Intel(long status, int tj) { return tj == None || (status & 0x80000000L) == 0 ? None : Ok((tj - (int)((status >> 16) & 0x7F)) * 10); }
  // DDR4 sensor (JC-42.4): 13 bits, 1/16 degree, high byte first. DDR5 hub (SPD5118): 1/4 degree from bit 2, low byte first.
  public static int Ddr4(int word) { int w = ((word & 0xFF) << 8) | ((word >> 8) & 0xFF); return (w & 0x1000) != 0 ? None : Dimm((w & 0xFFF) * 10 / 16); }
  public static int Ddr5(int word) { return (word & 0x1000) != 0 ? None : Dimm(((word & 0xFFF) >> 2) * 10 / 4); }
  // What a memory stick says about itself: 1 has a sensor, 0 has none, None when this is not a whole DDR4 description (bytes 0 to 3, and 14).
  public static int Spd4(int w0, int w2, int w14) { if (w0 < 0 || w2 < 0 || w14 < 0) return None; int size = w0 & 0x0F, rev = w0 >> 8; return size < 1 || size > 4 || rev < 0x10 || rev > 0x1F || (w2 & 0xFF) != 0x0C ? None : (w14 >> 7) & 1; }
  static int Dimm(int t) { return t >= 50 && t <= 1100 ? t : None; }
  public static int Median(int a, int b, int c) { return Math.Max(Math.Min(a, b), Math.Min(Math.Max(a, b), c)); }
}

sealed class Reader : IDisposable {
  Module amd, intel, bus; readonly List<int[]> dimms = new List<int[]>(); // [address, 4 or 5]
  readonly string name; readonly Mutex pci, smb; int tj = Calc.None; bool found; ulong looked; int bad;
  int sticks, without; // memory sticks that answered, and how many of them say they were made without a sensor
  public int Sticks { get { return sticks; } }
  public bool Without { get { return sticks > 0 && without == sticks; } }
  public int Limit { get { return tj; } }
  public bool Driver { get; private set; }
  public Reader() {
    using (var k = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0")) name = k == null ? "" : Convert.ToString(k.GetValue("ProcessorNameString"));
    pci = Shared(@"Global\Access_PCI"); smb = Shared(@"Global\Access_SMBUS.HTP.Method");
  }
  // The names every monitoring program uses to take turns on the hardware.
  static Mutex Shared(string n) {
    var s = new MutexSecurity(); s.AddAccessRule(new MutexAccessRule(new SecurityIdentifier(WellKnownSidType.WorldSid, null), MutexRights.FullControl, AccessControlType.Allow)); bool made;
    try { return new Mutex(false, n, out made, s); } catch (UnauthorizedAccessException) { try { return Mutex.OpenExisting(n, MutexRights.Synchronize | MutexRights.Modify); } catch { return null; } } catch { return null; }
  }
  // No turn, no reading: another program is on the hardware right now.
  static bool Turn(Mutex m, int ms, Action f) { if (m == null) return false; try { if (!m.WaitOne(ms)) return false; } catch (AbandonedMutexException) { } try { f(); return true; } finally { m.ReleaseMutex(); } }
  void Open() {
    if (amd != null || intel != null) return; Driver = Module.Driver(); if (!Driver) return;
    amd = Module.Open("AMDFamily17.bin"); if (amd == null) intel = Module.Open("IntelMSR.bin");
  }
  public void Close() { if (amd != null) amd.Dispose(); if (intel != null) intel.Dispose(); if (bus != null) bus.Dispose(); amd = intel = bus = null; dimms.Clear(); found = false; looked = 0; }
  int CpuOnce() {
    int t = Calc.None; long v;
    if (amd != null) { uint raw = 0; Turn(pci, 100, () => { long x; if (amd.Read("ioctl_read_smn", 0x59800, out x)) raw = (uint)x; }); return Calc.Amd(raw, name); }
    if (intel == null) return t; if (intel.Read("ioctl_read_msr", 0x1A2, out v)) tj = Calc.Tj(v); if (tj == Calc.None) return t;
    if (intel.Read("ioctl_read_msr", 0x1B1, out v)) t = Calc.Intel(v, tj); if (t != Calc.None) return t;
    for (int i = 0; i < Math.Min(64, Environment.ProcessorCount); i++) { // older ones only tell it core by core
      var old = Win.SetThreadAffinityMask(Win.GetCurrentThread(), new UIntPtr(1UL << i)); if (old == UIntPtr.Zero) continue;
      try { if (intel.Read("ioctl_read_msr", 0x19C, out v)) t = Math.Max(t, Calc.Intel(v, tj)); } finally { Win.SetThreadAffinityMask(Win.GetCurrentThread(), old); }
    }
    return t;
  }
  // The middle of three readings, so that one odd number never gets out.
  public int Cpu() {
    Thread.BeginThreadAffinity(); try {
      Open(); int a = CpuOnce(); Thread.Sleep(15); int b = CpuOnce(); Thread.Sleep(15); int c = CpuOnce(), t = Calc.Median(a, b, c);
      if (t == Calc.None && ++bad >= 3) { bad = 0; Close(); } else if (t != Calc.None) bad = 0; return t; // three failures: starts over with a new handle, as after sleep
    } finally { Thread.EndThreadAffinity(); }
  }
  int Word(int addr, int cmd) { var o = new long[1]; return bus.Call("ioctl_smbus_xfer", new long[] { addr, 1, cmd, 3, 0, 0, 0, 0, 0 }, o) ? (int)o[0] & 0xFFFF : -1; }
  // Only reads, and only believes a chip that says what it is.
  void Look() {
    sticks = without = 0; dimms.Clear();
    for (int a = 0x50; a < 0x58; a++) {
      int id = Word(a, 0); if (id < 0) continue; if (id == 0x1851) { sticks++; dimms.Add(new[] { a, 5 }); continue; } // SPD5118
      int says = Calc.Spd4(id, Word(a, 2), Word(a, 14)); if (says == Calc.None) { sticks++; continue; }
      sticks++; if (says == 0) without++; int s = a - 0x38, maker = Word(s, 6); if (maker <= 0 || maker == 0xFFFF) continue; // the sensor of the stick at 0x5n answers at 0x1n
      maker = ((maker & 0xFF) << 8) | (maker >> 8); if (says == 1 || Array.IndexOf(Makers, maker) >= 0) { if (says == 0) without--; dimms.Add(new[] { s, 4 }); }
    }
  }
  static readonly int[] Makers = { 0x11D4, 0x1114, 0x1C68, 0x132D, 0x001F, 0x1B09, 0x00B3, 0x004D, 0x0054, 0x1131, 0x104A, 0x1C85, 0x1055 }; // PCI numbers of who makes these sensors, as in Linux's jc42
  public List<int> Dimms() {
    var l = new List<int>(); if (amd == null && intel == null) return l;
    if (!found && (looked == 0 || Win.GetTickCount64() - looked > (Without ? 3600000UL : 60000UL))) {
      looked = Math.Max(1, Win.GetTickCount64()); if (bus == null) bus = Module.Open(amd != null ? "SmbusPIIX4.bin" : "SmbusI801.bin");
      if (bus != null) Turn(smb, 200, Look); found = dimms.Count > 0;
    }
    if (found) Turn(smb, 200, () => { foreach (var d in dimms) { int w = d[1] == 5 ? Word(d[0], 0x31) : Word(d[0], 5); l.Add(w < 0 ? Calc.None : d[1] == 5 ? Calc.Ddr5(w) : Calc.Ddr4(w)); } });
    return l;
  }
  public void Dispose() { Close(); if (pci != null) pci.Dispose(); if (smb != null) smb.Dispose(); }
}

// What Whisk reads: 64 bytes, readable by everyone and written only here.
// 0 'WTMP', 4 version, 8 count (odd while writing), 12 bits: 0 driver found, 1 every stick says it has no sensor, 8-15 sticks that answered, 16-23 revision of this program, 16 clock (ms since Windows started), 24 processor, 28 its limit in degrees, 32 how many sticks, 36.. up to 7 sticks
sealed class Board : IDisposable {
  readonly MemoryMappedFile f; readonly MemoryMappedViewAccessor v; int n;
  public Board(string name) {
    var s = new MemoryMappedFileSecurity(); s.AddAccessRule(new AccessRule<MemoryMappedFileRights>(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), MemoryMappedFileRights.FullControl, AccessControlType.Allow));
    s.AddAccessRule(new AccessRule<MemoryMappedFileRights>(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), MemoryMappedFileRights.FullControl, AccessControlType.Allow));
    s.AddAccessRule(new AccessRule<MemoryMappedFileRights>(new SecurityIdentifier(WellKnownSidType.AuthenticatedUserSid, null), MemoryMappedFileRights.Read, AccessControlType.Allow));
    f = MemoryMappedFile.CreateNew(name, 64, MemoryMappedFileAccess.ReadWrite, MemoryMappedFileOptions.None, s, HandleInheritability.None); v = f.CreateViewAccessor(0, 64); v.Write(4, 1); v.Write(24, -1); v.Write(28, -1); v.Write(0, 0x504D5457);
  }
  public void Write(int about, int cpu, int limit, List<int> dimms) {
    v.Write(8, ++n); Thread.MemoryBarrier(); v.Write(12, about); v.Write(24, cpu); v.Write(28, limit); int c = Math.Min(7, dimms.Count); v.Write(32, c); for (int i = 0; i < 7; i++) v.Write(36 + i * 4, i < c ? dimms[i] : -1);
    v.Write(16, Win.GetTickCount64()); Thread.MemoryBarrier(); v.Write(8, ++n);
  }
  public void Dispose() { v.Dispose(); f.Dispose(); }
}

sealed class Service : ServiceBase {
  const int Rev = 2; // also REV in src/core/leitor.js
  public const string Id = "WhiskTemp", Ask = @"Global\WhiskTemp-ask", Out = @"Global\WhiskTemp";
  readonly ManualResetEvent stop = new ManualResetEvent(false); Thread work, watch; long busy;
  public Service() { ServiceName = Id; CanShutdown = true; AutoLog = false; }
  protected override void OnStart(string[] a) { work = new Thread(Loop) { IsBackground = true }; work.Start(); watch = new Thread(Watch) { IsBackground = true }; watch.Start(); }
  protected override void OnStop() { stop.Set(); if (work != null) work.Join(5000); }
  protected override void OnShutdown() { stop.Set(); }
  // A reading that never comes back: the service leaves and Windows starts it again. Whisk itself never waits for it.
  void Watch() { while (!stop.WaitOne(2000)) { long b = Interlocked.Read(ref busy); if (b != 0 && (long)Win.GetTickCount64() - b > 15000) Environment.Exit(1); } }
  void Loop() {
    try {
      var s = new EventWaitHandleSecurity(); s.AddAccessRule(new EventWaitHandleAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), EventWaitHandleRights.FullControl, AccessControlType.Allow));
      s.AddAccessRule(new EventWaitHandleAccessRule(new SecurityIdentifier(WellKnownSidType.AuthenticatedUserSid, null), EventWaitHandleRights.Modify | EventWaitHandleRights.Synchronize, AccessControlType.Allow)); bool made;
      using (var ask = new EventWaitHandle(false, EventResetMode.AutoReset, Ask, out made, s)) using (var board = new Board(Out)) using (var r = new Reader()) {
        var none = new List<int>(); var sticks = none; ulong sticksAt = 0;
        for (;;) {
          int w = WaitHandle.WaitAny(new WaitHandle[] { stop, ask }, 60000); if (w == 0) return;
          if (w != 1) { r.Close(); sticks = none; sticksAt = 0; continue; } // nobody asked for a minute: lets go of the driver
          Interlocked.Exchange(ref busy, (long)Win.GetTickCount64());
          try { int cpu = r.Cpu(); ulong now = Win.GetTickCount64(); if (sticksAt == 0 || now - sticksAt > 8000) { sticks = r.Dimms(); sticksAt = now; } board.Write((r.Driver ? 1 : 0) | (r.Without ? 2 : 0) | (r.Sticks & 0xFF) << 8 | Rev << 16, cpu, r.Limit, sticks); } finally { Interlocked.Exchange(ref busy, 0); }
          if (stop.WaitOne(900)) return; // at most one reading a second, however much is asked
        }
      }
    } catch { Environment.Exit(1); }
  }
}

// Turning on and off, once, with the administrator question of Windows. Exit code: 0 done, others in the table of src/core/leitor.js.
static class Setup {
  static readonly string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "7ZONE", "Whisk Temperatura"), Exe = Path.Combine(Dir, "WhiskTemp.exe");
  const string Mark = @"SOFTWARE\7ZONE\WhiskTemp", Pawn = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\PawnIO", Sha = "1f519a22e47187f70a1379a48ca604981c4fcf694f4e65b734aaa74a9fba3032";
  static RegistryKey Hklm() { return RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64); }
  static Version Have() { using (var b = Hklm()) using (var k = b.OpenSubKey(Pawn)) { Version v; return k != null && Version.TryParse(Convert.ToString(k.GetValue("DisplayVersion")), out v) ? v : null; } }
  static int Run(string exe, string args, int ms) { using (var p = Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Environment.SystemDirectory })) { if (!p.WaitForExit(ms)) { try { p.Kill(); } catch { } return -1; } return p.ExitCode; } }
  static int Sc(string args) { return Run(Path.Combine(Environment.SystemDirectory, "sc.exe"), args, 30000); }
  static ServiceController Find() { foreach (var s in ServiceController.GetServices()) if (s.ServiceName == Service.Id) return s; return null; }
  static bool Gone() {
    var s = Find(); if (s == null) return true; try { if (s.Status != ServiceControllerStatus.Stopped) { s.Stop(); s.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(20)); } } catch { } finally { s.Dispose(); }
    Sc("delete " + Service.Id); for (int i = 0; i < 50; i++) { s = Find(); if (s == null) return true; s.Dispose(); Thread.Sleep(200); } return false;
  }
  static bool Delete(string p) { for (int i = 0; i < 25; i++) { try { if (File.Exists(p)) File.Delete(p); return true; } catch { Thread.Sleep(200); } } return false; }
  // The installer is copied to a folder only administrators can change, and only then checked and run.
  static int Driver(string setup) {
    var v = Have(); if (v != null && v >= new Version(2, 1)) return 0; if (!File.Exists(setup)) return 20; bool ours = v == null; string p = Path.Combine(Dir, "PawnIO_setup.exe");
    try {
      File.Copy(setup, p, true); using (var f = new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.Read)) {
        using (var h = SHA256.Create()) if (BitConverter.ToString(h.ComputeHash(f)).Replace("-", "").ToLowerInvariant() != Sha) return 21;
        int r = Run(p, "-install -silent", 120000); if (r == 3010) { Own(ours); return 3010; } if (r != 0) return 22;
      }
      Own(ours); return Have() == null ? 22 : 0;
    } finally { Delete(p); }
  }
  static void Own(bool ours) { if (ours) using (var b = Hklm()) using (var k = b.CreateSubKey(Mark)) k.SetValue("Driver", 1, RegistryValueKind.DWord); }
  public static int On(string setup) {
    if (!Environment.Is64BitOperatingSystem || !Environment.Is64BitProcess) return 10; if (!Gone()) return 30; Directory.CreateDirectory(Dir); int d = Driver(setup); if (d != 0 && d != 3010) { Clean(); return d; }
    if (!Delete(Exe)) return 31; File.Copy(Assembly.GetExecutingAssembly().Location, Exe, true);
    if (Sc("create " + Service.Id + " binPath= \"\\\"" + Exe + "\\\"\" start= auto DisplayName= \"Whisk - leitor de temperatura\"") != 0) { Clean(); return 32; }
    Sc("description " + Service.Id + " \"Le a temperatura do processador e da memoria para o Whisk. So le, e fica parado com o Whisk fechado.\"");
    Sc("failure " + Service.Id + " reset= 86400 actions= restart/5000/restart/60000/restart/600000"); Sc("privs " + Service.Id + " SeChangeNotifyPrivilege/SeCreateGlobalPrivilege");
    if (d == 3010) return 3010; return Sc("start " + Service.Id) == 0 ? 0 : 33;
  }
  static void Clean() { Delete(Exe); try { if (Directory.Exists(Dir) && Directory.GetFileSystemEntries(Dir).Length == 0) Directory.Delete(Dir); } catch { } }
  // The driver goes too, but only when Whisk is who put it there.
  public static int Off() {
    if (!Gone()) return 30; int r = 0; bool ours; using (var b = Hklm()) using (var k = b.OpenSubKey(Mark)) ours = k != null && Convert.ToInt32(k.GetValue("Driver", 0)) == 1;
    if (ours && Have() != null) { string exe = null; using (var b = Hklm()) using (var k = b.OpenSubKey(Pawn)) exe = Program(Convert.ToString(k.GetValue("UninstallString"))); r = exe == null ? 40 : Run(exe, "-uninstall -silent", 120000); if (r != 0 && r != 3010) r = 40; }
    if (r != 40) using (var b = Hklm()) b.DeleteSubKeyTree(Mark, false); Clean(); return r;
  }
  static string Program(string s) { s = (s ?? "").Trim(); int e = s.StartsWith("\"") ? s.IndexOf('"', 1) : s.IndexOf(".exe", StringComparison.OrdinalIgnoreCase); if (e < 0) return null; s = s.StartsWith("\"") ? s.Substring(1, e - 1) : s.Substring(0, e + 4); return File.Exists(s) ? s : null; }
}

static class Program {
  static int Main(string[] a) {
    try {
      if (a.Length == 0) { ServiceBase.Run(new Service()); return 0; }
      if (a[0] == "ligar") return Setup.On(a.Length > 1 ? a[1] : "");
      if (a[0] == "remover") return Setup.Off();
      if (a[0] == "conta") return Check(a); // the arithmetic, for the tests
      return 2;
    } catch (UnauthorizedAccessException) { return 5; } catch { return 1; }
  }
  static int Check(string[] a) {
    for (int i = 1; i < a.Length; i++) {
      var p = a[i].Split(':'); long x = Convert.ToInt64(p[1], 16); int r = p[0] == "amd" ? Calc.Amd((uint)x, p.Length > 2 ? p[2] : "") : p[0] == "tj" ? Calc.Tj(x) : p[0] == "intel" ? Calc.Intel(x, int.Parse(p[2])) : p[0] == "ddr4" ? Calc.Ddr4((int)x) : p[0] == "ddr5" ? Calc.Ddr5((int)x) : p[0] == "spd" ? Calc.Spd4((int)x, Convert.ToInt32(p[2], 16), Convert.ToInt32(p[3], 16)) : p[0] == "meio" ? Calc.Median((int)x, int.Parse(p[2]), int.Parse(p[3])) : -9;
      Console.WriteLine(r);
    }
    return 0;
  }
}
