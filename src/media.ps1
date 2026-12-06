# Bridge to Windows media session (SMTC) for Spotify.
#   media.ps1 watch          -> prints one JSON line per second
#   media.ps1 <command>      -> toggle | next | prev, then exits
#   media.ps1 seek <seconds>
#   media.ps1 serve          -> stays running and reads "<command> [seconds] [player id]" lines from stdin,
#                               so a button press doesn't wait for PowerShell and WinRT to start
param([string]$Mode = "watch", [double]$Arg = 0)

$ErrorActionPreference = "SilentlyContinue"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
# a player that never answers (a browser tab, at times) must not stall the watcher for good:
# after a few seconds the call counts as no answer
function Await($op, [Type]$type, [int]$ms = 4000) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $t.Wait($ms)) { return $null }
  $t.Result
}

$MgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$PropsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$AsStreamForRead = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1 }
$StreamType =[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$mgr = Await ($MgrType::RequestAsync()) $MgrType 15000
if (-not $mgr) { exit } # helpers.ps1 starts the watcher again

function Get-Spotify {
  $mgr.GetSessions() | Where-Object { $_.SourceAppUserModelId -like '*Spotify*' } | Select-Object -First 1
}
# which player to show: Spotify while it plays, else any other player that plays
# (YouTube in a browser, VLC, Media Player...), else paused Spotify, else whatever Windows picks
# chat apps open a media session for a message sound or a voice note; that is not music, and it
# made the song card show for a WhatsApp message. Anything under 15 s is a sound, not a song.
$Chat = 'WhatsApp|Telegram|Teams|Discord|Outlook|Slack|YourPhone|PhoneLink|Messenger|Signal'
function Is-Music($x) {
  if ($x.SourceAppUserModelId -match $Chat) { return $false }
  $end = $x.GetTimelineProperties().EndTime.TotalSeconds
  -not ($end -gt 0 -and $end -lt 15)
}
function Get-Player {
  $all = @($mgr.GetSessions() | Where-Object { Is-Music $_ })
  $playing = { param($x) $x.GetPlaybackInfo().PlaybackStatus -eq 4 }
  $sp = $all | Where-Object { $_.SourceAppUserModelId -like '*Spotify*' } | Select-Object -First 1
  if ($sp -and (& $playing $sp)) { return $sp }
  $other = $all | Where-Object { (& $playing $_) } | Select-Object -First 1
  if ($other) { return $other }
  if ($sp) { return $sp }
  $current = $mgr.GetCurrentSession()
  if ($current -and (Is-Music $current)) { $current } elseif ($all.Count) { $all[0] }
}

# "like": Spotify's own shortcut (Alt+Shift+B) sent to its window, then focus goes back
if ($Mode -eq "like") {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
  $sp = Get-Process Spotify | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if (-not $sp) { exit }
  $prev = [Win]::GetForegroundWindow()
  $h = $sp.MainWindowHandle
  $wasMin = [Win]::IsIconic($h)
  # a bare Alt tap lets Windows hand focus to another app
  [Win]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [Win]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  if ($wasMin) { [Win]::ShowWindow($h, 4) | Out-Null }
  [Win]::SetForegroundWindow($h) | Out-Null
  Start-Sleep -Milliseconds 150
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.SendKeys]::SendWait("%+b")
  Start-Sleep -Milliseconds 150
  if ($wasMin) { [Win]::ShowWindow($h, 6) | Out-Null }
  [Win]::SetForegroundWindow($prev) | Out-Null
  exit
}

