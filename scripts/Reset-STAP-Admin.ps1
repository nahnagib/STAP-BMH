$ErrorActionPreference = 'Stop'
$stapRoot = Split-Path -Parent $PSScriptRoot
$stapNode = (Get-Command node.exe -ErrorAction Stop).Source
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'Start-STAP.ps1') -NoBrowser
if ($LASTEXITCODE -ne 0) { throw 'STAP must start successfully before restoring Admin access.' }
Set-Location -LiteralPath $stapRoot
$env:STAP_DATA_DIR = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'BMH\STAP'
& $stapNode (Join-Path $PSScriptRoot 'local\with-env.mjs') (Join-Path $PSScriptRoot 'seed.mjs') --reset-password
if ($LASTEXITCODE -ne 0) { throw 'Admin access could not be restored.' }
