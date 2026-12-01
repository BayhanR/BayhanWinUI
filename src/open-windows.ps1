# Main windows only. Exclude shell surfaces and transient overlay processes.
$ignored = 'BayhanWinUI', 'electron', 'NVIDIA Overlay', 'GameBar', 'GameBarFTServer', 'TextInputHost', 'SearchHost', 'ShellExperienceHost', 'StartMenuExperienceHost'
$windows = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
    $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -and
    $_.ProcessName -notin $ignored -and $_.MainWindowTitle -notlike 'BayhanWinUİ*'
} | Sort-Object Id | ForEach-Object {
    @{ id = $_.Id; title = $_.MainWindowTitle; handle = $_.MainWindowHandle.ToInt64().ToString(); name = $_.ProcessName; path = $_.Path }
})
ConvertTo-Json -InputObject $windows -Compress
