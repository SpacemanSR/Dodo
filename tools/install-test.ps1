# Does the package a tester gets actually work on a PC that has never seen Dodo?
#   1. Double-click Dodo-Setup: it installs without asking anything and he starts by himself, with his welcome window.
#   2. He reads Documents, answers a real request typed after the real key, and his update check reaches GitHub.
#   3. Quit, open him from the desktop shortcut, then uninstall: the program goes, his notes stay.
#   4. Unzip the portable copy into a folder with spaces in its name and open that.
# Runs against the real user profile (no GOFER_* settings), so only use it on a throwaway machine such as CI.
#   powershell -File tools/install-test.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class W {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}
"@
$root = Split-Path $PSScriptRoot -Parent; $results = @(); $failed = 0
function Check($name, $ok) { $script:results += $name; if ($ok) { Write-Host "  PASS $name" } else { Write-Host "  FAIL $name"; $script:failed++ } }
function WaitFor($what, $test, $seconds) { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt $seconds) { if (& $test) { return $true }; Start-Sleep -Milliseconds 400 }; Write-Host "  (gave up on: $what)"; return $false }
$data = Join-Path $env:APPDATA 'Dodo'; $logFile = Join-Path $data 'gofer.log'
function Log { if (Test-Path $logFile) { @(Get-Content $logFile -Encoding UTF8) } else { @() } }
function Said($pattern) { [bool](Log | Select-String $pattern) }
function Starts { @(Log | Select-String 'Dodo starting').Count }
# by its title: asking a process for its main window gives his see-through overlay instead
function Welcome { $h = [W]::FindWindow([NullString]::Value, 'What Dodo can do'); if ($h -ne [IntPtr]::Zero -and [W]::IsWindowVisible($h)) { $h } else { [IntPtr]::Zero } }
function Running { @(Get-Process Dodo -ErrorAction SilentlyContinue).Count -gt 0 }
function StopHim { Get-Process Dodo -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; WaitFor 'him to stop' { -not (Running) } 15 | Out-Null; Start-Sleep 2 }
function Snap($name) { try { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $im = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $gr = [System.Drawing.Graphics]::FromImage($im); $gr.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $d = Join-Path $root 'smoke-shots'; New-Item -ItemType Directory -Force $d | Out-Null; $im.Save((Join-Path $d "install-$name.png")); $gr.Dispose(); $im.Dispose() } catch { Write-Host "snap failed: $_" } }
if (-not $env:CI) { Write-Host 'This installs and removes Dodo for the signed-in user. Set CI=1 to run it on a throwaway machine.'; exit 1 }

