$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $repoRoot
$qaDirectory = Join-Path $repoRoot ('.local/qa/care-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $qaDirectory | Out-Null
$env:PYTHONPATH = 'services/api'
$env:REFOCUS_DATABASE_PATH = Join-Path $qaDirectory 'qa.sqlite3'
$env:REFOCUS_QA_CREDENTIALS = Join-Path $qaDirectory 'credentials.json'
$env:REFOCUS_QA_API_URL = 'http://127.0.0.1:8001'
& ./.venv/Scripts/python.exe -m refocus_api.cli seed-demo --output $env:REFOCUS_QA_CREDENTIALS
if ($LASTEXITCODE -ne 0) { throw 'QA provisioning failed.' }
$qaServer = Start-Process -FilePath (Join-Path $repoRoot '.venv/Scripts/python.exe') -ArgumentList @('-m', 'uvicorn', 'refocus_api.main:create_app', '--factory', '--host', '127.0.0.1', '--port', '8001') -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $qaDirectory 'api-out.log') -RedirectStandardError (Join-Path $qaDirectory 'api-error.log')
try {
    $ready = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if ($qaServer.HasExited) { throw 'QA API could not start; inspect the QA API log.' }
        try { $health = Invoke-RestMethod -Uri ($env:REFOCUS_QA_API_URL + '/health') -TimeoutSec 1; if ($health.status -eq 'ok') { $ready = $true; break } } catch { Start-Sleep -Milliseconds 300 }
    }
    if (-not $ready) { throw 'QA API did not become ready.' }
    & node scripts/verify-care-ui.cjs
    if ($LASTEXITCODE -ne 0) { throw 'Care UI verification failed.' }
} finally {
    if (-not $qaServer.HasExited) { Stop-Process -Id $qaServer.Id }
}
