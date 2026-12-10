# Copies an unpacked release over the app folder once the app has exited, then starts it again.
# apply-update.ps1 <app pid> <unpacked folder> <app folder> <exe name> <1 = start again>
param([int]$AppId, [string]$Source, [string]$Target, [string]$Exe, [string]$Relaunch = "1")
$ErrorActionPreference = "SilentlyContinue"
$log = Join-Path $env:TEMP "BayhanWinUI-update.log"
"$(Get-Date -Format s) update $Source -> $Target" | Out-File $log -Encoding utf8
# wait for the app and every process of it (renderers, helpers) to go, at most a minute
$deadline = (Get-Date).AddSeconds(60)
while ((Get-Date) -lt $deadline) {
  $left = Get-Process | Where-Object { $_.Id -eq $AppId -or ($_.Path -and $_.Path.StartsWith($Target, [StringComparison]::OrdinalIgnoreCase)) }
  if (-not $left) { break }
  Start-Sleep -Milliseconds 400
}
if (-not (Test-Path (Join-Path $Source $Exe))) { "missing $Exe in $Source" | Out-File $log -Append; exit 1 }
# the app's own code is mirrored, so files a release dropped go too; the rest (Electron) is copied over
$app = Join-Path $Source "resources\app"
if (Test-Path $app) { robocopy $app (Join-Path $Target "resources\app") /MIR /R:3 /W:1 /NFL /NDL /NJH /NJS | Out-File $log -Append }
robocopy $Source $Target /E /XD (Join-Path $Source "resources\app") /R:3 /W:1 /NFL /NDL /NJH /NJS | Out-File $log -Append
"robocopy exit $LASTEXITCODE" | Out-File $log -Append
if ($LASTEXITCODE -lt 8) { Remove-Item -Recurse -Force $Source }
if ($Relaunch -eq "1") { Start-Process (Join-Path $Target $Exe) }
