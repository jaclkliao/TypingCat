Add-Type -AssemblyName UIAutomationClient
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class KuroPassword {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct GUITHREADINFO {
    public int cbSize, flags;
    public IntPtr hwndActive, hwndFocus, hwndCapture, hwndMenuOwner, hwndMoveSize, hwndCaret;
    public RECT rcCaret;
  }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr processId);
  [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint idThread, ref GUITHREADINFO info);
  [DllImport("user32.dll", EntryPoint="GetWindowLongW")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder name, int maxCount);
  public static bool LegacyPassword() {
    IntPtr foreground = GetForegroundWindow();
    uint thread = GetWindowThreadProcessId(foreground, IntPtr.Zero);
    GUITHREADINFO info = new GUITHREADINFO();
    info.cbSize = Marshal.SizeOf(typeof(GUITHREADINFO));
    if (!GetGUIThreadInfo(thread, ref info) || info.hwndFocus == IntPtr.Zero) return false;
    System.Text.StringBuilder name = new System.Text.StringBuilder(128);
    GetClassName(info.hwndFocus, name, name.Capacity);
    return name.ToString().Equals("Edit", StringComparison.OrdinalIgnoreCase)
      && (GetWindowLong(info.hwndFocus, -16) & 0x20) != 0;
  }
}
'@
while ($true) {
  try {
    $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
    $secure = $focused -and $focused.Current.IsPassword
    if (-not $secure) { $secure = [KuroPassword]::LegacyPassword() }
    if ($secure) { [Console]::WriteLine('1') } else { [Console]::WriteLine('0') }
  } catch { [Console]::WriteLine('?') }
  Start-Sleep -Milliseconds 500
}
