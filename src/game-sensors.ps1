param([int]$ParentPid = 0)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'
$filter = "SensorType = 'Temperature' OR SensorType = 'Load'"
$provider = $null
$ids = @{}
foreach ($ns in 'root/LibreHardwareMonitor','root/OpenHardwareMonitor') {
    $sensors = @(Get-CimInstance -Namespace $ns -ClassName Sensor -Filter $filter)
    $package = $sensors | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Identifier -match '/(intelcpu|amdcpu|cpu)/' -and $_.Name -match 'Package|Tctl|Tdie' } | Select-Object -First 1
    $video = $sensors | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Identifier -match '/gpu' -and $_.Name -match 'GPU Core|GPU Temperature' } | Select-Object -First 1
    $load = $sensors | Where-Object { $_.SensorType -eq 'Load' -and $_.Identifier -match '/gpu' -and $_.Name -eq 'GPU Core' } | Select-Object -First 1
    foreach ($entry in @{ cpu = $package; gpu = $video; gpuLoad = $load }.GetEnumerator()) {
        if ($entry.Value.Identifier) { $ids[$entry.Value.Identifier] = $entry.Key }
    }
    if ($ids.Count) { $provider = $ns; break }
}

function Publish($sensors) {
    $sample = @{ ready = $true; cpu = $null; gpu = $null; gpuLoad = $null }
    foreach ($sensor in $sensors) {
        if ($sensor.Identifier -and $ids.ContainsKey($sensor.Identifier) -and $null -ne $sensor.Value) {
            $sample[$ids[$sensor.Identifier]] = [math]::Round($sensor.Value)
        }
    }
    [Console]::WriteLine(($sample | ConvertTo-Json -Compress))
}
Publish $sensors
if (!$provider) { exit }
$parent = if ($ParentPid) { [Diagnostics.Process]::GetProcessById($ParentPid) } else { $null }
if ($ParentPid -and !$parent) { exit }
try {
    while (!$parent -or !$parent.WaitForExit(5000)) {
        if (!$parent) { Start-Sleep -Seconds 5 }
        $sensors = @(Get-CimInstance -Namespace $provider -ClassName Sensor -Filter $filter)
        Publish $sensors
    }
} finally { if ($parent) { $parent.Dispose() } }
