$ErrorActionPreference = 'Stop'

$appDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$electronExe = Join-Path $appDir 'node_modules\electron\dist\electron.exe'

if (-not (Test-Path (Join-Path $appDir 'package.json'))) {
  throw "[launcher] App directory is missing: $appDir"
}

if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
  throw '[launcher] npm.cmd was not found in PATH.'
}

if (-not (Test-Path $electronExe)) {
  throw "[launcher] Electron executable not found: $electronExe"
}

Set-Location $appDir
Write-Host '[launcher] Building desktop app...'
& npm.cmd run build
if ($LASTEXITCODE -ne 0) {
  throw '[launcher] Build failed.'
}

Write-Host '[launcher] Starting desktop app...'
Start-Process -FilePath $electronExe -WorkingDirectory $appDir -ArgumentList '.' | Out-Null
