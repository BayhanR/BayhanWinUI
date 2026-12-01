[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$path = 'HKCU:\Control Panel\NotifyIconSettings'
$processes = @{}
$withoutPath = @{}
$knownFolders = @{
    '{6D809377-6AF0-444B-8957-A3773F02200E}' = $env:ProgramFiles
    '{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}' = ${env:ProgramFiles(x86)}
    '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}' = (Join-Path $env:WINDIR 'System32')
}
Get-Process -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Name -eq 'BayhanWinUI') { return }
    $handle = $_.MainWindowHandle.ToInt64().ToString()
    if (!$_.Path) {
        $key = $_.Name + '.exe'
        $withoutPath[$key] = @($withoutPath[$key] | Where-Object { $_ }) + @{ Id = $_.Id; Name = $_.Name; Handle = $handle }
        return
    }
    if ($_.Path) {
        $key = [IO.Path]::GetFileName($_.Path)
        if (!$processes.ContainsKey($key)) { $processes[$key] = @{} }
        $processes[$key][$_.Path] = @{ Path = $_.Path; Id = $_.Id; Name = $_.Name; Handle = $handle }
    }
}
$entries = @{}
Get-ChildItem -LiteralPath $path -ErrorAction SilentlyContinue | ForEach-Object {
    $item = Get-ItemProperty -LiteralPath $_.PSPath
    if (!$item.ExecutablePath) { return }
    $file = [Environment]::ExpandEnvironmentVariables([string]$item.ExecutablePath)
    $name = [IO.Path]::GetFileName($file)
    $procsForName = $processes[$name]
    $proc = if ($procsForName) { $procsForName[$file] }
    if (!$proc -and $file -match '^\{[\da-fA-F-]+\}\\' -and $procsForName -and $procsForName.Count -eq 1) {
        $proc = @($procsForName.Values)[0]
    }
    if (!$proc -and $withoutPath[$name].Count -eq 1) {
        $candidate = $withoutPath[$name][0]
        $resolved = $file
        if ($file -match '^(\{[\da-fA-F-]+\})\\(.+)$' -and $knownFolders[$Matches[1]]) {
            $resolved = Join-Path $knownFolders[$Matches[1]] $Matches[2]
        }
        if ([IO.Path]::IsPathRooted($resolved) -and (Test-Path -LiteralPath $resolved -PathType Leaf)) {
            $proc = @{ Path = $resolved; Id = $candidate.Id; Name = $candidate.Name; Handle = $candidate.Handle }
        }
    }
    if (!$proc) { return }
    $caption = [string]$item.InitialTooltip
    if ($caption) { $caption = ($caption -split '[\r\n]')[0] }
    if (!$caption -or $caption.StartsWith('@')) { $caption = $proc.Name }
    $entries[$proc.Path] = @{ id = $proc.Id; title = $caption; path = $proc.Path; handle = $proc.Handle }
}
$out = @($entries.Values | Sort-Object title)
ConvertTo-Json -InputObject $out -Compress
