param([int]$OwnerProcessId, [long]$Dock)
$ErrorActionPreference = "Stop"
Add-Type -ReferencedAssemblies System.dll,System.Core.dll,System.Windows.Forms.dll,System.Drawing.dll -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;

public sealed class DockWorkArea : NativeWindow {
  [StructLayout(LayoutKind.Sequential)]
  private struct Rect {
    public int Left, Top, Right, Bottom;
    public bool Matches(Rect other) {
      return Left == other.Left && Top == other.Top && Right == other.Right && Bottom == other.Bottom;
    }
  }
  [StructLayout(LayoutKind.Sequential)]
  private struct MonitorInfo { public int Size; public Rect Bounds, Work; public uint Flags; }
  [StructLayout(LayoutKind.Sequential)]
  private struct AppBarData {
    public int Size;
    public IntPtr Window;
    public uint Callback, Edge;
    public Rect Bounds;
    public IntPtr Param;
  }
  [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr window);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern uint RegisterWindowMessage(string name);
  [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
  [DllImport("shell32.dll")] private static extern UIntPtr SHAppBarMessage(uint message, ref AppBarData data);

  private const uint NewBar = 0, RemoveBar = 1, QueryPosition = 2, SetPosition = 3, BottomEdge = 3;
  private bool registered, positioned;
  private Rect lastPosition, lastMonitor;
  private int lastTop;
  private bool dirty = true;
  private IntPtr shell;
  private readonly uint callback = RegisterWindowMessage("BayhanWinUI.DockWorkArea");

  private AppBarData Data() {
    return new AppBarData { Size = Marshal.SizeOf(typeof(AppBarData)), Window = Handle, Callback = callback, Edge = BottomEdge };
  }
  protected override void WndProc(ref Message message) {
    if ((uint)message.Msg == callback && message.WParam == IntPtr.Zero) dirty = true;
    base.WndProc(ref message);
  }
  private void Remove() {
    if (!registered) return;
    var data = Data();
    SHAppBarMessage(RemoveBar, ref data);
    registered = positioned = false;
  }
  private void Update(IntPtr dock) {
    Rect window;
    var monitor = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
    var currentShell = GetShellWindow();
    if (shell != currentShell) { shell = currentShell; registered = positioned = false; }
    if (shell == IntPtr.Zero || !IsWindowVisible(dock) || !GetWindowRect(dock, out window) ||
        !GetMonitorInfo(MonitorFromWindow(dock, 2), ref monitor) || window.Top >= monitor.Bounds.Bottom) {
      Remove();
      return;
    }
    var data = Data();
    if (!registered) {
      registered = SHAppBarMessage(NewBar, ref data) != UIntPtr.Zero;
      if (!registered) return;
      data = Data();
    }
    if (positioned && !dirty && lastTop == window.Top && lastMonitor.Matches(monitor.Bounds)) return;
    dirty = false;
    lastTop = window.Top;
    lastMonitor = monitor.Bounds;
    data.Bounds = monitor.Bounds;
    data.Bounds.Top = Math.Max(monitor.Bounds.Top, window.Top);
    SHAppBarMessage(QueryPosition, ref data);
    // Another appbar can already cover part of the dock height.
    data.Bounds.Top = Math.Min(data.Bounds.Bottom, Math.Max(monitor.Bounds.Top, window.Top));
    if (positioned && lastPosition.Matches(data.Bounds)) return;
    lastPosition = data.Bounds;
    positioned = true;
    SHAppBarMessage(SetPosition, ref data);
    var rect = data.Bounds;
    SetWindowPos(Handle, IntPtr.Zero, rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top, 0x14);
  }
  public static void Run(int ownerId, long dockHandle) {
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
    var dock = new IntPtr(dockHandle);
    using (var owner = Process.GetProcessById(ownerId))
    using (var timer = new Timer { Interval = 600 }) {
      var stop = Task.Run(() => Console.ReadLine());
      var bar = new DockWorkArea();
      bar.CreateHandle(new CreateParams());
      try {
        timer.Tick += (sender, args) => {
          if (stop.IsCompleted || owner.HasExited || !IsWindow(dock)) Application.ExitThread();
          else bar.Update(dock);
        };
        if (stop.IsCompleted || owner.HasExited || !IsWindow(dock)) return;
        bar.Update(dock);
        timer.Start();
        Application.Run();
      } finally {
        timer.Stop();
        bar.Remove();
        bar.DestroyHandle();
      }
    }
  }
}
"@
[DockWorkArea]::Run($OwnerProcessId, $Dock)
