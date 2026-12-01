param([ValidateSet('list','activate','start','taskview','widgets','notifications','quick','desktop')][string]$Action, [int]$WindowProcessId = 0)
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
    'list' {
        $windows = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
            $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -and
            $_.Id -ne $WindowProcessId -and $_.ProcessName -ne 'BayhanWinUI'
        } | Sort-Object ProcessName | ForEach-Object {
            @{ id = $_.Id; title = $_.MainWindowTitle; name = $_.ProcessName }
        })
        ConvertTo-Json -InputObject $windows -Compress
    }
    'start' {
        (New-Object -ComObject WScript.Shell).SendKeys('^{ESC}')
        'true'
    }
    'activate' {
        $window = Get-Process -Id $WindowProcessId -ErrorAction SilentlyContinue
        if ($window -and $window.MainWindowHandle -ne 0) {
            $opened = (New-Object -ComObject WScript.Shell).AppActivate($window.Id)
            ConvertTo-Json -InputObject $opened -Compress
        } else { 'false' }
    }
}
