// Test window for "close together". With "trava" as argument it freezes two seconds after opening. Opens only on a hidden desktop (named oculto_*); anywhere else it exits at once.
using System; using System.Drawing; using System.Runtime.InteropServices; using System.Text; using System.Windows.Forms;
class Cobaia : Form {
  [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint t);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformationW(IntPtr h, int i, StringBuilder b, int n, out int need);
  protected override bool ShowWithoutActivation { get { return true; } }
  [STAThread] static void Main(string[] args) {
    var b = new StringBuilder(256); int n;
    if (!GetUserObjectInformationW(GetThreadDesktop(GetCurrentThreadId()), 2, b, 512, out n) || !b.ToString().StartsWith("oculto_")) return;
    var f = new Cobaia { Text = "Cobaia", ClientSize = new Size(320, 200) };
    if (args.Length > 0 && args[0] == "trava") { var t = new Timer { Interval = 2000 }; t.Tick += delegate { t.Stop(); System.Threading.Thread.Sleep(args.Length > 1 ? int.Parse(args[1]) : 600000); }; t.Start(); }
    Application.Run(f);
  }
}
