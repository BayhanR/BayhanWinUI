param([ValidateSet('list','select')][string]$Action, [string]$DeviceId)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -Path (Join-Path $PSScriptRoot 'audio-devices.cs')
if ($Action -eq 'select' -and -not [BayhanAudioDevices]::Select($DeviceId)) {
    throw 'The audio endpoint is no longer active.'
}
ConvertTo-Json -InputObject ([BayhanAudioDevices]::List()) -Compress
