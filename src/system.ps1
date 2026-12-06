# Watches the PC once a second and prints a JSON line when something changes:
#   mic / cam / screen : apps using the microphone, camera, or Windows screen capture
#   fullscreen         : the foreground window covers its whole monitor (game, video)
#   app                : the foreground window's process name, lowercase
$ErrorActionPreference = "SilentlyContinue"
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Fg {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public uint dwFlags; }
  [StructLayout(LayoutKind.Sequential)]
  struct PowerStatus {
    public byte Ac, BatteryFlag, Percent, Saver;
    public int Life, FullLife;
  }
  [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out PowerStatus power);
  public static bool HasBattery() {
    PowerStatus power;
    return GetSystemPowerStatus(out power) && power.BatteryFlag != 255 && (power.BatteryFlag & 128) == 0 && power.Percent <= 100;
  }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static int[] ForegroundCenter() {
    RECT r;
    return GetWindowRect(GetForegroundWindow(), out r) ? new[] { (r.L + r.R) / 2, (r.T + r.B) / 2 } : null;
  }
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
  public static bool ExclusiveFullscreen() {
    int state;
    return SHQueryUserNotificationState(out state) == 0 && state == 3;
  }
  public static uint ForegroundPid() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return 0;
    uint pid; GetWindowThreadProcessId(h, out pid);
    return pid;
  }
  // maximized, or snapped to fill the screen's width from its top edge: a browser's tabs then sit
  // right under the notch
  public static bool Maximized() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return false;
    if (IsZoomed(h)) return true;
    RECT r; if (!GetWindowRect(h, out r)) return false;
    var mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(mi);
    if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref mi)) return false;
    var w = mi.rcWork;
    return r.T <= w.T + 8 && r.L <= w.L + 8 && r.R >= w.R - 8;
  }
  public static string Fullscreen() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return null;
    const int Style = -16, Caption = 0x00C00000;
    if (IsZoomed(h) && (GetWindowLong(h, Style) & Caption) == Caption) return null;
    var cls = new StringBuilder(64); GetClassName(h, cls, 64);
    string c = cls.ToString();
    if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd") return null; // desktop / taskbar
    RECT r; if (!GetWindowRect(h, out r)) return null;
    var mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(mi);
    if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref mi)) return null;
    var m = mi.rcMonitor;
    if (r.L <= m.L && r.T <= m.T && r.R >= m.R && r.B >= m.B) {
      uint pid; GetWindowThreadProcessId(h, out pid);
      return pid.ToString();
    }
    return null;
  }
}
"@

$base = "HKCU:\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore"
function InUse($cap) {
  $apps = @()
  foreach ($k in @(Get-ChildItem "$base\$cap") + @(Get-ChildItem "$base\$cap\NonPackaged")) {
    if ($k.PSChildName -eq "NonPackaged") { continue }
    $p = Get-ItemProperty $k.PSPath
    if ($p.LastUsedTimeStart -gt 0 -and $p.LastUsedTimeStop -eq 0) {
      # "C:#Program Files#...#chrome.exe" or "Microsoft.WindowsCamera_8wekyb3d8bbwe"
      $name = ($k.PSChildName -split '#')[-1] -replace '\.exe$', '' -replace '_[a-z0-9]{13}$', ''
      if ($cap -in 'microphone','webcam' -and $k.PSChildName.Contains('#') -and [System.Diagnostics.Process]::GetProcessesByName($name).Length -eq 0) { continue }
      $apps += ($name -split '\.')[-1]
    }
  }
  , @($apps | Select-Object -Unique)
}

