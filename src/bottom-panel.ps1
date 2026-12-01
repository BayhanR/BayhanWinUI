param([ValidateSet('list','activate','close','start','taskview','widgets','notifications','quick','desktop')][string]$Action, [int]$WindowProcessId = 0, [long]$ExpectedHandle = 0)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$windowsKey = @{ taskview = 0x09; widgets = 0x57; notifications = 0x4E; quick = 0x41; desktop = 0x44 }
if ($windowsKey.ContainsKey($Action)) {
    if ($Action -eq 'widgets' -and [Environment]::OSVersion.Version.Build -lt 22000) { 'false'; exit }
    if ($Action -eq 'notifications' -and [Environment]::OSVersion.Version.Build -lt 22000) { $Action = 'quick' }
    Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public static class BayhanWindowsShortcut {
    [DllImport("user32.dll")]
    private static extern void keybd_event(byte key, byte scan, uint flags, System.UIntPtr extra);
    public static void Press(byte key) {
        keybd_event(0x5B, 0, 0, System.UIntPtr.Zero);
        keybd_event(key, 0, 0, System.UIntPtr.Zero);
        keybd_event(key, 0, 2, System.UIntPtr.Zero);
        keybd_event(0x5B, 0, 2, System.UIntPtr.Zero);
    }
}
"@
    [BayhanWindowsShortcut]::Press([byte]$windowsKey[$Action])
    'true'
    exit
}
switch ($Action) {
    'list' { & (Join-Path $PSScriptRoot 'open-windows.ps1') }
    'start' {
        (New-Object -ComObject WScript.Shell).SendKeys('^{ESC}')
        'true'
    }
    { $_ -in 'close','activate' -and $ExpectedHandle -ne 0 } {
        if ($ExpectedHandle -eq 0 -or $WindowProcessId -le 0) { 'false'; return }
        Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class BayhanWindowAction {
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr handle, out uint processId);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool PostMessage(IntPtr handle, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr handle);
    [DllImport("user32.dll")] private static extern bool ShowWindowAsync(IntPtr handle, int command);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr handle);
    public static bool Request(long handle, uint processId, bool close) {
        var window = new IntPtr(handle);
        uint owner;
        if (GetWindowThreadProcessId(window, out owner) == 0 || owner != processId) return false;
        if (close) return PostMessage(window, 0x0010, IntPtr.Zero, IntPtr.Zero);
        ShowWindowAsync(window, IsIconic(window) ? 9 : 5);
        return SetForegroundWindow(window);
    }
}
"@
        $done = [BayhanWindowAction]::Request($ExpectedHandle, [uint32]$WindowProcessId, ($Action -eq 'close'))
        if (!$done -and $Action -eq 'activate') {
            $process = Get-Process -Id $WindowProcessId -ErrorAction SilentlyContinue
            if ($process -and $process.MainWindowHandle.ToInt64() -eq $ExpectedHandle) {
                $done = (New-Object -ComObject WScript.Shell).AppActivate($WindowProcessId)
            }
        }
        ConvertTo-Json -InputObject $done -Compress
        return
    }
    'activate' {
        $window = Get-Process -Id $WindowProcessId -ErrorAction SilentlyContinue
        if ($window -and $window.MainWindowHandle -ne 0) {
            $opened = (New-Object -ComObject WScript.Shell).AppActivate($window.Id)
            ConvertTo-Json -InputObject $opened -Compress
        } else { 'false' }
    }
}
