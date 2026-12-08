# Windows Update waiting for a restart: "check" prints 1 or 0.
# "shutdown" / "restart" turn the PC off or restart it and let Windows install the waiting updates
# first, like "Update and shut down" in Windows' own Start. "dry" only checks that it could.
param([ValidateSet('check', 'shutdown', 'restart', 'dry')][string]$Action = 'check')
$ErrorActionPreference = 'Stop'

function Test-UpdatePending {
  $keys = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired',
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending'
  )
  foreach ($key in $keys) { if (Test-Path $key) { return $true } }
  return $false
}

if ($Action -eq 'check') { if (Test-UpdatePending) { '1' } else { '0' }; exit 0 }

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class UpdatePower {
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct Privileges { public int Count; public long Luid; public int Attributes; }
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool LookupPrivilegeValue(string system, string name, out long luid);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool AdjustTokenPrivileges(IntPtr token, bool disableAll, ref Privileges state, int length, IntPtr previous, IntPtr returned);
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern uint InitiateShutdownW(string machine, string message, uint grace, uint flags, uint reason);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  // turning the PC off needs the shutdown privilege switched on in this process
  public static bool Allow() {
    IntPtr token;
    if (!OpenProcessToken(GetCurrentProcess(), 0x0028, out token)) return false;
    try {
      var state = new Privileges { Count = 1, Attributes = 2 };
      if (!LookupPrivilegeValue(null, "SeShutdownPrivilege", out state.Luid)) return false;
      return AdjustTokenPrivileges(token, false, ref state, 0, IntPtr.Zero, IntPtr.Zero) && Marshal.GetLastWin32Error() == 0;
    } finally { CloseHandle(token); }
  }
  // SHUTDOWN_INSTALL_UPDATES (0x40) with power off (0x8) or restart (0x4); reason: planned OS update
  public static uint Run(bool restart) {
    return InitiateShutdownW(null, null, 0, 0x40u | (restart ? 0x4u : 0x8u), 0x80020003u);
  }
}
"@

if (-not [UpdatePower]::Allow()) { 'no-privilege'; exit 1 }
if ($Action -eq 'dry') { 'ok'; exit 0 }
$result = [UpdatePower]::Run($Action -eq 'restart')
if ($result -ne 0) { "error $result"; exit 1 }
