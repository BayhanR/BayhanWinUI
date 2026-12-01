$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class BayhanShell {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string type, string name);
    [DllImport("user32.dll")]
    private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    public static void FocusTray() {
        keybd_event(0x5B, 0, 0, UIntPtr.Zero); keybd_event(0x42, 0, 0, UIntPtr.Zero);
        keybd_event(0x42, 0, 2, UIntPtr.Zero); keybd_event(0x5B, 0, 2, UIntPtr.Zero);
    }
    public static IntPtr Taskbar() { return FindWindow("Shell_TrayWnd", null); }
}
"@
$handle = [BayhanShell]::Taskbar()
if ($handle -eq [IntPtr]::Zero) { 'false'; return }
$taskbar = [Windows.Automation.AutomationElement]::FromHandle($handle)
$type = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
$buttons = $taskbar.FindAll([Windows.Automation.TreeScope]::Descendants, $type)
foreach ($button in $buttons) {
    $info = $button.Current
    if ($info.AutomationId -eq 'ShowHiddenIcons_Button' -or
        $info.Name -match '^(Show hidden icons|Notification Chevron|Gizli simgeleri göster|Gizli simgeleri görüntüle|Ausgeblendete Symbole einblenden|Afficher les icônes cachées)$') {
        $invoke = $null
        if ($button.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
            $invoke.Invoke()
            'true'
            return
        }
    }
}
# Some Explorer builds expose the tray button only after keyboard focus reaches it.
[BayhanShell]::FocusTray()
Start-Sleep -Milliseconds 180
$focused = [Windows.Automation.AutomationElement]::FocusedElement
if ($focused -and ($focused.Current.AutomationId -eq 'ShowHiddenIcons_Button' -or
    $focused.Current.Name -match 'Show hidden icons|Notification Chevron|Gizli simgeleri (göster|görüntüle)')) {
    $invoke = $null
    if ($focused.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
        $invoke.Invoke()
        'true'
        return
    }
}
'"focused"'
