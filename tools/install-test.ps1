# Does the package a tester gets actually work on a PC that has never seen Dodo?
#   1. Double-click Dodo-Setup: it installs without asking anything and he starts by himself, with his welcome window.
#   2. He reads Documents, answers a real request typed after the real key, and his update check reaches GitHub.
#   3. Quit, open him from the desktop shortcut, then uninstall: the program goes, his notes stay.
#   4. Unzip the portable copy into a folder with spaces in its name and open that.
#   5. Install the version testers already have, offer it this one, and choose "Restart to update" in his menu.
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
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
  public static void RightClick(int x, int y) { SetCursorPos(x, y); System.Threading.Thread.Sleep(300); SetCursorPos(x + 1, y); System.Threading.Thread.Sleep(300); mouse_event(8, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(60); mouse_event(16, 0, 0, 0, UIntPtr.Zero); }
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

  Check 'nothing went wrong along the way' (-not (Said 'boot failed|init failed|engine exited|updater unavailable|overlay stopped answering|renderer gone'))

  # 5. The update. Only the address he asks is changed: the old version, its updater and this build's files are the real ones.
  $version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version; $old = $null
  try { $old = (Invoke-RestMethod 'https://api.github.com/repos/SpacemanSR/Dodo/releases?per_page=10' -Headers $(if ($env:GH_TOKEN) { @{ Authorization = "Bearer $env:GH_TOKEN" } } else { @{} })) | ForEach-Object { $_ } | Where-Object { $_.tag_name -ne "v$version" -and $_.tag_name -match '^v0\.5|^v0\.[6-9]|^v[1-9]' } | Select-Object -First 1 } catch { Write-Host "  could not list the releases: $_" }
  if ($old) {
    Write-Host "5. update $($old.tag_name) to v$version"
    StopHim; Remove-Item $data -Recurse -Force -ErrorAction SilentlyContinue
    $a = $old.assets | Where-Object { $_.name -like 'Dodo-Setup-*.exe' } | Select-Object -First 1; $was = Join-Path $env:TEMP $a.name; $ProgressPreference = 'SilentlyContinue'; Invoke-WebRequest $a.browser_download_url -OutFile $was -UseBasicParsing
    Start-Process $was -ArgumentList '/S' -Wait; WaitFor 'the old version' { Test-Path $exe } 60 | Out-Null; Start-Sleep 2; StopHim
    Set-Content (Join-Path (Split-Path $exe) 'resources\app-update.yml') "provider: generic`nurl: http://127.0.0.1:8765/`nupdaterCacheDirName: dodo-updater"
    $serve = Join-Path $env:TEMP 'dodo-serve.js'; Set-Content $serve "const fs=require('fs'),p=require('path');require('http').createServer((q,r)=>{let f=p.join(process.argv[2],p.basename(decodeURIComponent(q.url.split('?')[0])));if(/\.yml$/.test(f)&&!fs.existsSync(f))f=p.join(process.argv[2],'latest.yml');console.log(q.url);fs.stat(f,(e,s)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'content-length':s.size});fs.createReadStream(f).pipe(r)})}).listen(8765,'127.0.0.1')"
    $server = Start-Process node -ArgumentList $serve, (Join-Path $root 'release') -PassThru -WindowStyle Hidden
    $env:GOFER_DEBUG = '1'; Start-Process $exe
    Check 'the version testers have starts and reads the documents' (WaitFor 'old scan' { Said 'scan done: [1-9]\d* docs' } 90)
    Check 'it finds this version and downloads it' (WaitFor 'download' { Said "\[update\].*$([regex]::Escape($version)).*downloaded" } 240)
    if ((Welcome) -ne [IntPtr]::Zero) { [W]::SetForegroundWindow((Welcome)) | Out-Null; Start-Sleep 1; [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 2 }
    $z = (Log | Select-String '\[zones\] \[\[(\d+),(\d+),(\d+),(\d+)\]' | Select-Object -Last 1).Matches[0].Groups; $wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $hx = $wa.X + [int]$z[1].Value + 36; $hy = $wa.Y + [int]$z[2].Value + 36; $started = { Said "Dodo starting $([regex]::Escape($version))" }
    [W]::RightClick($hx, $hy); Start-Sleep 2; Snap 'update-menu'; [System.Windows.Forms.SendKeys]::SendWait('r')   # the only item that starts with R
    if (-not (WaitFor 'new version (chosen by its letter)' $started 45) -and (Running)) { [System.Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1; [W]::RightClick($hx, $hy); Start-Sleep 2; [System.Windows.Forms.SendKeys]::SendWait('{UP}{UP}{ENTER}') } # second from the bottom
    Check 'Restart to update in his menu puts the new version in place and starts it' (WaitFor 'new version' $started 120)
    Start-Sleep 8; $last = Log | Select-String 'engine init: (\d+) docs' | Select-Object -Last 1; Write-Host "  $last"
    Check 'and he still knows his files' ($last -and [int]$last.Matches[0].Groups[1].Value -gt 0 -and (Running)); Snap 'updated'
    Remove-Item Env:GOFER_DEBUG; Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue; StopHim
    $un = Get-ChildItem (Split-Path $exe) -Filter 'Uninstall*.exe' | Select-Object -First 1; if ($un) { Start-Process $un.FullName -ArgumentList '/S' -Wait }; Remove-Item $was, $serve -Force -ErrorAction SilentlyContinue
  } else { Write-Host '5. no earlier version to update from; skipped' }

} catch { Write-Host "  FAIL the test itself stopped: $_"; $failed++ } finally {
  if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
  if ($failed) { Write-Host '--- his log ---'; Log | Select-String -NotMatch '\[zones\]' | Select-Object -Last 60 | ForEach-Object { Write-Host "  $_" } }
  StopHim; Remove-Item $docs, $unz, $data -Recurse -Force -ErrorAction SilentlyContinue
}
if ($failed -or $results.Count -lt 18) { Write-Host "install test failed ($failed failing, $($results.Count) checks)"; exit 1 }
Write-Host "install test passed ($($results.Count) checks)"