# screen capture with its start (Unix ms) and raw id, for the recording timer (#224)
function Captures {
  $out = @()
  foreach ($cap in "graphicsCaptureProgrammatic", "graphicsCaptureWithoutBorder") {
    foreach ($k in @(Get-ChildItem "$base\$cap") + @(Get-ChildItem "$base\$cap\NonPackaged")) {
      if ($k.PSChildName -eq "NonPackaged") { continue }
      $p = Get-ItemProperty $k.PSPath
      if ($p.LastUsedTimeStart -gt 0 -and $p.LastUsedTimeStop -eq 0 -and -not ($out | Where-Object { $_.app -eq $k.PSChildName })) {
        $out += [ordered]@{ app = $k.PSChildName; start = [int64](($p.LastUsedTimeStart - 116444736000000000) / 10000) }
      }
    }
  }
  , @($out)
}

# the connection the PC is on: a wired adapter with a gateway wins over Wi-Fi; VPN and virtual
# adapters (Hyper-V, WARP, VirtualBox) are left out. Read every five seconds: it takes a few ms.
function Network {
  $wired = $false; $wireless = $false
  foreach ($n in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($n.OperationalStatus -ne 'Up') { continue }
    if ($n.Description -match 'Virtual|Hyper-V|VPN|WARP|TAP|Loopback|VMware|VirtualBox|WireGuard|Tunnel') { continue }
    if (-not @($n.GetIPProperties().GatewayAddresses | Where-Object { -not $_.Address.Equals([System.Net.IPAddress]::Any) }).Count) { continue }
    if ($n.NetworkInterfaceType -eq 'Wireless80211') { $wireless = $true }
    elseif ($n.NetworkInterfaceType -in 'Ethernet','GigabitEthernet','FastEthernetT','FastEthernetFx','Ethernet3Megabit') { $wired = $true }
  }
  if ($wired) { 'ethernet' } elseif ($wireless) { 'wifi' } else { 'none' }
}
$net = Network

$last = ""; $lastWindows = ""; $windowTick = 0
$fsPrev = $false; $fsStable = $false
while ($true) {
  # the dock is hidden over fullscreen apps and games: no window listing until they leave
  if ($windowTick % 2 -eq 0 -and -not $fsStable) {
    $windows = & (Join-Path $PSScriptRoot 'open-windows.ps1')
    if ($windows -ne $lastWindows) { $lastWindows = $windows; Write-Output ("WINDOWS " + $windows) }
  }
  $windowTick++
  if ($windowTick % 5 -eq 0 -and -not $fsStable) { $net = Network }
  $fsPid = [Fg]::Fullscreen()
  $foreground = Get-Process -Id ([Fg]::ForegroundPid()) -ErrorAction SilentlyContinue
  $own = $fsPid -and ($foreground.ProcessName -in 'electron','islet','BayhanWinUI')
  # change only after two equal readings, so a focus blip doesn't flash the notch
  $fsNow = [bool]($fsPid -and -not $own)
  if ($fsNow -eq $fsPrev) { $fsStable = $fsNow }
  $fsPrev = $fsNow
  $state = [ordered]@{
    mic        = InUse "microphone"
    cam        = InUse "webcam"
    screen     = [string[]]@(@(InUse "graphicsCaptureProgrammatic") + @(InUse "graphicsCaptureWithoutBorder") | Where-Object { $_ } | Select-Object -Unique)
    capture    = Captures
    hasBattery = [Fg]::HasBattery()
    fullscreen = $fsStable
    exclusiveFullscreen = [bool]($fsNow -and [Fg]::ExclusiveFullscreen())
    gameFullscreen = [bool]($fsNow -and [int]$fsPid -eq [int]$foreground.Id)
    app        = ([string]$foreground.ProcessName).ToLower()
    fgPid      = [int]$foreground.Id
    maxed      = [Fg]::Maximized()
    fgPath     = [string]$foreground.Path
    net        = $net
    fgCenter   = if ($fsNow) { ,([Fg]::ForegroundCenter()) }
  }
  $json = $state | ConvertTo-Json -Compress
  if ($json -ne $last) { $last = $json; Write-Output $json }
  Start-Sleep -Milliseconds 1000
}
