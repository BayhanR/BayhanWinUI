[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$path = 'HKCU:\Control Panel\NotifyIconSettings'
$processes = @{}
Get-Process -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Path -and $_.Name -ne 'BayhanWinUI') {
        $key = [IO.Path]::GetFileName($_.Path)
        if (!$processes.ContainsKey($key)) { $processes[$key] = @{} }
        $processes[$key][$_.Path] = @{ Path = $_.Path; Id = $_.Id; Name = $_.Name }
    }
}
$entries = @{}
Get-ChildItem -LiteralPath $path -ErrorAction SilentlyContinue | ForEach-Object {
    $item = Get-ItemProperty -LiteralPath $_.PSPath
    if (!$item.ExecutablePath) { return }
    $file = [Environment]::ExpandEnvironmentVariables([string]$item.ExecutablePath)
    $name = [IO.Path]::GetFileName($file)
    $procsForName = $processes[$name]
    if (!$procsForName) { return }
    $proc = $procsForName[$file]
    if (!$proc -and $file -match '^\{[\da-fA-F-]+\}\\' -and $procsForName.Count -eq 1) {
        $proc = @($procsForName.Values)[0]
    }
    if (!$proc) { return }
    $caption = [string]$item.InitialTooltip
    if ($caption) { $caption = ($caption -split '[\r\n]')[0] }
    if (!$caption -or $caption.StartsWith('@')) { $caption = $proc.Name }
    $entries[$proc.Path] = @{ id = $proc.Id; title = $caption; path = $proc.Path }
}
$out = @($entries.Values | Sort-Object title)
ConvertTo-Json -InputObject $out -Compress
