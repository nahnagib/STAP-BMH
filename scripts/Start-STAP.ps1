param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$stapPort = 4310
$stapUrl = 'http://127.0.0.1:' + $stapPort
$env:STAP_TEST = '0'
$env:PORT = [string]$stapPort
function Get-STAPHealth {
    $stapRequest = [System.Net.WebRequest]::Create($stapUrl + '/api/health')
    $stapRequest.Proxy = $null
    $stapRequest.Timeout = 2000
    $stapRequest.ReadWriteTimeout = 2000
    $stapResponse = $stapRequest.GetResponse()
    try {
        $stapReader = New-Object System.IO.StreamReader($stapResponse.GetResponseStream())
        try { return ($stapReader.ReadToEnd() | ConvertFrom-Json) }
        finally { $stapReader.Dispose() }
    } finally { $stapResponse.Dispose() }
}
$stapRoot = Split-Path -Parent $PSScriptRoot
$stapData = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'BMH\STAP'
# The node scripts take their data folder and docker.exe from these variables (no Windows paths in the app code).
$env:STAP_DATA_DIR = $stapData
$env:DOCKER = Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'
$stapSchema = (Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.sql' | Where-Object { $_.Name -match '^\d{3}-' } | Sort-Object Name | Select-Object -Last 1).Name.Substring(0,3)
# A server only counts as this STAP when it is this installation, runs from this folder and its
# database has this folder's newest migration. Anything else on the port is refused.
function Test-STAPHealth($h) {
    $id = (Get-Content -LiteralPath (Join-Path $stapData 'runtime.json') -Raw | ConvertFrom-Json).installationId
    $problems = @()
    if ($h.application -ne 'People STAP Local') { $problems += 'it is not People STAP' }
    if ($h.installationId -ne $id) { $problems += 'it belongs to another installation' }
    if ([string]$h.codeFolder -and ([IO.Path]::GetFullPath([string]$h.codeFolder).TrimEnd('\') -ne [IO.Path]::GetFullPath($stapRoot).TrimEnd('\'))) { $problems += ('it runs from ' + $h.codeFolder) }
    elseif (-not [string]$h.codeFolder) { $problems += 'it does not report its code folder (an older copy)' }
    if ($h.schema -ne $stapSchema -or $h.expectedSchema -ne $stapSchema) { $problems += ('its schema is ' + $h.schema + ', expected ' + $stapSchema) }
    # The build it serves must be the current build slot (scripts/build.mjs); otherwise it is an older version.
    $slotFile = Join-Path $stapRoot '.next-slot'; $slot = if (Test-Path -LiteralPath $slotFile) { (Get-Content -LiteralPath $slotFile -Raw).Trim() } else { '.next' }
    $idFile = Join-Path (Join-Path $stapRoot $slot) 'BUILD_ID'
    if ((Test-Path -LiteralPath $idFile) -and [string]$h.build -ne (Get-Content -LiteralPath $idFile -Raw).Trim()) { $problems += 'it serves an older build' }
    # D-99: the build must be made from the latest commit of this folder (sidebar footer shows the same commit).
    $head = Get-STAPHead
    if ($head -and -not [string]$h.version.commit) { $problems += ('it does not report its build commit (an older build; the latest commit is ' + $head + ')') }
    elseif ($head -and [string]$h.version.commit -ne $head) { $problems += ('it runs build ' + $h.version.commit + ' but the latest commit is ' + $head) }
    return $problems
}
# D-99: the latest commit of this folder, and the commit a build slot was made from (scripts/build.mjs writes stap-version.json).
function Get-STAPHead {
    try { $r = & git -C $stapRoot rev-parse --short HEAD 2>$null; if ($LASTEXITCODE -eq 0 -and $r) { return ([string]$r).Trim() } } catch {}
    Write-Warning 'git was not found: STAP cannot check that the build matches the latest commit.'
    return $null
}
function Get-STAPNewestSlotCommit {
    $ready = Join-Path $stapRoot '.next-ready'; $current = Join-Path $stapRoot '.next-slot'
    $slot = if (Test-Path -LiteralPath $ready) { (Get-Content -LiteralPath $ready -Raw).Trim() } elseif (Test-Path -LiteralPath $current) { (Get-Content -LiteralPath $current -Raw).Trim() } else { '.next' }
    $info = Join-Path (Join-Path $stapRoot $slot) 'stap-version.json'
    if (-not (Test-Path -LiteralPath $info)) { return $null }
    try { return [string](Get-Content -LiteralPath $info -Raw | ConvertFrom-Json).commit } catch { return $null }
}
# Build now when the newest build is older than the code (file times) or was made from another commit than the latest.
function Test-STAPNeedsBuild {
    if ((& $stapNode $stapBuilder --status) -eq 'build') { return $true }
    $head = Get-STAPHead
    return [bool]($head -and (Get-STAPNewestSlotCommit) -ne $head)
}
$stapNode = (Get-Command node.exe -ErrorAction Stop).Source
$stapBuilder = Join-Path $PSScriptRoot 'build.mjs'
$env:PATH = (Split-Path -Parent $stapNode) + ';' + $env:PATH
$env:NEXT_TELEMETRY_DISABLED = '1'
Set-Location -LiteralPath $stapRoot
try {
    $stapHealth = Get-STAPHealth
} catch { $stapHealth = $null }
if ($stapHealth) {
    $stapProblems = @(Test-STAPHealth $stapHealth)
    # Code changed since the running build: build the new code first, while this STAP keeps serving. Only a successful
    # build stops it; a failed build leaves it running the previous version.
    if (-not $stapProblems -and (& $stapNode $stapBuilder --status) -ne 'current') { $stapProblems = @('the code changed since it was built') }
    if ($stapProblems -and (Test-STAPNeedsBuild)) {
        Write-Host 'Building the new version while STAP keeps running...'
        & $stapNode $stapBuilder
        if ($LASTEXITCODE -ne 0) { throw 'The application build failed. STAP keeps running the previous version; the browser was not opened.' }
    }
    if (-not $stapProblems) { if (-not $NoBrowser) { Start-Process ($stapUrl + '/login') }; exit 0 }
    $stapOwn = $stapHealth.installationId -eq (Get-Content -LiteralPath (Join-Path $stapData 'runtime.json') -Raw | ConvertFrom-Json).installationId -and [string]$stapHealth.codeFolder -and [IO.Path]::GetFullPath([string]$stapHealth.codeFolder).TrimEnd('\') -eq [IO.Path]::GetFullPath($stapRoot).TrimEnd('\')
    if ($stapOwn) {
        # This STAP, started before a code update: stop it, then apply the new migrations and start again.
        Write-Host ('Restarting STAP after an update (' + ($stapProblems -join '; ') + ')...')
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'Stop-STAP.ps1')
        for ($stapAttempt=0; $stapAttempt -lt 20; $stapAttempt++) { Start-Sleep -Milliseconds 500; try { Get-STAPHealth | Out-Null } catch { break } }
    }
    else { throw ('Port ' + $stapPort + ' is used by a server that is not this STAP: ' + ($stapProblems -join '; ') + '. Stop it, then start STAP again. The browser was not opened.') }
}
Write-Host 'Starting People STAP on this PC...'
$stapDocker = Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'
$ErrorActionPreference = 'Continue'
& $stapDocker info --format '{{.ServerVersion}}' 2>$null | Out-Null
$stapDockerReady = $LASTEXITCODE -eq 0
$ErrorActionPreference = 'Stop'
if (-not $stapDockerReady) {
    $stapDockerDesktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    Start-Process -FilePath $stapDockerDesktop -WindowStyle Hidden
    for ($stapAttempt=0; $stapAttempt -lt 45; $stapAttempt++) {
        Start-Sleep -Seconds 2
        $ErrorActionPreference = 'Continue'
        & $stapDocker info --format '{{.ServerVersion}}' 2>$null | Out-Null
        $stapDockerReady = $LASTEXITCODE -eq 0
        $ErrorActionPreference = 'Stop'
        if ($stapDockerReady) { break }
    }
}
if (-not (Test-Path -LiteralPath (Join-Path $stapRoot 'node_modules\next'))) {
    $stapNpm = Join-Path $env:ProgramFiles 'nodejs\node_modules\npm\bin\npm-cli.js'
    & $stapNode $stapNpm ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
}
& $stapNode (Join-Path $PSScriptRoot 'local\setup.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Local database setup failed. Check that Docker Desktop is running.' }
# STAP is stopped here: switch to a ready build, or build now (scripts/build.mjs makes it current).
if (Test-STAPNeedsBuild) {
    Write-Host ('Building the latest code (commit ' + (Get-STAPHead) + ')...')
    & $stapNode $stapBuilder
    if ($LASTEXITCODE -ne 0) { throw 'The application build failed. Fix the error above; the previous build is kept.' }
}
if ((& $stapNode $stapBuilder --status) -eq 'switch') { & $stapNode $stapBuilder --switch | Out-Null }
$stapHead = Get-STAPHead; $stapSlotCommit = Get-STAPNewestSlotCommit
if ($stapHead -and $stapSlotCommit -ne $stapHead) { throw ('STOP: the build (' + $stapSlotCommit + ') is older than the latest commit (' + $stapHead + '). STAP was not started. Run "npm run build" in ' + $stapRoot + ' and start again.') }
# Keep the logs of earlier runs (a crash leaves its trace): move them to logs\archive, keeping the newest 20.
$stapLogs = Join-Path $stapData 'logs'; $stapArchive = Join-Path $stapLogs 'archive'
New-Item -ItemType Directory -Force -Path $stapArchive | Out-Null
# The stopped server can hold its log for a moment: retry, and never let the archive stop STAP from starting.
foreach ($stapLog in 'server.log','server-error.log') {
    $stapLogFile = Join-Path $stapLogs $stapLog
    if (-not ((Test-Path -LiteralPath $stapLogFile) -and (Get-Item -LiteralPath $stapLogFile).Length -gt 0)) { continue }
    $stapTarget = Join-Path $stapArchive ((Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + $stapLog)
    for ($stapAttempt=0; $stapAttempt -lt 10; $stapAttempt++) {
        try { Move-Item -LiteralPath $stapLogFile -Destination $stapTarget -Force -ErrorAction Stop; break }
        catch { if ($stapAttempt -eq 9) { Write-Warning ('Could not archive ' + $stapLog + ' (in use); it will be overwritten.') } else { Start-Sleep -Milliseconds 500 } }
    }
}
Get-ChildItem -LiteralPath $stapArchive -File | Sort-Object LastWriteTime -Descending | Select-Object -Skip 20 | Remove-Item -Force
$stapStartScript = Join-Path $PSScriptRoot 'start.mjs'
Start-Process -FilePath $stapNode -ArgumentList @('"' + (Join-Path $PSScriptRoot 'local\with-env.mjs') + '"','"' + $stapStartScript + '"') -WorkingDirectory $stapRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $stapData 'logs\server.log') -RedirectStandardError (Join-Path $stapData 'logs\server-error.log') | Out-Null
for ($stapAttempt=0; $stapAttempt -lt 40; $stapAttempt++) {
    Start-Sleep -Milliseconds 750
    try {
        $stapHealth = Get-STAPHealth
    } catch { continue }
    $stapProblems = Test-STAPHealth $stapHealth
    if (-not $stapProblems) { if (-not $NoBrowser) { Start-Process ($stapUrl + '/login') }; Write-Host ('STAP is running at ' + $stapUrl); exit 0 }
    throw ('STAP started but failed its health check: ' + ($stapProblems -join '; ') + '. The browser was not opened.')
}
throw "STAP did not start. See $stapData\logs\server-error.log"
