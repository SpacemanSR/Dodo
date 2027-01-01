# Drive Dodo with the real mouse and keyboard on Windows and check he answers every click.
#   Round 1: click him, type, Enter -> he fetches; click the card -> the file opens
#   Round 2: another app has the foreground; click him -> the task box opens again (the 0.3.1 bug), fetch
#   Round 3: with the card still up, click him -> the task box opens again; fetch; "Not this one" -> retry
#   Round 4: a PDF with a preview: hover the picture (card opens wide), glide down, click "click to open"
#   Round 3b: "Go back to..." -> the file before it returns (undo)
#   Round 6 (runs before 5): Ctrl+Alt+B -> he listens; type, switch to another app -> he holds it; the key again -> he goes
#   Round 10 (runs after 6): a scratch: quick strokes up and down on him
#   Round 7: Carry: drag the card into another program's window; let go on him instead -> nothing happens
#   Round 8: The Set: "harvest market stuff" -> several files in the nest; drag them all at once; Open all
#   Round 9: Talk: hold Ctrl+Alt+B (with key repeat, as a real hand does) while a recording plays as the microphone
#   Round 5: live session: Ctrl+Alt+L, open documents in Notepad, he searches on his own and waits to be looked at;
#            nest click; Ctrl+Alt+L ends it
#   Round 11: a runner-up on the card: one click opens it instead
#   Round 12: a real full-screen window: he leaves, comes when called, leaves again, and returns when it closes
#   Round 13: started again with "stay out of recordings" on and his shortcut held by another program: a real screen
#             capture doesn't show him; he says the shortcut is taken, and takes it once it's free
# Usage: powershell -File tools/click-test.ps1 -Exe <Dodo.exe | electron.exe> [-AppArg .]
param([Parameter(Mandatory = $true)][string]$Exe, [string]$AppArg = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class M {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint f, UIntPtr e);
  public static void Nudge() { mouse_event(1, 0, 0, 0, UIntPtr.Zero); }
  public static void Key(byte vk, bool down) { keybd_event(vk, 0, down ? 0u : 2u, UIntPtr.Zero); }
  public static void Glide(int x0, int y0, int x1, int y1, int ms) { int n = Math.Max(1, ms / 15); for (int i = 1; i <= n; i++) { SetCursorPos(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); mouse_event(1, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(15); } }
  public static void Drag(int x0, int y0, int x1, int y1) { SetCursorPos(x0, y0); System.Threading.Thread.Sleep(300); SetCursorPos(x0 + 1, y0); System.Threading.Thread.Sleep(300);
    mouse_event(2, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(120); Glide(x0, y0, x0 - 24, y0 + 6, 200); System.Threading.Thread.Sleep(500); Glide(x0 - 24, y0 + 6, x1, y1, 900); System.Threading.Thread.Sleep(500); mouse_event(4, 0, 0, 0, UIntPtr.Zero); }
  public static void Click(int x, int y) { SetCursorPos(x, y); System.Threading.Thread.Sleep(250); SetCursorPos(x + 1, y); System.Threading.Thread.Sleep(250);
    mouse_event(2, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(60); mouse_event(4, 0, 0, 0, UIntPtr.Zero); }
}
"@
$root = Split-Path $PSScriptRoot -Parent
$Exe = (Resolve-Path $Exe).Path
$data = Join-Path $env:TEMP ("dodo-click-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
$env:GOFER_USERDATA = $data
$env:GOFER_DEBUG = '1'
$env:GOFER_ROOTS = (Join-Path $root 'tests\fixtures\Documents') + ';' + (Join-Path $root 'tests\fixtures\Desktop')
if (-not $env:GOFER_MODEL_DIR -and (Test-Path (Join-Path $root 'model'))) { $env:GOFER_MODEL_DIR = Join-Path $root 'model' }
$log = Join-Path $data 'gofer.log'
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
Write-Host "work area $($wa.X),$($wa.Y) $($wa.Width)x$($wa.Height)"

# Earlier pipeline steps open the test spreadsheet on a runner with no Excel, which leaves Windows'
# "Open with" dialog holding the keyboard; start from a clean desktop.
Get-Process OpenWith -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
# Talk is off unless you switch it on, so switch it on, and let a recording stand in for the microphone.
New-Item -ItemType Directory -Force $data | Out-Null
[IO.File]::WriteAllText((Join-Path $data 'settings.json'), '{"talk":true}')
$mic = @('--use-fake-device-for-media-stream', ('--use-file-for-fake-audio-capture="' + (Join-Path $root 'tests\voice\riverfest-stuff.wav') + '"'))
# Something that takes files, the way a mail or a chat window does: writes down the path of whatever is dropped on it.
$dropped = Join-Path $env:TEMP ("dodo-drop-" + [guid]::NewGuid().ToString('N').Substring(0, 8) + '.txt')
$target = Join-Path $env:TEMP 'dodo-drop-target.ps1'
@"
Add-Type -AssemblyName System.Windows.Forms
`$f = New-Object System.Windows.Forms.Form; `$f.Text = 'Drop here'; `$f.StartPosition = 'Manual'; `$f.Location = New-Object System.Drawing.Point(40, 300); `$f.Size = New-Object System.Drawing.Size(320, 240); `$f.TopMost = `$true; `$f.AllowDrop = `$true
`$f.Add_DragEnter({ if (`$_.Data.GetDataPresent('FileDrop')) { `$_.Effect = 'Copy' } })
`$f.Add_DragDrop({ [IO.File]::AppendAllLines('$dropped', [string[]](@('--- ' + `$_.AllowedEffect) + `$_.Data.GetData('FileDrop'))) })
`$f.Add_Shown({ `$f.Activate(); [IO.File]::WriteAllText('$dropped.ready', ('' + `$f.Visible + ' ' + `$f.Bounds)) })
[System.Windows.Forms.Application]::Run(`$f)
"@ | Set-Content -Encoding UTF8 $target
$p = if ($AppArg) { Start-Process -FilePath $Exe -ArgumentList (@($AppArg) + $mic) -WorkingDirectory $root -PassThru } else { Start-Process -FilePath $Exe -ArgumentList $mic -PassThru }
function Snap($name) { try { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $im = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $gr = [System.Drawing.Graphics]::FromImage($im); $gr.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $d = Join-Path $root 'smoke-shots'; New-Item -ItemType Directory -Force $d | Out-Null; $im.Save((Join-Path $d "click-$name.png")); $gr.Dispose(); $im.Dispose() } catch { Write-Host "snap failed: $_" } }
function Lines { if (Test-Path $log) { Get-Content $log } else { @() } }
function Mode { $m = Lines | Select-String '\[mode\] (\w+)' | Select-Object -Last 1; if ($m) { $m.Matches[0].Groups[1].Value } else { 'idle' } }
function Zones { $z = Lines | Select-String '\[zones\] (.*)$' | Select-Object -Last 1; if ($z) { ,($z.Matches[0].Groups[1].Value | ConvertFrom-Json) } else { $null } }
function WaitFor($what, $test, $sec) { $t = [DateTime]::Now.AddSeconds($sec); while ([DateTime]::Now -lt $t) { if (& $test) { return $true }; Start-Sleep -Milliseconds 200 }; Write-Host "TIMEOUT waiting for $what (mode=$(Mode))"; return $false }
function Has($test) { $zz = Zones; [bool](@($zz | Where-Object $test).Count) }
function ClickHim { $z = Zones; $c = $z[0]; Write-Host "click him at $($c[0] + 36),$($c[1] + 36)"; [M]::Click($wa.X + $c[0] + 36, $wa.Y + $c[1] + 36) }
function ClickCard { $z = Zones; $k = $z | Where-Object { $_[2] -gt 200 } | Select-Object -First 1; Write-Host "click card at $($k[0] + 40),$($k[1] + 30)"; [M]::Click($wa.X + $k[0] + 40, $wa.Y + $k[1] + 30) }
$results = @()
function Check($name, $ok) { $script:results += [pscustomobject]@{ Check = $name; Pass = [bool]$ok }; Write-Host ($(if ($ok) { 'PASS ' } else { 'FAIL ' }) + $name) }

try {
  WaitFor 'index' { (Lines | Select-String 'scan done') -and (Zones) } 90 | Out-Null
  Start-Sleep 2
  function Ask($label, $query = 'budget') {
    ClickHim
    $ok = WaitFor 'task box' { (Mode) -eq 'ask' } 4
    Check "$label`: clicking him opens the task box" $ok
    if (-not $ok) { return $false }
    Start-Sleep -Milliseconds 500
    [System.Windows.Forms.SendKeys]::SendWait($query + '{ENTER}')
    $ok = WaitFor 'card' { (Mode) -eq 'present' } 20
    Check "$label`: what I typed reached the box and he came back with a file" $ok
    Start-Sleep 1
    return $ok
  }
  if (Ask 'round 1') {
    ClickCard
    Check 'round 1: clicking the card opens the file' (WaitFor 'accept' { (Lines | Select-String '\[mode\] happy') } 4)
    Start-Process notepad.exe; Start-Sleep 2   # stand in for Excel/Word taking the foreground
    WaitFor 'idle' { (Mode) -eq 'idle' } 5 | Out-Null
    Start-Sleep 1
    if (Ask 'round 2 (after a file opened)') {
      if (Ask 'round 3 (card still up)') {
        $z = Zones; $k = $z | Where-Object { $_[2] -gt 200 } | Select-Object -First 1
        $before = (Lines | Select-String '\[mode\] trip').Count
        Write-Host "click Not this one at $($k[0] + $k[2] - 50),$($k[1] + $k[3] - 24)"
        [M]::Click($wa.X + $k[0] + $k[2] - 50, $wa.Y + $k[1] + $k[3] - 24)
        Check "'Not this one' sends him for another" (WaitFor 'retry' { (Lines | Select-String '\[mode\] trip').Count -gt $before } 4)
        # Undo: either the next file's card offers "Go back to...", or he found nothing better and offers to bring the last
        # one back. Both are a wide, short zone with the button at its right end.
        WaitFor 'an offer to go back' { Has { $_[2] -gt 200 -and $_[3] -lt 50 } } 20 | Out-Null
        Start-Sleep 1
        $zz = Zones; $u = $zz | Where-Object { $_[2] -gt 200 -and $_[3] -lt 50 } | Select-Object -First 1
        if ($u) {
          Write-Host "click Go back at $($u[0] + $u[2] - 40),$($u[1] + [int]($u[3] / 2))"
          [M]::Click($wa.X + $u[0] + $u[2] - 40, $wa.Y + $u[1] + [int]($u[3] / 2))
          Check 'round 3b: "Go back to" returns the last file' (WaitFor 'undo' { Lines | Select-String 'undo .* \(verdict withdrawn' } 6)
          WaitFor 'card' { (Mode) -eq 'present' } 20 | Out-Null
          Start-Sleep 1
        } else { Check 'round 3b: he offers to go back' $false }
        # Round 4: a file with a picture. Hover the picture (the card opens wide), then move down to
        # "click to open" the way a hand does and click it. 0.3.2 shrank the card on the way down.
        if (Ask 'round 4 (file with a preview)' 'asteroid roguelike') {
          Start-Sleep 2
          $zz = Zones; $k = $zz | Where-Object { $_[2] -gt 200 } | Select-Object -First 1
          [M]::SetCursorPos($wa.X + $k[0] + [int]($k[2] / 2), $wa.Y + $k[1] + 70); Start-Sleep -Milliseconds 300
          [M]::SetCursorPos($wa.X + $k[0] + [int]($k[2] / 2) + 2, $wa.Y + $k[1] + 72); Start-Sleep 1
          $zz = Zones; $k = $zz | Where-Object { $_[2] -gt 200 } | Select-Object -First 1
          Check 'round 4: hovering the picture opens the card wide' ($k[2] -gt 500)
          $x = $wa.X + $k[0] + 50; $y0 = $wa.Y + $k[1] + 80; $y1 = $wa.Y + $k[1] + $k[3] - 24
          for ($i = 1; $i -le 25; $i++) { [M]::SetCursorPos($x, [int]($y0 + ($y1 - $y0) * $i / 25)); Start-Sleep -Milliseconds 25 }
          Start-Sleep -Milliseconds 400
          $zz = Zones; $k2 = $zz | Where-Object { $_[2] -gt 200 } | Select-Object -First 1
          Write-Host "card on arrival at the footer: $($k2 -join ','); clicking at $x,$y1"
          $happy = (Lines | Select-String '\[mode\] happy').Count
          [M]::Click($x, $y1)
          Check "round 4: 'click to open' opens the file" (WaitFor 'open' { (Lines | Select-String '\[mode\] happy').Count -gt $happy } 4)
        }
      }
    }
  }
  # Round 6: the listen key. He gets up; what you type is held while you work elsewhere; the key again sends him.
  WaitFor 'idle' { (Mode) -eq 'idle' } 25 | Out-Null
  Get-Process OpenWith -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep 1
  [System.Windows.Forms.SendKeys]::SendWait('^%b')
  $ok = WaitFor 'listening' { (Mode) -eq 'ask' } 4
  Check 'round 6: Ctrl+Alt+B gets him up to listen' $ok
  if ($ok) {
    Start-Sleep 1
    [System.Windows.Forms.SendKeys]::SendWait('budget')
    Start-Sleep -Milliseconds 500
    Start-Process notepad.exe; Start-Sleep 5   # go and work somewhere else
    Check 'round 6: he holds the request while I work elsewhere' ((Mode) -eq 'ask')
    $n = (Lines | Select-String 'fetch task').Count
    [System.Windows.Forms.SendKeys]::SendWait('^%b')
    Check 'round 6: the key again sends him with it' (WaitFor 'fetch' { (Lines | Select-String 'fetch task "budget"').Count -gt 0 -and (Lines | Select-String 'fetch task').Count -gt $n } 6)
    WaitFor 'card' { (Mode) -eq 'present' } 20 | Out-Null; Start-Sleep 1
  }
  Check 'round 6: tapping the key never opened the microphone' (-not (Lines | Select-String '\[talk\]'))
  # Round 10 (runs here): a scratch. Quick real strokes on him; then a click still works.
  function Scratch { $c = (Zones)[0]; $cx = $wa.X + $c[0] + 38; $cy = $wa.Y + $c[1] + 36; for ($i = 0; $i -lt 160; $i++) { [M]::SetCursorPos($cx, $cy + [int](10 * [Math]::Sin($i / 2.2))) | Out-Null; [M]::Nudge(); Start-Sleep -Milliseconds 12; if ($i -eq 120) { Snap 'scratch' } }; [M]::SetCursorPos(300, 500) | Out-Null; [M]::Nudge() }
  if ((Mode) -eq 'present') { ClickHim; Start-Sleep -Milliseconds 700; [System.Windows.Forms.SendKeys]::SendWait('{ESC}') }; WaitFor 'idle' { (Mode) -eq 'idle' } 25 | Out-Null; Start-Sleep 2
  Scratch
  Check 'round 10: rubbing the pointer on him is a scratch' (WaitFor 'scratch' { Lines | Select-String '"on":"scratch","strokes":([5-9]|\d\d)' } 4)
  Check 'round 10: and it opens nothing' ((Mode) -eq 'idle')
  Start-Sleep 2
  # Round 7: Carry. A real drag into another program, and one that ends back on him.
  function Drops { if (Test-Path $dropped) { @(Get-Content $dropped) } else { @() } }
  function Rest { if ((Mode) -eq 'present') { ClickHim; Start-Sleep -Milliseconds 700; [System.Windows.Forms.SendKeys]::SendWait('{ESC}') }; WaitFor 'idle' { (Mode) -eq 'idle' } 25 | Out-Null; Get-Process OpenWith, notepad -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 2 }
  Rest
  $catcher = Start-Process powershell.exe -ArgumentList '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', $target -PassThru # not -WindowStyle Hidden: Windows would hide the form as well
  Check 'round 7: (the window that catches files is up)' (WaitFor 'catcher' { Test-Path "$dropped.ready" } 20); if (Test-Path "$dropped.ready") { Write-Host "  $(Get-Content "$dropped.ready")" }; Start-Sleep 2
  if (Ask 'round 7 (carry)' 'market budget') {
    $k = (Zones) | Where-Object { $_[2] -gt 200 } | Select-Object -First 1; $c = (Zones)[0]
    Write-Host "drag the card from $($k[0] + 150),$($k[1] + 32) and let go on him"
    $n = (Lines | Select-String '\[carry\]').Count
    [M]::Drag($wa.X + $k[0] + 150, $wa.Y + $k[1] + 32, $wa.X + $c[0] + 44, $wa.Y + $c[1] + 36)
    Check 'round 7: letting go on him changes nothing' ((WaitFor 'carry' { (Lines | Select-String '\[carry\] .* kept').Count -gt 0 } 6) -and (Mode) -eq 'present' -and (Drops).Count -eq 0)
    Start-Sleep 1; $k = (Zones) | Where-Object { $_[2] -gt 200 } | Select-Object -First 1
    Write-Host "drag the card into the other window"; Snap 'before-drag'
    [M]::Drag($wa.X + $k[0] + 150, $wa.Y + $k[1] + 32, 200, 440)
    Check 'round 7: dragging the card drops the real file into another program' (WaitFor 'drop' { (Drops) -match 'market_budget\.xlsx$' } 6)
    Snap 'after-drop'; $first = "$((Drops) | Select-Object -First 1)"; Write-Host "  offered as: $first"
    Check 'round 7: it is a copy that is offered, never a move' ($first -match 'Copy' -and $first -notmatch 'Move' -and (Test-Path (Join-Path $root 'tests\fixtures\Documents\Projects\market_budget.xlsx')))
    Check 'round 7: and he takes it as kept' (WaitFor 'happy' { (Lines | Select-String '\[carry\] .* handed over') } 4)
  }
  # Round 8: The Set.
  function AskSet { Rest; ClickHim; WaitFor 'task box' { (Mode) -eq 'ask' } 4 | Out-Null; Start-Sleep -Milliseconds 500; [System.Windows.Forms.SendKeys]::SendWait('harvest market stuff{ENTER}'); Start-Sleep 2
    $r = WaitFor 'the set' { (Mode) -eq 'idle' -and (Has { $_[2] -gt 150 -and $_[2] -lt 300 -and $_[3] -gt 150 }) } 20; Start-Sleep 1; return $r }
  $ok = AskSet; $names = (Lines | Select-String 'gather "harvest market" .*' | Select-Object -Last 1); Write-Host "  $names"
  Snap 'the-set'
  Check 'round 8: "harvest market stuff" lays several files out in the nest' $ok
  if ($ok) {
    $s = (Zones) | Where-Object { $_[2] -gt 150 -and $_[2] -lt 300 -and $_[3] -gt 150 } | Select-Object -First 1; $n = (Drops).Count
    Write-Host "drag the heading from $($s[0] + $s[2] - 60),$($s[1] + 19)"
    [M]::Drag($wa.X + $s[0] + $s[2] - 60, $wa.Y + $s[1] + 19, 200, 440)
    Check 'round 8: dragging the heading carries every file at once' (WaitFor 'drop' { (Drops).Count -ge $n + 4 } 6)
    (Drops) | ForEach-Object { Write-Host "  dropped: $_" }
    if (AskSet) {
      $s = (Zones) | Where-Object { $_[2] -gt 150 -and $_[2] -lt 300 -and $_[3] -gt 150 } | Select-Object -First 1
      Write-Host "click Open all at $($s[0] + $s[2] - 46),$($s[1] + $s[3] - 24)"
      [M]::Click($wa.X + $s[0] + $s[2] - 46, $wa.Y + $s[1] + $s[3] - 24)
      Check 'round 8: one click opens them all' (WaitFor 'opened' { Lines | Select-String '\[set\] opened [3-5]' } 5); Start-Sleep 5
    } else { Check 'round 8: the set comes a second time' $false }
  }
  Stop-Process -Id $catcher.Id -Force -ErrorAction SilentlyContinue
  # Round 9: Talk. Hold the real key while the recording plays, let go, read what he heard, tap to send him.
  Rest
  [M]::Key(0x11, $true); [M]::Key(0x12, $true); for ($i = 0; $i -lt 120; $i++) { [M]::Key(0x42, $true); Start-Sleep -Milliseconds 30 }
  $early = [bool](Lines | Select-String '\[talk\]')
  [M]::Key(0x42, $false); [M]::Key(0x12, $false); [M]::Key(0x11, $false)
  Check 'round 9: holding the key, he hears me out before he writes anything' ((Mode) -eq 'ask' -and -not $early)
  Check 'round 9: letting go turns it into words, with the name right' (WaitFor 'words' { Lines | Select-String '\[talk\] heard .*bring me the riverfest stuff' } 25)
  Start-Sleep 3; Check 'round 9: he still waits for my go' ((Mode) -eq 'ask' -and -not (Lines | Select-String 'gather "riverfest"'))
  [System.Windows.Forms.SendKeys]::SendWait('^%b')
  Check 'round 9: a tap of the key sends him' (WaitFor 'gather' { Lines | Select-String 'gather "riverfest"' } 6)
  if (WaitFor 'the set' { (Mode) -eq 'idle' -and (Has { $_[2] -gt 150 -and $_[2] -lt 300 -and $_[3] -gt 110 }) } 20) {
    Start-Sleep 1; $s = (Zones) | Where-Object { $_[2] -gt 150 -and $_[2] -lt 300 -and $_[3] -gt 110 } | Select-Object -First 1
    [M]::Click($wa.X + $s[0] + $s[2] - 141, $wa.Y + $s[1] + $s[3] - 24)
    Check 'round 9: "Put away" clears the nest' (WaitFor 'cleared' { -not (Has { $_[2] -gt 150 -and $_[2] -lt 300 -and $_[3] -gt 110 }) } 4)
  }
  # Round 5: live session. Ctrl+Alt+L starts it; he follows the documents opened in Notepad and searches on his
  # own. Whether a given fixture earns a trip or a shelf spot depends on the ranker, so those are reported, and
  # only the parts that must always work are checked.
  WaitFor 'idle' { (Mode) -eq 'idle' } 25 | Out-Null
  Get-Process OpenWith, notepad -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep 1
  [System.Windows.Forms.SendKeys]::SendWait('^%l')
  Check 'round 5: Ctrl+Alt+L starts a live session' (WaitFor 'live' { (Lines | Select-String '\[live\] started') } 5)
  $docs = 'Documents\Projects\podcast_prep_notes.txt', 'Documents\Projects\harvest_market_pitch.txt', 'Documents\Games\card_game_rules.txt', 'Desktop\todo.txt'
  foreach ($d in $docs) {
    Start-Process notepad.exe (Join-Path $root ('tests\fixtures\' + $d)); Start-Sleep 13
    # his own finds must wait to be looked at: no card until we click him
    if ((Mode) -eq 'waiting') {
      Start-Sleep 2; Check 'round 5: his own find waits, no card opens by itself' ((Mode) -eq 'waiting' -and -not (Has { $_[2] -gt 200 }))
      ClickHim; Check 'round 5: clicking him shows it' (WaitFor 'card' { (Mode) -eq 'present' } 4); Start-Sleep 1
    }
    # wave the card off (click him, Esc the box) so he keeps following
    if ((Mode) -eq 'present') { ClickHim; Start-Sleep -Milliseconds 600; [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1 }
  }
  $liveLines = Lines | Select-String '\[live\] (trip|nest|too weak|nothing)'
  $liveLines | ForEach-Object { Write-Host "  live: $_" }
  Check 'round 5: he searched on his own as documents changed' ($liveLines.Count -ge 2)
  $shelf = Lines | Select-String '\[live\] nest'
  if ($shelf -and (Mode) -eq 'idle') {
    # the nest is folded until looked at: rest the pointer on it first
    $zz = Zones; $nest = $zz | Where-Object { $_[2] -eq 52 -and $_[3] -eq 34 } | Select-Object -First 1
    if ($nest) { [M]::SetCursorPos($wa.X + $nest[0] + 26, $wa.Y + $nest[1] + 17); Start-Sleep -Milliseconds 300; [M]::SetCursorPos($wa.X + $nest[0] + 27, $wa.Y + $nest[1] + 17); Start-Sleep -Milliseconds 600 }
    $zz = Zones; $chip = $zz | Where-Object { $_[2] -lt 300 -and $_[2] -gt 100 -and $_[3] -lt 200 } | Select-Object -Last 1
    if ($chip) {
      Write-Host "click nest item at $($chip[0] + [int]($chip[2] / 2)),$($chip[1] + $chip[3] - 26)"
      [M]::Click($wa.X + $chip[0] + [int]($chip[2] / 2), $wa.Y + $chip[1] + $chip[3] - 26)
      Check 'round 5: clicking a nest item hands over its card' (WaitFor 'card' { (Mode) -eq 'present' } 4)
    }
  } else { Write-Host 'INFO nothing in the nest this run (fixtures are small); nest click not exercised' }
  [System.Windows.Forms.SendKeys]::SendWait('^%l')
  Check 'round 5: Ctrl+Alt+L ends the session' (WaitFor 'end' { (Lines | Select-String '\[live\] ended') } 5)
  # Round 11: the runners-up.
  Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Rest
  if (Ask 'round 11 (runners-up)' 'harvest market') {
    $o = (Zones) | Where-Object { $_[2] -gt 200 } | Select-Object -Skip 1 | Where-Object { $_[3] -gt 50 } | Select-Object -Last 1; Snap 'runners-up'
    if ($o) { Write-Host "click the first runner-up at $($o[0] + 110),$($o[1] + 44)"; [M]::Click($wa.X + $o[0] + 110, $wa.Y + $o[1] + 44) }
    Check 'round 11: a runner-up on the card is one click away' ($o -and (WaitFor 'runner-up' { Lines | Select-String '\[runner-up\] ' } 4)); Write-Host "  $(Lines | Select-String '\[runner-up\]|fetch task .harvest' | Select-Object -Last 2)"
  }
  # Round 12: full screen. First a maximized window, which must not count; then one that covers everything, as a film does.
  function HisWindow { $h = [M]::FindWindow([NullString]::Value, 'Dodo'); $h -ne [IntPtr]::Zero -and [M]::IsWindowVisible($h) }
  function Outs($what) { @(Lines | Select-String "\[out\] $what").Count }
  Rest
  Start-Process notepad.exe -WindowStyle Maximized; Start-Sleep 3
  Check 'round 12: a maximized window does not send him away' ((HisWindow) -and (Outs 'left') -eq 0)
  Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 1
  $film = Join-Path $env:TEMP 'dodo-film.ps1'
  @'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();' -Name D -Namespace N; [N.D]::SetProcessDPIAware() | Out-Null
$f = New-Object System.Windows.Forms.Form; $f.Text = 'A film'; $f.FormBorderStyle = 'None'; $f.StartPosition = 'Manual'; $f.BackColor = [System.Drawing.Color]::Black; $f.Bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$f.Add_Shown({ $f.Activate() }); [System.Windows.Forms.Application]::Run($f)
'@ | Set-Content -Encoding UTF8 $film
  [M]::SetCursorPos(300, 500) | Out-Null; [M]::Nudge()   # a pointer resting on him counts as looking at him, and then he stays
  $movie = Start-Process powershell.exe -ArgumentList '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', $film -PassThru
  $ok = WaitFor 'him to leave' { (Outs 'left') -ge 1 -and -not (HisWindow) } 20; Start-Sleep 1; Snap 'full-screen'
  Check 'round 12: something goes full screen and he is gone' $ok
  if ($ok) {
    [System.Windows.Forms.SendKeys]::SendWait('^%b')
    Check 'round 12: his shortcut still calls him' ((WaitFor 'called in' { (Outs 'called in') -ge 1 -and (Mode) -eq 'ask' } 6) -and (HisWindow)); Start-Sleep 1; Snap 'called-in'
    [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); WaitFor 'the box to close' { (Mode) -eq 'idle' } 5 | Out-Null
    Check 'round 12: and then he leaves again' (WaitFor 'him to leave again' { (Outs 'left') -ge 2 -and -not (HisWindow) } 10)
  }
  Stop-Process -Id $movie.Id -Force -ErrorAction SilentlyContinue
  Check 'round 12: the film ends and he is back' (WaitFor 'him to return' { (Outs 'back') -ge 1 -and (HisWindow) } 8)
  Start-Sleep 4; ClickHim; Check 'round 12: and he still answers a click' (WaitFor 'task box' { (Mode) -eq 'ask' } 5); [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 2
  # Round 13: how much of his blue is in a real capture of the spot where he sits?
  function Blue { $z = (Zones)[0]; $im = New-Object System.Drawing.Bitmap $z[2], $z[3]; $gr = [System.Drawing.Graphics]::FromImage($im); $gr.CopyFromScreen(($wa.X + $z[0]), ($wa.Y + $z[1]), 0, 0, $im.Size); $n = 0; for ($x = 0; $x -lt $im.Width; $x += 2) { for ($y = 0; $y -lt $im.Height; $y += 2) { $c = $im.GetPixel($x, $y); if ($c.B -gt 190 -and $c.R -lt 110 -and $c.G -gt 80 -and $c.G -lt 175) { $n++ } } }; $gr.Dispose(); $im.Dispose(); $n }
  [M]::SetCursorPos(300, 500) | Out-Null; Start-Sleep 1; $seen = Blue
  Get-Process Dodo, electron -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 3
  $holder = Start-Process powershell.exe -ArgumentList '-NoProfile', '-Command', "Add-Type -MemberDefinition '[DllImport(\`"user32.dll\`")] public static extern bool RegisterHotKey(System.IntPtr h, int id, uint mod, uint vk);' -Name K -Namespace N; `$r = [N.K]::RegisterHotKey([IntPtr]::Zero, 1, 3, 0x4A); Set-Content '$env:TEMP\dodo-holder.txt' `$r; while (`$true) { Start-Sleep 1 }" -PassThru -WindowStyle Hidden
  WaitFor 'the other program' { Test-Path "$env:TEMP\dodo-holder.txt" } 20 | Out-Null; Write-Host "  another program holds Ctrl+Alt+J: $(Get-Content "$env:TEMP\dodo-holder.txt" -ErrorAction SilentlyContinue)"
  [IO.File]::WriteAllText((Join-Path $data 'settings.json'), '{"firstRun":false,"hideCapture":true,"listenKey":"CommandOrControl+Alt+J"}')
  $starts = @(Lines | Select-String 'Dodo starting').Count
  $p = if ($AppArg) { Start-Process -FilePath $Exe -ArgumentList $AppArg -WorkingDirectory $root -PassThru } else { Start-Process -FilePath $Exe -PassThru }
  WaitFor 'him to start again' { @(Lines | Select-String 'Dodo starting').Count -gt $starts -and (HisWindow) } 40 | Out-Null; Start-Sleep 5
  Check 'round 13: another program has his shortcut, and he notices' (WaitFor 'taken' { Lines | Select-String 'listenKey is taken by another program: CommandOrControl\+Alt\+J' } 10)
  Snap 'recorded'; $hidden = Blue; Write-Host "  blue in a screen capture: $seen before, $hidden with the switch on"
  Check 'round 13: a screen capture shows him as usual, and not at all with the switch on' ($seen -gt 40 -and $hidden -lt 5 -and (HisWindow))
  Stop-Process -Id $holder.Id -Force -ErrorAction SilentlyContinue
  Check 'round 13: once it is free he takes it by himself' (WaitFor 'the shortcut' { Lines | Select-String 'listenKey works again' } 75)
  [System.Windows.Forms.SendKeys]::SendWait('^%j'); Check 'round 13: and it calls him' (WaitFor 'task box' { (Mode) -eq 'ask' } 5)
  Check 'all through this, his window never fell over or raised a false alarm' (-not (Lines | Select-String 'overlay stopped answering|renderer gone|engine exited'))
} finally {
  if ($movie) { Stop-Process -Id $movie.Id -Force -ErrorAction SilentlyContinue }; if ($holder) { Stop-Process -Id $holder.Id -Force -ErrorAction SilentlyContinue }; Remove-Item $film, "$env:TEMP\dodo-holder.txt" -ErrorAction SilentlyContinue
  Lines | Select-String -NotMatch '\[zones\]' | Select-Object -Last 40 | ForEach-Object { Write-Host "  log: $_" }
  Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
  Get-Process notepad -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  if ($catcher) { Stop-Process -Id $catcher.Id -Force -ErrorAction SilentlyContinue }; Remove-Item $target, $dropped, "$dropped.ready" -ErrorAction SilentlyContinue
  Get-Process electron, Dodo -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}
$failed = $results | Where-Object { -not $_.Pass }
if ($failed -or $results.Count -lt 43) { Write-Host "click test failed"; exit 1 }
Write-Host "click test passed"