# the player the notch shows, by its id; Get-Player's pick when it is gone
function Find-Player([string]$id) {
  if ($id) {
    $s = $mgr.GetSessions() | Where-Object { $_.SourceAppUserModelId -eq $id } | Select-Object -First 1
    if ($s) { return $s }
  }
  Get-Player
}
# a player without next/previous (a single browser video) skips 10 s within the video instead
function Invoke-Media($s, [string]$cmd, [double]$sec) {
  if (-not $s) { return }
  $c = $s.GetPlaybackInfo().Controls
  if ($cmd -in "next", "prev") {
    $can = if ($cmd -eq "next") { $c.IsNextEnabled } else { $c.IsPreviousEnabled }
    $tl = $s.GetTimelineProperties()
    if (-not $can -and $c.IsPlaybackPositionEnabled -and $tl.EndTime.TotalSeconds -gt 0) {
      $pos = $tl.Position.TotalSeconds
      if ($s.GetPlaybackInfo().PlaybackStatus -eq 4) { $pos += ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalSeconds }
      $step = if ($cmd -eq "next") { 10 } else { -10 }
      $sec = [Math]::Max(0, [Math]::Min($tl.EndTime.TotalSeconds, $pos + $step))
      $cmd = "seek"
    } elseif (-not $can) { return } # no track list and no timeline (Firefox at times): nothing to do
  }
  switch ($cmd) {
    "toggle" { Await ($s.TryTogglePlayPauseAsync()) ([bool]) | Out-Null }
    "next"   { Await ($s.TrySkipNextAsync()) ([bool]) | Out-Null }
    "prev"   { Await ($s.TrySkipPreviousAsync()) ([bool]) | Out-Null }
    "seek"   { Await ($s.TryChangePlaybackPositionAsync([long]($sec * 10000000))) ([bool]) | Out-Null }
  }
}
if ($Mode -eq "serve") {
  while ($null -ne ($line = [Console]::In.ReadLine())) {
    $parts = $line.Trim() -split ' ', 3
    $sec = 0.0
    [void][double]::TryParse([string]$parts[1], [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$sec)
    Invoke-Media (Find-Player ([string]$parts[2])) $parts[0] $sec
  }
  exit
}
if ($Mode -ne "watch") {
  Invoke-Media (Get-Player) $Mode $Arg
  exit
}

# Spotify gives a 640 px cover, about 400 KB as text, and it goes to the notch with every line:
# 300 px is plenty for the notch and the song card. A PNG from a browser comes out a JPEG too.
Add-Type -AssemblyName System.Drawing
$JpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
function Get-SmallCover([byte[]]$bytes, [int]$size = 300) {
  try {
    $in = New-Object System.IO.MemoryStream (, $bytes)
    $src = [System.Drawing.Image]::FromStream($in)
    $k = [Math]::Min(1, $size / [Math]::Max($src.Width, $src.Height))
    $bmp = New-Object System.Drawing.Bitmap ([Math]::Max(1, [int]($src.Width * $k))), ([Math]::Max(1, [int]($src.Height * $k)))
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.DrawImage($src, 0, 0, $bmp.Width, $bmp.Height)
    $g.Dispose(); $src.Dispose(); $in.Dispose()
    $params = New-Object System.Drawing.Imaging.EncoderParameters 1
    $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 86L
    $out = New-Object System.IO.MemoryStream
    $bmp.Save($out, $JpegCodec, $params); $bmp.Dispose()
    , $out.ToArray()
  } catch { , $bytes }
}

$lastKey = ""
$art = $null
$artUntil = [DateTime]::MinValue
while ($true) {
  $s = Get-Player
  $p = if ($s) { Await ($s.TryGetMediaPropertiesAsync()) $PropsType }
  if (-not $s) {
    Write-Output '{"active":false}'
  } elseif ($p) {
    $key = "$($p.Title)|$($p.Artist)"
    if ($key -ne $lastKey) { $lastKey = $key; $art = $null; $artUntil = [DateTime]::Now.AddSeconds(8) }
    # Spotify and browsers set the cover a moment after the title, and for that moment the old song's
    # cover is still there: read it again each second for a while after a change, and later whenever
    # there is none yet
    if ($p.Thumbnail -and (-not $art -or [DateTime]::Now -lt $artUntil)) {
      $rs = Await ($p.Thumbnail.OpenReadAsync()) $StreamType
      if ($rs) {
        # PowerShell 5 can't resolve this overload on a COM object, so call it through reflection
        $st = $AsStreamForRead.Invoke($null, @($rs))
        $ms = New-Object System.IO.MemoryStream
        $st.CopyTo($ms); $st.Dispose()
        if ($ms.Length -gt 0) { $art = "data:image/jpeg;base64," + [Convert]::ToBase64String((Get-SmallCover $ms.ToArray())) }
      }
    }
    $tl = $s.GetTimelineProperties()
    $out = [ordered]@{
      active   = $true
      title    = $p.Title
      artist   = $p.Artist
      playing  = ($s.GetPlaybackInfo().PlaybackStatus -eq 4)
      position = $tl.Position.TotalSeconds
      duration = $tl.EndTime.TotalSeconds
      updated  = $tl.LastUpdatedTime.ToUnixTimeMilliseconds()
      art      = $art
      source   = $s.SourceAppUserModelId
      canNext  = [bool]$s.GetPlaybackInfo().Controls.IsNextEnabled
      canPrev  = [bool]$s.GetPlaybackInfo().Controls.IsPreviousEnabled
      canSeek  = [bool]($s.GetPlaybackInfo().Controls.IsPlaybackPositionEnabled -and $tl.EndTime.TotalSeconds -gt 0)
    }
    Write-Output ($out | ConvertTo-Json -Compress)
  }
  Start-Sleep -Milliseconds 1000
}
