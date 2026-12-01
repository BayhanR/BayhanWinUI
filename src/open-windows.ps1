# Main windows only. Keep minimized windows and skip background surfaces.
if (-not ("BayhanDockVisibility" -as [type])) {
    Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class BayhanDockVisibility {
    private const int DwmwaCloaked = 14;
    private const int ExtendedStyle = -20;
    private const int ToolWindow = 0x80;
    private const int AppWindow = 0x40000;

    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);

    public static bool IsTaskWindow(IntPtr window) {
        if (!IsWindowVisible(window)) return false;
        int style = GetWindowLong(window, ExtendedStyle);
        if ((style & ToolWindow) != 0 && (style & AppWindow) == 0) return false;
        int cloaked;
        return DwmGetWindowAttribute(window, DwmwaCloaked, out cloaked, sizeof(int)) != 0 || cloaked == 0;
    }
}
"@
}
$ignored = 'BayhanWinUI', 'electron', 'NVIDIA Overlay', 'GameBar', 'GameBarFTServer', 'TextInputHost', 'SearchHost', 'ShellExperienceHost', 'StartMenuExperienceHost'
$windows = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
    $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -and
    $_.ProcessName -notin $ignored -and [BayhanDockVisibility]::IsTaskWindow($_.MainWindowHandle) -and $_.MainWindowTitle -notlike 'BayhanWinUİ*'
} | Sort-Object Id | ForEach-Object {
    @{ id = $_.Id; title = $_.MainWindowTitle; handle = $_.MainWindowHandle.ToInt64().ToString(); name = $_.ProcessName; path = $_.Path }
})
ConvertTo-Json -InputObject $windows -Compress
