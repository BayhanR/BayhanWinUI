# Volume, brightness and live captions for the Quick Settings panel.
#   quickset.ps1 get              -> {"vol":0.42,"mute":false,"bright":55}  (bright is null without hardware brightness control)
#   quickset.ps1 vol 0..1         -> sets the speaker volume, then prints the same JSON
#   quickset.ps1 mute on|off      -> mutes or unmutes the speakers
#   quickset.ps1 bright 0..100    -> sets hardware brightness
#   quickset.ps1 captions         -> presses Win+Ctrl+L (Windows Live captions)
param([string]$Mode = "get", [string]$Value = "", [switch]$VolumeOnly)
$ErrorActionPreference = "SilentlyContinue"
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class QsVolume {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { void EnumAudioEndpoints(int flow, int mask, out IntPtr devices); void GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice { void Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    void RegisterControlChangeNotify(IntPtr n); void UnregisterControlChangeNotify(IntPtr n);
    void GetChannelCount(out uint c);
    void SetMasterVolumeLevel(float l, ref Guid g); void SetMasterVolumeLevelScalar(float l, ref Guid g);
    void GetMasterVolumeLevel(out float l); void GetMasterVolumeLevelScalar(out float l);
    void SetChannelVolumeLevel(uint c, float l, ref Guid g); void SetChannelVolumeLevelScalar(uint c, float l, ref Guid g);
    void GetChannelVolumeLevel(uint c, out float l); void GetChannelVolumeLevelScalar(uint c, out float l);
    void SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid g); void GetMute([MarshalAs(UnmanagedType.Bool)] out bool m);
  }
  static IAudioEndpointVolume Ep() {
    var en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    IMMDevice dev; en.GetDefaultAudioEndpoint(0, 1, out dev);
    Guid iid = typeof(IAudioEndpointVolume).GUID; object o;
    dev.Activate(ref iid, 23, IntPtr.Zero, out o);
    return (IAudioEndpointVolume)o;
  }
  public static bool Read(out float vol, out bool mute) {
    vol = 0; mute = false;
    try { var e = Ep(); e.GetMasterVolumeLevelScalar(out vol); e.GetMute(out mute); return true; } catch { return false; }
  }
  public static void SetVol(float v) { Guid g = Guid.Empty; Ep().SetMasterVolumeLevelScalar(v, ref g); }
  public static void SetMute(bool m) { Guid g = Guid.Empty; Ep().SetMute(m, ref g); }
}
public static class QsBrightness {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  private struct PhysicalMonitor {
    public IntPtr Handle;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Description;
  }
  private delegate bool MonitorProc(IntPtr monitor, IntPtr dc, IntPtr rect, IntPtr data);
  [DllImport("user32.dll")] private static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorProc proc, IntPtr data);
  [DllImport("dxva2.dll")] private static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr monitor, out uint count);
  [DllImport("dxva2.dll")] private static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr monitor, uint count, [Out] PhysicalMonitor[] monitors);
  [DllImport("dxva2.dll")] private static extern bool GetMonitorBrightness(IntPtr monitor, out uint min, out uint current, out uint max);
  [DllImport("dxva2.dll")] private static extern bool SetMonitorBrightness(IntPtr monitor, uint value);
  [DllImport("dxva2.dll")] private static extern bool DestroyPhysicalMonitors(uint count, PhysicalMonitor[] monitors);

  // External screens over DDC/CI: every one that answers is set, the first one's level is returned
  // (-1 when none answers). GetMonitorCapabilities is not asked first: many monitors fail it but
  // still take brightness.
  public static int ReadOrSet(int percent) {
    int result = -1;
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (screen, dc, rect, data) => {
      uint count;
      if (!GetNumberOfPhysicalMonitorsFromHMONITOR(screen, out count) || count == 0) return true;
      var monitors = new PhysicalMonitor[count];
      if (!GetPhysicalMonitorsFromHMONITOR(screen, count, monitors)) return true;
      try {
        foreach (var monitor in monitors) {
          uint min, current, max;
          if (!GetMonitorBrightness(monitor.Handle, out min, out current, out max) || max <= min) continue;
          if (percent >= 0) {
            if (SetMonitorBrightness(monitor.Handle, min + (uint)Math.Round((max - min) * (percent / 100.0))) && result < 0) result = percent;
          } else if (result < 0) result = (int)Math.Round(((double)current - min) * 100.0 / (max - min));
        }
      } finally { DestroyPhysicalMonitors(count, monitors); }
      return true;
    }, IntPtr.Zero);
    return result;
  }
}
public static class QsKeys {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static void WinCtrlL() {
    keybd_event(0x5B, 0, 0, UIntPtr.Zero); keybd_event(0x11, 0, 0, UIntPtr.Zero); keybd_event(0x4C, 0, 0, UIntPtr.Zero);
    keybd_event(0x4C, 0, 2, UIntPtr.Zero); keybd_event(0x11, 0, 2, UIntPtr.Zero); keybd_event(0x5B, 0, 2, UIntPtr.Zero);
  }
}
"@
$inv = [Globalization.CultureInfo]::InvariantCulture
switch ($Mode) {
  "vol" { [QsVolume]::SetVol([single][math]::Min(1.0, [math]::Max(0.0, [double]::Parse($Value, $inv)))) }
  "mute" { [QsVolume]::SetMute($Value -eq "on") }
  "bright" {
    $b = [byte][math]::Min(100, [math]::Max(0, [int]$Value))
    Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightnessMethods | ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = $b } | Out-Null }
  }
  "captions" { [QsKeys]::WinCtrlL(); exit 0 }
}
$v = [single]0; $m = $false
$ok = [QsVolume]::Read([ref]$v, [ref]$m)
$cur = if (-not $VolumeOnly) { Get-CimInstance -Namespace root/wmi -ClassName WmiMonitorBrightness | Select-Object -First 1 }
$bright = if ($cur) { [int]$cur.CurrentBrightness } else { 'null' }
if (!$cur -and !$VolumeOnly) {
  $requested = if ($Mode -eq "bright") { [int]$b } else { -1 }
  try { $external = [QsBrightness]::ReadOrSet($requested); if ($external -ge 0) { $bright = $external } } catch {}
}
'{"vol":' + $(if ($ok) { [math]::Round($v, 3).ToString($inv) } else { 'null' }) + ',"mute":' + $m.ToString().ToLower() + ',"bright":' + $bright + '}'