$setup = Get-ChildItem (Join-Path $root 'release\Dodo-Setup-*.exe') | Select-Object -First 1
$zip = Get-ChildItem (Join-Path $root 'release\*portable.zip') | Select-Object -First 1
$docs = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Dodo install test'; $unz = Join-Path $env:TEMP 'Dodo portable test'
$shell = New-Object -ComObject WScript.Shell; $deskLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Dodo.lnk'; $menuLnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Dodo.lnk'
try {
  StopHim
  if (Test-Path $data) { Write-Host '  left by the earlier tests, cleared now:'; Get-ChildItem $data -Force | Select-Object -First 20 | ForEach-Object { Write-Host "    $($_.Name)" } }
  Check 'the earlier tests kept their notes to themselves' (-not (Test-Path (Join-Path $data 'gofer.db')) -and -not (Test-Path (Join-Path $data 'settings.json')))
  Remove-Item $data -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force $docs | Out-Null; Copy-Item (Join-Path $root 'tests\fixtures\Documents\*') $docs -Recurse -Force

  Write-Host "1. open $($setup.Name) ($([math]::Round($setup.Length / 1MB)) MB)"
  Start-Process $setup.FullName
  Check 'the installer finishes without asking anything, and he starts by himself' (WaitFor 'first start' { (Starts) -ge 1 } 150)
  Check 'there is a desktop shortcut and a Start menu entry' ((Test-Path $deskLnk) -and (Test-Path $menuLnk))
  $exe = if (Test-Path $deskLnk) { $shell.CreateShortcut($deskLnk).TargetPath } else { '' }; Write-Host "  installed at: $exe"
  Check 'the shortcut points at the installed program' ($exe -and (Test-Path $exe) -and $exe.StartsWith($env:LOCALAPPDATA))
  Check 'his welcome window opens' (WaitFor 'welcome window' { (Welcome) -ne [IntPtr]::Zero } 30)
  Snap 'first-run'
  Check 'he does not add himself to Windows start-up' (-not ((Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue).PSObject.Properties | Where-Object { "$($_.Name) $($_.Value)" -match 'dodo' }))

  Write-Host '2. use him'
  Check 'he reads the documents on this PC' (WaitFor 'scan' { Said 'scan done: [1-9]\d* docs' } 90)
  Check 'search by meaning loads from inside the package' (WaitFor 'embedder' { Said 'embedder ready' } 60)
  Check 'the Windows helper starts' (WaitFor 'helper' { Said 'context helper ready' } 30)
  [W]::SetForegroundWindow((Welcome)) | Out-Null; Start-Sleep 1; [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
  Check 'Esc closes the welcome window' (WaitFor 'it to close' { (Welcome) -eq [IntPtr]::Zero } 8)
  [System.Windows.Forms.SendKeys]::SendWait('^%b'); WaitFor 'ask box' { Said '\[mode\] ask' } 8 | Out-Null; Start-Sleep 1
  [System.Windows.Forms.SendKeys]::SendWait('market budget{ENTER}')
  Check 'asked for a file, he lands with one' (WaitFor 'landing' { Said '\[mode\] present' } 25); Snap 'first-fetch'
  Log | Select-String 'fetch task' | Select-Object -First 2 | ForEach-Object { Write-Host "  $_" }
  Check 'his update check reaches GitHub and finds nothing newer' ((WaitFor 'update check' { Said '\[update\].*(not available|No update)' } 90) -and -not (Said '\[update\] (failed|check failed|error)'))
  Log | Select-String '\[update\]' | Select-Object -First 5 | ForEach-Object { Write-Host "  $_" }

  Write-Host '3. close him, open the shortcut, uninstall'
  StopHim; $n = Starts; Start-Process $deskLnk
  Check 'the desktop shortcut opens him again' (WaitFor 'second start' { (Starts) -gt $n } 40)
  Start-Sleep 6; Check 'and he stays open' (Running)
  StopHim
  $un = Get-ChildItem (Split-Path $exe) -Filter 'Uninstall*.exe' | Select-Object -First 1; Start-Process $un.FullName -ArgumentList '/S'
  Check 'uninstalling removes the program and its shortcuts' (WaitFor 'uninstall' { -not (Test-Path $exe) -and -not (Test-Path $deskLnk) -and -not (Test-Path $menuLnk) } 60)
  Check 'and leaves his notes, as the guide says' (Test-Path (Join-Path $data 'gofer.db'))

  Write-Host "4. unzip $($zip.Name) and open it"
  Remove-Item $data -Recurse -Force -ErrorAction SilentlyContinue; Expand-Archive $zip.FullName $unz -Force
  $p = Get-ChildItem $unz -Recurse -Filter 'Dodo.exe' | Select-Object -First 1; Start-Process $p.FullName
  Check 'the portable copy opens and reads the documents, with nothing installed' ((WaitFor 'portable start' { (Starts) -ge 1 } 60) -and (WaitFor 'portable scan' { Said 'scan done: [1-9]\d* docs' } 90))

  Check 'nothing went wrong along the way' (-not (Said 'boot failed|init failed|engine exited|updater unavailable'))
} catch { Write-Host "  FAIL the test itself stopped: $_"; $failed++ } finally {
  if ($failed) { Write-Host '--- his log ---'; Log | Select-Object -Last 60 | ForEach-Object { Write-Host "  $_" } }
  StopHim; Remove-Item $docs, $unz, $data -Recurse -Force -ErrorAction SilentlyContinue
}
if ($failed -or $results.Count -lt 18) { Write-Host "install test failed ($failed failing, $($results.Count) checks)"; exit 1 }
Write-Host "install test passed ($($results.Count) checks)"
