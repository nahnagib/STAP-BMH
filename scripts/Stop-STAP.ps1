$ErrorActionPreference = 'Stop'
$stapData = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'BMH\STAP'
$stapProcessFile = Join-Path $stapData 'processes.json'
if (-not (Test-Path -LiteralPath $stapProcessFile)) { Write-Host 'STAP has no recorded running processes.'; exit 0 }
$stapRecord = Get-Content -LiteralPath $stapProcessFile -Raw | ConvertFrom-Json
$stapExpectedRoot = Split-Path -Parent $PSScriptRoot
if ($stapRecord.root -ne $stapExpectedRoot) { throw 'The process file belongs to another installation. No processes were stopped.' }
# The supervisor first: it restarts a server that exits on its own.
foreach ($stapProcessId in @($stapRecord.supervisor,$stapRecord.server,$stapRecord.worker)) {
    if (-not $stapProcessId) { continue }
    $stapProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$stapProcessId" -ErrorAction SilentlyContinue
    if ($stapProcess -and $stapProcess.CommandLine -like ('*' + $stapExpectedRoot + '*')) { Stop-Process -Id $stapProcessId -ErrorAction SilentlyContinue }
}
# Safety net: a stale process file must not leave STAP running. If the port is still served by a process from this
# folder, stop it together with its parent supervisor (only processes whose command line names this folder).
$stapListen = Get-NetTCPConnection -LocalPort 4310 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($stapListen) {
    $stapPid = $stapListen.OwningProcess
    for ($stapDepth=0; $stapDepth -lt 3 -and $stapPid; $stapDepth++) {
        $stapProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$stapPid" -ErrorAction SilentlyContinue
        if (-not $stapProcess -or $stapProcess.CommandLine -notlike ('*' + $stapExpectedRoot + '*')) { break }
        & taskkill.exe /T /F /PID $stapPid | Out-Null
        $stapPid = $stapProcess.ParentProcessId
    }
}
Write-Host 'STAP stopped. PostgreSQL data remains saved locally.'
