param([int]$OwnerProcessId, [long]$Dock, [int]$Flags)
$ErrorActionPreference = "Stop"
Add-Type -ReferencedAssemblies System.dll,System.Core.dll,System.Windows.Forms.dll,System.Drawing.dll -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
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
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr previous, string windowClass, string title);
  [DllImport("user32.dll")] private static extern bool ShowWindowAsync(IntPtr window, int command);

  [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr window, System.Text.StringBuilder name, int size);
  [DllImport("user32.dll")] private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  private delegate void WinEventProc(IntPtr hook, uint eventType, IntPtr window, int objectId, int childId, uint thread, uint time);
  [DllImport("user32.dll")] private static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr module, WinEventProc proc, uint processId, uint threadId, uint flags);
  [DllImport("user32.dll")] private static extern bool UnhookWinEvent(IntPtr hook);

  private readonly HashSet<IntPtr> hiddenTaskbars = new HashSet<IntPtr>();
  private static readonly string[] taskbarClasses = { "Shell_TrayWnd", "Shell_SecondaryTrayWnd" };
  // Start, search, the action center and the tray overflow open on top of the taskbar:
  // Windows shows the taskbar with them, and hiding it again closes them.
  private static readonly string[] shellHosts = { "StartMenuExperienceHost", "SearchHost", "SearchApp", "SearchUI", "ShellExperienceHost" };
  private static readonly string[] shellClasses = { "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "NotifyIconOverflowWindow", "TopLevelWindowForOverflowXamlIsland", "Xaml_WindowedPopupClass" };
  private static string ClassOf(IntPtr window) {
    var name = new System.Text.StringBuilder(80);
    return GetClassName(window, name, name.Capacity) > 0 ? name.ToString() : "";
  }
  private static bool ShellSurfaceOpen() {
    IntPtr window = GetForegroundWindow();
    if (window == IntPtr.Zero) return false;
    if (Array.IndexOf(shellClasses, ClassOf(window)) >= 0) return true;
    uint processId;
    GetWindowThreadProcessId(window, out processId);
    try {
      using (var process = Process.GetProcessById((int)processId)) {
        foreach (var host in shellHosts) if (string.Equals(process.ProcessName, host, StringComparison.OrdinalIgnoreCase)) return true;
      }
    } catch (ArgumentException) { } catch (InvalidOperationException) { }
    return false;
  }
  private int currentFlags;
  private WinEventProc onShellEvent;
  private readonly List<IntPtr> hooks = new List<IntPtr>();
  // Re-hides the taskbar the moment Windows shows it or a shell surface closes,
  // instead of up to a timer tick later (the taskbar flashing up and back down).
  private void WatchShell() {
    onShellEvent = (hook, eventType, window, objectId, childId, thread, time) => {
      if ((currentFlags & 1) == 0) return;
      if (eventType == 0x8002 && (objectId != 0 || Array.IndexOf(taskbarClasses, ClassOf(window)) < 0)) return;
      SetTaskbarsHidden(true);
    };
    hooks.Add(SetWinEventHook(3, 3, IntPtr.Zero, onShellEvent, 0, 0, 0));
    hooks.Add(SetWinEventHook(0x8002, 0x8002, IntPtr.Zero, onShellEvent, 0, 0, 0));
  }
  private void UnwatchShell() {
    foreach (var hook in hooks) if (hook != IntPtr.Zero) UnhookWinEvent(hook);
    hooks.Clear();
  }
  // Windows keeps a background process from taking the foreground; joined to the input of the
  // window in front, this one may hand it to the Start menu.
  [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint attach, uint to, bool join);
  [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] private static extern bool BringWindowToTop(IntPtr window);
  [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
  private static void Focus(string value) {
    long handle;
    if (!long.TryParse(value, out handle) || !IsWindow(new IntPtr(handle))) return;
    var window = new IntPtr(handle);
    uint ignored;
    uint front = GetWindowThreadProcessId(GetForegroundWindow(), out ignored), mine = GetCurrentThreadId();
    bool joined = front != 0 && front != mine && AttachThreadInput(mine, front, true);
    try {
      BringWindowToTop(window);
      SetForegroundWindow(window);
    } finally {
      if (joined) AttachThreadInput(mine, front, false);
    }
  }
  [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr window, int command);
  [DllImport("user32.dll")] private static extern void SwitchToThisWindow(IntPtr window, bool altTab);
  [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
  // A dock button: "activate:<pid>:<handle>" brings the window up, "close:<pid>:<handle>" asks it to
  // close, "toggle:<pid>:<handle>" brings it up or, when it is already in front, minimizes it the
  // way a second click on the Windows taskbar does. Answered with "done <handle> 1|0". bottom-panel.ps1 does the same, but a click had to wait
  // for a new PowerShell to start and compile it first, about a second or two.
  private static void WindowRequest(string value, bool close, bool toggle = false) {
    var parts = value.Split(':');
    long handle; uint processId;
    if (parts.Length != 2 || !uint.TryParse(parts[0], out processId) || !long.TryParse(parts[1], out handle)) return;
    var window = new IntPtr(handle);
    bool done = false;
    uint owner = 0;
    uint target = IsWindow(window) ? GetWindowThreadProcessId(window, out owner) : 0;
    if (target != 0 && owner == processId) {
      if (close) done = PostMessage(window, 0x0010, IntPtr.Zero, IntPtr.Zero);
      else if (GetForegroundWindow() == window && !IsIconic(window)) done = !toggle || Minimize(window);
      else {
        // Windows lets only the process that had the last input change the window in front; the
        // click went to the dock, not here. A press of a key no program uses counts as that input.
        // It comes first: a minimized full-screen game restores itself only once it is let in front
        keybd_event(0xE8, 0, 0, UIntPtr.Zero);
        keybd_event(0xE8, 0, 2, UIntPtr.Zero);
        if (IsIconic(window)) ShowWindow(window, 9);
        uint ignored;
        uint front = GetWindowThreadProcessId(GetForegroundWindow(), out ignored), mine = GetCurrentThreadId();
        bool joinedFront = front != 0 && front != mine && AttachThreadInput(mine, front, true);
        bool joinedTarget = target != mine && target != front && AttachThreadInput(mine, target, true);
        try {
          BringWindowToTop(window);
          SetForegroundWindow(window);
        } finally {
          if (joinedTarget) AttachThreadInput(mine, target, false);
          if (joinedFront) AttachThreadInput(mine, front, false);
        }
        // still behind (a full-screen game in front, or one that stayed minimized): the way Alt+Tab
        // switches, which also restores a minimized window
        if (GetForegroundWindow() != window || IsIconic(window)) {
          SwitchToThisWindow(window, true);
          for (int i = 0; i < 10 && GetForegroundWindow() != window; i++) System.Threading.Thread.Sleep(20);
        }
        done = GetForegroundWindow() == window;
      }
    }
    Print("done " + handle + " " + (done ? "1" : "0"));
  }
  // the way the title bar's minimize button does it: some programs (HWiNFO) ignore ShowWindow from
  // another process but answer SC_MINIMIZE, and some hide to the tray instead
  private static bool Minimize(IntPtr window) {
    PostMessage(window, 0x0112, new IntPtr(0xF020), IntPtr.Zero);
    for (int i = 0; i < 15; i++) {
      if (IsIconic(window) || !IsWindowVisible(window)) return true;
      System.Threading.Thread.Sleep(20);
    }
    ShowWindow(window, 6);
    return IsIconic(window);
  }
  // Where each dock button sits, in screen pixels, from "rects:<handle>,<l>,<t>,<r>,<b>;...". Windows
  // asks the shell hook where a minimizing window should shrink to (HSHELL_GETMINRECT); the answer
  // sends the animation to the window's dock icon instead of the hidden Windows taskbar.
  [StructLayout(LayoutKind.Sequential)] private struct MinRectInfo { public IntPtr Window; public short Left, Top, Right, Bottom; }
  private static volatile Dictionary<long, short[]> minRects = new Dictionary<long, short[]>();
  private static void SetMinRects(string value) {
    var next = new Dictionary<long, short[]>();
    foreach (var entry in value.Split(';')) {
      var parts = entry.Split(',');
      long handle; short l, t, r, b;
      if (parts.Length == 5 && long.TryParse(parts[0], out handle) && short.TryParse(parts[1], out l) && short.TryParse(parts[2], out t) &&
          short.TryParse(parts[3], out r) && short.TryParse(parts[4], out b) && r > l && b > t) next[handle] = new[] { l, t, r, b };
    }
    minRects = next;
  }
  private static bool AnswerMinRect(IntPtr info) {
    if (info == IntPtr.Zero) return false;
    var data = (MinRectInfo)Marshal.PtrToStructure(info, typeof(MinRectInfo));
    short[] rect;
    if (!minRects.TryGetValue(data.Window.ToInt64(), out rect)) return false;
    data.Left = rect[0]; data.Top = rect[1]; data.Right = rect[2]; data.Bottom = rect[3];
    Marshal.StructureToPtr(data, info, false);
    return true;
  }
  private static void PressWindowsKey(string action) {
    bool modern = Environment.OSVersion.Version.Build >= 22000;
    byte key;
    switch (action) {
      case "start": key = 0x5B; break;
      case "taskview": key = 0x09; break;
      case "widgets": if (!modern) return; key = 0x57; break;
      case "notifications": key = modern ? (byte)0x4E : (byte)0x41; break;
      case "quick": key = 0x41; break;
      case "desktop": key = 0x44; break;
      default: return;
    }
    keybd_event(0x5B, 0, 0, UIntPtr.Zero);
    if (key != 0x5B) {
      keybd_event(key, 0, 0, UIntPtr.Zero);
      keybd_event(key, 0, 2, UIntPtr.Zero);
    }
    keybd_event(0x5B, 0, 2, UIntPtr.Zero);
  }
  // Win pressed and released alone opens the BayhanWinUI Start menu instead of Windows Start.
  // Releasing it after an injected no-op key makes Windows treat it as a shortcut, so its Start
  // stays shut; Win+E and the other shortcuts pass through untouched. Our own injected keys are skipped.
  [StructLayout(LayoutKind.Sequential)]
  private struct KeyInfo { public uint Key, Scan, Flags, Time; public UIntPtr Extra; }
  private delegate IntPtr KeyboardProc(int code, IntPtr message, IntPtr info);
  [DllImport("user32.dll")] private static extern IntPtr SetWindowsHookEx(int id, KeyboardProc proc, IntPtr module, uint thread);
  [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr info);
  [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr hook);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr GetModuleHandle(string name);
  private static volatile bool takeWindowsKey;
  // While a game runs every window shown anywhere would wake this process: the shell hook is
  // removed and the timer slows down. The keyboard hook stays, so Win still opens our Start over the
  // game (an exclusive full-screen one hands it to Windows, see startFromWindowsKey); it only looks at
  // the Win key and Alt+Space and lets every other key straight through.
  private static volatile bool gaming;
  private bool quiet;
  private void SetQuiet(bool game, System.Windows.Forms.Timer timer) {
    if (game == quiet) return;
    quiet = game;
    if (game) {
      UnwatchShell();
      timer.Interval = 2000;
    } else {
      WatchShell();
      timer.Interval = 600;
    }
  }
  private KeyboardProc onKey;
  private IntPtr keyHook;
  private bool windowsDown, windowsUsed;
  // Alt+Space opens BayhanWinUI's search. Taken here, before any app: a hotkey another app
  // registered first, or Windows' own window menu (Restore, Move, Size…) would get it otherwise
  private static volatile bool takeAltSpace;
  private bool spaceTaken;
  private IntPtr OnKey(int code, IntPtr message, IntPtr info) {
    if (code >= 0 && (takeAltSpace || spaceTaken)) {
      var press = (KeyInfo)Marshal.PtrToStructure(info, typeof(KeyInfo));
      int kind = message.ToInt32();
      if (press.Key == 0x20 && (press.Flags & 0x10) == 0) {
        bool altDown = (press.Flags & 0x20) != 0;
        if ((kind == 0x104 || kind == 0x100) && altDown && takeAltSpace) {
          if (!spaceTaken) {
            // with the Space taken, Windows would see Alt pressed and let go alone and put the window
            // in front into its menu mode, which eats the next click there (a double-click on its
            // title bar then no longer maximizes it). An unused key in between makes it Alt+key
            keybd_event(0xE8, 0, 0, UIntPtr.Zero);
            keybd_event(0xE8, 0, 2, UIntPtr.Zero);
            Print("search");
          }
          spaceTaken = true;
          return new IntPtr(1);
        }
        if ((kind == 0x105 || kind == 0x101) && spaceTaken) {
          spaceTaken = false;
          return new IntPtr(1);
        }
      }
    }
    if (code >= 0 && takeWindowsKey) {
      var key = (KeyInfo)Marshal.PtrToStructure(info, typeof(KeyInfo));
      int kind = message.ToInt32();
      bool down = kind == 0x100 || kind == 0x104, up = kind == 0x101 || kind == 0x105;
      bool windows = key.Key == 0x5B || key.Key == 0x5C;
      if ((key.Flags & 0x10) == 0) {
        if (windows && down) {
          if (!windowsDown) { windowsDown = true; windowsUsed = false; }
        } else if (windows && up) {
          bool alone = windowsDown && !windowsUsed;
          windowsDown = false;
          if (alone) {
            // Windows opens its own Start on a Win release that follows nothing else. A key sent
            // from here lands after this release, too late: so the real release is held back and
            // sent again behind an unused key, and Windows sees Win+key instead of Win alone
            keybd_event(0xE8, 0, 0, UIntPtr.Zero);
            keybd_event(0xE8, 0, 2, UIntPtr.Zero);
            keybd_event((byte)key.Key, 0, 2, UIntPtr.Zero);
            Print("start");
            return new IntPtr(1);
          }
        } else if (windowsDown && down) windowsUsed = true;
      }
    }
    return CallNextHookEx(keyHook, code, message, info);
  }
  private void WatchKeys() {
    onKey = OnKey;
    using (var process = Process.GetCurrentProcess()) keyHook = SetWindowsHookEx(13, onKey, GetModuleHandle(process.MainModule.ModuleName), 0);
  }
  private void UnwatchKeys() {
    if (keyHook != IntPtr.Zero) UnhookWindowsHookEx(keyHook);
    keyHook = IntPtr.Zero;
  }

  private void SetTaskbarsHidden(bool hide) {
    if (!hide && hiddenTaskbars.Count == 0) return;
    if (hide && ShellSurfaceOpen()) return;
    var current = new HashSet<IntPtr>();
    foreach (var name in taskbarClasses) {
      IntPtr window = IntPtr.Zero;
      while ((window = FindWindowEx(IntPtr.Zero, window, name, null)) != IntPtr.Zero) current.Add(window);
    }
    hiddenTaskbars.IntersectWith(current);
    if (hide) {
      foreach (IntPtr window in current) {
        if (IsWindowVisible(window) && ShowWindowAsync(window, 0)) hiddenTaskbars.Add(window);
      }
    } else {
      foreach (IntPtr window in hiddenTaskbars) ShowWindowAsync(window, 8);
      hiddenTaskbars.Clear();
    }
  }

  private void Apply(IntPtr dock, int flags) {
    currentFlags = flags;
    SetTaskbarsHidden((flags & 1) != 0);
    if ((flags & 2) != 0) Update(dock);
    else Remove();
  }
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
  // Shell hook: which window is in front and which one flashes for attention, as they happen.
  // Lines on stdout: "active <handle> <1 fullscreen, 0 not, - ours> [pid]", "flash <handle>".
  [DllImport("user32.dll")] private static extern bool RegisterShellHookWindow(IntPtr window);
  [DllImport("user32.dll")] private static extern bool DeregisterShellHookWindow(IntPtr window);
  private uint shellMessage;
  [DllImport("user32.dll")] private static extern bool IsZoomed(IntPtr window);
  [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr window, int index);
  private static int ownerPid;
  // the window that came to the front covers its whole screen (a game, a fullscreen video): "1",
  // else "0", and "-" for our own windows. Sent with each switch, the dock need not wait for the
  // system watcher's next reading to hide or come back. The same test as system.ps1's Fullscreen.
  private static string FillsScreen(IntPtr window) {
    if (window == IntPtr.Zero) return "0";
    uint processId;
    GetWindowThreadProcessId(window, out processId);
    if ((int)processId == ownerPid) return "-";
    if (IsZoomed(window) && (GetWindowLong(window, -16) & 0x00C00000) == 0x00C00000) return "0";
    string name = ClassOf(window);
    if (name == "Progman" || name == "WorkerW" || name == "Shell_TrayWnd") return "0";
    Rect rect;
    var monitor = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
    if (!GetWindowRect(window, out rect) || !GetMonitorInfo(MonitorFromWindow(window, 2), ref monitor)) return "0";
    var screen = monitor.Bounds;
    return rect.Left <= screen.Left && rect.Top <= screen.Top && rect.Right >= screen.Right && rect.Bottom >= screen.Bottom ? "1 " + processId : "0 " + processId;
  }
  private static void Print(string line) {
    Console.Out.WriteLine(line);
    Console.Out.Flush();
  }
  private void WatchWindows() {
    shellMessage = RegisterWindowMessage("SHELLHOOK");
    if (shellMessage != 0) RegisterShellHookWindow(Handle);
    var front = GetForegroundWindow();
    Print("active " + front.ToInt64() + " " + FillsScreen(front));
  }
  private void UnwatchWindows() {
    if (shellMessage != 0) DeregisterShellHookWindow(Handle);
  }
  // While our Start menu is open ("clicks:1"), every mouse button press prints "click <x> <y>" in
  // screen pixels. Start opened from the Win key may never get focus, so it would not close on
  // losing it; a press outside its bounds closes it instead. Off again with "clicks:0".
  private delegate IntPtr MouseProc(int code, IntPtr message, IntPtr info);
  [DllImport("user32.dll", EntryPoint = "SetWindowsHookEx")] private static extern IntPtr SetMouseHook(int id, MouseProc proc, IntPtr module, uint thread);
  private const int WatchClicksMessage = 0x8001;
  private static IntPtr barHandle;
  private MouseProc onMouse;
  private IntPtr mouseHook;
  private IntPtr OnMouse(int code, IntPtr message, IntPtr info) {
    int kind = message.ToInt32();
    if (code >= 0 && (kind == 0x201 || kind == 0x204 || kind == 0x207)) Print("click " + Marshal.ReadInt32(info) + " " + Marshal.ReadInt32(info, 4));
    return CallNextHookEx(mouseHook, code, message, info);
  }
  private void WatchClicks(bool on) {
    if (on == (mouseHook != IntPtr.Zero)) return;
    if (on) {
      onMouse = OnMouse;
      using (var process = Process.GetCurrentProcess()) mouseHook = SetMouseHook(14, onMouse, GetModuleHandle(process.MainModule.ModuleName), 0);
    } else {
      UnhookWindowsHookEx(mouseHook);
      mouseHook = IntPtr.Zero;
    }
  }
  protected override void WndProc(ref Message message) {
    if (message.Msg == WatchClicksMessage) WatchClicks(message.WParam != IntPtr.Zero);
    if (shellMessage != 0 && (uint)message.Msg == shellMessage) {
      int code = message.WParam.ToInt32() & 0x7FFF;
      bool flash = message.WParam.ToInt32() == 0x8006;
      if (flash) Print("flash " + message.LParam.ToInt64());
      else if (code == 4) Print("active " + message.LParam.ToInt64() + " " + FillsScreen(message.LParam));
      else if (code == 5) {
        try {
          if (AnswerMinRect(message.LParam)) { message.Result = Marshal.ReadIntPtr(message.LParam); return; }
        } catch (Exception) { }
      }
    }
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
  public static void Run(int ownerId, long dockHandle, int flags) {
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
    var dock = new IntPtr(dockHandle);
    ownerPid = ownerId;
    using (var owner = Process.GetProcessById(ownerId))
    using (var timer = new System.Windows.Forms.Timer { Interval = 600 }) {
      var stop = Task.Run(() => {
        string line;
        while ((line = Console.ReadLine()) != null) {
          int next;
          if (line.StartsWith("key:")) PressWindowsKey(line.Substring(4));
          else if (line.StartsWith("winkey:")) takeWindowsKey = line == "winkey:1";
          else if (line.StartsWith("altspace:")) takeAltSpace = line == "altspace:1";
          else if (line.StartsWith("focus:")) Focus(line.Substring(6));
          else if (line.StartsWith("activate:")) WindowRequest(line.Substring(9), false);
          else if (line.StartsWith("clicks:") && barHandle != IntPtr.Zero) PostMessage(barHandle, WatchClicksMessage, new IntPtr(line == "clicks:1" ? 1 : 0), IntPtr.Zero);
          else if (line.StartsWith("close:")) WindowRequest(line.Substring(6), true);
          else if (line.StartsWith("toggle:")) WindowRequest(line.Substring(7), false, true);
          else if (line.StartsWith("rects:")) SetMinRects(line.Substring(6));
          else if (line.StartsWith("game:")) gaming = line == "game:1";
          else if (int.TryParse(line, out next) && next >= 0 && next <= 3) Interlocked.Exchange(ref flags, next);
        }
      });
      var bar = new DockWorkArea();
      bar.CreateHandle(new CreateParams());
      barHandle = bar.Handle;
      try {
        timer.Tick += (sender, args) => {
          if (stop.IsCompleted || owner.HasExited || !IsWindow(dock)) Application.ExitThread();
          else {
            bar.SetQuiet(gaming, timer);
            bar.Apply(dock, Volatile.Read(ref flags));
          }
        };
        if (stop.IsCompleted || owner.HasExited || !IsWindow(dock)) return;
        bar.Apply(dock, Volatile.Read(ref flags));
        bar.WatchShell();
        bar.WatchKeys();
        bar.WatchWindows();
        timer.Start();
        Application.Run();
      } finally {
        timer.Stop();
        bar.UnwatchShell();
        bar.UnwatchKeys();
        bar.WatchClicks(false);
        bar.UnwatchWindows();
        bar.Remove();
        bar.SetTaskbarsHidden(false);
        bar.DestroyHandle();
      }
    }
  }
}
"@
[DockWorkArea]::Run($OwnerProcessId, $Dock, $Flags)
