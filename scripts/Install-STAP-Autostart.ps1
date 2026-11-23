param([switch]$Remove)
# Starts STAP when you sign in to Windows: a shortcut in your own Startup folder runs Start-STAP.ps1 hidden, without
# opening the browser. Run it yourself once; -Remove takes the shortcut away again. Nothing else in Windows changes.
#   powershell -ExecutionPolicy Bypass -File scripts\Install-STAP-Autostart.ps1          (install)
#   powershell -ExecutionPolicy Bypass -File scripts\Install-STAP-Autostart.ps1 -Remove  (remove)
$ErrorActionPreference = 'Stop'
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'People STAP.lnk'
if ($Remove) { if (Test-Path -LiteralPath $link) { Remove-Item -LiteralPath $link }; Write-Host 'STAP no longer starts at sign-in.'; exit 0 }
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$shortcut.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'Start-STAP.ps1') + '" -NoBrowser'
$shortcut.WorkingDirectory = Split-Path -Parent $PSScriptRoot
$shortcut.WindowStyle = 7
$shortcut.Description = 'Starts People STAP (and Docker Desktop) at sign-in'
$shortcut.Save()
Write-Host ('STAP will start at sign-in: ' + $link)
