# Top-level app windows, one entry per window (two Explorer or Chrome windows are two entries).
# Keeps minimized windows and skips background surfaces, tool windows, owned popups and cloaked
# windows (other virtual desktops, suspended Store apps).
if (-not ("BayhanDockWindows" -as [type])) {
    Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class BayhanDockWindows {
    private const int DwmwaCloaked = 14;
    private const int ExtendedStyle = -20;
    private const int ToolWindow = 0x80;
    private const int AppWindow = 0x40000;
    private const int NoActivate = 0x08000000;
    private delegate bool EnumProc(IntPtr window, IntPtr data);

    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc proc, IntPtr data);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr window, uint command);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
    [DllImport("user32.dll")] private static extern int GetWindowTextLength(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder name, int size);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);

    private static readonly string[] shellClasses = { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd" };

    public static bool IsTaskWindow(IntPtr window) {
        if (!IsWindowVisible(window)) return false;
        int style = GetWindowLong(window, ExtendedStyle);
        bool app = (style & AppWindow) != 0;
        if (!app && ((style & ToolWindow) != 0 || (style & NoActivate) != 0 || GetWindow(window, 4) != IntPtr.Zero)) return false;
        int cloaked;
        return DwmGetWindowAttribute(window, DwmwaCloaked, out cloaked, sizeof(int)) != 0 || cloaked == 0;
    }

    public sealed class Entry { public long Handle; public int ProcessId; public string Title; }

    public static List<Entry> List() {
        var list = new List<Entry>();
        EnumWindows((window, data) => {
            int length = GetWindowTextLength(window);
            if (length == 0 || !IsTaskWindow(window)) return true;
            var name = new StringBuilder(64);
            GetClassName(window, name, name.Capacity);
            if (Array.IndexOf(shellClasses, name.ToString()) >= 0) return true;
            var title = new StringBuilder(length + 1);
            GetWindowText(window, title, title.Capacity);
            uint processId;
            GetWindowThreadProcessId(window, out processId);
            list.Add(new Entry { Handle = window.ToInt64(), ProcessId = (int)processId, Title = title.ToString() });
            return true;
        }, IntPtr.Zero);
        return list;
    }
}
"@
}
$ignored = 'BayhanWinUI', 'electron', 'NVIDIA Overlay', 'GameBar', 'GameBarFTServer', 'TextInputHost', 'SearchHost', 'ShellExperienceHost', 'StartMenuExperienceHost', 'LockApp'
$entries = [BayhanDockWindows]::List()
$processes = @{}
foreach ($process in Get-Process -Id @($entries | ForEach-Object { $_.ProcessId } | Select-Object -Unique) -ErrorAction SilentlyContinue) { $processes[$process.Id] = $process }
# grouped by process, and by handle inside it, so the order stays put while windows change focus
$windows = @($entries | Where-Object {
    $process = $processes[$_.ProcessId]
    $process -and $process.ProcessName -notin $ignored -and $_.Title -notlike 'BayhanWinUİ*'
} | Sort-Object ProcessId, Handle | ForEach-Object {
    $process = $processes[$_.ProcessId]
    @{ id = $_.ProcessId; title = $_.Title; handle = $_.Handle.ToString(); name = $process.ProcessName; path = $process.Path }
})
ConvertTo-Json -InputObject $windows -Compress
