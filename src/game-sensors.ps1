[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$cpu = $null; $gpu = $null; $gpuLoad = $null
foreach ($ns in 'root/LibreHardwareMonitor','root/OpenHardwareMonitor') {
    $sensors = @(Get-CimInstance -Namespace $ns -ClassName Sensor -Filter "SensorType = 'Temperature' OR SensorType = 'Load'" -ErrorAction SilentlyContinue)
    if (!$sensors.Count) { continue }
    $package = $sensors | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Identifier -match '/(intelcpu|amdcpu|cpu)/' -and $_.Name -match 'Package|Tctl|Tdie' } | Select-Object -First 1
    $video = $sensors | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Identifier -match '/gpu' -and $_.Name -match 'GPU Core|GPU Temperature' } | Select-Object -First 1
    $load = $sensors | Where-Object { $_.SensorType -eq 'Load' -and $_.Identifier -match '/gpu' -and $_.Name -eq 'GPU Core' } | Select-Object -First 1
    if ($package) { $cpu = [math]::Round($package.Value) }
    if ($video) { $gpu = [math]::Round($video.Value) }
    if ($load) { $gpuLoad = [math]::Round($load.Value) }
    break
}
if ($null -eq $gpu -or $null -eq $gpuLoad) {
    $nvidia = Get-Command nvidia-smi.exe -ErrorAction SilentlyContinue
    $bin = if ($nvidia) { $nvidia.Source } else { Join-Path $env:WINDIR 'System32/nvidia-smi.exe' }
    if (Test-Path -LiteralPath $bin) {
        $values = (& $bin '--query-gpu=temperature.gpu,utilization.gpu' '--format=csv,noheader,nounits' 2>$null | Select-Object -First 1) -split ','
        if ($null -eq $gpu -and $values[0] -match '^\s*\d+\s*$') { $gpu = [int]$values[0] }
        if ($null -eq $gpuLoad -and $values[1] -match '^\s*\d+\s*$') { $gpuLoad = [int]$values[1] }
    }
}
@{ cpu = $cpu; gpu = $gpu; gpuLoad = $gpuLoad } | ConvertTo-Json -Compress
