// Test window for "close together". Opens only on a hidden desktop (named oculto_*); anywhere else it exits at once.
using System; using System.Drawing; using System.Runtime.InteropServices; using System.Text; using System.Windows.Forms;
class Cobaia : Form {
  [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint t);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformationW(IntPtr h, int i, StringBuilder b, int n, out int need);
  protected override bool ShowWithoutActivation { get { return true; } }
  [STAThread] static void Main() {
    var b = new StringBuilder(256); int n;
    if (!GetUserObjectInformationW(GetThreadDesktop(GetCurrentThreadId()), 2, b, 512, out n) || !b.ToString().StartsWith("oculto_")) return;
    Application.Run(new Cobaia { Text = "Cobaia", ClientSize = new Size(320, 200) });
  }
}
