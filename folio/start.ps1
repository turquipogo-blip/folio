Set-Location $PSScriptRoot
Write-Host "==> Folio - install et demarrage"
if (-not (Test-Path "node_modules\vite\package.json")) {
  Write-Host "==> npm install --legacy-peer-deps"
  npm install --legacy-peer-deps --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
Write-Host "==> npm run dev  (http://localhost:5173)"
npm run dev -- --host 0.0.0.0 --port 5173
