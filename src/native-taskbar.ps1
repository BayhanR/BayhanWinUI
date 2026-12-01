param([Parameter(Mandatory=$true)][int]$OwnerProcessId)
$ErrorActionPreference = "Stop"
Add-Type @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading.Tasks;

public static class NativeTaskbar {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr previous, string windowClass, string title);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] private static extern bool ShowWindowAsync(IntPtr window, int command);

  private static HashSet<IntPtr> Windows() {
    var windows = new HashSet<IntPtr>();
    foreach (string name in new[] { "Shell_TrayWnd", "Shell_SecondaryTrayWnd" }) {
      IntPtr window = IntPtr.Zero;
      while ((window = FindWindowEx(IntPtr.Zero, window, name, null)) != IntPtr.Zero) windows.Add(window);
    }
    return windows;
  }

  public static void Run(int ownerId) {
    var hidden = new HashSet<IntPtr>();
    using (var owner = Process.GetProcessById(ownerId)) {
      var stop = Task.Run(() => Console.ReadLine());
      try {
        while (!owner.HasExited && !stop.IsCompleted) {
          var windows = Windows();
          hidden.IntersectWith(windows);
          foreach (IntPtr window in windows) {
            if (IsWindowVisible(window) && ShowWindowAsync(window, 0)) hidden.Add(window);
          }
          stop.Wait(1000);
        }
      } finally {
        hidden.IntersectWith(Windows());
        foreach (IntPtr window in hidden) ShowWindowAsync(window, 8);
      }
    }
  }
}
"@
[NativeTaskbar]::Run($OwnerProcessId)
