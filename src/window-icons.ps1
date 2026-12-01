param([string]$Requests)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class BayhanWindowIcons {
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint owner);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr kind, IntPtr extra, uint flags, uint timeout, out IntPtr result);
    [DllImport("user32.dll", EntryPoint = "GetClassLongPtrW")] static extern IntPtr GetClassLongPtr(IntPtr window, int index);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
    static IntPtr Ask(IntPtr window, int kind, uint dpi) {
        IntPtr icon;
        return SendMessageTimeout(window, 0x007f, new IntPtr(kind), new IntPtr(dpi), 2, 40, out icon) != IntPtr.Zero ? icon : IntPtr.Zero;
    }
    public static IntPtr Find(long handle, uint process) {
        IntPtr window = new IntPtr(handle);
        uint owner;
        if (GetWindowThreadProcessId(window, out owner) == 0 || owner != process) return IntPtr.Zero;
        uint dpi = GetDpiForWindow(window);
        IntPtr icon = Ask(window, 1, dpi);
        if (icon == IntPtr.Zero) icon = GetClassLongPtr(window, -14);
        if (icon == IntPtr.Zero) icon = Ask(window, 2, dpi);
        return icon != IntPtr.Zero ? icon : GetClassLongPtr(window, -34);
    }
}
"@
$result = @{}
foreach ($request in ($Requests -split ",")) {
    if ($request -notmatch "^(\d+):(\d+)$") { continue }
    $processId = [uint32]$Matches[1]
    $windowId = [long]$Matches[2]
    try {
        $handle = [BayhanWindowIcons]::Find($windowId, $processId)
        if ($handle -eq [IntPtr]::Zero) { continue }
        $bitmap = [Drawing.Icon]::FromHandle($handle).ToBitmap()
        $stream = [IO.MemoryStream]::new()
        try {
            $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
            $result[[string]$processId] = 'data:image/png;base64,' + [Convert]::ToBase64String($stream.ToArray())
        } finally {
            $bitmap.Dispose()
            $stream.Dispose()
        }
    } catch { }
}
ConvertTo-Json -InputObject $result -Compress
